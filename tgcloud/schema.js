import { table, integer, text, blob, json, index, sql } from 'sdk/db';

// One row per Telegram user who opened the studio.
export const users = table('users', {
  tgId:     integer('tg_id').primaryKey(),
  name:     text('name'),
  username: text('username'),
  settings: json('settings'),
  preset:   text('preset'),
  exports:  integer('exports').default(0),
  created:  integer('created_at').default(sql`(unixepoch())`),
  seen:     integer('seen_at').default(sql`(unixepoch())`),
});

// Pieces of a finished file on its way from the Mini App to the chat (and cached sources).
export const chunks = table('chunks', {
  id:      integer('id').primaryKey({ autoIncrement: true }),
  key:     text('key').notNull(),
  i:       integer('i').notNull(),
  data:    blob('data').notNull(),
  created: integer('created_at').default(sql`(unixepoch())`),
}, (t) => ({
  keyIdx: index('idx_chunks_key').on(t.key, t.i),
  ageIdx: index('idx_chunks_age').on(t.created),
}));

// Files users sent to the bot ("open this sticker in the studio").
export const sources = table('sources', {
  token:   text('token').primaryKey(),
  userId:  integer('user_id').notNull(),
  fileId:  text('file_id').notNull(),
  name:    text('name'),
  mime:    text('mime'),
  size:    integer('size'),
  created: integer('created_at').default(sql`(unixepoch())`),
});
