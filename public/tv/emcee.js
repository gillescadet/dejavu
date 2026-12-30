import { $, calm, scene, sound, theme, view } from '/tv/common.js';

// The host of the show: a balloon whose mouth follows the voice. Its face says what everyone may
// know already: it depends on the scene on screen, never on what the server knows. While a round
// is played it looks the same whatever people answer.
const HATS = {
  newyear: '<g transform="translate(34 -104) rotate(17) scale(.62)"><path d="M-74 6Q0 40 74 6L9 -150Q0 -164 -9 -150Z" fill="#FF6FB1"/><path d="M-61 -24Q0 4 61 -24L48 -54Q0 -32 -48 -54ZM-35 -88Q0 -74 35 -88L24 -114Q0 -104 -24 -114Z" fill="#FFD36B"/><circle cy="-156" r="24" fill="#8FE4FF"/><path d="M-76 4Q0 42 76 4" fill="none" stroke="#FFFFFF" stroke-width="16" stroke-linecap="round" stroke-dasharray="1 21"/></g>',
  christmas: '<g transform="translate(6 -84) rotate(8)"><path d="M-78 -4C-66 -84 8 -112 66 -70C88 -54 98 -22 90 4Z" fill="#E0314B"/><rect x="-90" y="-14" width="176" height="32" rx="16" fill="#FFFFFF"/><circle cx="92" cy="10" r="19" fill="#FFFFFF"/></g>',
};
const GLOVE = '<path d="M-22 6C-28 -18 -10 -30 6 -26C26 -24 30 -4 24 12C18 28 -14 28 -22 6Z"/><path d="M-20 0C-36 -4 -40 -20 -30 -24C-20 -26 -14 -12 -10 -6Z"/><path d="M2 -6V6M13 -4V8" fill="none"/>';
const INK = '#14201E';
const DRAWING = `<svg aria-hidden="true" viewBox="-125 -165 250 300">
  <defs>
    <radialGradient id="emceeSkin" cx=".36" cy=".28" r=".85"><stop offset="0" stop-color="#FFF0A8"/><stop offset=".45" stop-color="#FFD84D"/><stop offset="1" stop-color="#F0A21C"/></radialGradient>
    <clipPath id="emceeLips"><path class="lips"/></clipPath>
  </defs>
  <path class="tail" fill="none" stroke="#FFF6DD" stroke-width="6" stroke-linecap="round"/>
  <g class="body">
    <path d="M-15 132L0 116L15 132Z" fill="#E08A0C" stroke="#E08A0C" stroke-width="8" stroke-linejoin="round"/>
    <ellipse rx="118" ry="124" fill="url(#emceeSkin)"/>
    <ellipse cx="-64" cy="-58" rx="15" ry="28" transform="rotate(30 -64 -58)" fill="#FFFFFF" opacity=".6"/>
    <circle cx="-74" cy="36" r="17" fill="#FF8FA8" opacity=".8"/><circle cx="78" cy="36" r="17" fill="#FF8FA8" opacity=".8"/>
    <g class="eye"><ellipse rx="15" ry="19" fill="${INK}"/><circle cx="5" cy="-7" r="5.5" fill="#FFFFFF"/></g>
    <g class="eye"><ellipse rx="15" ry="19" fill="${INK}"/><circle cx="5" cy="-7" r="5.5" fill="#FFFFFF"/></g>
    <g fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"><path class="joy" d="M-16 7Q0 -17 16 7"/><path class="joy" d="M-16 7Q0 -17 16 7"/><path class="brow"/><path class="brow"/></g>
    <path class="lips" fill="#6B1230"/>
    <g clip-path="url(#emceeLips)"><path class="teeth" fill="#FFFFFF"/><ellipse class="tongue" rx="30" ry="20" fill="#FF7A93"/></g>
    <path class="lips" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
    ${HATS[theme.id]}
  </g>
  <g class="glove" fill="#FFFFFF" stroke="#C9CFE8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${GLOVE}</g>
  <g class="glove" fill="#FFFFFF" stroke="#C9CFE8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${GLOVE}</g>
</svg>`;

// smile: from sad to happy. open: the mouth when nothing is said. round: an O. brow: how high. frown: inner ends up.
const MOODS = {
  happy: { smile: 1, open: 0, round: 0, wide: 1, eyes: 1, joy: 0, brow: 0, frown: 0, wink: 0, hands: 0 },
  party: { smile: 1.25, open: 0.6, round: 0, wide: 1.15, eyes: 1, joy: 1, brow: 8, frown: 0, wink: 0, hands: 1 },
  wow: { smile: 0, open: 0.8, round: 1, wide: 0.52, eyes: 1.22, joy: 0, brow: 16, frown: 0, wink: 0, hands: 0.7 },
  sorry: { smile: -0.75, open: 0, round: 0, wide: 0.8, eyes: 0.95, joy: 0, brow: 3, frown: 1, wink: 0, hands: 0 },
  cheeky: { smile: 1.05, open: 0, round: 0, wide: 1.05, eyes: 0.72, joy: 0, brow: 2, frown: -0.7, wink: 1, hands: 0.25 },
};

const has = (id, name) => $(id).classList.contains(name);

function moodNow() {
  if (scene === 'nobody') return 'sorry';
  if (scene === 'win' || (scene === 'podium' && $('steps').querySelector('.step.up:first-child'))) return 'party';
  if (scene === 'midnight') return view.midnight?.step === 'party' ? 'party' : 'wow';
  if (scene === 'leaderboard' && has('leaderboard', 'spinning')) return 'wow';
  if ((scene === 'leaderboard' && view.act?.joker === 'trick') || (scene === 'gift' && view.gift?.joker === 'sabotage')) return 'cheeky';
  return 'happy';
}

// Where there is room. In the corners the transcript is its speech bubble (tv.css, [data-spot]).
function spotNow() {
  if (!$('voices').hidden) return 'voices';
  if (scene === 'leaderboard') return !$('show').hidden ? 'show' : has('leaderboard', 'spinning') ? 'spin' : 'low';
  if (scene === 'intro') return $('introRules').hidden && $('introTwist').hidden ? 'intro' : 'low';
  if (scene === 'gift') return $('giftFaces').childElementCount ? 'low' : 'gift';
  if (scene === 'race') return has('raceOrder', 'many') ? 'low' : 'corner';
  if (scene === 'playing' || scene === 'fight') return 'corner';
  return ['lobby', 'waiting', 'vote', 'midnight', 'awards', 'podium'].includes(scene) ? scene : 'low';
}

const LOOKS = { corner: [9, -9], low: [9, -9], vote: [9, -9], show: [9, -8], lobby: [7, 5], voices: [8, 5], waiting: [9, 0], intro: [8, -6], midnight: [8, 4] };

const BUBBLES = new Set(['low', 'corner', 'vote', 'show']);

export class Emcee {
  onMove = () => {};
  #element = $('emcee');
  #parts = {};
  #now = { ...MOODS.happy, mouth: 0, hiss: 0, x: 0, y: 0 };
  #blinkAt = 2000;
  #chatUntil = 0;
  #before = 0;

  constructor() {
    this.#element.innerHTML = DRAWING;
    for (const name of ['tail', 'body', 'eye', 'joy', 'brow', 'lips', 'teeth', 'tongue', 'glove']) this.#parts[name] = [...this.#element.querySelectorAll(`.${name}`)];
    this.#pose(0);
    if (!calm) requestAnimationFrame((now) => this.#draw(now));
    else setInterval(() => this.#place(), 250);
  }

  // Moves its lips without a voice: muted, or the voice is not answering.
  chat(text) {
    this.#chatUntil = performance.now() + Math.min(9000, text.length * 55);
  }

  #place() {
    if (!view || !scene) return;
    const { dataset } = $('stage');
    const spot = spotNow();
    if (dataset.spot !== spot) {
      dataset.spot = spot;
      $('stage').classList.toggle('bubbling', BUBBLES.has(spot));
      this.onMove();
    }
    const mood = moodNow();
    if (dataset.mood !== mood) dataset.mood = mood;
    if (calm) { Object.assign(this.#now, MOODS[mood]); this.#pose(0); }
  }

  #draw(now) {
    requestAnimationFrame((next) => this.#draw(next));
    if (!view || !scene) return;
    this.#place();
    const state = this.#now;
    const pace = 1 - Math.exp(-Math.min(100, now - this.#before) / 110);
    this.#before = now;
    const target = MOODS[$('stage').dataset.mood];
    for (const key of Object.keys(target)) state[key] += (target[key] - state[key]) * pace;
    const [x, y] = LOOKS[$('stage').dataset.spot] ?? [8, 0];
    const wander = Math.sin(now / 1900) > 0.72 ? 0.2 : 1; // now and then it looks at the table
    state.x += (x * wander - state.x) * pace;
    state.y += (y * wander - state.y) * pace;

    // The mouth must be quicker than the rest of the face.
    let { loud, hiss } = sound.speech();
    if (!loud && now < this.#chatUntil) loud = Math.max(0, 0.5 + 0.5 * Math.sin(now / 62) * Math.sin(now / 230 + 1));
    state.mouth += (loud - state.mouth) * (loud > state.mouth ? 0.6 : 0.35);
    state.hiss += (hiss - state.hiss) * 0.3;
    if (now > this.#blinkAt + 130) this.#blinkAt = now + 1500 + Math.random() * 3600;
    this.#pose(now);
  }

  #pose(now) {
    const { tail: [tail], body: [body], eye, joy, brow, lips, teeth: [teeth], tongue: [tongue], glove } = this.#parts;
    const { smile, open, round, wide, eyes, joy: glad, brow: high, frown, wink, hands, mouth, hiss, x, y } = this.#now;
    const talk = Math.max(open * 0.55, mouth);
    const set = (element, name, value) => element.setAttribute(name, value);

    const width = 41 * wide * (1 - 0.2 * mouth + 0.3 * hiss * mouth);
    const corner = 42 - 6 * smile + 12 * round;
    const upper = corner + 40 * smile * (1 - talk * 0.75) - 56 * round * (0.5 + talk);
    const lower = corner + 40 * smile + talk * (76 - 34 * hiss) + (smile < 0 ? 0 : talk * 14);
    const left = 2 - width + x * 0.4;
    const right = 2 + width + x * 0.4;
    const middle = 2 + x * 0.4;
    const shape = `M${left} ${corner}Q${middle} ${upper} ${right} ${corner - 5 * wink}Q${middle} ${lower} ${left} ${corner}Z`;
    for (const path of lips) set(path, 'd', shape);
    set(teeth, 'd', `M${left} ${corner - 12}Q${middle} ${upper - 12} ${right} ${corner - 12}V${corner + 4}Q${middle} ${upper + 11} ${left} ${corner + 4}Z`);
    set(tongue, 'transform', `translate(${middle} ${(corner + lower) / 2 + 17})`);

    const shut = now > this.#blinkAt ? 0.08 : 1;
    eye.forEach((one, i) => {
      set(one, 'transform', `translate(${(i ? 42 : -38) + x} ${-6 + y}) scale(${eyes > 1 ? eyes : 1} ${Math.max(0.06, eyes * shut * (wink && !i ? 1 - 0.35 * wink : 1))})`);
      set(one, 'opacity', glad > 0.5 ? 0 : 1);
    });
    joy.forEach((one, i) => {
      set(one, 'transform', `translate(${(i ? 42 : -38) + x} ${-4 + y})`);
      set(one, 'opacity', glad > 0.5 ? 1 : 0);
    });
    const lift = high + mouth * 6;
    brow.forEach((one, i) => {
      const side = i ? 1 : -1;
      const cx = (i ? 42 : -38) + x;
      const top = -40 + y - lift - (i ? 12 * wink : 0);
      set(one, 'd', `M${cx + side * 17} ${top + 4 + 9 * frown}Q${cx} ${top - 7} ${cx - side * 17} ${top + 4 - 9 * frown}`);
    });

    const sway = Math.sin(now / 900) * 3 + Math.sin(now / 170) * mouth * 1.6;
    const bounce = glad * Math.abs(Math.sin(now / 210)) * 13;
    set(body, 'transform', `translate(0 ${Math.sin(now / 700) * 3 - bounce}) rotate(${sway + 5 * wink}) scale(${1 + mouth * 0.015} ${1 + mouth * 0.035})`);
    const swing = Math.sin(now / 620) * 12;
    set(tail, 'd', `M0 ${136 - bounce}C${-14 - swing} 160 ${18 + swing} 176 ${swing} 206`);
    glove.forEach((one, i) => {
      const side = i ? 1 : -1;
      const beat = Math.sin(now / 260 + i * 2.1);
      const rise = hands * (96 + 18 * Math.sin(now / 130 + i * Math.PI)) + mouth * (i ? 34 : 14) + beat * 5;
      set(one, 'transform', `translate(${side * (150 + 6 * hands)} ${74 - rise}) rotate(${side * (12 + 26 * hands + beat * 6)}) scale(${side * 1.05} 1.05)`);
    });
  }
}
