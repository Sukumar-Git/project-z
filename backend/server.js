require('dotenv').config();
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { deployQueue } = require('./queue');
const { pool, init } = require('./db');

const run = promisify(execFile);
const app = express();

// keep raw bytes: the webhook signature is calculated on them
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(cors({ origin: 'http://localhost:5173' }));

const REPO_RE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(\.git)?$/;
const DIR_RE = /^[\w./-]*$/; // letters, digits, _ . / - only

function cleanDir(input) {
    const dir = String(input || '').trim().replace(/^\.\//, '');
    if (!DIR_RE.test(dir) || dir.includes('..') || dir.startsWith('/')) return null;
    return dir === '.' ? '' : dir;
}

// one place that creates a deployment row + queue job (used by /deploy and the webhook)
async function createDeployment(repoUrl, dockerfileDir) {
    const { rows } = await pool.query(
        `INSERT INTO deployments (repo_url, dockerfile_dir, status) VALUES ($1, $2, 'queued') RETURNING id`,
        [repoUrl, dockerfileDir]
    );
    const id = rows[0].id;
    const job = await deployQueue.add('deploy', { deploymentId: id, repoUrl, dockerfileDir });
    await pool.query('UPDATE deployments SET job_id = $1 WHERE id = $2', [String(job.id), id]);
    return { id, jobId: String(job.id) };
}

app.get('/health', (req, res) => res.json({ ok: true }));

app.post('/deploy', async (req, res) => {
    try {
        const repoUrl = String(req.body.repoUrl || '').trim();
        const dir = cleanDir(req.body.dockerfileDir);
        if (!REPO_RE.test(repoUrl)) return res.status(400).json({ error: 'Invalid GitHub URL' });
        if (dir === null) return res.status(400).json({ error: 'Invalid folder' });
        res.json(await createDeployment(repoUrl, dir));
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Could not queue deploy' });
    }
});

app.get('/deployments', async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM deployments ORDER BY id DESC LIMIT 20');
    res.json(rows);
});

app.post('/deployments/:id/stop', async (req, res) => {
    const { rows } = await pool.query('SELECT container_name FROM deployments WHERE id = $1', [req.params.id]);
    if (!rows[0] || !rows[0].container_name) return res.status(404).json({ error: 'Nothing to stop' });
    try {
        await run('docker', ['stop', rows[0].container_name]);
    } catch { /* already stopped */ }
    await pool.query(`UPDATE deployments SET status = 'stopped' WHERE id = $1`, [req.params.id]);
    res.json({ stopped: true });
});

app.post('/deployments/:id/rollback', async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM deployments WHERE id = $1', [req.params.id]);
    const d = rows[0];
    if (!d || !d.image) return res.status(404).json({ error: 'No saved image to roll back to' });
    const ins = await pool.query(
        `INSERT INTO deployments (repo_url, dockerfile_dir, status, image, rollback_of, slug)
     VALUES ($1, $2, 'queued', $3, $4, $5) RETURNING id`,
        [d.repo_url, d.dockerfile_dir, d.image, d.id, d.slug]
    );
    const job = await deployQueue.add('rollback', { deploymentId: ins.rows[0].id, image: d.image });
    await pool.query('UPDATE deployments SET job_id = $1 WHERE id = $2', [String(job.id), ins.rows[0].id]);
    res.json({ id: ins.rows[0].id, jobId: String(job.id) });
});

app.get('/status/:id', async (req, res) => {
    const job = await deployQueue.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    const state = await job.getState();
    const { rows } = await pool.query('SELECT container_name, error FROM deployments WHERE job_id = $1', [req.params.id]);
    let appState = null;
    if (rows[0] && rows[0].container_name) {
        try {
            const out = await run('docker', ['inspect', '-f', '{{.State.Status}}', rows[0].container_name]);
            appState = out.stdout.trim();
        } catch { appState = 'gone'; }
    }
    res.json({ state, appState, result: job.returnvalue || null, error: rows[0] ? rows[0].error : null });
});

app.get('/logs/:id', async (req, res) => {
    const { logs } = await deployQueue.getJobLogs(req.params.id);
    res.json(logs);
});

// GitHub webhook: redeploy when someone pushes to the default branch
app.post('/webhook/github', async (req, res) => {
    const secret = process.env.WEBHOOK_SECRET;
    const sent = req.get('X-Hub-Signature-256') || '';
    const expected = 'sha256=' + crypto.createHmac('sha256', secret || '').update(req.rawBody || '').digest('hex');
    const ok = sent.length === expected.length && crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(expected));
    if (!secret || !ok) return res.status(401).json({ error: 'Bad signature' });

    if (req.get('X-GitHub-Event') !== 'push') return res.json({ ignored: 'not a push' });
    const repo = req.body.repository;
    if (!repo || req.body.ref !== `refs/heads/${repo.default_branch}`) {
        return res.json({ ignored: 'not the default branch' });
    }

    const url = repo.html_url;
    const { rows } = await pool.query(
        'SELECT dockerfile_dir FROM deployments WHERE (repo_url = $1 OR repo_url = $2) AND rollback_of IS NULL ORDER BY id DESC LIMIT 1',
        [url, url + '.git']
    );
    if (rows.length === 0) return res.json({ ignored: 'repo was never deployed here' });

    const made = await createDeployment(url, rows[0].dockerfile_dir || '');
    res.json({ redeploy: made.id });
});

init().then(() => {
    app.listen(4000, () => console.log('API running on http://localhost:4000'));
});