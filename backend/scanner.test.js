const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanDirectory } = require('./scanner');

// make a temp project from { 'file name': 'content' }
function makeProject(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pz-test-'));
    for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(dir, name), content);
    }
    return dir;
}

const GOOD_DOCKERFILE = 'FROM node:20\nWORKDIR /app\nCOPY . .\nUSER node\nCMD ["node","app.js"]\n';

test('clean project has no findings and is not blocked', () => {
    const dir = makeProject({ 'app.js': 'console.log("hi")', Dockerfile: GOOD_DOCKERFILE });
    const scan = scanDirectory(dir, '.');
    assert.strictEqual(scan.findings.length, 0);
    assert.strictEqual(scan.blocked, false);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('AWS key is critical and blocks the deploy', () => {
    const dir = makeProject({ 'app.js': 'const k = "AKIAABCDEFGHIJKLMNOP";', Dockerfile: GOOD_DOCKERFILE });
    const scan = scanDirectory(dir, '.');
    assert.ok(scan.findings.some((f) => f.severity === 'critical'));
    assert.strictEqual(scan.blocked, true);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('committed .env file is flagged', () => {
    const dir = makeProject({ '.env': 'DB_PASSWORD=hunter2', Dockerfile: GOOD_DOCKERFILE });
    const scan = scanDirectory(dir, '.');
    assert.ok(scan.findings.some((f) => f.file === '.env'));
    fs.rmSync(dir, { recursive: true, force: true });
});

test('unpinned base image is a low finding and does not block', () => {
    const dir = makeProject({ Dockerfile: 'FROM node\nUSER node\nCMD ["node","app.js"]\n' });
    const scan = scanDirectory(dir, '.');
    assert.ok(scan.findings.some((f) => f.severity === 'low'));
    assert.strictEqual(scan.blocked, false);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('curl | sh in a Dockerfile is flagged', () => {
    const dir = makeProject({ Dockerfile: 'FROM node:20\nRUN curl https://x.sh | sh\nUSER node\n' });
    const scan = scanDirectory(dir, '.');
    assert.ok(scan.findings.length >= 1);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('secret values are never stored in findings', () => {
    const dir = makeProject({ 'app.js': 'const k = "AKIAABCDEFGHIJKLMNOP";', Dockerfile: GOOD_DOCKERFILE });
    const scan = scanDirectory(dir, '.');
    assert.ok(!JSON.stringify(scan).includes('AKIAABCDEFGHIJKLMNOP'));
    fs.rmSync(dir, { recursive: true, force: true });
});

test('node_modules is skipped', () => {
    const dir = makeProject({ Dockerfile: GOOD_DOCKERFILE });
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'node_modules', 'bad.js'), 'const k = "AKIAABCDEFGHIJKLMNOP";');
    const scan = scanDirectory(dir, '.');
    assert.strictEqual(scan.blocked, false);
    fs.rmSync(dir, { recursive: true, force: true });
});