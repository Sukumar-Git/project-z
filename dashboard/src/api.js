// In production set VITE_API_URL (for example https://api.yourdomain.com) before `npm run build`
const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const KEY = 'pz_token';

function readToken() {
    try {
        return localStorage.getItem(KEY) || '';
    } catch (err) {
        return '';
    }
}

function saveToken(token) {
    try {
        if (token) localStorage.setItem(KEY, token);
        else localStorage.removeItem(KEY);
    } catch (err) {
        /* storage blocked: stay logged in for this page only */
    }
}

export const hasToken = () => Boolean(readToken());

async function request(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    const token = readToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${API}${path}`, { ...options, headers });
    const data = await res.json().catch(() => ({}));

    if (res.status === 401 && token && !path.startsWith('/auth/')) {
        saveToken('');
        window.dispatchEvent(new Event('pz-logout'));
    }
    if (!res.ok) throw new Error(data.error || 'Something went wrong');
    return data;
}

const json = (body) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
});

export async function login(email, password) {
    const data = await request('/auth/login', json({ email, password }));
    saveToken(data.token);
    return data.user;
}

export async function signup(email, password, inviteCode) {
    const data = await request('/auth/signup', json({ email, password, inviteCode }));
    saveToken(data.token);
    return data.user;
}

export const logout = () => saveToken('');
export const getMe = async () => (await request('/auth/me')).user;

export const getDeployments = () => request('/deployments');

export const deploy = (repoUrl, dockerfileDir) => request('/deploy', json({ repoUrl, dockerfileDir }));

export const stopDeployment = (id) => request(`/deployments/${id}/stop`, { method: 'POST' });
export const rollbackDeployment = (id) => request(`/deployments/${id}/rollback`, { method: 'POST' });
export const getLogs = (jobId) => request(`/logs/${jobId}`);
