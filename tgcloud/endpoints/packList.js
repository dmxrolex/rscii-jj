// The user's packs, refreshed from Telegram (packs they deleted there disappear).
import { db, EndpointError } from 'sdk';
import { eq, desc } from 'sdk/db';
import { packs } from '../schema.js';
import { refreshPack, link } from '../lib/packs.js';
import { botName } from '../lib/bot.js';

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  const rows = await db.select().from(packs).where(eq(packs.userId, u.id)).orderBy(desc(packs.created)).limit(30).all();
  const fresh = (await Promise.all(rows.map(refreshPack))).filter(Boolean);
  return {
    bot: await botName(),
    packs: fresh.map(p => ({ name: p.name, title: p.title, kind: p.kind, count: p.count, link: link(p.name), created: p.created })),
  };
}
