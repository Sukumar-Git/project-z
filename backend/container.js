// "docker run" arguments for a deployed app (untrusted code, so everything is locked down)
function containerArgs(name, image, port) {
    return [
        'run', '-d', '--rm',
        '--name', name,
        '--network', 'pz-apps',
        '-p', `127.0.0.1:${port}:3000`, // only this machine: visitors must use the proxy
        '--user', '1000:1000',
        '--memory=256m', '--memory-swap=256m',
        '--cpus=0.5',
        '--pids-limit=100',
        '--read-only', '--tmpfs', '/tmp',
        '--cap-drop=ALL',
        '--security-opt', 'no-new-privileges',
        '--pull=never',
        image,
    ];
}

module.exports = { containerArgs };
