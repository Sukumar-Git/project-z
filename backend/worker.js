const { Worker } = require('bullmq');
const { spawn, execFile } = require('child_process');
const util = require('util');
const path = require('path');
const fs = require('fs');
const net = require('net');
const { connection } = require('./queue');
const { pool } = require('./db');
const { scanDirectory } = require('./scanner');
const run = util.promisify(execFile);
const reservedPorts = new Set();

function isPortFree(port) {
    return new Promise((resolve) => {
        const server = net.createServer();
        server.once('error', () => resolve(false));
        server.once('listening', () => server.close(() => resolve(true)));
        server.listen(port, '0.0.0.0');
    });
}

async function getFreePort() {
    for (let port = 5000; port < 6000; port++) {
        if (reservedPorts.has(port)) continue;
        reservedPorts.add(port);
        if (await isPortFree(port)) return port;
    }
    throw new Error('No free ports');
}

function runLogged(job, cmd, args, timeoutMs) {
    return new Promise((resolve, reject) => {
        const p = spawn(cmd, args);
        const timer = setTimeout(() => {
            p.kill();
            reject(new Error(`${cmd} timed out`));
        }, timeoutMs);

        const onData = (data) =>
            data.toString().split('\n').filter(Boolean).forEach((line) => job.log(line));

        p.stdout.on('data', onData);
        p.stderr.on('data', onData);
        p.on('error', (err) => { clearTimeout(timer); reject(err); });
        p.on('close', (code) => {
            clearTimeout(timer);
            code === 0 ? resolve() : reject(new Error(`${cmd} exited with code ${code}`));
        });
    });
}

// Starts a locked-down container from an image and checks it stays alive
async function startContainer(job, name, image, port) {
    await job.log('Starting container...');
    await run('docker', [
        'run', '-d', '--rm',
        '--pull=never',
        '--name', name,
        '-p', `${port}:3000`,
        '--user', '1000:1000',
        '--memory=256m',
        '--memory-swap=256m',
        '--cpus=0.5',
        '--pids-limit=100',
        '--read-only',
        '--tmpfs', '/tmp',
        '--cap-drop=ALL',
        '--security-opt', 'no-new-privileges',
        image,
    ]);

    await job.log('Checking app health...');
    await new Promise((resolve) => setTimeout(resolve, 3000));

    let alive = false;
    try {
        const { stdout } = await run('docker', ['inspect', '-f', '{{.State.Running}}', name]);
        alive = stdout.trim() === 'true';
    } catch (err) {
        alive = false;
    }
    if (!alive) throw new Error('App crashed right after starting');
}

async function handleDeploy(job) {
    const { repoUrl, dockerfileDir, deploymentId } = job.data;
    const id = `app${job.id}-${Date.now()}`;
    const dir = path.join(__dirname, '..', 'workspace', id);

    try {
        await pool.query('UPDATE deployments SET status = $1 WHERE id = $2', ['building', deploymentId]);

        await job.log('Cloning repository...');
        await runLogged(job, 'git', ['clone', '--depth', '1', repoUrl, dir], 60000);
        await job.log('Scanning for secrets and risky patterns...');
        const scan = scanDirectory(dir, dockerfileDir);
        await job.log(`Scan complete: ${scan.findings.length} finding(s) in ${scan.scannedFiles} files`);
        for (const f of scan.findings) {
            await job.log(`[${f.severity}] ${f.name} (${f.file}:${f.line})`);
        }
        await pool.query('UPDATE deployments SET scan = $1 WHERE id = $2', [JSON.stringify(scan.findings), deploymentId]);
        if (scan.blocked) throw new Error('Blocked: critical security finding (possible leaked secret)');

        await job.log('Building image...');
        await runLogged(job, 'docker',
            ['build', '--progress=plain', '-t', id, path.join(dir, dockerfileDir)], 180000);

        const port = await getFreePort();
        await startContainer(job, id, id, port);

        const url = `http://localhost:${port}`;
        await pool.query(
            'UPDATE deployments SET status = $1, container_name = $2, image = $3, url = $4 WHERE id = $5',
            ['running', id, id, url, deploymentId]
        );

        await job.log('App is running.');
        return { id, url };
    } catch (err) {
        await pool.query(
            'UPDATE deployments SET status = $1, error = $2 WHERE id = $3',
            ['failed', err.message, deploymentId]
        );
        throw err;
    } finally {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
}

async function handleRollback(job) {
    const { deploymentId, image } = job.data;
    const id = `${image}-r${Date.now()}`;

    try {
        await pool.query('UPDATE deployments SET status = $1 WHERE id = $2', ['building', deploymentId]);
        await job.log(`Rolling back to saved version ${image}...`);

        const port = await getFreePort();
        await startContainer(job, id, image, port);

        const url = `http://localhost:${port}`;
        await pool.query(
            'UPDATE deployments SET status = $1, container_name = $2, url = $3 WHERE id = $4',
            ['running', id, url, deploymentId]
        );

        await job.log('Rollback complete, app is running.');
        return { id, url };
    } catch (err) {
        await pool.query(
            'UPDATE deployments SET status = $1, error = $2 WHERE id = $3',
            ['failed', err.message, deploymentId]
        );
        throw err;
    }
}

const worker = new Worker('deploys', async (job) => {
    if (job.name === 'rollback') return handleRollback(job);
    return handleDeploy(job);
}, { connection, concurrency: 2 });

worker.on('completed', (job) => console.log(`Job ${job.id} done`));
worker.on('failed', (job, err) => console.log(`Job ${job.id} failed: ${err.message}`));

console.log('Worker waiting for jobs...');