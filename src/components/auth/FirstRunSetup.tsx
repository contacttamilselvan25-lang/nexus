import React, { useState } from 'react';
import { Eye, EyeOff, HardDrive, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { NexusLogo } from '../common/NexusLogo';

export const FirstRunSetup: React.FC = () => {
  const { setupWorkspace } = useAuth();
  const { showToast } = useToast();

  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.trim().length === 0 || password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password.length > 128) {
      setError('Password cannot exceed 128 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await setupWorkspace(password, displayName.trim() || undefined);
      showToast('Workspace initialized', 'success', 'Your local NEXUS vault is now locked with your password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize workspace');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen nexus-grid-bg flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 nexus-glass rounded-nexus p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <NexusLogo size={40} subtitle="LOCAL DIGITAL WORKSPACE" />
            <h1 className="mt-8 font-display text-2xl font-bold text-text-primary tracking-tight">
              Initialize your private local vault
            </h1>
            <p className="mt-3 text-sm text-text-secondary leading-relaxed">
              Create a master password to protect your documents, research notes, projects, and backup archives on this computer.
            </p>
          </div>

          <div className="mt-8 space-y-3.5 pt-6 border-t border-[var(--border-subtle)]">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-accent mt-0.5 shrink-0" />
              <div className="text-xs text-text-secondary leading-relaxed">
                <span className="font-semibold text-text-primary">Cryptographic local auth:</span>{' '}
                Your password is hashed locally using salted scrypt and never leaves this device.
              </div>
            </div>
            <div className="flex items-start gap-3">
              <HardDrive className="w-4 h-4 text-accent mt-0.5 shrink-0" />
              <div className="text-xs text-text-secondary leading-relaxed">
                <span className="font-semibold text-text-primary">Zero cloud dependencies:</span>{' '}
                SQLite database and uploaded files reside strictly inside your local NEXUS folder on localhost.
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 nexus-glass-elevated rounded-nexus p-6 sm:p-8">
          <div className="flex items-center gap-2.5 text-accent text-xs font-mono mb-2">
            <Lock className="w-3.5 h-3.5" />
            <span>FIRST-RUN SETUP</span>
          </div>
          <h2 className="font-display text-xl font-semibold text-text-primary">
            Create workspace password
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Minimum 8 characters. Keep this password safe — there is no external password recovery server.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="setup-display-name" className="block text-xs font-medium text-text-secondary mb-1.5">
                Display name (optional)
              </label>
              <input
                id="setup-display-name"
                data-testid="setup-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g., Dr. Elena Vance"
                autoComplete="name"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm nexus-input"
              />
            </div>

            <div>
              <label htmlFor="setup-password" className="block text-xs font-medium text-text-secondary mb-1.5">
                Master password
              </label>
              <div className="relative">
                <input
                  id="setup-password"
                  data-testid="setup-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                  required
                  className="w-full px-3.5 py-2.5 pr-10 rounded-lg text-sm nexus-input"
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
              <p className="mt-1.5 text-[11px] text-text-muted">
                Length: {password.length} / 8+ characters
              </p>
            </div>

            <div>
              <label htmlFor="setup-confirm-password" className="block text-xs font-medium text-text-secondary mb-1.5">
                Confirm password
              </label>
              <input
                id="setup-confirm-password"
                data-testid="setup-confirm-password"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                autoComplete="new-password"
                required
                className="w-full px-3.5 py-2.5 rounded-lg text-sm nexus-input"
              />
            </div>

            {error && (
              <div
                role="alert"
                data-testid="setup-error"
                className="px-3.5 py-2.5 rounded-lg bg-danger/10 border border-danger/35 text-xs text-danger"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              data-testid="setup-submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg text-sm nexus-btn-primary"
            >
              {submitting ? 'Initializing workspace...' : 'Initialize NEXUS Workspace'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
