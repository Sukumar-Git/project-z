const net = require('net');
const http = require('http');

const targets = [];
for (let i = 1; i <= 10; i++) for (const port of [5432, 6379]) targets.push(['172.17.0.' + i, port]);
targets.push(['host.docker.internal', 6379], ['host.docker.internal', 5432]);

function probe(host, port) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port, timeout: 800 });
    s.on('connect', () => { s.destroy(); resolve(host + ':' + port + ' REACHABLE'); });
    s.on('timeout', () => { s.destroy(); resolve(null); });
    s.on('error', () => resolve(null));
  });
}

let report = 'scanning...';
Promise.all(targets.map((t) => probe(t[0], t[1]))).then((r) => {
  const hits = r.filter(Boolean);
  report = hits.length ? 'DANGER, reached:\n' + hits.join('\n') : 'Safe: could not reach pg or redis';
  console.log(report);
});
http.createServer((q, res) => res.end(report)).listen(3000);
