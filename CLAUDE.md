# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

Déjà Vu, a connected guessing game to be played on 2026-12-25, run from the host's MacBook. The whole game is built and has been rehearsed with bots, with live AI, painting and voice. It has not yet been played with real phones. There is no build step and no git repository.

Node 26 LTS is unpacked in the home folder and is not on the default PATH, so start with the first line:

```sh
export PATH="$HOME/.local/opt/node-v26.15.1-darwin-arm64/bin:$PATH"
npm start                                          # http://localhost:3000 and /tv, or PORT=3001 npm start
npm test                                           # all tests, offline
node --test --test-name-pattern="unknown code"     # one test, by name
```

`npm start` runs under `caffeinate`, so the Mac stays awake. Settings are read from `.env` at startup (names and defaults in `server/settings.js`): `ROUNDS`, `ADMIN_NAME`, `VOICE_ID`, durations, models.

`data/` holds guests, scores, selfies, interviews, painted rounds, recorded voice lines, and `game.json` while a game is under way. Do not delete it: real guests may be in there. Tests use their own temporary folder.

Tests must pass `ask`, `paint` and `speak` stubs to `startServer`. Without them, a test that starts a game calls Claude, Codex and ElevenLabs for real.

## Sources of truth

1. "Decisions made after the brief" below. These override the brief.
2. `design/BRIEF.md`, the original spec. Do not reopen what it settles, including the rejected ideas: image transforms (blur, zoom, mosaic) and a "Director" that changes frames in reaction to guesses.
3. `design/screens/*.dc.html`, the visual reference only.

The screens do not run: they load a `support.js` that is not in the repo. `<x-dc>`, `<helmet>`, `<sc-for>`, `{{ }}` and `renderVals()` are design-canvas templating. Port the markup, inline styles, SVG and keyframes; leave the templating behind.

## Decisions made after the brief

- **50-second rounds with five pictures**, not 80 seconds. Read as 10 seconds per picture: four guessable ones worth 100, 80, 60 and 40, then the reveal. Keep the durations as settings.
- **30 rounds** (`ROUNDS` in `.env`; the code's default stays 10).
- **Leaderboard after every round**, and it stays until every connected player has tapped Ready. The host may skip.
- **Christmas theme** for the design: snow, fairy lights, trees, baubles.
- **The admin is Gilles** (`ADMIN_NAME`): Start, Continue, Pause, Skip, End game and Mute on their phone. The server refuses these from other phones. The TV page on the MacBook has the same buttons as a backup.
- **Names are unique.** Guests can retake their photo and keep their code and score. Deleting a guest requires typing their exact name, checked by the page and by the server.
- **Scores never go below zero.** A wrong guess, at 10 points, is the only thing that lowers a score, apart from the Robin Hood twist, which takes 20 points from the leader (added by Claude; the host has not confirmed it).
- **Up to 20 players**, each with their own phone.
- **Interface in English.** Guesses are accepted in French and English.
- **Guests are answers too.** Registration on the MacBook stays selfie, name and QR code. Each guest then answers up to 5 questions on their own phone. The AI leads that conversation, adapting to the replies; it is not a fixed form. Every guest is the answer of exactly one round, spread across the game. This replaces the brief's host-written family facts.
- **A guest's own round.** Their phone tells them privately. They may bluff with free decoy guesses or stay quiet, and cannot win the round. They earn what the winner left of the 100 points (found at 80, they get 20), and nothing if nobody finds them. So they want to be hard but not impossible to find. Explain this before they answer the questions, and again when their round starts.
- **A near miss is free**, but uses up that player's guess for the current picture.
- **The two lowest scores get a text hint** on their phones at the start of each round, instead of seeing pictures early. Phones never show the picture.
- **Jokers and twists are confirmed.** Each twist is shown on the TV and announced by the host voice before its round starts.
- **Claude and Codex through their existing OAuth logins on this Mac**, not API keys. Call the official command-line tools; never read or copy their stored tokens. If a login proves too slow or limited, tell the host before falling back to an API key.
- **Host voice from ElevenLabs**, with a Mac voice as backup. The key is `ELEVENLABS_API_KEY` in `.env`. The host picks the voice by ear from an audition of several reading the same lines. Player first names are part of those lines, so they reach ElevenLabs.
- **No painting before the party.** Rounds are painted live, as in the brief. The game may wait for the next round to be ready, as long as the TV gives lively feedback meanwhile. Never show a frozen screen or a bare spinner, and never hint at the answer.

## Architecture

One Node server on the MacBook is the only authority on game state, timer, scores and API keys. Three kinds of browser client talk to it, with live updates over WebSocket:

| Client | Opened at | Screens |
|---|---|---|
| Laptop | `localhost` (required for the camera) | Register |
| TV | a window on the same MacBook, by HDMI or AirPlay | Main, Win, Leaderboard |
| Phones | the Mac's LAN address, from a personal QR code | guest questions, PhoneGuess |

The AI jobs run server-side, each with its model as a setting: `writer.js`, `judge.js`, `host.js`, `interviewer.js` (all through `claude.js`) and `painter.js` (Codex). `game.js` holds the rules and knows nothing about AI or sockets: it emits `change` (redraw), `moment` (for the host voice) and `progress` (what to save). `hub.js` turns `change` into snapshots, `tvView()` for screens and `phoneView(id)` for each phone. Check current API docs before coding against any model named in the brief.

**Round pipeline** (`#fill` in `game.js`, then `supply.js`). Round N is requested once the result of round N-2 is known and the painter is free, so its difficulty follows recent results. Its five pictures are painted in parallel, and it may start once its first two are ready. A finished round is saved in `data/rounds/`; those about guests are never reused. A saved round steps in when the AI fails or takes more than 150 s, and the guest it displaced is still owed a round.

**After a crash or restart**, the lobby offers "Continue from round N": scores, jokers and played guests are kept, and the interrupted round is lost.

**Host voice.** While a round is played the host is not told the answer, so it cannot leak it. Every miss gives the same `moment`, so near misses stay private.

**Measured on 2026-12-24 through the OAuth logins:**

- Painting: one picture took 31 s, five at once 36 s in total, 1536×1024, no rate-limit error. Called as `codex exec --ephemeral --ignore-user-config --skip-git-repo-check --sandbox workspace-write -C <dir>`, asking for one use of the built-in image tool and a copy to `frame.png`.
- Judging: about 1.2 s a guess with `claude -p --model claude-haiku-5-5 --system-prompt … --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands --no-session-persistence`. It called "bread" wrong instead of warm, so the prompt must define a near miss.
- Clue writing: 14 to 19 s with Opus. With painting, a round takes 55 to 95 s. In five rounds in a row the table waited 60 s for the first (the host explains the rules meanwhile) and at most 9 s between rounds.
- Nine live rounds (about 45 pictures) in one day gave no rate-limit error.
- The host speaks about 500 characters a round through ElevenLabs. The key cannot read its remaining quota.
- A model asked for one verdict sometimes replies "wrong" without the number. `judge.js` accepts that.

## Consequences of the design that are easy to miss

- **The answer must not leak.** Until the reveal, clients must not receive it in any form: payloads, image URLs or file names, alt text. The one exception is the guest who is the answer.
- **Near misses are private.** "You're warm!" goes to that player's phone only; the TV event must look the same as any wrong guess. The same goes for decoy guesses.
- **Judging is asynchronous.** Rank guesses and set their value by when the server received them, not by when the judge replied. Otherwise a slow reply changes who wins or what the win is worth.
- **Identity lives in the QR link.** The Mac's address can change, and browser storage is tied to the address, so a phone must be able to recover its player from the link alone. A phone tries the known address first, then the Mac's `.local` name; that name can hang, so it must never come first.
- **Phones use plain HTTP on a LAN address**, which is not a secure context: no camera, no Wake Lock, no `crypto.randomUUID`. Expect phones to sleep and reconnect mid-round.
- **Selfies stay on the MacBook** and never go to a model. People are painted through their world, never as a likeness; a real photo appears only at the reveal.

## Visual system

Fonts and the six main colours are in the brief. The screens add:

- Background per moment: Register Christmas red, Main and phone spruce, round intro lemon, Win pink, nobody and waiting night blue, Leaderboard ice, podium red.
- Text on colour: `#3B1700` on tangerine and lemon, `#3A0B22` on pink, `#0B2C3D` on ice, white on spruce. Cream is `#FFF6DD`; lighter spruces are `#1D6A61` (tracks) and `#0F574F` (background circles).
- White text on red uses `#C4213C`, not cranberry `#E0314B`.
- Timer ring: one rounded-rect path with `pathLength="100"`, four 22-unit segments with 3-unit gaps, in frame order lemon, tangerine, pink, ice. Each drains from its start.
- Faces are one parametric SVG (hair back, hair front, hair colour, skin, disc colour). It can serve as the drawn avatar for guests who decline a selfie.
- Animations switch off under `prefers-reduced-motion`.
- Laptop and TV pages are a 1280×720 stage scaled to the display (`shared/stage.js`). All layouts are checked with 20 players.

## Still open

Ask the host rather than guessing:

- Whether one of each joker per player is enough for 30 rounds.
- The host voice. An audition of ten voices was sent; George is the default until the host picks.
- How often twists occur (`TWIST_EVERY`, default every second round).
