import { SABOTAGES } from './sabotage.js';

// The kinds of rounds, for the server, the TV and the phones: how each one looks on the ring, what
// is said the first time it comes up, and what each joker does there. Double works everywhere.
const WORDS = Object.keys(SABOTAGES).filter((id) => !SABOTAGES[id].only);

export const KINDS = {
  pictures: {
    title: 'Pictures', icon: '🖼️', color: '#FFD36B', typed: true,
    whisper: 'Secret clues, for half', tricks: WORDS,
  },
  number: {
    title: 'Guess the number', icon: '🔢', color: '#6FE3FF', typed: true,
    rules: 'Every painting is a clue to the same number. The first is the hardest, the last the easiest.',
    whisper: 'Secret clues, for half', tricks: ['bomb', 'arrow', 'thief', 'bat'], // letters and languages mean nothing here
  },
  pick: {
    title: 'Your pick', icon: '🎯', color: '#FF9A3C', typed: true,
    rules: 'One of you has secretly chosen the answer, and wins points for each person who finds it.',
    whisper: 'Secret clues, for half', tricks: WORDS,
  },
  vote: {
    title: 'Who said that?', icon: '💬', color: '#FF7AB6',
    whisper: 'Removes one wrong name', tricks: ['bomb', 'thief', 'bat'],
  },
  pin: {
    title: 'Pin it', icon: '📍', color: '#7CF0B2',
    rules: 'Where in the world is it? Tap the map on your phone. The closest pin wins.',
    whisper: 'Tells you the continent', tricks: ['thief', 'bat'],
  },
  fight: {
    title: 'Fight!', icon: '🥊', color: '#FF5A6E',
    rules: 'Two players, three duels. Everyone else bets on the winner.',
    whisper: null, tricks: ['thief', 'bat'],
  },
  race: {
    title: 'The Great Race', icon: '🚀', color: '#B79CFF',
    rules: 'Pick the right answer to move your rocket. A wrong one slides you back. Four right answers fire the boost: tap like mad!',
    whisper: 'Removes three wrong answers', tricks: ['thief', 'bat', 'asteroid'],
  },
};

// What a player may choose for the others to guess.
export const TOPICS = {
  movie: { icon: '🎬', title: 'A movie' },
  place: { icon: '🌍', title: 'A place' },
  person: { icon: '🌟', title: 'Someone famous' },
  brand: { icon: '🛍️', title: 'A brand' },
  animal: { icon: '🐾', title: 'An animal' },
  dish: { icon: '🍽️', title: 'Something to eat' },
};
