import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Rocket, Loader2, Check, AlertCircle } from 'lucide-react';
import { deploy } from '../api.js';

const GITHUB = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(\.git)?$/;

export default function DeployCard({ onDeployed }) {
    const [repoUrl, setRepoUrl] = useState('');
    const [dir, setDir] = useState('');
    const [state, setState] = useState('idle'); // idle | loading | done | error
    const [message, setMessage] = useState('');

    const invalid = repoUrl.trim() !== '' && !GITHUB.test(repoUrl.trim());

    async function submit(e) {
        e.preventDefault();
        if (!GITHUB.test(repoUrl.trim()) || state === 'loading') return;
        setState('loading');
        setMessage('');
        try {
            await deploy(repoUrl.trim(), dir.trim());
            setState('done');
            setRepoUrl('');
            setDir('');
            if (onDeployed) onDeployed();
            setTimeout(() => setState('idle'), 1800);
        } catch (err) {
            setState('error');
            setMessage(err.message || 'Could not start the deploy');
            setTimeout(() => setState('idle'), 3000);
        }
    }

    return (
        <form className="dc" onSubmit={submit}>
            <div className="dc-row">
                <label className="dc-field dc-grow">
                    <span>GitHub repository</span>
                    <input
                        type="text"
                        name="repo"
                        autoComplete="off"
                        placeholder="https://github.com/user/repo"
                        value={repoUrl}
                        onChange={(e) => setRepoUrl(e.target.value)}
                        className={invalid ? 'bad' : ''}
                    />
                </label>

                <label className="dc-field dc-folder">
                    <span>Dockerfile folder</span>
                    <input
                        type="text"
                        name="folder"
                        autoComplete="off"
                        placeholder="Repo root (or e.g. app/server)"
                        value={dir}
                        onChange={(e) => setDir(e.target.value)}
                    />
                </label>
            </div>

            <AnimatePresence>
                {(invalid || message) && (
                    <motion.div
                        className="dc-msg"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                    >
                        <AlertCircle size={14} />
                        {invalid ? 'Use a link like https://github.com/user/repo' : message}
                    </motion.div>
                )}
            </AnimatePresence>

            <motion.button
                type="submit"
                className={`dc-btn ${state}`}
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.98 }}
                disabled={state === 'loading' || repoUrl.trim() === '' || invalid}
            >
                {state === 'loading' && <Loader2 size={16} className="spin" />}
                {state === 'done' && <Check size={16} />}
                {(state === 'idle' || state === 'error') && <Rocket size={16} />}
                {state === 'loading' ? 'Starting...' : state === 'done' ? 'Queued!' : 'Deploy'}
            </motion.button>
        </form>
    );
}