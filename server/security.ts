import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_FILE_TYPES,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  getPaths,
} from './config.js';

export function validatePassword(
  password: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof password !== 'string') {
    return { ok: false, error: 'Password must be a string' };
  }
  if (password.trim().length === 0) {
    return { ok: false, error: 'Password cannot be empty or whitespace only' };
  }
  if (password.length < 8 || password.length > 128) {
    return { ok: false, error: 'Password must be between 8 and 128 characters' };
  }
  return { ok: true, value: password };
}

export function hashPassword(password: string): string {
  const N = 16384;
  const r = 8;
  const p = 1;
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const hashHex = parts[5];
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) {
    return false;
  }
  if (!saltHex || !hashHex || hashHex.length % 2 !== 0) {
    return false;
  }
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length, { N, r, p });
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  const parts = header.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

export function buildSessionCookie(
  token: string,
  maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000)
): string {
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}

export function buildClearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`;
}

export function isValidLocalhostHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i.test(hostHeader.trim());
}

export function isValidLocalhostOrigin(originHeader: string): boolean {
  try {
    const parsed = new URL(originHeader);
    if (parsed.protocol !== 'http:') return false;
    return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function decodeUploadFilename(rawName: string): string {
  if (!rawName) return '';
  return Buffer.from(rawName, 'latin1').toString('utf8');
}

export function extractExtUpper(filename: string): string | null {
  const ext = path.extname(filename);
  if (!ext || ext === '.') return null;
  return ext.slice(1).toUpperCase();
}

export function sanitizeFilename(rawName: string, fallbackExtLower?: string): string {
  let cleaned = rawName
    .replace(/\0/g, '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[\\/]/g, ' ')
    .replace(/\.\./g, '.')
    .replace(/[<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove leading/trailing dots or spaces that cause Windows issues
  cleaned = cleaned.replace(/^\.+/, '').trim();

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallbackExtLower ? `unnamed.${fallbackExtLower}` : 'unnamed';
  }

  if (cleaned.length > 255) {
    const ext = path.extname(cleaned);
    const base = path.basename(cleaned, ext);
    const maxBase = Math.max(1, 255 - ext.length);
    cleaned = base.slice(0, maxBase) + ext;
  }

  return cleaned;
}

export function resolveSafeStoragePath(relPath: string, storageRootOverride?: string): string {
  if (!relPath || typeof relPath !== 'string') {
    const err = new Error('Invalid storage path');
    (err as Error & { status?: number }).status = 403;
    throw err;
  }
  if (relPath.includes('\0') || /^[\\/]/.test(relPath) || /^[a-zA-Z]:/.test(relPath)) {
    const err = new Error('Path traversal rejected');
    (err as Error & { status?: number }).status = 403;
    throw err;
  }
  const storageRoot = path.resolve(storageRootOverride ?? getPaths().storageRoot);
  const resolved = path.resolve(storageRoot, relPath);
  if (!resolved.startsWith(storageRoot + path.sep)) {
    const err = new Error('Path traversal rejected');
    (err as Error & { status?: number }).status = 403;
    throw err;
  }
  return resolved;
}

export function validateMagicHeader(
  extUpper: string,
  header: Buffer,
  sizeBytes: number
): { ok: true } | { ok: false; error: string } {
  const spec = ALLOWED_FILE_TYPES[extUpper];
  if (!spec) {
    return { ok: false, error: `Unsupported file extension: .${extUpper}` };
  }
  if (spec.isText) {
    return { ok: true };
  }
  if (sizeBytes <= 0 || header.length === 0) {
    return { ok: false, error: `Empty ${extUpper} binary file is not allowed` };
  }

  switch (extUpper) {
    case 'PDF': {
      if (header.length >= 5 && header.subarray(0, 5).toString('ascii') === '%PDF-') {
        return { ok: true };
      }
      return { ok: false, error: 'Invalid PDF file signature' };
    }
    case 'PNG': {
      const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      if (header.length >= 8 && header.subarray(0, 8).equals(sig)) {
        return { ok: true };
      }
      return { ok: false, error: 'Invalid PNG file signature' };
    }
    case 'JPG':
    case 'JPEG': {
      if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
        return { ok: true };
      }
      return { ok: false, error: 'Invalid JPEG file signature' };
    }
    case 'ZIP':
    case 'DOCX':
    case 'XLSX':
    case 'PPTX': {
      if (
        header.length >= 4 &&
        header[0] === 0x50 &&
        header[1] === 0x4b &&
        ((header[2] === 0x03 && header[3] === 0x04) ||
          (header[2] === 0x05 && header[3] === 0x06))
      ) {
        return { ok: true };
      }
      return { ok: false, error: `Invalid ${extUpper} archive signature` };
    }
    case 'DOC': {
      const ole2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      if (
        (header.length >= 8 && header.subarray(0, 8).equals(ole2)) ||
        (header.length >= 5 && header.subarray(0, 5).toString('ascii') === '{\\rtf')
      ) {
        return { ok: true };
      }
      return { ok: false, error: 'Invalid DOC file signature' };
    }
    case 'MP4': {
      if (header.length >= 8 && header.subarray(4, 8).toString('ascii') === 'ftyp') {
        return { ok: true };
      }
      return { ok: false, error: 'Invalid MP4 file signature' };
    }
    default:
      return { ok: false, error: `Unsupported file extension: .${extUpper}` };
  }
}

export async function validateStagedFile(
  extUpper: string,
  filePath: string,
  sizeBytes: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  const spec = ALLOWED_FILE_TYPES[extUpper];
  if (!spec) {
    return { ok: false, error: `Unsupported file extension: .${extUpper}` };
  }

  if (spec.isText) {
    if (sizeBytes === 0) {
      return { ok: true };
    }
    return new Promise((resolve) => {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      const stream = fs.createReadStream(filePath, { highWaterMark: 64 * 1024 });
      let settled = false;
      const finish = (res: { ok: true } | { ok: false; error: string }) => {
        if (settled) return;
        settled = true;
        stream.destroy();
        resolve(res);
      };
      stream.on('data', (chunk: Buffer | string) => {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        if (buf.includes(0)) {
          finish({ ok: false, error: 'NUL byte detected in text file' });
          return;
        }
        try {
          decoder.decode(buf, { stream: true });
        } catch {
          finish({ ok: false, error: `Invalid UTF-8 content in .${extUpper} file` });
        }
      });
      stream.on('end', () => {
        try {
          decoder.decode();
          finish({ ok: true });
        } catch {
          finish({ ok: false, error: `Invalid UTF-8 content in .${extUpper} file` });
        }
      });
      stream.on('error', () => {
        finish({ ok: false, error: 'Failed to read uploaded file' });
      });
    });
  }

  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, header, 0, 16, 0);
    return validateMagicHeader(extUpper, header.subarray(0, bytesRead), sizeBytes);
  } finally {
    fs.closeSync(fd);
  }
}

export function encodeContentDisposition(
  type: 'inline' | 'attachment',
  filename: string
): string {
  const asciiFallback = filename
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\;]/g, '_')
    .trim() || 'file';
  const utf8Encoded = encodeURIComponent(filename).replace(
    /['()*!]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `${type}; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

export function validateZipEntryName(entryName: string): { ok: true; normalized: string } | { ok: false; error: string } {
  if (!entryName || typeof entryName !== 'string') {
    return { ok: false, error: 'Empty zip entry name' };
  }
  if (entryName.includes('\0')) {
    return { ok: false, error: 'Invalid NUL byte in zip entry' };
  }
  if (entryName.startsWith('/') || entryName.startsWith('\\') || /^[a-zA-Z]:/.test(entryName)) {
    return { ok: false, error: `Unsafe absolute zip entry path: ${entryName}` };
  }
  const normalized = entryName.replace(/\\/g, '/');
  const segments = normalized.split('/').filter((s) => s.length > 0);
  if (segments.some((s) => s === '..' || s === '.')) {
    return { ok: false, error: `Path traversal in zip entry: ${entryName}` };
  }
  const clean = segments.join('/');
  if (
    clean !== 'manifest.json' &&
    clean !== 'nexus.db' &&
    clean !== 'storage' &&
    !clean.startsWith('storage/')
  ) {
    return { ok: false, error: `Unexpected entry in backup archive: ${entryName}` };
  }
  return { ok: true, normalized: clean };
}
