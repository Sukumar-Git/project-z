require('dotenv').config();
const { Worker } = require('bullmq');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');
const net = require('net');
const path = require('path');
const fs = require('fs');
const { connection } = require('./queue');
const { pool } = require('./db');
const { scanDirectory } = require('./scanner');
const { makeSlug } = require('./slug');
const { containerArgs } = require('./container');

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reservedPorts = new Set();

function isFree(port) {
    return new Promise((resolve) => {
        const srv = net.createServer();
        srv.once('error', () => resolve(false));
        srv.once('listening', () => srv.close(() => resolve(true)));
        srv.listen(port, '127.0.0.1'); // same address the containers use
    });
}

async function getFreePort() {
    for (let p = 5000; p < 6000; p++) {
        if (reservedPorts.has(p)) continue;
        if (await isFree(p)) {
            reservedPorts.add(p);
            return p;
        }
    }
    throw new Error('No free port available');
}

// run a command, send each output line to the job logs, kill it on timeout
function runLogged(job, cmd, args, timeoutMs) {
    return new Promise((resolve, reject) => {
        const child = spawn(cmd, args, { shell: false });
        let timedOut = false;
        const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);

        const onData = (chunk) => {
            chunk.toString().split(/\r?\n/).filter(Boolean).forEach((line) => job.log(line));
        };
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        child.on('error', (err) => { clearTimeout(timer); reject(err); });
        child.on('close', (code) => {
            clearTimeout(timer);
            if (timedOut) return reject(new Error(`${cmd} timed out after ${timeoutMs / 1000}s`));
            if (code !== 0) return reject(new Error(`${cmd} exited with code ${code}`));
            resolve();
        });
    });
}

async function startContainer(job, name, image, port) {
    await job.log('Starting container...');
    await run('docker', containerArgs(name, image, port));

    await sleep(3000); // health check: is it still alive after 3s?
    let alive = false;
    try {
        const out = await run('docker', ['inspect', '-f', '{{.State.Running}}', name]);
        alive = out.stdout.trim() === 'true';
    } catch { alive = false; }
    if (!alive) throw new Error('App crashed right after starting');
    await job.log(`App is running on http://localhost:${port}`);
}

// the slug always comes from the deployment's owner, never from another user's app
async function slugFor(deploymentId) {
    const { rows } = await pool.query(
        'SELECT user_id, repo_url, dockerfile_dir FROM deployments WHERE id = $1',
        [deploymentId]
    );
    if (!rows[0]) throw new Error('Deployment not found');
    return makeSlug(rows[0].user_id, rows[0].repo_url, rows[0].dockerfile_dir);
}

// the new version is live: stop older running versions of the same user's same app
async function stopOlderVersions(job, slug, deploymentId) {
    try {
        const { rows } = await pool.query(
            `SELECT id, container_name, user_id, repo_url, dockerfile_dir FROM deployments
     WHERE user_id = (SELECT user_id FROM deployments WHERE id = $1) AND status = 'running' AND id < $1`,
            [deploymentId]
        );
        // compare the app itself, so versions saved with an old-style URL are stopped too
        const old = rows.filter((r) => makeSlug(r.user_id, r.repo_url, r.dockerfile_dir) === slug);
        for (const o of old) {
            try { await run('docker', ['stop', o.container_name]); } catch { /* already gone */ }
            await pool.query(`UPDATE deployments SET status = 'stopped' WHERE id = $1`, [o.id]);
            await job.log(`Stopped previous version #${o.id}`);
        }
    } catch (e) {
        await job.log(`Could not clean up old versions: ${e.message}`);
    }
}

async function handleDeploy(job) {
    const { deploymentId, repoUrl, dockerfileDir } = job.data;
    const workRoot = path.join(__dirname, '..', 'workspace');
    const dir = path.join(workRoot, `job-${job.id}`);
    const image = `pz-dep-${deploymentId}`;
    const name = `pz-${deploymentId}-${Date.now()}`;
    let port;

    try {
        await pool.query(`UPDATE deployments SET status = 'building' WHERE id = $1`, [deploymentId]);
        fs.mkdirSync(workRoot, { recursive: true });

        await job.log('Cloning repository...');
        await runLogged(job, 'git', ['clone', '--depth', '1', repoUrl, dir], 60_000);

        await job.log('Scanning for secrets and risky patterns...');
        const scan = scanDirectory(dir, dockerfileDir || '.');
        await job.log(`Scan complete: ${scan.findings.length} finding(s) in ${scan.scannedFiles} files`);
        for (const f of scan.findings) {
            await job.log(`[${f.severity}] ${f.name} (${f.file}:${f.line})`);
        }
        await pool.query('UPDATE deployments SET scan = $1 WHERE id = $2', [JSON.stringify(scan.findings), deploymentId]);
        if (scan.blocked) throw new Error('Blocked: critical security finding (possible leaked secret)');

        const context = path.resolve(dir, dockerfileDir || '.');
        if (!context.startsWith(path.resolve(dir))) throw new Error('Folder is outside the repo');
        if (!fs.existsSync(context)) throw new Error(`Folder not found in repo: ${dockerfileDir}`);

        await job.log('Building image...');
        await runLogged(job, 'docker', ['build', '--progress=plain', '-t', image, context], 180_000);

        const slug = await slugFor(deploymentId);
        port = await getFreePort();
        await startContainer(job, name, image, port);

        await pool.query(
            `UPDATE deployments SET status = 'running', container_name = $1, image = $2, url = $3, slug = $4 WHERE id = $5`,
            [name, image, `http://localhost:${port}`, slug, deploymentId]
        );
        await stopOlderVersions(job, slug, deploymentId);

        return { url: `http://localhost:${port}` };
    } catch (err) {
        await pool.query(`UPDATE deployments SET status = 'failed', error = $1 WHERE id = $2`, [err.message, deploymentId]);
        throw err;
    } finally {
        if (port) reservedPorts.delete(port);
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

async function handleRollback(job) {
    const { deploymentId, image } = job.data;
    const name = `${image}-r${Date.now()}`;
    let port;
    try {
        await pool.query(`UPDATE deployments SET status = 'building' WHERE id = $1`, [deploymentId]);
        await job.log(`Rolling back to image ${image}...`);
        port = await getFreePort();
        await startContainer(job, name, image, port);
        await job.log('Rollback complete');

        const slug = await slugFor(deploymentId);
        await pool.query(
            `UPDATE deployments SET status = 'running', container_name = $1, url = $2, slug = $3 WHERE id = $4`,
            [name, `http://localhost:${port}`, slug, deploymentId]
        );
        await stopOlderVersions(job, slug, deploymentId);

        return { url: `http://localhost:${port}` };
    } catch (err) {
        await pool.query(`UPDATE deployments SET status = 'failed', error = $1 WHERE id = $2`, [err.message, deploymentId]);
        throw err;
    } finally {
        if (port) reservedPorts.delete(port);
    }
}

const worker = new Worker(
    'deploys',
    (job) => (job.name === 'rollback' ? handleRollback(job) : handleDeploy(job)),
    { connection, concurrency: 2 }
);

worker.on('failed', (job, err) => console.log(`Job ${job && job.id} failed: ${err.message}`));
worker.on('completed', (job) => console.log(`Job ${job.id} completed`));
console.log('Worker waiting for jobs...');