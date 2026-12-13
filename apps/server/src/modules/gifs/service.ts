import { createHmac } from 'node:crypto';
import { sql, type Generated, type Kysely } from 'kysely';
import {
  GIF_FAVORITES_MAX,
  gifMessageText,
  type DirectoryUser,
  type Gif,
  type GifAccess,
  type Message,
} from '@harmony/shared';
import type { Database } from '../../db/schema.js';
import { AppError } from '../../errors.js';
import type { ModuleContext } from '../types.js';

export type GifTables = {
  gif_settings: {
    id: Generated<boolean>;
    app_key: string | null;
    customer_salt: Generated<string>;
    updated_by: string | null;
    updated_at: Generated<Date>;
  };
  gif_messages: { message_id: string; gif: unknown };
  gif_favorites: { user_id: string; slug: string; gif: unknown; created_at: Generated<Date> };
};

export class GifService {
  private readonly db: Kysely<Database & GifTables>;
  /**
   * GIFs of messages being sent right now. The new message is read back in its own transaction, and
   * this answers that read without a statement.
   */
  private readonly sending = new Map<string, Gif>();

  constructor(private readonly ctx: ModuleContext) {
    this.db = ctx.db.withTables<GifTables>();
  }

  async access(userId: string): Promise<GifAccess> {
    const row = await this.db
      .selectFrom('gif_settings')
      .select(['app_key', 'customer_salt'])
      .executeTakeFirst();
    if (!row?.app_key) return { appKey: null, customerId: null };
    return {
      appKey: row.app_key,
      customerId: createHmac('sha256', row.customer_salt).update(userId).digest('hex').slice(0, 32),
    };
  }

  async setKey(actor: DirectoryUser, appKey: string | null): Promise<void> {
    await this.db
      .updateTable('gif_settings')
      .set({ app_key: appKey, updated_by: actor.id, updated_at: new Date() })
      .execute();
    this.ctx.log.info({ userId: actor.id, on: appKey !== null }, 'GIF key changed');
    const people = await this.db
      .selectFrom('users')
      .select('id')
      .where('kind', '=', 'human')
      .execute();
    await Promise.all(
      people.map((user) => this.ctx.publish.user(user.id, { type: 'gifs.access_changed' })),
    );
  }

  async send(
    user: DirectoryUser,
    channelId: string,
    gif: Gif,
    replyToId: string | undefined,
  ): Promise<Message> {
    // Checked out here: a lookup must not wait on the pool inside the send transaction.
    await this.ctx.permissions.requireInChannel(user, channelId, 'attach_files');
    let sent: string | undefined;
    try {
      return await this.ctx.messages.sendMarked(
        { author: user, channelId, content: gifMessageText(gif), replyToId },
        async (trx, messageId) => {
          // The check that GIFs are on rides along, so a GIF costs one statement more than text.
          const { numAffectedRows } = await sql`
            insert into gif_messages (message_id, gif)
            select ${messageId}::bigint, ${JSON.stringify(gif)}::jsonb
            from gif_settings where app_key is not null
          `.execute(trx);
          if (!numAffectedRows) {
            throw new AppError(404, 'gifs_off', 'GIFs are not turned on here');
          }
          sent = messageId;
          this.sending.set(messageId, gif);
        },
      );
    } finally {
      if (sent) this.sending.delete(sent);
    }
  }

  async forMessages(ids: string[], db: Kysely<Database>): Promise<Map<string, unknown>> {
    const result = new Map<string, unknown>();
    const stored = ids.filter((id) => {
      const gif = this.sending.get(id);
      if (gif) result.set(id, gif);
      return !gif;
    });
    if (stored.length === 0) return result;
    const rows = await db
      .withTables<GifTables>()
      .selectFrom('gif_messages')
      .selectAll()
      .where('message_id', 'in', stored)
      .execute();
    for (const row of rows) result.set(row.message_id, row.gif);
    return result;
  }

  async favorites(userId: string): Promise<Gif[]> {
    const rows = await this.db
      .selectFrom('gif_favorites')
      .select('gif')
      .where('user_id', '=', userId)
      .orderBy('created_at', 'desc')
      .orderBy('slug')
      .execute();
    return rows.map((row) => row.gif as Gif);
  }

  async addFavorite(userId: string, gif: Gif): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      // Serializes one person's changes, so the cap cannot be raced past.
      await trx.selectFrom('users').select('id').where('id', '=', userId).forUpdate().execute();
      const { count } = await trx
        .selectFrom('gif_favorites')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('user_id', '=', userId)
        .where('slug', '!=', gif.slug)
        .executeTakeFirstOrThrow();
      if (Number(count) >= GIF_FAVORITES_MAX) {
        throw new AppError(
          409,
          'favorites_full',
          `You can keep up to ${String(GIF_FAVORITES_MAX)} favorite GIFs. Remove one first.`,
        );
      }
      await trx
        .insertInto('gif_favorites')
        .values({ user_id: userId, slug: gif.slug, gif: JSON.stringify(gif) })
        .onConflict((oc) => oc.doNothing())
        .execute();
    });
    await this.ctx.publish.user(userId, { type: 'gifs.favorites_changed' });
  }

  async removeFavorite(userId: string, slug: string): Promise<void> {
    await this.db
      .deleteFrom('gif_favorites')
      .where('user_id', '=', userId)
      .where('slug', '=', slug)
      .execute();
    await this.ctx.publish.user(userId, { type: 'gifs.favorites_changed' });
  }
}
