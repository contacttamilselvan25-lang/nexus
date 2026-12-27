import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const SERVER_ENTRY = path.join(PROJECT_ROOT, 'dist', 'server', 'index.js');

const KNOWLEDGE_CATEGORIES = [
  'Academic Documents',
  'Research Papers',
  'Pharmaceutical References',
  'Study Materials',
  'Personal Documents',
  'Technical Documentation',
  'Images & Media',
] as const;

interface HttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  text: string;
  json<T = any>(): T;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Unable to acquire ephemeral port')));
        return;
      }
      const port = addr.port;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function rawRequest(
  port: number,
  method: string,
  reqPath: string,
  options: {
    headers?: Record<string, string>;
    body?: Buffer | string;
    cookie?: string;
  } = {},
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string | number> = {
      Host: `127.0.0.1:${port}`,
      ...(options.headers ?? {}),
    };
    if (options.cookie) {
      headers['Cookie'] = options.cookie;
    }
    const bodyBuf =
      options.body === undefined
        ? undefined
        : Buffer.isBuffer(options.body)
          ? options.body
          : Buffer.from(options.body, 'utf8');
    if (bodyBuf !== undefined && headers['Content-Length'] === undefined) {
      headers['Content-Length'] = bodyBuf.length;
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks);
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body,
            get text() {
              return body.toString('utf8');
            },
            json<T = any>() {
              return JSON.parse(body.toString('utf8')) as T;
            },
          });
        });
      },
    );

    req.on('error', reject);
    if (bodyBuf !== undefined) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

function jsonRequest(
  port: number,
  method: string,
  reqPath: string,
  payload?: unknown,
  cookie?: string,
  extraHeaders?: Record<string, string>,
): Promise<HttpResponse> {
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  return rawRequest(port, method, reqPath, {
    cookie,
    body,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(extraHeaders ?? {}),
    },
  });
}

interface MultipartPart {
  name: string;
  value?: string;
  filename?: string;
  contentType?: string;
  data?: Buffer;
}

function buildMultipart(parts: MultipartPart[]): { contentType: string; body: Buffer } {
  const boundary = `----NexusBoundary${Math.random().toString(16).slice(2)}`;
  const chunks: Buffer[] = [];

  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`, 'utf8'));
    if (part.filename !== undefined) {
      // Send raw UTF-8 bytes in header just like browsers/fetch do
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\n`,
          'utf8',
        ),
      );
      chunks.push(
        Buffer.from(
          `Content-Type: ${part.contentType ?? 'application/octet-stream'}\r\n\r\n`,
          'utf8',
        ),
      );
      chunks.push(part.data ?? Buffer.alloc(0));
      chunks.push(Buffer.from('\r\n', 'utf8'));
    } else {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${part.name}"\r\n\r\n`, 'utf8'));
      chunks.push(Buffer.from(part.value ?? '', 'utf8'));
      chunks.push(Buffer.from('\r\n', 'utf8'));
    }
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(chunks),
  };
}

function extractSessionCookie(headers: http.IncomingHttpHeaders): string {
  const setCookie = headers['set-cookie'];
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const item of list) {
    const match = /^nexus_session=([^;]+)/.exec(item);
    if (match) {
      return `nexus_session=${match[1]}`;
    }
  }
  return '';
}

async function startServer(port: number, dataDir: string): Promise<ChildProcess> {
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error(`Built server entrypoint not found at ${SERVER_ENTRY}. Run npm run build first.`);
  }

  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      NEXUS_DATA_DIR: dataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrLog = '';
  child.stderr?.on('data', (d: Buffer) => {
    stderrLog += d.toString('utf8');
  });

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited prematurely (${child.exitCode}): ${stderrLog}`);
    }
    try {
      const res = await rawRequest(port, 'GET', '/api/health');
      if (res.status === 200) {
        return child;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  child.kill('SIGTERM');
  throw new Error(`Timed out waiting for server health on port ${port}. Stderr: ${stderrLog}`);
}

async function stopServer(child: ChildProcess | null): Promise<void> {
  if (!child || child.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      resolve();
    }, 4000);

    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    try {
      child.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

// Valid minimal file payloads matching server magic-byte checks
const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);
const VALID_MP4 = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypmp42', 'ascii'),
  Buffer.alloc(128, 0x2a),
]);
const VALID_ZIP = (() => {
  const z = new AdmZip();
  z.addFile('hello.txt', Buffer.from('zip-content', 'utf8'));
  return z.toBuffer();
})();
const VALID_DOCX = (() => {
  const z = new AdmZip();
  z.addFile('[Content_Types].xml', Buffer.from('<Types/>', 'utf8'));
  z.addFile('word/document.xml', Buffer.from('<w:document/>', 'utf8'));
  return z.toBuffer();
})();

describe('NEXUS Black-Box API, Security, Backup & Persistence Suite', () => {
  let port: number;
  let dataDir: string;
  let serverProc: ChildProcess | null = null;
  let sessionCookie = '';
  const initialPassword = 'NexusInitial#2026';
  const updatedPassword = 'NexusUpdated#2026';

  // IDs tracked for cross-restart persistence assertions
  let persistedFolderId = '';
  let persistedTxtFileId = '';
  let persistedTxtBytes = Buffer.from('Alpha persistent payload\nLine 2', 'utf8');
  let persistedNoteId = '';
  let persistedProjectId = '';
  let persistedTaskId = '';

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-api-test-'));
    port = await getFreePort();
    serverProc = await startServer(port, dataDir);
  }, 20_000);

  afterAll(async () => {
    await stopServer(serverProc);
    serverProc = null;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  describe('1. Auth, Protected Routes & Host/Origin Security', () => {
    it('allows public GET /api/health and reports uninitialized status with null profile', async () => {
      const health = await rawRequest(port, 'GET', '/api/health');
      expect(health.status).toBe(200);
      expect(health.json()).toMatchObject({ ok: true, app: 'NEXUS' });

      const status = await rawRequest(port, 'GET', '/api/auth/status');
      expect(status.status).toBe(200);
      expect(status.json()).toEqual({
        initialized: false,
        authenticated: false,
        profile: null,
      });
    });

    it('denies all protected endpoints with 401 before authentication', async () => {
      const protectedEndpoints: Array<[string, string]> = [
        ['GET', '/api/overview'],
        ['GET', '/api/files'],
        ['GET', '/api/folders'],
        ['GET', '/api/notes'],
        ['GET', '/api/projects'],
        ['GET', '/api/activity'],
        ['GET', '/api/search?q=test'],
        ['GET', '/api/settings'],
        ['GET', '/api/backup/export'],
      ];

      for (const [method, endpoint] of protectedEndpoints) {
        const res = await rawRequest(port, method, endpoint);
        expect(res.status, `${method} ${endpoint} should require auth`).toBe(401);
      }
    });

    it('rejects weak passwords (< 8 chars), initializes once with HttpOnly SameSite=Strict cookie, and rejects second setup (409)', async () => {
      const weak = await jsonRequest(port, 'POST', '/api/auth/setup', { password: 'short' });
      expect(weak.status).toBe(400);

      const ws = await jsonRequest(port, 'POST', '/api/auth/setup', { password: '        ' });
      expect(ws.status).toBe(400);

      const setup = await jsonRequest(port, 'POST', '/api/auth/setup', {
        password: initialPassword,
        displayName: 'Dr. Ada Lovelace',
      });
      expect(setup.status).toBe(201);
      expect(setup.json().ok).toBe(true);
      expect(setup.json().profile.displayName).toBe('Dr. Ada Lovelace');

      const setCookieHeader = (setup.headers['set-cookie'] ?? []).join('; ');
      expect(setCookieHeader).toContain('nexus_session=');
      expect(setCookieHeader).toContain('HttpOnly');
      expect(setCookieHeader).toContain('SameSite=Strict');

      sessionCookie = extractSessionCookie(setup.headers);
      expect(sessionCookie).toMatch(/^nexus_session=[0-9a-f]{64}$/);

      const secondSetup = await jsonRequest(port, 'POST', '/api/auth/setup', {
        password: 'AnotherPassword123',
      });
      expect(secondSetup.status).toBe(409);
    });

    it('handles wrong password (401), logout invalidation, valid login, and change-password', async () => {
      const badLogin = await jsonRequest(port, 'POST', '/api/auth/login', {
        password: 'wrong-password-999',
      });
      expect(badLogin.status).toBe(401);

      const logout = await jsonRequest(port, 'POST', '/api/auth/logout', undefined, sessionCookie);
      expect(logout.status).toBe(200);

      const deniedAfterLogout = await rawRequest(port, 'GET', '/api/overview', {
        cookie: sessionCookie,
      });
      expect(deniedAfterLogout.status).toBe(401);

      const statusAfterLogout = await rawRequest(port, 'GET', '/api/auth/status', {
        cookie: sessionCookie,
      });
      expect(statusAfterLogout.status).toBe(200);
      expect(statusAfterLogout.json()).toEqual({
        initialized: true,
        authenticated: false,
        profile: null,
      });

      const login = await jsonRequest(port, 'POST', '/api/auth/login', {
        password: initialPassword,
      });
      expect(login.status).toBe(200);
      sessionCookie = extractSessionCookie(login.headers);
      expect(sessionCookie).toMatch(/^nexus_session=/);

      const badChange = await jsonRequest(
        port,
        'POST',
        '/api/auth/change-password',
        { currentPassword: 'not-the-password', newPassword: updatedPassword },
        sessionCookie,
      );
      expect(badChange.status).toBe(401);

      const goodChange = await jsonRequest(
        port,
        'POST',
        '/api/auth/change-password',
        { currentPassword: initialPassword, newPassword: updatedPassword },
        sessionCookie,
      );
      expect(goodChange.status).toBe(200);

      // Re-login with new password
      await jsonRequest(port, 'POST', '/api/auth/logout', undefined, sessionCookie);
      const oldPwFail = await jsonRequest(port, 'POST', '/api/auth/login', {
        password: initialPassword,
      });
      expect(oldPwFail.status).toBe(401);

      const newPwLogin = await jsonRequest(port, 'POST', '/api/auth/login', {
        password: updatedPassword,
      });
      expect(newPwLogin.status).toBe(200);
      sessionCookie = extractSessionCookie(newPwLogin.headers);
    });

    it('rejects non-local Host headers (403) and spoofed Origin headers (403)', async () => {
      const badHost = await rawRequest(port, 'GET', '/api/health', {
        headers: { Host: 'evil.example.com:3000' },
      });
      expect(badHost.status).toBe(403);

      const badOrigin = await jsonRequest(
        port,
        'POST',
        '/api/folders',
        { name: 'BlockedOriginFolder', scope: 'files' },
        sessionCookie,
        { Origin: 'http://localhost.evil.com' },
      );
      expect(badOrigin.status).toBe(403);
    });
  });

  describe('2. Folders, Upload Security, Files CRUD & Previews', () => {
    it('supports Folder CRUD across scopes, rejects duplicate siblings (409), cycles (400), and cross-scope moves (400)', async () => {
      const fRoot = await jsonRequest(
        port,
        'POST',
        '/api/folders',
        { name: 'Lab Data', scope: 'files' },
        sessionCookie,
      );
      expect(fRoot.status).toBe(201);
      const rootFolderId = fRoot.json().folder.id as string;
      persistedFolderId = rootFolderId;

      const fChild = await jsonRequest(
        port,
        'POST',
        '/api/folders',
        { name: 'Assays', scope: 'files', parentId: rootFolderId },
        sessionCookie,
      );
      expect(fChild.status).toBe(201);
      const childFolderId = fChild.json().folder.id as string;

      // Duplicate sibling (case-insensitive) -> 409
      const dup = await jsonRequest(
        port,
        'POST',
        '/api/folders',
        { name: 'assays', scope: 'files', parentId: rootFolderId },
        sessionCookie,
      );
      expect(dup.status).toBe(409);

      // Cycle move (root into its own child) -> 400
      const cycle = await jsonRequest(
        port,
        'PATCH',
        `/api/folders/${rootFolderId}`,
        { parentId: childFolderId },
        sessionCookie,
      );
      expect(cycle.status).toBe(400);

      // Notes folder & cross-scope move attempt -> 400
      const noteFolder = await jsonRequest(
        port,
        'POST',
        '/api/folders',
        { name: 'Thesis Notes', scope: 'notes' },
        sessionCookie,
      );
      expect(noteFolder.status).toBe(201);
      const noteFolderId = noteFolder.json().folder.id as string;

      const crossMove = await jsonRequest(
        port,
        'PATCH',
        `/api/folders/${childFolderId}`,
        { parentId: noteFolderId },
        sessionCookie,
      );
      expect(crossMove.status).toBe(400);

      // Rename child folder
      const renamed = await jsonRequest(
        port,
        'PATCH',
        `/api/folders/${childFolderId}`,
        { name: 'Assays Renamed' },
        sessionCookie,
      );
      expect(renamed.status).toBe(200);
      expect(renamed.json().folder.name).toBe('Assays Renamed');

      // Knowledge folder
      const kFolder = await jsonRequest(
        port,
        'POST',
        '/api/folders',
        { name: 'Pharmacology', scope: 'knowledge', category: 'Pharmaceutical References' },
        sessionCookie,
      );
      expect(kFolder.status).toBe(201);
    });

    it('rejects 0-file upload, disallowed extensions, spoofed magic bytes, 0-byte PDF, and cross-scope folder upload', async () => {
      // 0-file multipart -> 400
      const emptyForm = buildMultipart([{ name: 'isKnowledgeItem', value: 'false' }]);
      const emptyRes = await rawRequest(port, 'POST', '/api/files/upload', {
        cookie: sessionCookie,
        body: emptyForm.body,
        headers: { 'Content-Type': emptyForm.contentType },
      });
      expect(emptyRes.status).toBe(400);

      // Disallowed .exe and .sh -> 400
      for (const badName of ['payload.exe', 'script.sh']) {
        const form = buildMultipart([
          { name: 'files', filename: badName, data: Buffer.from('echo hi', 'utf8') },
        ]);
        const res = await rawRequest(port, 'POST', '/api/files/upload', {
          cookie: sessionCookie,
          body: form.body,
          headers: { 'Content-Type': form.contentType },
        });
        expect(res.status, `${badName} should be rejected`).toBe(400);
      }

      // Spoofed .png containing non-PNG bytes -> 400
      const spoofedPng = buildMultipart([
        { name: 'files', filename: 'fake.png', data: Buffer.from('MZ-not-a-png', 'utf8') },
      ]);
      const spoofRes = await rawRequest(port, 'POST', '/api/files/upload', {
        cookie: sessionCookie,
        body: spoofedPng.body,
        headers: { 'Content-Type': spoofedPng.contentType },
      });
      expect(spoofRes.status).toBe(400);

      // 0-byte .pdf -> 400
      const zeroPdf = buildMultipart([
        { name: 'files', filename: 'empty.pdf', data: Buffer.alloc(0) },
      ]);
      const zeroPdfRes = await rawRequest(port, 'POST', '/api/files/upload', {
        cookie: sessionCookie,
        body: zeroPdf.body,
        headers: { 'Content-Type': zeroPdf.contentType },
      });
      expect(zeroPdfRes.status).toBe(400);

      // Cross-scope upload (files upload into notes folder) -> 400
      const notesFolders = await rawRequest(port, 'GET', '/api/folders?scope=notes', {
        cookie: sessionCookie,
      });
      const notesFolderId = notesFolders.json().folders[0].id as string;
      const crossUpload = buildMultipart([
        { name: 'folderId', value: notesFolderId },
        { name: 'files', filename: 'cross.txt', data: Buffer.from('hello', 'utf8') },
      ]);
      const crossRes = await rawRequest(port, 'POST', '/api/files/upload', {
        cookie: sessionCookie,
        body: crossUpload.body,
        headers: { 'Content-Type': crossUpload.contentType },
      });
      expect(crossRes.status).toBe(400);
    });

    it('uploads multi-file batch including 0-byte TXT, UTF-8 names, and path traversal sanitization; enforces rename, download, preview & MP4 range', async () => {
      const form = buildMultipart([
        { name: 'folderId', value: persistedFolderId },
        { name: 'files', filename: 'protocol.pdf', data: VALID_PDF },
        { name: 'files', filename: 'notes-persist.txt', data: persistedTxtBytes },
        { name: 'files', filename: 'empty-allowed.txt', data: Buffer.alloc(0) },
        { name: 'files', filename: 'résumé-αβγ.md', data: Buffer.from('# Alpha\nBody', 'utf8') },
        { name: 'files', filename: 'metrics.csv', data: Buffer.from('col1,col2\n1,2', 'utf8') },
        { name: 'files', filename: 'diagram.png', data: VALID_PNG },
        { name: 'files', filename: 'archive.zip', data: VALID_ZIP },
        { name: 'files', filename: 'paper.docx', data: VALID_DOCX },
        { name: 'files', filename: 'clip.mp4', data: VALID_MP4 },
        { name: 'files', filename: '../../evil.txt', data: Buffer.from('safe inside uuid', 'utf8') },
      ]);

      const uploadRes = await rawRequest(port, 'POST', '/api/files/upload', {
        cookie: sessionCookie,
        body: form.body,
        headers: { 'Content-Type': form.contentType },
      });
      expect(uploadRes.status).toBe(201);
      const uploaded = uploadRes.json().files as Array<any>;
      expect(uploaded).toHaveLength(10);

      const byExt = (ext: string) => uploaded.find((f) => f.ext === ext);
      const txtFile = uploaded.find((f) => f.name === 'notes-persist.txt');
      const utf8Md = uploaded.find((f) => f.name === 'résumé-αβγ.md');
      const traversalFile = uploaded.find((f) => f.name.includes('evil.txt'));
      const docxFile = byExt('DOCX');
      const zipFile = byExt('ZIP');
      const mp4File = byExt('MP4');
      const pngFile = byExt('PNG');

      expect(txtFile).toBeDefined();
      persistedTxtFileId = txtFile.id;
      expect(utf8Md).toBeDefined();
      expect(traversalFile).toBeDefined();
      expect(traversalFile.name).not.toContain('..');
      expect(traversalFile.name).not.toContain('/');

      // Verify all files live strictly inside storage/files/<uuid>.<ext>
      const filesOnDisk = fs.readdirSync(path.join(dataDir, 'storage', 'files'));
      expect(filesOnDisk.length).toBeGreaterThanOrEqual(10);
      for (const fname of filesOnDisk) {
        expect(fname).toMatch(/^[0-9a-f-]{36}\.[a-z0-9]+$/);
      }

      // Rename extension safety
      const badRenamePdf = await jsonRequest(
        port,
        'PATCH',
        `/api/files/${txtFile.id}`,
        { name: 'notes-persist.pdf' },
        sessionCookie,
      );
      expect(badRenamePdf.status).toBe(400);

      const badRenameExe = await jsonRequest(
        port,
        'PATCH',
        `/api/files/${txtFile.id}`,
        { name: 'notes-persist.exe' },
        sessionCookie,
      );
      expect(badRenameExe.status).toBe(400);

      const goodRename = await jsonRequest(
        port,
        'PATCH',
        `/api/files/${txtFile.id}`,
        { name: 'notes-persist-renamed' },
        sessionCookie,
      );
      expect(goodRename.status).toBe(200);
      expect(goodRename.json().file.name).toBe('notes-persist-renamed.txt');

      // Download checks
      const dl = await rawRequest(port, 'GET', `/api/files/${txtFile.id}/download`, {
        cookie: sessionCookie,
      });
      expect(dl.status).toBe(200);
      expect(dl.headers['content-disposition']).toContain('attachment');
      expect(dl.body.equals(persistedTxtBytes)).toBe(true);

      // Preview checks (inline, nosniff, SAMEORIGIN)
      const prevPng = await rawRequest(port, 'GET', `/api/files/${pngFile.id}/preview`, {
        cookie: sessionCookie,
      });
      expect(prevPng.status).toBe(200);
      expect(prevPng.headers['content-disposition']).toContain('inline');
      expect(prevPng.headers['x-content-type-options']).toBe('nosniff');
      expect(prevPng.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(prevPng.body.equals(VALID_PNG)).toBe(true);

      // MP4 Range 206 & 416
      const mp4Range = await rawRequest(port, 'GET', `/api/files/${mp4File.id}/preview`, {
        cookie: sessionCookie,
        headers: { Range: 'bytes=0-15' },
      });
      expect(mp4Range.status).toBe(206);
      expect(mp4Range.headers['accept-ranges']).toBe('bytes');
      expect(mp4Range.headers['content-range']).toMatch(/^bytes 0-15\/\d+$/);
      expect(mp4Range.body.length).toBe(16);

      const mp4BadRange = await rawRequest(port, 'GET', `/api/files/${mp4File.id}/preview`, {
        cookie: sessionCookie,
        headers: { Range: 'bytes=999999-1000000' },
      });
      expect(mp4BadRange.status).toBe(416);

      // Non-previewable formats return 415
      const prevDocx = await rawRequest(port, 'GET', `/api/files/${docxFile.id}/preview`, {
        cookie: sessionCookie,
      });
      expect(prevDocx.status).toBe(415);

      const prevZip = await rawRequest(port, 'GET', `/api/files/${zipFile.id}/preview`, {
        cookie: sessionCookie,
      });
      expect(prevZip.status).toBe(415);
    });
  });

  describe('3. Notes, Projects, Knowledge Centre, Search & Activity', () => {
    it('supports Notes CRUD, pin ordering, exact case-insensitive tag filter, and folder deletion SET NULL', async () => {
      const folderRes = await jsonRequest(
        port,
        'POST',
        '/api/folders',
        { name: 'Note Folder Temp', scope: 'notes' },
        sessionCookie,
      );
      expect(folderRes.status).toBe(201);
      const noteFolderId = folderRes.json().folder.id as string;

      const n1 = await jsonRequest(
        port,
        'POST',
        '/api/notes',
        {
          title: 'Pharmacokinetics Assay',
          description: 'PK curve notes',
          contentMd: '# PK Curve\nObserved steady state.',
          category: 'Pharmaceutical',
          tags: ['pk', 'Assay'],
          folderId: noteFolderId,
          isPinned: false,
        },
        sessionCookie,
      );
      expect(n1.status).toBe(201);
      persistedNoteId = n1.json().note.id as string;

      const n2 = await jsonRequest(
        port,
        'POST',
        '/api/notes',
        {
          title: 'Pinned Literature Review',
          contentMd: 'Key summary',
          tags: ['pk-long', 'Review'],
          isPinned: true,
        },
        sessionCookie,
      );
      expect(n2.status).toBe(201);
      const n2Id = n2.json().note.id as string;

      // Pin ordering: pinned note comes first
      const list = await rawRequest(port, 'GET', '/api/notes', { cookie: sessionCookie });
      expect(list.status).toBe(200);
      expect(list.json().notes[0].id).toBe(n2Id);

      // Exact case-insensitive tag filter ('PK' should match 'pk' in n1, NOT 'pk-long' in n2)
      const tagFilter = await rawRequest(port, 'GET', '/api/notes?tag=PK', {
        cookie: sessionCookie,
      });
      expect(tagFilter.status).toBe(200);
      const taggedIds = (tagFilter.json().notes as Array<any>).map((n) => n.id);
      expect(taggedIds).toContain(persistedNoteId);
      expect(taggedIds).not.toContain(n2Id);

      // Deleting notes folder sets folder_id = NULL without deleting the note
      const delFolder = await rawRequest(port, 'DELETE', `/api/folders/${noteFolderId}`, {
        cookie: sessionCookie,
      });
      expect(delFolder.status).toBe(200);

      const keptNote = await rawRequest(port, 'GET', `/api/notes/${persistedNoteId}`, {
        cookie: sessionCookie,
      });
      expect(keptNote.status).toBe(200);
      expect(keptNote.json().note.folderId).toBeNull();
    });

    it('supports Projects & Tasks CRUD, empty-string date normalization, progress calculation, and project_id scoping (404)', async () => {
      const p1 = await jsonRequest(
        port,
        'POST',
        '/api/projects',
        {
          name: 'LNP Delivery Study',
          description: 'Formulation optimization',
          status: 'Active',
          deadline: '',
          category: 'Research',
          workspaceNotesMd: '## Protocol v1',
        },
        sessionCookie,
      );
      expect(p1.status).toBe(201);
      expect(p1.json().project.deadline).toBeNull();
      persistedProjectId = p1.json().project.id as string;

      const p2 = await jsonRequest(
        port,
        'POST',
        '/api/projects',
        { name: 'Secondary Project', status: 'Planning' },
        sessionCookie,
      );
      expect(p2.status).toBe(201);
      const p2Id = p2.json().project.id as string;

      const t1 = await jsonRequest(
        port,
        'POST',
        `/api/projects/${persistedProjectId}/tasks`,
        { title: 'Synthesize lipid batch', priority: 'High', dueDate: '' },
        sessionCookie,
      );
      expect(t1.status).toBe(201);
      expect(t1.json().task.dueDate).toBeNull();
      persistedTaskId = t1.json().task.id as string;

      const t2 = await jsonRequest(
        port,
        'POST',
        `/api/projects/${persistedProjectId}/tasks`,
        { title: 'Run DLS characterization', priority: 'Medium', dueDate: '2026-12-31' },
        sessionCookie,
      );
      expect(t2.status).toBe(201);

      // Complete 1 of 2 tasks -> 50%
      const toggle = await jsonRequest(
        port,
        'PATCH',
        `/api/projects/${persistedProjectId}/tasks/${persistedTaskId}`,
        { isCompleted: true },
        sessionCookie,
      );
      expect(toggle.status).toBe(200);
      expect(toggle.json().project.completedTasks).toBe(1);
      expect(toggle.json().project.totalTasks).toBe(2);
      expect(toggle.json().project.progressPercent).toBe(50);

      // Mismatched projectId scoping -> 404
      const mismatchPatch = await jsonRequest(
        port,
        'PATCH',
        `/api/projects/${p2Id}/tasks/${persistedTaskId}`,
        { isCompleted: false },
        sessionCookie,
      );
      expect(mismatchPatch.status).toBe(404);

      const mismatchDel = await rawRequest(
        port,
        'DELETE',
        `/api/projects/${p2Id}/tasks/${persistedTaskId}`,
        { cookie: sessionCookie },
      );
      expect(mismatchDel.status).toBe(404);
    });

    it('validates all 7 Knowledge Centre categories and rejects invalid categories', async () => {
      for (const cat of KNOWLEDGE_CATEGORIES) {
        const form = buildMultipart([
          { name: 'isKnowledgeItem', value: 'true' },
          { name: 'category', value: cat },
          {
            name: 'files',
            filename: `${cat.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
            data: Buffer.from(`Sample for ${cat}`, 'utf8'),
          },
        ]);
        const up = await rawRequest(port, 'POST', '/api/files/upload', {
          cookie: sessionCookie,
          body: form.body,
          headers: { 'Content-Type': form.contentType },
        });
        expect(up.status, `Category ${cat} should upload`).toBe(201);
        expect(up.json().files[0].isKnowledgeItem).toBe(true);
        expect(up.json().files[0].category).toBe(cat);
      }

      const invalidCatForm = buildMultipart([
        { name: 'isKnowledgeItem', value: 'true' },
        { name: 'category', value: 'NonExistentCategory' },
        { name: 'files', filename: 'badcat.txt', data: Buffer.from('nope', 'utf8') },
      ]);
      const invalidRes = await rawRequest(port, 'POST', '/api/files/upload', {
        cookie: sessionCookie,
        body: invalidCatForm.body,
        headers: { 'Content-Type': invalidCatForm.contentType },
      });
      expect(invalidRes.status).toBe(400);

      const listPharm = await rawRequest(
        port,
        'GET',
        `/api/files?scope=knowledge&category=${encodeURIComponent('Pharmaceutical References')}&folderId=all`,
        { cookie: sessionCookie },
      );
      expect(listPharm.status).toBe(200);
      expect(listPharm.json().files.length).toBeGreaterThanOrEqual(1);
    });

    it('returns cross-entity Global Search hits with navigation targets and Recent Activity logs', async () => {
      // Search matching 'LNP' (project) or 'Synthesize' (task) or 'Pharmacokinetics' (note) or 'Lab Data' (folder) or 'renamed' (file)
      const sProject = await rawRequest(port, 'GET', '/api/search?q=LNP', { cookie: sessionCookie });
      expect(sProject.status).toBe(200);
      expect(sProject.json().results.projects.length).toBeGreaterThanOrEqual(1);
      expect(sProject.json().results.projects[0].view).toBe('projects');

      const sTask = await rawRequest(port, 'GET', '/api/search?q=Synthesize', { cookie: sessionCookie });
      expect(sTask.json().results.tasks.length).toBeGreaterThanOrEqual(1);
      expect(sTask.json().results.tasks[0].projectId).toBe(persistedProjectId);

      const sNote = await rawRequest(port, 'GET', '/api/search?q=Pharmacokinetics', {
        cookie: sessionCookie,
      });
      expect(sNote.json().results.notes.length).toBeGreaterThanOrEqual(1);
      expect(sNote.json().results.notes[0].view).toBe('notes');

      const sFolder = await rawRequest(port, 'GET', '/api/search?q=Lab%20Data', {
        cookie: sessionCookie,
      });
      expect(sFolder.json().results.folders.length).toBeGreaterThanOrEqual(1);
      expect(sFolder.json().results.folders[0].view).toBe('files');

      const sFile = await rawRequest(port, 'GET', '/api/search?q=notes-persist-renamed', {
        cookie: sessionCookie,
      });
      expect(sFile.json().results.files.length).toBeGreaterThanOrEqual(1);
      expect(sFile.json().results.files[0].view).toBe('files');

      const activity = await rawRequest(port, 'GET', '/api/activity?limit=50', {
        cookie: sessionCookie,
      });
      expect(activity.status).toBe(200);
      const actionTypes = (activity.json().activities as Array<any>).map((a) => a.actionType);
      expect(actionTypes).toContain('FILE_UPLOAD');
      expect(actionTypes).toContain('NOTE_CREATE');
      expect(actionTypes).toContain('PROJECT_CREATE');
    });
  });

  describe('4. Backup Export/Import & Zip-Slip Validation', () => {
    it('exports a valid .zip backup, restores deleted data cleanly, and rejects zip-slip & corrupt backups (400)', async () => {
      const exportRes = await rawRequest(port, 'GET', '/api/backup/export', {
        cookie: sessionCookie,
      });
      expect(exportRes.status).toBe(200);
      expect(exportRes.headers['content-type']).toContain('application/zip');
      expect(exportRes.body.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe(true);

      const exportedZip = new AdmZip(exportRes.body);
      const entryNames = exportedZip.getEntries().map((e) => e.entryName);
      expect(entryNames).toContain('manifest.json');
      expect(entryNames).toContain('nexus.db');
      expect(entryNames.some((n) => n.startsWith('storage/files/'))).toBe(true);

      // Delete the persisted note, confirm gone
      const delNote = await rawRequest(port, 'DELETE', `/api/notes/${persistedNoteId}`, {
        cookie: sessionCookie,
      });
      expect(delNote.status).toBe(200);
      const goneNote = await rawRequest(port, 'GET', `/api/notes/${persistedNoteId}`, {
        cookie: sessionCookie,
      });
      expect(goneNote.status).toBe(404);

      // Reject zip-slip backup archive -> 400
      const evilZip = new AdmZip();
      evilZip.addFile('manifest.json', Buffer.from(JSON.stringify({ app: 'NEXUS', version: 1 })));
      evilZip.addFile('../../outside.txt', Buffer.from('pwn'));
      const evilForm = buildMultipart([
        { name: 'backup', filename: 'evil.zip', data: evilZip.toBuffer() },
      ]);
      const evilRes = await rawRequest(port, 'POST', '/api/backup/import', {
        cookie: sessionCookie,
        body: evilForm.body,
        headers: { 'Content-Type': evilForm.contentType },
      });
      expect(evilRes.status).toBe(400);

      // Reject corrupt zip -> 400
      const corruptForm = buildMultipart([
        { name: 'backup', filename: 'corrupt.zip', data: Buffer.from('not-a-zip-at-all', 'utf8') },
      ]);
      const corruptRes = await rawRequest(port, 'POST', '/api/backup/import', {
        cookie: sessionCookie,
        body: corruptForm.body,
        headers: { 'Content-Type': corruptForm.contentType },
      });
      expect(corruptRes.status).toBe(400);

      // Import valid backup -> restores deleted note
      const restoreForm = buildMultipart([
        { name: 'backup', filename: 'backup.zip', data: exportRes.body },
      ]);
      const restoreRes = await rawRequest(port, 'POST', '/api/backup/import', {
        cookie: sessionCookie,
        body: restoreForm.body,
        headers: { 'Content-Type': restoreForm.contentType },
      });
      expect(restoreRes.status).toBe(200);
      expect(restoreRes.json().ok).toBe(true);
      expect(restoreRes.json().requiresRelogin).toBe(false);

      const restoredNote = await rawRequest(port, 'GET', `/api/notes/${persistedNoteId}`, {
        cookie: sessionCookie,
      });
      expect(restoredNote.status).toBe(200);
      expect(restoredNote.json().note.title).toBe('Pharmacokinetics Assay');
    });
  });

  describe('5. Full Child-Process Restart Persistence', () => {
    it('preserves credentials, uploaded files byte-for-byte, folders, notes, projects, tasks, and activity logs across server restart', async () => {
      await stopServer(serverProc);
      serverProc = null;

      port = await getFreePort();
      serverProc = await startServer(port, dataDir);

      // Existing session still valid after restart
      const statusWithOldCookie = await rawRequest(port, 'GET', '/api/auth/status', {
        cookie: sessionCookie,
      });
      expect(statusWithOldCookie.status).toBe(200);
      expect(statusWithOldCookie.json().initialized).toBe(true);
      expect(statusWithOldCookie.json().authenticated).toBe(true);

      // Fresh login with updated password also succeeds
      const freshLogin = await jsonRequest(port, 'POST', '/api/auth/login', {
        password: updatedPassword,
      });
      expect(freshLogin.status).toBe(200);
      const freshCookie = extractSessionCookie(freshLogin.headers);

      // Uploaded file byte-for-byte intact
      const fileDl = await rawRequest(port, 'GET', `/api/files/${persistedTxtFileId}/download`, {
        cookie: freshCookie,
      });
      expect(fileDl.status).toBe(200);
      expect(fileDl.body.equals(persistedTxtBytes)).toBe(true);

      // Folder intact
      const folders = await rawRequest(port, 'GET', '/api/folders?scope=files', {
        cookie: freshCookie,
      });
      expect(folders.status).toBe(200);
      expect(folders.json().folders.some((f: any) => f.id === persistedFolderId)).toBe(true);

      // Note intact
      const note = await rawRequest(port, 'GET', `/api/notes/${persistedNoteId}`, {
        cookie: freshCookie,
      });
      expect(note.status).toBe(200);
      expect(note.json().note.title).toBe('Pharmacokinetics Assay');

      // Project & task progress intact
      const project = await rawRequest(port, 'GET', `/api/projects/${persistedProjectId}`, {
        cookie: freshCookie,
      });
      expect(project.status).toBe(200);
      expect(project.json().project.name).toBe('LNP Delivery Study');
      expect(project.json().project.completedTasks).toBe(1);
      expect(project.json().project.totalTasks).toBe(2);
      expect(project.json().project.progressPercent).toBe(50);

      // Activity logs intact
      const activity = await rawRequest(port, 'GET', '/api/activity?limit=50', {
        cookie: freshCookie,
      });
      expect(activity.status).toBe(200);
      expect(activity.json().activities.length).toBeGreaterThan(0);
    }, 20_000);
  });
});
