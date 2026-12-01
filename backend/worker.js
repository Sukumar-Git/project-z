const { Worker } = require('bullmq');
const { spawn, execFile } = require('child_process');
const util = require('util');
const path = require('path');
const fs = require('fs');
const { connection } = require('./queue');
const { pool } = require('./db');

const run = util.promisify(execFile);
let nextPort = 5000;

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

const worker = new Worker('deploys', async (job) => {
    const { repoUrl, dockerfileDir, deploymentId } = job.data;
    const id = `app${job.id}-${Date.now()}`;
    const dir = path.join(__dirname, '..', 'workspace', id);
    const port = nextPort++;

    try {
        await pool.query('UPDATE deployments SET status = $1 WHERE id = $2', ['building', deploymentId]);

        await job.log('Cloning repository...');
        await runLogged(job, 'git', ['clone', '--depth', '1', repoUrl, dir], 60000);

        await job.log('Building image...');
        await runLogged(job, 'docker',
            ['build', '--progress=plain', '-t', id, path.join(dir, dockerfileDir)], 180000);

        await job.log('Starting container...');
        await run('docker', [
            'run', '-d', '--rm',
            '--name', id,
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
            id,
        ]);

        await job.log('Checking app health...');
        await new Promise((resolve) => setTimeout(resolve, 3000));

        let alive = false;
        try {
            const { stdout } = await run('docker', ['inspect', '-f', '{{.State.Running}}', id]);
            alive = stdout.trim() === 'true';
        } catch (err) {
            alive = false;
        }
        if (!alive) throw new Error('App crashed right after starting');

        const url = `http://localhost:${port}`;
        await pool.query(
            'UPDATE deployments SET status = $1, container_name = $2, url = $3 WHERE id = $4',
            ['running', id, url, deploymentId]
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
}, { connection, concurrency: 2 });

worker.on('completed', (job) => console.log(`Job ${job.id} done`));
worker.on('failed', (job, err) => console.log(`Job ${job.id} failed: ${err.message}`));

console.log('Worker waiting for jobs...');