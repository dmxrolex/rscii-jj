// Assemble an uploaded export and post it into the user's chat with the bot.
import { api, InputFile, EndpointError } from 'sdk';
import { readAll, drop, concat } from '../lib/files.js';

const STICKER = new Set(['tgs', 'sticker']);

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  const { id, n, fmt } = input || {};
  if (!/^[a-z0-9]{4,16}$/.test(String(id))) throw new EndpointError('Bad upload id', { code: 'BAD_ID' });
  const key = `${u.id}:${id}`;
  const rows = await readAll(key);
  if (rows.length !== n || rows.some((r, k) => r.i !== k)) throw new EndpointError('Upload incomplete, try again', { code: 'INCOMPLETE' });
  const bytes = concat(rows.map(r => r.data));
  const name = String(input.name || 'ascii.bin').replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 80);
  const type = String(input.mime || 'application/octet-stream').slice(0, 80);
  const file = new InputFile(bytes, name, { type });
  const chat_id = u.id;
  try {
    if (STICKER.has(fmt)) {
      try {
        await api.sendSticker({ chat_id, sticker: file, emoji: '✨',
          reply_markup: { inline_keyboard: [[{ text: '➕ Add to my pack', callback_data: 'pack' }]] } });
      } catch {
        // not accepted as a sticker (size/spec) → deliver as a file anyway
        await api.sendDocument({ chat_id, document: new InputFile(bytes, name, { type }), caption: 'Telegram didn\'t accept it as a sticker, here is the file.' });
      }
    } else if (fmt === 'mp4' || fmt === 'm4v') {
      await api.sendVideo({ chat_id, video: file, supports_streaming: true });
      await api.sendDocument({ chat_id, document: new InputFile(bytes, name, { type }), disable_content_type_detection: true });
    } else {
      await api.sendDocument({ chat_id, document: file, disable_content_type_detection: true });
    }
  } catch (e) {
    throw new EndpointError(/blocked|chat not found|PEER/i.test(e?.description || '') ? 'Start the bot first' : 'Telegram refused the file', { code: 'SEND_FAILED' });
  } finally {
    await drop(key);
  }
  return { ok: true, size: bytes.length };
}
