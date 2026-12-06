import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const ICONS = { success: CheckCircle2, error: AlertCircle, info: Info };

export default function Toasts({ toasts, onDismiss }) {
    return (
        <div className="toasts">
            <AnimatePresence>
                {toasts.map((t) => {
                    const Icon = ICONS[t.type] || Info;
                    return (
                        <motion.div
                            key={t.id}
                            layout
                            className={`toast ${t.type}`}
                            initial={{ opacity: 0, x: 40, scale: 0.95 }}
                            animate={{ opacity: 1, x: 0, scale: 1 }}
                            exit={{ opacity: 0, x: 40 }}
                            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                        >
                            <Icon size={18} />
                            <span>{t.message}</span>
                            <button className="icon-btn" onClick={() => onDismiss(t.id)}>
                                <X size={14} />
                            </button>
                        </motion.div>
                    );
                })}
            </AnimatePresence>
        </div>
    );
}