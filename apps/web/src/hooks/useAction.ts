import type { ActionSource, Button, TextButton } from '@harmony/shared';
import { useEffect, useRef } from 'react';
import { api } from '../api/client.js';
import { reportError } from '../store/actions.js';
import { ACTION_PENDING_MS, usePanels } from '../store/panels.js';
import { useApp } from '../store/store.js';
import { useGuildAccess } from './usePermission.js';

const sourceId = (source: ActionSource): string =>
  'panelId' in source ? `p${source.panelId}` : `m${source.messageId}`;

/**
 * Pressing a bot's button. The server calls the bot and the result comes back as a normal realtime
 * frame, so this only tracks "waiting". `missing` only greys the button out: the server checks the
 * permission again on every press.
 */
export function useAction(button: Button | TextButton, source: ActionSource, channelId: string) {
  const key = `${sourceId(source)}:${button.id}`;
  const pending = usePanels((state) => key in state.pending);
  const guildId = useApp((state) => state.channels[channelId]?.guildId ?? '');
  const access = useGuildAccess(guildId, channelId);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** Resolves true once the server took the press; the bot's answer comes later. */
  async function press(text?: string): Promise<boolean> {
    const nonce = crypto.randomUUID();
    usePanels.getState().startAction(key, nonce);
    // Without an answer the spinner would hang; the bot has a few seconds, then a deferred reply.
    timer.current = setTimeout(() => usePanels.getState().finishAction(nonce), ACTION_PENDING_MS);
    try {
      await api.invokeAction({
        source,
        actionId: button.id,
        nonce,
        ...(text !== undefined && { text }),
      });
      return true;
    } catch (error) {
      clearTimeout(timer.current);
      usePanels.getState().finishAction(nonce);
      reportError(error, 'Could not run that action');
      return false;
    }
  }

  const missing =
    button.requiredPermission !== undefined &&
    access.loaded &&
    !access.has(button.requiredPermission);
  return { press, pending, missing };
}
