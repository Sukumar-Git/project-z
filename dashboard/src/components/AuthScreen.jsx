import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Rocket, Loader2, AlertCircle } from 'lucide-react';
import { login, signup } from '../api.js';

export default function AuthScreen({ onAuthed }) {
    const [mode, setMode] = useState('login'); // login | signup
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [invite, setInvite] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    async function submit(e) {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            const user = mode === 'login' ? await login(email, password) : await signup(email, password, invite);
            onAuthed(user);
        } catch (err) {
            setError(err.message || 'Something went wrong');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="auth-wrap">
            <motion.form
                className="auth-card"
                onSubmit={submit}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4 }}
            >
                <div className="auth-logo">
                    <Rocket size={20} />
                </div>
                <h1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
                <p className="auth-sub">
                    {mode === 'login' ? 'Log in to manage your deployments.' : 'Deploy your first repo in a minute.'}
                </p>

                <label className="dc-field">
                    <span>Email</span>
                    <input
                        type="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                    />
                </label>

                <label className="dc-field">
                    <span>Password</span>
                    <input
                        type="password"
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        placeholder="At least 8 characters"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={8}
                    />
                </label>

                {mode === 'signup' && (
                    <label className="dc-field">
                        <span>Invite code</span>
                        <input
                            type="text"
                            autoComplete="off"
                            placeholder="Ask the owner for a code"
                            value={invite}
                            onChange={(e) => setInvite(e.target.value)}
                            required
                        />
                    </label>
                )}

                <AnimatePresence>
                    {error && (
                        <motion.div
                            className="dc-msg"
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                        >
                            <AlertCircle size={14} /> {error}
                        </motion.div>
                    )}
                </AnimatePresence>

                <button type="submit" className="dc-btn" disabled={busy}>
                    {busy && <Loader2 size={16} className="spin" />}
                    {mode === 'login' ? 'Log in' : 'Sign up'}
                </button>

                <button
                    type="button"
                    className="auth-switch"
                    onClick={() => {
                        setMode(mode === 'login' ? 'signup' : 'login');
                        setError('');
                    }}
                >
                    {mode === 'login' ? "New here? Create an account" : 'Already have an account? Log in'}
                </button>
            </motion.form>
        </div>
    );
}
