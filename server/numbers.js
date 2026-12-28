// Rounds whose answer is a number are judged here, at once and without an AI.

// "1969", "1 969", "1,969", "12,5" or "it was 1969!" -> a number, or null.
export function parseNumber(text) {
  const found = String(text).normalize('NFKC').replace(/(\d)[\s’'](?=\d{3}(?!\d))/g, '$1').match(/-?\d[\d.,]*/)?.[0].replace(/[.,]+$/, '');
  if (!found) return null;
  const plain = /^-?\d{1,3}([.,]\d{3})+$/.test(found) ? found.replace(/[.,]/g, '') : found.replace(',', '.');
  const value = Number(plain);
  return Number.isFinite(value) ? value : null;
}

// How far from the truth still counts as right.
export function marginOf({ type, value }) {
  if (type === 'year') return value >= 1900 ? 5 : 25;
  if (type === 'temperature') return 5;
  if (type === 'measure') return Math.abs(value) * 0.1;
  return 0; // something everyone can count
}

// Told to everyone before the first painting. It must not give the size of the number away.
export function ruleOf({ type, value }) {
  if (type === 'year') return `Within ${marginOf({ type, value })} years is right`;
  if (type === 'temperature') return 'Within 5 degrees is right';
  if (type === 'measure') return 'Within 10% is right';
  return 'Find the exact number';
}

export function judgeNumber({ value, margin }, text) {
  const said = parseNumber(text);
  if (said === null) return 'void';
  const off = Math.abs(said - value);
  if (off <= margin + 1e-9) return 'correct';
  return off <= margin * 2 + 1e-9 ? 'warm' : 'wrong';
}

// The guesses nearest to the answer, when nobody has found it. Several may be as near.
export function closest(value, guesses) {
  const distance = ({ text }) => Math.abs((parseNumber(text) ?? Infinity) - value);
  const least = Math.min(Infinity, ...guesses.map(distance));
  return Number.isFinite(least) ? guesses.filter((guess) => distance(guess) === least) : [];
}
