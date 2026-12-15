import { api, db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { packs } from '../schema.js';
import { ownedPack } from '../lib/packs.js';

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  const row = await ownedPack(u.id, input?.name);
  try { await api.deleteStickerSet({ name: row.name }); } catch (e) { if (!/STICKERSET_INVALID|not found/i.test(e?.description || '')) throw new EndpointError('Telegram refused to delete it', { code: 'DELETE_FAILED' }); }
  await db.delete(packs).where(eq(packs.name, row.name));
  return { ok: true };
}
