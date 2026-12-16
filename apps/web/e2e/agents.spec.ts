import { expect, test } from '@playwright/test';
import { exec, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ADMIN_LOGIN, DevApi } from './support/dev-api.js';

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';
const run = Date.now().toString(36);
// Set to keep pictures of the cards for a visual check.
const shotsDir = process.env['AGENT_SHOTS_DIR'];

/**
 * The whole way a person goes: press Connect, paste the line on a computer (a throwaway home folder
 * here), let Claude Code's hooks run as it would run them, and answer on the card.
 */
test('connects a computer with one pasted line, and its card answers for the terminal', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const api = new DevApi(baseURL, ADMIN_LOGIN);
  const guild = await api.createGuild(`Agents ${run}`);
  const channel = await api.createChannel(guild.id, 'agents', { kind: 'dashboard' });
  const home = mkdtempSync(path.join(os.tmpdir(), 'harmony home '));
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CLAUDE_CONFIG_DIR: '',
    XDG_RUNTIME_DIR: '',
    HARMONY_AGENTD_DIR: path.join(home, 'daemon'),
  };
  const shot = async (name: string) => {
    if (!shotsDir) return;
    mkdirSync(shotsDir, { recursive: true });
    await page.waitForTimeout(600); // animations
    await page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
  };

  const hookFile = path.join(home, '.harmony', 'agent', 'hook.js');
  const session = { session_id: `5f3a${run}-1`, cwd: path.join(home, 'shop') };
  /** One hook event, run the way Claude Code runs it; resolves with what it printed. */
  const hook = (event: Record<string, unknown>) =>
    new Promise<string>((resolve) => {
      const child = spawn(process.execPath, [hookFile], { env });
      let out = '';
      child.stdout.on('data', (data: Buffer) => (out += data.toString()));
      child.on('close', () => resolve(out));
      child.stdin.end(JSON.stringify({ ...session, ...event }));
    });

  try {
    await page.context().addCookies([{ name: 'dev_login', value: ADMIN_LOGIN, url: baseURL }]);
    await page.goto(`/channels/${guild.id}/${channel.id}`);
    await page.getByRole('button', { name: 'Connect Claude Code' }).click();
    await page.getByLabel('Which computer is this?').fill('laptop');
    await shot('connect-choose');
    await page.getByRole('button', { name: 'Next' }).click();
    const command = await page.getByLabel('Command to paste').inputValue();
    await shot('connect-paste');
    const { stdout } = await promisify(exec)(command, { env });
    expect(stdout).toContain('Connected as "Claude on laptop"');
    await expect(page.getByRole('dialog', { name: 'Connected' })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    const settings = readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8');
    expect(settings).toContain('PermissionRequest');
    // The line is spent.
    await expect(promisify(exec)(command, { env })).rejects.toThrow(/already used or is too old/);

    await hook({ hook_event_name: 'SessionStart' });
    await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'Fix the login page on phones' });
    const card = page.getByRole('article', { name: 'Fix the login page on phones' });
    await expect(card).toContainText('Working');

    await hook({
      hook_event_name: 'PreToolUse',
      tool_name: 'Agent',
      tool_use_id: 't1',
      tool_input: { description: 'Write tests for checkout', subagent_type: 'general-purpose' },
    });
    const helper = { agent_id: 'abc12345', agent_type: 'general-purpose' };
    await hook({ ...helper, hook_event_name: 'SubagentStart' });
    const tests = {
      ...helper,
      tool_name: 'Bash',
      tool_input: { command: 'pnpm test checkout', description: 'Run the checkout tests' },
    };
    await hook({ ...tests, hook_event_name: 'PreToolUse' });
    const asked = hook({ ...tests, hook_event_name: 'PermissionRequest' });
    const question = page.getByRole('article', { name: 'Wants to run the checkout tests' });
    await expect(question).toContainText('asked by “Write tests for checkout”');
    await expect(question.getByLabel('Command')).toHaveText('pnpm test checkout');
    await expect(
      page.getByRole('link', { name: /agents/ }).getByLabel('1 waiting for you'),
    ).toBeVisible();
    await shot('card-needs-you');
    if (shotsDir) {
      await page.emulateMedia({ colorScheme: 'light' });
      await shot('card-needs-you-light');
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.setViewportSize({ width: 390, height: 844 });
      await shot('card-needs-you-phone');
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    await question.getByRole('button', { name: 'Approve' }).click();
    expect(JSON.parse(await asked)).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
    });
    await expect(page.getByText('Approved. The agent goes on.')).toBeVisible();
    await expect(card).toContainText('Working');

    await card.getByRole('button', { name: /Write tests for checkout/ }).click();
    await expect(card.getByLabel('Send a note to this helper')).toBeVisible();
    await card.getByLabel('Send a note to this agent').fill('Keep the diff small');
    await card.getByLabel('Send a note to this agent').press('Enter');
    await expect(card.getByLabel('Send a note to this agent')).toHaveValue('');
    await expect(page.getByText('Sent. The agent reads it after its current step.')).toBeVisible();
    expect(await hook({ hook_event_name: 'PostToolUse', tool_name: 'Read' })).toContain(
      'Keep the diff small',
    );
    await card.getByRole('button', { name: 'Details' }).click();
    await shot('card-working');

    await card.getByRole('button', { name: 'Pause' }).click();
    await expect(card.getByRole('button', { name: 'Resume' })).toBeVisible();
    await card.getByRole('button', { name: 'Resume' }).click();
    await expect(card.getByRole('button', { name: 'Pause' })).toBeVisible();
    await card.getByRole('button', { name: 'Stop' }).last().click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Stop' }).click();
    await expect(card).toContainText('Stopping');
    expect(await hook({ hook_event_name: 'PreToolUse', tool_name: 'Read' })).toContain('"deny"');

    await hook({ hook_event_name: 'SessionEnd', reason: 'other' });
    await expect(page.getByRole('button', { name: 'Finished, 1' })).toBeVisible();
    await expect(card).toContainText('Ended');
    await shot('card-finished');
  } finally {
    const token = readFileSync(path.join(home, '.harmony', 'agent', 'config.json'), 'utf8');
    const daemonEnv = { ...env, ...(JSON.parse(token) as { env: Record<string, string> }).env };
    const daemon = path.join(home, '.harmony', 'agent', 'agentd-bin.js');
    await new Promise((resolve) =>
      spawn(process.execPath, [daemon, 'stop'], { env: daemonEnv }).on('close', resolve),
    );
  }
});

test('leaves no bot behind when the line is never used', async ({ page }) => {
  const api = new DevApi(baseURL, ADMIN_LOGIN);
  const guild = await api.createGuild(`Unused ${run}`);
  const channel = await api.createChannel(guild.id, 'agents', { kind: 'dashboard' });
  await page.context().addCookies([{ name: 'dev_login', value: ADMIN_LOGIN, url: baseURL }]);
  await page.goto(`/channels/${guild.id}/${channel.id}`);
  await page.getByRole('button', { name: 'Connect Claude Code' }).click();
  await page.getByLabel('Which computer is this?').fill(`unused ${run}`);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByLabel('Command to paste')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect
    .poll(async () =>
      (await api.request<{ bots: { name: string }[] }>('GET', '/api/bots')).bots.filter(
        (bot) => bot.name === `Claude on unused ${run}`,
      ),
    )
    .toEqual([]);
});
