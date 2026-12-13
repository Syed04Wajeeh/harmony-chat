import { BOT_NAME_MAX, type ChannelSummary } from '@harmony/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../../api/client.js';
import { connectCommand } from '../../lib/agents.js';
import { attempt } from '../../store/actions.js';
import { CheckIcon, CopyIcon } from '../Icons.js';
import { Modal } from '../Overlay.js';

const POLL_MS = 2000;
const PREFIX = 'Claude on ';

type Step =
  { name: 'choose' } | { name: 'paste'; botId: string; command: string } | { name: 'connected' };

function CommandBox({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      // Not every browser may write to the clipboard; the text is ready to copy by hand.
      field.current?.select();
    }
  }
  return (
    <div className="connect-command">
      <textarea
        ref={field}
        readOnly
        rows={4}
        aria-label="Command to paste"
        value={command}
        spellCheck={false}
        onFocus={(event) => event.currentTarget.select()}
      />
      <button type="button" className="button button-primary" onClick={() => void copy()}>
        {copied ? <CheckIcon width={18} height={18} /> : <CopyIcon width={18} height={18} />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/**
 * Connects Claude Code on one computer: make it a bot, put the bot in the channel, and show one
 * line to paste there. Every computer gets its own bot, because a bot's buttons are answered by
 * one computer at a time.
 */
export function ConnectAgentDialog({
  channel,
  open,
  onOpenChange,
}: {
  channel: ChannelSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [computer, setComputer] = useState('my computer');
  const [approvals, setApprovals] = useState(true);
  const [showText, setShowText] = useState(true);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step>({ name: 'choose' });
  const waitingFor = step.name === 'paste' ? step.botId : null;

  useEffect(() => {
    if (!waitingFor) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      api.agentSetupWaiting(waitingFor, controller.signal).then(
        (waiting) => {
          if (!waiting) setStep({ name: 'connected' });
        },
        // The next look may work; the command does not depend on it.
        () => undefined,
      );
    }, POLL_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [waitingFor]);

  async function prepare(): Promise<Step> {
    const { bot } = await api.createBot({
      name: `${PREFIX}${computer.trim()}`,
      scopes: ['messages.read', 'messages.write', 'channels.read', 'panels.write', 'commands'],
    });
    try {
      await api.addGuildBot(channel.guildId ?? '', bot.id);
      if (channel.isPrivate) await api.addChannelMember(channel.id, bot.id);
      const { code } = await api.createAgentSetup(bot.id, {
        channelId: channel.id,
        approvals,
        showText,
      });
      return {
        name: 'paste',
        botId: bot.id,
        command: connectCommand(window.location.origin, code),
      };
    } catch (error) {
      await api.deleteBot(bot.id).catch(() => undefined);
      throw error;
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const next = await attempt(prepare(), 'Could not prepare the connection');
    setBusy(false);
    if (next) setStep(next);
  }

  async function close() {
    onOpenChange(false);
    // A command nobody used leaves nothing behind. It may have been used just now, so look first.
    if (waitingFor) {
      const unused = await api.agentSetupWaiting(waitingFor).catch(() => false);
      if (unused) await api.deleteBot(waitingFor).catch(() => undefined);
    }
    setStep({ name: 'choose' });
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : void close())}
      title={step.name === 'connected' ? 'Connected' : 'Connect Claude Code'}
      {...(step.name === 'choose' && {
        description: `See what Claude Code is doing in #${channel.name ?? ''}, answer its questions, and stop it from anywhere.`,
      })}
    >
      {step.name === 'choose' && (
        <form className="form" onSubmit={(event) => void submit(event)}>
          <label className="field">
            <span>Which computer is this?</span>
            <input
              autoFocus
              required
              maxLength={BOT_NAME_MAX - PREFIX.length}
              value={computer}
              onChange={(event) => setComputer(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
          <label className="switch-row">
            <span>
              <strong>Answer its questions here</strong>
              <small>
                When Claude Code asks for permission, you can approve or deny in Harmony too, and so
                can anyone who may manage messages in #{channel.name}.
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={approvals}
              onChange={(event) => setApprovals(event.target.checked)}
            />
          </label>
          <label className="switch-row">
            <span>
              <strong>Show what you ask it</strong>
              <small>
                Everyone who can open #{channel.name} sees your prompts and the end of its answers.
                Off, they only see what it is working on.
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={showText}
              onChange={(event) => setShowText(event.target.checked)}
            />
          </label>
          <div className="modal-actions">
            <button type="button" className="button" onClick={() => void close()}>
              Cancel
            </button>
            <button className="button button-primary" disabled={busy || !computer.trim()}>
              Next
            </button>
          </div>
        </form>
      )}
      {step.name === 'paste' && (
        <div className="form">
          <p>
            On that computer, open a terminal (PowerShell on Windows), paste this and press Enter.
          </p>
          <CommandBox command={step.command} />
          <p className="connect-waiting" role="status">
            <span className="spinner" aria-hidden="true" /> Waiting for your computer…
          </p>
          <details className="connect-help">
            <summary>It didn&apos;t work</summary>
            <ul>
              <li>
                &quot;node&quot; is not found: install Node.js from{' '}
                <a href="https://nodejs.org" target="_blank" rel="noreferrer">
                  nodejs.org
                </a>
                , open a new terminal and paste again.
              </li>
              <li>It can&apos;t reach Harmony: turn on Tailscale on that computer.</li>
              <li>The line works once, for 15 minutes. Close this window to get a new one.</li>
            </ul>
          </details>
        </div>
      )}
      {step.name === 'connected' && (
        <div className="form">
          <p>
            Start Claude Code in any folder on that computer and it appears here. If it is already
            running, close it and start it again.
          </p>
          <div className="modal-actions">
            <button
              type="button"
              autoFocus
              className="button button-primary"
              onClick={() => void close()}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
