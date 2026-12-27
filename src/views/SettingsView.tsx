import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  Download,
  HardDrive,
  Info,
  KeyRound,
  Palette,
  Save,
  Upload,
  User,
} from 'lucide-react';
import { api } from '../api/client';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { LoadingSkeleton } from '../components/common/LoadingSkeleton';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import type { NexusTheme, SettingsResponse } from '../types/nexus';
import { formatBytes } from '../utils/format';

const THEMES: { id: NexusTheme; label: string; description: string }[] = [
  { id: 'dark', label: 'Dark Obsidian', description: 'Black & graphite with neon-green accents (default)' },
  { id: 'midnight', label: 'Midnight Slate', description: 'Deep indigo-obsidian glassmorphic surface' },
  { id: 'light', label: 'Laboratory Light', description: 'High-contrast daylight workspace' },
];

export const SettingsView: React.FC = () => {
  const { setProfile, forceRelogin } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();

  const [data, setData] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Profile fields
  const [displayName, setDisplayName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [bio, setBio] = useState('');
  const [avatarColor, setAvatarColor] = useState('#00ff88');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  // Backup import state
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingBackupFile, setPendingBackupFile] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.settings.get();
      setData(res);
      setDisplayName(res.profile.displayName);
      setRoleTitle(res.profile.roleTitle);
      setBio(res.profile.bio);
      setAvatarColor(res.profile.avatarColor || '#00ff88');
      if (res.theme) setTheme(res.theme);
    } catch (err) {
      showToast('Failed to load settings', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [setTheme, showToast]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await api.settings.update({
        displayName: displayName.trim() || 'Operator',
        roleTitle: roleTitle.trim() || 'Workspace Owner',
        bio: bio.trim(),
        avatarColor,
      });
      setProfile({
        displayName: displayName.trim() || 'Operator',
        roleTitle: roleTitle.trim() || 'Workspace Owner',
        bio: bio.trim(),
        avatarColor,
      });
      showToast('Profile saved', 'success');
      await loadSettings();
    } catch (err) {
      showToast('Failed to save profile', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSelectTheme = async (nextTheme: NexusTheme) => {
    setTheme(nextTheme);
    try {
      await api.settings.update({ theme: nextTheme });
      showToast('Theme updated', 'success', nextTheme);
    } catch (err) {
      showToast('Could not persist theme', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      await api.auth.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('Password updated', 'success');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Password update failed');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingBackupFile) return;
    setRestoring(true);
    try {
      const res = await api.backup.import(pendingBackupFile);
      setPendingBackupFile(null);
      if (backupInputRef.current) backupInputRef.current.value = '';
      if (res.requiresRelogin) {
        showToast(
          'Backup restored',
          'info',
          'The restored archive uses a different password. Please sign in again.',
        );
        forceRelogin();
        return;
      }
      showToast('Backup restored cleanly', 'success');
      await loadSettings();
    } catch (err) {
      showToast('Restore failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setRestoring(false);
    }
  };

  if (loading || !data) {
    return <LoadingSkeleton rows={6} />;
  }

  return (
    <div className="space-y-6" data-testid="settings-view">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Profile Settings */}
        <section className="lg:col-span-6 nexus-glass rounded-nexus p-5 space-y-4">
          <div className="flex items-center gap-2 text-accent text-xs font-mono">
            <User className="w-4 h-4" />
            <span>PROFILE</span>
          </div>
          <h2 className="font-display text-base font-semibold text-text-primary">
            Workspace Owner Profile
          </h2>

          <form onSubmit={handleSaveProfile} className="space-y-3.5">
            <div>
              <label htmlFor="settings-display-name" className="block text-xs font-medium text-text-secondary mb-1">
                Display name
              </label>
              <input
                id="settings-display-name"
                data-testid="settings-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm nexus-input"
              />
            </div>

            <div>
              <label htmlFor="settings-role-title" className="block text-xs font-medium text-text-secondary mb-1">
                Role / Title
              </label>
              <input
                id="settings-role-title"
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm nexus-input"
              />
            </div>

            <div>
              <label htmlFor="settings-bio" className="block text-xs font-medium text-text-secondary mb-1">
                Workspace bio / focus
              </label>
              <textarea
                id="settings-bio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Research focus or workspace summary..."
                className="w-full px-3 py-2 rounded-lg text-xs nexus-input"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <label htmlFor="settings-avatar-color" className="text-xs text-text-secondary">
                Accent badge color
              </label>
              <input
                id="settings-avatar-color"
                type="color"
                value={avatarColor}
                onChange={(e) => setAvatarColor(e.target.value)}
                className="w-10 h-8 rounded border border-[var(--border-subtle)] bg-transparent cursor-pointer"
              />
            </div>

            <button
              type="submit"
              data-testid="settings-save-profile"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs nexus-btn-primary"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingProfile ? 'Saving...' : 'Save profile'}</span>
            </button>
          </form>
        </section>

        {/* Theme & Storage Info */}
        <div className="lg:col-span-6 space-y-6">
          <section className="nexus-glass rounded-nexus p-5 space-y-4">
            <div className="flex items-center gap-2 text-accent text-xs font-mono">
              <Palette className="w-4 h-4" />
              <span>APPEARANCE</span>
            </div>
            <h2 className="font-display text-base font-semibold text-text-primary">Theme</h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {THEMES.map((item) => {
                const active = theme === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`theme-option-${item.id}`}
                    onClick={() => void handleSelectTheme(item.id)}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--border-glow)] text-text-primary'
                        : 'bg-base/50 border-[var(--border-subtle)] text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <div className="text-xs font-semibold">{item.label}</div>
                    <div className="mt-1 text-[11px] text-text-muted leading-snug">
                      {item.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="nexus-glass rounded-nexus p-5 space-y-3">
            <div className="flex items-center gap-2 text-accent text-xs font-mono">
              <HardDrive className="w-4 h-4" />
              <span>STORAGE</span>
            </div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-text-primary">
                Local Storage Summary
              </h2>
              <span className="font-mono text-sm font-semibold text-accent">
                {formatBytes(data.storage.totalBytes)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-2.5 rounded-xl bg-base/60 border border-[var(--border-subtle)]">
                <div className="text-text-muted">Files</div>
                <div className="mt-0.5 font-mono font-semibold text-text-primary">
                  {data.storage.fileCount}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-base/60 border border-[var(--border-subtle)]">
                <div className="text-text-muted">Folders</div>
                <div className="mt-0.5 font-mono font-semibold text-text-primary">
                  {data.storage.folderCount}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-base/60 border border-[var(--border-subtle)]">
                <div className="text-text-muted">Notes</div>
                <div className="mt-0.5 font-mono font-semibold text-text-primary">
                  {data.storage.noteCount}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-base/60 border border-[var(--border-subtle)]">
                <div className="text-text-muted">Projects</div>
                <div className="mt-0.5 font-mono font-semibold text-text-primary">
                  {data.storage.projectCount}
                </div>
              </div>
            </div>

            {data.storage.byCategory.length > 0 && (
              <div className="pt-2 space-y-1.5 text-xs">
                {data.storage.byCategory.map((cat) => (
                  <div key={cat.category} className="flex items-center justify-between">
                    <span className="text-text-secondary truncate">{cat.category}</span>
                    <span className="font-mono text-text-primary">
                      {cat.count} files · {formatBytes(cat.bytes)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Backup & Restore + Change Password */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 nexus-glass rounded-nexus p-5 space-y-4">
          <div className="flex items-center gap-2 text-accent text-xs font-mono">
            <Archive className="w-4 h-4" />
            <span>BACKUP & RESTORE</span>
          </div>
          <h2 className="font-display text-base font-semibold text-text-primary">
            Local Backup Archive (.zip)
          </h2>
          <p className="text-xs text-text-secondary leading-relaxed">
            Export a full snapshot containing your SQLite database and all uploaded files, or restore from an existing NEXUS backup archive.
          </p>

          <div className="flex flex-wrap gap-3">
            <a
              href={api.backup.exportUrl()}
              download
              data-testid="backup-export-btn"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs nexus-btn-primary"
            >
              <Download className="w-4 h-4" />
              <span>Export Backup (.zip)</span>
            </a>

            <input
              ref={backupInputRef}
              type="file"
              accept=".zip"
              data-testid="backup-import-input"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                if (file) setPendingBackupFile(file);
              }}
            />
            <button
              type="button"
              data-testid="backup-import-btn"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium border border-[var(--border-strong)] bg-elevated text-text-primary hover:border-accent"
            >
              <Upload className="w-4 h-4 text-accent" />
              <span>Import Backup (.zip)</span>
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-base/70 border border-[var(--border-subtle)] text-xs space-y-1.5">
            <div className="font-semibold text-text-primary">Manual Backup & Restore</div>
            <p className="text-text-secondary leading-relaxed">
              Stop NEXUS with <code className="font-mono text-accent">STOP.bat</code>, then copy{' '}
              <code className="font-mono">data/nexus.db</code> and{' '}
              <code className="font-mono">data/storage/</code> to an external drive. To restore manually, replace those two paths while the server is stopped and run{' '}
              <code className="font-mono text-accent">START.bat</code>.
            </p>
          </div>
        </section>

        <section className="lg:col-span-5 nexus-glass rounded-nexus p-5 space-y-4">
          <div className="flex items-center gap-2 text-accent text-xs font-mono">
            <KeyRound className="w-4 h-4" />
            <span>SECURITY</span>
          </div>
          <h2 className="font-display text-base font-semibold text-text-primary">
            Change Workspace Password
          </h2>

          <form onSubmit={handleChangePassword} className="space-y-3">
            <input
              type="password"
              data-testid="current-password-input"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              autoComplete="current-password"
              className="w-full px-3 py-2 rounded-lg text-xs nexus-input"
            />
            <input
              type="password"
              data-testid="new-password-input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (8+ characters)"
              autoComplete="new-password"
              className="w-full px-3 py-2 rounded-lg text-xs nexus-input"
            />
            <input
              type="password"
              data-testid="confirm-new-password-input"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              autoComplete="new-password"
              className="w-full px-3 py-2 rounded-lg text-xs nexus-input"
            />

            {passwordError && (
              <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2">
                {passwordError}
              </div>
            )}

            <button
              type="submit"
              data-testid="change-password-submit"
              disabled={savingPassword}
              className="px-4 py-2 rounded-lg text-xs nexus-btn-primary"
            >
              {savingPassword ? 'Updating...' : 'Update password'}
            </button>
          </form>
        </section>
      </div>

      {/* Application Info */}
      <section className="nexus-glass rounded-nexus p-5">
        <div className="flex items-center gap-2 text-accent text-xs font-mono mb-3">
          <Info className="w-4 h-4" />
          <span>APPLICATION INFO</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-text-muted">Application</div>
            <div className="mt-0.5 font-display font-semibold text-text-primary">
              {data.appInfo.name} v{data.appInfo.version}
            </div>
          </div>
          <div>
            <div className="text-text-muted">Localhost Binding</div>
            <div className="mt-0.5 font-mono text-text-primary">
              http://{data.appInfo.host}:{data.appInfo.port}
            </div>
          </div>
          <div className="sm:col-span-2">
            <div className="text-text-muted">Local Data Directory</div>
            <div className="mt-0.5 font-mono text-text-primary break-all">
              {data.appInfo.dataDir}
            </div>
          </div>
        </div>
      </section>

      <ConfirmDialog
        isOpen={Boolean(pendingBackupFile)}
        onClose={() => {
          setPendingBackupFile(null);
          if (backupInputRef.current) backupInputRef.current.value = '';
        }}
        onConfirm={handleConfirmRestore}
        busy={restoring}
        danger={false}
        title="Restore backup archive"
        confirmLabel="Restore backup"
        message={`Restoring "${pendingBackupFile?.name ?? ''}" will replace the current local database and uploaded files with the snapshot contents.`}
      />
    </div>
  );
};
