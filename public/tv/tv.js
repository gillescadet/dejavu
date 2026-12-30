import { lights, night } from '/shared/decor.js';
import { KINDS } from '/shared/kinds.js';
import { connect } from '/shared/live.js';
import { SABOTAGES, SHIELD } from '/shared/sabotage.js';
import { fitStage } from '/shared/stage.js';
import { renderLeaderboard, renderPodium, renderShow } from '/tv/board.js';
import { $, calm, crowd, effects, endsAt, enter, face, make, openSky, plural, scene, setShowing, setView, showing, sky, sound, theme, view, wait } from '/tv/common.js';
import { Emcee } from '/tv/emcee.js';
import { drawBalloons, drawGuessing, renderGuessing, renderReveal, renderVote } from '/tv/guess.js';
import { callNames, meet } from '/tv/photos.js';
import { drawPlay, renderAward, renderMidnight, renderPlay, renderPlayResult } from '/tv/plays.js';

const JOKERS = {
  double: { title: 'Double', text: 'Everything you win in the next round counts twice', color: '#FF9A3C', path: '<path d="M6 14L16 26M16 14L6 26M24 16C25 10 35 11 34 18C33 22 26 24 24 28H35"/>' },
  whisper: { title: 'Whisper', text: 'Secret help for a whole round, for half the points', color: '#8FE4FF', path: '<path d="M6 8H34V27H20L12 34V27H6ZM14 18H14.1M20 18H20.1M26 18H26.1"/>' },
  sabotage: { title: 'Sabotage', text: 'Play a trick on a rival, or raise your shield', color: '#FF8CC0', path: '<circle cx="20" cy="20" r="14"/><path d="M10 10L30 30"/>' },
};
const QUIPS = [
  'Mixing the colours…', 'Please do not lick the paint.', 'The painter asks for one more biscuit.', 'Is that a masterpiece or a mistake?',
  'Hold your balloons, nearly there.', 'Real art takes at least half a minute.', 'Polishing a few stars while we wait.', 'The next planet is still wet.',
];

fitStage($('stage'));
decorate();
const emcee = new Emcee();

const live = connect({
  onMessage(message) {
    if (message.type === 'tv') render(message.view);
    if (message.type === 'toast') toast(message.text);
    if (message.type === 'say') say(message);
    if (message.type === 'sample') sample(message);
  },
});

openSky().then(() => { if (view) fly(null); });

// ---- Host controls

const host = (action) => live.send({ type: 'host', action });
const isIdle = () => ['lobby', 'podium'].includes(view?.phase);

$('start').onclick = () => host('start');
$('continue').onclick = () => host('continue');
$('pause').onclick = () => host(view.paused ? 'resume' : 'pause');
$('skip').onclick = () => host('skip');
$('toMidnight').onclick = () => { if (confirm('Ring in the new year after this round?')) host('midnightNow'); };
$('finish').onclick = () => { if (confirm('End the game now and show the podium?')) host('finish'); };
$('questions').onclick = () => { if (confirm('Give everyone new questions? The answers they have given are erased.')) host('questions'); };
$('reset').onclick = () => { if (confirm('Go back to the welcome page? This game stops and all scores return to zero. Players stay registered.')) host('reset'); };
$('mute').onclick = () => host('mute');
$('music').onclick = () => {
  sound.withMusic = !sound.withMusic;
  $('music').textContent = sound.withMusic ? 'Music off' : 'Music on';
};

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
  for (const [index, x] of [260, 640, 1020].entries()) setTimeout(() => sky.fireworks.launch(x, 210), index * 260);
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

const SCENES = {
  lobby: renderLobby, waiting: renderWaiting, gift: renderGift, show: renderShow, intro: renderIntro,
  playing: (previous) => (view.play ? renderPlay() : view.vote ? renderVote() : renderGuessing(previous)),
  reveal: () => (view.result.pin || view.result.fight || view.result.race ? renderPlayResult() : renderReveal()),
  midnight: renderMidnight, leaderboard: renderLeaderboard, awards: renderAward, podium: renderPodium,
};

function render(next) {
  const previous = view;
  setView(next);
  $('paused').hidden = !next.paused;
  $('start').hidden = !isIdle();
  $('start').disabled = next.players.length === 0;
  $('continue').hidden = !next.resumeAt;
  $('continue').textContent = `Continue from round ${next.resumeAt}`;
  $('start').textContent = next.resumeAt ? 'Start again' : next.phase === 'podium' ? 'Play again' : 'Start the game';
  for (const id of ['pause', 'skip', 'finish']) $(id).hidden = isIdle();
  $('toMidnight').hidden = isIdle() || next.midnightDone;
  $('reset').hidden = next.phase === 'lobby';
  $('questions').hidden = next.phase !== 'lobby';
  $('pause').textContent = next.paused ? 'Resume' : 'Pause';
  $('mute').textContent = next.muted ? 'Unmute voice' : 'Mute voice';
  if (next.muted) sound.hush();
  effects.snowing = theme.id === 'christmas' && next.phase !== 'playing' && next.phase !== 'reveal';

  if (next.phase !== previous?.phase || next.number !== previous?.number) setShowing(null);
  if (next.phase !== 'show') $('show').hidden = true;
  if (next.phase !== 'leaderboard') {
    $('leaderboard').classList.remove('spinning');
    sky.hideRing();
  }
  if (next.phase !== 'lobby' && !$('voices').hidden) closeVoices(); // the game was started from a phone
  if (next.phase === 'lobby' && previous && previous.phase !== 'lobby') {
    sound.hush();
    effects.clear();
    $('caption').classList.remove('on');
  }
  try { fly(previous); } catch (error) { console.error('The sky stumbled:', error); } // the game goes on without it
  SCENES[next.phase](previous);
  meet(next.players);
  updateMusic();
}

// Where the camera goes, and which planets shine.
let planets = 0;
function fly(previous) {
  const { phase, number, kind, total, played } = view;
  if (total !== planets && sky.ready) {
    planets = total;
    sky.prepare(total);
    previous = null;
  }
  if (previous?.phase === phase && previous.number === number) return;
  const now = !previous;
  played.forEach((one, index) => sky.light(index + 1, one, { now }));
  const isOn = ['playing', 'reveal'].includes(phase);
  if (isOn) sky.light(number, kind, { now });
  const pace = (ms) => (now ? 0 : ms);
  const lively = { lobby: 0.25, awards: 0.5, podium: 1.8 }[phase] ?? 0;
  if (phase !== 'reveal' && phase !== 'midnight') sky.celebrate(lively);
  if (phase === 'lobby') {
    if (previous) sky.reset();
    sky.celebrate(lively);
    sky.home(pace(2600));
  } else if (phase === 'waiting') {
    if (number === 0) sky.home(pace(2600)); else sky.overview(number, pace(2000));
  } else if (phase === 'intro') {
    sky.visit(number, pace(2300));
    sound.warp(2.2);
    setTimeout(() => {
      if (view.phase !== 'intro' || view.number !== number) return;
      sky.light(number, kind);
      sound.arrive();
    }, pace(1800));
  } else if (isOn && kind === 'pin') {
    if (!sky.world.isOpen) sky.openWorld((world) => world.waitForPins());
  } else if (isOn && kind === 'race') {
    if (!sky.world.isOpen) openRace();
  } else if (phase === 'playing') sky.land(number, pace(1800));
  else if (phase === 'reveal') { if (now) sky.land(number, 0); }
  else if (['midnight', 'awards', 'podium'].includes(phase)) sky.home(pace(2600));
  else if (previous?.phase !== 'gift' || phase !== 'leaderboard') sky.overview(number, pace(2400));
}

async function openRace() {
  const { number } = view;
  const racers = await crowd(view.players);
  if (view.kind !== 'race' || view.number !== number || !['playing', 'reveal'].includes(view.phase)) return;
  sky.openWorld((world) => world.openRace(racers));
}

function updateMusic() {
  if (!view || view.paused) return sound.stop();
  const { phase, kind, frame, choice, midnight, final } = view;
  if (phase === 'playing') {
    if (choice) sound.play('fight');
    else if (kind === 'vote') sound.play('sneak');
    else if (kind === 'pin') sound.play('travel');
    else if (kind === 'fight') sound.play('fight', view.play.step === 'duel' ? 1 : 0);
    else if (kind === 'race') sound.play('race', view.play.step === 'run' && view.remaining < view.duration / 3 ? 2 : 0);
    else sound.play('guess', frame ?? 0);
  } else if (['lobby', 'waiting', 'leaderboard', 'show'].includes(phase)) sound.play('float', final ? 2 : phase === 'leaderboard' || phase === 'show' ? 1 : 0);
  else if (phase === 'awards' || phase === 'podium') sound.play('party');
  else if (phase === 'midnight' && midnight.step === 'party') sound.play('party', 1);
  else sound.stop();
}

// ---- Lobby, and waiting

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
  if (theme.id === 'christmas') for (const id of ['decor', 'curtain']) $(id).insertAdjacentHTML('afterbegin', lights(1280, 5));
  // Where there is no 3D, a painted sky.
  $('decor').insertAdjacentHTML('afterbegin', `<div class="painted">${night({ stars: 150, planet: { x: 1120, y: 560, r: 90 }, bursts: [[170, 150, 70, '#FFD36B'], [1080, 130, 54, '#8FE4FF']] })}</div>`);
}

function drawPaints(count) {
  if ($('paints').childElementCount === count) return;
  $('paints').replaceChildren(...['#FF8CC0', '#8FE4FF', '#FF9A3C', '#7CF0B2', '#B79CFF'].slice(0, count).map((color, index) => {
    const paint = make('div', 'paint');
    paint.style.animationDelay = `${-index * 0.9}s`;
    paint.innerHTML = `<svg aria-hidden="true" viewBox="0 0 190 190">
      <circle class="halo" cx="95" cy="95" r="88" fill="${color}"/>
      <circle cx="95" cy="95" r="68" fill="rgb(9 13 42 / .8)" stroke="#FFFFFF" stroke-width="3" stroke-dasharray="4 11" stroke-linecap="round" opacity=".75"/>
      <g class="fill"><circle cx="95" cy="95" r="70" fill="${color}"/><path d="M30 70Q95 104 160 70L163 88Q95 128 26 90Z" fill="#FFFFFF" opacity=".4"/><path d="M44 134Q95 158 148 132" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" fill="none" opacity=".35"/><ellipse cx="66" cy="58" rx="10" ry="18" fill="#FFFFFF" opacity=".6" transform="rotate(38 66 58)"/>${index % 2 ? `<path d="M22 112A92 24 -14 1 0 168 76" fill="none" stroke="#FFD36B" stroke-width="9" stroke-linecap="round"/>` : ''}</g>
      <g class="brush" style="animation-delay:${-index * 0.37}s"><rect x="90" y="48" width="10" height="54" rx="5" fill="#FFD36B"/><path d="M86 102H104L102 120C100 132 90 132 88 120Z" fill="${color}" stroke="#FFFFFF" stroke-width="3"/></g>
    </svg>`;
    return paint;
  }));
}

function renderWaiting(previous) {
  drawPaints(view.toPaint);
  if (scene !== 'waiting') {
    $('waitingTitle').textContent = view.number === 0 ? 'How to play' : view.toPaint ? 'The painter is at work' : 'Nearly there';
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
  emcee.chat(text);
  if (!calm) $('waitingText').animate([{ opacity: 0, transform: 'translateY(24px)' }, { opacity: 1, transform: 'none' }], { duration: 400, easing: 'ease-out' });
}

// ---- Jokers that arrive or come back

const guest = (player) => {
  const element = make('div', 'guest');
  element.append(face(player), player.name);
  return element;
};

function renderGift() {
  if (showing) return;
  setShowing(view.gift);
  const joker = JOKERS[view.gift.joker];
  $('giftOver').textContent = joker ? 'A new joker is on your phones!' : theme.giver;
  $('giftBadge').hidden = !joker;
  if (joker) {
    $('giftBadge').style.background = joker.color;
    $('giftBadge').innerHTML = `<svg aria-hidden="true" viewBox="0 0 40 40">${joker.path}</svg>`;
  }
  $('giftFaces').replaceChildren(...view.gift.players.map(guest));
  $('giftTitle').textContent = joker?.title ?? 'Your jokers are back!';
  $('giftText').textContent = joker?.text ?? 'Pick one on your phone, then tap Ready';
  $('giftTricks').textContent = view.gift.joker === 'sabotage' ? [...Object.values(SABOTAGES).filter(({ only }) => !only), SHIELD].map(({ icon }) => icon).join(' ') : '';
  enter('gift');
  setTimeout(() => sound.prize(), 400);
}

// ---- The next planet

function renderIntro() {
  if (showing === 'intro') return;
  setShowing('intro');
  const { twist, category, rules, fighters, picker, kind, firstOfYear, players } = view;
  const isVote = kind === 'vote';
  const isBusy = Boolean(rules && (twist || isVote || picker || fighters)) || Boolean(twist && (isVote || fighters || picker));
  $('introOver').textContent = view.final ? 'Last round! Everything counts double' : firstOfYear ? `The first round of ${firstOfYear}! Everything counts double` : `Round ${view.number} of ${view.total}`;

  // What to look for is the biggest thing on the screen.
  const title = category.title;
  $('introTitle').textContent = title;
  const most = isBusy ? 74 : rules || twist ? 96 : 140;
  $('introTitle').style.fontSize = `${title.length > 27 ? Math.min(most, 82) * (title.length > 60 ? 0.72 : 1) : Math.min(most, 2000 / title.length)}px`;
  $('introIcon').textContent = category.icon;
  $('introIcon').hidden = isVote || Boolean(fighters);
  $('introNote').textContent = kind === 'number' ? [category.rule, category.unit && !/\bin\b/i.test(category.title) && `Answer in ${category.unit}`].filter(Boolean).join(' · ') : kind === 'pick' && picker ? `${picker.name} chose the answer. Shh!` : '';

  // Every player, whoever has already had a round: the faces must not give anything away.
  const cast = isVote ? players : fighters ?? (picker ? [picker] : []);
  const perRow = isVote && !isBusy && !twist && cast.length > 10 ? Math.ceil(cast.length / 2) : cast.length;
  const size = isVote ? Math.min(isBusy || twist ? 88 : perRow < cast.length ? 104 : 140, Math.floor(1160 / Math.max(1, perRow)) - 10) : fighters ? (isBusy ? 150 : 210) : isBusy ? 110 : 160;
  $('introFaces').style.setProperty('--size', `${size}px`);
  $('introFaces').style.maxWidth = isVote ? `calc((var(--size) + 10px) * ${perRow})` : '';
  $('introFaces').replaceChildren(...cast.map((player, index) => {
    const portrait = fighters ? guest(player) : face(player);
    portrait.style.animationDelay = `${index * -0.35}s`;
    return portrait;
  }));
  if (fighters) $('introFaces').children[0].after(make('span', 'versus', 'VS'));

  $('intro').classList.toggle('busy', isBusy);
  $('intro').classList.toggle('both', Boolean(rules && twist)); // side by side
  $('introRules').hidden = !rules;
  $('introRules').querySelector('p').textContent = rules ?? '';
  $('introTwist').hidden = !twist;
  if (twist) {
    $('introTwist').querySelector('h2').textContent = twist.title;
    $('introTwist').querySelector('p').textContent = twist.text;
  }
  enter('intro');
  // Whatever there is to say, it ends above the transcript.
  const last = $('intro').querySelector('.cards');
  $('intro').style.transform = '';
  $('intro').style.transform = `scale(${Math.min(1, 644 / (last.offsetTop + last.offsetHeight))})`;
  setTimeout(() => sound.slam(), 1900);
  if (twist) setTimeout(() => sound.slam(), 3000);
}

// ---- Voice, captions and messages

const STRIP = 62; // how high the transcript may be: every scene leaves it the bottom of the screen
let captionTimer;
emcee.onMove = () => { if ($('caption').classList.contains('on')) writeCaption($('caption').textContent); }; // there is more or less room
function writeCaption(text) {
  const { style } = $('caption');
  style.cssText = '';
  $('caption').textContent = text;
  for (let size = 21; $('caption').offsetHeight > STRIP && size > 13; size -= 1) style.fontSize = `${size}px`;
  // A box around two balanced lines is wider than its words.
  const words = document.createRange();
  words.selectNodeContents($('caption'));
  const scale = $('stage').getBoundingClientRect().width / 1280;
  style.width = `${Math.ceil(words.getBoundingClientRect().width / scale) + 60}px`;
}

function say({ text, url, rule, quiet }) {
  if (rule && scene === 'waiting') showWaitingText(text);
  else if (quiet) $('caption').classList.remove('on');
  else {
    writeCaption(text);
    $('caption').classList.add('on');
    clearTimeout(captionTimer);
    captionTimer = setTimeout(() => $('caption').classList.remove('on'), Math.max(3500, text.length * 75));
  }
  const spoken = Boolean(url && !view?.muted);
  if (spoken) sound.say(url).catch(() => {});
  else emcee.chat(text);
  if (view && !rule) callNames(text, { spoken });
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  sound.sabotage();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3500);
}

// ---- What moves with the clock

requestAnimationFrame(function loop(now) {
  if (view && scene) {
    const left = view.paused ? view.remaining : Math.max(0, endsAt - performance.now());
    const bar = $(scene).querySelector('.track .fill');
    if (bar && view.phase === 'playing') bar.style.width = `${view.duration ? (left / view.duration) * 100 : 0}%`;
    if (scene === 'playing') {
      drawGuessing(left);
      drawBalloons(now);
    }
    if (['race', 'midnight'].includes(scene)) drawPlay(left);
  }
  requestAnimationFrame(loop);
});
