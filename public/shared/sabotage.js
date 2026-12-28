// The tricks a player can play on a rival, for one whole round. The server applies them; the phone
// uses the same code to show, while typing, what will really fly. Which ones suit which round is in kinds.js.
// `text` tells the table what it does, `tip` tells the victim how to live with it.
export const SABOTAGES = {
  mouse: { icon: '🐭', title: 'Hungry mouse', text: 'A mouse eats every other letter', tip: 'The mouse eats every other letter. Double them to beat it!' },
  mirror: { icon: '🪞', title: 'Mirror', text: 'Every word comes out backwards', tip: 'Your words come out backwards. Type them backwards to beat it!' },
  emoji: { icon: '🤐', title: 'Lost voice', text: 'Emojis only, not one letter', tip: 'Emojis only. The referee will understand you… maybe.' },
  spanish: { icon: '💃', title: '¡Olé!', text: 'Spanish only', tip: 'Spanish only.', language: 'Spanish' },
  french: { icon: '🥖', title: 'Baguette', text: 'French only', tip: 'French only.', language: 'French' },
  english: { icon: '🫖', title: 'Tea time', text: 'English only', tip: 'English only.', language: 'English' },
  bomb: { icon: '💣', title: 'Bomb', text: 'A wrong answer costs what a right one would win', tip: 'A wrong answer costs you what a right one would win. Be sure!' },
  arrow: { icon: '🏹', title: 'One arrow', text: 'One guess for the whole round', tip: 'You have one guess for the whole round. Wait for the right moment!' },
  thief: { icon: '🦝', title: 'Raccoon', text: 'Half of the points won go to the thief', tip: 'A raccoon takes half of what you win in this round.' },
  bat: { icon: '🦇', title: 'Bat', text: 'Their phone turns upside down', tip: 'Your phone lives upside down now. Like a bat.' },
  asteroid: { icon: '☄️', title: 'Asteroid', text: 'It hits their rocket in the middle of the race', tip: 'An asteroid is looking for your rocket. Build a lead!', only: 'race' },
};

// Played on oneself: what comes after it goes back to whoever sent it.
export const SHIELD = { icon: '🛡️', title: 'Shield', text: 'The next tricks against you bounce back' };

const EATERS = {
  mouse: (letters) => letters.filter((_, index) => index % 2 === 0),
  mirror: (letters) => letters.reverse(),
};
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const split = (word) => [...segmenter.segment(word)].map(({ segment }) => segment);

export const isGarbled = (tricks) => tricks.some((trick) => Object.hasOwn(EATERS, trick));

// What is left of the words once every trick has been played on them, in order.
export function garble(tricks, text) {
  return tricks.filter((trick) => Object.hasOwn(EATERS, trick))
    .reduce((words, trick) => words.map((word) => EATERS[trick](split(word)).join('')), text.split(' ')).join(' ');
}

export const isOnlyEmoji = (text) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(text) && !/\p{L}|[0-9](?!\uFE0F?\u20E3)/u.test(text);
