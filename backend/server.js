const express = require('express');
const { deployQueue } = require('./queue');

const app = express();
app.use(express.json());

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
    res.json({ jobId: job.id, state, result: job.returnvalue, error: job.failedReason });
});

app.listen(4000, () => console.log('Project Z API running on port 4000'));