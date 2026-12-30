# Déjà Vu 🎆

**A party game for the whole New Year's table.** The TV flies through a galaxy, and every planet is a new round. An AI paints clues, vague at first, then more and more precise. Everyone types guesses on their phone, and every guess floats up on the TV as a balloon, for all to see and laugh at.

![The welcome page on the TV: a smiling balloon in a party hat, and eight players in front of a galaxy](docs/images/lobby.jpg)

Up to 20 people play, each on their own phone. There is no app to install: scan your personal QR code and you are in.

## Seven kinds of rounds

![A ring of cards spins in space and stops on the next kind of round](docs/images/ring.jpg)

Between two rounds a ring spins and picks what comes next. A game has three rounds per player, and ends with the Great Race.

| Round | How it goes |
|---|---|
| **Pictures** | Four paintings, 15 seconds each, from vague to obvious. A movie, a place, a brand, somebody famous, an animal... or *a movie played by cats* |
| **Guess the number** | The same, but every painting is a clue to one number |
| **Your pick** | One of you has secretly chosen the answer, and wins points for everyone who finds it |
| **Who said that?** | A painting of somebody's secret, and four names. The culprit votes too, with a straight face |
| **Fight!** | Two players, three duels on their phones. Everyone else bets on the winner |
| **Pin it** | Where in the world is it? Drop a pin on the map. The closest wins |
| **The Great Race** | Rockets fly from San Francisco to Sydney. Right answers move yours, and every fourth one fires the boost: tap like mad! |

### Pictures

<p>
<img src="docs/images/playing.jpg" alt="A round on the TV: a painting, and eight wrong guesses on balloons" width="76%">
<img src="docs/images/phone.jpg" alt="The phone during a round, with a box for the guess" width="20%">
</p>

You get one guess per picture, in English or in French, and nobody knows yet whether it is right. After 12 seconds the wrong balloons pop, one by one. If any are still flying at the end, they are right!

| Your answer | You win |
|---|---|
| Right | 100, 80, 60 or 40 points: the sooner, the better, and the same for everyone who finds it on that picture |
| Very close | 20 points |
| Wrong, but really funny | A quarter of the points |
| Wrong | Nothing, and it costs nothing |
| Silly, not a real try | A dud firework: 10 points less |

### Who said that?

![A question, a painting, and four faces to choose from](docs/images/who-said-that.jpg)

Before the game, everyone answers three funny questions on their phone. The four best answers of the evening become rounds.

### On the map

![A 3D map of the world with a face on every pin, and the closest one winning](docs/images/map.jpg)

![Eight rockets racing across the map](docs/images/race.jpg)

### Jokers

![A raccoon from one player steals points from another](docs/images/joker.jpg)

They arrive one at a time during the game. You play one between two rounds, once you know what comes next, and the TV shows the whole table who is doing what to whom.

- **Double**: everything you win in the next round counts twice.
- **Whisper**: a secret on your phone. Clues for the paintings, the continent on the map, a wrong name removed.
- **Sabotage**: play a trick on a rival. A mouse eats every other letter they type, a mirror turns their words around, a raccoon takes half of what they win, an asteroid hits their rocket... Tricks add up, in the order they were played. Or raise a shield, and the next trick goes back to whoever sent it.

Every other round, everyone but the top three gets their jokers back. Some rounds also have a twist, such as *Comedy night* or *En français !*

### Midnight, whenever you like

![Fireworks write 2027 in the sky](docs/images/midnight.jpg)

Children in bed by nine? The host chooses when midnight strikes. The game counts down, everyone's face goes up in fireworks, and the first round of the year counts double.

Awards come before the podium, so that the best liar and the champion of the duds leave with something too.

![The podium, with fireworks and confetti](docs/images/podium.jpg)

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
| `THEME` | `newyear` | Or `christmas`, with snow and a lump of coal |
| `ROUNDS` | three per player, at least 6 | Number of rounds |
| `PICTURE_SECONDS` | 15 | Time for each picture |
| `REVEAL_SECONDS` | 13 | Time for the answer and the prizes |
| `TWIST_EVERY` | 2 | A twist every so many rounds, 0 for none |

## How it works

One Node server on the Mac runs everything: the timer, the scores and the AI. The TV and the phones are plain web pages that it updates live. There is no build step, and only two dependencies on the server. The galaxy is drawn with [Three.js](https://threejs.org), and the music and sounds are made on the spot by the browser.

The pictures are painted during the game, five at a time, in about a minute. Facts behind numbers and race questions are checked by a second AI call. The next round is prepared while you play the current one. If the AI is slow or fails, a round saved from an earlier game steps in.

`npm test` runs all the tests offline. [`CLAUDE.md`](CLAUDE.md) holds the design decisions and the details of the architecture.

### Privacy

- Selfies stay on the Mac. They are never sent to an AI, and never appear on the phones, which show names.
- First names, guesses and answers to the questions go to Claude. Codex receives only the descriptions of the pictures to paint. The host voice says first names, so they reach ElevenLabs.
- Everything the game remembers is in the `data` folder, which git ignores.

## Credits

Imagined for Christmas and New Year 2026 by Gilles Cadet, and built with [Claude Code](https://code.claude.com). The 3D is drawn with [Three.js](https://threejs.org) (MIT), and the coastlines come from [world-atlas](https://github.com/topojson/world-atlas) (ISC) and [Natural Earth](https://www.naturalearthdata.com). The fonts are [Bagel Fat One](https://fonts.google.com/specimen/Bagel+Fat+One) and [Figtree](https://fonts.google.com/specimen/Figtree). The silent video that keeps the phones awake comes from [NoSleep.js](https://github.com/richtr/NoSleep.js) (MIT).

The faces and names in the screenshots are made up.
