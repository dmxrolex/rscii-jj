// "Add to my pack" under a delivered sticker: goes into the user's newest pack of that kind (or starts one).
import { api } from 'sdk';
import { addSticker, latestPack, KIND } from '../lib/packs.js';

export default async function (q) {
  const answer = (text, alert = false) => api.answerCallbackQuery({ callback_query_id: q.id, text, show_alert: alert }).catch(() => {});
  if (!q.data?.startsWith('pack')) return answer('');
  const st = q.message?.sticker;
  if (!st) return answer('Sticker not found', true);
  const kind = st.is_animated ? 'animated' : st.is_video ? 'video' : null;
  if (!kind) return answer('Only animated and video stickers can be added', true);
  try {
    const prev = await latestPack(q.from.id, kind);
    let res;
    try { res = await addSticker({ user: q.from, kind, sticker: st.file_id, pack: prev && prev.count < 120 ? prev.name : null }); }
    catch (e) { if (prev && e?.code === 'PACK_FULL') res = await addSticker({ user: q.from, kind, sticker: st.file_id }); else throw e; }
    await answer('Added ✨');
    await api.sendMessage({
      chat_id: q.message.chat.id, text: `Added to <b>${res.title.replace(/[<>&]/g, '')}</b> · ${res.count} sticker${res.count === 1 ? '' : 's'}`, parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: 'Open pack', url: res.link }]] },
    });
  } catch (e) { await answer(e?.message || 'Telegram refused this sticker', true); }
}
