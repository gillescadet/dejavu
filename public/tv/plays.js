import { $, celebrate, colorOf, crowd, effects, enter, face, faceImage, findPlayer, make, plural, scene, setShowing, showing, sky, sound, theme, view, wait } from '/tv/common.js';
import { cool } from '/tv/photos.js';

// The rounds without guesses (the map, the fight, the race), midnight and the awards.
const roundLine = () => (view.final ? 'Last round, double points' : view.firstOfYear ? `First round of ${view.firstOfYear}, double points` : `Round ${view.number} of ${view.total}`);
const list = (names) => (names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and ').replace(/ and (?=.* and )/, ', '));

export function renderPlay() {
  ({ pin: renderPin, fight: renderFight, race: renderRace })[view.kind]();
}

export function renderPlayResult() {
  if (showing?.kind) return;
  const { result } = view;
  setShowing(result);
  if (result.pin) showPins(result);
  if (result.race) showArrivals(result);
  if (result.fight) showChampion(result);
}

// Faces that join a row one by one.
function gather(box, ids) {
  const seen = new Set([...box.children].map(({ dataset }) => dataset.id));
  for (const id of ids) {
    if (seen.has(id) || !findPlayer(id)) continue;
    const portrait = face(findPlayer(id));
    portrait.dataset.id = id;
    box.append(portrait);
    sound.pop();
  }
}

// ---- Pin it

function renderPin() {
  const { question, picture, placed } = view.play;
  if (showing !== 'pin') {
    setShowing('pin');
    $('pinOver').textContent = `${roundLine()} · Pin it`;
    $('pinQuestion').textContent = question;
    $('pinQuestion').style.fontSize = `${Math.min(56, 1900 / question.length)}px`;
    $('pinPicture').src = picture;
    $('pinFaces').replaceChildren();
    enter('pin');
    sound.picture();
  }
  $('pinText').textContent = placed.length ? `${plural(placed.length, 'pin')} on the map` : 'Tap the map on your phone!';
  gather($('pinFaces'), placed);
}

const distance = (km) => (km < 10 ? 'Spot on!' : `${km.toLocaleString('en')} km`);

async function showPins(result) {
  const { target, pins } = result.pin;
  const gone = () => showing !== result;
  sound.stop();
  sound.drumroll(1);
  const people = await crowd(pins);
  if (gone()) return;
  sky.world.dropPins({ target, pins: people, name: result.answer });
  const late = sky.ready ? 0.9 + pins.length * Math.min(0.42, 2.6 / Math.max(1, pins.length)) : 0.2;
  $('result').style.setProperty('--late', `${late}s`);
  const [first] = pins;
  $('resultOver').textContent = result.answer;
  $('resultTitle').textContent = first ? `${first.name} is ${first.km < 10 ? 'spot on!' : 'the closest!'}` : 'Nobody dared!';
  fillList(pins.map((pin) => ({ ...pin, rank: pins.findIndex(({ km }) => km === pin.km) + 1, detail: distance(pin.km) })), result.finders);
  enter('result');
  await wait(late * 1000);
  if (gone()) return;
  sound.fanfare();
  if (first) sky.celebrate(1);
  if (first) cool($('resultList').querySelector('.face'), findPlayer(first.id), { after: 600 });
}

function fillList(rows, finders) {
  const won = new Map(finders.map((one) => [one.id, one]));
  $('resultList').className = `glass${rows.length > 9 ? ' many' : ''}`;
  $('resultList').replaceChildren(...rows.map(({ id, name, rank, detail }, index) => {
    const item = make('li', '');
    item.style.cssText = `--i: ${index}; --color: ${colorOf({ id })}`;
    const { points = 0, thief = null } = won.get(id) ?? {};
    item.append(make('b', '', rank), face(findPlayer(id)), make('span', 'name', `${name}${thief ? ' 🦝' : ''}`), make('span', 'detail', detail), make('span', 'won', points ? `+${points}` : ''));
    return item;
  }));
  $('resultList').hidden = !rows.length;
}

// ---- The Great Race

const ORDER = (a, b) => (a.arrived ?? Infinity) - (b.arrived ?? Infinity) || b.at - a.at;

function renderRace() {
  const { step, rockets } = view.play;
  if (showing !== 'race') {
    setShowing('race');
    $('raceTitle').textContent = 'The Great Race';
    $('raceOrder').className = `glass${rockets.length > 10 ? ' many' : ''}`;
    $('raceOrder').replaceChildren();
    enter('race');
  }
  const home = rockets.filter(({ arrived }) => arrived !== null);
  $('raceText').textContent = step === 'grid' ? 'Fingers on your phones…' : home.length ? `${list([...home].sort(ORDER).map(({ id }) => findPlayer(id)?.name))} ${home.length === 1 ? 'has' : 'have'} landed!` : 'Right answers move your rocket. First to Sydney!';
  if (sky.world.isOpen) sky.world.moveRockets(rockets);
  const names = [...rockets].sort(ORDER);
  const known = new Map([...$('raceOrder').children].map((item) => [item.dataset.id, item]));
  $('raceOrder').append(...names.map(({ id, arrived, boosting, stalled }, index) => {
    const item = known.get(id) ?? make('li', '');
    if (!known.has(id)) {
      item.dataset.id = id;
      item.style.setProperty('--color', colorOf({ id }));
      item.append(make('b', ''), face(findPlayer(id)), make('span', 'name', findPlayer(id).name), make('span', 'mark'));
    }
    item.firstChild.textContent = index + 1;
    item.lastChild.textContent = arrived !== null ? '🏁' : stalled ? '💫' : boosting ? '🔥' : '';
    return item;
  }));
}

function showArrivals(result) {
  const { ranking } = result.race;
  const [first] = ranking;
  $('result').style.setProperty('--late', '.1s');
  $('resultOver').textContent = 'The Great Race';
  $('resultTitle').textContent = first?.right ? `${first.name} wins the race!` : 'Nobody left the ground!';
  fillList(ranking.map((one) => ({ ...one, detail: plural(one.right, 'right answer') })), result.finders);
  enter('result');
  if (!first?.right) return sound.nobody();
  sound.fanfare();
  cool($('resultList').querySelector('.face'), findPlayer(first.id), { after: 1000 });
  celebrate(840, 300);
  sky.celebrate(2.4);
}

// ---- A fight

const CORNERS = ['cornerA', 'cornerB'];

// As big as one line allows.
function oneLine(text) {
  const line = make('span', '', text);
  line.style.cssText = `font-size: ${Math.min(96, 900 / text.length)}px; white-space: nowrap`;
  return line;
}

function renderFight() {
  const { step, fighters, bets, duel, last } = view.play;
  if (showing !== 'fight') {
    setShowing('fight');
    $('fightOver').textContent = `${roundLine()} · Three duels, one champion`;
    enter('fight');
    sound.bell();
    fighters.forEach((fighter, index) => {
      const corner = $(CORNERS[index]);
      corner.className = 'corner glass';
      const pips = make('div', 'pips');
      pips.append(make('i', ''), make('i', ''));
      corner.replaceChildren(face(findPlayer(fighter.id)), make('strong', '', fighter.name), pips, make('div', 'backers'));
    });
  }
  fighters.forEach(({ id, wins }, index) => {
    const corner = $(CORNERS[index]);
    [...corner.querySelectorAll('.pips i')].forEach((pip, place) => pip.classList.toggle('full', place < wins));
    gather(corner.querySelector('.backers'), bets.filter(({ bet }) => bet === id).map((one) => one.id));
    corner.classList.toggle('won', step === 'score' && last?.winner === id);
  });

  const write = (icon, title, text) => {
    if ($('duelTitle').textContent === title && $('duelText').textContent === text) return;
    $('duelIcon').textContent = icon;
    $('duelTitle').textContent = title;
    $('duelTitle').style.fontSize = `${Math.min(70, 1150 / title.length)}px`;
    $('duelText').textContent = text;
    $('duelBody').replaceChildren();
  };
  if (step === 'bets') write('🥊', 'Place your bets!', 'Who will win? Tap a name on your phone');
  if (step === 'ready') {
    write(duel.icon, duel.title, duel.text);
    if (!$('duelBody').childElementCount) {
      $('duelBody').append(oneLine(duel.sudden ? 'Sudden death!' : `Duel ${duel.number + 1}`));
      sound.slam();
    }
  }
  if (step === 'duel') drawDuel(duel, write);
  if (step === 'score') {
    const name = fighters.find(({ id }) => id === last.winner)?.name;
    const title = name ? `${name} takes it!` : 'Nobody takes it!';
    if ($('duelTitle').textContent !== title) (name ? sound.found(3) : sound.nobody());
    write(name ? '💥' : '🤝', title, '');
    if (!$('duelBody').childElementCount) {
      const scores = make('div', 'scores');
      scores.append(...last.scores.map((score) => make('span', '', score)));
      $('duelBody').append(scores);
    }
  }
}

function drawDuel({ id, icon, title, text, question, taps }, write) {
  if (id === 'taps') {
    write(icon, 'Tap! Tap! Tap!', '');
    if (!$('duelBody').childElementCount) {
      const tug = make('div', 'tug');
      tug.append(make('i', ''), make('span', ''), make('span', ''));
      $('duelBody').append(tug);
    }
    const [bar, a, b] = $('duelBody').firstChild.children;
    const [left, right] = taps;
    bar.style.width = `${left + right ? 15 + (70 * left) / (left + right) : 50}%`;
    a.textContent = left;
    b.textContent = right;
  } else if (question) {
    write(icon, 'First one right!', '');
    if (!$('duelBody').childElementCount) $('duelBody').append(oneLine(question.text));
  } else write(icon, 'Wait for it…', text ?? title);
}

function showChampion(result) {
  const { champion, fighters, believers } = result.fight;
  sound.stop();
  if (scene !== 'fight') { // the TV was opened during the reveal
    fighters.forEach((fighter, index) => $(CORNERS[index]).replaceChildren(face(findPlayer(fighter.id)), make('strong', '', fighter.name)));
    enter('fight');
  }
  fighters.forEach(({ id }, index) => {
    $(CORNERS[index]).classList.toggle('won', id === champion);
    $(CORNERS[index]).classList.toggle('lost', champion !== null && id !== champion);
  });
  const winner = fighters.find(({ id }) => id === champion);
  const points = (id) => result.finders.find((one) => one.id === id)?.points ?? 0;
  const lucky = believers.filter((id) => findPlayer(id));
  $('fightOver').textContent = 'The fight is over';
  $('duelIcon').textContent = winner ? '🏆' : '🤝';
  $('duelTitle').textContent = winner ? `${winner.name} wins the fight!` : 'It’s a draw!';
  $('duelTitle').style.fontSize = `${Math.min(70, 1150 / $('duelTitle').textContent.length)}px`;
  $('duelText').textContent = winner ? (lucky.length ? `${list(lucky.map((id) => findPlayer(id).name))} believed it: +${Math.min(...lucky.map(points))}` : 'Nobody saw it coming!') : 'Half the prize for each of them';
  $('duelBody').replaceChildren(make('span', '', `+${points(champion ?? fighters[0].id)}`));
  if (!winner) return sound.nobody();
  sound.fanfare();
  sound.bell();
  const corner = $(CORNERS[fighters.findIndex(({ id }) => id === champion)]);
  cool(corner.querySelector('.face'), findPlayer(champion), { after: 400 });
  celebrate(fighters[0].id === champion ? 190 : 1090, 240);
  sky.celebrate(1.4);
}

// ---- Midnight, at the time the host has chosen

let beat = null;
export function renderMidnight() {
  const { step, year } = view.midnight;
  if (showing === step) return;
  setShowing(step);
  beat = null;
  $('midnight').className = `${$('midnight').className.replace(/ (soon|count|party)/g, '')} ${step}`;
  enter('midnight');
  $('midnight').classList.add(step);
  $('midnightCount').classList.remove('beat');
  $('midnightOver').textContent = step === 'soon' ? 'Everybody up!' : step === 'party' ? 'It is midnight, more or less' : '';
  $('midnightCount').textContent = step === 'soon' ? 'It’s nearly midnight' : step === 'party' ? theme.bye.replace('Merry Christmas', 'Happy New Year') : '10';
  $('midnightText').textContent = step === 'soon' ? 'Phones down, glasses up. Count with us!' : step === 'party' ? `The first round of ${year} counts double` : '';
  if (step === 'soon') sound.drumroll(6);
  sky.celebrate(0);
  if (step === 'party') party(year);
}

async function party(year) {
  sound.bell();
  sound.fanfare();
  sky.fireworks.write(String(year), { x: 640, y: 235, height: 330, life: 6 });
  effects.burst(640, 260, 260);
  const people = [...view.players].sort(() => Math.random() - 0.5);
  const images = (await Promise.all(people.map(faceImage))).filter(Boolean);
  await wait(3200); // the year has the sky for itself first
  if (showing === 'party') sky.celebrate(5);
  for (const [index, image] of images.entries()) {
    if (showing !== 'party') return;
    // Left and right in turn, at different heights, so that they do not hide each other, nor behind the host.
    sky.fireworks.face(image, 320 + ((index * 0.382) % 1) * 800, 130 + ((index * 0.618) % 1) * 220);
    effects.rain(12);
    await wait(Math.min(900, 7600 / images.length));
  }
}

// The giant digits, and the time left in the race.
export function drawPlay(left) {
  const seconds = Math.ceil(left / 1000);
  if (scene === 'race' && view.phase === 'playing') {
    const isGrid = view.play.step === 'grid';
    const text = isGrid ? (seconds > 3 ? '' : String(seconds)) : String(seconds);
    if ($('raceClock').textContent === text) return;
    $('raceClock').textContent = text;
    $('raceClock').classList.toggle('hurry', !isGrid && seconds <= 10);
    if (isGrid ? seconds <= 3 : seconds <= 10) sound.tick(true);
  }
  if (scene === 'midnight' && view.midnight?.step === 'count' && !view.paused && seconds !== beat && seconds > 0) {
    beat = seconds;
    $('midnightCount').textContent = seconds;
    $('midnightCount').classList.remove('beat');
    void $('midnightCount').offsetWidth; // restart the animation
    $('midnightCount').classList.add('beat');
    sound.second(seconds);
    if (seconds % 2) sky.fireworks.launch(seconds % 4 === 1 ? 190 : 1090, 200);
  }
}

// ---- Awards

export async function renderAward() {
  const { award } = view;
  if (showing === award.id) return;
  setShowing(award.id);
  $('awardFace').replaceChildren(face(award.player));
  $('awardIcon').textContent = award.icon;
  $('awardTitle').textContent = award.title;
  $('awardName').textContent = award.player.name;
  $('awardText').textContent = award.text;
  $('awards').classList.remove('new');
  void $('awards').offsetWidth; // restart the animation
  $('awards').classList.add('new');
  enter('awards');
  sound.drumroll(0.9);
  await wait(950);
  if (showing !== award.id) return;
  sound.prize();
  celebrate(640, 230, 120);
}
