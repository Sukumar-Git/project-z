import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ShieldCheck, ShieldAlert, ChevronDown } from 'lucide-react';

const ORDER = ['critical', 'high', 'medium', 'low'];

export default function SecurityPanel({ scan }) {
    const [open, setOpen] = useState(false);
    const clean = scan.length === 0;
    const worst = ORDER.find((level) => scan.some((f) => f.severity === level));
    const Icon = clean ? ShieldCheck : ShieldAlert;
    const label = clean
        ? 'Security scan: clean'
        : `${scan.length} security finding${scan.length > 1 ? 's' : ''}`;

    return (
        <div className="sec">
            <button
                className={`sec-chip ${clean ? 'clean' : worst}`}
                onClick={() => !clean && setOpen(!open)}
            >
                <Icon size={14} />
                {label}
                {!clean && (
                    <motion.span animate={{ rotate: open ? 180 : 0 }} style={{ display: 'inline-flex' }}>
                        <ChevronDown size={14} />
                    </motion.span>
                )}
            </button>

            <AnimatePresence initial={false}>
                {open && (
                    <motion.div
                        className="sec-list"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25 }}
                    >
                        {scan.map((f, i) => (
                            <div className="sec-row" key={i}>
                                <span className={`sev ${f.severity}`}>{f.severity}</span>
                                <span>{f.name}</span>
                                <span className="sec-file">
                                    {f.file}:{f.line}
                                </span>
                            </div>
                        ))}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}