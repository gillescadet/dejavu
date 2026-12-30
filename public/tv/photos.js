import { namesIn } from '/shared/names.js';
import { $, calm, make, scene, sound, view, wait } from '/tv/common.js';

// The photos come to life: sunglasses for the winner, tears and stars for the victim of a trick, and
// a word from whoever the host has just named. All of it is drawn around the photo or on top of it.
const DRAWN = { x: 50, y: 55, gap: 20, tilt: 0 }; // the eyes of a drawn face (shared/faces.js)
const USUAL = { x: 50, y: 42, gap: 19, tilt: 0 }; // where they are on most selfies, when the Mac finds no face

const found = new Map();
function eyesOf(player) {
  if (!player.hasSelfie) return DRAWN;
  const key = `${player.id} ${player.faceVersion}`;
  if (!found.has(key)) {
    found.set(key, fetch(`/api/players/${player.id}/eyes?v=${player.faceVersion}`).then((response) => (response.ok ? response.json() : null)).catch(() => null).then((eyes) => eyes ?? USUAL));
  }
  return found.get(key);
}

// Looks for everyone's eyes before they are needed.
export function meet(players) {
  for (const player of players) eyesOf(player);
}

const GLASSES = `<g stroke="#FFFFFF" stroke-width="5" stroke-linejoin="round">
  <path d="M-12 -14Q0 -24 12 -14" fill="none" stroke="#14201E" stroke-width="11"/>
  <path d="M-108 -30Q-58 -38 -8 -26Q-4 34 -46 38Q-96 40 -108 -30Z" fill="#14201E"/>
  <path d="M108 -30Q58 -38 8 -26Q4 34 46 38Q96 40 108 -30Z" fill="#14201E"/>
</g><path d="M-88 -18L-60 -20L-80 14ZM28 -18L56 -20L36 14Z" fill="#FFFFFF" opacity=".55"/>`;
const TEAR = '<path d="M0 -9C5 -2 7 2 7 5A7 7 0 0 1 -7 5C-7 2 -5 -2 0 -9Z" fill="#6FD0FF" stroke="#FFFFFF" stroke-width="1.6"/>';
const STAR = '<path d="M0 -9L2.6 -3.2L9 -2.6L4.2 1.6L5.6 8L0 4.6L-5.6 8L-4.2 1.6L-9 -2.6L-2.6 -3.2Z" fill="#FFD84D" stroke="#A8541B" stroke-width="1.4" stroke-linejoin="round"/>';
const STARS = 5;
const TEARS = 6;

// A drawing over a photo, in hundredths of its width. It moves with it.
function wear(portrait, className, drawing) {
  portrait.querySelector('.gear')?.remove();
  const gear = make('span', `gear ${className}`);
  gear.innerHTML = `<svg aria-hidden="true" viewBox="0 0 100 100">${drawing}</svg>`;
  portrait.append(gear);
  return gear;
}

const move = (element, frames, options) => (calm ? Promise.resolve() : element.animate(frames, { easing: 'ease-out', ...options }).finished.catch(() => {}));

// The winner jumps, spins, and gets sunglasses. `body` is what jumps, when there is more than the photo.
export async function cool(portrait, player, { after = 0, body = portrait } = {}) {
  if (!portrait) return;
  const [{ x, y, gap, tilt }] = await Promise.all([eyesOf(player), wait(calm ? 0 : after)]);
  if (!portrait.isConnected) return;
  await move(body, [
    { translate: '0 0', scale: '1 1', rotate: '0deg' },
    { translate: '0 4%', scale: '1.08 .9', rotate: '0deg', offset: 0.16 },
    { translate: '0 -17%', scale: '.97 1.05', rotate: '200deg', offset: 0.52 },
    { translate: '0 3%', scale: '1.07 .92', rotate: '360deg', offset: 0.84 },
    { translate: '0 0', scale: '1 1', rotate: '360deg' },
  ], { duration: 1050 });
  if (!portrait.isConnected) return;
  const gear = wear(portrait, 'cool', `<g transform="translate(${x} ${y}) rotate(${tilt}) scale(${gap / 100})">${GLASSES}</g>`);
  await move(gear, [
    { translate: '0 -130%', rotate: '-25deg', opacity: 0 },
    { translate: '0 -90%', rotate: '-18deg', opacity: 1, offset: 0.2 },
    { translate: '0 3%', rotate: '0deg', offset: 0.7, easing: 'ease-out' },
    { translate: '0 -5%', rotate: '3deg', offset: 0.85, easing: 'ease-in' },
    { translate: '0 0', rotate: '0deg' },
  ], { duration: 620, easing: 'ease-in' });
  if (!portrait.isConnected) return;
  sound.pop();
  move(body, [{ rotate: '0deg' }, { rotate: '-7deg' }, { rotate: '5deg' }, { rotate: '0deg' }], { duration: 480 });
}

// The victim trembles, in tears, with stars turning around their head.
export async function cry(portrait, player) {
  const { x, y, gap } = await eyesOf(player);
  if (!portrait.isConnected) return;
  const tears = Array.from({ length: TEARS }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return `<g transform="translate(${x + side * gap * 0.62} ${y + 4})"><g class="tear" style="--side: ${side}; animation-delay: ${-i * 0.19}s">${TEAR}</g></g>`;
  });
  const gear = wear(portrait, 'hurt', `${tears.join('')}${`<g class="star">${STAR}</g>`.repeat(STARS)}`);
  const steps = Array.from({ length: 17 }, (_, i) => (i / 16) * Math.PI * 2);
  [...gear.querySelectorAll('.star')].forEach((star, i) => {
    // An ellipse around the top of the head. They go out of sight behind it.
    const at = (angle) => ({ transform: `translate(${50 + 60 * Math.cos(angle)}px, ${9 + 13 * Math.sin(angle)}px) scale(${1.05 + 0.4 * Math.sin(angle)}) rotate(${angle * 57}deg)`, opacity: Math.sin(angle) < -0.2 && Math.abs(Math.cos(angle)) < 0.8 ? 0 : 1 });
    if (calm) Object.assign(star.style, at(Math.PI * (0.1 + i * 0.2)));
    else star.animate(steps.map(at), { duration: 2100, delay: (-2100 * i) / STARS, iterations: Infinity });
  });
  move(portrait, [{ translate: '0 0', rotate: '0deg' }, { translate: '-2.5% 0', rotate: '-5deg' }, { translate: '2.5% 0', rotate: '5deg' }, { translate: '0 0', rotate: '0deg' }], { duration: 150, iterations: 14, easing: 'linear' });
}

// ---- Whoever the host names

const WORDS = {
  winner: ['Yes!', 'Easy!', 'Thank you, thank you!', 'Did you see that?'],
  victim: ['Hey!', 'Not fair!', 'Why me?', 'Uh-oh!'],
  rogue: ['Hehehe!', 'Who, me?', 'Oops!', 'Sorry, not sorry!'],
  guesser: ['Hey!', 'I tried!', 'Who, me?', 'It was worth a try!'],
  anyone: ['That’s me!', 'Who, me?', 'Hi!', 'Yep, me!'],
};
let said = 0;
let calls = 0;

function wordsFor(id, portrait) {
  const { phase, act } = view;
  if (phase === 'show' && act?.joker === 'trick') return id === (act.bounced ? act.by : act.aim).id ? 'victim' : 'rogue';
  if (portrait.querySelector('.cool') || portrait.closest('.winner, #winCrowd, .corner.won')) return 'winner';
  return phase === 'playing' && !view.play ? 'guesser' : 'anyone';
}

// Follows the voice, and wakes each photo when its name is heard. Without a voice, at reading speed.
export async function callNames(text, { spoken }) {
  const call = (calls += 1);
  if (view.phase === 'playing' && view.vote) return; // a face that moves would look like a clue
  if (view.phase === 'show') await wait(1400); // the photos fly to the front of the stage first
  const started = performance.now();
  const last = new Map();
  for (const { id, at } of namesIn(text, view.players)) {
    while ((spoken ? sound.heard() : (performance.now() - started) / (text.length * 60)) < at) {
      if (call !== calls || performance.now() - started > 25_000) return;
      await wait(50);
    }
    if (call !== calls) return;
    if (performance.now() - (last.get(id) ?? -Infinity) < 3000) continue;
    last.set(id, performance.now());
    answer(id);
  }
}

// Neither hidden nor dimmed.
function isSeen(element) {
  if (!element.checkVisibility({ visibilityProperty: true })) return false;
  let opacity = 1;
  for (let one = element; one && one.id !== 'stage'; one = one.parentElement) opacity *= Number(getComputedStyle(one).opacity);
  return opacity > 0.5;
}

// The largest photo of this player on the screen.
function photoOf(id) {
  return [...document.querySelectorAll(`#${scene} .face[data-player="${CSS.escape(id)}"]:not(.falling)`)]
    .filter(isSeen)
    .map((one) => ({ one, width: one.offsetWidth }))
    .filter(({ width }) => width >= 28)
    .sort((a, b) => b.width - a.width)[0]?.one;
}

function answer(id) {
  const portrait = photoOf(id);
  if (!portrait) return;
  const words = WORDS[wordsFor(id, portrait)];
  said += 1;
  sound.tick();
  move(portrait, [
    { translate: '0 0', scale: '1 1' },
    { translate: '0 4%', scale: '1.1 .88', offset: 0.14 },
    { translate: '0 -20%', scale: '.95 1.08', offset: 0.4 },
    { translate: '0 2%', scale: '1.07 .92', offset: 0.66 },
    { translate: '0 -7%', scale: '1 1', offset: 0.82 },
    { translate: '0 0', scale: '1 1' },
  ], { duration: 900 });
  shout(portrait, words[said % words.length]);
}

// In the coordinates of the stage.
function boxOf(element, box = element.getBoundingClientRect()) {
  const stage = $('stage').getBoundingClientRect();
  const scale = stage.width / 1280;
  return { left: (box.left - stage.left) / scale, top: (box.top - stage.top) / scale, right: (box.right - stage.left) / scale, bottom: (box.bottom - stage.top) / scale };
}
const shared = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

// Everything there is to read or to look at, which a bubble should leave alone.
function busyPlaces() {
  const places = [$('emcee').querySelector('.body'), ...$('shouts').children].map((one) => boxOf(one));
  if ($('caption').classList.contains('on')) places.push(boxOf($('caption')));
  const range = document.createRange();
  for (const one of $(scene).querySelectorAll('*')) {
    const words = [...one.childNodes].filter((node) => node.nodeType === 3 && node.textContent.trim());
    const isPicture = one.matches('img, .face, .prop');
    if ((!words.length && !isPicture) || !isSeen(one)) continue;
    if (isPicture) places.push(boxOf(one));
    for (const node of words) {
      range.selectNodeContents(node);
      places.push(...[...range.getClientRects()].map((box) => boxOf(one, box)));
    }
  }
  return places;
}

// A small bubble next to a photo, on the side where it hides the least. It follows the photo.
async function shout(portrait, words) {
  const bubble = make('div', 'shout', words);
  const busy = busyPlaces();
  const { offsetWidth: size } = portrait;
  bubble.style.fontSize = `${Math.min(30, Math.max(17, size * 0.15))}px`;
  $('shouts').append(bubble);
  const { offsetWidth: width, offsetHeight: height } = bubble;
  const box = boxOf(portrait);
  const x = (box.left + box.right) / 2;
  const y = (box.top + box.bottom) / 2;
  const spots = [
    ['up right', size * 0.28, -size * 0.5 - height - 6],
    ['up left', -size * 0.28 - width, -size * 0.5 - height - 6],
    ['right', size * 0.5 + 14, -size * 0.2 - height / 2],
    ['left', -size * 0.5 - 14 - width, -size * 0.2 - height / 2],
  ].map(([side, dx, dy]) => {
    const place = { left: x + dx, top: y + dy, right: x + dx + width, bottom: y + dy + height };
    const outside = width * height - shared(place, { left: 8, top: 8, right: 1272, bottom: 650 });
    return { side, dx, dy, cost: outside * 6 + busy.reduce((sum, one) => sum + shared(place, one), 0) };
  }).sort((a, b) => a.cost - b.cost);
  const [{ side, dx, dy }] = spots;
  bubble.className = `shout ${side}`;
  const until = performance.now() + 1900;
  const home = scene;
  while (performance.now() < until && portrait.isConnected && scene === home) {
    const now = boxOf(portrait);
    bubble.style.left = `${(now.left + now.right) / 2 + dx}px`;
    bubble.style.top = `${(now.top + now.bottom) / 2 + dy}px`;
    await new Promise(requestAnimationFrame);
  }
  await move(bubble, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 });
  bubble.remove();
}
