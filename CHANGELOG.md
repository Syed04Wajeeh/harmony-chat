# Changelog

All notable changes to Harmony are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Design decisions and measurements behind them are in [NOTES.md](NOTES.md).

## [0.4.0] - 2026-12-16

### Upgrading

Back up Postgres first: the migrations run on start and only move forward. `scripts/backup.sh` does it; [Upgrading](docs/upgrading.md) has every step and the way back.

- **New tables for GIFs.** The `gifs` module adds three tables of its own (`gifs:0001_gifs`) and changes no existing one.
- **Profile looks (0027).** The migration adds two columns to `user_profiles`. If `PERKS_DEFAULT` is a list instead of `all`, add `profile_styles` to it to let everyone use looks.
- **Voice (0026).** The migration adds the `voice` channel kind, a per-member voice mute and the three voice permissions. Nothing visible changes until voice is installed.
- **Camera and screen sharing (0028).** The migration gives @everyone the new permission `share_video`. `scripts/deploy.sh` also recreates the LiveKit container with the video codecs; calls that are running then reconnect. Nothing changes in nginx.

### Added

- **Voice channels.** Click a voice channel to talk, see who is inside, who is speaking and who is muted, and keep browsing with the call in a small card. Includes microphone and speaker choice with a test, a volume per person, hold to talk, join and leave sounds, automatic reconnecting and moderator controls. It is off until you install it (`scripts/voice.sh on`, then `scripts/deploy.sh`), an admin can switch it off at any time, and it can be removed completely. See [docs/voice.md](docs/voice.md).
- **Dress up your profile.** 16 picture decorations, 10 nameplates, 8 card borders, 8 effects, and colors, blends and lettering for your name, all picked from galleries that show them on you. Names stay readable on every built-in theme, Reduce motion keeps everything still, and you can turn off how other people dress up. Free for everyone unless an admin limits it. [What there is](docs/customization.md#profile-looks).
- **Camera and screen sharing.** In a voice channel, turn on your camera or show a screen, a window or a tab, with sound where the browser can do it. A shared screen appears as a card with a Live badge and is sent only to the people who press Watch. You can make it large, fill the screen, or put it in a small window in front of other programs, and you see who is watching yours. Phones can watch and use both cameras. Admins switch cameras and screen sharing on or off separately and set the highest quality.
- **Connect Claude Code with one line.** A button in a dashboard channel gives you a line to paste on the computer; it sets up the bot, the hook and the settings, and one command removes it all again. It replaces pasting about 100 lines of settings, which still works. [Guide](docs/agents.md#connect-a-computer).
- **Answer Claude Code from Harmony.** When it asks for permission, the question is on its card with Approve and Deny, next to a field for notes to the agent or one of its helpers. The terminal still asks as well.
- **GIFs.** A GIF button next to the message box opens a picker with search, trending, categories and your favorites; one press sends. GIFs in a chat play by themselves, rest while off screen, keep their place while loading, and stay still with a play button when Reduce motion is on. They come from KLIPY and are off until an instance admin adds a key under User settings, GIFs; until then nobody else sees anything about them. Each person's browser talks to KLIPY directly. [How to turn them on](docs/modules.md#gifs), [what KLIPY sees](docs/security/trust-model.md#gifs).
- **Backup and restore.** `scripts/backup.sh` saves the database while Harmony runs, and `scripts/restore.sh` puts a backup back. [Upgrading](docs/upgrading.md).

### Changed

- **Making a bot takes a minute.** Name it, choose what it may do in plain words, choose where it starts and copy its key. One press puts a test panel on screen, and there is a ready sample for Windows, Mac and Linux, JavaScript and Python, or a text to give an AI assistant. It starts from a dashboard channel, My bots or a server's Bots page. Web addresses, the signing secret, events and the delivery log are under Developer on the bot's page.
- **Profile colors are picked by eye.** Ready-made colors, blends of two, or any color from a color picker, instead of a box that wanted a code. Banner pictures are cropped to fit.
- **Bot panels say what matters first.** Every panel has one line at the top, such as "Backups: last run 26 hours ago", then its numbers and buttons; long lists and tables wait behind Show details. Dashboards use two columns when there is room. On phones a wide table is a list of small blocks instead of something to scroll sideways, and charts show their latest values. Bots can set the line, what is a detail and how often they write (`headline`, `details`, `refreshSeconds`).
- **You can see when a bot stopped.** A panel says when its data is out of date, or when its bot is offline and its buttons do not work.
- **Pinned panels are one line.** It shows what they say, and a press opens them.
- **A calmer look.** Servers, channels and messages have more room and larger text, the message column stays a comfortable width on wide screens, and lines and boxes that only separated things are gone. Compact spacing under User settings, Text and layout, brings back the denser lists, and Flat panels use the full width.
- **The member list starts closed.** The button in the channel header shows who is online and opens it, and each browser remembers how you left it. If you saved your chat settings before, your list still starts open. The list also shows what people set as their status.
- **More room on phones.** Files are in the plus menu next to polls, a long channel name no longer breaks the message box onto two lines, and tapping the channel name opens its settings.
- **Settings in plain words.** Pages are grouped by what they do, with custom CSS and bots under "For builders" and instance pages under "Admin". Server settings, Modules is now called Features. The link preview switch, which did nothing, is gone.
- **One card per agent.** A Claude Code session used to be a panel for itself and one for each subagent. Now it is one card that starts with a sentence, with its subagents as rows; what needs you comes first, finished sessions are folded, and the channel shows how many need you. `HARMONY_AGENTD_KEEP_ENDED` is 8 by default, was 2.
- **Everything moves smoothly.** Channels, servers and settings pages ease in, the marker of the selected channel glides to the next one, and dialogs, menus, sheets, toasts and side panels close as smoothly as they open. New messages and reactions arrive with a small movement, and grey shapes stand in for content that is loading. Typing and sending never wait for an animation, and Reduce motion still turns the movement off.
- **More to do with a finger on phones.** Swipe from anywhere in the chat to open the channel or member list, and pull a sheet down to close it.
- **Making a theme takes three choices.** Pick a look, pick a color, and adjust brightness, color strength and corners. The whole app shows the theme while you edit, the text stays readable without any settings, and there is an Undo and a "Surprise me". Themes are shared by link or code. The full color editor and contrast checker are under Advanced, and existing themes are unchanged.

### Fixed

- **Profile cards no longer run off the bottom of the window.** They open beside the name.
- **Short profile cards fill their window,** and text on a card's button is readable on any accent color.
- **Channel types in Create channel are whole rows to tap,** with normal radio buttons on phones.
- **Your own message no longer jumps when it is sent.** A follow-up message showed your name and picture again until the server confirmed it.
- **Easier with a screen reader or voice control.** Letters in placeholder pictures are no longer read out, day lines in a chat are part of its list, and buttons are called what they show. Every screen is now checked automatically, in dark and light, on desktop and phone.
- **The page no longer slides up when a phone keyboard opens.** The header stays in place and only the composer moves; settings pages, which had no keyboard handling, behave the same way.
- **The newest message stays in view when the keyboard opens.** The list sometimes stopped following and stayed where it was, behind the keyboard.
- **The agent control room works on Windows.** `harmony-agentd` listens on a named pipe there; it used to fail with `EACCES`, so the hook fell back to direct mode. Files outside the working folder are now shortened on the panels on Windows too; they were shown with their full path.
- **A fast click on an agent approval counts.** Pressing Approve or Deny before the agent had the reply to its own post answered "no longer waiting" and the agent then waited for the timeout.
- **Agent approvals only match commands that run.** The hook tested `HARMONY_APPROVAL_PATTERN` against the whole Bash command, so a command that merely mentioned a watched command (in an `echo`, a commit message or a heredoc) asked for approval and blocked the agent until the timeout. It now drops quoted strings and heredoc bodies and tests each `;`, `&&`, `||`, `|` or newline separated part; anchor patterns with `^`.

## [0.3.0] - 2026-10-30

### Upgrading

Run `scripts/deploy.sh`. Back up Postgres first: migrations 0018 to 0025 run on start and only move forward (there is no 0023; it was renumbered to 0025 before release).

- **Lobby replaces the default server (0018).** New users used to be added to the first server automatically. `guilds.is_default` now marks an optional lobby that an instance admin picks under Settings, Instance, Lobby server, and the migration clears it on existing installs. Until an admin picks a lobby, newcomers join nothing and find people through Home, All members, or an invite. The first user still gets a starter server, which is not the lobby.
- **Presence reset (0022).** Every stored `idle` status is set to `online`: older clients saved automatic idle as the chosen status, so nearly all of them were stale. Someone who really chose Idle picks it again once. Automatic idle is now computed per connection and never stored.
- **Dashboard channels refuse messages (0019).** A channel of the new `dashboard` kind only shows bot panels; posting to it fails with `dashboard_channel`. Buttons there answer privately (ephemeral replies).
- Other migrations add columns and tables only: gateway event numbering (0020), webhook formats (0021), bot channels, feed mode and schedules (0024), and a bot reply-chain counter on messages (0025).

### Added

- **Members directory and DM invites.** Home has an All members tab; a server invite can be sent as a direct message and renders as an invite card.
- **Bot panels, dashboards and buttons.** Bots publish declarative views (stats, charts, tables, status lists, buttons) into dashboard channels or pinned above a text channel. Buttons send signed `action` interactions; panels update live. [Guide](docs/integrations.md#panels-and-buttons).
- **Gateway bots.** A bot with no URL connects out over the WebSocket and receives slash commands, button clicks and numbered, acknowledged, resumable events. [Guide](docs/integrations.md#building-a-gateway-bot).
- **Webhook presets and templates.** Forgejo, GitHub, Alertmanager, Grafana, Watchtower, generic JSON and declarative templates, with optional signature checks, a live preview and a webhook editor. [Guide](docs/integrations.md#webhook-presets-and-templates).
- **Bot channels.** Managers assign bots to a channel (header chips, their commands first) and can make it a bot feed where only bots and moderators post. Bots register schedules (interval or cron) and get a signed `refresh` interaction. [Guide](docs/integrations.md#scheduling-refreshes).
- **MCP server and AI agent hub.** `@harmony/mcp` lets agents such as Claude Code read, post and ask questions through a bot token; agents request approval with Approve and Deny buttons and show live run panels with Cancel; `harmony-hook` routes risky Claude Code commands to a person. Bot-to-bot reply chains and per-channel bot traffic are limited. [Guide](docs/agents.md).
- **Agent control room.** `harmony-agentd`, a local daemon the Claude Code hook starts on demand, shows each session and each subagent (including those an orchestrator spawns) as dashboard panels and lets people with the permission stop a subagent or a session, pause and resume it, or send it a note from chat; approvals name the agent that asked. [Guide](docs/agents.md#agent-control-room).
- **Homelab bot example** with a locked-down Docker socket proxy: [examples/homelab-bot](examples/homelab-bot/README.md).
- Per-device presence: the status menu shows a dot per status and marks the current choice.
- Native selects, checkboxes and color inputs follow the theme; eight chart color tokens were added to the theme allowlist.

### Changed

- Profile banners are full bleed and the profile card has more room; the slash-command composer stays one scrolling row on phones, and boolean options show as true/false chips.
- On screens narrower than 600 px the channel header shows the bot feed marker as an icon and at most one bot avatar (plus a count), so the channel name is not truncated.
- Closing a gateway socket now also happens when its bot is revoked.
- The screenshot run starts its own delivery worker, and the screenshots in `docs/screenshots` were regenerated for the current UI.

### Fixed

- Status stuck on Idle after a second device went quiet.
- Status menu dots showed no colour (an unscoped panel style overrode them).

## Earlier releases

0.2.1, 0.2.0 and 0.1.0 are described on the [Releases page](https://github.com/Syed04Wajeeh/harmony-chat/releases).

[0.4.0]: https://github.com/Syed04Wajeeh/harmony-chat/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Syed04Wajeeh/harmony-chat/compare/v0.2.1...v0.3.0
