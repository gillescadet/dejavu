import { landscape, lights, snowCap } from '/shared/christmas.js';
import { avatarSvg } from '/shared/faces.js';
import { connect } from '/shared/live.js';
import { garble, SABOTAGES, SHIELD } from '/shared/sabotage.js';
import { fitStage } from '/shared/stage.js';
import { Effects } from '/tv/effects.js';
import { Sound } from '/tv/sound.js';

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const LIGHTS_PER_PICTURE = 13;
const RING = ['#FFD84D', '#FF9A3C', '#FF9EC4', '#A9DDF7'];
const BALLOONS = ['#FF9EC4', '#A9DDF7', '#FF9A3C', '#FFD84D', '#FFFFFF'];
const COLUMNS = [['#FFD84D', '#0B2C3D'], ['#FF9A3C', '#0B2C3D'], ['#FF9EC4', '#0B2C3D'], ['#0C4A44', '#FFFFFF'], ['#FFFFFF', '#0B2C3D'], ['#C4213C', '#FFFFFF']];
// How big balloons are and where they rest on each side of the picture, so that every guess
// of a full table can be read at once. [x, y] within a side; the right side mirrors the left.
const LAYOUTS = [
  { players: 6, width: 186, places: [[12, 10], [28, 205], [12, 400]] },
  { players: 8, width: 150, places: [[2, 10], [74, 140], [2, 270], [74, 400]] },
  { players: 12, width: 124, places: [[2, 8], [102, 88], [2, 178], [102, 258], [2, 348], [102, 428]] },
  { players: Infinity, width: 110, places: [0, 1, 2, 3, 4].flatMap((row) => [[2, 6 + row * 118], [114, 6 + row * 118]]) },
];
const JOKERS = {
  double: { title: 'Double', text: 'Everything you win in the next round counts twice', color: '#FF9A3C', path: '<path d="M6 14L16 26M16 14L6 26M24 16C25 10 35 11 34 18C33 22 26 24 24 28H35"/>' },
  whisper: { title: 'Whisper', text: 'Secret clues for a whole round, for half the points', color: '#A9DDF7', path: '<path d="M6 8H34V27H20L12 34V27H6ZM14 18H14.1M20 18H20.1M26 18H26.1"/>' },
  sabotage: { title: 'Sabotage', text: 'Play a trick on a rival, or raise your shield', color: '#FF9EC4', path: '<circle cx="20" cy="20" r="14"/><path d="M10 10L30 30"/>' },
};
const VOTE_COLORS = ['#FFD84D', '#FF9A3C', '#FF9EC4', '#A9DDF7']; // the same on the phones
const QUIPS = [
  'Mixing the colours…', 'Please do not lick the paint.', 'The painter asks for one more cookie.',
  'Is that a masterpiece or a mistake?', 'Hold your balloons, nearly there.', 'Real art takes at least half a minute.',
];

const effects = new Effects($('fx'));
const sound = new Sound();
let view = null;
let scene = null;
let endsAt = 0;
let lastTick = null;
let showing = null; // what the reveal, leaderboard or podium scene currently displays
const balloons = new Map(); // guess id -> what is needed to animate it

fitStage($('stage'));
decorate();
buildPaints();
const ring = buildRing();

const live = connect({
  onMessage(message) {
    if (message.type === 'tv') render(message.view);
    if (message.type === 'toast') toast(message.text);
    if (message.type === 'say') say(message);
    if (message.type === 'sample') sample(message);
  },
});

// ---- Host controls

const host = (action) => live.send({ type: 'host', action });
const isIdle = () => ['lobby', 'podium'].includes(view?.phase);

$('start').onclick = () => host('start');
$('continue').onclick = () => host('continue');
$('pause').onclick = () => host(view.paused ? 'resume' : 'pause');
$('skip').onclick = () => host('skip');
$('finish').onclick = () => { if (confirm('End the game now and show the podium?')) host('finish'); };
$('reset').onclick = () => { if (confirm('Go back to the welcome page? This game stops and all scores return to zero. Players stay registered.')) host('reset'); };
$('mute').onclick = () => host('mute');
// ---- The host's voice

$('lobbyVoice').onclick = openVoices;
$('voicesDone').onclick = closeVoices;

async function openVoices() {
  $('voices').hidden = false;
  $('voicesText').textContent = 'Click a voice to hear it. The last one you click will host the game.';
  const { voices, current } = await (await fetch('/api/voices')).json();
  $('voiceList').replaceChildren(...voices.map(({ id, name, style }) => {
    const button = make('button', '');
    button.type = 'button';
    button.append(make('strong', '', name), make('span', '', style));
    button.setAttribute('aria-pressed', id === current);
    button.onclick = () => chooseVoice(id, name, button);
    return button;
  }));
}

function closeVoices() {
  sound.hush();
  $('voices').hidden = true;
}

// The host chose a voice on their phone.
function sample({ name, url, spare }) {
  if (view?.phase !== 'lobby') return;
  toast(spare ? 'ElevenLabs is not answering: this is the Mac’s own voice' : `${name} will host the game`);
  if (!$('voices').hidden) openVoices();
  sound.say(url).catch(() => {});
}

let talking = null;
async function chooseVoice(id, name, button) {
  sound.hush();
  talking = id;
  for (const other of $('voiceList').children) {
    other.setAttribute('aria-pressed', other === button);
    other.classList.remove('talking');
  }
  $('voicesText').textContent = `${name} is getting ready…`;
  const response = await fetch('/api/voices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
  const { url, spare, error } = await response.json();
  if (talking !== id || $('voices').hidden) return; // another one was clicked meanwhile
  $('voicesText').textContent = error ?? (spare ? 'ElevenLabs is not answering, so this is the Mac’s own voice. Try again in a minute.' : `${name} will host the game.`);
  if (!url) return;
  button.classList.add('talking');
  await sound.say(url).catch(() => {});
  button.classList.remove('talking');
}

$('curtain').onclick = () => {
  sound.unlock();
  sound.fanfare();
  $('curtain').remove();
  updateMusic();
};
document.addEventListener('keydown', (event) => {
  if (!$('voices').hidden) return event.key === 'Escape' ? closeVoices() : undefined;
  if (event.repeat || event.metaKey || event.ctrlKey || event.target.closest('button')) return;
  const key = event.key.toLowerCase();
  if (key === 'f') (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
  if (key === 'm') $('mute').click();
  if (key === 'n') host('skip');
  if (key === ' ') host(isIdle() ? 'start' : view.paused ? 'resume' : 'pause');
});
let hideControls;
document.addEventListener('mousemove', () => {
  $('controls').classList.add('on');
  clearTimeout(hideControls);
  hideControls = setTimeout(() => $('controls').classList.remove('on'), 2500);
});

// ---- Rendering

function render(next) {
  const previous = view;
  view = next;
  endsAt = performance.now() + next.remaining;
  $('paused').hidden = !next.paused;
  $('start').hidden = !isIdle();
  $('start').disabled = next.players.length === 0;
  $('continue').hidden = !next.resumeAt;
  $('continue').textContent = `Continue from round ${next.resumeAt}`;
  $('start').textContent = next.resumeAt ? 'Start again' : next.phase === 'podium' ? 'Play again' : 'Start the game';
  for (const id of ['pause', 'skip', 'finish']) $(id).hidden = isIdle();
  $('reset').hidden = next.phase === 'lobby';
  $('pause').textContent = next.paused ? 'Resume' : 'Pause';
  $('mute').textContent = next.muted ? 'Unmute voice' : 'Mute voice';
  if (next.muted) sound.hush();
  effects.snowing = ['lobby', 'waiting', 'gift', 'show', 'intro', 'leaderboard', 'podium'].includes(next.phase);

  if (next.phase !== previous?.phase) showing = null;
  if (next.phase !== 'show') $('show').hidden = true;
  if (next.phase !== 'lobby' && !$('voices').hidden) closeVoices(); // the game was started from a phone
  if (next.phase === 'lobby' && previous && previous.phase !== 'lobby') {
    sound.hush();
    effects.clear();
    $('caption').classList.remove('on');
  }
  ({ lobby: renderLobby, waiting: renderWaiting, gift: renderGift, show: renderShow, intro: renderIntro, playing: renderPlaying, reveal: renderReveal, leaderboard: renderLeaderboard, podium: renderPodium })[next.phase](previous);
  updateMusic();
}

function updateMusic() {
  if (view?.phase === 'playing' && !view.paused) sound.play(view.frame ?? 1);
  else sound.stop();
}

// Opens a scene as a circle growing from a point. The old scene stays underneath until covered.
function enter(id, x = 640, y = 360) {
  if (scene === id) return;
  for (const element of document.querySelectorAll('.scene.leaving')) element.classList.remove('leaving');
  if (scene) {
    $(scene).classList.remove('on');
    $(scene).classList.add('leaving');
    const old = scene;
    setTimeout(() => $(old).classList.remove('leaving'), 800);
  }
  $(id).style.setProperty('--x', `${x}px`);
  $(id).style.setProperty('--y', `${y}px`);
  $(id).classList.remove('leaving');
  $(id).classList.add('on');
  scene = id;
}

function face(player) {
  const element = document.createElement('span');
  element.className = 'face';
  if (player.hasSelfie) element.append(Object.assign(new Image(), { src: `/api/players/${player.id}/selfie?v=${player.faceVersion}`, alt: '' }));
  else element.innerHTML = avatarSvg(player.avatar);
  return element;
}

function make(tag, className, text) {
  return Object.assign(document.createElement(tag), { className, textContent: text ?? '' });
}

const findPlayer = (id) => view.players.find((player) => player.id === id);

function renderLobby() {
  enter('lobby');
  const { players } = view;
  $('lobbyText').textContent = players.length
    ? `${plural(players.length, 'player')}, ${plural(view.total, 'round')}. Scan your code to join!`
    : 'Register on the MacBook, then scan your code';
  $('lobbyFaces').style.setProperty('--size', `${players.length <= 6 ? 150 : players.length <= 12 ? 118 : 92}px`);
  const known = new Set([...$('lobbyFaces').children].map(({ dataset }) => dataset.id));
  if (players.length === known.size && players.every(({ id }) => known.has(id))) return;
  $('lobbyFaces').replaceChildren(...[...players].sort((a, b) => a.name.localeCompare(b.name)).map((player, index) => {
    const guest = make('div', known.has(player.id) ? 'guest' : 'guest new');
    guest.dataset.id = player.id;
    guest.style.animationDelay = known.has(player.id) ? `${-index * 0.7}s` : '';
    guest.append(face(player), player.name);
    return guest;
  }));
  if (players.some(({ id }) => !known.has(id))) sound.join();
}

function decorate() {
  const put = (id, html) => $(id).insertAdjacentHTML('afterbegin', html);
  const cosy = lights(1280, 5);
  put('lobby', landscape({ back: '#1D6A61', trees: [[96, 150, 1.15, '#145B53'], [208, 162, 0.8, '#145B53'], [1080, 146, 0.85, '#145B53'], [1190, 160, 1.3, '#145B53']] }) + cosy);
  put('waiting', landscape({ back: '#1B4A63', snow: '#A9DDF7', height: 170, trees: [[120, 130, 1, '#0C4A44'], [1150, 128, 1.15, '#0C4A44'], [1050, 140, 0.7, '#0C4A44']] }));
  put('intro', landscape({ back: '#FFE58A', trees: [[110, 156, 1.25], [1170, 150, 1.4], [1050, 160, 0.8]] }) + lights(1280, 5, { wire: '#3B1700' }));
  put('playing', landscape({ back: '#0F574F', snow: '#125F57', height: 190, trees: [[70, 150, 1.1, '#145B53'], [180, 166, 0.75, '#145B53'], [1210, 150, 1.2, '#145B53'], [1110, 164, 0.7, '#145B53']] }));
  put('gift', landscape({ back: '#1D6A61', trees: [[110, 152, 1.3, '#145B53'], [1165, 150, 1.4, '#145B53'], [1060, 162, 0.8, '#145B53']] }) + cosy);
  put('vote', lights(1280, 5));
  put('win', '<div class="rays"></div>');
  put('nobody', landscape({ back: '#1B4A63', snow: '#FFFFFF', height: 150 }));
  put('leaderboard', landscape({ back: '#C9EBFB', height: 260 }) + lights(1280, 5, { wire: '#0B2C3D' }));
  put('podium', landscape({ back: '#D94A60', trees: [[92, 156, 1.5], [1188, 156, 1.5]] }) + cosy);
  $('curtain').insertAdjacentHTML('afterbegin', cosy);
}

// The round timer: fairy lights around the picture, one colour per picture, going out one by one.
function buildRing() {
  const box = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  for (const [name, value] of Object.entries({ x: 13, y: 13, width: 780, height: 530, rx: 50, fill: 'none', stroke: '#1D6A61', 'stroke-width': 9 })) box.setAttribute(name, value);
  $('ring').append(box);
  const total = box.getTotalLength();
  const count = RING.length * LIGHTS_PER_PICTURE;
  return Array.from({ length: count }, (_, index) => {
    const { x, y } = box.getPointAtLength(((index + 0.5) / count) * total);
    const color = RING[Math.floor(index / LIGHTS_PER_PICTURE)];
    const light = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    light.innerHTML = `<circle cx="${x}" cy="${y}" r="17" fill="${color}" opacity=".28"/><circle cx="${x}" cy="${y}" r="9.5" fill="${color}"/><circle cx="${x - 3}" cy="${y - 3}" r="2.6" fill="#FFFFFF" opacity=".8"/>`;
    $('ring').append(light);
    return light;
  });
}

function buildPaints() {
  $('paints').replaceChildren(...['#E0314B', '#1F8A70', '#FF9A3C', '#FF9EC4', '#A9DDF7'].map((color, index) => {
    const paint = make('div', 'paint');
    paint.style.animationDelay = `${-index * 0.9}s`;
    paint.innerHTML = `<svg aria-hidden="true" viewBox="0 0 150 300">
      <path d="M75 -40V138" stroke="#FFF6DD" stroke-width="3"/>
      <circle cx="75" cy="222" r="68" fill="none" stroke="#FFF6DD" stroke-width="3" stroke-dasharray="4 11" stroke-linecap="round" opacity=".6"/>
      <g class="fill"><circle cx="75" cy="222" r="70" fill="${color}"/><path d="M9 200Q75 236 141 200L145 222Q75 262 5 222Z" fill="#FFFFFF" opacity=".85"/><path d="M75 172L79 183L91 183L82 190L85 201L75 194L65 201L68 190L59 183L71 183Z" fill="#FFFFFF" opacity=".85"/></g>
      <rect x="60" y="138" width="30" height="20" rx="6" fill="#FFD84D"/>
      <ellipse class="shine" cx="44" cy="190" rx="9" ry="16" fill="#FFFFFF" transform="rotate(35 44 190)"/>
      <g class="brush" style="animation-delay:${-index * 0.37}s"><rect x="70" y="176" width="10" height="52" rx="5" fill="#FF9A3C"/><path d="M66 228H84L82 246C80 258 70 258 68 246Z" fill="${color}" stroke="#FFF6DD" stroke-width="3"/></g>
    </svg>`;
    return paint;
  }));
}

function renderWaiting(previous) {
  if (scene !== 'waiting') {
    for (const paint of $('paints').children) paint.classList.remove('full');
    $('waitingTitle').textContent = view.number === 0 ? 'How to play' : 'The painter is at work';
    if (view.number === 0) $('waitingText').textContent = 'Phones at the ready…';
    else cycleQuips();
  }
  enter('waiting');
  [...$('paints').children].forEach((paint, index) => paint.classList.toggle('full', index < view.painted));
  if (view.painted > (previous?.phase === 'waiting' ? previous.painted : 0)) sound.inflate();
}

async function cycleQuips() {
  await Promise.resolve(); // let enter() change the scene first
  const lines = [...QUIPS].sort(() => Math.random() - 0.5);
  for (let i = 0; scene === 'waiting'; i += 1) {
    showWaitingText(lines[i % lines.length]);
    await wait(4500);
  }
}

function showWaitingText(text) {
  $('waitingText').textContent = text;
  if (!calm) $('waitingText').animate([{ opacity: 0, transform: 'translateY(24px)' }, { opacity: 1, transform: 'none' }], { duration: 400, easing: 'ease-out' });
}

// ---- Jokers and sabotages, between two rounds

function renderGift() {
  if (showing) return;
  showing = view.gift;
  const joker = JOKERS[view.gift.joker];
  $('giftOver').textContent = joker ? 'A new joker is on your phones!' : 'Santa has a soft heart';
  $('giftBadge').hidden = !joker;
  if (joker) {
    $('giftBadge').style.background = joker.color;
    $('giftBadge').innerHTML = `<svg aria-hidden="true" viewBox="0 0 40 40">${joker.path}</svg>`;
  }
  $('giftFaces').replaceChildren(...view.gift.players.map((player) => {
    const guest = make('div', 'guest');
    guest.append(face(player), player.name);
    return guest;
  }));
  $('giftTitle').textContent = joker?.title ?? 'Your jokers are back!';
  $('giftText').textContent = joker?.text ?? 'Pick one on your phone, then tap Ready';
  $('giftTricks').textContent = view.gift.joker === 'sabotage' ? [...Object.values(SABOTAGES), SHIELD].map(({ icon }) => icon).join(' ') : '';
  enter('gift');
  setTimeout(() => sound.prize(), 400);
}

function renderIntro() {
  if (showing === 'intro') return;
  showing = 'intro';
  const { twist, category } = view;
  const aboutPlayer = category?.id === 'player';
  $('introOver').textContent = view.final ? 'Last round! Everything counts double' : `Round ${view.number} of ${view.total}`;
  // What to look for is the biggest thing on the screen, on one line.
  const title = category?.title ?? `Round ${view.number}`;
  $('introTitle').textContent = title;
  $('introTitle').style.fontSize = `${Math.min(twist ? 104 : 150, 2050 / title.length)}px`;
  $('introIcon').textContent = category?.icon ?? '';
  $('introIcon').hidden = aboutPlayer;
  $('introFaces').hidden = !aboutPlayer;
  if (aboutPlayer) {
    // Every player, whoever has already had a round: the faces must not give anything away.
    const perRow = !twist && view.players.length > 10 ? Math.ceil(view.players.length / 2) : view.players.length; // two rows when there is room
    $('introFaces').style.setProperty('--size', `${Math.min(twist ? 92 : perRow < view.players.length ? 104 : 150, Math.floor(1160 / perRow) - 10)}px`);
    $('introFaces').style.maxWidth = `calc((var(--size) + 10px) * ${perRow})`;
    $('introFaces').replaceChildren(...view.players.map((player, index) => {
      const portrait = face(player);
      portrait.style.animationDelay = `${index * -0.35}s`;
      return portrait;
    }));
  }
  $('intro').classList.toggle('about-player', aboutPlayer);
  $('intro').classList.toggle('twisted', Boolean(twist));
  $('introTwist').hidden = !twist;
  if (twist) {
    $('introTwist').querySelector('h2').textContent = twist.title;
    $('introTwist').querySelector('p').textContent = twist.text;
  }
  enter('intro');
  setTimeout(() => sound.slam(), 450);
  if (twist) setTimeout(() => sound.slam(), 1400);
}

// ---- Playing

function renderPlaying(previous) {
  if (view.vote) return renderVote();
  const { frame, frames, picture, value, twist } = view;
  if (scene !== 'playing') {
    clearBalloons();
    $('picture').removeAttribute('src');
    $('under').removeAttribute('src');
    enter('playing');
  }
  if ($('picture').getAttribute('src') !== picture) {
    showPicture(picture);
    $('points').classList.remove('bump');
    void $('points').offsetWidth; // restart the animation
    $('points').classList.add('bump');
  }
  $('points').textContent = plural(value, 'point');
  $('roundText').textContent = `${view.final ? 'Last round, double points' : `Round ${view.number} of ${view.total}`}\nPicture ${frame + 1} of ${frames}`;
  $('rule').textContent = twist ? `${twist.title}: ${twist.text}` : '';
  $('review').textContent = view.review ? `★☆☆☆☆  “${view.review}”` : '';
  $('category').textContent = view.category ? `${view.category.icon} ${view.category.title}` : '';
  $('playing').classList.toggle('about-player', view.category?.id === 'player');
  for (const guess of view.balloons) {
    if (!balloons.has(guess.id) && !guess.popped) launch(guess);
    const balloon = balloons.get(guess.id);
    if (guess.popped && balloon) balloon.popAt ??= Math.max(performance.now(), balloon.born + 900);
  }
  // A guess the referee could not read floats away instead of popping: it may have been right.
  const listed = new Set(view.balloons.map(({ id }) => id));
  for (const [id, balloon] of balloons) if (!listed.has(id)) balloon.leftAt ??= performance.now();
  if (previous?.phase === 'playing' && previous.frame !== frame) lastTick = null;
}

async function showPicture(url) {
  const image = $('picture');
  const isFirst = !image.getAttribute('src');
  if (!isFirst) $('under').src = image.src;
  image.classList.remove('arriving');
  image.src = url;
  await image.decode().catch(() => {});
  void image.offsetWidth; // restart the animation
  image.classList.add('arriving');
  sound.picture();
}

function drawRing(left) {
  const { frame, duration } = view;
  const share = duration ? Math.min(1, left / duration) : 0;
  const out = Math.min(frame + 1 - share, RING.length) * LIGHTS_PER_PICTURE; // how many lights are out
  ring.forEach((light, index) => {
    light.classList.toggle('lit', index >= Math.floor(out));
    light.classList.toggle('next', index === Math.floor(out) && !view.paused && !view.drying);
  });
}

function drawClock() {
  const left = view.paused ? view.remaining : Math.max(0, endsAt - performance.now());
  const seconds = Math.ceil(left / 1000);
  if (view.vote) $('voteBar').style.width = `${view.duration ? (left / view.duration) * 100 : 0}%`;
  else if (view.phase === 'playing') {
    drawRing(left);
    const isLast = view.nextValue === null;
    $('nextText').textContent = view.drying ? 'The next picture\nis still drying…' : view.closing ? 'Checking the\nlast balloons…' : `${isLast ? 'The answer' : plural(view.nextValue, 'point')} in\n${plural(seconds, 'second')}`;
    // Ticks just before the wrong balloons start to pop.
    const share = view.duration ? left / view.duration : 0;
    if (share > 0.3 && share <= 0.55 && seconds !== lastTick && !view.paused && !view.closing) {
      lastTick = seconds;
      sound.tick();
    }
  }
}

// ---- Balloons

function launch(guess) {
  const player = findPlayer(guess.playerId) ?? { id: guess.playerId, name: guess.name, avatar: null, hasSelfie: true };
  const { width, places } = LAYOUTS.find((layout) => view.players.length <= layout.players);
  const flying = [...balloons.values()].filter(({ gone }) => !gone);
  const crowd = (test) => flying.filter(test).length;
  // The emptier side first, then a free place on it, at random.
  const side = Math.sign(crowd((other) => other.side === 0) - crowd((other) => other.side === 1)) || Math.random() - 0.5;
  const right = side > 0 ? 1 : 0;
  const place = places.map((_, index) => index).sort(() => Math.random() - 0.5)
    .sort((a, b) => crowd((other) => other.side === right && other.place === a) - crowd((other) => other.side === right && other.place === b))[0];
  const color = BALLOONS[Math.max(0, view.players.findIndex(({ id }) => id === player.id)) % BALLOONS.length];

  const element = make('div', 'balloon');
  element.style.setProperty('--w', `${width}px`);
  // Shorter guesses are larger, but the longest word must fit on one line.
  const longest = Math.max(...guess.text.split(' ').map((word) => word.length));
  element.style.setProperty('--text', `${Math.max(9, Math.min(width * (guess.text.length > 22 ? 0.1 : guess.text.length > 11 ? 0.12 : 0.145), (width * 1.36) / longest))}px`);
  const skin = make('div', 'skin');
  skin.style.background = color;
  skin.append(face(player), make('strong', '', guess.text), make('small', '', guess.pranks ? `${guess.name} ${guess.pranks}` : guess.name));
  element.append(skin);
  element.insertAdjacentHTML('beforeend', `<svg class="string" aria-hidden="true" viewBox="0 0 94 60"><path d="M37 11L47 0L57 11Z" fill="${color}"/><path d="M47 11C33 26 61 40 47 58" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/></svg>`);
  $('balloons').append(element);

  const [inset, y] = places[place];
  const x = right ? 1280 - width - inset : inset;
  balloons.set(guess.id, { element, player, color, width, side: right, place, x, y, phase: Math.random() * 6, born: performance.now(), popAt: null, gone: false });
}

function drawBalloons(now) {
  for (const balloon of balloons.values()) {
    if (balloon.gone || balloon.held) continue;
    const age = (now - balloon.born) / 1000;
    const arrival = 1 - (1 - Math.min(1, age / 1.3)) ** 3;
    const away = balloon.leftAt ? ((now - balloon.leftAt) / 1000) ** 2 * 260 : 0;
    if (away > 1000) { balloon.gone = true; balloon.element.remove(); continue; }
    const x = balloon.x + Math.sin(age * 1.3 + balloon.phase) * 4;
    const y = 740 + (balloon.y - 740) * arrival + Math.sin(age * 1.7 + balloon.phase) * 5 - away;
    balloon.element.style.transform = `translate(${x}px, ${y}px) rotate(${Math.sin(age * 1.3 + balloon.phase) * 3}deg)`;
    balloon.at = { x, y };
    if (balloon.popAt && now >= balloon.popAt) popBalloon(balloon);
  }
}

function popBalloon(balloon) {
  balloon.gone = true;
  balloon.element.remove();
  const { x, y } = balloon.at;
  const size = balloon.width * 0.42;
  effects.pop(x + balloon.width / 2, y + balloon.width * 0.55, balloon.color);
  sound.pop();
  if (calm) return;
  // The face loses its balloon and tumbles off the screen.
  const fallen = face(balloon.player);
  fallen.classList.add('falling');
  Object.assign(fallen.style, { left: `${x + (balloon.width - size) / 2}px`, top: `${y + balloon.width * 0.1}px`, width: `${size}px`, height: `${size}px` });
  $('balloons').append(fallen);
  const spin = Math.random() < 0.5 ? -400 : 400;
  fallen.animate([
    { transform: 'none', easing: 'cubic-bezier(.2, .8, .4, 1)' },
    { transform: `translateY(-46px) rotate(${spin * 0.15}deg)`, offset: 0.25, easing: 'cubic-bezier(.5, 0, .9, .5)' },
    { transform: `translateY(${760 - y}px) rotate(${spin}deg)` },
  ], { duration: 1300 }).onfinish = () => fallen.remove();
}

// The balloon did not pop: it was right.
function gild(balloon, index) {
  balloon.element.classList.add('gold');
  if (balloon.at) effects.pop(balloon.at.x + balloon.width / 2, balloon.at.y + balloon.width * 0.55, '#FFD84D');
  sound.found(index);
}

function clearBalloons() {
  balloons.clear();
  $('balloons').replaceChildren();
}

// ---- Who said that?

function renderVote() {
  const { vote, picture } = view;
  if (scene !== 'vote' || showing !== picture) {
    showing = picture;
    $('votePicture').src = picture;
    $('voteOver').textContent = `${view.final ? 'Last round, double points' : `Round ${view.number} of ${view.total}`} · Who said that?`;
    writeTitle(vote.question);
    $('voteQuote').textContent = '';
    $('voteResult').textContent = 'Pick a name on your phone!';
    $('voteFaces').className = '';
    $('voteFaces').replaceChildren(...vote.faces.map(({ id, name }, index) => {
      const card = make('div', 'suspect');
      card.dataset.id = id;
      card.style.background = VOTE_COLORS[index];
      card.append(face(findPlayer(id)), make('strong', '', name), make('div', 'voters'));
      return card;
    }));
    enter('vote');
    sound.picture();
  }
  showQuote(vote.quote);
}

function writeTitle(text) {
  $('voteQuestion').textContent = text;
  $('voteQuestion').style.fontSize = `${text.length <= 34 ? 66 : text.length <= 46 ? 54 : 46}px`;
}

function showQuote(quote) {
  if (!quote || $('voteQuote').textContent) return;
  $('voteQuote').textContent = `“${quote}”`;
  if (!calm) $('voteQuote').animate([{ transform: 'translateX(-50%) scale(.3) rotate(-6deg)', opacity: 0 }, { transform: 'translateX(-50%) scale(1.08)', opacity: 1, offset: 0.7 }, { transform: 'translateX(-50%)' }], { duration: 500, easing: 'ease-out' });
  sound.inflate();
}

// The voters gather under the face they picked, then the one who said it lights up.
async function renderUnmask() {
  if (showing?.vote) return;
  const { result } = view;
  if (scene !== 'vote') { // the TV was opened during the reveal
    view = { ...view, vote: result.vote, picture: result.picture };
    renderVote();
  }
  showing = result;
  const { vote, finders, subject } = result;
  showQuote(vote.quote);
  $('voteBar').style.width = '0';
  $('voteResult').textContent = '';
  writeTitle('And it was…');
  sound.stop();
  sound.drumroll(2.2);
  const card = (id) => $('voteFaces').querySelector(`[data-id="${id}"]`);
  for (const { id, vote: picked } of vote.votes) {
    card(picked)?.querySelector('.voters').append(face(findPlayer(id)));
    await wait(Math.min(180, 1600 / vote.votes.length));
  }
  await wait(2500 - Math.min(180 * vote.votes.length, 1600));
  if (showing !== result) return;
  $('voteFaces').className = 'known';
  card(subject.id).classList.add('guilty');
  writeTitle(`It was ${subject.name}!`);
  const lines = [
    finders.length ? `${plural(finders.length, 'player')} got it: ${finders[0].points > 0 ? `+${Math.min(...finders.map(({ points }) => points))} each` : ''}` : 'Nobody got it!',
    subject.fooled ? `${subject.name} fooled ${subject.fooled}: +${subject.points}` : `${subject.name} fooled nobody`,
  ];
  $('voteResult').textContent = lines.join('\n');
  sound.fanfare();
  const box = card(subject.id).getBoundingClientRect();
  const stage = $('stage').getBoundingClientRect();
  effects.burst(((box.left + box.width / 2 - stage.left) / stage.width) * 1280, ((box.top + box.height / 2 - stage.top) / stage.height) * 720);
}

// ---- Reveal

async function renderReveal() {
  if (view.result.vote) return renderUnmask();
  if (showing) return renderPrizes();
  const { result } = view;
  showing = result;
  const { winner, finders } = result;
  for (const prizes of document.querySelectorAll('.prizes')) prizes.replaceChildren();
  const animated = scene === 'playing' && !calm;
  sound.stop();
  if (animated) {
    const right = new Set(finders.map(({ guessId }) => guessId));
    for (const [id, balloon] of balloons) if (!right.has(id)) balloon.popAt ??= performance.now();
  }

  if (!winner) {
    $('nobodyTitle').textContent = 'Nobody got it!';
    $('nobodyPicture').src = result.picture;
    $('nobodyAnswer').textContent = result.answer;
    if (animated) await wait(700);
    if (showing !== result) return;
    sound.nobody();
    enter('nobody');
    return renderPrizes();
  }

  const others = finders.slice(1);
  $('winFace').replaceChildren(face(findPlayer(winner.id)));
  $('winTitle').textContent = `${winner.name}\n${others.length ? 'was first!' : 'got it!'}`;
  $('winTitle').style.setProperty('--big', `${winner.name.length > 11 ? 60 : winner.name.length > 7 ? 76 : 92}px`);
  $('winPoints').textContent = `${plural(winner.points, 'point')} on picture ${winner.frame + 1}`;
  $('winOthers').replaceChildren(...(others.length ? [make('span', 'label', 'Also right'), ...others.map((other) => {
    const item = make('span', 'other');
    item.append(face(findPlayer(other.id)), `+${other.points}`);
    return item;
  })] : []));
  $('winOthers').classList.toggle('many', others.length > 8);
  $('winExtra').textContent = winner.thief ? `🦝 ${winner.thief} runs off with half!` : '';
  $('winPicture').src = result.picture;
  $('winAnswer').textContent = result.answer;

  // The balloons still flying turn to gold. The first one then floats to the middle, swells,
  // and bursts into the win scene.
  if (animated) {
    await wait(350);
    for (const [index, finder] of finders.entries()) {
      if (showing !== result) return;
      if (balloons.has(finder.guessId)) gild(balloons.get(finder.guessId), index);
      await wait(Math.min(260, 1100 / finders.length));
    }
    await wait(650);
    if (showing !== result) return;
    if (!balloons.has(winner.guessId)) launch({ id: winner.guessId, playerId: winner.id, name: winner.name, text: winner.text });
    const balloon = balloons.get(winner.guessId);
    balloon.held = true;
    balloon.element.classList.add('chosen', 'gold');
    const from = balloon.at ?? { x: balloon.x, y: 740 };
    const x = 640 - balloon.width / 2;
    const y = 300 - balloon.width / 2;
    const size = 186 / balloon.width;
    sound.drumroll(1.3);
    await balloon.element.animate([
      { transform: `translate(${from.x}px, ${from.y}px)` },
      { transform: `translate(${x}px, ${y}px) scale(${1.7 * size})`, offset: 0.75 },
      { transform: `translate(${x}px, ${y}px) scale(${2.5 * size})` },
    ], { duration: 1400, easing: 'ease-in-out', fill: 'forwards' }).finished;
  }
  if (showing !== result) return; // the host skipped ahead
  sound.pop();
  sound.fanfare();
  enter('win', 640, 300);
  effects.burst(640, 300);
  renderPrizes();
  for (let i = 0; i < 10 && showing === result; i += 1) {
    effects.rain(10);
    await wait(450);
  }
}

// The jury needs a moment, so its prizes join the win (or nobody) scene when they are ready.
async function renderPrizes() {
  if (scene !== 'win' && scene !== 'nobody') return;
  const box = $(scene).querySelector('.prizes');
  const { funniest, silly } = view.result;
  if (box.childElementCount || !(funniest || silly.length)) return;
  if (funniest) box.append(prizeCard('funniest', 'Funniest', '😂', [face(findPlayer(funniest.id))], `“${funniest.text}”`, `${funniest.name} +${funniest.points}`));
  if (silly.length) {
    const naughty = [...new Set(silly.map(({ id }) => id))];
    const names = naughty.map((id) => findPlayer(id).name);
    box.append(prizeCard('coal', 'Coal: −10', '🪨', naughty.slice(0, 1).map((id) => face(findPlayer(id))), silly.slice(0, 2).map(({ text }) => `“${text}”`).join(', ') + (silly.length > 2 ? '…' : ''), `${names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(' and ')}`));
  }
  await wait(900); // after the scene has opened
  for (const card of [...box.children]) {
    card.classList.add('on');
    sound.prize();
    await wait(700);
  }
}

function prizeCard(kind, title, emoji, faces, said, who) {
  const card = make('div', `prize ${kind}`);
  const portrait = make('div', 'portrait');
  portrait.append(...faces, make('span', 'emoji', emoji));
  const words = make('div', 'words');
  words.append(make('h3', '', title), make('p', 'said', said), make('p', 'who', who));
  card.append(portrait, words);
  return card;
}

// ---- Leaderboard

function renderLeaderboard() {
  if (!showing) buildLeaderboard();
  const { ready, missing, final, painted } = view;
  for (const element of document.querySelectorAll('.leaderboard [data-id]')) element.classList.toggle('is-ready', ready.includes(element.dataset.id));
  const status = final ? 'The podium is next!'
    : missing.length === 0 ? 'Everyone is ready!'
      : missing.length <= 2 ? `Waiting for ${missing.join(' and ')}`
        : `${ready.length} of ${ready.length + missing.length} are ready`;
  const advice = final ? '' : painted < view.toPaint ? `${painted} of ${plural(view.toPaint, 'picture')} painted` : 'Tap Ready on your phone';
  const left = view.total - view.number;
  const ahead = final ? '' : left === 1 ? 'Only the last round to go!' : `${left} rounds to go`;
  $('boardNext').replaceChildren(make('strong', '', ahead), `${status}\n${advice}`);
}

const TICK = '<span class="tick"><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 11L8 16L17 5" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';

function buildLeaderboard() {
  const rows = view.leaderboard;
  showing = rows;
  const title = headline(rows);
  $('boardTitle').textContent = title;
  $('boardTitle').style.fontSize = `${Math.min(56, 1400 / title.length)}px`;
  const inColumns = rows.length > 8 ? 7 : rows.length;
  const width = rows.length > 8 ? 860 : 1168;
  const gap = 14;
  const each = Math.min(210, (width - gap * (inColumns - 1)) / inColumns);
  const margin = 56 + (width - each * inColumns - gap * (inColumns - 1)) / 2;
  const top = Math.max(1, ...rows.map(({ score, gain }) => Math.max(score, score - gain)));
  const height = (score) => 176 + 250 * (score / top);
  const left = (rank) => margin + (Math.min(rank, inColumns + 1) - 1) * (each + gap);
  const faceSize = Math.min(128, each * 0.8);

  const columns = rows.slice(0, inColumns).map((row) => {
    const [background, color] = colorOf(row);
    const column = make('div', 'column');
    const bar = make('div', 'bar');
    const score = make('div', 'score', row.score - row.gain);
    const gain = row.gain > 0 ? `+${row.gain}` : row.gain < 0 ? `−${-row.gain}` : row.guessed ? 'No change' : 'No guess';
    bar.append(make('div', 'name', row.name), score, make('div', 'gain', gain));
    bar.insertAdjacentHTML('afterbegin', snowCap());
    const portrait = make('div', 'portrait');
    portrait.dataset.id = row.id;
    portrait.append(face(row));
    portrait.insertAdjacentHTML('beforeend', TICK);
    column.append(portrait, bar);
    column.style.cssText = `width: ${each}px; left: ${left(row.previousRank ?? row.rank)}px; --face: ${faceSize}px`;
    bar.style.cssText = `background: ${background}; color: ${color}; height: ${height(row.score - row.gain)}px`;
    return { row, column, bar, score };
  });
  $('columns').replaceChildren(...columns.map(({ column }) => column));
  $('others').replaceChildren(...rows.slice(inColumns).map((row) => {
    const item = make('li', '');
    item.dataset.id = row.id;
    item.append(face(row), make('span', 'name', row.name), make('span', '', row.score));
    item.insertAdjacentHTML('beforeend', TICK);
    return item;
  }));

  effects.clear();
  enter('leaderboard');
  sound.leaderboard();
  void $('columns').offsetWidth; // paint the old standings before moving to the new ones
  for (const { row, column, bar, score } of columns) {
    column.style.left = `${left(row.rank)}px`;
    bar.style.height = `${height(row.score)}px`;
    countUp(score, row.score - row.gain, row.score);
  }
}

// ---- The show: who plays what on whom, before the next round
//
// The leaderboard dims, the faces concerned leave their place and grow, and the trick happens
// between them. Then everyone goes back, and the victim keeps a souvenir on their picture.

const LEFT = 250;
const RIGHT = 780;
const MIDDLE = 515;
const ACTOR = 250; // how wide a face is on stage
const spring = 'cubic-bezier(.2, .9, .3, 1.35)';

async function renderShow() {
  const { act } = view;
  if (showing === act.number) return;
  if (scene !== 'leaderboard') buildLeaderboard(); // the TV was opened during the show
  showing = act.number;
  const over = () => showing !== act.number || view.phase !== 'show';
  $('caption').classList.remove('on');
  $('actors').replaceChildren();
  $('show').hidden = false;
  if (act.joker === 'trick') await playTrick(act, over);
  else await playOwn(act, over);
}

function announce(title, text) {
  $('showTitle').textContent = title.replace('!!', '!');
  $('showTitle').style.fontSize = `${Math.min(84, 1500 / title.length)}px`;
  $('showText').textContent = text;
  if (!calm) $('showTitle').animate([{ transform: 'scale(1.8) rotate(-4deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 400, easing: 'ease-out' });
}

// A player coming from their place on the leaderboard to the front of the stage.
function actor(player, x, y = 210, size = ACTOR) {
  const element = make('div', 'actor');
  element.style.cssText = `left: ${x}px; top: ${y}px; --size: ${size}px`;
  const portrait = face(player);
  const name = make('strong', '', player.name);
  element.append(portrait, name);
  $('actors').append(element);
  const seat = $('leaderboard').querySelector(`[data-id="${player.id}"] .face`)?.getBoundingClientRect();
  const stage = $('stage').getBoundingClientRect();
  const scale = stage.width / 1280;
  const home = seat
    ? `translate(${(seat.left - stage.left) / scale - x}px, ${(seat.top - stage.top) / scale - y}px) scale(${seat.width / scale / size})`
    : 'translateY(700px)';
  const move = (frames, options) => (calm ? { finished: Promise.resolve() } : element.animate(frames, { fill: 'forwards', ...options }));
  move([{ transform: home, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: 650, easing: spring });
  return {
    player, element, portrait, name, x, y,
    leave: () => move([{ transform: 'none', transformOrigin: '0 0' }, { transform: home, transformOrigin: '0 0' }], { duration: 450, easing: 'ease-in' }),
  };
}

function prop(emoji, x, y, size = 130) {
  const element = make('div', 'prop', emoji);
  element.style.cssText = `left: ${x}px; top: ${y}px; font-size: ${size}px`;
  $('actors').append(element);
  return element;
}

const animate = (element, frames, options) => (calm ? Promise.resolve() : element.animate(frames, { fill: 'forwards', easing: 'ease-in-out', ...options }).finished.catch(() => {}));
const shake = (element, times = 4) => animate(element, [{ rotate: '0deg' }, { rotate: '-9deg' }, { rotate: '9deg' }, { rotate: '0deg' }], { duration: 180, iterations: times, fill: 'none' });

// From one place to another, in little hops, in one flying arc, or straight.
function travel(element, dx, dy, { from = 0, hops = 1, height = 170, duration = 1000, spin = 0, flip = false } = {}) {
  const frames = [];
  const steps = hops * 8;
  for (let i = 0; i <= steps; i += 1) {
    const share = i / steps;
    const jump = Math.abs(Math.sin(share * hops * Math.PI)) * height;
    frames.push({ transform: `translate(${from + dx * share}px, ${dy * share - jump}px) rotate(${spin * share}deg)${flip ? ' scaleX(-1)' : ''}` });
  }
  return animate(element, frames, { duration, easing: 'linear' });
}

function scatter(emojis, x, y, count = 9) {
  for (let i = 0; i < count; i += 1) {
    const bit = prop(emojis[i % emojis.length], x, y, 44 + Math.random() * 34);
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
    const far = 150 + Math.random() * 130;
    animate(bit, [{ transform: 'scale(.2)', opacity: 1 }, { transform: `translate(${Math.cos(angle) * far}px, ${Math.sin(angle) * far}px) rotate(${Math.random() * 360}deg)`, opacity: 0 }], { duration: 900 + Math.random() * 700, easing: 'ease-out' });
  }
}

// What each trick does to its victim: (victim, thing, attacker) -> done.
const TRICKS = {
  async mouse({ element, name, player, x, y }, thing) {
    // It nibbles the name, letter after letter.
    const letters = [...player.name];
    animate(thing, [{ transform: thing.at }, { transform: `${thing.at} translate(-40px, 150px) scale(.8)` }], { duration: 250 });
    name.replaceChildren(...letters.map((letter) => make('span', '', letter)));
    for (let i = 1; i < letters.length; i += 2) {
      await wait(230);
      sound.tick();
      animate(name.children[i], [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(60px) rotate(120deg) scale(.4)' }], { duration: 350 });
    }
    scatter(['🧀', '✨'], x + 100, y + 190, 6);
    await shake(element, 2);
  },
  async mirror({ portrait, name, player }) {
    await animate(portrait, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(-1)' }], { duration: 240, iterations: 5, fill: 'forwards' });
    name.textContent = garble(['mirror'], player.name);
    sound.prize();
    await animate(name, [{ transform: 'rotateY(180deg)' }, { transform: 'none' }], { duration: 400 });
  },
  async emoji({ element, name, x, y }, thing) {
    await animate(thing, [{ transform: thing.at }, { transform: `${thing.at} scale(1.9)`, offset: 0.5 }, { transform: `${thing.at} scale(1.35)` }], { duration: 450 });
    sound.slam();
    name.textContent = '🙊🤷💬';
    scatter(['💬', '❓'], x + 90, y + 90);
    await shake(element, 3);
  },
  async spanish({ element, name, player, x, y }) {
    name.textContent = `¡${player.name}!`;
    scatter(['🌹', '💃', '🪭'], x + 90, y + 80, 11);
    await animate(element, [{ rotate: '0deg' }, { rotate: '-14deg' }, { rotate: '14deg' }, { rotate: '0deg' }], { duration: 420, iterations: 4, fill: 'none' });
  },
  async french({ element, name, player, x, y }, thing) {
    for (let i = 0; i < 3; i += 1) {
      animate(element, [{ transform: 'none' }, { transform: 'translateY(26px) scaleY(.86)' }, { transform: 'none' }], { duration: 300, fill: 'none' });
      sound.pop();
      await animate(thing, [{ transform: `${thing.at} rotate(-55deg)` }, { transform: `${thing.at} rotate(25deg)` }, { transform: `${thing.at} rotate(-55deg)` }], { duration: 320 });
    }
    name.textContent = `Oh là là, ${player.name}`;
    scatter(['🥐', '🧀', '🍷'], x + 90, y + 80);
  },
  async english({ element, name, player, x, y }, thing) {
    await animate(thing, [{ transform: thing.at }, { transform: `${thing.at} translateY(-120px) rotate(-60deg)` }], { duration: 500 });
    scatter(['💧', '☕', '🍪'], x + 90, y + 60, 12);
    name.textContent = `Sir ${player.name}`;
    await shake(element, 3);
  },
  async bomb({ portrait, element, x, y }, thing) {
    for (let i = 0; i < 4; i += 1) { sound.tick(); await animate(thing, [{ transform: `${thing.at} scale(1)` }, { transform: `${thing.at} scale(${1.2 + i * 0.12})` }], { duration: 230 }); }
    thing.textContent = '💥';
    sound.slam();
    effects.burst(x + 125, y + 125, 90);
    animate(thing, [{ transform: `${thing.at} scale(1)`, opacity: 1 }, { transform: `${thing.at} scale(3.2)`, opacity: 0 }], { duration: 600 });
    animate(portrait, [{ filter: 'none' }, { filter: 'grayscale(1) brightness(.45) contrast(1.3)' }], { duration: 150 });
    scatter(['💨', '⭐'], x + 90, y + 90);
    await shake(element, 6);
  },
  async arrow({ element, x, y }, thing) {
    sound.slam();
    animate(thing, [{ transform: `${thing.at} rotate(-7deg)` }, { transform: `${thing.at} rotate(7deg)` }], { duration: 70, iterations: 10, direction: 'alternate' });
    scatter(['🪶', '1️⃣'], x + 90, y + 90, 7);
    await shake(element, 2);
  },
  async thief({ element, x }, thing, attacker) {
    await shake(element, 2);
    const loot = prop('💰', 0, 0, 80);
    loot.style.cssText += 'left: 60px; top: 40px;';
    thing.append(loot);
    sound.prize();
    const from = attacker.x < x ? MIDDLE : 0; // where the raccoon stands now
    await travel(thing, MIDDLE - 2 * from, 0, { from, hops: 5, height: 60, duration: 1300, flip: attacker.x < x });
    scatter(['🪙'], attacker.x + 90, attacker.y + 90, 10);
    sound.found(3);
  },
  async bat({ portrait, name }, thing) {
    animate(thing, [{ transform: thing.at }, { transform: `${thing.at} translateY(-190px)` }], { duration: 700 });
    animate(name, [{ transform: 'none' }, { transform: 'rotate(180deg)' }], { duration: 700 });
    sound.inflate();
    await animate(portrait, [{ transform: 'none' }, { transform: 'rotate(540deg)' }], { duration: 900 });
  },
  async opera({ element, name, x, y }) {
    name.textContent = 'La la laaaa!';
    for (let i = 0; i < 4; i += 1) {
      sound.found(i);
      scatter(['🎵', '🎶'], x + 90, y + 40, 4);
      await animate(element, [{ transform: 'none' }, { transform: 'scale(1.12) translateY(-16px)' }, { transform: 'none' }], { duration: 380, fill: 'none' });
    }
  },
};

async function playTrick({ trick, by, aim, bounced, icon, title, text }, over) {
  announce(`${by.name} → ${aim.name}: ${title}!`, text);
  const attacker = actor(by, LEFT);
  const target = actor(aim, RIGHT);
  sound.sabotage();
  await wait(900);
  if (over()) return;

  // The attacker takes a run-up and throws.
  const thing = prop(icon, LEFT + 60, 270);
  animate(attacker.element, [{ rotate: '0deg' }, { rotate: '-18deg', offset: 0.6 }, { rotate: '12deg' }, { rotate: '0deg' }], { duration: 600, fill: 'none' });
  await animate(thing, [{ transform: 'scale(0)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 500 });
  const style = { mouse: { hops: 6, height: 46, duration: 1200, flip: true }, thief: { hops: 5, height: 60, duration: 1200, flip: true }, bat: { hops: 3, height: 90, duration: 1200 }, arrow: { height: 20, duration: 380 }, bomb: { height: 230, duration: 900, spin: 360 } }[trick] ?? { height: 190, duration: 900, spin: 360 };
  await travel(thing, MIDDLE, 0, style);
  if (over()) return;
  thing.at = `translate(${MIDDLE}px, 0)${style.flip ? ' scaleX(-1)' : ''}`;

  let victim = target;
  if (bounced) {
    const shield = prop(SHIELD.icon, RIGHT + 10, 220, 210);
    animate(shield, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1.3)', opacity: 1 }, { transform: 'scale(1)' }], { duration: 300 });
    announce(`Boing! Back to ${by.name}!`, text);
    sound.slam();
    scatter(['💫', '⭐'], RIGHT + 40, 280, 8);
    shake(thing, 2);
    await animate(thing, [{ transform: `${thing.at} scale(1)` }, { transform: `translate(${MIDDLE / 2}px, -230px) scale(1.7) rotate(400deg)` }, { transform: 'translate(0, 0) scale(1) rotate(720deg)' }], { duration: 1300 });
    if (over()) return;
    thing.at = 'translate(0, 0)';
    victim = attacker;
  }
  await TRICKS[trick](victim, thing, bounced ? target : attacker);
  await wait(Math.max(0, endsAt - performance.now() - 750));
  if (over()) return;
  for (const one of [attacker, target]) one.leave();
  animate(thing, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 });
  await wait(430);
  if (!over()) souvenir(victim.player, icon);
}

// Double, Whisper and Shield: what players do for themselves.
async function playOwn({ joker, players, icon }, over) {
  const names = players.length > 3 ? `${players.length} players` : players.map(({ name }) => name).join(' and ');
  const texts = { double: ['Double', 'Everything they win in this round counts twice'], whisper: ['Whisper', 'Secret clues, but a right answer is worth half'], shield: ['Shield', 'Any trick played on them after this bounces back'] };
  announce(`${names}: ${texts[joker][0]}!`, texts[joker][1]);
  sound.prize();
  // One row for a few players, two or three for a crowd. A double needs room for its twin.
  const lines = players.length > 14 ? 3 : players.length > 6 ? 2 : 1;
  const inRow = Math.ceil(players.length / lines);
  const size = Math.min([ACTOR, 150, 96][lines - 1], 1160 / inRow / 1.7);
  const pitch = Math.min(size * 1.7, 1200 / inRow);
  const actors = players.map((player, index) => {
    const line = Math.floor(index / inRow);
    const here = line < lines - 1 ? inRow : players.length - inRow * (lines - 1);
    return actor(player, 640 + (index % inRow - (here - 1) / 2) * pitch - size / 2, 345 + (line - (lines - 1) / 2) * size * 1.62 - size / 2, size);
  });
  await wait(800);
  for (const { element, portrait, x, y } of actors) {
    if (over()) return;
    if (joker === 'double') {
      // They literally become two.
      const twin = portrait.cloneNode(true);
      twin.classList.add('twin');
      element.prepend(twin);
      animate(twin, [{ transform: 'none' }, { transform: `translateX(${-size * 0.28}px) rotate(-10deg)` }], { duration: 500, easing: spring });
      animate(portrait, [{ transform: 'none' }, { transform: `translateX(${size * 0.28}px) rotate(10deg)` }], { duration: 500, easing: spring });
      const times = prop('×2', x + size * 0.27, y - size * 0.17, size * 0.36);
      times.classList.add('times');
      animate(times, [{ transform: 'scale(0) rotate(-30deg)' }, { transform: 'scale(1.3)' }, { transform: 'none' }], { duration: 450 });
      sound.found(actors.length);
    } else if (joker === 'whisper') {
      const elf = prop('🧝', x + size * 0.75, y + size * 0.2, size * 0.55);
      travel(elf, -size * 0.12, 0, { hops: 3, height: 16, duration: 700 });
      const words = prop('psst…', x + size * 0.45, y - size * 0.18, size * 0.16);
      words.classList.add('speech');
      animate(words, [{ transform: 'scale(0)' }, { transform: 'scale(1.1)' }, { transform: 'none' }], { duration: 400 });
      animate(portrait, [{ rotate: '0deg' }, { rotate: '12deg' }], { duration: 400 });
      sound.tick();
    } else {
      const bubble = make('div', 'bubble');
      bubble.style.cssText = `left: ${x - size * 0.13}px; top: ${y - size * 0.13}px; width: ${size * 1.26}px; height: ${size * 1.26}px`;
      $('actors').append(bubble);
      animate(bubble, [{ transform: 'scale(0)' }, { transform: 'scale(1.15)' }, { transform: 'none' }], { duration: 600, easing: spring });
      const badge = prop(icon, x + size * 0.26, y + size * 0.74, size * 0.41);
      animate(badge, [{ transform: 'translateY(-420px)' }, { transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.5, 0, .8, .4)' }).then(() => { if (!over()) sound.slam(); });
      sound.inflate();
    }
    await wait(Math.min(350, 1500 / actors.length));
  }
  await wait(Math.max(0, endsAt - performance.now() - 600));
  if (over()) return;
  for (const one of actors) one.leave();
  await wait(430);
  if (!over()) for (const player of players) souvenir(player, { double: '✌️', whisper: '🤫', shield: icon }[joker]);
}

// What was played on a player stays on their picture until the round starts.
function souvenir(player, icon) {
  const seat = $('leaderboard').querySelector(`[data-id="${player.id}"]`);
  if (!seat) return;
  const box = seat.querySelector('.souvenirs') ?? seat.appendChild(make('span', 'souvenirs'));
  box.append(icon);
}

function headline(rows) {
  const [first, second] = rows;
  if (!first?.score) return 'All still to play for';
  const leaders = rows.filter(({ score }) => score === first.score).length;
  if (leaders > 2) return `${leaders} players share the lead`;
  if (leaders === 2) return `${first.name} and ${second.name} are neck and neck`;
  if (first.previousRank !== 1) return `${first.name} takes the lead`;
  const climber = rows.filter(({ rank, previousRank }) => previousRank - rank >= 2).sort((a, b) => b.gain - a.gain)[0];
  if (climber) return `${climber.name} is climbing fast`;
  if (second && first.score - second.score <= 30) return `${second.name} is right behind ${first.name}`;
  return `${first.name} is still on top`;
}

function colorOf({ id }) {
  const ids = view.players.map((player) => player.id).sort();
  return COLUMNS[Math.max(0, ids.indexOf(id)) % COLUMNS.length];
}

async function countUp(element, from, to) {
  await wait(400);
  const start = performance.now();
  for (let share = 0; share < 1;) {
    share = Math.min(1, (performance.now() - start) / 1100);
    element.textContent = Math.round(from + (to - from) * (1 - (1 - share) ** 3));
    await new Promise(requestAnimationFrame);
  }
}

// ---- Podium

async function renderPodium() {
  if (showing) return;
  const rows = view.leaderboard;
  showing = rows;
  $('podiumTitle').textContent = 'And the winners are…';
  const places = [[1, 515, 420, '#FFD84D'], [2, 245, 340, '#A9DDF7'], [3, 785, 290, '#FF9A3C']];
  const steps = rows.slice(0, 3).map((row, index) => {
    const [place, left, tall, color] = places[index];
    const step = make('div', 'step');
    step.style.left = `${left}px`;
    const block = make('div', 'block');
    block.style.cssText = `height: ${tall}px; background: ${color}; color: #14201E`;
    block.innerHTML = snowCap();
    block.append(make('div', 'place', place), make('div', 'name', row.name), make('div', 'score', plural(row.score, 'point')));
    step.append(face(row), block);
    return step;
  });
  $('steps').replaceChildren(...steps);
  $('runners').className = rows.length > 11 ? 'many' : '';
  $('runners').replaceChildren(...rows.slice(3).map((row) => {
    const item = make('li', '');
    item.append(face(row), `${row.name} ${row.score}`);
    return item;
  }));
  enter('podium');

  await wait(1500);
  for (const step of [...steps].reverse()) {
    if (showing !== rows) return;
    const isWinner = step === steps[0];
    sound.drumroll(isWinner ? 2.2 : 1.1);
    await wait(isWinner ? 2200 : 1100);
    step.classList.add('up');
    if (!isWinner) { sound.slam(); await wait(1200); }
  }
  if (showing !== rows || !rows.length) return;
  sound.fanfare();
  $('podiumTitle').textContent = `${rows[0].name} wins!`;
  setTimeout(() => $('runners').classList.add('up'), 6000); // once the host's words have gone
  effects.burst(640, 300, 260);
  while (showing === rows) {
    effects.rain(9);
    await wait(500);
  }
}

// ---- Voice, captions and messages

let captionTimer;
function say({ text, url, rule, quiet }) {
  if (rule && scene === 'waiting') showWaitingText(text);
  else if (quiet) $('caption').classList.remove('on');
  else {
    $('caption').textContent = text;
    $('caption').classList.add('on');
    clearTimeout(captionTimer);
    captionTimer = setTimeout(() => $('caption').classList.remove('on'), Math.max(3500, text.length * 75));
  }
  if (url && !view?.muted) sound.say(url).catch(() => {});
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  sound.sabotage();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3500);
}

requestAnimationFrame(function loop(now) {
  if (view) {
    drawClock();
    if (scene === 'playing') drawBalloons(now);
  }
  requestAnimationFrame(loop);
});
