// Hand a file the user sent to the bot over to the Mini App, in base64 pieces.
import { api, db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { sources, chunks } from '../schema.js';
import { encode } from '../lib/b64.js';
import { readOne, put, sweep, CHUNK } from '../lib/files.js';

export default async function (input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('Open from Telegram', { code: 'NO_USER' });
  const token = String(input?.token || '');
  const i = Number.isInteger(input?.i) ? input.i : 0;
  const src = await db.select().from(sources).where(eq(sources.token, token)).get();
  if (!src || src.userId !== u.id) throw new EndpointError('File not found', { code: 'NOT_FOUND' });
  const key = `src:${token}`;
  let row = await readOne(key, i);
  if (!row && i === 0) {
    await sweep();
    const bytes = await api.getFileContent(src.fileId);
    const n = Math.max(1, Math.ceil(bytes.length / CHUNK));
    for (let k = 0; k < n; k++) await put(key, k, bytes.subarray(k * CHUNK, (k + 1) * CHUNK));
    row = await readOne(key, 0);
  }
  if (!row) throw new EndpointError('File expired, send it again', { code: 'EXPIRED' });
  const n = await db.$count(chunks, eq(chunks.key, key));
  return { n, i, name: src.name, mime: src.mime, data: encode(row.data) };
}
