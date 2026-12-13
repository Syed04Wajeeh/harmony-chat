import * as Popover from '@radix-ui/react-popover';
import type { Gif } from '@harmony/shared';
import { useEffect, useState } from 'react';
import { GifIcon } from '../../components/Icons.js';
import { Modal } from '../../components/Overlay.js';
import { useIsDesktop } from '../../hooks/useMediaQuery.js';
import { attempt } from '../../store/actions.js';
import { appStore, useApp } from '../../store/store.js';
import type { ComposerButtonProps } from '../types.js';
import { GifPicker } from './GifPicker.js';
import { gifsApi, useGifs, useReadyAccess } from './store.js';

const LABEL = 'Send a GIF';

/** The GIF button beside the message box. It does not exist until an admin has added a key. */
export function GifButton({ channelId, replyToId, onSent }: ComposerButtonProps) {
  const [open, setOpen] = useState(false);
  const desktop = useIsDesktop();
  const access = useReadyAccess();
  const loadAccess = useGifs((state) => state.loadAccess);
  const connected = useApp((state) => state.connection === 'open');

  // Also after a reconnect: the frame that announces a new key may have been missed.
  useEffect(() => {
    if (connected) void loadAccess();
  }, [connected, loadAccess]);

  if (!access) return null;

  async function send(gif: Gif) {
    setOpen(false);
    const message = await attempt(
      gifsApi.send(channelId, { gif, ...(replyToId && { replyToId }) }),
      'Could not send the GIF',
    );
    if (!message) return;
    appStore.getState().applyFrame({ type: 'message.created', message });
    onSent();
    // Someone who was reading further up sees what they sent, as with text.
    requestAnimationFrame(() =>
      document.getElementById(`m-${message.id}`)?.scrollIntoView({ block: 'nearest' }),
    );
  }

  const picker = <GifPicker access={access} onPick={(gif) => void send(gif)} />;
  const className = 'icon-button composer-button';
  if (!desktop) {
    return (
      <>
        <button
          type="button"
          className={`${className} gif-button`}
          aria-label={LABEL}
          onClick={() => setOpen(true)}
        >
          <GifIcon />
        </button>
        <Modal open={open} onOpenChange={setOpen} title={LABEL} variant="sheet">
          {picker}
        </Modal>
      </>
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={className} aria-label={LABEL} title={LABEL}>
        <GifIcon />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="popover gif-popover"
          side="top"
          align="end"
          sideOffset={10}
          collisionPadding={12}
          aria-label={LABEL}
        >
          {picker}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
