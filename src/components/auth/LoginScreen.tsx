import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { NexusLogo } from '../common/NexusLogo';

export const LoginScreen: React.FC = () => {
  const { login } = useAuth();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!password) {
      setError('Enter your workspace password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid workspace password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen nexus-grid-bg flex items-center justify-center p-4">
      <div className="w-full max-w-md nexus-glass-elevated rounded-nexus p-6 sm:p-8 shadow-glass">
        <div className="flex flex-col items-center text-center">
          <NexusLogo size={42} subtitle="LOCAL VAULT LOCKED" />
          <h1 className="mt-6 font-display text-xl font-bold text-text-primary">
            Unlock NEXUS Workspace
          </h1>
          <p className="mt-1.5 text-xs text-text-secondary">
            Enter your password to access local files, notes, and research projects.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="login-password" className="block text-xs font-medium text-text-secondary mb-1.5">
              Workspace password
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password"
                data-testid="login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                autoComplete="current-password"
                autoFocus
                required
                className="w-full pl-9 pr-10 py-2.5 rounded-lg text-sm nexus-input"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text-primary"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              data-testid="login-error"
              className="px-3.5 py-2.5 rounded-lg bg-danger/10 border border-danger/35 text-xs text-danger"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            data-testid="login-submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg text-sm nexus-btn-primary inline-flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4" />
            <span>{submitting ? 'Unlocking...' : 'Unlock workspace'}</span>
          </button>
        </form>

        <p className="mt-6 text-center text-[11px] font-mono text-text-muted">
          Bound locally to 127.0.0.1 · Session secured
        </p>
      </div>
    </div>
  );
};
