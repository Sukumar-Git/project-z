import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';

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

export default function LogsDrawer({ open, title, logs = [], onClose }) {
    return (
        <AnimatePresence>
            {open && (
                <>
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
                        transition={{ type: 'spring', damping: 28, stiffness: 260 }}
                    >
                        <div className="drawer-head">
                            <strong>{title}</strong>
                            <button className="btn" onClick={onClose}>
                                <X size={14} />
                            </button>
                        </div>
                        <div className="drawer-body">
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
                        </div>
                    </motion.aside>
                </>
            )}
        </AnimatePresence>
    );
}