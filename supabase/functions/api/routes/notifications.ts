// NotificationController: the red dot is per (user, record), stored on the notification.
import { Hono } from 'hono';
import type { AppEnv } from '../lib/env.ts';
import { abort, boolParam, ok, paginate, perPage, routeId } from '../lib/http.ts';
import { readInput, validate } from '../lib/validate.ts';
import { requireFound } from '../lib/middleware.ts';
import { markSeen, NEWS_TYPES, type NewsType } from '../services/recordNews.ts';
import { deliverDueReminders } from '../services/monitoring.ts';
import { FOLLOW_UP_NOTIFICATION_TYPES, runFollowUpAlertsQuietly } from '../services/followUp.ts';

export const notificationRoutes = new Hono<AppEnv>();

/** Optional scope: general (everything but follow-up) or follow_up; without it every notification (as before). */
function scopeClause(scope: unknown): string | null {
  const types = FOLLOW_UP_NOTIFICATION_TYPES.map((t) => `'${t}'`).join(', ');
  if (scope === 'general') return `type not in (${types})`;
  if (scope === 'follow_up') return `type in (${types})`;
  return null;
}

const RECORD_KEYS: Record<string, string> = {
  applicant: 'applicant_id',
  inquiry: 'inquiry_id',
  activity: 'activity_id',
  supply_request: 'supply_request_id',
};

notificationRoutes.get('/', async (c) => {
  const { db } = c.get('deps');
  await deliverDueReminders(db, c.get('user'));
  // Overdue (to Sales) / Stalled (to Admins) alerts: throttled, never fails the bell.
  await runFollowUpAlertsQuietly(db);
  const where = ['user_id = $1'];
  if (boolParam(c.req.query('unread_only'))) where.push('read_at is null');
  const scoped = scopeClause(c.req.query('scope'));
  if (scoped) where.push(scoped);
  // The bell's next page: the ones after the last on screen, so new ones never shift the list.
  const params: unknown[] = [c.get('user').id];
  const before = Number(c.req.query('before_id'));
  if (Number.isSafeInteger(before) && before > 0) {
    params.push(before);
    where.push(`(created_at, id) < (select n.created_at, n.id from system_notifications n where n.id = $2 and n.user_id = $1)`);
  }
  return paginate(c, db, {
    columns: '*', from: 'system_notifications', where, params,
    orderBy: 'created_at desc, id desc', perPage: perPage(c, 30),
  });
});

notificationRoutes.post('/mark-seen', async (c) => {
  const { db } = c.get('deps');
  const v = await validate(db, await readInput(c), {
    record_type: ['required', `in:${Object.keys(RECORD_KEYS).join(',')}`],
    record_id: ['required', 'integer', 'min:1'],
  });
  // The key comes from the fixed map above, never from the request.
  const marked = await db.query(
    `update system_notifications set read_at = now()
     where user_id = $1 and read_at is null and (data ->> '${RECORD_KEYS[v.record_type]}')::bigint = $2 returning id`,
    [c.get('user').id, v.record_id],
  );
  return ok(c, { marked: marked.length }, 'Record marked as seen.');
});

/** Opening a record: its blue dot goes away for this user, whatever they do next. */
notificationRoutes.post('/news-seen', async (c) => {
  const { db } = c.get('deps');
  const v = await validate(db, await readInput(c), { record_type: ['required', `in:${NEWS_TYPES.join(',')}`], record_id: ['required', 'integer', 'min:1'] });
  await markSeen(db, c.get('user').id, v.record_type as NewsType, [v.record_id]);
  return ok(c, null);
});

notificationRoutes.patch('/read-all', async (c) => {
  const scoped = scopeClause(c.req.query('scope'));
  await c.get('deps').db.query(`update system_notifications set read_at = now() where user_id = $1 and read_at is null${scoped ? ` and ${scoped}` : ''}`, [c.get('user').id]);
  return ok(c, null, 'All notifications marked as read.');
});

notificationRoutes.patch('/:notification/read', async (c) => {
  const { db } = c.get('deps');
  const id = routeId(c, 'notification');
  const [row] = await db.query(`select user_id from system_notifications where id = $1`, [id]);
  requireFound(row);
  if (row.user_id !== c.get('user').id) abort(404, 'Record not found.');
  const [saved] = await db.query(`update system_notifications set read_at = now() where id = $1 returning *`, [id]);
  return ok(c, saved, 'Notification marked as read.');
});
