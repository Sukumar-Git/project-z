import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Rocket, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { deploy } from '../api.js';

const GITHUB_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(\.git)?$/;

const LABELS = {
    idle: ['Deploy', Rocket],
    loading: ['Queuing...', Loader2],
    success: ['Queued!', CheckCircle2],
    error: ['Try again', AlertCircle],
};

export default function DeployCard({ onDeployed }) {
    const [repoUrl, setRepoUrl] = useState('');
    const [dir, setDir] = useState('.');
    const [state, setState] = useState('idle');
    const [message, setMessage] = useState('');

    const invalid = repoUrl !== '' && !GITHUB_URL.test(repoUrl.trim());
    const [text, Icon] = LABELS[state];

    async function submit(event) {
        event.preventDefault();
        const url = repoUrl.trim();

        if (!GITHUB_URL.test(url) || dir.includes('..')) {
            setState('error');
            setMessage('Enter a valid GitHub repo URL');
            setTimeout(() => setState('idle'), 2000);
            return;
        }

        setState('loading');
        setMessage('');
        try {
            await deploy(url, dir.trim() || '.');
            setState('success');
            setRepoUrl('');
            onDeployed();
        } catch (err) {
            setState('error');
            setMessage(err.message);
        }
        setTimeout(() => setState('idle'), 2200);
    }

    return (
        <motion.form
            className="card deploy-form"
            onSubmit={submit}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.15 }}
        >
            <div className="row">
                <div>
                    <label>GitHub repository</label>
                    <input
                        className={invalid ? 'invalid' : ''}
                        placeholder="https://github.com/user/repo"
                        value={repoUrl}
                        onChange={(e) => setRepoUrl(e.target.value)}
                    />
                </div>
                <div>
                    <label>Dockerfile folder</label>
                    <input value={dir} onChange={(e) => setDir(e.target.value)} />
                </div>
            </div>

            <div className="hint">
                {invalid ? 'Use a link like https://github.com/user/repo' : message}
            </div>

            <motion.button
                type="submit"
                className={`btn ${state}`}
                disabled={state === 'loading'}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
            >
                <AnimatePresence mode="wait">
                    <motion.span
                        key={state}
                        className="btn-label"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.15 }}
                    >
                        <Icon size={16} className={state === 'loading' ? 'spin' : ''} />
                        {text}
                    </motion.span>
                </AnimatePresence>
            </motion.button>
        </motion.form>
    );
}