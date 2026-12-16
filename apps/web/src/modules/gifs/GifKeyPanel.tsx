import { GifAppKey } from '@harmony/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { ConfirmDialog } from '../../components/Overlay.js';
import { SettingsCard } from '../../components/settings/SettingsLayout.js';
import { attempt } from '../../store/actions.js';
import { checkKey, clearKlipyCache, type GifProblem } from './klipy.js';
import { gifsApi, useGifs } from './store.js';

const KEYS_URL = 'https://partner.klipy.com/api-keys';

type Result = { ok: boolean; text: string };

const PROBLEMS: Record<GifProblem | 'shape', Result> = {
  shape: {
    ok: false,
    text: 'That does not look like a key. Copy it again from the KLIPY page: it is one long piece of letters and numbers, without spaces.',
  },
  bad_key: { ok: false, text: 'KLIPY does not know this key. Copy it again from the KLIPY page.' },
  limit: {
    ok: true,
    text: 'The key has used its requests for this hour. GIFs come back by themselves within the hour.',
  },
  offline: {
    ok: false,
    text: 'Could not reach KLIPY. Check your internet connection, or switch off an ad blocker, and try again.',
  },
  trouble: { ok: false, text: 'KLIPY is having trouble. Wait a few minutes and try again.' },
};

async function test(appKey: string): Promise<Result> {
  const problem = await checkKey(appKey);
  return problem ? PROBLEMS[problem] : { ok: true, text: 'The key works.' };
}

function ResultLine({ result }: { result: Result | null }) {
  return (
    <p className="gif-key-result" data-ok={result?.ok} role="status">
      {result?.text}
    </p>
  );
}

function KeyForm({ replacing, onDone }: { replacing: boolean; onDone: () => void }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function check(save: boolean) {
    const key = GifAppKey.safeParse(value);
    if (!key.success) return setResult(PROBLEMS.shape);
    setBusy(true);
    const outcome = await test(key.data);
    setResult(outcome);
    if (outcome.ok && save) {
      const access = await attempt(gifsApi.setKey({ appKey: key.data }), 'Could not save the key');
      if (access) {
        clearKlipyCache();
        useGifs.setState({ access });
        onDone();
      }
    }
    setBusy(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void check(true);
  }

  return (
    <form className="form" onSubmit={submit}>
      <ol className="gif-steps">
        <li>
          <a href={KEYS_URL} target="_blank" rel="noopener noreferrer">
            Open the KLIPY keys page
          </a>{' '}
          and sign in, or make a free account.
        </li>
        <li>Create a key there and copy it.</li>
        <li>Paste it here.</li>
      </ol>
      <label className="field">
        <span>GIF key</span>
        <input
          value={value}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="Paste the key"
          onChange={(event) => {
            setValue(event.target.value);
            setResult(null);
          }}
        />
      </label>
      <ResultLine result={result} />
      <div className="modal-actions">
        {replacing && (
          <button type="button" className="button button-ghost" onClick={onDone}>
            Cancel
          </button>
        )}
        <button
          type="button"
          className="button"
          disabled={busy || !value.trim()}
          onClick={() => void check(false)}
        >
          Check key
        </button>
        <button className="button button-primary" disabled={busy || !value.trim()}>
          {replacing ? 'Use this key' : 'Turn on GIFs'}
        </button>
      </div>
    </form>
  );
}

function CurrentKey({ appKey, onChange }: { appKey: string; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function turnOff() {
    const access = await attempt(gifsApi.setKey({ appKey: null }), 'Could not turn off GIFs');
    if (access) useGifs.setState({ access });
  }

  return (
    <>
      <p>
        Everyone has a GIF button next to the message box. The key in use ends in{' '}
        <code>{appKey.slice(-4)}</code>.
      </p>
      <ResultLine result={result} />
      <div className="modal-actions">
        <button
          type="button"
          className="button button-danger-outline"
          onClick={() => setConfirming(true)}
        >
          Turn off GIFs
        </button>
        <button type="button" className="button" onClick={onChange}>
          Change key
        </button>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void test(appKey).then((outcome) => {
              setResult(outcome);
              setBusy(false);
            });
          }}
        >
          Check key
        </button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Turn off GIFs?"
        description="The GIF button disappears for everyone and the key is deleted from Harmony. GIFs already sent stay in the chats, and favorites are kept."
        confirmLabel="Turn off"
        danger
        onConfirm={() => void turnOff()}
      />
    </>
  );
}

/** Settings, Instance, GIFs: an admin adds, checks, changes or removes the KLIPY key. */
export function GifKeyPanel() {
  const access = useGifs((state) => state.access);
  const unavailable = useGifs((state) => state.unavailable);
  const loadAccess = useGifs((state) => state.loadAccess);
  const [changing, setChanging] = useState(false);
  useEffect(() => void loadAccess(), [loadAccess]);

  if (!access) {
    return (
      <p className="empty-note">
        {unavailable
          ? 'The server did not answer, or GIFs are switched off in its configuration.'
          : 'Loading…'}
      </p>
    );
  }
  const on = access.appKey !== null;
  return (
    <>
      <p className="settings-lead">
        GIFs come from KLIPY, a free service.
        {!on &&
          ' Harmony needs a key from them, which takes a few minutes to get. Until then nobody else sees anything about GIFs.'}
      </p>
      <SettingsCard
        title={on ? (changing ? 'Change the GIF key' : 'GIFs are on') : 'Add a GIF key'}
      >
        {access.appKey !== null && !changing ? (
          <CurrentKey appKey={access.appKey} onChange={() => setChanging(true)} />
        ) : (
          <KeyForm replacing={on} onDone={() => setChanging(false)} />
        )}
      </SettingsCard>
      <SettingsCard title="Good to know">
        <ul className="gif-facts">
          <li>
            A new key is a test key: 100 requests an hour for everyone together. If that is not
            enough, ask KLIPY on the same page to make it a production key.
          </li>
          <li>
            Each person&rsquo;s browser talks to KLIPY directly, so KLIPY sees their internet
            address and what they search for. It does not see names or messages.
          </li>
          <li>Anyone who can sign in here could look up the key, so use it only for Harmony.</li>
        </ul>
      </SettingsCard>
    </>
  );
}
