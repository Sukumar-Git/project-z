const { Worker } = require('bullmq');
const { execFile } = require('child_process');
const util = require('util');
const path = require('path');
const { connection } = require('./queue');

const run = util.promisify(execFile);
let nextPort = 5000;

const worker = new Worker('deploys', async (job) => {
    const { repoUrl, dockerfileDir } = job.data;
    const id = `app${job.id}-${Date.now()}`;
    const dir = path.join(__dirname, '..', 'workspace', id);
    const port = nextPort++;

    await run('git', ['clone', repoUrl, dir]);
    await run('docker', ['build', '-t', id, path.join(dir, dockerfileDir)]);
    await run('docker', ['run', '-d', '--rm', '-p', `${port}:3000`, '--name', id, id]);

    return { id, url: `http://localhost:${port}` };
}, { connection, concurrency: 2 });

worker.on('completed', (job) => console.log(`Job ${job.id} done`));
worker.on('failed', (job, err) => console.log(`Job ${job.id} failed: ${err.message}`));

console.log('Worker waiting for jobs...');