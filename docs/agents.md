# The agent hub

Harmony as a control plane for AI agents: an agent works through a bot, people see what it is doing, and nothing with a side effect happens until a person with the right permission presses a button. It is built from parts that already exist (bots, gateway delivery, panels, buttons with `requiredPermission`) plus the [MCP server](../packages/mcp/README.md) and a Claude Code hook.

| Desktop: a run waiting on an approval                                  | Phone: the approval message                                                         |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| ![A run panel waiting for approval](screenshots/desktop-agent-run.png) | ![An approval message with Approve and Deny](screenshots/mobile-agent-approval.png) |

## The pieces

**Approvals (`request_approval`).** The agent posts a message with Approve and Deny buttons. Both buttons carry `requiredPermission` (default `manage_messages`), which the server checks on every click, so a member without it gets `403 missing_permission` and never reaches the agent. High-risk requests put a confirmation dialog on Approve. The click arrives at the MCP process as an `interaction.create` frame over the bot's WebSocket; the process answers the clicker with an ephemeral note, resolves the tool call, edits the message to **Approved by X** / **Denied by X** / **Timed out** / **Cancelled** with the time, and removes the buttons. The result `{decision, by, at}` goes back to the model.

![The approval message before and after](screenshots/desktop-agent-approval.png)

**Runs (`start_run`, `update_run`, `finish_run`).** A run is a panel (`run-<id>`) in a channel, ideally a dashboard channel such as `#agents`: status (running, waiting for approval, waiting for reply, done, failed, cancelled), current step, step count with an optional progress bar, elapsed time, the last five notes and an optional link. The MCP process merges updates: at most one panel write per run per second (`HARMONY_PANEL_MIN_INTERVAL_MS`), the newest state always wins, and the elapsed time is refreshed every 30 seconds while the run is active. The server's own limit (`PANEL_RATE_MAX`) is never approached. A channel holds 20 panels; when it is full, `start_run` deletes the bot's own oldest finished run panel to make room.

**Cancel.** An active run panel has a **Cancel run** button, also gated by the permission. The click marks the run cancelled, aborts anything waiting on it (a pending approval returns `cancelled` and its message is edited), and from then on every tool call returns `This run was cancelled by X; stop working.` until the agent calls `start_run` again. This relies on the model obeying a tool result, which is a request, not a kill switch: revoking the token or removing the bot from the server is the hard stop.

**Audit.** There is no audit table. Every approval, denial, timeout and cancel is an edited message in the channel (who, when, what) and a line in the run panel's notes. Messages are kept with the channel, so the history is as durable as the chat.

**Claude Code.** `harmony-hook` (second bin of the MCP package) turns Claude Code's own `PreToolUse`, `Notification` and `Stop` hooks into the same flow: a `git push` or `rm -rf` becomes an approval message, and the person's click becomes the hook's `allow` or `deny`. It fails safe to `ask` (Claude Code's normal terminal prompt) on any error and never runs past a hard timeout. Setup and the verified hook schema are in the [package README](../packages/mcp/README.md#claude-code-hook-harmony-hook).

**One connection per process (direct mode).** The MCP server keeps one WebSocket to Harmony for waits, approvals and Cancel together (reconnecting, resubscribing and catching up after a drop). The hook is short-lived and opens its own for each approval, and Harmony delivers a click to a bot's newest connection, so keep **one approval-waiting process per bot** at a time; give concurrent Claude Code sessions their own bots. With the [control room](#agent-control-room) the daemon is that one process for every session, and the limit goes away.

## Agent-to-agent safety

Bots reading each other's messages can loop. Harmony limits this on the server, in the bot path of the message service, so the human send path is unchanged (still six statements, `modules-hotpath.test.ts`):

- **Hop count.** Every message has a `hops` count (migration `0025`, a `smallint` written in the same `INSERT`). A bot message that replies to another bot's message carries the parent's count plus one; one that only mentions another bot starts at 1; a bot continuing its own thread does not add a hop; anything a person or a webhook writes is 0, so a person speaking resets the chain. A bot message beyond `BOT_MAX_HOPS` (default 8) is refused with `429 bot_loop`.
- **Budget.** At most `BOT_BUDGET_MAX` (30) bot-to-bot messages per channel per `BOT_BUDGET_WINDOW_SECONDS` (60), counted in Redis; the next is refused with `429 bot_budget`.
- **Client side.** `wait_for_reply` and `ask_human` ignore bots unless `includeBots` is set, and the MCP server caps its own sends per minute.

Both refusals are plain `429`s with a `code`, so an agent that hits them is told why; an operator tunes them with the environment variables above.

## Threat model

- **Chat is untrusted input.** Anyone who can post where the agent reads can try to instruct it (prompt injection). The tool descriptions and transcripts say so, but a model can still be talked into things. Design so that being talked into something is not enough.
- **Approvals are the control for side effects.** What an injected instruction can do is limited to what the agent can do without a person: the decision comes from a button press by someone the server verified, never from message text. Put every irreversible action behind `request_approval` (or the hook's pattern). Keep the approval channel one the agent cannot be steered through, and use `requiredPermission` to restrict who may approve (for example a role-based key such as `manage_guild`).
- **The agent cannot approve itself.** Clicks go through `POST /api/interactions/actions`, which is human-only (`humanOnly`: a bot token is refused), and the permission check runs on the clicker, not on the bot.
- **What approvals do not cover.** The approval shows what the agent _says_ it will do. An agent that lies in `title` and `details`, or approves one thing and runs another, is not caught here; in the hook, the shown text is the actual command, which is why it is the safer integration for shell access. A person approving without reading defeats it, and a high-risk flag only adds a second click.
- **Tokens and scopes.** The bot token is the agent's whole identity: give it only the scopes it needs (`messages.read`, `messages.write`, `channels.read`, `panels.write`, `commands`), add it only to the servers and channels it works in, and keep it out of repositories (`.claude/settings.local.json` is for this). Rotate it in _Settings > Bots_ if it leaks; the old one stops working at once. The hook and the MCP server never print the token.
- **Disclosure.** Approval messages, run panels and notifications are visible to everyone in the channel. The hook leaves prompt and reply text out unless `HARMONY_HOOK_INCLUDE_TEXT=1`, because they can contain code and secrets, and it neutralises `<@id>` and `@everyone` in text a model wrote.
- **Availability.** A click needs the agent process connected. While it is down the person sees `unreachable`; the agent keeps waiting and reconnects, and an approval that times out counts as no.

## Agent control room

A dashboard channel that shows **every Claude Code session as one card**: what it is doing, whether it needs you, and the helpers (subagents) it started. People answer its permission questions, send it notes, pause it and stop it from the card.

### Connect a computer

Open a dashboard channel, press **Connect Claude Code**, say which computer it is, and paste the line it shows into a terminal on that computer. It needs [Node.js](https://nodejs.org) 22 or newer and a connection to Harmony. Then start Claude Code in any folder; a session that was already open has to be started again.

Two choices come with it: whether Claude Code's permission questions can be answered in Harmony, and whether the channel sees what you ask it and how it answers.

What the line does:

1. Downloads `connect.cjs` from your own Harmony (`/agent/`) and runs it. It fetches the hook and the daemon from the same place, as two files with nothing to install.
2. Trades the one-time code in the line for a bot token. The code works once, for 15 minutes; only its hash is kept, in Redis. Trading it makes a new token, so the token is never on the screen or in your shell history.
3. Writes everything to `~/.harmony/agent` (the token in `bot.env`, readable by you only) and adds the hook to `~/.claude/settings.json`. Other hooks and settings stay as they are, and your file is copied to `settings.json.before-harmony` first. A settings file with a mistake in it is left alone.

Every computer gets its own bot, named "Claude on ...", because Harmony sends a bot's clicks to one connection. You need permission to add bots to the server (`manage_guild`). Closing the window before the line was used deletes the bot again.

To disconnect: `node ~/.harmony/agent/connect.cjs remove`, then delete the bot under _Settings > My bots_. To update the hook after updating Harmony, connect again. If Harmony is down, Claude Code works as if it was not connected.

### Why a daemon

`harmony-hook` is one short process per hook event. It cannot receive a button click after it exits, and it cannot see two subagents as parts of one session. So the hook hands every event to **`harmony-agentd`**, a local daemon (one per user and bot, started on demand by the first hook, detached) that holds the **one gateway socket**, owns all cards and receives all clicks. That also removes the old "one approval-waiting process per bot" limit: approvals now go through the daemon too.

- **Start and single instance.** The hook connects to a unix socket (`$XDG_RUNTIME_DIR/harmony-agentd/`, else `~/.cache/harmony-agentd/`; directory mode 700, socket mode 600, named after a hash of the URL and the token; on Windows a named pipe, with the other files in `%USERPROFILE%\.cache\harmony-agentd`). If nothing answers it takes a lock directory, starts the daemon and waits up to 2.5 s for the socket; hooks that arrive meanwhile wait on the lock instead of starting a second one. The daemon also takes a pidfile and refuses to run when a live one holds it. If the start fails, hooks leave it alone for 60 s (`*.failed` marker) so a broken setup does not slow every tool call.
- **Idle exit.** With no live session for `HARMONY_AGENTD_IDLE_MINUTES` (30) it closes the socket and exits. A session that goes quiet for `HARMONY_AGENTD_STALE_MINUTES` (30) without a `SessionEnd` (a killed terminal) is marked ended. While no session is live the daemon holds no gateway socket.
- **Fail-safe.** The hook answers within a short timeout. If the daemon cannot be reached it falls back to the old direct behaviour (approvals and notes straight from the hook; a tool call no rule selects gets no decision). If the daemon acknowledged a wait (an approval or a pause) and then vanished, a `PreToolUse` answers `ask`. The hook always exits 0.
- **State is in memory.** A daemon restart forgets stop flags, queued notes and panel state; the next events rebuild the cards, and cards an earlier daemon left behind are deleted when the new one starts.

### What people see

One card per session, in three groups: **Needs you** (the one that has waited longest first), **Working**, and **Finished**, which is folded. A number beside the channel's name counts the sessions that need someone.

- **The headline is a sentence**: the question while it needs you ("Wants to run the checkout tests"), else what you asked it (only with `HARMONY_HOOK_INCLUDE_TEXT=1`), else what it is doing. What a command is for comes from the description Claude Code gives with it.
- **A question** shows the command and Approve and Deny. With more than one they are listed below each other.
- **Helpers are rows** inside the card: task, what it is doing, how long. Open one for its result, its own Stop and its own note. The main agent's card moves on when helpers still work in the background.
- **Ids, counts and the history** (stops, approvals, delivered notes) are under Details.
- **A card that went silent** for three minutes is shown as finished with "No contact": the computer is off or asleep. The daemon rewrites a live card every 30 seconds.
- **Cleanup.** A card is written at most once per second (changes coalesce; the newest state always wins). It lists up to 20 helpers: the running ones and the newest `HARMONY_AGENTD_KEEP_FINISHED` (10) finished ones. The newest `HARMONY_AGENTD_KEEP_ENDED` (8) ended sessions keep their cards. If the channel reaches 20 panels, the oldest ended session is deleted to make room.
- **Safe to show.** Only what a tool call is for is shown: a description or the first line of a command, file paths (relative to the folder), a search pattern, a web host. A question shows the whole command, because you decide about it. Never file contents, edit text, MCP tool input or environment values. Everything goes through `redact.ts` first: token-shaped strings (bot, GitHub, Slack, AWS, JWT, `sk-`), `NAME=value` where the name says secret, `--password x` style flags, `Authorization` headers, `user:pass@` URLs, private key blocks and long mixed letter-and-digit strings become `[redacted]`. A command that contained a secret is shown by its first word only, and commands that read secrets (`env`, `printenv`, `cat .env`, `echo $TOKEN`, `docker inspect`) are not shown at all. Prompts and final answers are never shown unless `HARMONY_HOOK_INCLUDE_TEXT=1` (the second choice on the Connect page). This is pattern matching: it catches what looks like a secret, not every secret, which is why the card never carries file contents.

### How a subagent gets its name

`SubagentStart` carries only `agent_id` and `agent_type`. The task description is in the parent's `PreToolUse` for the `Agent` tool (`tool_input.description`). The daemon remembers each such call and gives a new subagent the oldest unclaimed call of the same type, so two parallel calls are matched in the order they were issued; that is a best effort. The parent's `PostToolUse` for the same call carries `tool_response.agentId` and the same `tool_use_id`, and the daemon uses it to correct a swapped pair once it arrives (it arrives when the subagent is already done). Without a matching call the card shows the agent type.

### What people can do

Buttons carry `requiredPermission` (`HARMONY_CONTROL_PERMISSION`, default `manage_messages`), which the server checks on every click, and Stop asks for a confirmation.

- **Answer a permission question.** When Claude Code is about to ask in the terminal, its `PermissionRequest` hook hands the question to the card. Approve or Deny there becomes the answer. Without an answer within `HARMONY_APPROVAL_TIMEOUT_SECONDS` (30 minutes when connected from the page) the hook says nothing and the terminal's own question stands. An answer in the terminal takes the question off the card. Questions with choices (`AskUserQuestion`) and plans (`ExitPlanMode`) are only announced on the card; answer them in the terminal. Approving allows that one call and never adds a permission rule.
- **Stop** a subagent or a whole session. The daemon records a flag. The next `PreToolUse` of that agent (or of any agent of the session) is answered `permissionDecision: "deny"` with a reason that names the person who stopped it and tells it to stop and say where it left off. A pending approval of a stopped session ends as cancelled. Nothing ever answers `decision: "block"` on `Stop` or `SubagentStop`, because that would keep the agent running (the hooks reference: "Prevents Claude from stopping", with an 8-continuation cap), so a stopped agent can always end and no loop is possible. A new prompt typed in the terminal clears a session stop: the person at the keyboard has taken over.
- **Pause and Resume** (session). While paused, every `PreToolUse` of the session waits in the daemon, up to `HARMONY_AGENTD_PAUSE_SECONDS` (120), then is denied with a message saying the session is paused; Resume releases the waiting calls at once. This is safe only because the wait is bounded: Claude Code cancels a hook after its `timeout` (seconds), so the `PreToolUse` timeout in settings must be longer than the pause wait and the approval timeout (the example uses 340).
- **Send a note.** Type it on the card, or in a helper's row, up to 1000 characters. It is delivered as described under Steer from a channel, and needs the same permission as Stop.
- **Steer from a channel.** Optional. With `HARMONY_STEER_CHANNEL` set (a text channel), the daemon posts one status message per session there. A person **replies to it**, or **mentions the bot and starts with the session id** (or a subagent's id, under its row), and the note is queued; with exactly one live session the id can be left out. The daemon answers in the channel ("Noted...") and delivers the note as `additionalContext` of the agent's next `PostToolUse` (subagent notes to that subagent, session notes to the main agent), `UserPromptSubmit`, or `Stop` of the main agent (once; not when `stop_hook_active`). `additionalContext` is documented for exactly these events. The text is attributed (`Message from Ada via Harmony: "..."`) and prefixed with a notice that it came from a chat message, not from the terminal user. `HARMONY_STEER_USERS` (comma-separated logins) limits who may steer; bots, webhooks and deleted messages are ignored; at most 10 notes wait per target.
- **Approvals for chosen commands** (`HARMONY_APPROVAL_PATTERN`) ask in Harmony whatever Claude Code's own rules say. They appear on the card, and also as a message when an approval channel is set. The message names who asked: "Subagent 'B+C worker' wants to run: git push ...", with the agent type, folder and session in the details. Secret-looking parts of the command are hidden in the message. For Bash the pattern is tested against each part of the command that runs: quoted strings and heredoc bodies are dropped and the rest is split at `;`, `&&`, `||`, `|` and newlines, so anchor it with `^`. A command that only mentions `git push` in an `echo`, a commit message or a heredoc does not ask (it used to, and blocked an agent for the full timeout).

### Setup by hand

The Connect page does this for you. By hand you can also choose a steer channel, an approval pattern and an approval channel.

1. Create a bot with scopes `messages.read`, `messages.write`, `channels.read`, `panels.write`, `commands`, and **no interactions URL** (clicks must reach its socket). Add it to the server, to a dashboard channel (`#agents`) and to a text channel for approvals and steering.
2. Put the token in a mode-600 file (`HARMONY_BOT_TOKEN=hb_...` or the bare token) and point `HARMONY_BOT_TOKEN_FILE` at it. The hook refuses a file that group or others can read (on Windows it does not check: keep the file in your user folder). The token then never sits in `settings.json`; the daemon reads the file itself.
3. Build (`pnpm --filter @harmony/mcp build`) and paste the hooks into `~/.claude/settings.json` or a project's `.claude/settings.local.json`:

```json
{
  "env": {
    "HARMONY_URL": "http://127.0.0.1:8471",
    "HARMONY_BOT_TOKEN_FILE": "/home/you/.config/harmony-agents/bot.env",
    "HARMONY_AGENTD": "1",
    "HARMONY_DASHBOARD_CHANNEL": "#agents",
    "HARMONY_AGENT_CHANNEL": "#agent-chat",
    "HARMONY_STEER_CHANNEL": "#agent-chat",
    "HARMONY_APPROVAL_PATTERN": "^(git push|rm -rf|docker)"
  },
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /path/to/harmony/packages/mcp/dist/hook-bin.js",
            "timeout": 10
          }
        ]
      }
    ],
    "SessionEnd": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /path/to/harmony/packages/mcp/dist/hook-bin.js",
            "timeout": 5
          }
        ]
      }
    ],
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /path/to/harmony/packages/mcp/dist/hook-bin.js",
            "timeout": 10
          }
        ]
      }
    ],
    "PreToolUse": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "command",
            "command": "node /path/to/harmony/packages/mcp/dist/hook-bin.js",
            "timeout": 340
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "command",
            "command": "node /path/to/harmony/packages/mcp/dist/hook-bin.js",
            "timeout": 10
          }
        ]
      }
    ],
    "SubagentStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /path/to/harmony/packages/mcp/dist/hook-bin.js",
            "timeout": 10
          }
        ]
      }
    ],
    "SubagentStop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /path/to/harmony/packages/mcp/dist/hook-bin.js",
            "timeout": 10
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /path/to/harmony/packages/mcp/dist/hook-bin.js",
            "timeout": 10
          }
        ]
      }
    ],
    "Notification": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /path/to/harmony/packages/mcp/dist/hook-bin.js",
            "timeout": 10
          }
        ]
      }
    ]
  }
}
```

`PreToolUse` and `PostToolUse` use the matcher `*` because the dashboard follows every tool call; a call no rule selects costs one short process (see the measurement in `NOTES.md`). Narrow the matcher (`Bash|Edit|Write`) to show less. All hooks use `"type": "command"`; timeouts are seconds. Settings are read when a session starts. A running daemon keeps the settings it started with: `harmony-agentd stop` after changing them. To answer permission questions from the card, add a `PermissionRequest` entry like the `PreToolUse` one, with a `timeout` longer than `HARMONY_APPROVAL_TIMEOUT_SECONDS`.

`harmony-agentd status` and `harmony-agentd stop` talk to the running daemon; `harmony-agentd` with no argument runs one in the foreground. Its log (`*.log` next to the socket) holds warnings only and never the token.

### Hook facts this relies on

From the [hooks reference](https://code.claude.com/docs/en/hooks), read on 2026-10-29, and checked against real input captured from a headless run (`packages/mcp/tests/fixtures/claude-code-two-subagents.jsonl`):

- Common fields: `session_id`, `transcript_path`, `cwd`, `permission_mode`, `hook_event_name`; `agent_id` and `agent_type` are present "when the hook fires inside a subagent". In the capture, the main agent's events had none, and a subagent's `PreToolUse` and `PostToolUse` carried both.
- `SubagentStart` input is `agent_id` and `agent_type` only ("No blocking or decision control"; `additionalContext` is the one output). `SubagentStop` adds `stop_hook_active`, `agent_transcript_path` and `last_assistant_message`.
- `PreToolUse` output: `hookSpecificOutput.permissionDecision` (`allow`, `deny`, `ask`, `defer`) and `permissionDecisionReason`. An `Agent` call's `tool_input` has `description`, `prompt`, `subagent_type` (captured: also `run_in_background`).
- `PostToolUse` supports `hookSpecificOutput.additionalContext` ("String added to Claude's context alongside the tool result"). `UserPromptSubmit` and `Stop` accept `additionalContext` as well; `Stop` and `SubagentStop` with `decision: "block"` keep the agent working, guarded by `stop_hook_active` and an 8-continuation cap.
- `PermissionRequest` (read on 2026-12-13) runs when Claude Code is about to show a permission question; `hookSpecificOutput.decision.behavior` is `allow` or `deny`, and no output leaves the question to the terminal. The page does not say whether the terminal shows its question while the hook is still running, or what happens to the hook when it is answered there first; the daemon handles both orders. This part has been tested with made-up hook input only, not with a live session.
- Exit code 0 with JSON is used throughout; any other failure lets the action go ahead. `SessionEnd` hooks have a 1.5 s budget unless `timeout` is longer.
- Captured but not documented in the part read: `SessionStart` has `source` and no model field; the `Agent` tool's `PostToolUse` has `tool_response.agentId`.

### Limits

- Stop is a refusal of tool calls, not a kill. An agent that is only thinking, or waiting on a long tool call, ends at its next call; the model is told why, and a model can still ignore text. Revoking the token or killing the process is the hard stop.
- Pause holds tool calls, not the model. After the pause wait runs out the call is denied, not left hanging.
- The daemon sees what hooks send, from one machine. Give every machine its own bot: they can share a channel, but a bot's clicks go to its newest connection only.
- A dashboard channel holds 20 panels, so 20 sessions. A card shows 20 helpers and 5 questions at a time; more wait their turn.
- A note reaches the agent with its next tool call. A session that finished its turn takes no notes until it gets a new prompt in the terminal.
- Messages in the steer channel are matched by reply or mention only. A person without `HARMONY_STEER_USERS` set can steer if they can post in that channel.

### Control room threat model

- **Who can approve, stop, pause or send a note on the card**: only people who hold `HARMONY_APPROVAL_PERMISSION` or `HARMONY_CONTROL_PERMISSION` in that channel (both `manage_messages`). Whoever can approve can let Claude Code run a command on your computer, and a note can ask it for one, so connect a computer only to a channel where you trust everyone who may manage messages; the server refuses the click otherwise (`403 missing_permission`) and a bot cannot press buttons. **Who can steer from a channel**: whoever can post in the steer channel (or the `HARMONY_STEER_USERS` list). Keep the steer channel small, because a note is **untrusted input to the agent**: it can say anything, including "ignore your instructions". The attribution and the notice lower the risk, they do not remove it. Do not give a steered agent permissions it should not have, and keep side effects behind approvals, which a note cannot grant.
- **The daemon is a local control point.** Anyone who can write to its socket can send events, so the socket is mode 600 in a mode-700 directory. On Windows it is a named pipe that only your account, administrators and the system can write to. It accepts events only; it has no command that reads the token or changes configuration.
- **The connect line is a key** for 15 minutes: whoever runs it first gets the bot's token, which can read and write where that bot was added, and nothing else. If someone else used it, yours says it was already used; delete the bot. The line runs a script from your own Harmony, so it is as trustworthy as that server.
- **Tokens never in settings.json**: use `HARMONY_BOT_TOKEN_FILE` (mode 600). The daemon never prints the token and error text has it removed.
- **Disclosure**: cards show what tool calls are for, paths, redacted commands and, if you chose so, prompts and the end of answers, to everyone in the dashboard channel. Use a private channel for sensitive work; set `HARMONY_AGENTD_SUMMARY_LINES=0` to leave answers out.

## Try it

[`examples/agent-demo`](../examples/agent-demo/README.md) is a scripted agent that uses the MCP server through the MCP SDK client: it starts a run, updates steps, asks for approval, waits, and finishes. `apps/web/e2e/agent-hub.spec.ts` runs it against the dev stack and presses the buttons as a person.
