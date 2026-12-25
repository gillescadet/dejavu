# Déjà Vu 🎄

**A guessing game for the whole Christmas table.** An AI paints a picture on the TV, vague at first, then clearer and clearer. Everyone types guesses on their phone, and every guess floats up on the TV as a balloon, for all to see and laugh at.

![The welcome page on the TV, with eight players](docs/images/lobby.jpg)

Up to 20 people play, each on their own phone. There is no app to install: scan your personal QR code and you are in.

## A round

1. The host voice says what to look for: *"It's an animal!"*, *"It's a movie!"*
2. Four pictures follow, 15 seconds each, from vague to obvious.
3. You get one guess per picture, in English or in French. Nobody knows yet whether it is right.
4. After 12 seconds the wrong balloons pop, one by one. If any are still flying at the end, they are right!
5. The fifth picture shows the answer.

<p>
<img src="docs/images/playing.jpg" alt="A round on the TV: a painting, and five wrong guesses on balloons" width="76%">
<img src="docs/images/phone.jpg" alt="The phone during a round, with a box for the guess and three jokers" width="20%">
</p>

### Points

| Your answer | You win |
|---|---|
| First right answer | 100, 80, 60 or 40 points: the sooner, the better |
| Also right, on the same picture | Half of that |
| Funniest wrong answer | A quarter |
| Silliest wrong answer | A quarter |

Wrong guesses cost nothing, so there is always a reason to send something daft.

### It's one of you!

![A red screen with twenty faces, saying "It's one of you!"](docs/images/one-of-you.jpg)

Before the game, everyone answers up to five questions on their phone, asked by an AI that adapts to the replies. Each guest who did then gets a round of their own, painted from their world and never as a portrait. Their phone tells them secretly. They can keep a straight face or send decoys: the later they are found, the more they earn, but if nobody finds them, they get nothing.

### Jokers and twists

Each player has three jokers, to use once: **Double** (your next win counts twice), **Whisper** (a clue, for half the points) and **Sabotage** (block a rival for one picture). Some rounds also have a twist, such as *Comedy night* or *En français !*

![The podium, with confetti](docs/images/podium.jpg)

## Play it yourself

You need:

- **A Mac** connected to a TV, with a camera for the selfies.
- **[Node](https://nodejs.org) 26** or later.
- **[Claude Code](https://code.claude.com)**, signed in. Claude writes the rounds, judges the guesses, picks the funniest and gives the host its lines.
- **[Codex](https://developers.openai.com/codex/cli)**, signed in. It paints the pictures.
- **An [ElevenLabs](https://elevenlabs.io) key**, if you want the best host voice. Without it, the Mac's own voice steps in.
- **A Wi-Fi network that lets devices talk to each other.** Guest networks often do not.

```sh
git clone https://github.com/gillescadet/dejavu.git
cd dejavu
npm install
```

Put your settings in a file called `.env`:

```sh
ADMIN_NAME=Gilles          # your first name: this player gets the host's controls on their phone
ELEVENLABS_API_KEY=...     # optional
```

Then start the game:

```sh
npm start
```

1. Open `http://localhost:3000` on the Mac to register the guests: a selfie or a drawn face, a first name, and a QR code to scan.
2. Open `http://localhost:3000/tv` on the TV.
3. When everyone is in, the host presses **Start the game** on their phone, or on the TV page.

`tools/install-apps.sh` puts an icon for each page on the Desktop. They start the game too.

### Settings

All of these are optional, in `.env`. The full list is in [`server/settings.js`](server/settings.js).

| Setting | Default | |
|---|---|---|
| `ROUNDS` | two per player, at least 6 | Number of rounds |
| `PICTURE_SECONDS` | 15 | Time for each picture |
| `REVEAL_SECONDS` | 13 | Time for the answer and the prizes |
| `TWIST_EVERY` | 2 | A twist every so many rounds, 0 for none |

## How it works

One Node server on the Mac runs everything: the timer, the scores and the AI. The TV and the phones are plain web pages that it updates live. There is no build step, and only two dependencies.

The pictures are painted during the game, five at a time, in about a minute. The next round is prepared while you play the current one. If the AI is slow or fails, a round saved from an earlier game steps in.

`npm test` runs all the tests offline. [`CLAUDE.md`](CLAUDE.md) holds the design decisions and the details of the architecture.

### Privacy

- Selfies stay on the Mac. They are never sent to an AI, and never appear on the phones.
- First names, guesses and answers to the questions go to Claude. Codex receives only the descriptions of the pictures to paint. The host voice says first names, so they reach ElevenLabs.
- Everything the game remembers is in the `data` folder, which git ignores.

## Credits

Imagined for Christmas 2026 by Gilles Cadet, and built with [Claude Code](https://code.claude.com). The fonts are [Bagel Fat One](https://fonts.google.com/specimen/Bagel+Fat+One) and [Figtree](https://fonts.google.com/specimen/Figtree). The silent video that keeps the phones awake comes from [NoSleep.js](https://github.com/richtr/NoSleep.js) (MIT).

The faces and names in the screenshots are made up.
