import { AnimatePresence, motion } from 'framer-motion';
import { ExternalLink, Square, Undo2, Loader2, Inbox, Terminal } from 'lucide-react';
import Pipeline, { stageFromLogs } from './Pipeline.jsx';

function repoName(url) {
    return url.replace('https://github.com/', '').replace(/\.git$/, '');
}

function timeAgo(iso) {
    const seconds = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
}

function Badge({ status }) {
    return (
        <span className={`badge ${status}`}>
            <span className="dot" />
            {status}
        </span>
    );
}

export default function DeploymentList({ deployments, liveLogs, busyId, onStop, onRollback, onLogs }) {
    if (deployments === null) {
        return (
            <div className="list">
                <div className="skeleton" />
                <div className="skeleton" />
                <div className="skeleton" />
            </div>
        );
    }

    if (deployments.length === 0) {
        return (
            <div className="card empty">
                <Inbox size={32} />
                <div>No deployments yet. Paste a repo above to launch your first one.</div>
            </div>
        );
    }

    return (
        <div className="list">
            <AnimatePresence initial={false} mode="popLayout">
                {deployments.map((d) => {
                    const busy = busyId === d.id;
                    const active = d.status === 'queued' || d.status === 'building';
                    const canStop = d.status === 'running';
                    const hasVersion = Boolean(d.image || d.container_name);
                    const canRollback = hasVersion && !active;

                    return (
                        <motion.div
                            key={d.id}
                            layout
                            className="card dep"
                            initial={{ opacity: 0, y: 16, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.96 }}
                            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                        >
                            <div className="dep-top">
                                <div className="dep-name">
                                    #{d.id} {repoName(d.repo_url)}
                                    <Badge status={d.status} />
                                </div>

                                <div className="dep-actions">
                                    {d.job_id && (
                                        <motion.button
                                            className="btn ghost"
                                            whileTap={{ scale: 0.95 }}
                                            onClick={() => onLogs(d.id)}
                                        >
                                            <Terminal size={14} />
                                            Logs
                                        </motion.button>
                                    )}
                                    {canStop && (
                                        <motion.button
                                            className="btn ghost danger"
                                            disabled={busy}
                                            whileTap={{ scale: 0.95 }}
                                            onClick={() => onStop(d.id)}
                                        >
                                            {busy ? <Loader2 size={14} className="spin" /> : <Square size={14} />}
                                            Stop
                                        </motion.button>
                                    )}
                                    {canRollback && (
                                        <motion.button
                                            className="btn ghost"
                                            disabled={busy}
                                            whileTap={{ scale: 0.95 }}
                                            onClick={() => onRollback(d.id)}
                                        >
                                            {busy ? <Loader2 size={14} className="spin" /> : <Undo2 size={14} />}
                                            Rollback
                                        </motion.button>
                                    )}
                                </div>
                            </div>

                            <div className="dep-meta">
                                <span>folder: {d.dockerfile_dir}</span>
                                <span>{timeAgo(d.created_at)}</span>
                                {d.rollback_of && <span>rollback of #{d.rollback_of}</span>}
                            </div>

                            {active && <Pipeline stage={stageFromLogs(liveLogs[d.job_id])} />}

                            {d.url && d.status === 'running' && (
                                <a className="url" href={d.url} target="_blank" rel="noreferrer">
                                    {d.url} <ExternalLink size={14} />
                                </a>
                            )}

                            {d.status === 'failed' && d.error && <div className="err">{d.error}</div>}
                        </motion.div>
                    );
                })}
            </AnimatePresence>
        </div>
    );
}