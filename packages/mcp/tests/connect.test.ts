import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { connect, disconnect } from '../src/connect.js';

const ORIGIN = 'https://chat.example';
const TOKEN = 'hb_900_secret';

describe('connecting a computer', () => {
  let home: string;
  let redeemed: string[];
  let files: Record<string, string>;
  const said: string[] = [];

  const fetcher = ((url: string, init?: RequestInit) => {
    const { pathname } = new URL(url);
    if (pathname === '/api/agent-setup/redeem') {
      const { code } = JSON.parse(init?.body as string) as { code: string };
      redeemed.push(code);
      if (code !== 'good') return Promise.resolve(new Response('{}', { status: 410 }));
      const body = {
        name: 'Laptop',
        token: TOKEN,
        channelId: '12',
        approvals: true,
        showText: true,
      };
      return Promise.resolve(Response.json(body));
    }
    const text = files[pathname];
    return Promise.resolve(new Response(text ?? '<!doctype html>'));
  }) as typeof fetch;
  const options = () => ({ home, env: {}, fetch: fetcher, say: (line: string) => said.push(line) });
  const settingsFile = () => path.join(home, '.claude', 'settings.json');
  const settings = () =>
    JSON.parse(readFileSync(settingsFile(), 'utf8')) as {
      hooks?: Record<string, { hooks: { command: string; timeout: number }[] }[]>;
      model?: string;
    };
  const installed = (name: string) => path.join(home, '.harmony', 'agent', name);
  const writeSettings = (text: string) => {
    mkdirSync(path.dirname(settingsFile()), { recursive: true });
    writeFileSync(settingsFile(), text);
  };

  beforeEach(() => {
    home = mkdtempSync(path.join(os.tmpdir(), 'harmony connect '));
    redeemed = [];
    said.length = 0;
    files = { '/agent/hook.js': 'h', '/agent/agentd-bin.js': 'd', '/agent/connect.cjs': 'c' };
  });

  it('installs the hook, keeps the token out of the settings and says what comes next', async () => {
    await connect(`${ORIGIN}/`, 'good', options());
    expect(readFileSync(installed('bot.env'), 'utf8')).toBe(`HARMONY_BOT_TOKEN=${TOKEN}\n`);
    if (process.platform !== 'win32') expect(statSync(installed('bot.env')).mode & 0o077).toBe(0);
    const config = readFileSync(installed('config.json'), 'utf8');
    expect(JSON.parse(config)).toMatchObject({
      env: { HARMONY_URL: ORIGIN, HARMONY_DASHBOARD_CHANNEL: '12', HARMONY_HOOK_INCLUDE_TEXT: '1' },
    });
    expect(config + readFileSync(settingsFile(), 'utf8') + said.join()).not.toContain(TOKEN);
    const { hooks } = settings();
    expect(Object.keys(hooks ?? {})).toContain('PermissionRequest');
    const command = hooks?.PreToolUse?.[0]?.hooks[0];
    expect(command?.command).toMatch(/^node ".*\/\.harmony\/agent\/hook\.js"$/);
    expect(command?.timeout).toBeGreaterThan(120);
    expect(said.join('\n')).toContain('Connected as "Laptop"');
  });

  it('keeps other settings and hooks, can run twice, and takes only its own away again', async () => {
    const mine = {
      model: 'opus',
      hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'mine' }] }] },
    };
    writeSettings(`\uFEFF${JSON.stringify(mine)}`);
    await connect(ORIGIN, 'good', options());
    await connect(ORIGIN, 'good', options());
    expect(settings().model).toBe('opus');
    expect(settings().hooks?.PreToolUse).toHaveLength(2);
    expect(settings().hooks?.Stop).toHaveLength(1);
    expect(readFileSync(`${settingsFile()}.before-harmony`, 'utf8')).not.toContain('.harmony');
    await disconnect(options());
    expect(settings()).toEqual(mine);
    expect(existsSync(installed('bot.env'))).toBe(false);
  });

  it('changes nothing and keeps the code when the settings file is broken', async () => {
    writeSettings('{ "model": ');
    await expect(connect(ORIGIN, 'good', options())).rejects.toThrow(/has a mistake in it/);
    expect(readFileSync(settingsFile(), 'utf8')).toBe('{ "model": ');
    expect(redeemed).toEqual([]);
  });

  it('explains an old server, a used command and no connection', async () => {
    delete files['/agent/hook.js'];
    await expect(connect(ORIGIN, 'good', options())).rejects.toThrow(/up to date/);
    expect(redeemed).toEqual([]);
    files['/agent/hook.js'] = 'h';
    await expect(connect(ORIGIN, 'old', options())).rejects.toThrow(/already used or is too old/);
    const offline = (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch;
    await expect(connect(ORIGIN, 'good', { ...options(), fetch: offline })).rejects.toThrow(
      /Is Tailscale on/,
    );
    expect(existsSync(settingsFile())).toBe(false);
  });
});
