import { db } from 'sdk';
import { eq } from 'sdk/db';
import { users } from '../schema.js';

const now = () => Math.floor(Date.now() / 1000);
export const byId = id => eq(users.tgId, id);

/** Insert or refresh a Telegram user; returns the row. */
export async function touch(u) {
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ');
  const username = u.username || null;
  await db.insert(users).values({ tgId: u.id, name, username, seen: now() })
    .onConflictDoUpdate({ target: users.tgId, set: { name, username, seen: now() } });
  return db.select().from(users).where(byId(u.id)).get();
}
