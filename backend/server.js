const express = require('express');
const app = express();

app.use(express.json());

app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
});

const { execFile } = require('child_process');
const util = require('util');
const path = require('path');
const run = util.promisify(execFile);

let nextPort = 5000;

app.post('/deploy', async (req, res) => {
    const { repoUrl, dockerfileDir = '.' } = req.body;

    const validUrl = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(\.git)?$/;
    if (!validUrl.test(repoUrl) || dockerfileDir.includes('..')) {
        return res.status(400).json({ error: 'Invalid input' });
    }

    const id = 'app' + Date.now();
    const dir = path.join(__dirname, '..', 'workspace', id);
    const port = nextPort++;

    try {
        await run('git', ['clone', repoUrl, dir]);
        await run('docker', ['build', '-t', id, path.join(dir, dockerfileDir)]);
        await run('docker', ['run', '-d', '--rm', '-p', `${port}:3000`, '--name', id, id]);
        res.json({ id, url: `http://localhost:${port}` });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.listen(4000, () => console.log('Project Z API running on port 4000'));