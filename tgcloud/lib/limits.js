// Per-user limits so one person can't crowd out everyone else.
import { db, EndpointError } from 'sdk';
import { and, eq, gt, lt, like, sql } from 'sdk/db';
import { chunks, deliveries, errors } from '../schema.js';

const now = () => Math.floor(Date.now() / 1000);
export const SENDS_PER_10MIN = 30;
export const OPEN_UPLOADS = 3;

/** Uploads a user has in flight (chunks not yet delivered), excluding `except`. */
export async function openUploads(userId, except) {
  const rows = await db.select({ key: chunks.key }).from(chunks)
    .where(like(chunks.key, `${userId}:%`)).groupBy(chunks.key).all();
  return rows.filter(r => r.key !== except).length;
}
export async function checkUpload(userId, key) {
  if (await openUploads(userId, key) >= OPEN_UPLOADS)
    throw new EndpointError('Too many uploads at once, wait for the last one to finish', { code: 'RATE_LIMIT' });
}
export async function checkSends(userId) {
  const r = await db.select({ n: sql`count(*)` }).from(deliveries)
    .where(and(eq(deliveries.userId, userId), gt(deliveries.created, now() - 600))).get();
  if (Number(r?.n || 0) >= SENDS_PER_10MIN)
    throw new EndpointError('Too many sends, try again in a few minutes', { code: 'RATE_LIMIT' });
}
export async function sweepLogs() {
  await db.delete(errors).where(lt(errors.created, now() - 14 * 86400));
  await db.delete(deliveries).where(lt(deliveries.created, now() - 2 * 86400));
}
