# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

Déjà Vu, a connected party game with AI paintings, run from the host's MacBook. The Christmas edition was played twice with real phones, at the host's home and at a friend's, where 18 people played 36 rounds on a poor Wi-Fi. This is the second edition, for New Year's Eve: to be played on 2026-12-31, early in the evening, by about 8 people. It adds seven kinds of rounds, a 3D galaxy on the TV and a fake midnight. There is no build step. The host asked for a commit at each step of progress. The remote `origin` is `gillescadet/dejavu` on GitHub: push only when the host asks, and never `data/` or `.env`. `README.md` presents the game to visitors, with screenshots of made-up players only.

Node 26 LTS is unpacked in the home folder and is not on the default PATH, so start with the first line:

```sh
export PATH="$HOME/.local/opt/node-v26.15.1-darwin-arm64/bin:$PATH"
npm start                                          # http://localhost:3000 and /tv, or PORT=3001 npm start
npm test                                           # all tests, offline
node --test --test-name-pattern="unknown code"     # one test, by name
```

The host plays with two screens: registration on the MacBook, the TV page on an extended display. Two icons on the Desktop, Déjà Vu Registration and Déjà Vu TV, open them in their own window and start the game if it is not running (`tools/open-page.sh`; its log is `data/game.log`). `tools/install-apps.sh` recreates them. A game started that way does not stop with the window: end it with `pkill -f server/index.js`.

`npm start` runs under `caffeinate`, so the Mac stays awake. Settings are read from `.env` at startup (names and defaults in `server/settings.js`): `THEME` (`newyear` or `christmas`), `ROUNDS`, `ADMIN_NAME`, `VOICE_ID`, durations, models.

`data/` holds guests, scores, selfies, interviews, painted rounds, recorded voice lines, `results.jsonl` (one line per round played: who guessed what, and when), and `game.json` while a game is under way. Do not delete it: real guests may be in there. Tests use their own temporary folder.

Tests must pass `ask`, `paint` and `speak` stubs to `startServer`. Without them, a test that starts a game calls Claude, Codex and ElevenLabs for real.

## Sources of truth

1. "Kinds of rounds" and "Decisions made after the brief" below. These override the brief.
2. `design/BRIEF.md`, the original spec. Do not reopen what it settles, including the rejected ideas: image transforms (blur, zoom, mosaic) and a "Director" that changes frames in reaction to guesses.
3. `design/screens/*.dc.html`, the visual reference only.

The screens do not run: they load a `support.js` that is not in the repo. `<x-dc>`, `<helmet>`, `<sc-for>`, `{{ }}` and `renderVals()` are design-canvas templating. Port the markup, inline styles, SVG and keyframes; leave the templating behind.

## Kinds of rounds

`public/shared/kinds.js` describes each kind for the server, the TV and the phones: name, icon, colour, first explanation, and what each joker does there. `server/plan.js` draws the order when the game starts. For 8 players: 24 rounds, always opening with pictures and closing with the race.

| Kind | Rounds | How it is played |
|---|---|---|
| `pictures` | 6 | Four paintings to guess from, then the answer. Movies, places, brands, famous people, animals, and the puzzles of the first edition |
| `number` | 4 | The same, but every painting is a clue to one number, the hardest first |
| `pick` | 4 | The same, with an answer chosen in secret by one player |
| `vote` | 4 | "Who said that?": one painting, one quote, four names |
| `fight` | 3 | Two players duel on their phones, best of three; the others bet |
| `pin` | 2 | Tap a place on a world map; the closest wins |
| `race` | 1 | Rockets cross a 3D map: two-choice questions, and a boost to tap |

The first three are typed rounds and live in `game.js`. The others are classes in `server/plays/` that get a small `table` of functions (`after`, `moment`, `changed`, `win`, `finish`…). A play that changes its step must call `changed()`, or the screens never hear of it.

- **Multiple choice on hard subjects** (`HARD` in `categories.js`): if nobody has the answer after two pictures, the third comes with four answers on the phones. Everyone right wins 50.
- **Famous people are painted through their world and their objects, never their face. Brands never show their logo.**
- **Numbers.** Half are exact (`count`), and half accept a close value (`numbers.js`): 5 years since 1900, 25 before, 5 degrees, 10% for measures. The margin is told before the first painting, and up to twice the margin is a near miss. If nobody finds it, the closest wins 40. Clues rest on facts everyone knows, never on counting things in a painting. A second AI call checks every fact before anything is painted. The host has seen 7, 8 and 102 as examples: they are never used.
- **Your pick.** The player is asked a few rounds ahead, on their phone only, and has 45 seconds more once the painter is free. They win 20 points for each finder, 100 at most, cannot play a joker for that round nor be sabotaged. What they type is an answer, never an instruction to the AI. If nothing comes, the AI chooses and it becomes a normal round.
- **"Who said that?"** is played with the four most interesting answers only, from four different people, chosen by the AI. Nobody is told who, not even the host. Everyone else gets a "Your pick" instead, and picks come after the last vote so that the order gives nothing away.
- **Fights** measure reflexes on the phone itself, so the network does not decide who wins.
- **The race** ends five seconds after the third arrival, or after 75 seconds. Its questions come from the AI, are checked like the numbers, and are completed by a reserve and by sums (`trivia.js`).
- **Dropped by the host**: fake titles, "you paint", secret bets, teams, and playing over the internet.

## Decisions made after the brief

- **Five pictures of 15 seconds**, not 80-second rounds: four to guess, worth 100, 80, 60 and 40, then the fifth with the answer (13 seconds, so that the prizes can be read). Keep the durations as settings.
- **Every guess is visible at once** on the TV, as a balloon with its words, and nothing tells whether it is right, on the TV or on the phone. From 12 seconds the wrong balloons pop one by one, oldest first: three seconds are too short to copy an answer. Guessing stays open until 15 seconds. The balloons still flying then are right and the round ends; if there are none, the next picture comes.
- **Everyone who finds the answer on the same picture wins the same**: 100, 80, 60 or 40 points.
- **Funniest and dud.** The AI jury (`jury.js`) gives a quarter of the points to the funniest wrong answer, only when one is really funny, so often to nobody. Every silly guess, meaning not a real try, costs 10 points, each time, never below zero: a dud firework, or a lump of coal at Christmas. An honest wrong guess is always free. A sabotaged player never gets one. Both are settled at the end of the round.
- **Pictures go from general to specific**, not from zoomed in to zoomed out. Every picture is a true clue, and the list of answers still possible must shrink. `writer.js` makes the AI write that list for each picture (`still_possible`).
- **Three rounds per player**, at least 6, fixed when the game starts. `ROUNDS` in `.env` forces a number.
- **Everyone is told what to look for** before each round, as precisely as possible: "It's a movie played by cats!", never just a person or a thing. `FAMILIES` in `categories.js` groups the categories: one from each family comes up before any family comes back. The game opens with an easy one (`OPENINGS`). Answers the host has seen as examples are in `SPOILED` and never used.
- **"Who said that?"** exists because guessing a player from paintings was too random. The TV shows a question, one painting of a guest's answer, then the answer itself and four faces. Everyone picks one of the four names on their phone, and may change their mind until the end. A right vote wins 50 points. The guest votes too, as a bluff, and wins 10 points for each person fooled, 100 at most. The TV and the other phones receive exactly the same data whoever it is, and a test checks that.
- **Answers are obvious ones**, known to nine people out of ten. When the table finds them too fast, the paintings get vaguer, never the answer rarer.
- **The rules come first.** Round 1 waits until the host has explained them; Skip cuts it short. No practice round.
- **Between two rounds**: the answer, the flight back, a joker that arrives, the leaderboard, then a ring spins and shows the next round, so that everyone knows which joker to play. It waits until every connected player has tapped Ready. Then the jokers played are shown, a twist if there is one, and the camera flies to the next planet. The host may skip.
- **Fake midnight** at a time the host sets on their phone, or at once with a button, there or on the TV page. It never cuts a round: it comes before the next leaderboard. Countdown, then fireworks with everyone's face, and the next round is "the first of 2027", worth double.
- **Awards before the podium** (`awards.js`), drawn from what happened in the game.
- **New Year's Eve theme**, and Christmas stays available with `THEME=christmas`. The server writes the theme in `<html data-theme>`; colours change in `base.css`, words in `public/shared/theme.js`.
- **The admin is Gilles** (`ADMIN_NAME`): Start, Continue, Pause, Skip, End game (to the podium), Reset (to the welcome page, scores at zero), Mute, the voice and midnight on their phone, so that nobody has to touch the Mac during the game. The server refuses these from other phones. The TV page on the MacBook has the same buttons as a backup.
- **Names are unique.** Guests can retake their photo and keep their code and score. Deleting a guest requires typing their exact name, checked by the page and by the server.
- **Up to 20 players**, each with their own phone.
- **Interface in English.** Guesses are accepted in French and English.
- **Guests are answers too.** Registration on the MacBook stays selfie, name and QR code. Each guest then answers 3 funny questions on their own phone, drawn from a list so that guests get different ones, and may swap a question. The AI asks for more only when an answer is too vague. One answer is enough to be in the running. In the lobby, the host can give everyone new questions for another game: the answers are erased, and `player.asked` keeps anyone from getting the same question twice. Answers are kept in `player.stories` (`player.interview` belongs to the first version and is not read any more).
- **A near miss always wins 20 points**, paid at the reveal so that nothing leaks, and uses up that player's guess for the current picture.
- **The two lowest scores get a text hint** on their phones at the start of each round, instead of seeing pictures early. Phones never show the picture.
- **Jokers arrive one at a time**, each explained by the voice when it does (`jokerRounds` in `settings.js`), not in the rules. From round 5, every other round, everyone but the top three gets back the jokers they have used, announced by the voice. The host decided who gets them.
- **Jokers are played on the leaderboard, one per player and per round, before tapping Ready.** They count for the next round. Each kind of round gives them another use (`kinds.js`), told on the button: Whisper removes a wrong name before a vote, tells the continent on the map, removes wrong answers in the race. Only tricks that make sense are offered. Whisper is refused before a fight.
- **Every joker played is shown** on the TV before the round, one after the other in the order they were played, with the faces of who plays and who suffers, a gag for each trick and a line from the voice.
- **Sabotage is a choice of tricks** (`public/shared/sabotage.js`): every other letter eaten, words backwards, emojis only, one language only, wrong answers that cost what a right one would win, one guess for the round, half the points to the thief, a phone upside down, or an asteroid in the race. The host turned down Opera (answers to be sung). Each player is offered four of them at a time, and a shield. Several players may pick the same victim: the tricks add up in the order they were played, three at most, never twice the same. A shield sends back every trick played after it. The victim's phone shows what will really fly, so a clever victim can beat the mouse and the mirror.
- **Twists stay**, in pictures and numbers only: French for the top two, Jackpot, Hurry up, Warm hearts, Comedy night and Golden hour (a right answer wins 100 points on any picture). Each is shown on the TV and announced by the voice before its round.
- **Claude and Codex through their existing OAuth logins on this Mac**, not API keys. Call the official command-line tools; never read or copy their stored tokens. If a login proves too slow or limited, tell the host before falling back to an API key.
- **The host has a face**, a cartoon balloon whose mouth follows the voice.
- **The photos come to life** with cartoon effects around them: the winner jumps, spins and gets sunglasses, the victim of a trick trembles in tears under turning stars, and whoever the host names bounces with a small speech bubble.
- **Host voice from ElevenLabs**, with a Mac voice as backup. The host chooses among ten in the lobby, on their phone or on the TV page, and hears them on the TV; the choice is kept in `data/voice.json` and wins over `VOICE_ID`. The key is `ELEVENLABS_API_KEY` in `.env`. Player first names are part of the spoken lines, so they reach ElevenLabs.
- **No painting before the party.** Rounds are painted live, as in the brief. The game may wait for the next round to be ready, as long as the TV gives lively feedback meanwhile. Never show a frozen screen or a bare spinner, and never hint at the answer.

## Architecture

One Node server on the MacBook is the only authority on game state, timer, scores and API keys. Three kinds of browser client talk to it, with live updates over WebSocket:

| Client | Opened at | Screens |
|---|---|---|
| Laptop | `localhost` (required for the camera) | Register |
| TV | a window on the same MacBook, by HDMI or AirPlay | every moment of the game, in 3D |
| Phones | the Mac's LAN address, from a personal QR code | guest questions, guesses, votes, map, duels, race, host controls |

The AI jobs run server-side, each with its model as a setting: `writer.js`, `judge.js`, `jury.js`, `host.js`, `interviewer.js` (all through `claude.js`) and `painter.js` (Codex). `game.js` holds the rules and knows nothing about AI or sockets: it emits `change` (redraw), `moment` (for the host voice) and `progress` (what to save). `hub.js` turns `change` into snapshots, `tvView()` for screens and `phoneView(id)` for each phone. Phases: `lobby`, `waiting`, `intro`, `playing`, `reveal`, `midnight`, `gift`, `leaderboard`, `show`, `awards`, `podium`. Check current API docs before coding against any model named in the brief.

**Round pipeline** (`#fill` in `game.js`, then `supply.js`). Round N is requested once the result of round N-2 is known and the painter is free, so its difficulty follows recent results. Its five pictures are painted in parallel, and it may start once its first two are ready. A vote or a map has a single picture, the race and the fight none. A finished round is saved in `data/rounds/`; votes and maps are never reused. A saved round steps in when the AI fails or takes more than 150 s, and the guest it displaced is still owed a round. A number round is replaced by a saved number round when there is one, and the map is played without its painting. Unseen saved rounds come first, then those seen longest ago (`seen` in `round.json`). The admin's phone, and no other, says that saved rounds are filling in and how many unseen ones are left.

**After a crash or restart**, the lobby offers "Continue from round N": scores, jokers and played guests are kept, and the interrupted round is lost.

**One picture** (`#show`, `#popOldest`, `#endFrame`, `#conclude` in `game.js`). A single timer runs the game; `tail` and `total` let several steps share one countdown on screen. A picture ends once every verdict is in, after 4 s at most. Verdicts reach the phones only when their balloon pops, and points are given only then or at the reveal, because a changed score would tell too.

**Phones on a bad network** (`shared/live.js`, `hub.js`). Every message carries a key and the server confirms it. Without an answer in 3 s the phone reconnects and sends it again, the server ignores a key it already has, and after 10 s the words go back in the box. A phone counts as gone after 15 to 20 s of silence. `data/game.log` says when each phone left and came back, and whether it was locked or lost the network. A server older than this pairs badly with the pages, so restart it after an update.

**Guesses that must not fly.** A guess by someone who must use one language waits for the judge before it is shown: it may name the answer without counting as right. A guess the judge could not read is taken off the TV without popping, since popping would say it is wrong. In these cases the player may guess again.

**Host voice.** While a round is played the host is not told the answer, so it cannot leak it. Every miss gives the same `moment`, so near misses stay private.

**The TV** (`public/tv/`). `tv.js` picks the scene for each phase and flies the camera; `guess.js`, `plays.js` and `board.js` draw the scenes; `common.js` holds what they share; `emcee.js` is the host's face; `photos.js` brings the photos to life; `sound.js` synthesises the music and every effect, without any file. Text and paintings are HTML over a transparent page, so they stay sharp. Behind them, `public/tv/3d/` is a Three.js scene (`galaxy.js`): one planet per round (`planets.js`), the ring (`ring.js`), fireworks (`fireworks.js`), and the world map (`world.js`). Without WebGL, `common.js` gives a silent stand-in for the sky and the game is played flat. An error in the sky never stops the game.

**Three.js 0.188** and the coastlines of world-atlas 2.0.2 are copied in the repo (`public/vendor/three/`, `public/shared/world.json`), because the party may have no internet. `tv.html` has the import map. Phones never load Three.js. The sky runs at 60 images a second on the M1, with 20 players.

**Measured on 2026-12-24 through the OAuth logins:**

- Painting: one picture took 31 s, five at once 36 s in total, 1536×1024, no rate-limit error. Called as `codex exec --ephemeral --ignore-user-config --skip-git-repo-check --sandbox workspace-write -C <dir>`, asking for one use of the built-in image tool and a copy to `frame.png`.
- Judging: about 1.2 s a guess with `claude -p --model claude-haiku-5-5 --system-prompt … --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands --no-session-persistence`. It called "bread" wrong instead of warm, so the prompt must define a near miss.
- Clue writing: 14 to 21 s with Opus; a number and its check about 20 s, 45 s when the first try is refused; the race questions 18 s. With painting, a round takes 55 to 95 s; one picture takes 30 to 75 s. The table waits 50 to 65 s for the first round (the host explains the rules meanwhile), then usually less than 10 s, and once 38 s.
- Eleven live rounds (about 57 pictures) in one day gave no rate-limit error. The jury answers in 1.4 to 3.6 s.
- The host speaks about 500 characters a round through ElevenLabs. The key cannot read its remaining quota.
- A model asked for one verdict sometimes replies "wrong" without the number. `judge.js` accepts that.

## Consequences of the design that are easy to miss

- **The answer must not leak.** Until the reveal, clients must not receive it in any form: payloads, image URLs or file names, alt text. The two exceptions are the guest who is the answer of "Who said that?" and the player who chose the answer of "Your pick". The race never says which option is right.
- **Near misses are private.** "You're warm!" goes to that player's phone only, once their balloon has popped; the TV event must look the same as any wrong guess.
- **Judging is asynchronous.** Rank guesses and set their value by when the server received them, not by when the judge replied. Otherwise a slow reply changes who wins or what the win is worth.
- **Identity lives in the QR link.** The Mac's address can change, and browser storage is tied to the address, so a phone must be able to recover its player from the link alone. A phone tries the known address first, then the Mac's `.local` name; that name can hang, so it must never come first.
- **Phones use plain HTTP on a LAN address**, which is not a secure context: no camera, no Wake Lock, no `crypto.randomUUID`. A tiny silent video keeps their screen on instead (`shared/awake.js`). It must be neither muted nor looped, or Safari lets the screen lock. Still expect phones to sleep and reconnect mid-round.
- **Selfies stay on the MacBook** and never go to a model. People are never painted as a likeness. Photos appear on the TV only: phones show names, also in "Who said that?".

## Visual system

Fonts and the six main colours are in the brief, and the New Year colours in `base.css`.

- **TV**: a dark galaxy behind everything. Titles in lemon, text in white, and dark glass (`--glass`) under any text that could cross a planet or the map.
- **Each kind of round has its colour**, on its planet, on the ring and on the phones (`kinds.js`).
- Text on colour: `#3B1700` on tangerine and lemon, `#3A0B22` on pink, `#0B2C3D` on ice. Cream is `#FFF6DD`.
- **Bloom** makes anything near white glow. Pictures and faces inside the 3D scene are therefore tinted slightly grey (`#DEDEDE` or darker), and sparks start dim.
- **Phones** stay flat and light: no 3D, for the battery.
- Bulbs around the paintings count the time: four groups, one for each picture.
- Faces are one parametric SVG (hair back, hair front, hair colour, skin, disc colour). It is the drawn avatar for guests who decline a selfie.
- Effects on photos (`tv/photos.js`) are drawn in a `.gear` over the `.face`. Names are found in the text of the line and timed on the recording. Bubbles go where they hide the least. No photo answers while the table votes in "Who said that?": it would look like a clue. `server/eyes.js` finds the eyes for the sunglasses with the Mac's own face finder, one photo at a time, on this Mac; without a face, they land where eyes usually are.
- Animations switch off under `prefers-reduced-motion`.
- Laptop and TV pages are a 1280×720 stage scaled to the display (`shared/stage.js`). All layouts are checked with 20 players.
- On the TV, the strip below y = 652 belongs to the transcript (`#caption`, two lines at most). Nothing to read goes there, in any scene; only the feet of the leaderboard and podium columns do.
- The host is a cartoon balloon (`tv/emcee.js`), the one on the icons. Its mouth follows the loudness of the recording, read apart from its playing so that the voice is heard whatever happens; without a voice it improvises. In a corner, the transcript is its speech bubble; where there is room it is large (`[data-spot]` in `tv.css`, from y = 622 in a corner). Its mood depends only on the scene on screen, never on a guess, so it gives nothing away while a round is played.

## Still open

Ask the host rather than guessing:

- How often twists occur (`TWIST_EVERY`, default every second round).
