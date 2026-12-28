import { WorldMap } from '/phone/worldmap.js';

// The fight, the map and the race, on a phone. Each draws what the server says, and keeps to itself
// what must be fast: the flash of a duel, the taps, and how long a finger took.
const $ = (id) => document.getElementById(id);
const FIGHT_COLORS = ['#FF8CC0', '#8FE4FF'];

export class Plays {
  #act;
  #buzz;
  #map;
  #key = null; // the duel, question or boost on screen, so that each starts once
  #timers = [];
  #stop = null; // ends the current pad

  constructor({ act, buzz }) {
    this.#act = (message) => act({ type: 'play', ...message });
    this.#buzz = buzz;
    this.#map = new WorldMap($('map'), (pin) => this.#act(pin));
    $('mapIn').onclick = () => this.#map.zoom(1.8);
    $('mapOut').onclick = () => this.#map.zoom(1 / 1.8);
    $('mapWhole').onclick = () => this.#map.whole();
  }

  render(view) {
    const { play, kind, paused } = view;
    for (const [id, one] of [['pin', 'pin'], ['fight', 'fight'], ['race', 'race']]) $(id).hidden = !play || kind !== one;
    if (!play) return this.#clear();
    if (paused) return;
    ({ pin: this.#pin, fight: this.#fight, race: this.#race })[kind].call(this, play, view);
  }

  #clear() {
    this.#key = null;
    this.#timers.forEach(clearTimeout);
    this.#timers = [];
    this.#stop?.();
    this.#stop = null;
  }

  #once(key, start) {
    if (this.#key === key) return;
    this.#clear();
    this.#key = key;
    start();
  }

  #later(ms, action) {
    this.#timers.push(setTimeout(action, ms));
  }

  // ---- The map

  #pin({ question, mine, continent }, view) {
    $('pinQuestion').textContent = question;
    $('pinWhisper').hidden = !continent;
    $('pinWhisper').textContent = continent ? `Whisper: somewhere in ${continent}` : '';
    this.#once(`pin ${view.number}`, () => {
      this.#map.open({ flipped: document.body.classList.contains('bat') });
      if (mine) this.#map.show(mine);
    });
  }

  // ---- The fight

  #fight({ step, fighting, fighters, bet, duel, done }, view) {
    $('bets').hidden = step !== 'bets' || fighting;
    $('duel').hidden = step === 'bets' || !fighting;
    if (step === 'bets' && !fighting) {
      $('bets').replaceChildren(...fighters.map(({ id, name }, index) => {
        const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
        button.style.background = FIGHT_COLORS[index];
        button.setAttribute('aria-pressed', bet === id);
        button.onclick = () => this.#act({ bet: id });
        return button;
      }));
    }
    if (!fighting || step === 'bets') return;
    $('duel').hidden = step !== 'ready' && step !== 'duel'; // between two duels, the panel says who won
    if (step !== 'duel') return this.#once(`${view.number} ${step} ${duel.number}`, () => this.#pad(step === 'ready' ? 'Get ready…' : '', step));
    this.#once(`${view.number} duel ${duel.number}`, () => {
      if (done) return this.#pad('Done!', 'wait');
      ({ reflex: this.#reflex, taps: this.#taps, sum: this.#sum })[duel.id].call(this, duel, view.remaining);
    });
  }

  #pad(text, state, onTap = null) {
    $('sum').hidden = true;
    $('pad').hidden = false;
    $('pad').textContent = text;
    $('pad').dataset.state = state;
    $('pad').onpointerdown = onTap && ((event) => { event.preventDefault(); onTap(); });
  }

  // The phone lights up by itself after a delay the server has drawn, and measures the finger itself.
  #reflex({ number, go }) {
    let lit = null;
    this.#pad('Wait for it…', 'red', () => {
      const ms = lit === null ? -1 : Math.round(performance.now() - lit);
      this.#pad(ms < 0 ? 'Too early!' : `${(ms / 1000).toFixed(3)} s`, 'wait');
      this.#act({ duel: number, ms });
    });
    this.#later(go, () => {
      if ($('pad').dataset.state !== 'red') return;
      $('pad').textContent = 'TAP!';
      $('pad').dataset.state = 'go';
      requestAnimationFrame(() => { lit = performance.now(); }); // from when it can be seen
    });
  }

  #taps({ number }, remaining) {
    let count = 0;
    let sent = 0;
    const send = () => { if (count > sent) { sent = count; this.#act({ duel: number, taps: count }); } };
    const every = setInterval(send, 350);
    this.#stop = () => clearInterval(every);
    this.#pad('TAP! TAP! TAP!', 'go', () => { count += 1; $('pad').textContent = count; $('pad').classList.toggle('odd'); });
    this.#later(remaining, () => {
      this.#pad(`${count} taps!`, 'wait');
      clearInterval(every);
      send();
    });
  }

  #sum({ number, question }) {
    const shown = performance.now();
    $('pad').hidden = true;
    $('sum').hidden = false;
    $('sumText').textContent = question.text;
    $('sumOptions').replaceChildren(...question.options.map((text, option) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: text });
      button.onpointerdown = (event) => {
        event.preventDefault();
        if (button.disabled) return;
        for (const other of $('sumOptions').children) other.disabled = true;
        button.setAttribute('aria-pressed', true);
        this.#act({ duel: number, option, ms: Math.round(performance.now() - shown) });
      };
      return button;
    }));
  }

  // ---- The race

  #race(play, view) {
    const { step, waiting, at, finish, place, racers, question, last, stall, boost, arrived } = play;
    const running = step === 'run' && !waiting && arrived === null;
    $('raceTrack').hidden = Boolean(waiting);
    $('raceTrack').style.setProperty('--at', (at ?? 0) / (finish ?? 1));
    $('racePlace').textContent = waiting || step === 'grid' ? '' : `${place} / ${racers}`;
    $('raceCard').hidden = !running || Boolean(boost);
    $('boost').hidden = !running || !boost;
    if (!running) return;
    if (boost) return this.#once(`${view.number} boost ${boost.id}`, () => this.#boost(boost));
    // The same question comes back after the slide of a wrong answer to the one before.
    this.#once(`${view.number} question ${question.number} ${stall > 0} ${play.hits}`, () => this.#question(question, last, stall));
  }

  #question({ number, text, options, removed }, last, stall) {
    $('raceQuestion').textContent = text;
    $('raceNote').textContent = stall > 0 ? (last?.right === false ? 'Wrong! Sliding back…' : '☄️ An asteroid!') : '';
    const card = $('raceCard');
    card.className = '';
    void card.offsetWidth; // restart the animation
    if (last) card.className = stall > 0 ? 'bad' : last.right ? 'good' : '';
    if (stall > 0) this.#buzz(120);
    const buttons = options.map((option, index) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: option });
      button.disabled = stall > 0 || index === removed;
      if (index === removed) button.classList.add('removed');
      button.onpointerdown = (event) => {
        event.preventDefault();
        if (button.disabled) return;
        for (const other of buttons) other.disabled = true;
        button.setAttribute('aria-pressed', true);
        this.#act({ number, option: index });
      };
      return button;
    });
    $('raceOptions').replaceChildren(...buttons);
    if (stall > 0) {
      this.#later(stall + 60, () => {
        card.className = '';
        buttons.forEach((button, index) => { button.disabled = index === removed; });
      });
    }
  }

  #boost({ ms }) {
    let count = 0;
    let over = false;
    $('boost').textContent = '🔥 BOOST! TAP! TAP! 🔥';
    this.#buzz(60);
    $('boost').onpointerdown = (event) => {
      event.preventDefault();
      if (over) return;
      count += 1;
      $('boost').textContent = `🔥 ${count} 🔥`;
      $('boost').style.setProperty('--heat', Math.min(1, count / 34));
    };
    $('boost').style.setProperty('--heat', 0);
    this.#later(ms, () => {
      over = true;
      this.#act({ boost: count });
    });
  }
}

// What the panel says: [title, text, colour].
export function playMessage({ kind, play, player }) {
  if (kind === 'pin') return play.mine ? ['Pinned!', 'Tap again to move it. The closest pin wins 100 points.', 'gold'] : ['Where is it?', 'Tap the map to drop your pin. You can zoom with two fingers.', 'pink'];
  if (kind === 'fight') return fightMessage(play, player);
  if (play.waiting) return ['The race is on!', 'You will join at the next question.', 'ice'];
  if (play.arrived !== null) return [play.arrived === 1 ? 'You win the race!' : `You’re number ${play.arrived}!`, 'Look at the TV and cheer for the others.', 'pink'];
  if (play.step === 'grid') return ['On your marks…', 'Right answers move your rocket. Four of them fire the boost!', 'gold'];
  return null;
}

function fightMessage({ step, fighting, fighters, bet, duel, last }, player) {
  const names = fighters.map(({ name }) => name).join(' or ');
  if (step === 'bets') {
    if (fighting) return ['You are fighting!', `Your rival is ${fighters.find(({ id }) => id !== player.id).name}. Warm up your thumbs: everything happens on this phone.`, 'red'];
    return bet ? ['Bet placed!', 'You can change your mind until the first duel.', 'gold'] : ['Who will win?', `${names}? A right bet wins 20 points.`, 'pink'];
  }
  if (step === 'score') return [last.winner ? `${fighters.find(({ id }) => id === last.winner).name} wins this one!` : 'Nobody wins this one!', fighters.map(({ name, wins }, index) => `${name}: ${last.scores[index]} · ${wins} won`).join('\n'), last.winner === player.id ? 'pink' : 'ice'];
  if (fighting) return [`${duel.icon} ${duel.title}`, duel.text, step === 'ready' ? 'red' : ''];
  return [`${duel.icon} ${duel.title}`, 'Look at the TV, and shout!', 'ice'];
}
