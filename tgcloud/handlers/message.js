// /start opens the studio. Any animation sent to the bot gets an "Open in studio" button,
// because a Mini App's file picker can't reach Telegram stickers.
import { api, db } from 'sdk';
import { sources } from '../schema.js';
import { openButton } from '../lib/bot.js';
import { touch } from '../lib/users.js';

const MAX = 20 * 1024 * 1024;      // Bot API getFile limit

function pickFile(m) {
  if (m.sticker) {
    const s = m.sticker;
    const ext = s.is_animated ? 'tgs' : s.is_video ? 'webm' : 'webp';
    return { file: s, name: `sticker.${ext}`, mime: s.is_animated ? 'application/x-tgsticker' : s.is_video ? 'video/webm' : 'image/webp' };
  }
  if (m.animation) return { file: m.animation, name: m.animation.file_name || 'animation.mp4', mime: m.animation.mime_type };
  if (m.video) return { file: m.video, name: m.video.file_name || 'video.mp4', mime: m.video.mime_type };
  if (m.video_note) return { file: m.video_note, name: 'round.mp4', mime: 'video/mp4' };
  if (m.photo?.length) return { file: m.photo[m.photo.length - 1], name: 'photo.jpg', mime: 'image/jpeg' };
  if (m.document) return { file: m.document, name: m.document.file_name || 'file', mime: m.document.mime_type };
  return null;
}

const token = () => Array.from({ length: 12 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('');

export default async function (message) {
  const chat_id = message.chat.id;
  if (message.chat.type !== 'private') return;
  if (message.from) await touch(message.from).catch(() => {});

  const text = message.text || '';
  if (text.startsWith('/start') || text.startsWith('/help')) {
    await api.sendMessage({
      chat_id,
      text: '👾 <b>ASCII Studio</b>\n\nTurn any video, GIF, sticker or Lottie into living ASCII art and export it to MP4, WebM, GIF, TGS, Lottie and more.\n\nTap <b>Open studio</b>, or send me a sticker, GIF or video to start with it.',
      parse_mode: 'HTML',
      reply_markup: openButton(),
    });
    return;
  }

  const f = pickFile(message);
  if (!f) {
    await api.sendMessage({ chat_id, text: 'Send a sticker, GIF, video or Lottie file, or open the studio.', reply_markup: openButton() });
    return;
  }
  if (f.file.file_size && f.file.file_size > MAX) {
    await api.sendMessage({ chat_id, reply_to_message_id: message.message_id, text: 'That file is over 20 MB. Open the studio and upload it there.', reply_markup: openButton() });
    return;
  }
  const t = token();
  await db.insert(sources).values({ token: t, userId: message.from.id, fileId: f.file.file_id, name: f.name, mime: f.mime || null, size: f.file.file_size || null });
  await api.sendMessage({
    chat_id, reply_to_message_id: message.message_id,
    text: 'Got it ✨ Open it in the studio:',
    reply_markup: openButton('Open in studio', '?src=' + t),
  });
}
