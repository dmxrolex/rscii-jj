// Add an uploaded sticker (TGS or video) to one of the user's packs, or to a new pack.
import { db, InputFile, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { readAll, drop, concat } from '../lib/files.js';
import { checkSends } from '../lib/limits.js';
import { addSticker, KIND } from '../lib/packs.js';
import { deliveries } from '../schema.js';

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  const { id, n, fmt } = input || {};
  const kind = KIND[fmt];
  if (!kind) throw new EndpointError('Only stickers can go in a pack', { code: 'BAD_FORMAT' });
  if (!/^[a-z0-9]{4,16}$/.test(String(id))) throw new EndpointError('Bad upload id', { code: 'BAD_ID' });
  const key = `${u.id}:${id}`;

  const prev = await db.select().from(deliveries).where(eq(deliveries.key, key)).get();
  if (prev?.status === 'sent') return { ok: true, repeat: true };
  if (prev?.status === 'sending') throw new EndpointError('Still adding, one moment', { code: 'IN_PROGRESS' });

  const rows = await readAll(key);
  if (rows.length !== n || rows.some((r, k) => r.i !== k)) throw new EndpointError('Upload incomplete, try again', { code: 'INCOMPLETE' });
  const bytes = concat(rows.map(r => r.data));
  if (bytes.length > 512 * 1024) { await drop(key); throw new EndpointError('Too big for a sticker', { code: 'TOO_LARGE' }); }
  if (!prev) await checkSends(u.id);
  await db.insert(deliveries).values({ key, userId: u.id, fmt: 'pack:' + fmt, size: bytes.length, status: 'sending' })
    .onConflictDoUpdate({ target: deliveries.key, set: { status: 'sending' } });
  try {
    const sticker = new InputFile(bytes, fmt === 'tgs' ? 'sticker.tgs' : 'sticker.webm', { type: fmt === 'tgs' ? 'application/x-tgsticker' : 'video/webm' });
    const res = await addSticker({ user: u, kind, sticker, emoji: input.emoji, pack: input.pack || null, title: input.title });
    await db.update(deliveries).set({ status: 'sent' }).where(eq(deliveries.key, key));
    await drop(key);
    return { ok: true, ...res };
  } catch (e) {
    await db.update(deliveries).set({ status: 'failed' }).where(eq(deliveries.key, key));
    throw e;
  }
}
