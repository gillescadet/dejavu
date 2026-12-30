import { $, calm, celebrate, effects, enter, face, findPlayer, make, plural, scene, setShowing, showing, sky, sound, theme, view, wait } from '/tv/common.js';
import { cool } from '/tv/photos.js';

// Rounds in which everyone looks at paintings: the guesses that fly as balloons, the four answers
// on the phones, "Who said that?", and what comes out of them.
const LONG = 24; // letters: a longer answer is written smaller, to stay on one line
const LIGHTS_PER_PICTURE = 13;
const RING = ['#FFD36B', '#FF9A3C', '#FF8CC0', '#8FE4FF'];
const BALLOONS = ['#FF9EC4', '#A9E8FF', '#FFB066', '#FFDC7A', '#C9B4FF', '#9BF2C5'];
const FOUR = ['#FFD84D', '#FF9A3C', '#FF9EC4', '#A9DDF7']; // names and answers have the same colours on the phones
// How big balloons are and where they rest on each side of the picture, so that every guess
// of a full table can be read at once. [x, y] within a side; the right side mirrors the left.
const LAYOUTS = [
  { players: 6, width: 186, places: [[12, 10], [28, 205], [12, 400]] },
  { players: 8, width: 150, places: [[2, 10], [74, 140], [2, 270], [74, 400]] },
  { players: 12, width: 124, places: [[2, 8], [102, 88], [2, 178], [102, 258], [2, 348], [102, 428]] },
  { players: Infinity, width: 110, places: [0, 1, 2, 3, 4].flatMap((row) => [[2, 6 + row * 118], [114, 6 + row * 118]]) },
];
const HATS = {
  newyear: '<g transform="translate(338 128) rotate(16)"><path d="M-92 8Q0 44 92 8L10 -186Q0 -200 -10 -186Z" fill="#FF5FA8"/><path d="M-72 -34Q0 -8 74 -34L58 -72Q0 -52 -56 -72ZM-41 -106Q0 -94 42 -106L27 -142Q0 -134 -26 -142Z" fill="#FFD36B"/><circle cy="-194" r="27" fill="#8FE4FF"/><path d="M-94 6Q0 46 94 6" fill="none" stroke="#FFFFFF" stroke-width="15" stroke-linecap="round" stroke-dasharray="1 23"/></g>',
  christmas: '<g transform="translate(0 -62)"><path d="M126 244C150 70 300 10 440 90C470 108 474 150 462 180C430 140 400 140 372 156C392 184 396 214 396 244Z" fill="#E0314B"/><rect x="104" y="214" width="312" height="62" rx="31" fill="#FFFFFF" stroke="#F2D3E0" stroke-width="5"/><circle cx="460" cy="196" r="38" fill="#FFFFFF" stroke="#F2D3E0" stroke-width="5"/></g>',
};
const balloons = new Map(); // guess id -> what is needed to animate it
const ring = buildRing();
let lastTick = null;
$('winner').insertAdjacentHTML('beforeend', `<svg aria-hidden="true" viewBox="0 0 520 580" style="left: 14px; top: -19px; width: 392px; height: 437px">${HATS[theme.id]}</svg>`);

const roundLine = () => (view.final ? 'Last round, ×2' : view.firstOfYear ? `First of ${view.firstOfYear}, ×2` : `Round ${view.number} of ${view.total}`);

// The round timer: lights around the picture, one colour per picture, going out one by one.
function buildRing() {
  const box = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  for (const [name, value] of Object.entries({ x: 13, y: 13, width: 780, height: 530, rx: 50, fill: 'none', stroke: '#2B3568', 'stroke-width': 9 })) box.setAttribute(name, value);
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

// ---- Playing

export function renderGuessing(previous) {
  const { frame, frames, picture, value, twist, category, picker, choice } = view;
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
  $('points').textContent = plural(choice ? view.value : value, 'point');
  $('roundText').textContent = `${roundLine()}\n${choice ? 'Four answers' : `Picture ${frame + 1} of ${frames}`}`;
  $('rule').textContent = [twist && `${twist.title}: ${twist.text}`, !twist && category.rule, !twist && picker && `${picker.name} chose the answer`].filter(Boolean).join(' · ');
  $('review').textContent = view.review && !choice ? `★☆☆☆☆  “${view.review}”` : '';
  const title = `${category.icon} ${category.title}${category.unit && !/\bin\b/i.test(category.title) ? ` (in ${category.unit})` : ''}`; // most questions name the unit
  $('category').textContent = title;
  $('category').style.fontSize = `${Math.min(28, 1500 / title.length)}px`;
  renderChoice();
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

// Nobody has found it: four answers, on the phones too. The TV tells who has answered, never what.
function renderChoice() {
  const { choice } = view;
  $('choice').hidden = !choice;
  if (!choice) return;
  if ($('options').dataset.for !== view.picture) {
    $('options').dataset.for = view.picture;
    $('choiceFaces').replaceChildren();
    $('choiceText').textContent = 'Pick one on your phone!';
    $('options').replaceChildren(...choice.options.map(({ id, text }, index) => {
      const option = make('li', '', text);
      option.dataset.id = id;
      option.style.background = FOUR[index % FOUR.length];
      if (text.length > 30) option.style.fontSize = '22px';
      return option;
    }));
    sound.inflate();
  }
  const seen = new Set([...$('choiceFaces').children].map(({ dataset }) => dataset.id));
  for (const id of choice.chosen) {
    if (seen.has(id) || !findPlayer(id)) continue;
    const portrait = face(findPlayer(id));
    portrait.dataset.id = id;
    $('choiceFaces').append(portrait);
    sound.pop();
  }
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

export function drawGuessing(left) {
  if (view.phase !== 'playing') return;
  const { frame, duration, choice, paused } = view;
  const share = duration ? Math.min(1, left / duration) : 0;
  // How many lights are out. Four answers get the whole ring for themselves.
  const out = (choice ? RING.length * (1 - share) : Math.min(frame + 1 - share, RING.length)) * LIGHTS_PER_PICTURE;
  ring.forEach((light, index) => {
    light.classList.toggle('lit', index >= Math.floor(out));
    light.classList.toggle('next', index === Math.floor(out) && !paused && !view.drying);
  });
  const seconds = Math.ceil(left / 1000);
  const next = choice || view.nextValue === null ? 'The answer' : view.choiceNext ? 'Four answers' : plural(view.nextValue, 'point');
  $('nextText').textContent = view.drying ? 'The next picture\nis still drying…' : view.closing && !choice ? 'Checking the\nlast balloons…' : `${next} in\n${plural(seconds, 'second')}`;
  // Ticks just before the wrong balloons start to pop.
  if (share > 0.3 && share <= 0.55 && seconds !== lastTick && !paused && !view.closing) {
    lastTick = seconds;
    sound.tick();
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

export function drawBalloons(now) {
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

export function renderVote({ vote, picture } = view) {
  if (scene !== 'vote' || showing !== picture) {
    setShowing(picture);
    $('votePicture').src = picture;
    $('voteOver').textContent = `${roundLine()} · Who said that?`;
    writeTitle(vote.question);
    $('voteQuote').textContent = '';
    $('voteResult').textContent = 'Pick a name on your phone!';
    $('voteFaces').className = '';
    $('voteFaces').replaceChildren(...vote.faces.map(({ id, name }, index) => {
      const card = make('div', 'suspect');
      card.dataset.id = id;
      card.style.background = FOUR[index];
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
  if (scene !== 'vote') renderVote(result); // the TV was opened during the reveal
  setShowing(result);
  const { vote, finders, subject } = result;
  showQuote(vote.quote);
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
    finders.length === 1 ? `${finders[0].name} got it: +${finders[0].points}` : finders.length ? `${finders.length} players got it: +${Math.min(...finders.map(({ points }) => points))} each` : 'Nobody got it!',
    subject.fooled ? `${subject.name} fooled ${subject.fooled}: +${subject.points}` : `${subject.name} fooled nobody`,
  ];
  $('voteResult').textContent = lines.join('\n');
  sound.fanfare();
  const box = card(subject.id).getBoundingClientRect();
  const stage = $('stage').getBoundingClientRect();
  celebrate(((box.left + box.width / 2 - stage.left) / stage.width) * 1280, ((box.top + box.height / 2 - stage.top) / stage.height) * 720);
  sky.celebrate(1);
}

// ---- Reveal

export async function renderReveal() {
  if (view.result.vote) return renderUnmask();
  if (showing) return renderPrizes();
  const { result } = view;
  setShowing(result);
  const { winner, finders, best, choice } = result;
  const gone = () => showing !== result; // the host skipped ahead
  for (const box of document.querySelectorAll('.prizes, .notes')) box.replaceChildren();
  const animated = scene === 'playing' && !calm;
  sound.stop();
  if (animated) {
    const right = new Set(finders.map(({ guessId }) => guessId));
    for (const [id, balloon] of balloons) if (!right.has(id)) balloon.popAt ??= performance.now();
  }
  if (animated && choice) await showRight(choice);
  if (gone()) return;

  // Those who are celebrated: whoever found it, or came closest to the number.
  const heroes = winner ? [finders[0]] : finders.length ? finders : best;
  if (!heroes.length) {
    $('nobodyTitle').textContent = 'Nobody got it!';
    $('nobodyPicture').src = result.picture;
    $('nobodyAnswer').textContent = result.answer;
    $('nobodyAnswer').classList.toggle('long', result.answer.length > LONG);
    if (animated) await wait(700);
    if (gone()) return;
    sound.nobody();
    enter('nobody');
    writeNotes(result);
    return renderPrizes();
  }
  fillWin(result, heroes);

  // The balloons still flying turn to gold. The first one then floats to the middle, swells,
  // and bursts into the win scene.
  if (animated && winner) {
    await wait(350);
    for (const [index, finder] of finders.entries()) {
      if (gone()) return;
      if (balloons.has(finder.guessId)) gild(balloons.get(finder.guessId), index);
      await wait(Math.min(260, 1100 / finders.length));
    }
    await wait(650);
    if (gone()) return;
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
  if (gone()) return;
  sound.pop();
  sound.fanfare();
  enter('win');
  if (heroes.length === 1) cool($('winFace').firstChild, findPlayer(heroes[0].id), { after: 1000, body: $('winner') });
  else [...$('winCrowd').querySelectorAll('.face')].forEach((portrait, index) => cool(portrait, findPlayer(heroes[index].id), { after: 700 + index * 130 }));
  celebrate(640, 300);
  sky.celebrate(1.6);
  writeNotes(result);
  renderPrizes();
  for (let i = 0; i < 8 && !gone(); i += 1) {
    effects.rain(7);
    await wait(500);
  }
}

// Among four answers: the right one stays, with the faces of those who picked it.
async function showRight({ right, picks }) {
  await wait(500);
  $('choiceText').textContent = 'And the answer is…';
  sound.drumroll(1.1);
  await wait(1200);
  for (const option of $('options').children) option.classList.add(option.dataset.id === right ? 'right' : 'wrong');
  const lucky = new Set(picks.filter(({ option }) => option === right).map(({ id }) => id));
  for (const portrait of [...$('choiceFaces').children]) if (!lucky.has(portrait.dataset.id)) portrait.remove();
  if (lucky.size) sound.found(lucky.size);
  await wait(1500);
}

function fillWin({ winner, finders, best, picture, answer }, heroes) {
  const alone = heroes.length === 1;
  const isClosest = !finders.length && best.length > 0;
  $('winner').hidden = !alone;
  $('winFace').replaceChildren(...(alone ? [face(findPlayer(heroes[0].id))] : []));
  $('winCrowd').hidden = alone;
  $('winCrowd').style.setProperty('--size', `${heroes.length <= 4 ? 170 : heroes.length <= 9 ? 124 : 88}px`);
  $('winCrowd').replaceChildren(...(alone ? [] : heroes.map(({ id, name }, index) => {
    const guest = make('div', 'guest');
    guest.style.animationDelay = `${index * -0.6}s`;
    guest.append(face(findPlayer(id)), name);
    return guest;
  })));
  const others = winner ? finders.slice(1) : [];
  const [{ name, points, text }] = heroes;
  const title = !alone ? `${heroes.length} ${isClosest ? 'share the\nclosest guess!' : 'players\ngot it right!'}`
    : isClosest ? `${name}\nis the closest!` : `${name}\n${others.length ? 'was first!' : winner ? 'got it!' : 'picked right!'}`;
  $('winTitle').textContent = title;
  const longest = Math.max(...title.split('\n').map((line) => line.length));
  $('winTitle').style.setProperty('--big', `${Math.min(92, 1080 / longest)}px`);
  $('winPoints').textContent = `${isClosest ? `With ${text}: ` : ''}${plural(points, 'point')}${winner ? ` on picture ${winner.frame + 1}` : alone ? '' : ' each'}`;
  $('winOthers').replaceChildren(...(others.length ? [make('span', 'label', 'Also right'), ...others.map((other) => {
    const item = make('span', 'other');
    item.append(face(findPlayer(other.id)), `+${other.points}`);
    return item;
  })] : []));
  $('winOthers').classList.toggle('many', others.length > 7);
  $('winPicture').src = picture;
  $('winAnswer').textContent = answer;
  $('winAnswer').classList.toggle('long', answer.length > LONG);
}

// Smaller news next to the answer.
function writeNotes({ near, picker, finders, best }) {
  const box = $(scene).querySelector('.notes');
  const add = (people, text, points) => {
    const note = make('div', 'note');
    if (people.length) {
      const faces = make('span', 'faces');
      faces.append(...people.slice(0, 5).map(({ id }) => face(findPlayer(id))));
      note.append(faces);
    }
    const words = make('span', '', `${text} `);
    if (points) words.append(make('em', '', `+${points}`));
    note.append(words);
    box.append(note);
  };
  if (near.length) add(near, near.length === 1 ? `${near[0].name} was so close!` : near.length === 2 ? `${near[0].name} and ${near[1].name} were so close!` : `${near.length} were so close!`, Math.min(...near.map(({ points }) => points)));
  if (picker) add([picker], picker.points ? `${picker.name} chose it` : `${picker.name} chose it. Too hard!`, picker.points);
  const robbed = [...finders, ...best].find(({ thief }) => thief);
  if (robbed) add([], `🦝 ${robbed.thief} runs off with half of ${robbed.name}’s points!`);
}

// The jury needs a moment, so its prizes join the scene when they are ready.
async function renderPrizes() {
  if (scene !== 'win' && scene !== 'nobody') return;
  const box = $(scene).querySelector('.prizes');
  const { funniest, silly } = view.result;
  if (box.childElementCount || !(funniest || silly.length)) return;
  if (funniest) box.append(prizeCard('funniest', 'Funniest', '😂', [face(findPlayer(funniest.id))], `“${funniest.text}”`, `${funniest.name} +${funniest.points}`));
  if (silly.length) {
    const naughty = [...new Set(silly.map(({ id }) => id))];
    const names = naughty.map((id) => findPlayer(id).name);
    box.append(prizeCard('coal', `${theme.dud.title}: −10`, theme.dud.icon, naughty.slice(0, 1).map((id) => face(findPlayer(id))), [...new Set(silly.map(({ text }) => `“${text}”`))].slice(0, 2).join(', '), `${names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(' and ')}`));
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
