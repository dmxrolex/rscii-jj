// "Add to my pack" under a delivered sticker.
import { api, BotApiError } from 'sdk';
import { packName } from '../lib/bot.js';

export default async function (q) {
  const answer = (text, alert = false) => api.answerCallbackQuery({ callback_query_id: q.id, text, show_alert: alert }).catch(() => {});
  if (!q.data?.startsWith('pack')) return answer('');
  const st = q.message?.sticker;
  if (!st) return answer('Sticker not found', true);
  const user_id = q.from.id, name = await packName(user_id);
  const format = st.is_animated ? 'animated' : st.is_video ? 'video' : 'static';
  const sticker = { sticker: st.file_id, format, emoji_list: ['✨'] };
  try {
    let exists = true;
    try { await api.getStickerSet({ name }); } catch (e) { if (e instanceof BotApiError && e.code === 400) exists = false; else throw e; }
    if (exists) await api.addStickerToSet({ user_id, name, sticker });
    else await api.createNewStickerSet({ user_id, name, title: 'My ASCII stickers', stickers: [sticker] });
    await answer('Added ✨');
    await api.sendMessage({
      chat_id: q.message.chat.id, text: 'Added to your pack.',
      reply_markup: { inline_keyboard: [[{ text: 'Open pack', url: `https://t.me/addstickers/${name}` }]] },
    });
  } catch (e) {
    const d = e?.description || '';
    await answer(/STICKERS_TOO_MUCH/.test(d) ? 'Your pack is full' : /PEER_ID_INVALID|bot was blocked/i.test(d) ? 'Start the bot first' : 'Telegram refused this sticker' + (d ? `: ${d}` : ''), true);
  }
}
