// The Mini App reports what went wrong (no file contents, just the error text).
import { db, EndpointError } from 'sdk';
import { and, eq, gt, sql } from 'sdk/db';
import { errors } from '../schema.js';
import { sweepLogs } from '../lib/limits.js';

const cut = (v, n) => String(v ?? '').slice(0, n);

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  const since = Math.floor(Date.now() / 1000) - 3600;
  const r = await db.select({ n: sql`count(*)` }).from(errors).where(and(eq(errors.userId, u.id), gt(errors.created, since))).get();
  if (Number(r?.n || 0) >= 40) return { ok: true, dropped: true };
  await db.insert(errors).values({
    userId: u.id, where: cut(input?.where, 40), code: cut(input?.code, 40), message: cut(input?.message, 500),
    platform: cut(`${input?.platform || ''} ${input?.version || ''}`.trim(), 40), ua: cut(input?.ua, 200),
  });
  if (Math.random() < 0.05) await sweepLogs();
  return { ok: true };
}
