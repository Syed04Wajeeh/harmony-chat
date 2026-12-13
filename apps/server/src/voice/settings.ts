import type { Kysely } from 'kysely';
import { VoiceSettings, type UpdateVoiceSettingsBody } from '@harmony/shared';
import type { Database } from '../db/schema.js';

const KEY = 'voice';

export async function loadVoiceSettings(db: Kysely<Database>): Promise<VoiceSettings> {
  const row = await db
    .selectFrom('instance_settings')
    .select('value')
    .where('key', '=', KEY)
    .executeTakeFirst();
  const stored = VoiceSettings.safeParse(row?.value ?? {});
  return stored.success ? stored.data : VoiceSettings.parse({});
}

export async function saveVoiceSettings(
  db: Kysely<Database>,
  actorId: string,
  patch: UpdateVoiceSettingsBody,
): Promise<VoiceSettings> {
  return db.transaction().execute(async (trx) => {
    const given = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    );
    const next = { ...(await loadVoiceSettings(trx)), ...given };
    const value = JSON.stringify(next);
    await trx
      .insertInto('instance_settings')
      .values({ key: KEY, value, updated_by: actorId })
      .onConflict((oc) =>
        oc.column('key').doUpdateSet({ value, updated_by: actorId, updated_at: new Date() }),
      )
      .execute();
    return next;
  });
}
