import { snowCap } from '/shared/decor.js';
import { KINDS } from '/shared/kinds.js';
import { garble, SHIELD } from '/shared/sabotage.js';
import { $, calm, celebrate, colorOf, effects, endsAt, enter, face, make, plural, scene, setShowing, showing, sky, sound, theme, view, wait } from '/tv/common.js';
import { cool, cry } from '/tv/photos.js';

const snow = () => (theme.id === 'christmas' ? snowCap() : '');

// ---- Leaderboard

export function renderLeaderboard() {
  if (!showing) {
    buildLeaderboard();
    if (!view.final) spinRing(view.leaderboard);
  }
  const { ready, missing, final, painted, landed } = view;
  for (const element of document.querySelectorAll('.leaderboard [data-id]')) element.classList.toggle('is-ready', ready.includes(element.dataset.id));
  const status = final ? 'The podium is next!'
    : !landed ? ''
      : missing.length === 0 ? 'Everyone is ready!'
        : missing.length <= 2 ? `Waiting for ${missing.join(' and ')}`
          : `${ready.length} of ${ready.length + missing.length} are ready`;
  const advice = final || !landed ? '' : painted < view.toPaint ? `${painted} of ${plural(view.toPaint, 'picture')} painted` : 'Play a joker, or tap Ready';
  const left = view.total - view.number;
  const ahead = final ? '' : left === 1 ? 'Only the last round to go!' : `${left} rounds to go`;
  $('boardStatus').textContent = (landed ? [advice, `${status} · ${ahead}`] : [status || ahead]).filter(Boolean).join('\n');
  drawNext();
}

// What the ring has stopped on.
function drawNext() {
  const { next, landed } = view;
  $('boardNext').hidden = !landed || !next;
  if (!landed || !next) return;
  const { kind, title, icon, fighters, picker } = next;
  const detail = fighters ? fighters.map(({ name }) => name).join(' against ')
    : picker ? `${picker.name} chose the answer. ${title}`
      : { vote: 'Someone here is about to be quoted', pin: 'Find it on the map', race: 'Everyone to the starting line!' }[kind] ?? title;
  $('boardNext').replaceChildren(make('i', '', icon), make('strong', '', `Next: ${KINDS[kind].title}`), detail);
}

const until = async (test) => { while (!test()) await wait(80); };
const SPIN_MS = 3700;

// The scores have been read: the board makes room for the ring, which stops on the next kind of
// round just before the phones may choose their jokers.
async function spinRing(rows) {
  const gone = () => showing !== rows;
  await until(() => gone() || view.landed || (!view.paused && endsAt - performance.now() < SPIN_MS + 800));
  if (gone() || view.landed || !view.next || !sky.ready || calm) return;
  $('spinTitle').textContent = 'What’s next?';
  $('leaderboard').classList.add('spinning');
  const { kind } = view.next;
  sky.spin(kind, SPIN_MS);
  await wait(SPIN_MS);
  if (gone()) return;
  sound.land();
  $('spinTitle').textContent = `${KINDS[kind].title.replace('!', '')}!`.replace('?!', '?');
  effects.burst(640, 400, 90);
  await until(() => gone() || view.landed);
  await wait(1900);
  if (gone()) return;
  sky.hideRing();
  $('leaderboard').classList.remove('spinning');
}

const TICK = '<span class="tick"><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 11L8 16L17 5" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';

function buildLeaderboard() {
  const rows = view.leaderboard;
  setShowing(rows);
  const title = headline(rows);
  $('boardTitle').textContent = title;
  $('boardTitle').style.fontSize = `${Math.min(56, 1320 / title.length)}px`;
  const inColumns = rows.length > 8 ? 7 : rows.length;
  const width = rows.length > 8 ? 860 : 1168;
  const gap = 14;
  const each = Math.min(210, (width - gap * (inColumns - 1)) / inColumns);
  const margin = 56 + (width - each * inColumns - gap * (inColumns - 1)) / 2;
  const top = Math.max(1, ...rows.map(({ score, gain }) => Math.max(score, score - gain)));
  const height = (score) => 222 + 196 * (score / top); // the words of the lowest one stay above the transcript
  const left = (rank) => margin + (Math.min(rank, inColumns + 1) - 1) * (each + gap);
  const faceSize = Math.min(128, each * 0.8);

  const columns = rows.slice(0, inColumns).map((row) => {
    const background = colorOf(row);
    const column = make('div', 'column');
    const bar = make('div', 'bar');
    const score = make('div', 'score', row.score - row.gain);
    const gain = row.gain > 0 ? `+${row.gain}` : row.gain < 0 ? `−${-row.gain}` : row.guessed || ['pin', 'fight', 'race'].includes(view.kind) ? 'No change' : 'No guess';
    bar.append(make('div', 'name', row.name), score, make('div', 'gain', gain));
    bar.insertAdjacentHTML('afterbegin', snow());
    const portrait = make('div', 'portrait');
    portrait.dataset.id = row.id;
    portrait.append(face(row));
    portrait.insertAdjacentHTML('beforeend', TICK);
    column.append(portrait, bar);
    column.style.cssText = `width: ${each}px; left: ${left(row.previousRank ?? row.rank)}px; --face: ${faceSize}px`;
    bar.style.cssText = `--color: ${background}; height: ${height(row.score - row.gain)}px`;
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

export async function renderShow() {
  const { act } = view;
  if (showing === act.number) return;
  if (scene !== 'leaderboard') buildLeaderboard(); // the TV was opened during the show
  setShowing(act.number);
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
    animate(portrait.firstElementChild, [{ filter: 'none' }, { filter: 'grayscale(1) brightness(.45) contrast(1.3)' }], { duration: 150 });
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
  async asteroid({ element, x, y }, thing) {
    sound.slam();
    thing.textContent = '💥';
    effects.burst(x + 125, y + 125, 60);
    animate(thing, [{ transform: `${thing.at} scale(1)`, opacity: 1 }, { transform: `${thing.at} scale(2.6)`, opacity: 0 }], { duration: 500 });
    scatter(['🪨', '⭐', '💫'], x + 90, y + 90, 12);
    await animate(element, [{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 700, iterations: 2, fill: 'none' });
  },
  async bat({ portrait, name }, thing) {
    animate(thing, [{ transform: thing.at }, { transform: `${thing.at} translateY(-190px)` }], { duration: 700 });
    animate(name, [{ transform: 'none' }, { transform: 'rotate(180deg)' }], { duration: 700 });
    sound.inflate();
    await animate(portrait, [{ transform: 'none' }, { transform: 'rotate(540deg)' }], { duration: 900 });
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
  const style = { mouse: { hops: 6, height: 46, duration: 1200, flip: true }, thief: { hops: 5, height: 60, duration: 1200, flip: true }, bat: { hops: 3, height: 90, duration: 1200 }, arrow: { height: 20, duration: 380 }, bomb: { height: 230, duration: 900, spin: 360 }, asteroid: { height: 300, duration: 800, spin: 500 } }[trick] ?? { height: 190, duration: 900, spin: 360 };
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
  cry(victim.portrait, victim.player);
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
  const texts = { double: ['Double', 'Everything they win in this round counts twice'], whisper: ['Whisper', 'Secret help, but they win only half'], shield: ['Shield', 'Any trick played on them after this bounces back'] };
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
      const elf = prop(theme.id === 'christmas' ? '🧝' : '👽', x + size * 0.75, y + size * 0.2, size * 0.55);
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

export async function renderPodium() {
  if (showing) return;
  const rows = view.leaderboard;
  setShowing(rows);
  $('podiumTitle').textContent = 'And the winners are…';
  const places = [[1, 515, 420, '#FFD36B'], [2, 245, 340, '#8FE4FF'], [3, 785, 290, '#FF9A3C']];
  const steps = rows.slice(0, 3).map((row, index) => {
    const [place, left, tall, color] = places[index];
    const step = make('div', 'step');
    step.style.left = `${left}px`;
    const block = make('div', 'block');
    block.style.cssText = `height: ${tall}px; --color: ${color}`;
    block.innerHTML = snow();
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
  cool(steps[0].querySelector('.face'), rows[0], { after: 900 });
  $('podiumTitle').textContent = `${rows[0].name} wins!`;
  setTimeout(() => $('runners').classList.add('up'), 6000); // once the host's words have gone
  celebrate(640, 300, 260);
  for (const x of [200, 420, 860, 1080]) sky.fireworks.launch(x, 170, { size: 1.5 });
  while (showing === rows) {
    effects.rain(7);
    await wait(500);
  }
}
