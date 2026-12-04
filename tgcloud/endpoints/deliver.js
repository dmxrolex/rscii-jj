// Assemble an uploaded export and post it into the user's chat with the bot.
// Idempotent: a retried call for the same upload never posts twice.
import { api, db, InputFile, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { readAll, drop, concat } from '../lib/files.js';
import { checkSends } from '../lib/limits.js';
import { MAX_BYTES } from '../lib/config.js';
import { deliveries, errors } from '../schema.js';

const STICKER = new Set(['tgs', 'sticker']);
const ACTION = { mp4: 'upload_video', m4v: 'upload_video', tgs: 'choose_sticker', sticker: 'choose_sticker' };

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  const { id, n, fmt } = input || {};
  if (!/^[a-z0-9]{4,16}$/.test(String(id))) throw new EndpointError('Bad upload id', { code: 'BAD_ID' });
  const key = `${u.id}:${id}`;

  const prev = await db.select().from(deliveries).where(eq(deliveries.key, key)).get();
  if (prev?.status === 'sent') return { ok: true, size: prev.size, repeat: true };
  if (prev?.status === 'sending') throw new EndpointError('Still sending, one moment', { code: 'IN_PROGRESS' });

  const rows = await readAll(key);
  if (rows.length !== n || rows.some((r, k) => r.i !== k)) throw new EndpointError('Upload incomplete, try again', { code: 'INCOMPLETE' });
  const bytes = concat(rows.map(r => r.data));
  if (bytes.length > MAX_BYTES) { await drop(key); throw new EndpointError('Over 50 MB', { code: 'TOO_LARGE' }); }
  if (!prev) await checkSends(u.id);

  const row = { key, userId: u.id, fmt: String(fmt || '').slice(0, 12), size: bytes.length, status: 'sending' };
  await db.insert(deliveries).values(row).onConflictDoUpdate({ target: deliveries.key, set: { status: 'sending' } });

  const name = String(input.name || 'ascii.bin').replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 80);
  const type = String(input.mime || 'application/octet-stream').slice(0, 80);
  const file = () => new InputFile(bytes, name, { type });
  const chat_id = u.id;
  let refused = null;
  try { await api.sendChatAction({ chat_id, action: ACTION[fmt] || 'upload_document' }); } catch {}
  try {
    if (STICKER.has(fmt)) {
      try {
        await api.sendSticker({ chat_id, sticker: file(), emoji: '✨',
          reply_markup: { inline_keyboard: [[{ text: '➕ Add to my pack', callback_data: 'pack' }]] } });
      } catch (e) {
        if (/blocked|chat not found|PEER/i.test(e?.description || '')) throw e;
        const why = String(e?.description || e?.message || 'unknown').slice(0, 200);
        refused = why;
        try { await db.insert(errors).values({ userId: u.id, where: 'deliver:sticker', code: fmt, message: `${why} (${bytes.length} B)` }); } catch {}
        await api.sendDocument({ chat_id, document: file(), caption: `Telegram didn't accept it as a sticker (${why}). Here is the file.` });
      }
    } else if (fmt === 'mp4' || fmt === 'm4v') {
      await api.sendVideo({ chat_id, video: file(), supports_streaming: true });
      await api.sendDocument({ chat_id, document: file(), disable_content_type_detection: true });
    } else {
      await api.sendDocument({ chat_id, document: file(), disable_content_type_detection: true });
    }
  } catch (e) {
    await db.update(deliveries).set({ status: 'failed' }).where(eq(deliveries.key, key));
    const blocked = /blocked|chat not found|PEER/i.test(e?.description || '');
    if (blocked) await drop(key);              // keep the pieces otherwise, so "Try again" can resend
    throw new EndpointError(blocked ? 'Start the bot first' : 'Telegram refused the file', { code: 'SEND_FAILED' });
  }
  await db.update(deliveries).set({ status: 'sent' }).where(eq(deliveries.key, key));
  await drop(key);
  return { ok: true, size: bytes.length, sticker: STICKER.has(fmt) ? !refused : undefined, why: refused || undefined };
}
