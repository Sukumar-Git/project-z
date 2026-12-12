module.exports = {
    apps: [
        { name: 'pz-api', script: 'server.js', cwd: './backend' },
        { name: 'pz-worker', script: 'worker.js', cwd: './backend' },
        { name: 'pz-proxy', script: 'proxy.js', cwd: './backend' },
    ],
};