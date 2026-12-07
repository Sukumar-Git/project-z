import { AnimatePresence, motion } from 'framer-motion';
import { ScrollText, Square, RotateCcw, ExternalLink } from 'lucide-react';
import Pipeline, { stageFromLogs } from './Pipeline.jsx';
import SecurityPanel from './SecurityPanel.jsx';

export default function DeploymentList({ deployments, liveLogs = {}, onLogs, onStop, onRollback }) {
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
                                    <a className="btn primary" href={d.url} target="_blank" rel="noreferrer">
                                        <ExternalLink size={14} /> Open
                                    </a>
                                )}
                                <button className="btn" onClick={() => onLogs(d)}>
                                    <ScrollText size={14} /> Logs
                                </button>
                                {d.status === 'running' && (
                                    <button className="btn danger" onClick={() => onStop(d)}>
                                        <Square size={14} /> Stop
                                    </button>
                                )}
                                {d.image && d.status !== 'running' && !active && (
                                    <button className="btn" onClick={() => onRollback(d)}>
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