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

// One row per finished upload, so a retried "deliver" never posts twice and limits are per user.
export const deliveries = table('deliveries', {
  key:     text('key').primaryKey(),               // `${user}:${uploadId}`
  userId:  integer('user_id').notNull(),
  fmt:     text('fmt'),
  size:    integer('size'),
  status:  text('status').notNull(),              // sending · sent · failed
  created: integer('created_at').default(sql`(unixepoch())`),
}, (t) => ({
  userIdx: index('idx_deliveries_user').on(t.userId, t.created),
}));

// Errors the Mini App hit (so failures can be fixed, not guessed).
export const errors = table('errors', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  userId:   integer('user_id'),
  where:    text('where_'),
  code:     text('code'),
  message:  text('message'),
  platform: text('platform'),
  ua:       text('ua'),
  created:  integer('created_at').default(sql`(unixepoch())`),
}, (t) => ({
  ageIdx: index('idx_errors_age').on(t.created),
}));

// Sticker packs the studio made for a user (one pack holds a single kind: animated .tgs or video .webm).
export const packs = table('packs', {
  name:    text('name').primaryKey(),               // Telegram short name, ends with _by_<bot>
  userId:  integer('user_id').notNull(),
  title:   text('title').notNull(),
  kind:    text('kind').notNull(),                  // animated | video
  count:   integer('count').default(0),
  created: integer('created_at').default(sql`(unixepoch())`),
}, (t) => ({
  userIdx: index('idx_packs_user').on(t.userId, t.created),
}));
