import { stayAwake } from '/shared/awake.js';
import { landscape, lights, night } from '/shared/decor.js';
import { KINDS, TOPICS } from '/shared/kinds.js';
import { connect } from '/shared/live.js';
import { garble, isGarbled, SABOTAGES, SHIELD } from '/shared/sabotage.js';
import { themeOf } from '/shared/theme.js';
import { playMessage, Plays } from '/phone/plays.js';
import { loadWorld } from '/phone/worldmap.js';

const $ = (id) => document.getElementById(id);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;

const theme = themeOf(document.documentElement.dataset.theme);

// The link in the QR code is the player's whole identity. Nothing is stored on the phone,
// so scanning the code again always works, even on another phone or a new network.
const token = location.pathname.match(/^\/p\/([\w-]+)$/)?.[1];

let view = null;
let endsAt = 0;
let live = null;
const VOTE_COLORS = ['#FFD84D', '#FF9A3C', '#FF9EC4', '#A9DDF7']; // the same on the TV
const JOKERS = {
  double: ['Double', 'Everything you win in the next round counts twice.', 'Next round × 2'],
  whisper: ['Whisper', 'Secret help for a whole round. A right answer is then worth half.', 'Secret help'],
  sabotage: ['Sabotage', 'Play a trick on a rival for a whole round. Or raise a shield: tricks bounce back!', 'Trick a rival'],
};

let shown = ''; // what the panel says, to animate only real changes
let noticeTimer;
let offlineTimer = null;

$('decor').innerHTML = theme.id === 'christmas'
  ? lights(480, 3, { drop: 16, perSwag: 5 }) + landscape({ back: '#0F574F', snow: '#125F57', width: 480, height: 130, trees: [[60, 100, 0.6, '#145B53'], [420, 96, 0.75, '#145B53']] })
  : night({ width: 480, height: 900, stars: 80, planet: { x: 410, y: 850, r: 62, color: '#3A2F8F' }, bursts: [[70, 800, 46, '#2B4C8F'], [250, 870, 34, '#5B2F6E']] }) + lights(480, 3, { drop: 16, perSwag: 5, wire: '#2B3568' });

if (token) {
  stayAwake();
  setTimeout(() => loadWorld().catch(() => {}), 4000); // the map is ready before it is needed
  live = connect({
    token,
    // Most drops last a moment, and the player has nothing to do about them.
    onStatus(online) {
      if (!online) {
        offlineTimer ??= setTimeout(() => { $('offline').hidden = false; }, 2000);
        return;
      }
      clearTimeout(offlineTimer);
      offlineTimer = null;
      $('offline').hidden = true;
    },
    // The words go back in the box, unless the player has typed something else meanwhile.
    onLost({ type, action, text }) {
      if (type === 'play') return; // too late to matter
      notice('That did not reach the game. Check your Wi-Fi, then try again.');
      const box = type === 'guess' ? $('guess') : action === 'answer' ? $('answer') : null;
      if (box && !box.value) box.value = text;
    },
    onMessage(message) {
      if (message.type === 'unknown') return show('Who are you?', 'This code is not in the game. Register on the MacBook to get a new one.', 'red');
      if (message.type === 'phone') {
        render(message.view);
        renderAdmin(message.admin, message.muted, message.trouble, message.guests);
        renderInterview(message.interview);
        renderVoices(message.voices);
        renderAnswers(message.guests);
        renderMidnight(message.midnight);
      }
      if (message.type === 'refused') notice(message.reason);
    },
  });
} else {
  show('Déjà Vu', 'Register on the MacBook, then scan your own code to play.');
}

// ---- Actions

const act = (message) => live.send(message);
const plays = new Plays({ act, buzz });

$('guessForm').onsubmit = (event) => {
  event.preventDefault();
  const text = $('guess').value.trim();
  if (!text || view.refusal) return;
  act({ type: 'guess', text });
  $('guess').value = '';
  showPreview();
};
$('guess').oninput = showPreview;
$('send').onmousedown = (event) => event.preventDefault(); // keeps the keyboard open
$('ready').onclick = () => act({ type: 'ready' });
$('double').onclick = () => act({ type: 'double' });
$('whisper').onclick = () => act({ type: 'whisper' });
$('sabotage').onclick = chooseTrick;
$('mercy').onclick = () => $('plot').close();

// First the trick, then the victim. A shield needs no victim.
function chooseTrick() {
  $('plotTitle').textContent = 'Pick your trick';
  $('targets').replaceChildren();
  $('tricks').replaceChildren(...view.hand.map((id) => trickButton(SABOTAGES[id], () => chooseVictim(id))), trickButton(SHIELD, () => {
    act({ type: 'sabotage', trick: 'shield' });
    $('plot').close();
  }));
  if (!$('plot').open) $('plot').showModal();
}

function chooseVictim(trick) {
  $('plotTitle').textContent = `${SABOTAGES[trick].icon} Who gets it?`;
  $('tricks').replaceChildren();
  $('targets').replaceChildren(...view.targets.map(({ id, name }) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
    button.onclick = () => {
      act({ type: 'sabotage', target: id, trick });
      $('plot').close();
    };
    return button;
  }));
}

function trickButton({ icon, title, text }, onclick) {
  const button = Object.assign(document.createElement('button'), { type: 'button', onclick });
  const words = document.createElement('span');
  words.append(Object.assign(document.createElement('strong'), { textContent: title }), text);
  button.append(Object.assign(document.createElement('b'), { textContent: icon }), words);
  return button;
}

$('inviteYes').onclick = () => act({ type: 'interview', action: 'start' });
$('answerSwap').onclick = () => act({ type: 'interview', action: 'swap' });
$('answerStop').onclick = () => act({ type: 'interview', action: 'stop' });
$('answerForm').onsubmit = (event) => {
  event.preventDefault();
  const text = $('answer').value.trim();
  if (!text || $('answerSend').disabled) return;
  act({ type: 'interview', action: 'answer', text });
  $('answer').value = '';
};
$('answer').onkeydown = (event) => {
  if (event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  $('answerForm').requestSubmit();
};

// The questions that turn a guest into a round. Open whenever the TV does not need them.
function renderInterview({ step, question, about, number, max, mayStop }) {
  const tooLate = view.phase !== 'lobby' && view.number >= view.total / 2; // "Who said that?" comes in the first half
  $('interview').hidden = tooLate || !['lobby', 'waiting', 'gift', 'leaderboard'].includes(view.phase) || (step === 'done' && view.phase !== 'lobby');
  $('invite').hidden = step !== 'invite';
  $('answerForm').hidden = step !== 'asking';
  $('interviewDone').hidden = step !== 'done';
  if (step !== 'asking') return;
  $('questionNumber').textContent = about ? `One more detail about: ${about}` : `Question ${number} of ${max}`;
  $('answerSwap').textContent = about ? 'Skip this detail' : 'Another question';
  $('answerSwap').hidden = !question;
  $('question').textContent = question ?? 'Hmm, let me think…';
  $('answer').disabled = !question;
  $('answerSend').disabled = !question;
  $('answerStop').hidden = !mayStop || !question;
}

// ---- The answer this player wants the others to find

let topic = null;
$('topics').replaceChildren(...Object.entries(TOPICS).map(([id, { icon, title }]) => {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: `${icon} ${title}` });
  button.onclick = () => {
    topic = id;
    for (const other of $('topics').children) other.setAttribute('aria-pressed', other === button);
    $('pickAnswer').focus();
  };
  return button;
}));
$('pickForm').onsubmit = (event) => {
  event.preventDefault();
  const text = $('pickAnswer').value.trim();
  if (!topic) return notice('Tap a topic first.');
  if (text) act({ type: 'pick', topic, text });
};

let asked = false; // to buzz once
function renderPick() {
  const { pick, phase } = view;
  $('pick').hidden = !pick || phase === 'playing' || phase === 'podium';
  if (!pick) {
    asked = false;
    return;
  }
  const when = pick.soon <= 1 ? 'the next round' : `${pick.soon} rounds from now`;
  $('pickForm').hidden = Boolean(pick.answer);
  $('pickDone').hidden = !pick.answer;
  $('pickText').textContent = `Shh! In ${when}, everyone looks for something you choose. You win 20 points for each person who finds it: not too easy, not impossible.`;
  $('pickDone').textContent = pick.answer ? `🤫 In ${when}, they look for “${pick.final ?? pick.answer}”. Not a word!` : '';
  if (!asked && !pick.answer) {
    asked = true;
    topic = null;
    $('pickAnswer').value = '';
    for (const button of $('topics').children) button.setAttribute('aria-pressed', false);
    buzz(200);
  }
}

const host = (action) => act({ type: 'host', action });
$('hostStart').onclick = () => host('start');
$('hostContinue').onclick = () => host('continue');
$('hostPause').onclick = () => host(view.paused ? 'resume' : 'pause');
$('hostSkip').onclick = () => host('skip');
$('hostFinish').onclick = () => { if (confirm('End the game now and show the podium?')) host('finish'); };
$('hostReset').onclick = () => { if (confirm('Go back to the welcome page? This game stops and all scores return to zero. Players stay registered.')) host('reset'); };

$('hostQuestions').onclick = () => { if (confirm('Give everyone new questions? The answers they have given are erased.')) host('questions'); };
$('hostMute').onclick = () => host('mute');
$('hostMidnight').onclick = () => host('midnightNow');
$('midnightTime').onchange = () => act({ type: 'midnight', time: $('midnightTime').value || null });

// The host sets when the countdown comes, or asks for it. It never cuts a round.
function renderMidnight(midnight) {
  if (!midnight) return;
  const { time, soon, done } = midnight;
  if (document.activeElement !== $('midnightTime')) $('midnightTime').value = time ?? '';
  const idle = ['lobby', 'podium'].includes(view.phase);
  $('hostMidnight').hidden = idle;
  $('hostMidnight').textContent = soon ? 'Not now' : done ? 'Midnight again' : 'Midnight now';
  $('midnightText').textContent = soon ? 'The countdown starts right after this round.' : done ? 'Midnight has struck. Happy New Year!' : time ? `The countdown comes after the round being played at ${time}. The next round counts double.` : 'No countdown planned.';
}

$('hostVoice').onclick = () => $('voices').showModal();
$('voicesDone').onclick = () => $('voices').close();

// For the host, before the game: who will be a round, and who has not answered anything yet.
function renderAnswers(guests) {
  $('answers').hidden = !guests?.length;
  if (!guests?.length) return;
  const missing = guests.filter(({ ready }) => !ready).map(({ name }) => name);
  const count = guests.length - missing.length;
  $('answers').textContent = missing.length ? `★ ${count} of ${guests.length} have answered. Still missing: ${missing.join(', ')}.` : '★ Everyone has answered. The four best answers get a round.';
}

function renderVoices(list) {
  $('hostVoice').hidden = !list?.voices.length;
  if (!list) return $('voices').close();
  $('voiceList').replaceChildren(...list.voices.map(({ id, name, style }) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
    button.append(Object.assign(document.createElement('small'), { textContent: style }));
    button.setAttribute('aria-pressed', id === list.current);
    button.onclick = () => act({ type: 'voice', voice: id });
    return button;
  }));
}

function renderAdmin(isAdmin, muted, trouble, guests) {
  $('trouble').hidden = !trouble;
  if (trouble) {
    $('trouble').textContent = trouble.stuck
      ? 'The AI is not delivering, and there is no saved round. Wait a little, or end the game.'
      : `The AI is not delivering, so saved rounds are filling in. ${trouble.left ? `Unseen rounds left: ${trouble.left}.` : 'The next ones will be repeats. A good moment to end the game?'}`;
  }
  $('hostMute').textContent = muted ? 'Unmute voice' : 'Mute voice';
  const idle = ['lobby', 'podium'].includes(view.phase);
  $('admin').hidden = !isAdmin;
  const left = view.total - view.number;
  $('hostSkip').textContent = view.briefing ? 'Skip the rules' : 'Skip';
  $('progress').textContent = view.phase === 'lobby' && !view.resumeAt ? `${plural(view.total, 'round')} planned` : idle ? '' : view.number === 0 ? `${plural(left, 'round')} to go` : left === 0 ? 'Last round' : `Round ${view.number} of ${view.total}, ${left} to go`;
  $('hostStart').hidden = !idle;
  $('hostContinue').hidden = !view.resumeAt;
  $('hostContinue').textContent = `Continue from round ${view.resumeAt}`;
  $('hostStart').textContent = view.resumeAt ? 'Start again' : view.phase === 'podium' ? 'Play again' : 'Start the game';
  for (const id of ['hostPause', 'hostSkip', 'hostFinish']) $(id).hidden = idle;
  $('hostReset').hidden = view.phase === 'lobby';
  $('hostQuestions').hidden = view.phase !== 'lobby' || !guests?.some(({ answers }) => answers);
  $('hostPause').textContent = view.paused ? 'Resume' : 'Pause';
}

// ---- Rendering

function render(next) {
  const previous = view;
  view = next;
  endsAt = performance.now() + next.remaining;
  const playing = next.phase === 'playing';

  $('header').hidden = false;
  $('name').textContent = next.player.name;
  $('score').textContent = plural(next.player.score, 'point');
  $('clock').hidden = !playing;
  const guessing = playing && !next.vote && !next.play && !next.choice && !next.picker?.mine;
  const wasGuessing = !$('guessForm').hidden;
  $('guessForm').hidden = !guessing;
  $('guess').maxLength = next.pranks?.some(({ id }) => id === 'mouse') ? 80 : 40;
  // A number gets the keyboard of a calculator.
  const mode = next.kind === 'number' ? 'decimal' : 'text';
  if ($('guess').inputMode !== mode) $('guess').inputMode = mode;
  $('ready').hidden = next.phase !== 'leaderboard' || next.ready || next.final || !next.landed;
  setSecret('whisperText', next.whisper && `Whisper: ${next.whisper}`);
  setSecret('hintText', next.hint && `${theme.hint}: ${next.hint}`);
  document.body.dataset.midnight = next.midnight?.step ?? '';
  renderNext();
  renderPick();
  renderChoice();
  renderJokers();
  renderPranks();
  renderVote();
  if ((next.phase !== 'leaderboard' || next.ready) && $('plot').open) $('plot').close();
  plays.render(next); // after the pranks: a bat turns the map over
  if (guessing && !wasGuessing) $('guess').value = '';
  showPreview();

  if (guessing) {
    // Only the button is blocked. Disabling the box would close the keyboard, and time is short.
    $('send').disabled = Boolean(next.refusal);
    $('guessLabel').textContent = next.refusal ? next.refusal : `${next.category?.question ?? 'What is it?'}${next.language ? ` In ${next.language}!` : ''}`;
    if (previous?.phase === 'playing' && previous.frame !== next.frame) buzz(60);
  }
  const message = messageFor(next);
  $('panel').hidden = !message;
  if (message) show(...message);
}

// What the ring has stopped on.
function renderNext() {
  const { next, phase } = view;
  $('next').hidden = phase !== 'leaderboard' || !next;
  if (!next) return;
  const { title, color } = KINDS[next.kind];
  $('next').style.background = color;
  $('nextIcon').textContent = next.icon;
  $('nextTitle').textContent = next.fighters ? `${next.fighters.map(({ name }) => name).join(' vs ')}` : next.title;
  $('nextWho').textContent = next.fighters ? 'A fight! The others bet.' : next.picker ? `Chosen by ${next.picker.id === view.player.id ? 'you' : next.picker.name}` : next.title === title ? '' : title;
}

// Four answers, on hard subjects.
function renderChoice() {
  const { choice, picker } = view;
  $('choice').hidden = !choice || Boolean(picker?.mine);
  if ($('choice').hidden) return;
  $('choiceTitle').textContent = choice.refusal ?? view.category?.question ?? 'Which one is it?';
  $('choiceOptions').replaceChildren(...choice.options.map(({ id, text }, index) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: text, disabled: Boolean(choice.refusal) });
    button.style.background = VOTE_COLORS[index];
    button.setAttribute('aria-pressed', choice.mine === id);
    button.onclick = () => act({ type: 'choose', option: id });
    return button;
  }));
}

// What a rival has done to this player, all through the round.
function renderPranks() {
  const pranks = ['intro', 'playing'].includes(view.phase) ? view.pranks : [];
  const key = pranks.map(({ id, by }) => id + by).join();
  document.body.classList.toggle('bat', view.phase === 'playing' && pranks.some(({ id }) => id === 'bat'));
  if ($('pranks').dataset.key === key) return;
  $('pranks').dataset.key = key;
  $('pranks').replaceChildren(...pranks.map(({ icon, tip, by, own }) => {
    const line = document.createElement('p');
    line.append(Object.assign(document.createElement('b'), { textContent: icon }), own ? tip : `${by}: ${tip}`);
    return line;
  }));
}

// What will really fly, when a mouse or a mirror has been at it.
function showPreview() {
  const tricks = (view?.pranks ?? []).map(({ id }) => id);
  const text = $('guess').value.trim();
  $('preview').hidden = !text || !isGarbled(tricks);
  $('preview').textContent = `Will fly as: ${garble(tricks, text.replace(/\s+/g, ' '))}`;
}

function renderVote() {
  const { vote, player } = view;
  $('vote').hidden = !vote;
  if (!vote) return;
  $('voteQuestion').textContent = vote.question;
  $('voteQuote').textContent = vote.quote ? `“${vote.quote}”` : '';
  $('voteFaces').replaceChildren(...vote.faces.map(({ id, name }, index) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name, disabled: id === player.id || id === vote.removed });
    button.classList.toggle('removed', id === vote.removed);
    button.style.background = VOTE_COLORS[index];
    button.setAttribute('aria-pressed', vote.mine === id);
    button.onclick = () => act({ type: 'vote', target: id });
    return button;
  }));
}

// What the panel says: [title, text, colour].
function messageFor({ phase, player, rank, playing, paused, twist, subject, result, guess, ...rest }) {
  if (paused) return ['Paused', 'The host has paused the game.'];
  if (phase === 'lobby') return [`You’re in, ${player.name}!`, 'Keep this page open. The game starts soon on the TV.\nTip: in your phone’s settings, let the screen stay on for 5 minutes.', 'gold'];
  if (phase === 'waiting') return ['Look at the TV', rest.briefing ? 'The host is explaining the rules.' : 'The painter is at work on the next round.', 'ice'];
  if (phase === 'midnight') return midnightMessage(rest.midnight);
  if (phase === 'awards') return rest.award.mine ? [`${rest.award.icon} ${rest.award.title}!`, `${rest.award.text}. Take a bow!`, 'pink'] : [`${rest.award.icon} ${rest.award.title}`, `${rest.award.player.name}! ${rest.award.text}.`, 'gold'];
  if (phase === 'gift') return giftMessage(rest.gift);
  if (phase === 'show') return ['Look at the TV!', 'The jokers are out. Is one of them for you?', 'pink'];
  if (phase === 'intro') {
    if (rest.picker?.mine) return ['This one is yours!', 'They are looking for what you chose. Keep a straight face!', 'pink'];
    if (rest.fighting) return ['You are fighting!', 'Stand up, and keep this phone in your hand!', 'red'];
    const [first] = rest.pranks;
    if (first) return [first.own ? 'It bounced back!' : 'You are sabotaged!', `${rest.category.title} Good luck!`, 'red'];
    const round = rest.firstOfYear ? `The first round of ${rest.firstOfYear}: double points!` : rest.number === rest.total ? 'Last round!' : `Round ${rest.number} of ${rest.total}.`;
    const about = [round, rest.category?.rule && `${rest.category.rule}.`, rest.rules, twist && `Twist: ${twist.title}\n${twist.text}`].filter(Boolean).join(' ');
    return [rest.category?.title ?? round, about === round ? `${round} Eyes on the TV…` : about, rest.category?.id === 'player' ? 'pink' : 'gold'];
  }
  if (phase === 'playing' && rest.play) return playMessage({ player, play: rest.play, kind: rest.kind });
  if (phase === 'playing' && rest.picker?.mine) return ['Keep a straight face!', 'They are looking for what you chose. You win 20 points for each person who finds it.', 'pink'];
  if (phase === 'playing' && rest.choice) return rest.choice.mine === null ? ['Still nobody!', `So here are four answers. The right one wins ${plural(rest.choice.value, 'point')}.`, 'pink'] : ['Got it!', 'You can still change your mind.', 'gold'];
  if (phase === 'playing' && rest.vote) return voteMessage({ subject, vote: rest.vote });
  if (phase === 'playing') return playingMessage({ guess, ...rest });
  if (phase === 'reveal') return revealMessage(result);
  if (phase === 'leaderboard') {
    const place = `You’re ${ordinal(rank)}`;
    if (rest.final) return [place, `Out of ${playing}. That was the last round, the podium is coming!`, 'gold'];
    const left = rest.total - rest.number;
    const ahead = left === 1 ? 'Only the last round to go!' : `${left} rounds to go.`;
    const what = !rest.landed ? 'The ring is choosing the next round. Look at the TV!' : rest.ready ? 'Waiting for the others…'
      : rest.noJoker ? 'You chose the next answer, so no joker for you. Tap Ready!' : Object.values(rest.jokers).includes('available') ? 'Want to play a joker? Do it first, then tap Ready.' : 'Tap when you are ready for the next round.';
    return [place, `Out of ${playing}. ${ahead}\n${what}`, rest.ready ? 'ice' : ''];
  }
  if (rest.played === false) return [`You’re in, ${player.name}!`, 'A game has just ended. Keep this page open: the next one starts soon.', 'gold'];
  if (rank === 1) return ['You win!', `${plural(player.score, 'point')}. Take a bow, champion!`, 'pink'];
  return [`You finish ${ordinal(rank)}`, `${plural(player.score, 'point')}. ${rank <= 3 ? 'You are on the podium!' : theme.bye}`, 'gold'];
}

function midnightMessage({ step, year }) {
  if (step === 'soon') return ['Everybody up!', 'The new year is only seconds away. Glasses up, eyes on the TV!', 'gold'];
  if (step === 'count') return ['Shout it!', 'Ten, nine, eight…', 'red'];
  return [`Happy ${year}!`, 'Bonne année! Kiss somebody, hug everybody. The next round counts double!', 'pink'];
}

function giftMessage({ joker, mine, names }) {
  if (joker) return [`New joker: ${JOKERS[joker][0]}!`, `${JOKERS[joker][1]}\nYou can play it on the leaderboard, before you tap Ready.`, 'gold'];
  if (mine) return ['Your jokers are back!', `${theme.giver}. Play one on the leaderboard, before you tap Ready.`, 'pink'];
  return [theme.giver, `${names.length > 5 ? 'Everyone but the top three' : names.join(', ')}: ${names.length > 1 ? 'their' : 'all the'} jokers are back. Watch out!`, 'ice'];
}

function voteMessage({ subject, vote }) {
  if (subject) return ['Psst… it’s you!', `You said this! ${vote.mine ? 'Well played. Keep a straight face.' : 'Tap any name, so that nobody suspects you.'}\n10 points for each person who picks someone else.`, 'pink'];
  if (vote.mine) return ['Got it!', 'You can still change your mind.', 'gold'];
  return ['Who said that?', 'Tap a name. If you are right, you win 50 points.', 'pink'];
}

function playingMessage({ guess, value, closing, category, ...rest }) {
  const said = `“${guess?.text}”`;
  if (!guess?.current) {
    if (closing) return ['Time’s up!', 'Checking the last balloons…', 'ice'];
    const warm = guess?.verdict === 'warm' ? `You were warm with ${said}. ` : '';
    if (rest.kind === 'number') return [category.question, `${warm}${category.rule}. A right answer wins ${plural(value, 'point')}, and being close wins 20.`];
    return [category?.title ?? 'What do you see?', `${warm}A right answer wins ${plural(value, 'point')}. A silly one costs 10!`];
  }
  return {
    warm: ['You’re warm!', `${said} is close: 20 points at least. Only you can see this.`, 'gold'],
    wrong: guess.cost ? ['Boom!', `It’s not ${said}, and the bomb costs you ${plural(guess.cost, 'point')}.`, 'red'] : ['Pop!', `It’s not ${said}. Try again on the next picture.`, 'red'],
    language: [`In ${rest.language}!`, `Quick, say ${said} again in ${rest.language}!`, 'gold'],
    void: [theme.lost, `The referee missed ${said}. Send it again!`, 'ice'],
  }[guess.verdict] ?? (closing ? ['Still flying…', `${said} has not popped. Fingers crossed!`, 'ice'] : ['Up it goes!', `${said} is flying on the TV. Will it pop?`, 'ice']);
}

function revealMessage({ kind, answer, winner, prize, text, silly, subject, fooled, vote, gain, ...rest }) {
  const it = answer.replace(/^(An?|The) /, (article) => article.toLowerCase());
  const points = gain > 0 ? `You win ${plural(gain, 'point')}.` : gain < 0 ? `You lose ${plural(-gain, 'point')}.` : '';
  if (vote) {
    if (subject) return [fooled ? `You fooled ${fooled}!` : 'They know you too well!', points, 'pink'];
    if (prize === 'right') return ['You knew it!', `It was ${answer}.\n${points}`, 'pink'];
    return [`It was ${answer}!`, vote.voted ? `${answer} fooled you.` : 'You did not vote this time.', 'ice'];
  }
  if (kind === 'fight') return fightResult(rest.fight, answer, points);
  if (kind === 'pin') return [rest.km === null ? 'No pin!' : `${rest.km.toLocaleString('en')} km away`, `${answer}\n${points || (rest.km === null ? 'Next time, tap the map.' : 'Only the three closest pins win.')}`, prize ? 'pink' : 'ice'];
  if (kind === 'race') return [rest.rank ? `You finish ${ordinal(rest.rank)}!` : 'The race is over', `${rest.rank === 1 ? 'What a pilot!' : `${answer} wins the Great Race.`}\n${points}`, prize ? 'pink' : 'ice'];
  if (rest.picker) return [rest.found ? `${plural(rest.found, 'person').replace('persons', 'people')} found it!` : 'Too hard!', `You chose ${it}.\n${points}`, 'pink'];
  const dud = silly.length ? `\n${theme.dud.icon} ${theme.dud.title} for ${silly.map((guess) => `“${guess}”`).join(' and ')}: that was not a real guess.` : '';
  if (rest.chose !== null) return [prize === 'right' ? 'Good choice!' : rest.chose ? 'Not that one!' : 'You did not choose', `${answer}\n${points}${dud}`, prize === 'right' ? 'pink' : 'ice'];
  if (prize === 'first') return ['You got it first!', `${answer}\n${points}${dud}`, 'pink'];
  if (prize === 'right') return ['You got it too!', `${answer}\n${points}${dud}`, 'pink'];
  if (prize === 'closest') return ['The closest!', `${answer}\n${points}`, 'pink'];
  if (prize === 'funniest') return ['Funniest answer!', `“${text}” made the jury laugh.\n${points}${dud}`, 'gold'];
  if (prize === 'near') return ['So close!', `${answer}\n${points}${dud}`, 'gold'];
  if (dud) return [`${theme.dud.title} for you!`, `It was ${it}.${dud}\n${points}`, 'red'];
  return [winner ? `${winner} got it!` : 'Nobody got it!', `${answer}\n${points}`, 'ice'];
}

function fightResult({ fought, bet, draw, champion }, answer, points) {
  if (fought) return [champion ? 'You win the fight!' : draw ? 'A draw!' : 'Knocked out!', champion || draw ? points : `${answer} was stronger. This time.\n${points}`, champion ? 'pink' : 'ice'];
  return [draw ? 'A draw!' : `${answer} wins!`, points || (bet ? 'You believed in the other one.' : 'You did not bet this time.'), points ? 'pink' : 'ice'];
}

// Only the jokers that have arrived, once the ring has stopped, and before tapping Ready. Each says
// what it will do in the round that comes.
function renderJokers() {
  const { jokers, phase, final, ready, landed, next, shielded, noJoker } = view;
  const mine = Object.keys(JOKERS).filter((id) => jokers[id]);
  $('jokers').hidden = !mine.length || phase !== 'leaderboard' || final || ready || !landed || noJoker;
  if ($('jokers').hidden) return;
  $('jokerGrid').style.setProperty('--count', mine.length);
  const played = mine.some((id) => jokers[id] === 'armed'); // one joker per round
  const { whisper } = KINDS[next.kind];
  const effect = { ...Object.fromEntries(Object.entries(JOKERS).map(([id, [, , text]]) => [id, text])), whisper: whisper ?? 'Not in a fight' };
  for (const id of Object.keys(JOKERS)) {
    const state = jokers[id];
    $(id).hidden = !state;
    $(id).disabled = state !== 'available' || played || (id === 'whisper' && !whisper);
    $(id).classList.toggle('armed', state === 'armed');
    $(id).querySelector('small').textContent = state === 'used' ? 'Used' : state === 'armed' ? (id === 'sabotage' && shielded ? 'Shield up!' : 'Ready!') : played ? 'One per round' : effect[id];
  }
}

function setSecret(id, text) {
  $(id).hidden = !text;
  $(id).textContent = text ?? '';
}

function show(title, text, color = '') {
  $('title').textContent = title;
  $('text').textContent = text;
  if (shown === title) {
    $('panel').className = `panel ${color}`;
    return;
  }
  shown = title;
  $('panel').className = `panel ${color}`;
  void $('panel').offsetWidth; // restart the animation
  $('panel').classList.add('bump');
  if (['gold', 'red', 'pink'].includes(color)) buzz(40);
}

function notice(text) {
  $('notice').textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('notice').textContent = ''; }, 3500);
}

function buzz(ms) {
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms);
}

setInterval(() => {
  if (view?.phase !== 'playing') return;
  const left = view.paused ? view.remaining : Math.max(0, endsAt - performance.now());
  const seconds = Math.ceil(left / 1000);
  $('clockBar').style.width = `${view.duration ? (left / view.duration) * 100 : 0}%`;
  if (view.vote || view.choice || view.play) $('clockText').textContent = seconds === 0 ? 'Time’s up!' : view.kind === 'race' ? plural(seconds, 'second') : `${plural(seconds, 'second')} to ${view.kind === 'pin' ? 'place your pin' : view.kind === 'fight' ? 'go' : 'choose'}`;
  else $('clockText').textContent = seconds === 0 || view.closing
    ? 'Time’s up!'
    : view.nextValue === null ? `The answer in ${plural(seconds, 'second')}` : view.choiceNext ? `Four answers in ${plural(seconds, 'second')}, worth ${view.nextValue}` : `Next picture in ${plural(seconds, 'second')}, worth ${view.nextValue}`;
}, 100);
