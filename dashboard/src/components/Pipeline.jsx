import { motion } from 'framer-motion';
import { Check, Loader2, X } from 'lucide-react';

const STEPS = ['Queued', 'Clone', 'Scan', 'Build', 'Start', 'Live'];
const LIVE = STEPS.length - 1;

export function stageFromLogs(logs = []) {
    const text = logs.join('\n');
    if (text.includes('App is running') || text.includes('Rollback complete')) return LIVE;
    if (text.includes('Starting container') || text.includes('Rolling back')) return 4;
    if (text.includes('Building image')) return 3;
    if (text.includes('Scanning for secrets')) return 2;
    if (text.includes('Cloning repository')) return 1;
    return 0;
}

export default function Pipeline({ stage, failed = false }) {
    return (
        <div className="pipeline">
            {STEPS.map((label, i) => {
                const state =
                    stage === LIVE || i < stage ? 'done' : i === stage ? (failed ? 'failed' : 'active') : 'pending';
                const filled = stage === LIVE || i < stage;

                return (
                    <div className="pstep-wrap" key={label}>
                        <div className={`pstep ${state}`}>
                            <motion.div className="pcircle" animate={{ scale: state === 'active' ? 1.1 : 1 }}>
                                {state === 'done' && <Check size={14} />}
                                {state === 'active' && <Loader2 size={14} className="spin" />}
                                {state === 'failed' && <X size={14} />}
                            </motion.div>
                            <span>{label}</span>
                        </div>

                        {i < STEPS.length - 1 && (
                            <div className="pline">
                                <motion.div
                                    className="pfill"
                                    initial={false}
                                    animate={{ width: filled ? '100%' : '0%' }}
                                    transition={{ duration: 0.5 }}
                                />
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}