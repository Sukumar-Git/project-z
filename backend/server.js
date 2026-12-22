require('dotenv').config();
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { deployQueue } = require('./queue');
const { pool, init } = require('./db');
const { authRouter, initAuth, requireAuth } = require('./auth');

const run = promisify(execFile);
const app = express();
// behind a reverse proxy on this machine, use the visitor's real IP (needed for the try limits)
app.set('trust proxy', 'loopback');

// keep raw bytes: the webhook signature is calculated on them
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(cors({ origin: process.env.DASHBOARD_ORIGIN || 'http://localhost:5173' }));
app.use(authRouter);

const REPO_RE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(\.git)?$/;
const DIR_RE = /^[\w./-]*$/; // letters, digits, _ . / - only

const MAX_LIVE_APPS = 3;
const MAX_DEPLOYS_PER_HOUR = 10;

class LimitError extends Error { }

function cleanDir(input) {
    const dir = String(input || '').trim().replace(/^\.\//, '');
    if (!DIR_RE.test(dir) || dir.includes('..') || dir.startsWith('/')) return null;
    return dir === '.' ? '' : dir;
}

const appKey = (repoUrl, dir) => `${repoUrl.replace(/\.git$/, '')}|${dir === '.' ? '' : dir || ''}`;

async function checkLimits(userId, repoUrl, dir) {
    // 1. deploys in the last hour
    const hour = await pool.query(
        `SELECT count(*)::int AS n FROM deployments WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
        [userId]
    );
    if (hour.rows[0].n >= MAX_DEPLOYS_PER_HOUR) {
        throw new LimitError(`Limit reached: ${MAX_DEPLOYS_PER_HOUR} deploys per hour. Try again later.`);
    }

    // 2. live apps (a redeploy of an app you already have is allowed)
    const live = await pool.query(
        `SELECT repo_url, dockerfile_dir FROM deployments
     WHERE user_id = $1 AND status IN ('queued', 'building', 'running')`,
        [userId]
    );
    const apps = new Set(live.rows.map((r) => appKey(r.repo_url, r.dockerfile_dir)));
    if (!apps.has(appKey(repoUrl, dir)) && apps.size >= MAX_LIVE_APPS) {
        throw new LimitError(`Limit reached: ${MAX_LIVE_APPS} live apps. Stop one to deploy another.`);
    }
}

// one place that creates a deployment row + queue job (used by /deploy and the webhook)
async function createDeployment(repoUrl, dockerfileDir, userId) {
    await checkLimits(userId, repoUrl, dockerfileDir);
    const { rows } = await pool.query(
        `INSERT INTO deployments (repo_url, dockerfile_dir, status, user_id) VALUES ($1, $2, 'queued', $3) RETURNING id`,
        [repoUrl, dockerfileDir, userId]
    );
    const id = rows[0].id;
    const job = await deployQueue.add('deploy', { deploymentId: id, repoUrl, dockerfileDir });
    await pool.query('UPDATE deployments SET job_id = $1 WHERE id = $2', [String(job.id), id]);
    return { id, jobId: String(job.id) };
}

// returns the deployment only if it belongs to the logged-in user
async function ownDeployment(id, userId) {
    const { rows } = await pool.query('SELECT * FROM deployments WHERE id = $1 AND user_id = $2', [id, userId]);
    return rows[0] || null;
}

app.get('/health', (req, res) => res.json({ ok: true }));

app.post('/deploy', requireAuth, async (req, res) => {
    try {
        const repoUrl = String(req.body.repoUrl || '').trim();
        const dir = cleanDir(req.body.dockerfileDir);
        if (!REPO_RE.test(repoUrl)) return res.status(400).json({ error: 'Invalid GitHub URL' });
        if (dir === null) return res.status(400).json({ error: 'Invalid folder' });
        res.json(await createDeployment(repoUrl, dir, req.user.id));
    } catch (err) {
        if (err instanceof LimitError) return res.status(429).json({ error: err.message });
        console.error(err);
        res.status(500).json({ error: 'Could not queue deploy' });
    }
});

app.get('/deployments', requireAuth, async (req, res) => {
    const { rows } = await pool.query(
        'SELECT * FROM deployments WHERE user_id = $1 ORDER BY id DESC LIMIT 20',
        [req.user.id]
    );
    res.json(rows);
});

app.post('/deployments/:id/stop', requireAuth, async (req, res) => {
    const d = await ownDeployment(req.params.id, req.user.id);
    if (!d || !d.container_name) return res.status(404).json({ error: 'Nothing to stop' });
    try {
        await run('docker', ['stop', d.container_name]);
    } catch { /* already stopped */ }
    await pool.query(`UPDATE deployments SET status = 'stopped' WHERE id = $1`, [d.id]);
    res.json({ stopped: true });
});

app.post('/deployments/:id/rollback', requireAuth, async (req, res) => {
    const d = await ownDeployment(req.params.id, req.user.id);
    if (!d || !d.image) return res.status(404).json({ error: 'No saved image to roll back to' });
    const ins = await pool.query(
        `INSERT INTO deployments (repo_url, dockerfile_dir, status, image, rollback_of, user_id)
     VALUES ($1, $2, 'queued', $3, $4, $5) RETURNING id`,
        [d.repo_url, d.dockerfile_dir, d.image, d.id, req.user.id]
    );
    const job = await deployQueue.add('rollback', { deploymentId: ins.rows[0].id, image: d.image });
    await pool.query('UPDATE deployments SET job_id = $1 WHERE id = $2', [String(job.id), ins.rows[0].id]);
    res.json({ id: ins.rows[0].id, jobId: String(job.id) });
});

app.get('/status/:id', requireAuth, async (req, res) => {
    const { rows } = await pool.query(
        'SELECT container_name, error FROM deployments WHERE job_id = $1 AND user_id = $2',
        [req.params.id, req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Job not found' });
    const job = await deployQueue.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    const state = await job.getState();
    let appState = null;
    if (rows[0].container_name) {
        try {
            const out = await run('docker', ['inspect', '-f', '{{.State.Status}}', rows[0].container_name]);
            appState = out.stdout.trim();
        } catch { appState = 'gone'; }
    }
    res.json({ state, appState, result: job.returnvalue || null, error: rows[0].error });
});

app.get('/logs/:id', requireAuth, async (req, res) => {
    const { rows } = await pool.query('SELECT id FROM deployments WHERE job_id = $1 AND user_id = $2', [
        req.params.id,
        req.user.id,
    ]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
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

    // redeploy as the same user who deployed this repo last
    const url = repo.html_url;
    const { rows } = await pool.query(
        `SELECT dockerfile_dir, user_id FROM deployments
     WHERE (repo_url = $1 OR repo_url = $2) AND rollback_of IS NULL AND user_id IS NOT NULL
     ORDER BY id DESC LIMIT 1`,
        [url, url + '.git']
    );
    if (rows.length === 0) return res.json({ ignored: 'repo was never deployed here' });

    try {
        const made = await createDeployment(url, rows[0].dockerfile_dir || '', rows[0].user_id);
        res.json({ redeploy: made.id });
    } catch (err) {
        if (err instanceof LimitError) return res.json({ ignored: err.message });
        throw err;
    }
});

init().then(initAuth).then(() => {
    app.listen(4000, () => console.log('API running on http://localhost:4000'));
});