import { Router, type Request, type Response } from 'express';
import { queryAll } from '../db.js';
import { mapActivity, type ActivityRow } from '../utils/mappers.js';

export const activityRouter = Router();

activityRouter.get('/', (req: Request, res: Response) => {
  const rawLimit = Number(req.query.limit ?? 100);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(500, Math.max(1, Math.floor(rawLimit)))
    : 100;

  const entityType =
    typeof req.query.entityType === 'string' &&
    req.query.entityType.trim().length > 0 &&
    req.query.entityType !== 'all'
      ? req.query.entityType.trim()
      : null;

  const rows = entityType
    ? queryAll<ActivityRow>(
        `SELECT * FROM activity_logs WHERE entity_type = ? ORDER BY created_at DESC LIMIT ?`,
        entityType,
        limit
      )
    : queryAll<ActivityRow>(
        `SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT ?`,
        limit
      );

  res.json({ activities: rows.map(mapActivity) });
});
