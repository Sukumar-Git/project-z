const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanDirectory } = require('./scanner');

// built at runtime so the scanner doesn't flag this test file itself
const FAKE_KEY = 'AKIA' + 'ABCDEFGHIJKLMNOP';

function makeProject(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pz-test-'));
    for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(dir, name), content);
    }
    return dir;
}

const GOOD_DOCKERFILE = 'FROM node:20\nWORKDIR /app\nCOPY . .\nUSER node\nCMD ["node","app.js"]\n';
const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true });

test('clean project has no findings and is not blocked', () => {
    const dir = makeProject({ 'app.js': 'console.log("hi")', Dockerfile: GOOD_DOCKERFILE });
    const scan = scanDirectory(dir, '.');
    assert.strictEqual(scan.findings.length, 0);
    assert.strictEqual(scan.blocked, false);
    cleanup(dir);
});

test('AWS key is critical and blocks the deploy', () => {
    const dir = makeProject({ 'app.js': 'const k = "' + FAKE_KEY + '";', Dockerfile: GOOD_DOCKERFILE });
    const scan = scanDirectory(dir, '.');
    assert.ok(scan.findings.some((f) => f.severity === 'critical'));
    assert.strictEqual(scan.blocked, true);
    cleanup(dir);
});

test('committed .env file is flagged', () => {
    const dir = makeProject({ '.env': 'DB_PASSWORD=hunter2', Dockerfile: GOOD_DOCKERFILE });
    const scan = scanDirectory(dir, '.');
    assert.ok(scan.findings.some((f) => f.file === '.env'));
    cleanup(dir);
});

test('unpinned base image is a low finding and does not block', () => {
    const dir = makeProject({ Dockerfile: 'FROM node\nUSER node\nCMD ["node","app.js"]\n' });
    const scan = scanDirectory(dir, '.');
    assert.ok(scan.findings.some((f) => f.severity === 'low'));
    assert.strictEqual(scan.blocked, false);
    cleanup(dir);
});

test('curl | sh in a Dockerfile is flagged', () => {
    const dir = makeProject({ Dockerfile: 'FROM node:20\nRUN curl https://x.sh | sh\nUSER node\n' });
    const scan = scanDirectory(dir, '.');
    assert.ok(scan.findings.length >= 1);
    cleanup(dir);
});

test('secret values are never stored in findings', () => {
    const dir = makeProject({ 'app.js': 'const k = "' + FAKE_KEY + '";', Dockerfile: GOOD_DOCKERFILE });
    const scan = scanDirectory(dir, '.');
    assert.ok(!JSON.stringify(scan).includes(FAKE_KEY));
    cleanup(dir);
});

test('node_modules is skipped', () => {
    const dir = makeProject({ Dockerfile: GOOD_DOCKERFILE });
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'node_modules', 'bad.js'), 'const k = "' + FAKE_KEY + '";');
    const scan = scanDirectory(dir, '.');
    assert.strictEqual(scan.blocked, false);
    cleanup(dir);
});