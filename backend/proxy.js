require('dotenv').config();
const http = require('http');
const { pool } = require('./db');

const PORT = 8080;

http
    .createServer(async (req, res) => {
        const slug = (req.headers.host || '').split(':')[0].split('.')[0];

        let row;
        try {
            const { rows } = await pool.query(
                `SELECT url FROM deployments WHERE slug = $1 AND status = 'running' ORDER BY id DESC LIMIT 1`,
                [slug]
            );
            row = rows[0];
        } catch {
            res.writeHead(500);
            return res.end('Proxy error');
        }

        if (!row) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            return res.end(`No running app named "${slug}"`);
        }

        const target = new URL(row.url);
        const upstream = http.request(
            { host: '127.0.0.1', port: target.port, path: req.url, method: req.method, headers: req.headers },
            (up) => {
                res.writeHead(up.statusCode, up.headers);
                up.pipe(res);
            }
        );
        upstream.on('error', () => {
            res.writeHead(502, { 'Content-Type': 'text/plain' });
            res.end('App is not reachable');
        });
        req.pipe(upstream);
    })
    .listen(PORT, () => console.log(`Proxy on http://localhost:${PORT}`));