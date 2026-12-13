import {
  MAX_VOICE_PER_CHANNEL,
  MAX_VOICE_TOTAL,
  type UpdateVoiceSettingsBody,
  type VoiceAdminInfo,
} from '@harmony/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client.js';
import { ConfirmDialog } from '../components/Overlay.js';
import { SwitchRow } from '../components/settings/controls.js';
import { SettingsCard, SettingsPage } from '../components/settings/SettingsLayout.js';
import { attempt } from '../store/actions.js';
import { useUi } from '../store/ui.js';

const people = (count: number) =>
  count === 0 ? 'Nobody is' : count === 1 ? '1 person is' : `${String(count)} people are`;

function Limits({
  info,
  save,
}: {
  info: VoiceAdminInfo;
  save: (patch: UpdateVoiceSettingsBody) => Promise<boolean>;
}) {
  const [perChannel, setPerChannel] = useState(info.settings.maxPerChannel);
  const [total, setTotal] = useState(info.settings.maxTotal);
  const changed = perChannel !== info.settings.maxPerChannel || total !== info.settings.maxTotal;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await save({ maxPerChannel: perChannel, maxTotal: total })) {
      useUi.getState().pushToast('Limits saved.', 'info');
    }
  }

  return (
    <form className="form" onSubmit={(event) => void submit(event)}>
      <label className="field">
        <span>People in one voice channel</span>
        <input
          type="number"
          required
          min={2}
          max={MAX_VOICE_PER_CHANNEL}
          value={perChannel}
          onChange={(event) => setPerChannel(event.target.valueAsNumber || 0)}
        />
      </label>
      <label className="field">
        <span>People in all voice channels together</span>
        <input
          type="number"
          required
          min={2}
          max={MAX_VOICE_TOTAL}
          value={total}
          onChange={(event) => setTotal(event.target.valueAsNumber || 0)}
        />
      </label>
      <div>
        <button className="button button-primary" disabled={!changed}>
          Save limits
        </button>
      </div>
    </form>
  );
}

/** Instance admins switch voice on and off for everyone and set the limits. */
export function VoiceAdminPage() {
  const [info, setInfo] = useState<VoiceAdminInfo | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    void attempt(api.voiceAdmin(), 'Could not load the voice settings').then(
      (loaded) => loaded && setInfo(loaded),
    );
  }, []);

  async function save(patch: UpdateVoiceSettingsBody): Promise<boolean> {
    const saved = await attempt(api.updateVoiceAdmin(patch), 'Could not save the voice settings');
    if (saved) setInfo(saved);
    return saved !== undefined;
  }

  async function toggle(enabled: boolean) {
    if (!enabled) {
      const now = await attempt(api.voiceAdmin());
      if (now && now.connected > 0) {
        setInfo(now);
        setConfirming(true);
        return;
      }
    }
    await save({ enabled });
  }

  const on = info?.settings.enabled ?? false;
  return (
    <SettingsPage title="Voice channels" back="/settings/user">
      <p className="settings-lead">For everyone on this Harmony.</p>
      {info && !info.installed && (
        <SettingsCard title="Voice is not installed">
          <p className="settings-card-description">
            The person who runs the server can add it with <code>scripts/voice.sh on</code>.
          </p>
        </SettingsCard>
      )}
      {info?.installed && (
        <div className="voice-settings">
          <SettingsCard title="Voice">
            <SwitchRow
              label="Voice channels"
              description={
                on
                  ? 'People can talk in voice channels. Turning this off ends every call at once and hides voice everywhere.'
                  : 'Voice is off. Nobody sees voice channels or any of their buttons. Nothing is deleted.'
              }
              checked={on}
              onChange={(enabled) => void toggle(enabled)}
            />
            {on && (
              <p className="voice-health" data-ok={info.reachable || undefined}>
                {info.reachable
                  ? `The voice server is running. ${people(info.connected)} in a call.`
                  : 'The voice server is not answering, so nobody can join. Check that its container is running.'}
              </p>
            )}
          </SettingsCard>
          {on && (
            <SettingsCard
              title="Limits"
              description="More people at once need more of the server and of everyone's connection. People already in a call stay when you lower a limit."
            >
              <Limits info={info} save={save} />
            </SettingsCard>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Turn voice off?"
        description={`${people(info?.connected ?? 0)} in a call right now. Their calls end at once.`}
        confirmLabel="Turn voice off"
        danger
        onConfirm={() => void save({ enabled: false })}
      />
    </SettingsPage>
  );
}
