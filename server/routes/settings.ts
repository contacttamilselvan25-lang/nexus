import { Router, type Request, type Response } from 'express';
import {
  APP_NAME,
  APP_VERSION,
  HOST,
  KNOWLEDGE_CATEGORIES,
  THEMES,
  getPaths,
  getPort,
} from '../config.js';
import { execute, queryAll, queryOne, withTransaction } from '../db.js';
import { logActivity } from '../utils/activity.js';
import { mapUserProfile, type AuthConfigRow } from '../utils/mappers.js';

export const settingsRouter = Router();

function buildSettingsPayload() {
  const authRow = queryOne<AuthConfigRow>(`SELECT * FROM auth_config WHERE id = 1`);
  const profile = authRow
    ? mapUserProfile(authRow)
    : {
        displayName: 'Operator',
        roleTitle: 'Workspace Owner',
        bio: '',
        avatarColor: '#00ff88',
      };

  const themeRow = queryOne<{ value: string }>(`SELECT value FROM settings WHERE key = 'theme'`);
  const theme =
    themeRow && (THEMES as readonly string[]).includes(themeRow.value)
      ? themeRow.value
      : 'dark';

  const fileAgg = queryOne<{ total_bytes: number; file_count: number }>(
    `SELECT COALESCE(SUM(size_bytes), 0) AS total_bytes, COUNT(*) AS file_count FROM files`
  ) ?? { total_bytes: 0, file_count: 0 };

  const noteCount = queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM notes`)?.c ?? 0;
  const projectCount = queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM projects`)?.c ?? 0;
  const folderCount = queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM folders`)?.c ?? 0;

  const catRows = queryAll<{ cat: string | null; bytes: number; cnt: number }>(
    `SELECT category AS cat, COALESCE(SUM(size_bytes), 0) AS bytes, COUNT(*) AS cnt
     FROM files
     GROUP BY category`
  );
  const catMap = new Map<string, { bytes: number; count: number }>();
  for (const r of catRows) {
    const key = r.cat ?? 'My Files';
    const prev = catMap.get(key) ?? { bytes: 0, count: 0 };
    catMap.set(key, {
      bytes: prev.bytes + Number(r.bytes),
      count: prev.count + Number(r.cnt),
    });
  }

  const byCategory: Array<{ category: string; bytes: number; count: number }> = [
    {
      category: 'My Files',
      bytes: catMap.get('My Files')?.bytes ?? 0,
      count: catMap.get('My Files')?.count ?? 0,
    },
    ...KNOWLEDGE_CATEGORIES.map((category) => ({
      category,
      bytes: catMap.get(category)?.bytes ?? 0,
      count: catMap.get(category)?.count ?? 0,
    })),
  ];

  const { dataDir } = getPaths();

  return {
    profile,
    theme,
    storage: {
      totalBytes: Number(fileAgg.total_bytes),
      fileCount: Number(fileAgg.file_count),
      noteCount: Number(noteCount),
      projectCount: Number(projectCount),
      folderCount: Number(folderCount),
      byCategory,
    },
    appInfo: {
      name: APP_NAME,
      version: APP_VERSION,
      host: HOST,
      port: getPort(),
      dataDir,
    },
  };
}

settingsRouter.get('/', (_req: Request, res: Response) => {
  res.json(buildSettingsPayload());
});

settingsRouter.put('/', (req: Request, res: Response) => {
  const authRow = queryOne<AuthConfigRow>(`SELECT * FROM auth_config WHERE id = 1`);
  if (!authRow) {
    res.status(400).json({ error: 'Workspace is not initialized' });
    return;
  }

  let nextDisplayName = authRow.display_name;
  if (req.body?.displayName !== undefined) {
    if (typeof req.body.displayName !== 'string' || req.body.displayName.trim().length === 0) {
      res.status(400).json({ error: 'Display name must be a non-empty string' });
      return;
    }
    nextDisplayName = req.body.displayName.trim().slice(0, 80);
  }

  let nextRoleTitle = authRow.role_title;
  if (req.body?.roleTitle !== undefined) {
    if (typeof req.body.roleTitle !== 'string') {
      res.status(400).json({ error: 'Role title must be a string' });
      return;
    }
    nextRoleTitle = req.body.roleTitle.trim().slice(0, 100);
  }

  let nextBio = authRow.bio;
  if (req.body?.bio !== undefined) {
    if (typeof req.body.bio !== 'string') {
      res.status(400).json({ error: 'Bio must be a string' });
      return;
    }
    nextBio = req.body.bio.slice(0, 1000);
  }

  let nextAvatarColor = authRow.avatar_color;
  if (req.body?.avatarColor !== undefined) {
    if (
      typeof req.body.avatarColor !== 'string' ||
      !/^#[0-9a-fA-F]{6}$/.test(req.body.avatarColor.trim())
    ) {
      res.status(400).json({ error: 'Avatar color must be a 6-digit hex color (e.g. #00ff88)' });
      return;
    }
    nextAvatarColor = req.body.avatarColor.trim();
  }

  let nextTheme: string | undefined;
  if (req.body?.theme !== undefined) {
    if (
      typeof req.body.theme !== 'string' ||
      !(THEMES as readonly string[]).includes(req.body.theme)
    ) {
      res.status(400).json({ error: 'Theme must be dark, midnight, or light' });
      return;
    }
    nextTheme = req.body.theme;
  }

  const now = new Date().toISOString();
  withTransaction(() => {
    execute(
      `UPDATE auth_config
       SET display_name = ?, role_title = ?, bio = ?, avatar_color = ?, updated_at = ?
       WHERE id = 1`,
      nextDisplayName,
      nextRoleTitle,
      nextBio,
      nextAvatarColor,
      now
    );

    if (nextTheme) {
      execute(
        `INSERT INTO settings (key, value, updated_at) VALUES ('theme', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        nextTheme,
        now
      );
    }

    logActivity('SETTINGS_UPDATE', 'settings', '1', nextDisplayName, 'Updated workspace settings');
  });

  res.json({ settings: buildSettingsPayload() });
});
