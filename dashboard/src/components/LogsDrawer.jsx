import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { getLogs } from '../api.js';

const STAGE_LINES = [
    'Cloning repository',
    'Scanning for secrets',
    'Scan complete',
    'Building image',
    'Starting container',
    'App is running',
    'Rolling back',
    'Rollback complete',
];

export default function LogsDrawer({ deployment, onClose }) {
    const [logs, setLogs] = useState([]);
    const [loaded, setLoaded] = useState(false);
    const endRef = useRef(null);
    const active = deployment.status === 'queued' || deployment.status === 'building';

    useEffect(() => {
        let stop = false;
        async function load() {
            try {
                const lines = await getLogs(deployment.job_id);
                if (!stop) setLogs(Array.isArray(lines) ? lines : []);
            } catch (err) {
                /* keep what we have */
            } finally {
                if (!stop) setLoaded(true);
            }
        }
        load();
        const timer = active ? setInterval(load, 2000) : null;
        return () => {
            stop = true;
            if (timer) clearInterval(timer);
        };
    }, [deployment.job_id, active]);

    useEffect(() => {
        if (endRef.current) endRef.current.scrollIntoView({ block: 'end' });
    }, [logs]);

    return (
        <motion.div
            className="drawer-root"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
        >
            <div className="backdrop" onClick={onClose} />
            <motion.aside
                className="drawer"
                initial={{ x: 80 }}
                animate={{ x: 0 }}
                transition={{ type: 'spring', damping: 28, stiffness: 260 }}
            >
                <div className="drawer-head">
                    <strong>Logs · #{deployment.id}</strong>
                    <button className="btn" onClick={onClose}>
                        <X size={14} />
                    </button>
                </div>
                <div className="terminal">
                    {loaded && logs.length === 0 && <div className="log dim">No logs for this deployment.</div>}
                    {logs.map((line, i) => {
                        const isStage = STAGE_LINES.some((s) => line.includes(s));
                        let cls = isStage ? 'stage' : line.startsWith('#') ? 'dim' : '';
                        if (line.startsWith('[critical]')) cls = 'fail';
                        else if (line.startsWith('[high]')) cls = 'warn';
                        return (
                            <div key={i} className={`log ${cls}`}>
                                {line}
                            </div>
                        );
                    })}
                    <div ref={endRef} />
                </div>
            </motion.aside>
        </motion.div>
    );
}
