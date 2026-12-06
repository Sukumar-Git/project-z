import { motion } from 'framer-motion';

export default function ConfirmDialog({ dialog, onCancel, onConfirm }) {
    return (
        <div className="modal-root">
            <motion.div
                className="backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={onCancel}
            />
            <motion.div
                className="modal card"
                initial={{ opacity: 0, scale: 0.94, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            >
                <h3>{dialog.title}</h3>
                <p>{dialog.message}</p>
                <div className="modal-actions">
                    <button className="btn ghost" onClick={onCancel}>
                        Cancel
                    </button>
                    <button className={`btn ${dialog.danger ? 'error' : ''}`} onClick={onConfirm}>
                        {dialog.confirmLabel}
                    </button>
                </div>
            </motion.div>
        </div>
    );
}