import crypto from 'node:crypto';
import { execute } from '../db.js';

export function logActivity(
  actionType: string,
  entityType: string,
  entityId: string | null,
  entityName: string,
  details = ''
): void {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  execute(
    `INSERT INTO activity_logs (id, action_type, entity_type, entity_id, entity_name, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    actionType,
    entityType,
    entityId,
    entityName,
    details,
    createdAt
  );
}
