import type { VoiceEndReason } from '@harmony/shared';
import { ApiError } from '../api/client.js';
import { isDesktopApp } from '../lib/desktopBridge.js';
import { describeError } from '../lib/errors.js';
import type { MicProblem } from '../store/voice.js';

export const UNREACHABLE =
  'Could not reach the voice server. Check that Tailscale is connected on this device, then try again.';
export const UNSUPPORTED = isDesktopApp()
  ? 'Voice does not work in the desktop app on this system. Open Harmony in your web browser for calls.'
  : 'This browser cannot do voice calls. Try a current version of Chrome, Edge, Firefox or Safari.';
export const LOST_TOO_LONG = 'The connection was gone for too long, so the call ended.';

export const ENDED: Record<VoiceEndReason, string> = {
  taken_over: 'You joined from another device, so the call ended here.',
  removed: 'A moderator took you out of the call.',
  no_access: 'You no longer have access to this voice channel.',
  channel_closed: 'This voice channel was deleted.',
  voice_off: 'Voice was turned off for everyone.',
};

/** A pass was refused for a reason that trying again will not change by itself. */
export const isFinal = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  error.code !== 'rate_limited';

export function joinMessage(error: unknown): string {
  if (error instanceof ApiError) return describeError(error.code, error.message);
  if (error instanceof TypeError) return 'Cannot reach Harmony. Check your connection.';
  return UNREACHABLE;
}

export function micProblem(error: unknown): MicProblem {
  switch ((error as { name?: unknown } | null)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'blocked';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'missing';
    case 'NotReadableError':
    case 'AbortError':
      return 'busy';
    default:
      if (navigator.mediaDevices) return 'failed';
      return window.isSecureContext ? 'unsupported' : 'insecure';
  }
}

export function micMessage(problem: MicProblem): string {
  switch (problem) {
    case 'blocked':
      return isDesktopApp()
        ? "Your microphone is blocked. Allow it for Harmony in your computer's privacy settings, then try again."
        : "Your microphone is blocked. Allow it in the browser's site settings (the icon next to the web address), then try again.";
    case 'missing':
      return 'No microphone found. Plug one in or pick another in the voice settings, then try again.';
    case 'busy':
      return 'Another app is using your microphone. Close it, then try again.';
    case 'insecure':
      return 'The microphone only works when Harmony is opened with an https address.';
    case 'unsupported':
      return UNSUPPORTED;
    case 'failed':
      return 'Your microphone did not start. Try again, or pick another in the voice settings.';
  }
}
