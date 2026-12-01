const express = require('express');
const { execFile } = require('child_process');
const util = require('util');
const { deployQueue } = require('./queue');

const run = util.promisify(execFile);
const app = express();
app.use(express.json());

async function isRunning(name) {
    try {
        const { stdout } = await run('docker', ['inspect', '-f', '{{.State.Running}}', name]);
        return stdout.trim() === 'true';
    } catch (err) {
        return false;
    }
}

app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
});

app.post('/deploy', async (req, res) => {
    const { repoUrl, dockerfileDir = '.' } = req.body;

    const validUrl = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(\.git)?$/;
    if (!validUrl.test(repoUrl) || dockerfileDir.includes('..')) {
        return res.status(400).json({ error: 'Invalid input' });
    }

    const job = await deployQueue.add('deploy', { repoUrl, dockerfileDir });
    res.json({ jobId: job.id, status: 'queued' });
});

app.get('/status/:id', async (req, res) => {
    const job = await deployQueue.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });

    const state = await job.getState();
    let appState = 'not deployed';
    if (job.returnvalue) {
        appState = (await isRunning(job.returnvalue.id)) ? 'running' : 'stopped';
    }

    res.json({ jobId: job.id, state, appState, result: job.returnvalue, error: job.failedReason });
});

app.get('/logs/:id', async (req, res) => {
    const { logs } = await deployQueue.getJobLogs(req.params.id);
    res.json(logs);
});

app.listen(4000, () => console.log('Project Z API running on port 4000'));