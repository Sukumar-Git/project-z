require('dotenv').config({ path: __dirname + '/.env' });
const crypto = require('crypto');

const body = JSON.stringify({
    ref: 'refs/heads/main',
    repository: { html_url: 'https://github.com/Sukumar-Git/project-z', default_branch: 'main' },
});
const sig = 'sha256=' + crypto.createHmac('sha256', process.env.WEBHOOK_SECRET).update(body).digest('hex');

(async () => {
    const good = await fetch('http://localhost:4000/webhook/github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': 'push', 'X-Hub-Signature-256': sig },
        body,
    });
    console.log('Signed request :', good.status, await good.text());

    const bad = await fetch('http://localhost:4000/webhook/github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': 'push', 'X-Hub-Signature-256': 'sha256=fake' },
        body,
    });
    console.log('Forged request :', bad.status, await bad.text());
})();