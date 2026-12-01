const { Worker } = require('bullmq');
const { execFile } = require('child_process');
const util = require('util');
const path = require('path');
const fs = require('fs');
const { connection } = require('./queue');

const run = util.promisify(execFile);
let nextPort = 5000;

const worker = new Worker('deploys', async (job) => {
    const { repoUrl, dockerfileDir } = job.data;
    const id = `app${job.id}-${Date.now()}`;
    const dir = path.join(__dirname, '..', 'workspace', id);
    const port = nextPort++;

    try {
        await run('git', ['clone', '--depth', '1', repoUrl, dir], { timeout: 60000 });

        await run('docker', ['build', '-t', id, path.join(dir, dockerfileDir)], { timeout: 180000 });

        await run('docker', [
            'run', '-d', '--rm',
            '--name', id,
            '-p', `${port}:3000`,
            '--user', '1000:1000',
            '--memory=256m',
            '--cpus=0.5',
            '--pids-limit=100',
            '--read-only',
            '--tmpfs', '/tmp',
            '--cap-drop=ALL',
            '--security-opt', 'no-new-privileges',
            id,
        ]);

        return { id, url: `http://localhost:${port}` };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
}, { connection, concurrency: 2 });

worker.on('completed', (job) => console.log(`Job ${job.id} done`));
worker.on('failed', (job, err) => console.log(`Job ${job.id} failed: ${err.message}`));

console.log('Worker waiting for jobs...');