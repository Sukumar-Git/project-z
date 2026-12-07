const API = 'http://localhost:4000';
const REPO = 'https://github.com/Sukumar-Git/project-z';
const FOLDER = 'experiments/hello-app';
const COUNT = Number(process.argv[2] || 6);

const get = async (p) => (await fetch(API + p)).json();

(async () => {
    const before = await get('/deployments');
    const lastId = before.reduce((m, d) => Math.max(m, d.id), 0);

    console.log(`Submitting ${COUNT} deploys at once...`);
    const t0 = performance.now();
    const results = await Promise.all(
        Array.from({ length: COUNT }, () =>
            fetch(API + '/deploy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ repoUrl: REPO, dockerfileDir: FOLDER }),
            })
        )
    );
    console.log(`All accepted in ${(performance.now() - t0).toFixed(0)} ms. Status codes: ${results.map((r) => r.status).join(', ')}`);

    let maxBuilding = 0;
    const finishedAt = {};
    while (true) {
        const mine = (await get('/deployments')).filter((d) => d.id > lastId);
        const building = mine.filter((d) => d.status === 'building').length;
        maxBuilding = Math.max(maxBuilding, building);

        const counts = {};
        mine.forEach((d) => (counts[d.status] = (counts[d.status] || 0) + 1));
        console.log(((performance.now() - t0) / 1000).toFixed(0) + 's', JSON.stringify(counts));

        mine.forEach((d) => {
            if ((d.status === 'running' || d.status === 'failed') && !finishedAt[d.id]) {
                finishedAt[d.id] = performance.now();
            }
        });

        if (mine.length >= COUNT && Object.keys(finishedAt).length >= COUNT) break;
        await new Promise((r) => setTimeout(r, 2000));
    }

    console.log('---------------------------');
    console.log(`All ${COUNT} deploys finished in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    console.log(`Max building at the same time: ${maxBuilding} (worker limit is 2)`);
})();
