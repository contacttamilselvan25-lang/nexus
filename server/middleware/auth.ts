import type { NextFunction, Request, Response } from 'express';
import { SESSION_COOKIE_NAME } from '../config.js';
import { execute, queryOne } from '../db.js';
import {
  buildClearSessionCookie,
  hashSessionToken,
  isValidLocalhostHostHeader,
  isValidLocalhostOrigin,
  parseCookies,
} from '../security.js';

export interface AuthenticatedSession {
  id: string;
  tokenHash: string;
  expiresAt: string;
}

export interface AuthedRequest extends Request {
  session?: AuthenticatedSession;
}

const PUBLIC_API_ROUTES = new Set<string>([
  'GET /api/health',
  'GET /api/auth/status',
  'POST /api/auth/setup',
  'POST /api/auth/login',
]);

export function localhostGuard(req: Request, res: Response, next: NextFunction): void {
  if (!isValidLocalhostHostHeader(req.headers.host)) {
    res.status(403).json({ error: 'Forbidden host' });
    return;
  }

  const method = req.method.toUpperCase();
  if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && !isValidLocalhostOrigin(origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
  }

  next();
}

export function getValidSessionFromRequest(req: Request): AuthenticatedSession | null {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 16) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const row = queryOne<{ id: string; token_hash: string; expires_at: string }>(
    `SELECT id, token_hash, expires_at FROM sessions WHERE token_hash = ?`,
    tokenHash
  );
  if (!row) {
    return null;
  }

  const nowMs = Date.now();
  const expiresMs = Date.parse(row.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    execute(`DELETE FROM sessions WHERE id = ?`, row.id);
    return null;
  }

  execute(`UPDATE sessions SET last_seen_at = ? WHERE id = ?`, new Date().toISOString(), row.id);
  return {
    id: row.id,
    tokenHash: row.token_hash,
    expiresAt: row.expires_at,
  };
}

export function requireApiAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const fullPath = `${req.baseUrl || ''}${req.path}`;
  const routeKey = `${req.method.toUpperCase()} ${fullPath}`;
  if (PUBLIC_API_ROUTES.has(routeKey)) {
    next();
    return;
  }

  const session = getValidSessionFromRequest(req);
  if (!session) {
    res.setHeader('Set-Cookie', buildClearSessionCookie());
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  req.session = session;
  next();
}
