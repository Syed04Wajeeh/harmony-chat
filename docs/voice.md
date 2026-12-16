# Voice channels

Voice channels are rooms people click into and talk. They can also turn on their camera or share
their screen there. Sound and pictures go through
[LiveKit](https://github.com/livekit/livekit), a media server that runs as one extra container next
to Harmony. It is optional. Without it there is no container, no open port, no voice button and no
voice code in anyone's browser.

- [Turn it on](#turn-it-on)
- [Turn it off](#turn-it-off)
- [Limits](#limits)
- [Using it](#using-it)
- [Camera and screen sharing](#camera-and-screen-sharing)
- [How the sound travels](#how-the-sound-travels)
- [When it does not work](#when-it-does-not-work)
- [What it costs](#what-it-costs)
- [How it is built](#how-it-is-built)
- [Development and tests](#development-and-tests)

## Turn it on

On the server, in Harmony's folder, with Tailscale running:

```sh
scripts/voice.sh on
scripts/deploy.sh
```

The first command writes three lines to `.env`: the server's Tailscale address, a random secret that
Harmony and LiveKit share, and `COMPOSE_PROFILES=voice`. The second starts LiveKit and restarts
Harmony with the new settings. Back up Postgres before the first deploy of a version with voice, as
for every version with a migration.

Then open Harmony, choose a server, and create a channel with the kind **Voice**.

If your tailnet has its own access rules (ACLs or grants) instead of the default that lets every
device reach every other, they must let your people's devices reach the server on **UDP port 7882**
in addition to the HTTPS port. `VOICE_PORT` in `.env` changes the number.

Nothing needs to be opened on the router. The port is bound to the Tailscale address only, so it is
not reachable from the local network or the internet.

When you update from a version with voice but without video, `scripts/deploy.sh` recreates the
LiveKit container, because its list of allowed codecs has the video ones now. A call that is running
at that moment reconnects. nginx needs no change.

## Turn it off

There are three ways, from quick to complete:

| What                  | How                                                        | Effect                                                                                                                 |
| --------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Switch off in the app | Settings, **Voice channels**, the switch (instance admins) | At once for everyone: calls end, the voice channels and every control disappear. Channels come back when you switch on |
| Remove it             | `scripts/voice.sh off`, then `scripts/deploy.sh`           | The container and the port are gone too. The secret stays in `.env` for next time                                      |
| Never install it      | Do nothing                                                 | This is the default                                                                                                    |

With voice off, `GET /api/voice` says so and every other voice endpoint answers `404 voice_off`.
`scripts/voice.sh status` prints what `.env` says.

Cameras and screen sharing each have a switch of their own on the same page. Turning one off ends what
is running of that kind at once and removes its button; the calls go on.

## Limits

Settings, **Voice channels** has the **highest quality of shared screens**: Lighter (720p), Sharp
(1080p, the default) or Best (1440p for text, 1080p at 60 pictures a second for moving pictures).
People choose up to that. A share that is running gets smaller when you lower it. Cameras send 720p at
most. Harmony's own app keeps to these sizes; the media server does not check them
([trust model](security/trust-model.md#voice-channels)).

The page also has two limits on people: people in one channel (2 to 50, default 10) and
people in calls on the whole server (2 to 200, default 20). Lowering one does not throw anybody out;
it applies to the next person who joins. Each person can be in one call at a time.

The container is limited to 2 CPU cores and 512 MB of memory in `docker-compose.yml`.

## Using it

- **Join** by clicking the channel. The browser asks for the microphone the first time. A card above
  your name shows the call while you browse elsewhere, with Mute, Deafen and Leave. On a phone it is a
  strip that stays on screen.
- **A ring** around a picture means that person is talking. It is shown for the channel you are in;
  for other channels the list shows who is inside and who is muted.
- **Click a person** to set how loud they are for you. This is kept per device.
- **Two devices.** You are in a call on one device or tab at a time. Joining on a second one moves the
  call there, and the first one says so and offers to come back.
- **Switching** to another voice channel is one click. If the other one is full you stay where you are.
- **Lost connection.** The app shows that it is reconnecting and keeps trying for 2 minutes, then ends
  the call and says why. It does not try longer so a laptop that wakes up the next day does not walk
  back into a call with an open microphone.
  For the others, someone who closes the tab is gone at once; someone whose device simply vanishes stays
  in the list until LiveKit gives up on them, which took 20 seconds in a test.
- **Push to talk** is in Settings, Voice ("Hold to talk"). The default key is the right Ctrl key
  (right Option on a Mac). It works while the Harmony window is in front; a web page cannot see keys
  pressed in other programs.
- **Phones.** The screen is kept on during a call, because some phones stop the microphone when they
  lock. The setting "Keep the screen on during a call" turns that off.
- **Moderators** (permission `moderate_voice`) can mute someone for everyone, move them, or take them
  out. The mute holds in the whole server until somebody lifts it. They can also turn off someone's
  camera and shared screen; that person can turn them on again. The voice permissions are in
  [permissions](permissions.md#permission-keys).

Voice channels hold no messages.

## Camera and screen sharing

- **Camera.** The Camera button first shows the picture to you alone, with a choice of camera; the
  others see it after **Turn on**. The preview can be switched off. Phones have a button that changes
  between the front and the back camera. You see yourself mirrored, the others see you the right way
  round.
- **Share your screen** asks what you are showing, then opens the browser's own window where you pick
  the screen, a window or a tab. **Clear text** keeps small letters sharp and lets movement stutter
  when the connection or the computer is too slow; **Smooth video** does the opposite. Both can be
  changed while you share. Closing the picker does nothing. The browser's own "Stop sharing" button
  works as well as Harmony's.
- **Watching.** A shared screen appears as a card with **Live** on it, in the channel and next to the
  person's name in the channel list. Nothing of it is sent to you until you press **Watch**. The eye on
  the picture says how many are watching; press it for their names.
- **Large, full screen, small window.** Press a picture to make it large. The buttons on it fade when
  you do nothing; move the mouse or tap to bring them back. Where the browser can do it there is
  also a small window that stays in front of other programs. When you go to another channel of
  Harmony, what you were watching goes on in a small player.
- **Save data** (on the picture, under the gear, and in Settings, Voice and camera) receives the small
  version of everything.
- **Switching channels** stops your camera and your shared screen, because they were meant for the
  people in the first one. A lost connection does not: both go on when it is back.

**Sound with a shared screen** depends on the browser of the person who shares, and Harmony says
before and after picking what will happen:

| What you share   | Chrome, Edge on a computer                                                                  | Firefox, Safari |
| ---------------- | ------------------------------------------------------------------------------------------- | --------------- |
| A browser tab    | With sound                                                                                  | Picture only    |
| A window         | Only in versions that can leave the call's own sound out, and where the system allows it    | Picture only    |
| The whole screen | The same. Otherwise the others would hear themselves, so Harmony does not ask for the sound | Picture only    |

Harmony asks the browser what it can do instead of looking at its name, so the table can become
outdated without Harmony being wrong. Only Chromium was tried here, with a generated picture and
sound; the rest comes from the browsers' documentation. Films from streaming services usually show
as black, because the service forbids capturing them.

**Phones** can watch and use their cameras. Their browsers have no function for sharing the screen, so
the button is missing there and the settings say why. On an iPhone, full screen fills the app but
not the area of the clock, because Safari gives a web page no more. Not tried on a real iPhone.

## How the sound travels

```
browser ── wss ──> Tailscale Serve ──> nginx /livekit/rtc ──> livekit:7880     (setting up the call)
browser ── UDP ──> 100.x.y.z:7882 ──────────────────────────> livekit          (the sound and pictures)
```

Tailscale Serve carries HTTP and TCP, not UDP, so the sound cannot take the same way as the rest of
Harmony. It goes straight over the tailnet to one UDP port. Everyone in a call sends their sound once
to the server and receives the others from there; devices do not connect to each other. Pictures go
the same way, through the same port.

There is no relay (TURN), no fallback over TCP and no STUN server. On a tailnet every device already
has a direct address for the server, and Tailscale's own relays take over when two devices cannot
reach each other. Who can reach what is in the
[trust model](security/trust-model.md#voice-channels).

## When it does not work

| What people see                                     | Likely reason                                                                                                                                          |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "Could not reach the voice server"                  | UDP 7882 does not get through: Tailscale is off on that device, ACLs do not allow it, or a firewall on the server blocks it on the Tailscale interface |
| "The voice server is not answering"                 | The LiveKit container is not running: `docker compose ps livekit`, `docker compose logs livekit`. Settings, Voice channels shows the same to admins    |
| "Your microphone is blocked"                        | The browser or the system refused it. The message says where to allow it. People can stay and listen                                                   |
| "Your camera is blocked"                            | As with the microphone. "Another app is using your camera": close the other program; on Windows only one can have it at a time                         |
| "Your screen could not be shared. Allow…"           | macOS asks for **Screen Recording** in its privacy settings, for the browser; it has to be restarted after that                                        |
| "Slow connection. The picture comes back by itself" | The viewer's connection cannot carry the picture. The sound goes on meanwhile. "Save data" helps                                                       |
| "You are sharing without sound"                     | See the table [above](#camera-and-screen-sharing). Share a tab and leave the switch for sound in the browser's window on                               |
| Voice is missing after the server restarted         | Docker started before Tailscale had its address, so the port could not be bound. Run `docker compose up -d` again. I have not tested a reboot          |
| The server's Tailscale address changed              | Delete the `VOICE_ADDRESS` line from `.env`, run `scripts/voice.sh on` and `scripts/deploy.sh`                                                         |
| The microphone does not work with a plain address   | Browsers allow it on `https://` pages and on `localhost` only                                                                                          |

The desktop app shows the same web page in the system's own web view, so the microphone, the camera
and screen sharing depend on the system. The button for sharing is missing where the web view has no
function for it. None of this was tried in a built app; it comes from reading the source of wry, the web
view library Tauri uses:

- **Windows**: WebView2 should ask for the microphone and the camera like a browser does.
- **macOS**: the app needs texts that explain why it wants the microphone and the camera; they are in
  `apps/desktop/src-tauri/Info.plist`. They take effect with the next desktop release.
- **Linux**: wry does not switch on calls in WebKitGTK, so voice most likely does not work there. The
  app then says to open Harmony in the browser.

## What it costs

Measured on 2026-12-13 with six people in one channel. The figures are for the LiveKit container
alone, from its cgroup and network counters.

| State                                | Measured for | CPU, share of one core | Memory | Into the server | Out of the server |
| ------------------------------------ | ------------ | ---------------------- | ------ | --------------- | ----------------- |
| Running, nobody connected            | 36 s         | 1.0 %                  | 82 MiB | 35 kbit/s       | 65 kbit/s         |
| Six people, all talking all the time | 70 s         | 8.7 %                  | 82 MiB | 635 kbit/s      | 3,053 kbit/s      |
| Six people, one talking, five muted  | 72 s         | 3.2 %                  | 82 MiB | 155 kbit/s      | 646 kbit/s        |
| Six people, all muted                | 38 s         | 2.0 %                  | 87 MiB | 59 kbit/s       | 164 kbit/s        |

That is about 106 kbit/s up and 510 kbit/s down for each person in the worst case of six people
talking at once. Conditions: LiveKit v1.14.0 in Docker inside WSL 2 on a desktop PC (Intel Core Ultra 5
250KF Plus, 18 threads, 15 GB given to WSL); six Chromium pages in one browser on the same PC; generated
speech as the microphone; Opus at 32 kbit/s with redundancy (RED) and silence suppression (DTX). The
app asked LiveKit who is connected every 500 ms instead of every 15 s, and that is part of every
row. Memory is the highest value seen. A weaker server will show a higher CPU share; it was
not measured on one, nor over Tailscale, whose own encryption costs CPU that is not in the table.

**With pictures**, measured on the same day and PC in the same way, again with six people in one
channel, one talking and five muted:

| State                                            | Measured for | CPU, share of one core | Memory  | Into the server | Out of the server |
| ------------------------------------------------ | ------------ | ---------------------- | ------- | --------------- | ----------------- |
| No video                                         | 40 s         | 4.0 %                  | 66 MiB  | 0.2 Mbit/s      | 0.6 Mbit/s        |
| One shares a 1080p screen, nobody watches        | 40 s         | 3.5 %                  | 74 MiB  | 0.2 Mbit/s      | 0.7 Mbit/s        |
| The same, one watches                            | 40 s         | 5.6 %                  | 75 MiB  | 6.6 Mbit/s      | 6.5 Mbit/s        |
| The same, five watch                             | 60 s         | 9.6 %                  | 76 MiB  | 7.3 Mbit/s      | 32.6 Mbit/s       |
| The same, five watch, and all six cameras are on | 60 s         | 13.9 %                 | 98 MiB  | 10.2 Mbit/s     | 38.1 Mbit/s       |
| Six cameras, no shared screen                    | 60 s         | 9.8 %                  | 101 MiB | 3.5 Mbit/s      | 12.4 Mbit/s       |

So a share costs the server nothing while nobody watches, and each viewer adds about 6 Mbit/s of
upload. The container never ran into its limit of 2 cores, and 512 MB was enough. LiveKit only passes
pictures on and does not compute them, so a graphics card in the server is of no use; the work is on
the devices that send and watch.

Conditions: LiveKit v1.14.0 with the container limits from `docker-compose.yml`; six pages of
Chromium 156 without a window, 1600 by 900, all on that PC. The screen was a generated picture of
1920 by 1080 with noise moving behind scrolling text, shared as "Smooth video" with 1080p. Noise cannot
be compressed, so it reached the limit of 6 Mbit/s, at 10 to 17 pictures a second; a real film or game
needs less for 30, and a resting document very little. The cameras were Chromium's test picture, at 640 by
360 or smaller, as that was the size of the tiles, with about 20 pictures a second. "Nobody watches" was
measured from 15 s after the start, because LiveKit waits about 10 s before it tells the sender to
stop. I did not measure how much the sending and watching devices have to do, a share at 1440p or with 60
pictures a second, or several shares at once.

## How it is built

| Part              | Where                                                                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schemas, settings | [`packages/shared/src/voice.ts`](../packages/shared/src/voice.ts)                                                                                                                       |
| Server            | [`apps/server/src/voice/`](../apps/server/src/voice/service.ts): `service.ts` (rules), `seats.ts` (Redis), `media.ts` (the only file that talks to LiveKit), `settings.ts`, `routes.ts` |
| Web               | [`apps/web/src/store/voice.ts`](../apps/web/src/store/voice.ts) (who is where), [`apps/web/src/voice/`](../apps/web/src/voice/call.ts) (the call and the screens)                       |
| Endpoints, frames | [protocol](api/protocol.md#voice)                                                                                                                                                       |

**Who is in which channel.** LiveKit knows who is connected. Redis holds a seat per person, which is
what both app instances and every client see. `VoiceService.reconcile()` compares the two with the
current permissions and repairs the difference: it removes seats of people who are gone, connections
of people who may not be there, and wrong speaking rights. It runs after each LiveKit webhook, after
each permission, role, member or channel change, and every 15 seconds (`VOICE_SWEEP_MS`). So a lost
webhook, a crashed instance or an emptied Redis corrects itself. When LiveKit has not answered for
two rounds, the seats are cleared, because the calls it held are gone.

**Joining.** The app checks rights and limits and claims the seat in one Redis script, so two people
cannot take the last place. The seat is provisional for 30 seconds until LiveKit confirms the
connection. Then the client gets a pass that is valid for 60 seconds; see the
[trust model](security/trust-model.md#voice-channels). After a lost connection the client asks for a
new pass, so the rights are checked again.

**Updates** carry the whole member list of a channel and a number that only grows, so a late or
repeated one cannot bring back an old state.

**In the browser** the main bundle holds the small store only. The voice screens and their CSS load
when `GET /api/voice` says voice is on, and LiveKit's client library on the first join.

**What someone may send** is decided in `VoiceService.rights` and turned into LiveKit's list of sources
in `media.ts`: microphone, camera, screen, and the sound of the screen. It is in the pass and is
compared again by `reconcile()`, so an admin's switch or a lost permission makes LiveKit take the
running picture out. When a moderator stops someone's video, the right goes away for a moment and
comes back with the comparison that follows.

**Who receives what.** The client subscribes to nothing by itself (`autoSubscribe: false`).
`engine.setViewing` says which people's shared screens are open and which `<video>` elements are on the
page, and the engine asks for exactly that: cameras that are shown, screens that are watched, always
the microphones. LiveKit's adaptive stream then asks for the size a picture is shown in and pauses what
is out of sight; dynacast tells senders to stop encoding sizes nobody receives. Everything is sent as VP8
in two sizes for a screen and up to three for a camera, because every browser can send and show VP8.

**What is being captured** belongs to `VideoControl` in `video.ts` and not to the connection. So a new
connection sends the same screen again without asking the person. Sizes, bitrates and what gives
way first are in `quality.ts`; where the tiles go is the pure function in `layout.ts`.

## Development and tests

```sh
docker compose -f compose.dev.yml --profile voice up -d --wait
```

This starts LiveKit with a fixed development key on `127.0.0.1:17880` (UDP 17882). Give the server
`VOICE=voice`, `LIVEKIT_URL=http://127.0.0.1:17880` and
`LIVEKIT_API_SECRET=development-only-development-only`, and Vite
`VITE_LIVEKIT_TARGET=http://127.0.0.1:17880`. When Docker runs inside WSL, set `VOICE_ADDRESS` to
WSL's address (`hostname -I`) for the compose command, as UDP is not forwarded from Windows. There is
no webhook in this setup; set `VOICE_SWEEP_MS=500` so changes are still noticed quickly.

- `apps/server/tests/integration/voice.test.ts` starts a real LiveKit container with Testcontainers
  and covers passes, limits, removal, moderation, the sources of camera and screen, webhooks, two
  instances and recovery.
- `apps/web/e2e/voice.spec.ts` and `voice.mobile.spec.ts` run Chromium with a generated voice as the
  microphone and check that sound arrives. They need `E2E_LIVEKIT_URL=http://127.0.0.1:17880` and are
  skipped without it; a test that nothing of voice is left when it is off runs either way.

- `apps/web/e2e/video.spec.ts` and `video.mobile.spec.ts` do the same with Chromium's test picture as
  camera and window. They count the bytes on the wire: none for someone who does not watch, and almost
  none from a sender without viewers. They also cover the small window, full screen, the admin's
  switch in the middle of a share, a lost connection, and a phone without the function for sharing.

These run on one machine. They show that the parts work together, not that a particular tailnet lets
the UDP port through.
