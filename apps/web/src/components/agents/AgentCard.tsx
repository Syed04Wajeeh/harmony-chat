import type {
  AgentBlock,
  AgentRequest,
  AgentRow,
  Button,
  Panel,
  TextButton,
} from '@harmony/shared';
import { useId, useState, type FormEvent } from 'react';
import { api } from '../../api/client.js';
import { useAction } from '../../hooks/useAction.js';
import { useNow } from '../../hooks/useNow.js';
import { useGuildAccess } from '../../hooks/usePermission.js';
import { isLost, isOver } from '../../lib/agents.js';
import { formatAge, formatAgo, formatClock } from '../../lib/time.js';
import { attempt } from '../../store/actions.js';
import { useApp } from '../../store/store.js';
import { CheckIcon, ChevronRightIcon, PauseIcon, PlayIcon, SendIcon, StopIcon } from '../Icons.js';
import { ActionButton } from '../panels/ActionButton.js';

const STATE_LABEL = {
  needs_you: 'Needs you',
  working: 'Working',
  paused: 'Paused',
  stopping: 'Stopping',
  done: 'Done',
  ended: 'Ended',
} as const;

const iconOf = (button: Button) => {
  if (button.id.startsWith('approve')) return <CheckIcon width={18} height={18} />;
  if (button.id === 'pause') return <PauseIcon width={18} height={18} />;
  if (button.id === 'resume') return <PlayIcon width={18} height={18} />;
  if (button.id.startsWith('stop')) return <StopIcon width={18} height={18} />;
  return undefined;
};

function Buttons({ buttons, panel }: { buttons: readonly Button[]; panel: Panel }) {
  return buttons.map((button) => (
    <ActionButton
      key={button.id}
      button={button}
      source={{ panelId: panel.id }}
      channelId={panel.channelId}
      icon={iconOf(button)}
    />
  ));
}

/** One line to an agent: Enter sends it, and it stays in the field if it could not be sent. */
function NoteBox({ note, panel }: { note: TextButton; panel: Panel }) {
  const [text, setText] = useState('');
  const { press, pending, missing } = useAction(note, { panelId: panel.id }, panel.channelId);
  if (missing) return null;
  const placeholder = note.placeholder ?? 'Send a note';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || pending) return;
    if (await press(text.trim())) setText('');
  }

  return (
    <form className="agent-note" onSubmit={(event) => void submit(event)}>
      <input
        value={text}
        maxLength={1000}
        aria-label={placeholder}
        placeholder={placeholder}
        enterKeyHint="send"
        onChange={(event) => setText(event.target.value)}
      />
      <button
        className="icon-button"
        aria-label="Send note"
        aria-busy={pending || undefined}
        disabled={!text.trim() || pending}
      >
        <SendIcon />
      </button>
    </form>
  );
}

/** Cards of a computer that never came back are cleared by hand. */
function RemoveCard({ panel }: { panel: Panel }) {
  const guildId = useApp((state) => state.channels[panel.channelId]?.guildId ?? '');
  const access = useGuildAccess(guildId, panel.channelId);
  if (!access.has('manage_channels')) return null;
  return (
    <div>
      <button
        type="button"
        className="button"
        onClick={() => void attempt(api.deletePanel(panel.id), 'Could not remove the card')}
      >
        Remove this card
      </button>
    </div>
  );
}

function Facts({ facts }: { facts: AgentBlock['facts'] }) {
  if (!facts?.length) return null;
  return (
    <dl className="agent-facts">
      {facts.map((fact) => (
        <div key={fact.key}>
          <dt>{fact.key}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Request({
  request,
  panel,
  alone,
  now,
}: {
  request: AgentRequest;
  panel: Panel;
  /** The card's headline already says what a single request is about. */
  alone: boolean;
  now: number;
}) {
  return (
    <div className="agent-request" role="group" aria-label={request.title}>
      {!alone && (
        <p className="agent-request-title">
          <strong>{request.title}</strong>
          <span>
            {request.by && `${request.by}, `}
            {formatAgo(request.at, now)}
          </span>
        </p>
      )}
      {request.command && (
        <pre className="agent-command" tabIndex={0} aria-label="Command">
          {request.command}
        </pre>
      )}
      {request.hint && <p className="agent-hint">{request.hint}</p>}
      <div className="agent-buttons">
        <Buttons buttons={request.buttons} panel={panel} />
      </div>
    </div>
  );
}

function Helper({ helper, panel, now }: { helper: AgentRow; panel: Panel; now: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const line = helper.endedAt ? helper.result : helper.doing;
  return (
    <li className="agent-helper" data-state={helper.state} data-open={open || undefined}>
      <button
        type="button"
        className="agent-helper-row"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span className="agent-dot" aria-hidden="true" />
        <span className="agent-helper-name">{helper.name}</span>
        <span className="agent-helper-line">{line}</span>
        <span className="agent-helper-time">
          {helper.endedAt
            ? STATE_LABEL[helper.state].toLowerCase()
            : formatAge(Date.parse(helper.startedAt), now)}
        </span>
        <ChevronRightIcon width={16} height={16} className="agent-chevron" />
      </button>
      {open && (
        <div className="agent-more" id={id}>
          {line && <p>{line}</p>}
          <Facts facts={helper.facts} />
          {helper.note && <NoteBox note={helper.note} panel={panel} />}
          {helper.controls && (
            <div className="agent-buttons">
              <Buttons buttons={helper.controls} panel={panel} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function pillOf(agent: AgentBlock, lost: boolean): { label: string; tone: string } {
  if (lost) return { label: 'No contact', tone: 'ended' };
  if (agent.requests?.length) return { label: 'Needs your OK', tone: 'needs_you' };
  return { label: STATE_LABEL[agent.state], tone: agent.state };
}

/** "shop, asked by Write tests 20 seconds ago": where this happens and since when. */
function whereAndWhen(panel: Panel, agent: AgentBlock, lost: boolean, now: number): string {
  const parts = agent.project ? [agent.project] : [];
  const [first, second] = agent.requests ?? [];
  if (lost) parts.push(`last heard from ${formatAgo(panel.updatedAt, now)}`);
  else if (first && !second) {
    parts.push(`asked ${first.by ? `by “${first.by}” ` : ''}${formatAgo(first.at, now)}`);
  } else if (isOver(agent.state)) {
    parts.push(`${agent.state} ${formatAgo(agent.endedAt ?? panel.updatedAt, now)}`);
  } else parts.push(`started ${formatAgo(agent.startedAt, now)}`);
  return parts.join(', ');
}

/** One agent: what it is doing, what it needs, its helpers, and the buttons to steer it. */
export function AgentCard({ agent, panel }: { agent: AgentBlock; panel: Panel }) {
  const now = useNow(10_000);
  const [details, setDetails] = useState(false);
  const id = useId();
  const lost = isLost(panel, agent, now);
  const pill = pillOf(agent, lost);
  const requests = lost ? [] : (agent.requests ?? []);
  const controls = lost ? [] : (agent.controls ?? []);

  return (
    <article
      className="agent-card"
      data-state={pill.tone}
      aria-labelledby={`${id}-title`}
      data-panel-key={panel.key}
    >
      <header className="agent-head">
        <div>
          <h3 id={`${id}-title`}>{agent.headline}</h3>
          <p>{whereAndWhen(panel, agent, lost, now)}</p>
        </div>
        <span className="agent-pill">{pill.label}</span>
      </header>
      {lost ? (
        <p className="agent-line">Its computer may be asleep or offline.</p>
      ) : (
        (agent.result ?? agent.doing) && <p className="agent-line">{agent.result ?? agent.doing}</p>
      )}

      {requests.map((request) => (
        <Request
          key={request.buttons[0]?.id ?? request.at}
          request={request}
          panel={panel}
          alone={requests.length === 1}
          now={now}
        />
      ))}

      {agent.helpers && agent.helpers.length > 0 && (
        <ul className="agent-helpers" aria-label="Helpers">
          {agent.helpers.map((helper) => (
            <Helper key={helper.id} helper={helper} panel={panel} now={now} />
          ))}
        </ul>
      )}

      <div className="agent-foot">
        {agent.note && !lost && <NoteBox note={agent.note} panel={panel} />}
        <div className="agent-buttons">
          <Buttons buttons={controls} panel={panel} />
          <button
            type="button"
            className="button"
            aria-expanded={details}
            aria-controls={`${id}-details`}
            onClick={() => setDetails(!details)}
          >
            Details
          </button>
        </div>
      </div>
      {details && (
        <div className="agent-more" id={`${id}-details`}>
          {agent.log && agent.log.length > 0 && (
            <ol className="agent-log" aria-label="What happened">
              {agent.log.map((entry, index) => (
                <li key={index}>
                  <time dateTime={entry.at}>{formatClock(entry.at)}</time> {entry.text}
                </li>
              ))}
            </ol>
          )}
          <Facts facts={agent.facts} />
          {(lost || agent.state === 'ended') && <RemoveCard panel={panel} />}
        </div>
      )}
    </article>
  );
}
