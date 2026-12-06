const API = 'http://localhost:4000';

async function request(path, options) {
    const res = await fetch(`${API}${path}`, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong');
    return data;
}

export const getDeployments = () => request('/deployments');

export const deploy = (repoUrl, dockerfileDir) =>
    request('/deploy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl, dockerfileDir }),
    });

export const stopDeployment = (id) => request(`/deployments/${id}/stop`, { method: 'POST' });
export const rollbackDeployment = (id) => request(`/deployments/${id}/rollback`, { method: 'POST' });
export const getLogs = (jobId) => request(`/logs/${jobId}`);