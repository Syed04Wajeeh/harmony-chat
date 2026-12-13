import { sql, type Kysely } from 'kysely';

/** @everyone as 0026 wrote it into the trigger, with the key for camera and screen sharing. */
const EVERYONE = [
  'view_channel',
  'send_messages',
  'attach_files',
  'add_reactions',
  'use_commands',
  'create_channels',
  'create_invites',
  'change_nickname',
  'pins.pin',
  'polls.create',
  'polls.vote',
  'connect_voice',
  'speak_voice',
];
const KEY = 'share_video';

const defaultRole = (db: Kysely<unknown>, keys: readonly string[]) =>
  sql`
    create or replace function create_default_role() returns trigger language plpgsql as $$
    begin
      insert into roles (guild_id, name, position, permissions, is_default)
      values (new.id, '@everyone', 0, ${sql.raw(`array[${keys.map((key) => `'${key}'`).join(', ')}]`)}, true);
      return new;
    end $$
  `.execute(db);

export async function up(db: Kysely<unknown>): Promise<void> {
  // Useless without `speak_voice`, so this opens nothing to people who may only listen.
  await sql`
    update roles set permissions = array_append(permissions, ${KEY})
    where is_default and not ${KEY} = any (permissions)
  `.execute(db);
  await defaultRole(db, [...EVERYONE, KEY]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await defaultRole(db, EVERYONE);
  await sql`update roles set permissions = array_remove(permissions, ${KEY})`.execute(db);
  await sql`
    update channel_overwrites set
      allow = array_remove(allow, ${KEY}),
      deny = array_remove(deny, ${KEY})
  `.execute(db);
}
