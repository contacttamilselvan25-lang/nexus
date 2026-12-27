<div align="center">

# NEXUS

**Your Local-First Personal Digital Workspace**

Self-contained, password-protected workspace for Windows built with React, TypeScript, Tailwind CSS, Node.js, built-in `node:sqlite`, and local filesystem storage.  
Zero cloud dependencies · Zero Docker containers · Localhost-only (`127.0.0.1`)

![Version](https://img.shields.io/badge/version-1.0.0-blue?style=flat-square)
![Node](https://img.shields.io/badge/node-%3E%3D22-339933?style=flat-square&logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/react-18-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/typescript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/sqlite-node%3Asqlite-003B57?style=flat-square&logo=sqlite&logoColor=white)
![Privacy](https://img.shields.io/badge/privacy-100%25%20local--first-success?style=flat-square)

</div>

---

## Features at a Glance

| Module | What it does |
| --- | --- |
| **Overview Dashboard** | At-a-glance metrics, recent activity, pinned notes, and active projects. |
| **Files & Folders** | Local file vault with safe upload validation, folder hierarchy, and UUID disk storage. |
| **Projects** | Track active workstreams with status, priority, descriptions, and milestones. |
| **Notes** | Rich Markdown note-taking with live sanitized preview, tagging, and pinning. |
| **Knowledge Base** | Fast cross-workspace search and structured reference browsing. |
| **Activity Log** | Chronological audit trail of actions across files, notes, projects, and settings. |
| **Settings & Security** | Password management (`scrypt`), theme controls, and one-click `.zip` backup/restore. |

---

## Visual Tour

### First-Run Setup & Authentication
Protect your workspace locally with `crypto.scryptSync` password hashing and `HttpOnly; SameSite=Strict` session cookies.

![First-Run Setup](docs/screenshots/01-setup.png)

### Overview Dashboard
Your command center summarizing projects, notes, files, and recent workspace activity.

![Overview Dashboard](docs/screenshots/02-overview.png)

### Files Vault
Organize documents, spreadsheets, PDFs, images, and archives safely on disk with strict extension allowlisting and magic-byte validation.

![Files View](docs/screenshots/03-files.png)

### Projects
Manage initiatives with statuses, priorities, and structured project details.

![Projects View](docs/screenshots/04-projects.png)

### Notes
Write, pin, tag, and preview Markdown notes locally with DOMPurify sanitization.

![Notes View](docs/screenshots/05-notes.png)

### Knowledge Base
Explore connected notes, tags, and reference items in one unified view.

![Knowledge View](docs/screenshots/06-knowledge.png)

### Activity Timeline
Keep track of every workspace event with a clean chronological audit feed.

![Activity View](docs/screenshots/07-activity.png)

### Settings, Security & Backup
Update your password, customize preferences, and export/import full atomic `.zip` workspace backups.

![Settings View](docs/screenshots/08-settings.png)

---

## Quick Start

### Prerequisites
- **Windows 11** (or Windows 10)
- **Node.js `v22+` / `v24+`** (uses built-in `node:sqlite`; no C++ build tools required)
- **npm `v10+`**

### Installation
```powershell
git clone <your-repo-url>
cd nexus
npm install
npm run build
```

### One-Click Start & Stop (Windows)
- **Start:** Double-click `START.bat` (auto-installs/builds if needed, starts on `http://127.0.0.1:3000`, and opens your browser).
- **Stop:** Double-click `STOP.bat` to cleanly shut down the server.

> Set `PORT=3100` to use a custom port, or `NEXUS_NO_OPEN=1` to skip auto-opening the browser.

---

## Development & Testing

```powershell
npm run build        # Build Vite client (dist/client) and TypeScript server (dist/server)
npm run typecheck    # Typecheck both client and server
npm start            # Run production server (node dist/server/index.js)
npm run dev          # Run Vite dev server (proxies /api to http://127.0.0.1:3000)
npm run test:api     # Run Vitest backend API, security & persistence suite
npm run test:e2e     # Run Playwright end-to-end browser tests
npm test             # Run both API and E2E test suites
```

---

## Security & Privacy Model

- **100% Localhost Binding:** Server binds strictly to `127.0.0.1` with strict `Host` and mutating `Origin` checks.
- **No Personal Data in Git:** `.gitignore` excludes `data/`, `*.db`, `*.sqlite*`, `.env*`, keys, logs, PID files, and backup `.zip` archives.
- **Strong Local Auth:** Passwords are salted and hashed with `crypto.scryptSync` (`N=16384, r=8, p=1`); session tokens are stored as SHA-256 hashes.
- **Hardened File Uploads:** Strict allowlist (`PDF`, `DOCX`, `DOC`, `XLSX`, `PPTX`, `TXT`, `MD`, `CSV`, `PNG`, `JPG`, `JPEG`, `MP4`, `ZIP`), magic-byte / UTF-8 checks, UUID filenames, and path-traversal protection.
- **No External Uploads:** Remote URL imports are disabled by design.

---

## Backup & Restore

1. Open **Settings → Backup & Restore**.
2. Click **Export Backup (.zip)** to download a consistent SQLite snapshot (`nexus.db`), `manifest.json`, and all uploaded files (`storage/files/`).
3. To restore, upload a previously exported `.zip` under **Import Backup (.zip)**. Archives are validated for zip-slip safety, `manifest.json`, SQLite `PRAGMA integrity_check`, and file completeness before atomic replacement with rollback protection.

---

<div align="center">
  <sub>Built for speed, privacy, and local ownership.</sub>
</div>
