import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // One row for the instance. The salt outlives the key, so people keep their KLIPY customer id.
  await sql`
    create table gif_settings (
      id boolean primary key default true check (id),
      app_key text,
      customer_salt text not null default gen_random_uuid()::text || gen_random_uuid()::text,
      updated_by bigint references users (id) on delete set null,
      updated_at timestamptz not null default now()
    )
  `.execute(db);
  await sql`insert into gif_settings default values`.execute(db);

  await sql`
    create table gif_messages (
      message_id bigint primary key references messages (id) on delete cascade,
      gif jsonb not null
    )
  `.execute(db);

  await sql`
    create table gif_favorites (
      user_id bigint not null references users (id) on delete cascade,
      slug text not null,
      gif jsonb not null,
      created_at timestamptz not null default now(),
      primary key (user_id, slug)
    )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table gif_favorites`.execute(db);
  await sql`drop table gif_messages`.execute(db);
  await sql`drop table gif_settings`.execute(db);
}
