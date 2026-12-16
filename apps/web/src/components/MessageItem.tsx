import { MAX_MESSAGE_LENGTH, isJumbo, type Message } from '@harmony/shared';
import { memo, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useCoarsePointer } from '../hooks/useMediaQuery.js';
import { memberColor, useCanDelete } from '../hooks/usePermission.js';
import { nameProps } from '../looks/names.js';
import { useLook } from '../looks/useLook.js';
import { useLongPress } from '../hooks/useLongPress.js';
import { decodeMentions, encodeMentions } from '../lib/mentions.js';
import { messageIdentity } from '../lib/identity.js';
import { Markdown } from './Markdown.js';
import { formatAbsolute, formatClock, formatTimestamp } from '../lib/time.js';
import { useSettings } from '../store/settings.js';
import type { OutboxItem } from '../store/store.js';
import { Attachments } from './Attachments.js';
import { Avatar } from './Avatar.js';
import { AuthorBadge } from './AuthorBadge.js';
import { Embeds } from './Embeds.js';
import { MessageButtons } from './panels/MessageButtons.js';
import { useMessageHandlers } from './chat-context.js';
import { CopyIcon, EditIcon, MoreIcon, PinIcon, ReplyIcon, TrashIcon } from './Icons.js';
import { Menu, MenuContent, MenuItem, MenuTrigger } from './Menu.js';
import { ProfilePopover } from './ProfilePopover.js';
import { useApp } from '../store/store.js';
import {
  MessageAccessories,
  MessageFooters,
  MessageToolbarSlots,
  useMessageActions,
  useTextReplaced,
} from '../modules/slots.js';

interface Props {
  message: Message;
  grouped: boolean;
  /** Set for optimistic copies that the server has not confirmed. */
  pending?: OutboxItem;
  onRetry?: () => void;
  onDiscard?: () => void;
}

function ReplyQuote({ message }: { message: Message }) {
  const { onJump } = useMessageHandlers();
  const author = useApp((state) => state.users[message.replyTo?.authorId ?? '']);
  const reply = message.replyTo;
  if (!reply) return null;
  if (reply.deleted) {
    return <div className="reply-quote reply-quote-deleted">Original message was deleted</div>;
  }
  return (
    <button type="button" className="reply-quote" onClick={() => onJump(reply.id)}>
      <ReplyIcon width={14} height={14} className="reply-quote-icon" />
      <span className="reply-quote-author">{author?.displayName ?? 'Unknown user'}</span>
      <span className="reply-quote-text">{reply.contentPreview.replace(/\s+/g, ' ')}</span>
    </button>
  );
}

function InlineEditor({ message }: { message: Message }) {
  const { nameOf, onSaveEdit, onCancelEdit } = useMessageHandlers();
  const coarse = useCoarsePointer();
  const [initial] = useState(() => decodeMentions(message.content, nameOf));
  const [text, setText] = useState(initial.text);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${String(el.scrollHeight)}px`;
  }, [text]);

  const content = encodeMentions(text.trim(), initial.mentions);
  const save = async () => {
    if (!content || busy) return;
    if (content === message.content) return onCancelEdit();
    setBusy(true);
    await onSaveEdit(message, content);
    setBusy(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onCancelEdit();
    else if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !coarse &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void save();
    }
  };

  return (
    <div className="inline-editor">
      <textarea
        ref={field}
        value={text}
        rows={1}
        maxLength={MAX_MESSAGE_LENGTH}
        aria-label="Edit message"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="inline-editor-actions">
        <span className="inline-editor-hint">{coarse ? '' : 'Esc to cancel, Enter to save'}</span>
        <button type="button" className="button" onClick={onCancelEdit}>
          Cancel
        </button>
        <button
          type="button"
          className="button button-primary"
          disabled={!content || busy}
          onClick={() => void save()}
        >
          Save
        </button>
      </div>
    </div>
  );
}

function HoverToolbar({ message, mine }: { message: Message; mine: boolean }) {
  const { onReply, onStartEdit, onDelete, onCopy } = useMessageHandlers();
  const canDelete = useCanDelete(message);
  const actions = useMessageActions(message);
  const textReplaced = useTextReplaced(message);
  return (
    <div className="message-toolbar" role="toolbar" aria-label="Message actions">
      <MessageToolbarSlots message={message} />
      <button
        className="icon-button icon-button-small"
        aria-label="Reply"
        onClick={() => onReply(message)}
      >
        <ReplyIcon width={18} height={18} />
      </button>
      {mine && !textReplaced && (
        <button
          className="icon-button icon-button-small"
          aria-label="Edit message"
          onClick={() => onStartEdit(message)}
        >
          <EditIcon width={18} height={18} />
        </button>
      )}
      <Menu>
        <MenuTrigger className="icon-button icon-button-small" aria-label="More actions">
          <MoreIcon width={18} height={18} />
        </MenuTrigger>
        <MenuContent align="end">
          {actions.map((action) => (
            <MenuItem key={action.id} icon={<action.icon />} onSelect={action.onSelect}>
              {action.label}
            </MenuItem>
          ))}
          <MenuItem icon={<CopyIcon />} onSelect={() => onCopy(message)}>
            Copy text
          </MenuItem>
          {canDelete && (
            <MenuItem danger icon={<TrashIcon />} onSelect={() => onDelete(message)}>
              Delete message
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
    </div>
  );
}

export const MessageItem = memo(function MessageItem({
  message,
  grouped,
  pending,
  onRetry,
  onDiscard,
}: Props) {
  const handlers = useMessageHandlers();
  const { meId, nameOf, editingId, highlightId, onOpenSheet } = handlers;
  const coarse = useCoarsePointer();
  // Redraws the timestamps when the clock style changes.
  useSettings((state) => state.settings.behavior.timeFormat);
  const longPress = useLongPress(() => onOpenSheet(message), coarse && !pending);

  const guildId = useApp((state) => state.channels[message.channelId]?.guildId ?? null);
  const nickname = useApp((state) =>
    guildId ? state.memberInfo[guildId]?.[message.author.id]?.nickname : undefined,
  );
  const color = useApp((state) =>
    message.webhookId ? null : memberColor(state, guildId, message.author.id),
  );
  const authorLook = useLook(message.author.id);
  const look = message.webhookId ? null : authorLook;

  const textReplaced = useTextReplaced(message);

  if (message.deleted) {
    return (
      <li id={`m-${message.id}`} className="message message-tombstone">
        <TrashIcon width={14} height={14} />
        <span>Message deleted</span>
      </li>
    );
  }

  const identity = messageIdentity(message, nickname);
  const mine = message.author.id === meId;
  const mentioned = message.mentions.includes(meId);
  const editing = editingId === message.id;

  return (
    <li
      id={`m-${message.id}`}
      className="message"
      data-harmony="message"
      data-grouped={grouped || undefined}
      data-mentioned={mentioned || undefined}
      data-pending={pending?.status}
      data-highlight={highlightId === message.id || undefined}
      data-editing={editing || undefined}
      {...(pending ? {} : longPress)}
    >
      {message.replyTo && <ReplyQuote message={message} />}
      <div className="message-row">
        <div className="message-gutter">
          {grouped ? (
            <time
              className="message-hover-time"
              dateTime={message.createdAt}
              title={formatAbsolute(message.createdAt)}
            >
              {formatClock(message.createdAt)}
            </time>
          ) : (
            <ProfilePopover userId={message.author.id}>
              <button
                type="button"
                className="avatar-button"
                aria-label={`${identity.name}'s profile`}
              >
                <Avatar user={identity.avatarUser} size="message" look={look} />
              </button>
            </ProfilePopover>
          )}
        </div>
        <div className="message-body">
          {!grouped && (
            <div className="message-header">
              <ProfilePopover userId={message.author.id}>
                <button
                  type="button"
                  className="message-author"
                  data-harmony="message-author"
                  {...nameProps(look, color)}
                >
                  {identity.name}
                </button>
              </ProfilePopover>
              {identity.badge && <AuthorBadge kind={identity.badge} />}
              <time dateTime={message.createdAt} title={formatAbsolute(message.createdAt)}>
                {formatTimestamp(message.createdAt)}
              </time>
              {message.pinnedAt && (
                <span className="message-pinned" title="Pinned">
                  <PinIcon width={14} height={14} />
                  <span className="sr-only">Pinned</span>
                </span>
              )}
            </div>
          )}
          {editing ? (
            <InlineEditor message={message} />
          ) : (
            message.content &&
            !textReplaced && (
              <div
                className="message-content"
                data-harmony="message-content"
                data-jumbo={isJumbo(message.content) || undefined}
              >
                <Markdown
                  content={message.content}
                  nameOf={nameOf}
                  meId={meId}
                  suffix={
                    message.editedAt && (
                      <span className="edited" title={`Edited ${formatAbsolute(message.editedAt)}`}>
                        (edited)
                      </span>
                    )
                  }
                />
              </div>
            )
          )}
          {message.embeds && message.embeds.length > 0 && (
            <Embeds embeds={message.embeds} nameOf={nameOf} meId={meId} />
          )}
          <Attachments attachments={message.attachments} />
          {!pending && message.components && <MessageButtons message={message} />}
          {!pending && <MessageAccessories message={message} />}
          {!pending && <MessageFooters message={message} />}
          {pending?.status === 'failed' && (
            <div className="message-failed" role="alert">
              <span>{pending.error ?? 'Failed to send.'}</span>
              <button type="button" className="link-button" onClick={onRetry}>
                Retry
              </button>
              <button type="button" className="link-button" onClick={onDiscard}>
                Discard
              </button>
            </div>
          )}
        </div>
      </div>
      {!pending && !editing && !coarse && <HoverToolbar message={message} mine={mine} />}
    </li>
  );
});
