# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

Déjà Vu, a connected guessing game to be played on 2026-12-25, run from the host's MacBook. The whole game is built and has been played twice with real phones, at the host's home and at a friend's, where 36 rounds ran on a poor Wi-Fi. There is no build step. The host asked for a commit at each step of progress. The remote `origin` is `gillescadet/dejavu` on GitHub: push only when the host asks, and never `data/` or `.env`. `README.md` presents the game to visitors, with screenshots of made-up players only.

Node 26 LTS is unpacked in the home folder and is not on the default PATH, so start with the first line:

```sh
export PATH="$HOME/.local/opt/node-v26.15.1-darwin-arm64/bin:$PATH"
npm start                                          # http://localhost:3000 and /tv, or PORT=3001 npm start
npm test                                           # all tests, offline
node --test --test-name-pattern="unknown code"     # one test, by name
```

The host plays with two screens: registration on the MacBook, the TV page on an extended display. Two icons on the Desktop, Déjà Vu Registration and Déjà Vu TV, open them in their own window and start the game if it is not running (`tools/open-page.sh`; its log is `data/game.log`). `tools/install-apps.sh` recreates them. A game started that way does not stop with the window: end it with `pkill -f server/index.js`.

`npm start` runs under `caffeinate`, so the Mac stays awake. Settings are read from `.env` at startup (names and defaults in `server/settings.js`): `ROUNDS`, `ADMIN_NAME`, `VOICE_ID`, durations, models.

`data/` holds guests, scores, selfies, interviews, painted rounds, recorded voice lines, and `game.json` while a game is under way. Do not delete it: real guests may be in there. Tests use their own temporary folder.

Tests must pass `ask`, `paint` and `speak` stubs to `startServer`. Without them, a test that starts a game calls Claude, Codex and ElevenLabs for real.

## Sources of truth

1. "Decisions made after the brief" below. These override the brief.
2. `design/BRIEF.md`, the original spec. Do not reopen what it settles, including the rejected ideas: image transforms (blur, zoom, mosaic) and a "Director" that changes frames in reaction to guesses.
3. `design/screens/*.dc.html`, the visual reference only.

The screens do not run: they load a `support.js` that is not in the repo. `<x-dc>`, `<helmet>`, `<sc-for>`, `{{ }}` and `renderVals()` are design-canvas templating. Port the markup, inline styles, SVG and keyframes; leave the templating behind.

## Decisions made after the brief

- **Five pictures of 15 seconds**, not 80-second rounds: four to guess, worth 100, 80, 60 and 40, then the fifth with the answer (13 seconds, so that the prizes can be read). Keep the durations as settings.
- **Every guess is visible at once** on the TV, as a balloon with its words, and nothing tells whether it is right, on the TV or on the phone. From 12 seconds the wrong balloons pop one by one, oldest first: three seconds are too short to copy an answer. Guessing stays open until 15 seconds. The balloons still flying then are right and the round ends; if there are none, the next picture comes.
- **Several winners per round.** The first right answer wins full points, every other right answer on that picture half, the funniest and the silliest wrong answers of the round a quarter each. The best category counts, and nobody wins two in one round. The AI jury picks the last two (`jury.js`), also when nobody finds the answer.
- **Two rounds per player**, at least 6, fixed when the game starts: one about each guest who answered the questions, the others drawn by category (`categories.js`). `ROUNDS` in `.env` forces a number.
- **Everyone is told what to look for** before each round, as precisely as possible: "It's an animal!", "It's a movie!", "It's a singer or a band!", never just a person or a thing. In every five rounds that are not about a guest, one is an animal, one a place, one a fruit, vegetable or dish, one a movie, and the fifth a famous person or a thing.
- **A round about a player says so**: "It's one of you!", on a red screen with every player's face, and a sign that stays during the whole round. Only who it is stays secret. The TV and the other phones receive exactly the same data whoever it is, and a test checks that.
- **Answers are obvious ones**, known to nine people out of ten. When the table finds them too fast, the paintings get vaguer, never the answer rarer.
- **The rules come first.** Round 1 waits until the host has explained them, the three jokers included; Skip cuts it short.
- **Leaderboard after every round**, and it stays until every connected player has tapped Ready. The host may skip.
- **Christmas theme** for the design: snow, fairy lights, trees, baubles.
- **The admin is Gilles** (`ADMIN_NAME`): Start, Continue, Pause, Skip, End game (to the podium), Reset (to the welcome page, scores at zero) Mute and the choice of voice on their phone, so that nobody has to touch the Mac during the game. The server refuses these from other phones. The TV page on the MacBook has the same buttons as a backup.
- **Names are unique.** Guests can retake their photo and keep their code and score. Deleting a guest requires typing their exact name, checked by the page and by the server.
- **Wrong guesses are free.** Nothing lowers a score.
- **Up to 20 players**, each with their own phone.
- **Interface in English.** Guesses are accepted in French and English.
- **Guests are answers too.** Registration on the MacBook stays selfie, name and QR code. Each guest then answers up to 5 questions on their own phone. The AI leads that conversation, adapting to the replies; it is not a fixed form. Every guest is the answer of exactly one round, spread across the game. This replaces the brief's host-written family facts.
- **A guest's own round.** Their phone tells them privately. They may bluff with free decoy guesses or stay quiet, and cannot win the round. They earn what the first finder left of the 100 points (found at 80, they get 20), and nothing if nobody finds them. They cannot win funniest or silliest. So they want to be hard but not impossible to find. Explain this before they answer the questions, and again when their round starts.
- **A near miss is free**, but uses up that player's guess for the current picture.
- **The two lowest scores get a text hint** on their phones at the start of each round, instead of seeing pictures early. Phones never show the picture.
- **Jokers and twists are confirmed.** The twists are French for the top two, Jackpot, Hurry up, Warm hearts, Comedy night and Generous Santa. Each twist is shown on the TV and announced by the host voice before its round starts.
- **Claude and Codex through their existing OAuth logins on this Mac**, not API keys. Call the official command-line tools; never read or copy their stored tokens. If a login proves too slow or limited, tell the host before falling back to an API key.
- **Host voice from ElevenLabs**, with a Mac voice as backup. The host chooses among ten in the lobby, on their phone or on the TV page, and hears them on the TV; the choice is kept in `data/voice.json` and wins over `VOICE_ID`. The key is `ELEVENLABS_API_KEY` in `.env`. Player first names are part of the spoken lines, so they reach ElevenLabs.
- **No painting before the party.** Rounds are painted live, as in the brief. The game may wait for the next round to be ready, as long as the TV gives lively feedback meanwhile. Never show a frozen screen or a bare spinner, and never hint at the answer.

## Architecture

One Node server on the MacBook is the only authority on game state, timer, scores and API keys. Three kinds of browser client talk to it, with live updates over WebSocket:

| Client | Opened at | Screens |
|---|---|---|
| Laptop | `localhost` (required for the camera) | Register |
| TV | a window on the same MacBook, by HDMI or AirPlay | Main, Win, Leaderboard |
| Phones | the Mac's LAN address, from a personal QR code | guest questions, PhoneGuess |

The AI jobs run server-side, each with its model as a setting: `writer.js`, `judge.js`, `jury.js`, `host.js`, `interviewer.js` (all through `claude.js`) and `painter.js` (Codex). `game.js` holds the rules and knows nothing about AI or sockets: it emits `change` (redraw), `moment` (for the host voice) and `progress` (what to save). `hub.js` turns `change` into snapshots, `tvView()` for screens and `phoneView(id)` for each phone. Check current API docs before coding against any model named in the brief.

**Round pipeline** (`#fill` in `game.js`, then `supply.js`). Round N is requested once the result of round N-2 is known and the painter is free, so its difficulty follows recent results. Its five pictures are painted in parallel, and it may start once its first two are ready. A finished round is saved in `data/rounds/`; those about guests are never reused. A saved round steps in when the AI fails or takes more than 150 s, and the guest it displaced is still owed a round. Unseen saved rounds come first, then those seen longest ago (`seen` in `round.json`). The admin's phone, and no other, says that saved rounds are filling in and how many unseen ones are left.

**After a crash or restart**, the lobby offers "Continue from round N": scores, jokers and played guests are kept, and the interrupted round is lost.

**One picture** (`#show`, `#popOldest`, `#endFrame`, `#conclude` in `game.js`). A single timer runs the game; `tail` and `total` let several steps share one countdown on screen. A picture ends once every verdict is in, after 4 s at most. Verdicts reach the phones only when their balloon pops, and points are given only then or at the reveal, because a changed score would tell too.

**Phones on a bad network** (`shared/live.js`, `hub.js`). Every message carries a key and the server confirms it. Without an answer in 3 s the phone reconnects and sends it again, the server ignores a key it already has, and after 10 s the words go back in the box. A phone counts as gone after 15 to 20 s of silence. `data/game.log` says when each phone left and came back, and whether it was locked or lost the network. A server older than this pairs badly with the pages, so restart it after an update.

**Guesses that must not fly.** A decoy, or a guess by someone who must speak French, waits for the judge before it is shown: it may name the answer without counting as right. A guess the judge could not read is taken off the TV without popping, since popping would say it is wrong. In these cases the player may guess again.

**Host voice.** While a round is played the host is not told the answer, so it cannot leak it. Every miss gives the same `moment`, so near misses stay private.

**Measured on 2026-12-24 through the OAuth logins:**

- Painting: one picture took 31 s, five at once 36 s in total, 1536×1024, no rate-limit error. Called as `codex exec --ephemeral --ignore-user-config --skip-git-repo-check --sandbox workspace-write -C <dir>`, asking for one use of the built-in image tool and a copy to `frame.png`.
- Judging: about 1.2 s a guess with `claude -p --model claude-haiku-5-5 --system-prompt … --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands --no-session-persistence`. It called "bread" wrong instead of warm, so the prompt must define a near miss.
- Clue writing: 14 to 19 s with Opus. With painting, a round takes 55 to 95 s; one picture takes 30 to 75 s. The table waits 50 to 65 s for the first round (the host explains the rules meanwhile), then usually less than 10 s, and once 38 s.
- Eleven live rounds (about 57 pictures) in one day gave no rate-limit error. The jury answers in 1.4 to 3.6 s.
- The host speaks about 500 characters a round through ElevenLabs. The key cannot read its remaining quota.
- A model asked for one verdict sometimes replies "wrong" without the number. `judge.js` accepts that.

## Consequences of the design that are easy to miss

- **The answer must not leak.** Until the reveal, clients must not receive it in any form: payloads, image URLs or file names, alt text. The one exception is the guest who is the answer.
- **Near misses are private.** "You're warm!" goes to that player's phone only, once their balloon has popped; the TV event must look the same as any wrong guess. The same goes for decoy guesses.
- **Judging is asynchronous.** Rank guesses and set their value by when the server received them, not by when the judge replied. Otherwise a slow reply changes who wins or what the win is worth.
- **Identity lives in the QR link.** The Mac's address can change, and browser storage is tied to the address, so a phone must be able to recover its player from the link alone. A phone tries the known address first, then the Mac's `.local` name; that name can hang, so it must never come first.
- **Phones use plain HTTP on a LAN address**, which is not a secure context: no camera, no Wake Lock, no `crypto.randomUUID`. A tiny silent video keeps their screen on instead (`shared/awake.js`). It must be neither muted nor looped, or Safari lets the screen lock. Still expect phones to sleep and reconnect mid-round.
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

- How often twists occur (`TWIST_EVERY`, default every second round).
