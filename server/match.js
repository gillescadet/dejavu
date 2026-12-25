// Recognises an obviously right guess without asking a model, so most wins are instant.
// It must never be generous: anything doubtful returns false and goes to the AI judge.
const LEADING = /^(?:(?:it s|its|is it|c est|est ce|the|an|a|le|la|les|l|un|une|des|du|de|d|my|mon|ma|mes) )+/;

export function normalize(text) {
  return text
    .toLowerCase()
    .replaceAll('œ', 'oe')
    .replaceAll('æ', 'ae')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(LEADING, '')
    .replaceAll(' ', '');
}

export function matches(guess, accepted) {
  const said = normalize(guess);
  if (!said) return false;
  return accepted.some((name) => {
    const target = normalize(name);
    if (said === target) return true;
    // Short words are too close to each other (house, mouse) to forgive a typo here.
    const forgiven = target.length >= 10 ? 2 : target.length >= 7 ? 1 : 0;
    return forgiven > 0 && said[0] === target[0] && distance(said, target) <= forgiven;
  });
}

function distance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length];
}
