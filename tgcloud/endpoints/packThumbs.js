// Small previews of a pack's stickers (Telegram's own thumbnails), as data URLs.
import { api, EndpointError } from 'sdk';
import { ownedPack } from '../lib/packs.js';
import { encode } from '../lib/b64.js';

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  const row = await ownedPack(u.id, input?.name);
  let set; try { set = await api.getStickerSet({ name: row.name }); } catch { return { thumbs: [] }; }
  const picks = (set.stickers || []).slice(-4).reverse().map(s => s.thumbnail?.file_id).filter(Boolean);
  const thumbs = [];
  for (const id of picks) {
    try {
      const bytes = await api.getFileContent(id);
      if (bytes.length < 60 * 1024) thumbs.push('data:image/webp;base64,' + encode(bytes));
    } catch {}
  }
  return { thumbs };
}
