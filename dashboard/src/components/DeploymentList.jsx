import { AnimatePresence, motion } from 'framer-motion';
import { ScrollText, Square, RotateCcw, ExternalLink } from 'lucide-react';
import Pipeline, { stageFromLogs } from './Pipeline.jsx';
import SecurityPanel from './SecurityPanel.jsx';

// Address of a running app. With VITE_APP_DOMAIN set (for example yourdomain.com) apps open at
// https://<name>.yourdomain.com. Without it, they open through the local proxy on :8080.
function appUrl(d) {
    if (!d.slug) return d.url;
    const domain = import.meta.env.VITE_APP_DOMAIN;
    return domain ? `https://${d.slug}.${domain}` : `http://${d.slug}.localhost:8080`;
}

export default function DeploymentList({ deployments, liveLogs = {}, busyId, onLogs, onStop, onRollback }) {
    return (
        <div className="list">
            <AnimatePresence initial={false}>
                {(deployments || []).map((d) => {
                    const active = d.status === 'queued' || d.status === 'building';
                    const failed = d.status === 'failed';
                    return (
                        <motion.div
                            key={d.id}
                            layout
                            className="card"
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                        >
                            <div className="card-top">
                                <div>
                                    <div className="card-title">{d.repo_url.replace('https://github.com/', '')}</div>
                                    <div className="card-sub">
                                        {d.dockerfile_dir && d.dockerfile_dir !== '.' ? d.dockerfile_dir : 'repo root'} · #{d.id}
                                    </div>
                                </div>
                                <span className={`badge ${d.status}`}>{d.status}</span>
                            </div>

                            {active && <Pipeline stage={stageFromLogs(liveLogs[d.job_id])} failed={failed} />}
                            {Array.isArray(d.scan) && <SecurityPanel scan={d.scan} />}

                            {d.error && <div className="card-error">{d.error}</div>}

                            <div className="card-actions">
                                {d.url && d.status === 'running' && (
                                    <a className="btn primary" href={appUrl(d)} target="_blank" rel="noreferrer">
                                        <ExternalLink size={14} /> Open
                                    </a>
                                )}
                                <button className="btn" onClick={() => onLogs(d.id)}>
                                    <ScrollText size={14} /> Logs
                                </button>
                                {d.status === 'running' && (
                                    <button className="btn danger" disabled={busyId === d.id} onClick={() => onStop(d.id)}>
                                        <Square size={14} /> Stop
                                    </button>
                                )}
                                {d.image && d.status !== 'running' && !active && (
                                    <button className="btn" disabled={busyId === d.id} onClick={() => onRollback(d.id)}>
                                        <RotateCcw size={14} /> Rollback
                                    </button>
                                )}
                            </div>
                        </motion.div>
                    );
                })}
            </AnimatePresence>
        </div>
    );
}