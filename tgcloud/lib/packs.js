// Sticker packs: Telegram allows one kind per set, and a bot may only edit sets named `*_by_<bot>`.
import { api, db, BotApiError, EndpointError } from 'sdk';
import { and, eq, desc } from 'sdk/db';
import { packs } from '../schema.js';
import { botName } from './bot.js';

export const KIND = { tgs: 'animated', sticker: 'video' };
export const link = name => `https://t.me/addstickers/${name}`;
const MAX_STICKERS = 120;

/** "My stickers · @studio_bot": the pack is credited to the studio in its title. */
export async function creditTitle(title) {
  const suffix = ` · @${await botName()}`;
  const base = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 64 - suffix.length).trim() || 'ASCII stickers';
  return base + suffix;
}
async function freshName(userId, kind) {
  const rnd = Math.random().toString(36).slice(2, 7).replace(/[^a-z0-9]/g, 'x');
  return `ascii_${userId}_${kind[0]}${rnd}_by_${await botName()}`;
}
export async function ownedPack(userId, name) {
  const row = await db.select().from(packs).where(and(eq(packs.name, String(name)), eq(packs.userId, userId))).get();
  if (!row) throw new EndpointError('Pack not found', { code: 'NO_PACK' });
  return row;
}
export const latestPack = (userId, kind) =>
  db.select().from(packs).where(and(eq(packs.userId, userId), eq(packs.kind, kind))).orderBy(desc(packs.created)).get();

async function refresh(row) {
  try {
    const set = await api.getStickerSet({ name: row.name });
    const count = set.stickers?.length ?? row.count;
    await db.update(packs).set({ count, title: set.title || row.title }).where(eq(packs.name, row.name));
    return { ...row, count, title: set.title || row.title, stickers: set.stickers || [] };
  } catch (e) {
    if (e instanceof BotApiError && e.code === 400) { await db.delete(packs).where(eq(packs.name, row.name)); return null; }   // deleted in Telegram
    return { ...row, stickers: [] };
  }
}
export { refresh as refreshPack };

const explain = e => {
  const d = String(e?.description || e?.message || '');
  if (/STICKERS_TOO_MUCH|too many stickers/i.test(d)) return new EndpointError('This pack is full, start a new one', { code: 'PACK_FULL' });
  if (/PEER_ID_INVALID|bot was blocked|user not found/i.test(d)) return new EndpointError('Start the bot first', { code: 'START_BOT' });
  return new EndpointError('Telegram refused this sticker' + (d ? `: ${d.slice(0, 120)}` : ''), { code: 'PACK_REFUSED' });
};

/**
 * Add one sticker for `user`. `sticker` is a file_id or an InputFile.
 * With `pack` it goes into that set, otherwise a new set is created (named `title`, credited to the bot).
 */
export async function addSticker({ user, kind, sticker, emoji = '✨', pack = null, title = '' }) {
  const input = { sticker, format: kind, emoji_list: [String(emoji || '✨').slice(0, 8)] };
  let row;
  if (pack) {
    row = await ownedPack(user.id, pack);
    if (row.kind !== kind) throw new EndpointError(`This pack holds ${row.kind === 'animated' ? 'TGS' : 'video'} stickers only`, { code: 'WRONG_KIND' });
    try { await api.addStickerToSet({ user_id: user.id, name: row.name, sticker: input }); } catch (e) { throw explain(e); }
  } else {
    const t = await creditTitle(title || `${user.first_name || 'My'}'s ASCII`);
    for (let a = 0; ; a++) {
      const name = await freshName(user.id, kind);
      try {
        await api.createNewStickerSet({ user_id: user.id, name, title: t, stickers: [input], sticker_type: 'regular' });
        row = { name, userId: user.id, title: t, kind, count: 1 };
        await db.insert(packs).values(row);
        break;
      } catch (e) { if (a < 2 && /already occupied|name is already/i.test(e?.description || '')) continue; throw explain(e); }
    }
  }
  const r = await refresh(row);
  return { name: row.name, title: r?.title || row.title, kind, count: r?.count ?? (row.count + 1), link: link(row.name), full: (r?.count ?? 0) >= MAX_STICKERS };
}
