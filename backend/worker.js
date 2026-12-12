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

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reservedPorts = new Set();

function isFree(port) {
    return new Promise((resolve) => {
        const srv = net.createServer();
        srv.once('error', () => resolve(false));
        srv.once('listening', () => srv.close(() => resolve(true)));
        srv.listen(port);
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

// the fixed name used in the URL, like project-z-hello-app
function makeSlug(repoUrl, dockerfileDir) {
    const repo = repoUrl.replace(/\.git$/, '').split('/').pop();
    const parts = [repo, ...String(dockerfileDir || '').split('/')].filter((p) => p && p !== '.');
    return parts.join('-').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 50);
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
    await run('docker', [
        'run', '-d', '--rm',
        '--name', name,
        '--network', 'pz-apps',
        '-p', `${port}:3000`,
        '--user', '1000:1000',
        '--memory=256m', '--memory-swap=256m',
        '--cpus=0.5',
        '--pids-limit=100',
        '--read-only', '--tmpfs', '/tmp',
        '--cap-drop=ALL',
        '--security-opt', 'no-new-privileges',
        '--pull=never',
        image,
    ]);

    await sleep(3000); // health check: is it still alive after 3s?
    let alive = false;
    try {
        const out = await run('docker', ['inspect', '-f', '{{.State.Running}}', name]);
        alive = out.stdout.trim() === 'true';
    } catch { alive = false; }
    if (!alive) throw new Error('App crashed right after starting');
    await job.log(`App is running on http://localhost:${port}`);
}

// the new version is live: stop older running versions with the same name
async function stopOlderVersions(job, slug, deploymentId) {
    if (!slug) return;
    try {
        const old = await pool.query(
            `SELECT id, container_name FROM deployments WHERE slug = $1 AND status = 'running' AND id < $2`,
            [slug, deploymentId]
        );
        for (const o of old.rows) {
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
    const slug = makeSlug(repoUrl, dockerfileDir);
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

        const row = await pool.query('SELECT slug FROM deployments WHERE id = $1', [deploymentId]);
        const slug = row.rows[0] ? row.rows[0].slug : null;
        await pool.query(
            `UPDATE deployments SET status = 'running', container_name = $1, url = $2 WHERE id = $3`,
            [name, `http://localhost:${port}`, deploymentId]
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