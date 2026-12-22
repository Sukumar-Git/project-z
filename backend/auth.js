require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { pool } = require('./db');

const SECRET = process.env.JWT_SECRET;
if (!SECRET) throw new Error('JWT_SECRET is missing in .env');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function initAuth() {
    await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);
    await pool.query('ALTER TABLE deployments ADD COLUMN IF NOT EXISTS user_id INTEGER');
}

function hashPassword(password) {
    const salt = crypto.randomBytes(16);
    const key = crypto.scryptSync(password, salt, 64);
    return `${salt.toString('hex')}:${key.toString('hex')}`;
}

function verifyPassword(password, stored) {
    const [saltHex, keyHex] = stored.split(':');
    const key = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
    const expected = Buffer.from(keyHex, 'hex');
    return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

const signToken = (user) => jwt.sign({ id: user.id, email: user.email }, SECRET, { expiresIn: '7d' });

// protects a route: needs "Authorization: Bearer <token>"
function requireAuth(req, res, next) {
    const header = req.get('Authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    try {
        req.user = jwt.verify(token, SECRET);
        next();
    } catch {
        res.status(401).json({ error: 'Please log in' });
    }
}

// simple brute-force guard: 10 tries per 15 minutes per key (login: IP + email, signup: IP)
const attempts = new Map();
function tooManyTries(key) {
    const now = Date.now();
    const list = (attempts.get(key) || []).filter((t) => now - t < 15 * 60 * 1000);
    list.push(now);
    attempts.set(key, list);
    return list.length > 10;
}

const authRouter = express.Router();

authRouter.post('/auth/signup', async (req, res) => {
    // counted per IP before the invite code is checked, so the code can't be guessed by brute force
    if (tooManyTries(`signup|${req.ip}`)) return res.status(429).json({ error: 'Too many attempts, try later' });

    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email' });
    const invite = String(req.body.inviteCode || '').trim();
    if (process.env.INVITE_CODE && invite !== process.env.INVITE_CODE) {
        return res.status(403).json({ error: 'Invalid invite code' });
    }
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    try {
        const { rows } = await pool.query(
            'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email',
            [email, hashPassword(password)]
        );
        res.json({ token: signToken(rows[0]), user: rows[0] });
    } catch (err) {
        if (err.code === '23505') return res.status(409).json({ error: 'That email is already registered' });
        console.error(err);
        res.status(500).json({ error: 'Could not sign up' });
    }
});

authRouter.post('/auth/login', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (tooManyTries(`${req.ip}|${email}`)) return res.status(429).json({ error: 'Too many attempts, try later' });

    const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    const user = rows[0];
    // same message for "no such user" and "wrong password" so attackers learn nothing
    if (!user || !verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ error: 'Wrong email or password' });
    }
    res.json({ token: signToken(user), user: { id: user.id, email: user.email } });
});

authRouter.get('/auth/me', requireAuth, (req, res) => res.json({ user: req.user }));

module.exports = { authRouter, initAuth, requireAuth };