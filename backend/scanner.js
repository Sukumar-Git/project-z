const fs = require('fs');
const path = require('path');

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'vendor']);
const MAX_FILE_SIZE = 1024 * 1024;
const MAX_FILES = 5000;

const SECRET_RULES = [
    { id: 'private-key', name: 'Private key', severity: 'critical', regex: /-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
    { id: 'aws-access-key', name: 'AWS access key', severity: 'critical', regex: /\bAKIA[0-9A-Z]{16}\b/ },
    { id: 'github-token', name: 'GitHub token', severity: 'critical', regex: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
    {
        id: 'hardcoded-secret',
        name: 'Hardcoded secret',
        severity: 'high',
        regex: /(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*['"][^'"\s]{8,}['"]/i,
    },
];

function walk(dir, files = []) {
    if (files.length >= MAX_FILES) return files;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (!SKIP_DIRS.has(entry.name)) walk(full, files);
        } else if (entry.isFile()) {
            files.push(full);
        }
    }
    return files;
}

function scanFile(full, root) {
    const rel = path.relative(root, full).split(path.sep).join('/');
    const base = path.basename(full);
    const findings = [];

    if (/^\.env(\..+)?$/.test(base) && !/example|sample|template/i.test(base)) {
        findings.push({ rule: 'env-file', name: 'Environment file committed', severity: 'high', file: rel, line: 1 });
    }

    if (fs.statSync(full).size > MAX_FILE_SIZE) return findings;
    const buffer = fs.readFileSync(full);
    if (buffer.includes(0)) return findings; // binary file, skip

    const lines = buffer.toString('utf8').split(/\r?\n/);
    lines.forEach((text, index) => {
        for (const rule of SECRET_RULES) {
            if (rule.regex.test(text)) {
                findings.push({ rule: rule.id, name: rule.name, severity: rule.severity, file: rel, line: index + 1 });
            }
        }
    });
    return findings;
}

function scanDockerfile(dockerfilePath, root) {
    if (!fs.existsSync(dockerfilePath)) return [];
    const rel = path.relative(root, dockerfilePath).split(path.sep).join('/');
    const findings = [];
    const add = (rule, name, severity, line) => findings.push({ rule, name, severity, file: rel, line });

    fs.readFileSync(dockerfilePath, 'utf8').split(/\r?\n/).forEach((raw, index) => {
        const text = raw.trim();
        const line = index + 1;

        if (/(curl|wget)[^|]*\|\s*(sudo\s+)?(sh|bash)\b/i.test(text)) {
            add('pipe-to-shell', 'Downloads a script and runs it blindly', 'high', line);
        }
        if (/^ADD\s+https?:\/\//i.test(text)) {
            add('add-remote', 'ADD from a remote URL', 'medium', line);
        }
        if (/chmod\s+(-R\s+)?0?777/.test(text)) {
            add('chmod-777', 'World-writable permissions (777)', 'medium', line);
        }
        if (/^USER\s+root\s*$/i.test(text)) {
            add('user-root', 'Runs as root', 'low', line);
        }

        const from = text.match(/^FROM\s+(--\S+\s+)?(\S+)/i);
        if (from) {
            const image = from[2];
            const unpinned = !image.includes(':') && !image.includes('@');
            if (image !== 'scratch' && !image.includes('$') && (unpinned || image.endsWith(':latest'))) {
                add('unpinned-image', 'Base image is not pinned to a version', 'low', line);
            }
        }
    });
    return findings;
}

function scanDirectory(root, dockerfileDir = '.') {
    const files = walk(root);
    const findings = [];

    for (const file of files) findings.push(...scanFile(file, root));
    findings.push(...scanDockerfile(path.join(root, dockerfileDir, 'Dockerfile'), root));

    const order = { critical: 0, high: 1, medium: 2, low: 3 };
    findings.sort((a, b) => order[a.severity] - order[b.severity]);

    return {
        scannedFiles: files.length,
        findings,
        blocked: findings.some((f) => f.severity === 'critical'),
    };
}

module.exports = { scanDirectory };

if (require.main === module) {
    const result = scanDirectory(process.argv[2], process.argv[3] || '.');
    console.log(JSON.stringify(result, null, 2));
}