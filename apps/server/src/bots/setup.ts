import type { Redis } from 'ioredis';
import {
  AGENT_SETUP_TTL_SECONDS,
  AgentSetupChoices,
  type AgentSetupCode,
  type DirectoryUser,
  type RedeemedAgentSetup,
} from '@harmony/shared';
import { z } from 'zod';
import type { ChannelService } from '../channels/service.js';
import { AppError } from '../errors.js';
import type { BotService } from './service.js';
import { generateSecret, hashSecret } from './token.js';

const Pending = AgentSetupChoices.extend({ botId: z.string(), ownerId: z.string() });

const codeKey = (code: string) => `harmony:agent-setup:code:${hashSecret(code).toString('hex')}`;
const botKey = (botId: string) => `harmony:agent-setup:bot:${botId}`;

/**
 * One-time codes that let a computer pick up a bot's token without the token ever being shown or
 * stored: redeeming a code makes a new token. Only the hash of a code is kept, in Redis, for a few
 * minutes, and a bot has one code at a time.
 */
export class AgentSetupService {
  constructor(
    private readonly redis: Redis,
    private readonly bots: BotService,
    private readonly channels: ChannelService,
  ) {}

  async createCode(
    owner: DirectoryUser,
    botId: string,
    choices: AgentSetupChoices,
  ): Promise<AgentSetupCode> {
    await this.bots.get(owner, botId);
    const channel = await this.channels.requireMember(choices.channelId, owner.id);
    if (channel.kind !== 'dashboard') {
      throw new AppError(400, 'not_a_dashboard', 'Choose a dashboard channel');
    }
    await this.channels.requireMember(choices.channelId, botId);

    const code = generateSecret();
    const key = codeKey(code);
    const previous = await this.redis.get(botKey(botId));
    if (previous) await this.redis.del(previous);
    await this.redis
      .multi()
      .set(
        key,
        JSON.stringify({ ...choices, botId, ownerId: owner.id }),
        'EX',
        AGENT_SETUP_TTL_SECONDS,
      )
      .set(botKey(botId), key, 'EX', AGENT_SETUP_TTL_SECONDS)
      .exec();
    return {
      code,
      expiresAt: new Date(Date.now() + AGENT_SETUP_TTL_SECONDS * 1000).toISOString(),
    };
  }

  async isWaiting(owner: DirectoryUser, botId: string): Promise<boolean> {
    await this.bots.get(owner, botId);
    return (await this.redis.exists(botKey(botId))) === 1;
  }

  /** The code is the credential. It works once, and the bot's old token stops working. */
  async redeem(code: string): Promise<RedeemedAgentSetup> {
    const raw = await this.redis.getdel(codeKey(code));
    if (!raw) {
      throw new AppError(410, 'setup_code_used', 'This command was already used or is too old');
    }
    const { botId, ownerId, ...choices } = Pending.parse(JSON.parse(raw));
    const owner = { id: ownerId, isAdmin: false };
    const bot = await this.bots.get(owner, botId);
    const token = await this.bots.rotateToken(owner, botId);
    await this.redis.del(botKey(botId));
    return { ...choices, name: bot.name, token };
  }
}
