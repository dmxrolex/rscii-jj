// One piece of a finished export (base64). The Mini App sends them in order, then calls deliver.
import { EndpointError } from 'sdk';
import { decode } from '../lib/b64.js';
import { put, sweep, MAX_CHUNK } from '../lib/files.js';
import { MAX_BYTES } from '../lib/config.js';

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  const { id, i, n, data } = input || {};
  if (!/^[a-z0-9]{4,16}$/.test(String(id))) throw new EndpointError('Bad upload id', { code: 'BAD_ID' });
  if (!Number.isInteger(i) || !Number.isInteger(n) || i < 0 || n < 1 || i >= n || n > 400)
    throw new EndpointError('Bad chunk', { code: 'BAD_CHUNK' });
  const bytes = decode(data || '');
  if (!bytes.length || bytes.length > MAX_CHUNK) throw new EndpointError('Bad chunk size', { code: 'BAD_SIZE' });
  if (i === 0) await sweep();
  await put(`${u.id}:${id}`, i, bytes);
  return { ok: true, i };
}
