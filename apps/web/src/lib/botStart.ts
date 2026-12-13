import type { BotScope, PanelView } from '@harmony/shared';

/** What a new bot needs to say something: where, as whom, and whether as a panel or a message. */
export interface BotStart {
  origin: string;
  channelId: string;
  token: string;
  kind: 'panel' | 'message';
}

export const START_LANGUAGES = ['ai', 'powershell', 'terminal', 'javascript', 'python'] as const;
export type StartLanguage = (typeof START_LANGUAGES)[number];

export const LANGUAGE_LABEL: Record<StartLanguage, string> = {
  ai: 'Ask an AI',
  powershell: 'Windows',
  terminal: 'Mac or Linux',
  javascript: 'JavaScript',
  python: 'Python',
};

export const LANGUAGE_HINT: Record<StartLanguage, string> = {
  ai: 'Paste this into Claude or another assistant and say what the bot should do. It does not contain the key.',
  powershell: 'Paste this into PowerShell. Run it again, or on a schedule, to update it.',
  terminal: 'Paste this into a terminal. Run it again, or from cron, to update it.',
  javascript: 'Save this as bot.mjs and run "node bot.mjs". It updates every minute while it runs.',
  python: 'Save this as bot.py and run "python bot.py". It updates every minute while it runs.',
};

/** What a channel gives a bot to do first; null when it may neither post nor show panels. */
export const startKind = (
  scopes: readonly BotScope[],
  dashboard: boolean,
): BotStart['kind'] | null =>
  scopes.includes('panels.write')
    ? 'panel'
    : scopes.includes('messages.write') && !dashboard
      ? 'message'
      : null;

export const testPanel = (botName: string, now: Date): PanelView => ({
  title: `Hello from ${botName}`,
  headline: { text: 'It works. This is a panel.', tone: 'good' },
  blocks: [
    { type: 'stat', label: 'A number', value: 42 },
    { type: 'stat', label: 'A percentage', value: 73, unit: '%', tone: 'good' },
    {
      type: 'chart',
      kind: 'area',
      title: 'A chart',
      series: [
        {
          name: 'example',
          points: [4, 7, 5, 9, 12, 10, 14, 13].map((y, i, all) => ({
            x: new Date(now.getTime() - (all.length - 1 - i) * 3_600_000).toISOString(),
            y,
          })),
        },
      ],
    },
  ],
});

/** The panel or message the buttons and the samples share: one key, so each replaces the last. */
export const START_KEY = 'start';

/** Says something as the bot itself, to prove the key and the channel work. */
export async function sayHello(start: BotStart, botName: string): Promise<void> {
  const panel = start.kind === 'panel';
  const res = await fetch(
    `/api/channels/${start.channelId}/${panel ? `panels/${START_KEY}` : 'messages'}`,
    {
      method: panel ? 'PUT' : 'POST',
      credentials: 'omit',
      headers: { authorization: `Bot ${start.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(
        panel
          ? { view: testPanel(botName, new Date()), pinned: true }
          : { content: `Hello from ${botName}!` },
      ),
    },
  );
  if (!res.ok) throw new Error(`The bot could not post (${String(res.status)})`);
}

const url = (start: BotStart) =>
  `${start.origin}/api/channels/${start.channelId}/${start.kind === 'panel' ? `panels/${START_KEY}` : 'messages'}`;

function powershell(start: BotStart): string {
  const send = (method: string) =>
    `Invoke-RestMethod -Method ${method} -Uri "${url(start)}" \`
  -Headers @{ Authorization = "Bot ${start.token}" } \`
  -ContentType "application/json" -Body $body | Out-Null`;
  if (start.kind === 'message') {
    return `$body = @{ content = "Hello from $env:COMPUTERNAME" } | ConvertTo-Json
${send('Post')}`;
  }
  return `$disk = Get-PSDrive C
$used = [math]::Round($disk.Used / 1GB)
$size = [math]::Round(($disk.Used + $disk.Free) / 1GB)
$body = @{ pinned = $true; view = @{
  title = "$env:COMPUTERNAME"
  blocks = @(
    @{ type = "stat"; label = "Free space"; value = $size - $used; unit = "GB" },
    @{ type = "progress"; label = "Disk, GB used"; value = $used; max = $size }
  ) } } | ConvertTo-Json -Depth 8
${send('Put')}`;
}

function terminal(start: BotStart): string {
  const head = `-H "Authorization: Bot ${start.token}" -H "Content-Type: application/json"`;
  if (start.kind === 'message') {
    return `curl -fsS -o /dev/null -X POST ${url(start)} \\
  ${head} \\
  -d "{\\"content\\": \\"Hello from $(hostname)\\"}"`;
  }
  return `used=$(df -Pk / | awk 'NR==2 {print int($(NF-3)/1048576)}')
size=$(df -Pk / | awk 'NR==2 {print int($(NF-4)/1048576)}')
curl -fsS -o /dev/null -X PUT ${url(start)} \\
  ${head} \\
  -d @- <<EOF
{"pinned": true, "view": {"title": "$(hostname)", "blocks": [
  {"type": "stat", "label": "Free space", "value": $((size - used)), "unit": "GB"},
  {"type": "progress", "label": "Disk, GB used", "value": $used, "max": $size}
]}}
EOF`;
}

function javascript(start: BotStart): string {
  if (start.kind === 'message') {
    return `const res = await fetch("${url(start)}", {
  method: "POST",
  headers: { Authorization: "Bot ${start.token}", "Content-Type": "application/json" },
  body: JSON.stringify({ content: "Hello from JavaScript" }),
});
if (!res.ok) console.error(res.status, await res.text());`;
  }
  return `import os from "node:os";

async function update() {
  const gb = (bytes) => Math.round(bytes / 1024 ** 3);
  const view = {
    title: os.hostname(),
    refreshSeconds: 60,
    blocks: [
      { type: "stat", label: "Free memory", value: gb(os.freemem()), unit: "GB" },
      { type: "progress", label: "Memory, GB used",
        value: gb(os.totalmem() - os.freemem()), max: gb(os.totalmem()) },
    ],
  };
  const res = await fetch("${url(start)}", {
    method: "PUT",
    headers: { Authorization: "Bot ${start.token}", "Content-Type": "application/json" },
    body: JSON.stringify({ view, pinned: true }),
  });
  if (!res.ok) console.error(res.status, await res.text());
}

const run = () => update().catch(console.error);
await run();
setInterval(run, 60_000);`;
}

function python(start: BotStart): string {
  const send = (method: string, indent: string) =>
    `request = urllib.request.Request(
    "${url(start)}",
    json.dumps(body).encode(),
    {"Authorization": "Bot ${start.token}", "Content-Type": "application/json"},
    method="${method}",
)
urllib.request.urlopen(request).close()`
      .split('\n')
      .map((line) => indent + line)
      .join('\n');
  if (start.kind === 'message') {
    return `import json, urllib.request

body = {"content": "Hello from Python"}
${send('POST', '')}`;
  }
  return `import json, shutil, socket, time, urllib.request

while True:
    disk = shutil.disk_usage("/")
    used, size = disk.used // 1024**3, disk.total // 1024**3
    body = {"pinned": True, "view": {
        "title": socket.gethostname(),
        "refreshSeconds": 60,
        "blocks": [
            {"type": "stat", "label": "Free space", "value": size - used, "unit": "GB"},
            {"type": "progress", "label": "Disk, GB used", "value": used, "max": size},
        ],
    }}
    try:
${send('PUT', '        ')}
    except OSError as error:
        print(error)
    time.sleep(60)`;
}

const VIEW_FORMAT = `

A view is {"title": text, "headline": {"text": one short sentence people read first, "tone": t}, "refreshSeconds": how often the bot updates it, "blocks": [...]}.
Blocks:
- {"type": "stat", "label", "value", "unit"?, "delta"?: text, "tone"?}
- {"type": "progress", "label", "value", "max", "tone"?}
- {"type": "status", "title"?, "items": [{"label", "state": "ok" | "warn" | "bad" | "unknown" | "off", "detail"?}]}
- {"type": "chart", "kind": "line" | "area" | "bar", "title"?, "yUnit"?, "series": [{"name", "points": [{"x": number or ISO time with a time zone, "y": number}]}]}
- {"type": "table", "title"?, "columns": [{"key", "label", "align"?: "right"}], "rows": [{<key>: text or number}]}
- {"type": "kv", "title"?, "pairs": [{"key": text, "value": text}]}
- {"type": "markdown", "text"}
tone is "neutral", "good", "warn" or "bad". At most 24 blocks.`;

/** Everything an assistant needs to write the bot, without the key. */
function aiPrompt({ origin, channelId, kind }: BotStart): string {
  const panels = kind === 'panel';
  return `Write a small bot for Harmony, our team chat. First ask me what it should show or do, how often, and where it will run.

How to talk to Harmony:
- Send every request with the header "Authorization: Bot <key>" and a JSON body. Read the key from the environment variable HARMONY_BOT_TOKEN. Never write it into the code or print it; I will set it myself.
${
  panels
    ? `- Show a panel: PUT ${origin}/api/channels/${channelId}/panels/<name>
  Body: {"pinned": true, "view": {...}}. <name> is lowercase letters, digits and dashes. Sending it again replaces the panel.
`
    : ''
}- Send a message${panels ? ', if the channel is not a dashboard' : ''}: POST ${origin}/api/channels/${channelId}/messages
  Body: {"content": "text"}
- 429 means too fast: wait for the seconds in the Retry-After header.${panels ? VIEW_FORMAT : ''}

Keep it to one file with as few dependencies as possible, keep running when Harmony or the source cannot be reached for a while, and tell me how to start it and keep it running.`;
}

export function startSample(language: StartLanguage, start: BotStart): string {
  switch (language) {
    case 'ai':
      return aiPrompt(start);
    case 'powershell':
      return powershell(start);
    case 'terminal':
      return terminal(start);
    case 'javascript':
      return javascript(start);
    case 'python':
      return python(start);
  }
}
