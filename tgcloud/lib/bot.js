import { api } from 'sdk';
import { APP_URL } from './config.js';

let me = null;
export async function botName() { return (me ||= await api.getMe()).username; }

export const openButton = (text = 'Open studio', query = '') =>
  ({ inline_keyboard: [[{ text, web_app: { url: APP_URL + query } }]] });

/** One sticker set per user, holding both animated (.tgs) and video stickers. */
export async function packName(userId) { return `ascii_${userId}_by_${await botName()}`; }
