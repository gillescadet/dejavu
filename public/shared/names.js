// Each name in what the host says, with how far into the line it comes.
export function namesIn(text, players) {
  return players.flatMap(({ id, name }) => {
    const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}-])${safe}(?![\\p{L}\\p{N}-])`, 'gu'))].map(({ index }) => ({ id, at: index / text.length }));
  }).sort((a, b) => a.at - b.at);
}
