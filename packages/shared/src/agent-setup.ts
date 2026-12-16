import { z } from 'zod';
import { Id } from './chat.js';

/** How long a person has to paste the connect command. */
export const AGENT_SETUP_TTL_SECONDS = 15 * 60;

/** What a person chose on the "Connect Claude Code" page. */
export const AgentSetupChoices = z.object({
  /** The dashboard channel that shows the agent's card. */
  channelId: Id,
  /** Answer Claude Code's permission questions from Harmony as well as in the terminal. */
  approvals: z.boolean(),
  /** Show what people asked the agent and how it answered, to everyone in the channel. */
  showText: z.boolean(),
});
export type AgentSetupChoices = z.infer<typeof AgentSetupChoices>;

export const AgentSetupCode = z.object({ code: z.string(), expiresAt: z.iso.datetime() });
export type AgentSetupCode = z.infer<typeof AgentSetupCode>;

/** Whether the bot's code is still waiting to be used. */
export const AgentSetupStatus = z.object({ waiting: z.boolean() });

export const RedeemAgentSetupBody = z.object({ code: z.string().min(20).max(100) });
export const RedeemedAgentSetup = AgentSetupChoices.extend({ name: z.string(), token: z.string() });
export type RedeemedAgentSetup = z.infer<typeof RedeemedAgentSetup>;
