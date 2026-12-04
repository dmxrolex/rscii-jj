import { db } from 'sdk';
import { and, eq, lt, asc } from 'sdk/db';
import { chunks } from '../schema.js';
import { CHUNK_TTL } from './config.js';

export const CHUNK = 384 * 1024;          // ~512 KB as base64 JSON per request
export const MAX_CHUNK = 512 * 1024;
const now = () => Math.floor(Date.now() / 1000);

export async function sweep() {
  await db.delete(chunks).where(lt(chunks.created, now() - CHUNK_TTL));
}
export async function readAll(key) {
  return db.select().from(chunks).where(eq(chunks.key, key)).orderBy(asc(chunks.i)).all();
}
export async function readOne(key, i) {
  return db.select().from(chunks).where(and(eq(chunks.key, key), eq(chunks.i, i))).get();
}
export async function put(key, i, data) {
  await db.delete(chunks).where(and(eq(chunks.key, key), eq(chunks.i, i)));
  await db.insert(chunks).values({ key, i, data });
}
export async function drop(key) {
  await db.delete(chunks).where(eq(chunks.key, key));
}
export function concat(parts) {
  const len = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(len);
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
