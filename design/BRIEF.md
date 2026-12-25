# Christmas guessing game: build brief

Build this game so it runs from my MacBook tonight or tomorrow (Christmas 2026). Everything below was settled in an earlier design chat unless it is marked as open or assumed.

## The idea

A connected guessing game for the Christmas table. Players guess a person, a place or a thing from a picture. The picture is always sharp and complete; what is vague is its meaning. Five paintings per answer go from "could be a thousand things" to "could only be this".

Do not use blur, mosaic, zoom, scrambling or any other image transform. That was explicitly rejected.

Example, croissant:

1. Golden ridges in low warm light with long shadows. Reads as desert dunes. Worth 100.
2. The same ridges, now curving, on a white surface with crumbs. Worth 80.
3. A golden crescent of flaky layers on a plate beside a cup. Worth 60.
4. An unmistakable but partial view. Worth 40.
5. The reveal, with the answer written under it.

People are shown through their world (objects, places, habits), never through a generated likeness. A real photo, if the host supplied one, appears only at the reveal.

## Round flow

- 10 rounds. Four guessable frames of 20 seconds each, so an 80-second round, then the reveal.
- A correct guess ends the round. Only the first correct player scores.
- One guess per player per frame. A wrong guess costs 10 points.
- A near miss shows "You're warm!" on that player's phone only. On the TV it looks like any wrong guess.
- If nobody has it after frame 4, reveal the answer; nobody scores.
- Leaderboard for about 15 seconds between rounds. Round 10 counts double. Podium for the top three at the end.
- While the table plays round N, the AI picks, writes and paints round N+1, requesting its five pictures in parallel. Only round 1 must exist before the game starts. After a quick win, round N+1 may start once its first two frames are ready.
- The next round's difficulty and subject depend on how the table has done so far.
- There is no "Director" role that changes frames in reaction to guesses. It was considered and dropped.

Jokers, one of each per player per game:

- Double: declared before a round; a win scores twice.
- Whisper: a private AI clue; a win in that round is worth half.
- Sabotage: pick one player, who cannot guess on the next frame.

One AI-chosen twist per round, for example the top two answer in French. The two lowest scores get each new frame 5 seconds early on their phones.

## Registration

- On the MacBook: its camera takes the selfie, the guest types a name, and a personal QR code appears.
- Scanning the code connects that phone as that player. No app, no account.
- Clicking a guest's face on the MacBook shows the same player's code again, with the score kept.
- Guests persist on disk for later games. Offer a drawn avatar to anyone who does not want a selfie.
- Selfies stay on the MacBook and are never sent to a model.

## Main screen

- A ring around the picture is the round timer, in four coloured segments, one per frame.
- Each guess floats up as a balloon with the player's face and words. Wrong ones pop.
- Win: the winner's balloon fills the screen and bursts into confetti, leaving their selfie in a Santa hat, the points and the answer.
- Leaderboard: faces on coloured columns that rise and drop.
- Host voice: a game-show presenter that announces new pictures, teases wrong guesses and names winners. Everything it says is also on screen. It needs a mute button.

## Look

Modern, beautiful and fun. The screens are in `screens/`: Register (laptop), Main, Win and Leaderboard (TV), PhoneGuess (phone). Treat them as the visual reference; they are design-canvas files, so read the markup rather than running them.

- Fonts: Bagel Fat One for headlines and numbers, Figtree for the rest.
- Colours: spruce #0C4A44, pink #FF9EC4, lemon #FFD84D, tangerine #FF9A3C, ice #A9DDF7, cranberry #E0314B.
- Flat colour, round shapes, a different background colour per moment.
- Names and faces in the designs are placeholders.

## Architecture

- A Node server on the MacBook holds game state, timer, scores and API keys. Keys live in a local `.env`, never in the browser or in chat.
- TV: a browser window on the MacBook, by HDMI or AirPlay. Phones: a web page over home Wi-Fi, with live updates by WebSocket.
- Open the registration page at `localhost` so the browser allows the camera.
- Build QR codes from the Mac's current network address each time they are shown, since it can change.
- Clue writing and balancing: `claude-opus-5-6`. Judging guesses and host lines: `claude-haiku-5-5`.
- Painting: `gpt-image-2.6-sunburst`, medium quality, about $0.044 a picture, so about $2.20 for 50. OpenAI may require organization verification first.
- Host voice: the Mac's built-in voices, French and English.
- Make every model a setting. Check current API docs before coding against them.

## Assumed, not confirmed

- Dinner is tonight.
- Up to 12 players, mixed ages, French and English.
- Answers mix places, things and famous people. Let the host add family members with four or five facts and an optional reveal photo.

## Open

- The name. Leading suggestion: Déjà Vu. Others: Presque!, Pop!, Tu chauffes!

## Suggested order

1. Server, registration, QR and phone reconnect, tested with a real phone on the Wi-Fi.
2. One full round with placeholder pictures: timer, guesses, balloons, win, leaderboard.
3. AI judge, then clue writer and painter with next-round preparation.
4. Voice, jokers, twists, podium.
5. A full rehearsal with at least two phones. Include a fallback set of prepared rounds in case an API is slow or fails.
