// The words that belong to a party rather than to the game. THEME in .env picks one.
export const THEMES = {
  newyear: {
    id: 'newyear', party: 'New Year’s Eve party', bye: 'Happy New Year!', lost: 'Lost in space',
    giver: 'The stars have a soft heart', hint: 'A little help from the stars',
    dud: { title: 'Dud', icon: '🧨', text: 'That firework never took off' },
  },
  christmas: {
    id: 'christmas', party: 'Christmas party', bye: 'Merry Christmas!', lost: 'Lost in the snow',
    giver: 'Santa has a soft heart', hint: 'A little help from Santa',
    dud: { title: 'Coal', icon: '🪨', text: 'That was not a real guess' },
  },
};
export const themeOf = (id) => THEMES[id] ?? THEMES.newyear;
