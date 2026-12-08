require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function init() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS deployments (
      id SERIAL PRIMARY KEY,
      job_id TEXT,
      repo_url TEXT NOT NULL,
      dockerfile_dir TEXT NOT NULL DEFAULT '.',
      status TEXT NOT NULL DEFAULT 'queued',
      container_name TEXT,
      url TEXT,
      error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await pool.query('ALTER TABLE deployments ADD COLUMN IF NOT EXISTS image TEXT');
  await pool.query('ALTER TABLE deployments ADD COLUMN IF NOT EXISTS rollback_of INTEGER');
  await pool.query('ALTER TABLE deployments ADD COLUMN IF NOT EXISTS scan JSONB');
  await pool.query('ALTER TABLE deployments ADD COLUMN IF NOT EXISTS slug TEXT');
}

module.exports = { pool, init };