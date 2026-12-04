// "From Telegram": the bot asks for a sticker / GIF / video; the reply comes back with "Open in studio".
import { api, EndpointError } from 'sdk';

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  try {
    await api.sendMessage({ chat_id: u.id, text: '👇 Send me a sticker, GIF, video or Lottie file — I\'ll open it in the studio.' });
  } catch {
    throw new EndpointError('Start the bot first', { code: 'NO_CHAT' });
  }
  return { ok: true };
}
