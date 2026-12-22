process.env.JWT_SECRET = 'test-only';
process.env.INVITE_CODE = 'test-invite';

const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { makeSlug } = require('./slug');
const { containerArgs } = require('./container');
const { pool } = require('./db');
const { authRouter } = require('./auth');

const REPO = 'https://github.com/someone/my-app';

test('two users deploying the same repo get different URLs', () => {
    assert.notStrictEqual(makeSlug(1, REPO, ''), makeSlug(2, REPO, ''));
});

test('two repos with the same name get different URLs', () => {
    assert.notStrictEqual(makeSlug(1, REPO, ''), makeSlug(1, 'https://github.com/other/my-app', ''));
});

test('a redeploy keeps the same URL', () => {
    const slug = makeSlug(1, REPO, '');
    assert.strictEqual(makeSlug(1, `${REPO}.git`, '.'), slug);
    assert.strictEqual(makeSlug(1, 'https://github.com/Someone/My-App', ''), slug);
    assert.strictEqual(makeSlug('1', REPO, null), slug);
});

test('the URL name is valid for a web address', () => {
    const slug = makeSlug(1, `https://github.com/someone/${'Long_name.'.repeat(12)}`, 'a/b_c');
    assert.match(slug, /^[a-z0-9][a-z0-9-]*[a-z0-9]$/);
    assert.ok(slug.length <= 63);
});

test('app ports are only open on this machine', () => {
    const args = containerArgs('name', 'image', 5000);
    assert.strictEqual(args[args.indexOf('-p') + 1], '127.0.0.1:5000:3000');
});

test('signup is blocked after 10 tries, even with the right code', async (t) => {
    t.mock.method(pool, 'query', async () => ({ rows: [{ id: 1, email: 'a@example.com' }] }));
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use(express.json(), authRouter);
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => server.close());

    const signup = async (inviteCode, ip) => {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/auth/signup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
            body: JSON.stringify({ email: 'a@example.com', password: 'long-enough', inviteCode }),
        });
        return res.status;
    };

    for (let i = 0; i < 10; i++) assert.strictEqual(await signup('wrong', '203.0.113.1'), 403);
    assert.strictEqual(await signup('test-invite', '203.0.113.1'), 429);
    assert.strictEqual(await signup('test-invite', '203.0.113.2'), 200); // other visitors are fine
});
