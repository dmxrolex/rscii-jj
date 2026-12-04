// Remember a user's look (so it follows them across devices) and count exports.
import { db, EndpointError } from 'sdk';
import { sql } from 'sdk/db';
import { users } from '../schema.js';
import { byId, touch } from '../lib/users.js';

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  await touch(u);
  const set = {};
  if (input?.settings && typeof input.settings === 'object') {
    const s = JSON.stringify(input.settings);
    if (s.length > 4000) throw new EndpointError('Settings too large', { code: 'TOO_LARGE' });
    set.settings = input.settings;
  }
  if (typeof input?.preset === 'string') set.preset = input.preset.slice(0, 32);
  if (input?.exported) set.exports = sql`${users.exports} + 1`;
  if (Object.keys(set).length) await db.update(users).set(set).where(byId(u.id));
  return { ok: true };
}
