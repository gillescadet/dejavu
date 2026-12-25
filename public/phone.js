import { stayAwake } from '/shared/awake.js';
import { landscape, lights } from '/shared/christmas.js';
import { connect } from '/shared/live.js';

const $ = (id) => document.getElementById(id);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;

// The link in the QR code is the player's whole identity. Nothing is stored on the phone,
// so scanning the code again always works, even on another phone or a new network.
const token = location.pathname.match(/^\/p\/([\w-]+)$/)?.[1];

let view = null;
let endsAt = 0;
let live = null;
let shown = ''; // what the panel says, to animate only real changes
let noticeTimer;
let offlineTimer = null;

$('decor').innerHTML = lights(480, 3, { drop: 16, perSwag: 5 }) + landscape({ back: '#0F574F', snow: '#125F57', width: 480, height: 130, trees: [[60, 100, 0.6, '#145B53'], [420, 96, 0.75, '#145B53']] });

if (token) {
  stayAwake();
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
      notice('That did not reach the game. Check your Wi-Fi, then try again.');
      const box = type === 'guess' ? $('guess') : action === 'answer' ? $('answer') : null;
      if (box && !box.value) box.value = text;
    },
    onMessage(message) {
      if (message.type === 'unknown') return show('Who are you?', 'This code is not in the game. Register on the MacBook to get a new one.', 'red');
      if (message.type === 'phone') {
        render(message.view);
        renderAdmin(message.admin, message.muted, message.trouble);
        renderInterview(message.interview);
        renderVoices(message.voices);
        renderAnswers(message.guests);
      }
      if (message.type === 'refused') notice(message.reason);
    },
  });
} else {
  show('Déjà Vu', 'Register on the MacBook, then scan your own code to play.');
}

// ---- Actions

const act = (message) => live.send(message);

$('guessForm').onsubmit = (event) => {
  event.preventDefault();
  const text = $('guess').value.trim();
  if (!text || view.refusal) return;
  act({ type: 'guess', text });
  $('guess').value = '';
};
$('send').onmousedown = (event) => event.preventDefault(); // keeps the keyboard open
$('ready').onclick = () => act({ type: 'ready' });
$('double').onclick = () => act({ type: 'double' });
$('whisper').onclick = () => act({ type: 'whisper' });
$('sabotage').onclick = () => {
  $('targets').replaceChildren(...view.targets.map(({ id, name }) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
    button.onclick = () => {
      act({ type: 'sabotage', target: id });
      $('victims').close();
    };
    return button;
  }));
  $('victims').showModal();
};
$('mercy').onclick = () => $('victims').close();

$('inviteYes').onclick = () => act({ type: 'interview', action: 'start' });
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
function renderInterview({ step, question, number, max, mayStop }) {
  const tooLate = view.phase === 'leaderboard' && view.number >= view.total;
  $('interview').hidden = tooLate || !['lobby', 'waiting', 'leaderboard'].includes(view.phase) || (step === 'done' && view.phase !== 'lobby');
  $('invite').hidden = step !== 'invite';
  $('answerForm').hidden = step !== 'asking';
  $('interviewDone').hidden = step !== 'done';
  if (step !== 'asking') return;
  $('questionNumber').textContent = `Question ${number} of ${max}`;
  $('question').textContent = question ?? 'Hmm, let me think…';
  $('answer').disabled = !question;
  $('answerSend').disabled = !question;
  $('answerStop').hidden = !mayStop || !question;
}

const host = (action) => act({ type: 'host', action });
$('hostStart').onclick = () => host('start');
$('hostContinue').onclick = () => host('continue');
$('hostPause').onclick = () => host(view.paused ? 'resume' : 'pause');
$('hostSkip').onclick = () => host('skip');
$('hostFinish').onclick = () => { if (confirm('End the game now and show the podium?')) host('finish'); };
$('hostReset').onclick = () => { if (confirm('Go back to the welcome page? This game stops and all scores return to zero. Players stay registered.')) host('reset'); };

$('hostMute').onclick = () => host('mute');

$('hostVoice').onclick = () => $('voices').showModal();
$('voicesDone').onclick = () => $('voices').close();

// For the host, before the game: who will be a round, and who still has questions to answer.
function renderAnswers(guests) {
  $('answers').hidden = !guests?.length;
  if (!guests?.length) return;
  const missing = guests.filter(({ ready }) => !ready).map(({ name, answers, of }) => `${name} (${answers} of ${of})`);
  const count = guests.length - missing.length;
  $('answers').textContent = missing.length ? `★ ${count} of ${guests.length} get their own round. Questions not finished: ${missing.join(', ')}.` : `★ Everyone gets their own round.`;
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

function renderAdmin(isAdmin, muted, trouble) {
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
  $('guessForm').hidden = !playing;
  $('ready').hidden = next.phase !== 'leaderboard' || next.ready || next.final;
  setSecret('whisperText', next.whisper && `Whisper: ${next.whisper}`);
  setSecret('hintText', next.hint && `A little help from Santa: ${next.hint}`);
  renderJokers(playing);
  if (!playing && $('victims').open) $('victims').close();

  if (playing) {
    // Only the button is blocked. Disabling the box would close the keyboard, and time is short.
    $('send').disabled = Boolean(next.refusal);
    $('send').textContent = next.subject ? 'Send a decoy' : 'Send my balloon';
    $('guessLabel').textContent = next.refusal ? next.refusal : `${next.category?.question ?? 'What is it?'}${next.french ? ' In French!' : ''}`;
    if (previous?.phase === 'playing' && previous.frame !== next.frame) buzz(60);
  }
  show(...messageFor(next));
}

// What the panel says: [title, text, colour].
function messageFor({ phase, player, rank, playing, paused, twist, subject, result, guess, ...rest }) {
  if (paused) return ['Paused', 'The host has paused the game.'];
  if (phase === 'lobby') return [`You’re in, ${player.name}!`, 'Keep this page open. The game starts soon on the TV.\nTip: in your phone’s settings, let the screen stay on for 5 minutes.', 'gold'];
  if (phase === 'waiting') return ['Look at the TV', rest.briefing ? 'The host is explaining the rules.' : 'The painter is at work on the next round.', 'ice'];
  if (phase === 'intro') {
    if (subject) return subjectMessage(rest);
    const round = rest.number === rest.total ? 'Last round!' : `Round ${rest.number} of ${rest.total}.`;
    return [rest.category?.title ?? round, `${round} ${twist ? `Twist: ${twist.title}\n${twist.text}` : 'Eyes on the TV…'}`, rest.category?.id === 'player' ? 'pink' : 'gold'];
  }
  if (phase === 'playing') return playingMessage({ guess, subject, ...rest });
  if (phase === 'reveal') return revealMessage(result);
  if (phase === 'leaderboard') {
    const place = `You’re ${ordinal(rank)}`;
    if (rest.final) return [place, `Out of ${playing}. That was the last round, the podium is coming!`, 'gold'];
    const left = rest.total - rest.number;
    const ahead = left === 1 ? 'Only the last round to go!' : `${left} rounds to go.`;
    return [place, `Out of ${playing}. ${ahead}\n${rest.ready ? 'Waiting for the others…' : 'Tap when you are ready for the next round.'}`, rest.ready ? 'ice' : ''];
  }
  if (rank === 1) return ['You win!', `${plural(player.score, 'point')}. Take a bow, champion!`, 'pink'];
  return [`You finish ${ordinal(rank)}`, `${plural(player.score, 'point')}. ${rank <= 3 ? 'You are on the podium!' : 'Merry Christmas!'}`, 'gold'];
}

function subjectMessage({ subjectShare }) {
  const now = subjectShare == null ? '' : `\nFound now, you earn ${subjectShare}.`;
  return ['Psst… it’s you!', `This round is about you. Keep a straight face, or send free decoys. The later they find you, the more you earn. If nobody does, you get nothing.${now}`, 'pink'];
}

function playingMessage({ guess, subject, sabotagedBy, value, closing, category, ...rest }) {
  if (subject && !guess?.current) return subjectMessage(rest);
  if (sabotagedBy) return ['Sabotaged!', `${sabotagedBy} blocked you for this picture. Remember that.`, 'red'];
  const said = `“${guess?.text}”`;
  if (!guess?.current) {
    if (closing) return ['Time’s up!', 'Checking the last balloons…', 'ice'];
    const warm = guess?.verdict === 'warm' ? `You were warm with ${said}. ` : '';
    return [category?.title ?? 'What do you see?', `${warm}The first right answer wins ${plural(value, 'point')}, the others half. No idea? Be funny!`];
  }
  return {
    warm: ['You’re warm!', `${said} is close. Only you can see this.`, 'gold'],
    wrong: ['Pop!', `It’s not ${said}. Try again on the next picture.`, 'red'],
    french: ['En français !', `You must answer in French. Quick, try ${said} again!`, 'gold'],
    decoy: ['Nicely done', `${said} is flying on the TV. They suspect nothing.`, 'pink'],
    tooTrue: ['Careful!', `${said} would give you away, so the TV did not show it. Try another.`, 'red'],
    void: ['Lost in the snow', `The referee missed ${said}. Send it again!`, 'ice'],
  }[guess.verdict] ?? (closing ? ['Still flying…', `${said} has not popped. Fingers crossed!`, 'ice'] : ['Up it goes!', `${said} is flying on the TV. Will it pop?`, 'ice']);
}

function revealMessage({ answer, winner, prize, text, subject, gain }) {
  const points = gain > 0 ? `You earn ${plural(gain, 'point')}.` : '';
  if (prize === 'first') return ['You got it first!', `${answer}\n${points}`, 'pink'];
  if (prize === 'right') return ['You got it too!', `${answer}\n${points}`, 'pink'];
  if (prize === 'funniest') return ['Funniest answer!', `“${text}” made the jury laugh.\n${points}`, 'gold'];
  if (prize === 'silliest') return ['Silliest answer!', `“${text}”. Gloriously wrong!\n${points}`, 'gold'];
  if (subject) return winner ? [`${winner} found you!`, gain ? `Well hidden. ${points}` : 'That was quick! No points this time.', 'pink'] : ['Too well hidden!', 'Nobody found you, so you earn nothing this time.', 'ice'];
  return [winner ? `${winner} got it!` : 'Nobody got it!', `${answer}\n${points}`, 'ice'];
}

function renderJokers(playing) {
  const { jokers, phase, subject, frame, frames, final } = view;
  const between = ['waiting', 'intro', 'leaderboard'].includes(phase) && !(phase === 'leaderboard' && final);
  $('jokers').hidden = !playing && !between;
  const paint = (id, usable, hint) => {
    const state = jokers[id];
    $(id).disabled = state !== 'available' || !usable;
    $(id).classList.toggle('armed', state === 'armed');
    $(id).querySelector('small').textContent = state === 'used' ? 'Used' : state === 'armed' ? 'Ready!' : hint;
  };
  paint('double', between, between ? 'Next win counts twice' : 'Between rounds');
  paint('whisper', playing && !subject, 'A clue, for half');
  paint('sabotage', playing && frame < frames - 1, playing && frame === frames - 1 ? 'Too late now' : 'Block a rival');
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
  $('clockText').textContent = seconds === 0 || view.closing
    ? 'Time’s up!'
    : view.nextValue === null ? `The answer in ${plural(seconds, 'second')}` : `Next picture in ${plural(seconds, 'second')}, worth ${view.nextValue}`;
}, 100);
