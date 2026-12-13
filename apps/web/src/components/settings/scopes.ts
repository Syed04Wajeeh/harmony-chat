import type { BotScope, EventType } from '@harmony/shared';

/** What a bot may do, in the order people care about. `events` is for developers and sits there. */
export const ABILITIES = [
  'panels.write',
  'messages.write',
  'messages.read',
  'reactions.write',
  'channels.read',
  'commands',
] as const satisfies readonly BotScope[];

export const ABILITY_INFO: Record<
  (typeof ABILITIES)[number],
  { label: string; description: string }
> = {
  'panels.write': {
    label: 'Show panels',
    description: 'Numbers, charts and lists that stay in a channel and update themselves.',
  },
  'messages.write': {
    label: 'Send messages',
    description: 'Post in channels, and change or delete its own messages.',
  },
  'messages.read': {
    label: 'Read messages',
    description: 'See what people write in the channels it is in.',
  },
  'reactions.write': {
    label: 'Add reactions',
    description: 'React to messages.',
  },
  'channels.read': {
    label: 'See channels and members',
    description: 'Know which channels exist, who is in them and who is online.',
  },
  commands: {
    label: 'Answer commands and buttons',
    description: 'Add commands people type after "/", and react when someone presses its buttons.',
  },
};

export const EVENT_INFO: Record<EventType, string> = {
  'message.created': 'A message was sent',
  'message.updated': 'A message was edited or pinned',
  'message.deleted': 'A message was deleted',
  'reaction.added': 'A reaction was added',
  'reaction.removed': 'A reaction was removed',
  'guild.member_joined': 'Someone joined the server',
  'guild.member_left': 'Someone left the server',
};
