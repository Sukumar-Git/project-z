const crypto = require('crypto');

// The fixed name used in the URL, like project-z-hello-app-1a2b3c4d.
// The ending is a hash of user + repo + folder, so two users (or two repos with
// the same name) never share a URL, and a redeploy always gets the same one.
function makeSlug(userId, repoUrl, dockerfileDir) {
    const repoPath = repoUrl.replace(/\.git$/, '').toLowerCase(); // GitHub ignores case
    const folders = String(dockerfileDir || '').split('/').filter((p) => p && p !== '.');
    const hash = crypto
        .createHash('sha256')
        .update(JSON.stringify([Number(userId), repoPath, folders]))
        .digest('hex')
        .slice(0, 8);
    const name = [repoPath.split('/').pop(), ...folders]
        .join('-')
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/^-+/, '')
        .slice(0, 50);
    return `${name || 'app'}-${hash}`;
}

module.exports = { makeSlug };
