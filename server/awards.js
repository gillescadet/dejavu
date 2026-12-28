// Small honours before the podium, from what the game has counted. They give no points.
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const MOST = 5;

const AWARDS = [
  { id: 'liar', icon: '🎭', title: 'Best liar', of: ({ fooled }) => fooled, text: (n) => `Fooled ${plural(n, 'person').replace('persons', 'people')}` },
  { id: 'victim', icon: '🎪', title: 'Most sabotaged', of: ({ suffered }) => suffered, text: (n) => `Survived ${plural(n, 'dirty trick')}` },
  { id: 'eagle', icon: '🦅', title: 'Eagle eye', of: ({ eagle }) => eagle, text: (n) => `${plural(n, 'answer')} found on the very first painting` },
  { id: 'comedian', icon: '😂', title: 'Comedian of the year', of: ({ funniest }) => funniest, text: (n) => `Funniest answer ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}` },
  { id: 'dud', icon: '🧨', title: 'Champion of the duds', of: ({ duds }) => duds, text: (n) => `${plural(n, 'silly answer')}, and proud of it` },
  { id: 'lightning', icon: '⚡', title: 'Lightning finger', of: ({ reaction }) => (reaction ? 1 / reaction : 0), text: (n) => `Reacted in ${Math.round(1 / n)} thousandths of a second` },
  { id: 'globe', icon: '🌍', title: 'Globetrotter', of: ({ pin }) => (pin === null ? 0 : 1 / (1 + pin)), text: (n) => `A pin only ${plural(Math.round(1 / n - 1), 'kilometre')} away` },
];

export const noStats = () => ({ fooled: 0, suffered: 0, eagle: 0, funniest: 0, duds: 0, reaction: null, pin: null });

// One award per player as long as others deserve one, so that many people are called.
export function awards(stats) {
  const given = [];
  const lucky = new Set();
  for (const { id, icon, title, of, text } of AWARDS) {
    const ranked = [...stats].map(([player, one]) => ({ player, score: of(one) })).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score);
    if (!ranked.length) continue;
    const ties = ranked.filter(({ score }) => score === ranked[0].score);
    const { player, score } = ties.find((one) => !lucky.has(one.player)) ?? ties[0];
    lucky.add(player);
    given.push({ id, icon, title, text: text(score), player });
  }
  return given.slice(0, MOST);
}
