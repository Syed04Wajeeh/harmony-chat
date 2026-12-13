import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // One column for the whole look: the ids in it are checked against the catalog in
  // packages/shared/src/look.ts, which grows without a migration.
  await sql`
    alter table user_profiles
      add column banner_color_end integer check (banner_color_end between 0 and 16777215),
      add column look jsonb not null default '{}' check (jsonb_typeof(look) = 'object')
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table user_profiles drop column look, drop column banner_color_end`.execute(db);
}
