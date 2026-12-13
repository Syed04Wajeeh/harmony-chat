import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// What the command on Harmony's "Connect Claude Code" page runs: fetch the hook and the daemon from
// the Harmony server, trade the one-time code for a bot token, and add the hook to Claude Code's
// settings. Node built-ins only: this file runs before anything is installed.

/** Served by the web app under `/agent/` and kept in the install folder under the same names. */
const FILES = ['hook.js', 'agentd-bin.js', 'connect.cjs'] as const;

/** How long a question waits for someone to pick up their phone. */
const QUESTION_SECONDS = 30 * 60;
const PAUSE_SECONDS = 120;

export interface ConnectOptions {
  home?: string;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  say?: (line: string) => void;
}

interface HookEntry {
  matcher?: string;
  hooks?: { type?: string; command?: string; timeout?: number }[];
}
type Settings = Record<string, unknown> & { hooks?: Record<string, HookEntry[]> };

/** A problem the person can do something about; anything else is a bug and shows as one. */
export class ConnectError extends Error {}

const HOOK_PATH = '/.harmony/agent/hook.js';

const places = (options: ConnectOptions) => {
  const home = options.home ?? os.homedir();
  const env = options.env ?? process.env;
  const dir = path.join(home, '.harmony', 'agent');
  return {
    dir,
    hook: path.join(dir, 'hook.js').replaceAll('\\', '/'),
    settings: path.join(
      env.CLAUDE_CONFIG_DIR?.trim() || path.join(home, '.claude'),
      'settings.json',
    ),
  };
};

async function readSettings(file: string): Promise<Settings> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new ConnectError(`Claude Code's settings cannot be read: ${file}`);
  }
  try {
    // Some editors on Windows start the file with a byte order mark.
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, '') || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Settings;
  } catch {
    // falls through
  }
  throw new ConnectError(
    `Claude Code's settings file has a mistake in it, so it was left alone. Fix it and try again: ${file}`,
  );
}

/** Written beside the file and moved over it, so a crash never leaves half a settings file. */
async function writeSettings(file: string, settings: Settings): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  // The copy is of the person's own file, so connecting again must not replace it.
  if (existsSync(file) && !(await readFile(file, 'utf8')).includes(HOOK_PATH)) {
    await copyFile(file, `${file}.before-harmony`);
  }
  await writeFile(`${file}.harmony-tmp`, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  await rename(`${file}.harmony-tmp`, file);
}

/** The settings without this hook; everything else, other hooks included, stays as it is. */
export function withoutHook(settings: Settings, hook: string): Settings {
  if (!settings.hooks) return settings;
  const hooks: Record<string, HookEntry[]> = {};
  for (const [event, entries] of Object.entries(settings.hooks)) {
    const kept = entries
      .map((entry) =>
        entry.hooks?.some((item) => item.command?.includes(hook))
          ? { ...entry, hooks: entry.hooks.filter((item) => !item.command?.includes(hook)) }
          : entry,
      )
      .filter((entry) => entry.hooks === undefined || entry.hooks.length > 0);
    if (kept.length > 0) hooks[event] = kept;
  }
  const rest = { ...settings };
  delete rest.hooks;
  return Object.keys(hooks).length > 0 ? { ...rest, hooks } : rest;
}

export function withHook(settings: Settings, hook: string, approvals: boolean): Settings {
  const clean = withoutHook(settings, hook);
  const hooks = { ...clean.hooks };
  // Plain `node "file"` works in Git Bash, PowerShell and sh alike; a quoted program would not.
  const add = (event: string, timeout: number, matcher?: string) => {
    hooks[event] = [
      ...(hooks[event] ?? []),
      {
        ...(matcher && { matcher }),
        hooks: [{ type: 'command', command: `node "${hook}"`, timeout }],
      },
    ];
  };
  add('SessionStart', 10);
  add('SessionEnd', 5);
  add('UserPromptSubmit', 10);
  // Longer than a pause may hold a call, or Claude Code would cut the pause short.
  add('PreToolUse', PAUSE_SECONDS + 30, '*');
  add('PostToolUse', 10, '*');
  add('SubagentStart', 10);
  add('SubagentStop', 10);
  add('Stop', 10);
  add('Notification', 10);
  if (approvals) add('PermissionRequest', QUESTION_SECONDS + 30, '*');
  return { ...clean, hooks };
}

async function call(fetcher: typeof fetch, url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetcher(url, init);
  } catch {
    throw new ConnectError(
      `This computer cannot reach ${new URL(url).origin}. Is Tailscale on? Then run the command again.`,
    );
  }
}

export async function connect(
  origin: string,
  code: string,
  options: ConnectOptions = {},
): Promise<void> {
  const fetcher = options.fetch ?? fetch;
  const say = options.say ?? console.log;
  const { dir, hook, settings: settingsFile } = places(options);
  const base = new URL(origin).origin;

  // Everything that can fail without using up the code comes first.
  const settings = await readSettings(settingsFile);
  const files = await Promise.all(
    FILES.map(async (name) => {
      const response = await call(fetcher, `${base}/agent/${name}`);
      const text = await response.text();
      // The web app answers unknown paths with its own page.
      if (!response.ok || text.trimStart().startsWith('<')) {
        throw new ConnectError(`${base} did not send ${name}. Is Harmony up to date?`);
      }
      return { name, text };
    }),
  );
  const response = await call(fetcher, `${base}/api/agent-setup/redeem`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (response.status === 410) {
    throw new ConnectError(
      'This command was already used or is too old. Get a new one in Harmony: Connect Claude Code.',
    );
  }
  if (!response.ok) throw new ConnectError(`Harmony said no (${String(response.status)}).`);
  const setup = (await response.json()) as {
    name: string;
    token: string;
    channelId: string;
    approvals: boolean;
    showText: boolean;
  };

  await mkdir(dir, { recursive: true, mode: 0o700 });
  for (const { name, text } of files) await writeFile(path.join(dir, name), text);
  await writeFile(path.join(dir, 'package.json'), '{ "type": "module" }\n');
  const tokenFile = path.join(dir, 'bot.env');
  // Recreated rather than overwritten: a mode only applies to a new file.
  await rm(tokenFile, { force: true });
  await writeFile(tokenFile, `HARMONY_BOT_TOKEN=${setup.token}\n`, { mode: 0o600 });
  const env = {
    HARMONY_URL: base,
    HARMONY_BOT_TOKEN_FILE: tokenFile,
    HARMONY_DASHBOARD_CHANNEL: setup.channelId,
    HARMONY_AGENTD_PAUSE_SECONDS: String(PAUSE_SECONDS),
    HARMONY_APPROVAL_TIMEOUT_SECONDS: String(QUESTION_SECONDS),
    HARMONY_HOOK_INCLUDE_TEXT: setup.showText ? '1' : '0',
    HARMONY_AGENTD_SUMMARY_LINES: setup.showText ? '2' : '0',
  };
  await writeFile(path.join(dir, 'config.json'), `${JSON.stringify({ env }, null, 2)}\n`);
  await writeSettings(settingsFile, withHook(settings, hook, setup.approvals));

  say('');
  say(`  Connected as "${setup.name}".`);
  say('  Start Claude Code in any folder and it shows up in Harmony.');
  say('  If it is already running, close it and start it again.');
  say('');
  say(`  To disconnect this computer: node "${path.join(dir, 'connect.cjs')}" remove`);
  say('');
}

export async function disconnect(options: ConnectOptions = {}): Promise<void> {
  const say = options.say ?? console.log;
  const { dir, hook, settings: settingsFile } = places(options);
  const settings = await readSettings(settingsFile);
  if (settings.hooks) await writeSettings(settingsFile, withoutHook(settings, hook));
  await rm(dir, { recursive: true, force: true });
  say(
    'This computer is no longer connected. You can delete its bot in Harmony: Settings, My bots.',
  );
}
