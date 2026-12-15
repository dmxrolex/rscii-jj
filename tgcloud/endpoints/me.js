// Who is this? Called when the Mini App opens; init data is verified by the platform.
import { EndpointError } from 'sdk';
import { touch } from '../lib/users.js';
import { botName } from '../lib/bot.js';

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  const row = await touch(u);
  return {
    bot: await botName(),
    user: { id: u.id, first_name: u.first_name, username: u.username || null, photo_url: u.photo_url || null },
    settings: row?.settings || null, preset: row?.preset || null, exports: row?.exports || 0,
  };
}
