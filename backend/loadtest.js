const URL_TO_HIT = process.argv[2] || 'http://localhost:4000/deployments';
const TOTAL = Number(process.argv[3] || 1000);
const CONCURRENCY = Number(process.argv[4] || 50);

const times = [];
let failed = 0;
let sent = 0;

async function worker() {
    while (sent < TOTAL) {
        sent++;
        const start = performance.now();
        try {
            const res = await fetch(URL_TO_HIT);
            await res.text();
            if (!res.ok) failed++;
        } catch {
            failed++;
        }
        times.push(performance.now() - start);
    }
}

function pct(sorted, p) {
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

(async () => {
    console.log(`Hitting ${URL_TO_HIT}: ${TOTAL} requests, ${CONCURRENCY} at a time...`);
    const t0 = performance.now();
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    const seconds = (performance.now() - t0) / 1000;

    times.sort((a, b) => a - b);
    console.log('---------------------------');
    console.log(`Total time : ${seconds.toFixed(2)} s`);
    console.log(`Throughput : ${(TOTAL / seconds).toFixed(0)} requests/sec`);
    console.log(`Failed     : ${failed}`);
    console.log(`p50        : ${pct(times, 50).toFixed(1)} ms`);
    console.log(`p95        : ${pct(times, 95).toFixed(1)} ms`);
    console.log(`p99        : ${pct(times, 99).toFixed(1)} ms`);
    console.log(`max        : ${times[times.length - 1].toFixed(1)} ms`);
})();