# Harmony overhaul plan

Four goals: usable agent and bot panels, voice and streaming, a polished interface, and personalization that is fun instead of technical.

## How we work

- One step at a time, each on its own branch, in small commits. Nothing is pushed or deployed without your say-so.
- Every step ends with a **You check** list. The next step starts only after you accept the current one.
- Each step also has to pass the automated checks: lint, type checks, unit tests, the integration and browser tests for what it touched, and updated docs.
- **The confusion test**, applied to every screen: can someone who has never seen it tell what it is for and do the main thing without reading help or knowing a technical term? If not, it is redesigned.

## Overview

| Step | What you get                              | Goal  | Size   | Needs from you                 |
| ---- | ----------------------------------------- | ----- | ------ | ------------------------------ |
| 0    | Trustworthy tests on this PC              | All   | Small  | Nothing                        |
| 1    | Phone keyboard fixed                      | UI    | Small  | Your phone and browser         |
| 2    | Smooth motion everywhere                  | UI    | Medium | Nothing                        |
| 3    | Polished main screens                     | UI    | Large  | Pick a visual direction        |
| 4    | Agent dashboard you can read at a glance  | Bots  | Large  | Approve a mockup               |
| 5    | Simpler bot panels and bot setup          | Bots  | Medium | Nothing                        |
| 6    | Themes in three choices                   | Me    | Medium | Nothing                        |
| 7    | Profile decorations, nameplates, effects  | Me    | Large  | Approve the first set          |
| 8    | GIF picker                                | Me    | Medium | Provider choice and an API key |
| 9    | Voice channels, with a full off switch    | Voice | Large  | Host details and group size    |
| 10   | Camera and screen sharing                 | Voice | Large  | Quality limits                 |
| 11   | Final pass on phone, desktop app and docs | All   | Medium | Your own devices               |

Motion and visual polish come before the panels and profiles so those screens are built once, in the new style.

## Step 0: Trustworthy tests on this PC

Found on the untouched code (2026-12-13) and fixed:

- The **style rules test** did not load on Windows. It guards theme colors, which steps 2, 3 and 6 change.
- One timeline test only passed in some time zones, and one browser test failed at 41 and 57 minutes past the hour.
- **10 agent tests failed.** The main cause was a real bug: the agent daemon could not start on Windows. It can now. A second real bug showed full file paths on Windows panels. Three tests assumed faster timers than Windows has.
- The integration tests now run in a Linux container with `scripts/test-linux.sh`.

- This PC's Windows clock was 23 seconds fast, which made time-based integration tests fail at random. With the clock synced they pass.
- Repeating the suites then exposed a third real bug: a very quick click on **Approve** or **Deny** could be lost, and the agent waited until the timeout. Fixed, with a test.

**You check:** one summary showing every suite passing, or a named reason for each test that cannot run on Windows.

## Step 1: Phone keyboard

The page was told to stay full height when the keyboard opens, the browser slid it up, and a script then moved the app back. Settings pages had no correction at all.

Done: on Android the browser now shrinks the page itself. On iPhone the field is kept out of Safari's way at the moment of focus, so it does not slide the page, and the app fits the part above the keyboard. Browser tests imitate both, but no test browser has a real keyboard, so your iPhone (Harmony on the home screen) is the real check.

**You check, on your phone:** tap the message box, type several lines, open the emoji picker, close the keyboard. The channel header never leaves the screen.

## Step 2: Motion

Today most motion is a 120 to 180 ms color fade. Switching channels has no transition, and dialogs and menus have no closing animation in the styles.

Work:

- One small set of motion rules (quick, standard, large; enter and exit) used everywhere.
- Channel and server switching, the moving selection marker, drawers that follow your finger, dialogs and menus that close as smoothly as they open, new messages, reactions, toasts, and loading placeholders instead of "Loading…" text.
- The Reduce motion setting keeps working. Animations never delay typing or sending.

Built with the browser's own animation features, following the Modern Web Guidance repo. No animation library.

Built on `step-2-motion`, waiting for your check.

**You check:** click around for five minutes on desktop and phone. Nothing pops, flickers or feels slow.

## Step 3: Main screens

Work: before any code, two mockups of the main chat screen to choose between. Then spacing, type, icons, hover and focus states, empty states and error messages across the server list, channel list, chat, composer, member list, profile card and settings. Settings are regrouped in plain words, with developer and admin pages kept apart.

**Chosen:** look B. The member list is closed by default on it, so a members button in the channel header opens and closes it, and Harmony remembers which you prefer.

Also fix: oversized radio buttons in the Create channel dialog on phones.

The target is the ease and familiarity of Discord with Harmony's own look, not a copy of its artwork or branding.

From the Stitch repo we take the parts that suit an app used all day (restrained color, clear hierarchy, touch targets of at least 44 px). Its marketing-page advice, such as constantly looping animation, is left out.

Done (`step-3-screens`): look B on every screen and theme, the members button, the phone header and message box, the Create channel dialog, empty channels, profile cards that fit the window, and settings in plain words. Profile cards get their real redesign in step 7 and bot setup in step 5.

**You check:** before and after screenshots, then daily use on desktop and phone.

## Step 4: Agent dashboard

Today every session and every subagent is its own large card. One session with four subagents makes five cards that repeat the same facts, led by tool-call counts and session ids.

The main place to check agents is the desktop, so the layout is designed for that first.

New design:

- **One card per session**, led by a sentence: "Writing checkout tests" and "Needs your approval".
- **Needs you** at the top, then **Working**, then **Finished**, which is folded away.
- **Approve and Deny on the card**, not only in another channel.
- Subagents are rows inside the card. Tap one for details.
- Pause, Stop and a "Send a note" box on the card, so nobody has to copy an id into chat.
- Ids, counts and timestamps move under "Details".
- A guided "Connect Claude Code" page, instead of pasting a 100-line settings file.

Technical: a new panel block in the shared schema, rendered by the web app and sent by the daemon. Existing bots and panels keep working. Approvals keep the same server-side permission check.

Built: all of the above. The Connect button gives one line to paste; every computer gets its own bot. Checked with recorded hook input and made-up questions, not yet with a live Claude Code session, so whether the terminal shows its question at the same time as the card is still to be seen.

**You check:** run a real Claude Code session with subagents. Within five seconds you can say what it is doing and whether it needs you, and you can approve, pause, stop and send a note from the card.

## Step 5: Other bot panels and bot setup

Work: compact panel layout with one clear headline per panel, details on demand, better tables and charts on phones, and clear "stale" and "bot offline" states. Creating a bot becomes a short flow: name it, choose what it may do in plain words, choose where it lives, copy the key. URLs, secrets and delivery logs move to a Developer section.

Done (`step-5-bots`).

**You check:** create a bot and get a panel on screen without opening the docs.

## Step 6: Themes

Today the editor shows 33 color fields, 3 corner sliders and a list of contrast ratios.

New design, with the real app as the live preview:

1. **Pick a look** from a gallery.
2. **Pick a color.** Everything else is worked out from it.
3. **Adjust** with two or three sliders, such as darkness and color strength.

Readability is fixed automatically, with no ratios shown. "Surprise me", undo and sharing by link or code are included. The full editor and custom CSS stay under "Advanced", and existing themes keep working.

Done and accepted (`step-6-themes`).

**You check:** make a theme you like in under a minute.

## Step 7: Profiles

Done (`step-7-profiles`). The first set: 16 decorations, 10 nameplates, 8 borders, 8 effects and 9 kinds of lettering, all original. Still yours: say which to change, drop or add.

Today banner and accent colors are text boxes that expect a code such as `#5865f2`.

New, all picked from visual galleries with a live preview:

- Avatar decorations (frames and animated rings) and profile borders
- Nameplates behind your name in the member list
- Profile effects that play when your card opens
- Name fonts, colors and gradients
- Color pickers, gradient banners, and banner cropping

All artwork is original. Discord's own items are copyrighted and are not copied. Everything is available to everyone by default, and an admin can limit it with the existing perks system.

Limits: names stay readable on every theme, animation stops with Reduce motion and when off screen, and anyone can turn off other people's effects. Sending a message must stay within 6 database statements.

Technical: one new migration (it became 0027).

**You check:** dress up your profile, then look at it from a second account in chat, the member list and the profile card.

## Step 8: GIFs

Built and merged (`overhaul`), tested against a stand-in for KLIPY. Still to do: add a real key under User settings, GIFs.

Yes, a Discord-style GIF picker is possible, with conditions. Tenor's public API was shut down on 30 June 2026.

|                                | KLIPY (recommended)                | GIPHY                            |
| ------------------------------ | ---------------------------------- | -------------------------------- |
| Test key                       | 100 calls an hour                  | 100 calls an hour                |
| Full access                    | By request, described as unlimited | By request, price given by email |
| Price                          | Not published in the docs read     | Not published in the docs read   |
| Ads                            | Optional                           | Not checked                      |
| May our server relay requests? | Only with written approval         | No                               |

Tailscale does not get in the way: GIFs come from the provider over each person's normal internet connection, not through your server. If no provider works out, this step is dropped.

**Privacy consequence:** because relaying is restricted, each person's browser contacts the provider directly. It sees their IP address and search words, and the key is visible to signed-in users.

Work: a picker with trending, search, categories and favorites, GIFs that pause off screen, and the required attribution. It is a module that stays off until an admin adds a key.

**You check:** find and send a GIF in under ten seconds, on desktop and phone.

## Step 9: Voice channels

Recommended engine: **LiveKit**, an open-source media server (Apache 2.0) that you host. Each person sends one stream to the server, which passes it on. Connecting everyone directly to each other needs no server, but gets heavy on each device as the group grows.

**Your setup:** a home server with 16 GB of memory and an NVIDIA 1650, at most about 6 people, all on Tailscale. LiveKit passes streams on and does not use the graphics card.

**Off switch, in three layers:**

1. **Not installed (the default):** voice is an optional part of the compose file. When it is off, no media server runs, no ports open and no voice controls appear.
2. **Instance switch:** an admin can turn voice, camera and screen sharing on or off separately.
3. **Limits:** most people per channel, and most people connected at once.

Work: voice channels showing who is inside, a connected bar that stays while you browse, mute and deafen, speaking rings, device choice and a mic test, per-person volume, push to talk, join and leave sounds, and reconnecting after a network change. New permissions: connect, speak, and mute or move others.

**Risks:**

- **Network.** Tailscale Serve carries the web traffic but not the audio. The host must open a media port on its Tailscale address. This is a new kind of exposure, so the trust model document is updated with it.
- **Access.** The server issues short-lived join passes after checking permissions, and removes people whose access is revoked.
- **Desktop app.** Microphone support depends on each system's built-in web view. A short trial comes first, with Linux the biggest doubt.
- **Phones.** Browsers may cut audio when the screen locks.

Built and merged (`overhaul`). Two browsers on this PC hear each other through LiveKit; six people talking at once used 9 % of one processor core and about 82 MB here. Still to prove on the real server: a call between two devices over Tailscale, a real iPhone, and the desktop app. How to switch it on and off: `docs/voice.md`.

Before building the interface, a one-day trial proves that two devices can talk over your Tailscale network. If it fails, we stop and rethink.

**You check:** a call with at least three people including a phone, then turn voice off and confirm that every trace disappears.

## Step 10: Camera and screen sharing

Done (`step-10-video`). Tested between browsers on one PC. Still to prove on the real server: a shared screen over Tailscale, a real phone, and the desktop app.

Work: camera tiles, screen or window sharing with sound where the browser allows it, a focused view, full screen, pop-out, quality choices, and a viewer list. Video is only sent to people who are watching, and an admin sets the highest quality.

Limits: phone browsers generally cannot share their screen, though they can watch. Sound capture varies by browser and system.

Screen sharing has its own off switch, and is put on hold if it is too heavy for your server. The likely limit is the server's upload speed, not its processor.

Load is measured on your host and written down, so the limits come from real numbers.

**You check:** share a screen to two viewers while chatting, and watch the host's load.

## Step 11: Final pass

Partly done (`step-11-final`): automatic accessibility checks on the screens in dark and light, on desktop and phone, with a keyboard check of a channel; backup and restore scripts with an upgrade guide (`docs/upgrading.md`). Left out for lack of time: repeating the message-sending speed test, refreshing the pictures in `docs/screenshots`, and checking the desktop app.

Every screen on desktop, phone and the desktop app. Keyboard and screen reader checks, a repeat of the message-sending speed test, refreshed screenshots and docs, a changelog entry, and upgrade notes including the database backup.

**You check:** a week of normal use, then decide on a release.

## Decisions needed

| Before step | Question                                                                               | Recommendation                            |
| ----------- | -------------------------------------------------------------------------------------- | ----------------------------------------- |
| 1           | Which phone and browser shows the keyboard bug? Is it installed to the home screen?    | Answered: iPhone, on the home screen      |
| 3           | Which of the two visual directions?                                                    | Answered: B, with an openable member list |
| 8           | Is it fine for GIF searches to go straight from each person's browser to the provider? | Answered: yes                             |
| 9           | What machine hosts Harmony, and how many people would be in a call at once?            | Answered: home server, 16 GB, up to 6     |
| 9           | Does everyone who would join a call use Tailscale?                                     | Answered: yes                             |

## Not included

Selling cosmetics, phone-store apps, recording calls, and calls with people outside your Tailscale network. Any of these can be added as its own step.

## Sources

- GIFs: [KLIPY developers](https://klipy.com/developers), [KLIPY integration rules](https://docs.klipy.com/integration-requirements), [GIPHY API docs](https://developers.giphy.com/docs/api/), [Tenor shutdown report](https://www.shacknews.com/article/149852/google-tenor-api-service-discontinued-twitter-discord-whatsapp-bluesky)
- Voice: [LiveKit ports](https://docs.livekit.io/transport/self-hosting/ports-firewall/), [LiveKit configuration](https://github.com/livekit/livekit/blob/master/config-sample.yaml)
- Design: [Modern Web Guidance](https://github.com/googlechrome/modern-web-guidance), [Stitch skills](https://github.com/google-labs-code/stitch-skills)
