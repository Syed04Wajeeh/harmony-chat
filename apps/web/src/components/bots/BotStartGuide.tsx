import type { ChannelSummary } from '@harmony/shared';
import { useState } from 'react';
import {
  LANGUAGE_HINT,
  LANGUAGE_LABEL,
  START_LANGUAGES,
  sayHello,
  startSample,
  type BotStart,
  type StartLanguage,
} from '../../lib/botStart.js';
import { attempt } from '../../store/actions.js';
import { CodeBox } from '../CodeBox.js';
import { CheckIcon } from '../Icons.js';

/** The last step of making a bot: see it work with one press, then something to paste. */
export function BotStartGuide({
  token,
  botName,
  channel,
  kind,
}: {
  token: string;
  botName: string;
  channel: ChannelSummary;
  kind: BotStart['kind'];
}) {
  const [tried, setTried] = useState<'no' | 'busy' | 'yes'>('no');
  const [language, setLanguage] = useState<StartLanguage>('ai');
  const start: BotStart = { origin: window.location.origin, channelId: channel.id, token, kind };
  const thing = kind === 'panel' ? 'panel' : 'message';

  async function tryIt() {
    setTried('busy');
    const done = await attempt(
      sayHello(start, botName).then(() => true),
      'The bot could not post in that channel',
    );
    setTried(done ? 'yes' : 'no');
  }

  return (
    <>
      <div className="bot-try">
        <span>
          <strong>See if it works</strong>
          <small role="status">
            {tried === 'yes'
              ? `Done. The test ${thing} is in #${channel.name ?? ''}.`
              : `Puts a test ${thing} in #${channel.name ?? ''}.`}
          </small>
        </span>
        <button
          type="button"
          className="button"
          disabled={tried === 'busy'}
          onClick={() => void tryIt()}
        >
          {tried === 'yes' && <CheckIcon width={18} height={18} />}
          {tried === 'yes' ? 'Again' : `Show a test ${thing}`}
        </button>
      </div>
      <details className="bot-build">
        <summary>Make it show your own things</summary>
        <label className="field">
          <span>How do you want to do it?</span>
          <select
            value={language}
            onChange={(event) => setLanguage(event.target.value as StartLanguage)}
          >
            {START_LANGUAGES.map((option) => (
              <option key={option} value={option}>
                {LANGUAGE_LABEL[option]}
              </option>
            ))}
          </select>
        </label>
        <p className="field-hint">{LANGUAGE_HINT[language]}</p>
        <CodeBox label="Text to paste" value={startSample(language, start)} rows={8} />
      </details>
    </>
  );
}
