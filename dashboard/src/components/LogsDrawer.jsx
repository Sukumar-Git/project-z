import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { getLogs } from '../api.js';

const STAGE_LINES = [
    'Cloning repository',
    'Building image',
    'Starting container',
    'Checking app health',
    'App is running',
    'Rolling back',
    'Rollback complete',
];

export default function LogsDrawer({ deployment, onClose }) {
    const [logs, setLogs] = useState([]);
    const endRef = useRef(null);
    const jobId = deployment.job_id;

    useEffect(() => {
        if (!jobId) return undefined;
        let cancelled = false;

        async function load() {
            try {
                const lines = await getLogs(jobId);
                if (!cancelled) setLogs(lines);
            } catch (err) {
                // ignore, we retry on the next tick
            }
        }

        load();
        const timer = setInterval(load, 1500);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [jobId]);

    useEffect(() => {
        endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [logs]);

    useEffect(() => {
        function onKey(event) {
            if (event.key === 'Escape') onClose();
        }
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div className="drawer-root">
            <motion.div
                className="backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={onClose}
            />
            <motion.aside
                className="drawer"
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', stiffness: 320, damping: 34 }}
            >
                <div className="drawer-head">
                    <div>
                        <strong>Logs</strong> <span className="muted">deployment #{deployment.id}</span>
                    </div>
                    <button className="icon-btn" onClick={onClose}>
                        <X size={18} />
                    </button>
                </div>

                <div className="terminal">
                    {logs.length === 0 && <div className="log muted">Waiting for output...</div>}
                    {logs.map((line, i) => {
                        const isStage = STAGE_LINES.some((s) => line.startsWith(s));
                        const cls = isStage ? 'stage' : line.startsWith('#') ? 'dim' : '';
                        return (
                            <div key={i} className={`log ${cls}`}>
                                {line}
                            </div>
                        );
                    })}
                    {deployment.status === 'failed' && deployment.error && (
                        <div className="log fail">{deployment.error}</div>
                    )}
                    <div ref={endRef} />
                </div>
            </motion.aside>
        </div>
    );
}