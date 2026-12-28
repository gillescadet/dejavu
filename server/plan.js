// Decides what kind of round each round of a game is, before it starts. The draw is real, but it is
// made ahead because paintings take a minute; the ring on the TV shows it round by round.
const TRIES = 400;
const MOST_VOTES = 4; // only the most interesting answers of the guests are played

function shuffle(list, random) {
  return list.map((item) => [random(), item]).sort(([a], [b]) => a - b).map(([, item]) => item);
}

// How many rounds of each kind, for a game of `total` rounds. For 8 players and 24 rounds:
// 6 pictures, 4 numbers, 4 picks, 4 votes, 3 fights, 2 pins and the race.
export function shares({ total, guests, players }) {
  const part = (every) => Math.round(total / every);
  const count = { race: total >= 6 ? 1 : 0, vote: players >= 3 ? Math.min(MOST_VOTES, guests, part(6)) : 0, number: part(6), fight: players >= 3 ? part(8) : 0, pin: part(12) };
  count.pick = players >= 3 ? Math.min(part(6), Math.max(0, players - count.vote)) : 0;
  const sum = () => Object.values(count).reduce((a, b) => a + b, 0);
  // Pictures are the heart of the game: at least a quarter of it.
  const least = Math.max(1, Math.round(total / 4));
  for (const kind of ['pin', 'fight', 'number', 'pick', 'vote', 'race']) while (count[kind] > 0 && total - sum() < least) count[kind] -= 1;
  return { pictures: total - sum(), ...count };
}

// What is wrong with an order, as a number: 0 is perfect.
function faults(order) {
  let wrong = 0;
  order.forEach((kind, index) => { if (kind === order[index - 1]) wrong += kind === 'pictures' ? 1 : 3; });
  if (order[2] === 'fight') wrong += 5; // Whisper arrives before round 3, and there is nothing to whisper in a fight
  if (['fight', 'pin'].includes(order[1])) wrong += 1; // the second round still teaches the basics
  return wrong;
}

export function makePlan({ total, guests, players, random = Math.random }) {
  const count = shares({ total, guests, players });
  const first = ['pictures']; // everyone gets used to the game with a simple one
  const last = count.race ? ['race'] : [];
  const free = total - first.length - last.length;
  const list = (kind, times) => Array(times).fill(kind);
  // Votes come in the first half and picks in the second: whoever picks was not chosen for a vote,
  // and that must not help anyone to guess who is still to come.
  const early = Math.max(count.vote, Math.ceil(free / 2));
  let best = null;
  for (let i = 0; i < TRIES && best?.wrong !== 0; i += 1) {
    const others = shuffle([...list('pictures', count.pictures - 1), ...list('number', count.number), ...list('fight', count.fight), ...list('pin', count.pin)], random);
    const cut = Math.min(others.length, early - count.vote);
    const order = [
      ...first,
      ...shuffle([...list('vote', count.vote), ...others.slice(0, cut)], random),
      ...shuffle([...others.slice(cut), ...list('pick', count.pick)], random),
      ...last,
    ];
    const wrong = faults(order);
    if (!best || wrong < best.wrong) best = { order, wrong };
  }
  return best.order;
}
