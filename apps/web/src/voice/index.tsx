import { lazy, Suspense, type ComponentProps } from 'react';
import { Navigate } from 'react-router';
import { useVoice } from '../store/voice.js';

const load = () => import('./ui.js');
const Bar = lazy(() => load().then((ui) => ({ default: ui.VoiceBar })));
const Channels = lazy(() => load().then((ui) => ({ default: ui.VoiceChannels })));
const Room = lazy(() => load().then((ui) => ({ default: ui.VoiceRoomView })));
const Settings = lazy(() => load().then((ui) => ({ default: ui.VoiceSettingsPage })));
const Admin = lazy(() => load().then((ui) => ({ default: ui.VoiceAdminPage })));

/*
 * The doors between the app and voice. While voice is off they render nothing, so the browser
 * never asks for the voice code at all.
 */

export function VoiceBar(props: ComponentProps<typeof Bar>) {
  const needed = useVoice((state) => state.enabled && state.call !== null);
  return needed ? (
    <Suspense>
      <Bar {...props} />
    </Suspense>
  ) : null;
}

export function VoiceChannels(props: ComponentProps<typeof Channels>) {
  const enabled = useVoice((state) => state.enabled);
  return enabled ? (
    <Suspense>
      <Channels {...props} />
    </Suspense>
  ) : null;
}

export function VoiceRoomView({ channelId }: { channelId: string }) {
  const enabled = useVoice((state) => state.enabled);
  return enabled ? (
    <Suspense>
      <Room channelId={channelId} />
    </Suspense>
  ) : null;
}

export function VoiceSettingsPage() {
  const enabled = useVoice((state) => state.enabled);
  const known = useVoice((state) => state.known);
  if (!known) return null;
  return enabled ? (
    <Suspense>
      <Settings />
    </Suspense>
  ) : (
    <Navigate replace to="/settings/user" />
  );
}

/** Must work while voice is off: this is where an admin turns it back on. */
export function VoiceAdminPage() {
  return (
    <Suspense>
      <Admin />
    </Suspense>
  );
}
