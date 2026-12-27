import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { SESSION_TTL_MS } from '../config.js';
import { execute, queryOne, withTransaction } from '../db.js';
import { getValidSessionFromRequest, type AuthedRequest } from '../middleware/auth.js';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  validatePassword,
  verifyPassword,
} from '../security.js';
import { logActivity } from '../utils/activity.js';
import { mapUserProfile, type AuthConfigRow } from '../utils/mappers.js';

export const authRouter = Router();

function createSession(): { rawToken: string; expiresAt: string } {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  const nowIso = now.toISOString();

  execute(
    `INSERT INTO sessions (id, token_hash, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    tokenHash,
    nowIso,
    expiresAt,
    nowIso
  );

  return { rawToken, expiresAt };
}

authRouter.get('/status', (req: Request, res: Response) => {
  const authRow = queryOne<AuthConfigRow>(`SELECT * FROM auth_config WHERE id = 1`);
  const initialized = Boolean(authRow);
  const session = initialized ? getValidSessionFromRequest(req) : null;
  const authenticated = Boolean(session);

  res.json({
    initialized,
    authenticated,
    profile: authenticated && authRow ? mapUserProfile(authRow) : null,
  });
});

authRouter.post('/setup', (req: Request, res: Response) => {
  const existing = queryOne<AuthConfigRow>(`SELECT * FROM auth_config WHERE id = 1`);
  if (existing) {
    res.status(409).json({ error: 'Workspace password is already initialized' });
    return;
  }

  const pwCheck = validatePassword(req.body?.password);
  if (!pwCheck.ok) {
    res.status(400).json({ error: pwCheck.error });
    return;
  }

  const rawDisplayName = req.body?.displayName;
  const displayName =
    typeof rawDisplayName === 'string' && rawDisplayName.trim().length > 0
      ? rawDisplayName.trim().slice(0, 80)
      : 'Operator';

  const now = new Date().toISOString();
  const passwordHash = hashPassword(pwCheck.value);

  const { profile, rawToken } = withTransaction(() => {
    const doubleCheck = queryOne<AuthConfigRow>(`SELECT * FROM auth_config WHERE id = 1`);
    if (doubleCheck) {
      throw Object.assign(new Error('Workspace password is already initialized'), { status: 409 });
    }
    execute(
      `INSERT INTO auth_config (id, password_hash, display_name, role_title, bio, avatar_color, created_at, updated_at)
       VALUES (1, ?, ?, 'Workspace Owner', '', '#00ff88', ?, ?)`,
      passwordHash,
      displayName,
      now,
      now
    );
    const created = queryOne<AuthConfigRow>(`SELECT * FROM auth_config WHERE id = 1`)!;
    const sess = createSession();
    logActivity('AUTH_SETUP', 'auth', '1', displayName, 'Workspace initialized');
    return { profile: mapUserProfile(created), rawToken: sess.rawToken };
  });

  res.setHeader('Set-Cookie', buildSessionCookie(rawToken));
  res.status(201).json({ ok: true, profile });
});

authRouter.post('/login', (req: Request, res: Response) => {
  const authRow = queryOne<AuthConfigRow>(`SELECT * FROM auth_config WHERE id = 1`);
  if (!authRow) {
    res.status(400).json({ error: 'Workspace is not initialized yet' });
    return;
  }

  const password = req.body?.password;
  if (typeof password !== 'string' || !verifyPassword(password, authRow.password_hash)) {
    res.status(401).json({ error: 'Invalid password' });
    return;
  }

  const { rawToken } = createSession();
  logActivity('AUTH_LOGIN', 'auth', '1', authRow.display_name, 'Session unlocked');

  res.setHeader('Set-Cookie', buildSessionCookie(rawToken));
  res.json({ ok: true, profile: mapUserProfile(authRow) });
});

authRouter.post('/logout', (req: AuthedRequest, res: Response) => {
  if (req.session) {
    execute(`DELETE FROM sessions WHERE id = ?`, req.session.id);
    logActivity('AUTH_LOGOUT', 'auth', '1', 'Session', 'Workspace locked');
  }
  res.setHeader('Set-Cookie', buildClearSessionCookie());
  res.json({ ok: true });
});

authRouter.post('/change-password', (req: AuthedRequest, res: Response) => {
  const authRow = queryOne<AuthConfigRow>(`SELECT * FROM auth_config WHERE id = 1`);
  if (!authRow) {
    res.status(400).json({ error: 'Workspace is not initialized' });
    return;
  }

  const currentPassword = req.body?.currentPassword;
  if (typeof currentPassword !== 'string' || !verifyPassword(currentPassword, authRow.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect' });
    return;
  }

  const pwCheck = validatePassword(req.body?.newPassword);
  if (!pwCheck.ok) {
    res.status(400).json({ error: pwCheck.error });
    return;
  }

  const newHash = hashPassword(pwCheck.value);
  const now = new Date().toISOString();

  withTransaction(() => {
    execute(`UPDATE auth_config SET password_hash = ?, updated_at = ? WHERE id = 1`, newHash, now);
    if (req.session) {
      execute(`DELETE FROM sessions WHERE id != ?`, req.session.id);
    } else {
      execute(`DELETE FROM sessions`);
    }
    logActivity('AUTH_PASSWORD_CHANGE', 'auth', '1', authRow.display_name, 'Workspace password updated');
  });

  res.json({ ok: true });
});
