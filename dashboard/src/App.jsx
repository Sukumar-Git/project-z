import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Rocket } from 'lucide-react';
import DeployCard from './components/DeployCard.jsx';
import DeploymentList from './components/DeploymentList.jsx';
import { getDeployments, stopDeployment, rollbackDeployment } from './api.js';

export default function App() {
  const [deployments, setDeployments] = useState(null);
  const [online, setOnline] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      setDeployments(await getDeployments());
      setOnline(true);
    } catch (err) {
      setOnline(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function act(id, action) {
    setBusyId(id);
    setNotice('');
    try {
      await action(id);
      await load();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="app">
      <motion.header
        className="topbar"
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        <div className="brand">
          <div className="logo"><Rocket size={18} /></div>
          Project Z
        </div>
        <div className="conn">
          <span className={`dot ${online ? 'live' : 'off'}`} />
          {online ? 'API connected' : 'API offline'}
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

      <DeployCard onDeployed={load} />

      <AnimatePresence>
        {notice && (
          <motion.div
            className="err notice"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            {notice}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="section-title">
        <h2>Deployments</h2>
        <span>{deployments ? `${deployments.length} total` : ''}</span>
      </div>

      <DeploymentList
        deployments={deployments}
        busyId={busyId}
        onStop={(id) => act(id, stopDeployment)}
        onRollback={(id) => act(id, rollbackDeployment)}
      />
    </div>
  );
}