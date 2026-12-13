import { z } from 'zod';
import { Id } from './chat.js';

/** Where the reverse proxy serves the media server's signalling, relative to the app's origin. */
export const VOICE_SIGNAL_PATH = '/livekit';

/** One browser tab or app window; sent with every voice request so a newer device can take over. */
export const VoiceSession = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);

export const VoiceMember = z.object({
  userId: Id,
  /** They switched their own microphone off, or cannot hear (deafened implies muted). */
  muted: z.boolean(),
  deafened: z.boolean(),
  /** False when a role or a channel rule does not let them speak, or a moderator muted them. */
  canSpeak: z.boolean(),
  mutedByModerator: z.boolean(),
  joinedAt: z.iso.datetime(),
});
export type VoiceMember = z.infer<typeof VoiceMember>;

export const VoiceRoom = z.object({
  channelId: Id,
  /** Only ever grows; a client drops a room state with a lower one than it has. */
  rev: z.number().int(),
  members: z.array(VoiceMember),
});
export type VoiceRoom = z.infer<typeof VoiceRoom>;

export const MAX_VOICE_PER_CHANNEL = 50;
export const MAX_VOICE_TOTAL = 200;

/**
 * What an instance admin sets. Stored as JSON and parsed with these defaults, so step 10 can add
 * `camera` and `screen` switches here without a migration.
 */
export const VoiceSettings = z.object({
  enabled: z.boolean().default(true),
  maxPerChannel: z.number().int().min(2).max(MAX_VOICE_PER_CHANNEL).default(10),
  maxTotal: z.number().int().min(2).max(MAX_VOICE_TOTAL).default(20),
});
export type VoiceSettings = z.infer<typeof VoiceSettings>;

export const UpdateVoiceSettingsBody = z.object({
  enabled: z.boolean().optional(),
  maxPerChannel: z.number().int().min(2).max(MAX_VOICE_PER_CHANNEL).optional(),
  maxTotal: z.number().int().min(2).max(MAX_VOICE_TOTAL).optional(),
});
export type UpdateVoiceSettingsBody = z.infer<typeof UpdateVoiceSettingsBody>;

/** For the admin page: the settings, whether the media server is installed and whether it answers. */
export const VoiceAdminInfo = z.object({
  installed: z.boolean(),
  reachable: z.boolean(),
  connected: z.number().int(),
  settings: VoiceSettings,
});
export type VoiceAdminInfo = z.infer<typeof VoiceAdminInfo>;

/** `enabled` is the only thing a client needs to decide whether voice exists at all. */
export const VoiceStatus = z.object({
  enabled: z.boolean(),
  maxPerChannel: z.number().int(),
});
export type VoiceStatus = z.infer<typeof VoiceStatus>;

export const VoiceInfo = VoiceStatus.extend({
  /** Voice channels the caller can see that have someone in them. */
  rooms: z.array(VoiceRoom),
  /** Every other channel is empty as of this revision. */
  rev: z.number().int(),
});
export type VoiceInfo = z.infer<typeof VoiceInfo>;

export const JoinVoiceBody = z.object({
  session: VoiceSession,
  muted: z.boolean().default(false),
  deafened: z.boolean().default(false),
});
export type JoinVoiceBody = z.input<typeof JoinVoiceBody>;

export const VoicePass = z.object({
  channelId: Id,
  /** Signed by the server, good for one minute and one channel. */
  token: z.string(),
  canSpeak: z.boolean(),
});
export type VoicePass = z.infer<typeof VoicePass>;

export const VoiceSelfBody = z.object({
  session: VoiceSession,
  muted: z.boolean(),
  deafened: z.boolean(),
});
export type VoiceSelfBody = z.infer<typeof VoiceSelfBody>;

export const LeaveVoiceQuery = z.object({ session: VoiceSession });

export const VoiceMemberParams = z.object({ id: Id, userId: Id });
export const ModerateVoiceBody = z
  .object({ muted: z.boolean().optional(), channelId: Id.optional() })
  .refine((body) => body.muted !== undefined || body.channelId !== undefined, {
    message: 'Nothing to change',
  });
export type ModerateVoiceBody = z.infer<typeof ModerateVoiceBody>;

/** Why the server ended someone's call; the web client has a sentence for each. */
export const VoiceEndReason = z.enum([
  'taken_over',
  'removed',
  'no_access',
  'channel_closed',
  'voice_off',
]);
export type VoiceEndReason = z.infer<typeof VoiceEndReason>;

/** The channel's whole member list, so a lost or repeated event cannot leave a ghost behind. */
export const voiceChannelEvent = z.object({
  type: z.literal('voice.members'),
  ...VoiceRoom.shape,
});

export const voiceUserEvents = [
  z.object({ type: z.literal('voice.status'), ...VoiceStatus.shape }),
  z.object({
    type: z.literal('voice.ended'),
    channelId: Id,
    /** The device this is about; the user's other devices ignore it. */
    session: VoiceSession,
    reason: VoiceEndReason,
  }),
  z.object({
    type: z.literal('voice.move'),
    session: VoiceSession,
    channelId: Id,
  }),
] as const;
