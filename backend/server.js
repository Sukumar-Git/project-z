const express = require('express');
const { execFile } = require('child_process');
const util = require('util');
const { deployQueue } = require('./queue');
const { pool, init } = require('./db');
const cors = require('cors');
const run = util.promisify(execFile);
const app = express();
app.use(express.json());

app.use(cors({ origin: 'http://localhost:5173' }));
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

    const { rows } = await pool.query(
        'INSERT INTO deployments (repo_url, dockerfile_dir) VALUES ($1, $2) RETURNING id',
        [repoUrl, dockerfileDir]
    );
    const deploymentId = rows[0].id;

    const job = await deployQueue.add('deploy', { repoUrl, dockerfileDir, deploymentId });
    await pool.query('UPDATE deployments SET job_id = $1 WHERE id = $2', [job.id, deploymentId]);

    res.json({ deploymentId, jobId: job.id, status: 'queued' });
});

app.get('/deployments', async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM deployments ORDER BY id DESC LIMIT 20');
    res.json(rows);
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
app.post('/deployments/:id/stop', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid id' });

    const { rows } = await pool.query('SELECT * FROM deployments WHERE id = $1', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Deployment not found' });
    if (rows[0].status !== 'running') return res.status(400).json({ error: 'Not running' });

    try {
        await run('docker', ['stop', rows[0].container_name]);
    } catch (err) {
        // already stopped
    }
    await pool.query('UPDATE deployments SET status = $1 WHERE id = $2', ['stopped', id]);
    res.json({ id, status: 'stopped' });
});

app.post('/deployments/:id/rollback', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid id' });

    const { rows } = await pool.query('SELECT * FROM deployments WHERE id = $1', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Deployment not found' });

    const d = rows[0];
    const image = d.image || d.container_name;
    if (!image) return res.status(400).json({ error: 'This deployment has no saved version' });

    const inserted = await pool.query(
        'INSERT INTO deployments (repo_url, dockerfile_dir, image, rollback_of) VALUES ($1, $2, $3, $4) RETURNING id',
        [d.repo_url, d.dockerfile_dir, image, id]
    );
    const newId = inserted.rows[0].id;

    const job = await deployQueue.add('rollback', { deploymentId: newId, image });
    await pool.query('UPDATE deployments SET job_id = $1 WHERE id = $2', [job.id, newId]);

    res.json({ deploymentId: newId, jobId: job.id, status: 'queued' });
});

init().then(() => {
    app.listen(4000, () => console.log('Project Z API running on port 4000'));
});