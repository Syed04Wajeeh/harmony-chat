import { readFileSync } from 'node:fs';
import { viaDaemon } from './agentd-client.js';
import { readStdin } from './stdin.js';

// The hook the Connect command installs (see `connect.ts`). Its settings sit next to it instead of
// in Claude Code's, and it only ever talks to the daemon: without one, Claude Code goes on as if
// Harmony was not there.
try {
  const config = JSON.parse(readFileSync(new URL('config.json', import.meta.url), 'utf8')) as {
    env: Record<string, string>;
  };
  const via = await viaDaemon(await readStdin(), { ...process.env, ...config.env });
  if (via.log) console.error(via.log);
  if (via.stdout) process.stdout.write(`${via.stdout}\n`);
} catch (error) {
  console.error('harmony-hook: unexpected error:', error instanceof Error ? error.message : error);
}
process.exitCode = 0;
setImmediate(() => process.exit(0));
