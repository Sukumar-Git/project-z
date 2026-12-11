import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Rocket, LogOut } from 'lucide-react';
import DeployCard from './components/DeployCard.jsx';
import DeploymentList from './components/DeploymentList.jsx';
import LogsDrawer from './components/LogsDrawer.jsx';
import Toasts from './components/Toasts.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import AuthScreen from './components/AuthScreen.jsx';
import { getDeployments, getLogs, stopDeployment, rollbackDeployment, getMe, logout, hasToken } from './api.js';

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(hasToken());
  const [deployments, setDeployments] = useState(null);
  const [liveLogs, setLiveLogs] = useState({});
  const [online, setOnline] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [logsId, setLogsId] = useState(null);
  const [dialog, setDialog] = useState(null);
  const lastStatus = useRef(null);

  const toast = useCallback((type, message) => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list, { id, type, message }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4500);
  }, []);

  const dismiss = (id) => setToasts((list) => list.filter((t) => t.id !== id));

  const load = useCallback(async () => {
    try {
      const data = await getDeployments();
      setDeployments(data);
      setOnline(true);

      if (lastStatus.current) {
        for (const d of data) {
          const before = lastStatus.current[d.id];
          if (before && before !== d.status) {
            if (d.status === 'running') toast('success', `Deployment #${d.id} is live`);
            if (d.status === 'failed') toast('error', `Deployment #${d.id} failed`);
          }
        }
      }
      lastStatus.current = Object.fromEntries(data.map((d) => [d.id, d.status]));

      const active = data.filter(
        (d) => d.job_id && (d.status === 'queued' || d.status === 'building')
      );
      const entries = await Promise.all(
        active.map(async (d) => {
          try {
            return [d.job_id, await getLogs(d.job_id)];
          } catch (err) {
            return [d.job_id, []];
          }
        })
      );
      setLiveLogs(Object.fromEntries(entries));
    } catch (err) {
      setOnline(false);
    }
  }, [toast]);

  // on page load: if we have a saved token, find out who it belongs to
  useEffect(() => {
    if (!hasToken()) return;
    getMe()
      .then(setUser)
      .catch(() => logout())
      .finally(() => setChecking(false));
  }, []);

  // the API says the token is no longer valid
  useEffect(() => {
    const onLogout = () => {
      setUser(null);
      setDeployments(null);
    };
    window.addEventListener('pz-logout', onLogout);
    return () => window.removeEventListener('pz-logout', onLogout);
  }, []);

  // only poll the API while logged in
  useEffect(() => {
    if (!user) return undefined;
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [load, user]);

  function doLogout() {
    logout();
    lastStatus.current = null;
    setUser(null);
    setDeployments(null);
    setLogsId(null);
  }

  async function act(id, action, successMessage) {
    setBusyId(id);
    try {
      await action(id);
      toast('success', successMessage);
      await load();
    } catch (err) {
      toast('error', err.message);
    } finally {
      setBusyId(null);
    }
  }

  function askStop(id) {
    setDialog({
      title: `Stop deployment #${id}?`,
      message: 'The app will go offline. You can roll back to it later.',
      confirmLabel: 'Stop app',
      danger: true,
      run: () => act(id, stopDeployment, `Deployment #${id} stopped`),
    });
  }

  function askRollback(id) {
    setDialog({
      title: `Roll back to #${id}?`,
      message: 'Project Z will start the saved version of this deployment on a new port. No rebuild needed.',
      confirmLabel: 'Roll back',
      danger: false,
      run: () => act(id, rollbackDeployment, `Rollback of #${id} queued`),
    });
  }

  function confirm() {
    const { run } = dialog;
    setDialog(null);
    run();
  }

  const logsDeployment = deployments ? deployments.find((d) => d.id === logsId) : null;

  if (checking) return null;
  if (!user) return <AuthScreen onAuthed={setUser} />;

  return (
    <div className="app">
      <motion.header
        className="topbar"
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        <div className="brand">
          <div className="logo">
            <Rocket size={18} />
          </div>
          Project Z
        </div>
        <div className="conn">
          <span className={`dot ${online ? 'live' : 'off'}`} />
          {online ? 'API connected' : 'API offline'}
          <span className="who">{user.email}</span>
          <button className="logout" onClick={doLogout}>
            <LogOut size={13} /> Log out
          </button>
        </div>
      </motion.header>

      <motion.section
        className="hero"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.05 }}
      >
        <h1>Ship it in one click.</h1>
        <p>Paste a GitHub repo. Project Z builds it safely and gives it a live URL.</p>
      </motion.section>

      <DeployCard
        onDeployed={() => {
          toast('success', 'Deployment queued');
          load();
        }}
      />

      <div className="section-title">
        <h2>Deployments</h2>
        <span>{deployments ? `${deployments.length} total` : ''}</span>
      </div>

      <DeploymentList
        deployments={deployments}
        liveLogs={liveLogs}
        busyId={busyId}
        onStop={askStop}
        onRollback={askRollback}
        onLogs={setLogsId}
      />

      <AnimatePresence>
        {logsDeployment && (
          <LogsDrawer key="drawer" deployment={logsDeployment} onClose={() => setLogsId(null)} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {dialog && (
          <ConfirmDialog
            key="dialog"
            dialog={dialog}
            onCancel={() => setDialog(null)}
            onConfirm={confirm}
          />
        )}
      </AnimatePresence>

      <Toasts toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}