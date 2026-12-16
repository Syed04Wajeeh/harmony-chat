import { sql, type Kysely } from 'kysely';

/** @everyone as 0015 wrote it into the trigger, with the two voice keys. */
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
];
const VOICE = ['connect_voice', 'speak_voice'];

const list = (keys: readonly string[]) =>
  sql.raw(`array[${keys.map((key) => `'${key}'`).join(', ')}]`);

const defaultRole = (db: Kysely<unknown>, keys: readonly string[]) =>
  sql`
    create or replace function create_default_role() returns trigger language plpgsql as $$
    begin
      insert into roles (guild_id, name, position, permissions, is_default)
      values (new.id, '@everyone', 0, ${list(keys)}, true);
      return new;
    end $$
  `.execute(db);

const channelKinds = async (db: Kysely<unknown>, guildKinds: string) => {
  await sql`
    alter table channels
      drop constraint channels_kind_check,
      drop constraint channels_shape_check,
      add constraint channels_kind_check check (kind in (${sql.raw(guildKinds)}, 'dm')),
      add constraint channels_shape_check check (
        (kind in (${sql.raw(guildKinds)}) and guild_id is not null and name ~ '^[a-z0-9-]{1,32}$' and dm_key is null)
        or (kind = 'dm' and guild_id is null and name is null and dm_key is not null and is_private)
      )
  `.execute(db);
};

export async function up(db: Kysely<unknown>): Promise<void> {
  // A voice channel follows the naming and access rules of every other guild channel.
  await channelKinds(db, "'text', 'dashboard', 'voice'");

  // Switches an instance admin sets in the app, one JSON value per feature.
  await sql`
    create table instance_settings (
      key text primary key,
      value jsonb not null,
      updated_by bigint references users (id) on delete set null,
      updated_at timestamptz not null default now()
    )
  `.execute(db);

  // A moderator's mute lasts until it is lifted, across leaving and joining calls.
  await sql`
    alter table guild_members add column voice_muted boolean not null default false
  `.execute(db);

  await sql`
    update roles set permissions = permissions || ${list(VOICE)}
    where is_default and not permissions && ${list(VOICE)}
  `.execute(db);
  await defaultRole(db, [...EVERYONE, ...VOICE]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await defaultRole(db, EVERYONE);
  await sql`
    update roles set permissions =
      array_remove(array_remove(array_remove(permissions, 'connect_voice'), 'speak_voice'), 'moderate_voice')
  `.execute(db);
  await sql`
    update channel_overwrites set
      allow = array_remove(array_remove(array_remove(allow, 'connect_voice'), 'speak_voice'), 'moderate_voice'),
      deny = array_remove(array_remove(array_remove(deny, 'connect_voice'), 'speak_voice'), 'moderate_voice')
  `.execute(db);
  await sql`alter table guild_members drop column voice_muted`.execute(db);
  await sql`drop table instance_settings`.execute(db);
  await sql`delete from channels where kind = 'voice'`.execute(db);
  await channelKinds(db, "'text', 'dashboard'");
}
