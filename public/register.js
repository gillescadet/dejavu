import { landscape, lights, night } from '/shared/decor.js';
import { avatarSvg, randomAvatar } from '/shared/faces.js';
import { connect } from '/shared/live.js';
import { fitStage } from '/shared/stage.js';

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let mode = 'camera'; // camera (live), photo (taken) or drawing
let cameraReady = false;
let selfie = null;
let avatar = null;
let counting = false;
let saving = false;
let editing = null; // the guest getting a new photo: { id, name }
let registered = false; // the guest in the form already has a code
let card = null; // whose code is on show: { id, name, svg }
let guests = [];

fitStage($('stage'));
$('decor').innerHTML = document.documentElement.dataset.theme === 'christmas'
  ? lights(1280, 5) + landscape({ back: '#D94A60', height: 110 })
  : night({ height: 530, stars: 70, planet: { x: 905, y: 470, r: 46 }, bursts: [[420, 92, 46, '#8FE4FF'], [870, 96, 60, '#FF8CC0'], [30, 440, 40, '#FFD36B']] }) + lights(1280, 5);
render();
startCamera();
connect({
  onMessage(message) {
    if (message.type !== 'players') return;
    guests = message.players;
    renderGuests();
    renderCard();
  },
});

$('shoot').onclick = () => {
  if (mode === 'camera') return takePhoto();
  if (mode === 'photo') mode = 'camera';
  if (mode === 'drawing') avatar = randomAvatar();
  render();
};

$('swap').onclick = () => {
  if (mode === 'drawing') {
    mode = 'camera';
    if (!cameraReady) startCamera();
  } else {
    mode = 'drawing';
    avatar = randomAvatar();
  }
  showError('');
  render();
};

$('form').onsubmit = async (event) => {
  event.preventDefault();
  if (registered) return nextGuest();
  if (mode === 'camera') return showError('Take a photo or pick a drawing first.');
  saving = true;
  render();
  try {
    const face = mode === 'photo' ? { selfie } : { avatar };
    if (editing) {
      const { id } = await api(`/api/players/${editing.id}/face`, face);
      nextGuest();
      await showCode(id);
      saving = false;
      return render();
    }
    const player = await api('/api/players', { name: $('name').value, ...face });
    registered = true;
    showError('');
    await showCode(player.id);
  } catch (error) {
    showError(error.message);
  }
  saving = false;
  render();
};

$('retake').onclick = () => {
  if (editing) return nextGuest();
  const { id, name } = card;
  nextGuest();
  editing = { id, name };
  $('name').value = name;
  showCode(id).catch((error) => showError(error.message));
  render();
};

$('remove').onclick = () => {
  $('removalTitle').textContent = `Delete ${card.name}?`;
  $('removalLabel').textContent = `Type “${card.name}” to confirm`;
  $('typedName').value = '';
  $('removalError').textContent = '';
  $('confirmRemoval').disabled = true;
  $('removal').showModal();
};
$('keep').onclick = () => $('removal').close();
$('typedName').oninput = () => { $('confirmRemoval').disabled = $('typedName').value.normalize('NFC').trim() !== card.name; };
$('removalForm').onsubmit = async (event) => {
  event.preventDefault();
  try {
    await api(`/api/players/${card.id}/delete`, { name: $('typedName').value });
    $('removal').close();
    nextGuest();
  } catch (error) {
    $('removalError').textContent = error.message;
  }
};

async function startCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    $('video').srcObject = stream;
    await $('video').play();
    cameraReady = true;
  } catch (error) {
    console.error(error);
    if (mode === 'camera') {
      mode = 'drawing';
      avatar = randomAvatar();
    }
    showError('The camera is not available, so here is a drawing. To use the camera, allow it in the browser.');
  }
  render();
}

async function takePhoto() {
  counting = true;
  render();
  for (const number of [3, 2, 1]) {
    $('countdown').textContent = number;
    await wait(700);
  }
  selfie = capture();
  counting = false;
  mode = 'photo';
  showError('');
  render();
  if (!$('name').value) $('name').focus();
}

// Crops to the shape of the balloon window, mirrored like the live view.
function capture() {
  const video = $('video');
  const canvas = Object.assign(document.createElement('canvas'), { width: 572, height: 628 });
  const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
  const width = video.videoWidth * scale;
  const height = video.videoHeight * scale;
  const context = canvas.getContext('2d');
  context.translate(canvas.width, 0);
  context.scale(-1, 1);
  context.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

function nextGuest() {
  registered = false;
  editing = null;
  selfie = null;
  card = null;
  mode = cameraReady ? 'camera' : 'drawing';
  avatar = randomAvatar();
  $('name').value = '';
  render();
  $('name').focus();
}

async function showCode(id) {
  card = await api(`/api/players/${id}/code`);
  renderCard();
}

function render() {
  $('video').hidden = mode !== 'camera';
  $('photo').hidden = mode !== 'photo';
  if (selfie) $('photo').src = selfie;
  $('drawing').hidden = mode !== 'drawing';
  if (mode === 'drawing') $('drawing').innerHTML = avatarSvg(avatar);
  $('countdown').hidden = !counting;

  $('shoot').textContent = { camera: 'Take my photo', photo: 'Take it again', drawing: 'Another drawing' }[mode];
  $('shoot').disabled = registered || counting || saving || (mode === 'camera' && !cameraReady);
  $('swap').textContent = mode === 'drawing' ? 'Use the camera instead' : 'Use a drawing instead';
  $('swap').disabled = registered || counting || saving;
  $('heading').textContent = editing ? `A new face for ${editing.name}` : 'Show us your game face';
  $('name').readOnly = registered || Boolean(editing);
  $('submit').textContent = editing ? 'Save my new face' : registered ? 'Register next guest' : 'Get my code';
  $('submit').disabled = counting || saving;
  renderCard();
}

function renderCard() {
  $('qr').className = card ? '' : 'empty';
  $('cardActions').hidden = !card;
  $('retake').textContent = editing ? 'Keep the old one' : 'New photo';
  $('remove').hidden = Boolean(editing);
  if (!card) {
    $('qr').textContent = '?';
    $('cardTitle').textContent = 'Your code';
    $('cardText').textContent = 'It appears here once you have a face and a name';
    return;
  }
  if ($('qr').dataset.id !== card.id || !$('qr').firstElementChild) $('qr').innerHTML = card.svg;
  $('qr').dataset.id = card.id;
  const { connected, interviewed } = guests.find(({ id }) => id === card.id) ?? {};
  $('cardTitle').textContent = `${card.name}’s code`;
  $('cardText').textContent = !connected ? 'Scan it with your phone to play' : interviewed ? 'Connected! One of your answers may come up on the TV' : 'Connected. Now answer the questions on your phone';
}

function renderGuests() {
  $('footerText').textContent = guests.length ? 'Lost your code? Click your face to see it again' : 'Nobody here yet. Who goes first?';
  const note = (className, textContent) => Object.assign(document.createElement('small'), { className, textContent });
  const count = (check) => `${guests.filter(check).length} of ${guests.length}`;
  if (guests.length) $('footerText').append(note('phones', `${count(({ connected }) => connected)} phones connected`), note('rounds', `${count(({ interviewed }) => interviewed)} have answered`));
  const [columns, face, name] = guests.length <= 5 ? [5, 96, 20] : guests.length <= 9 ? [9, 72, 17] : [10, 54, 14];
  $('guests').style.cssText = `--columns: ${columns}; --face: ${face}px; --name: ${name}px`;
  $('guests').replaceChildren(...guests.map((guest) => {
    const button = Object.assign(document.createElement('button'), { type: 'button' });
    button.setAttribute('aria-label', `Show ${guest.name}’s code. Phone ${guest.connected ? 'connected' : 'not connected'}. ${guest.answers ?? 0} answers. ${guest.interviewed ? 'One of them may come up in the game.' : ''}`);
    button.onclick = () => showCode(guest.id).catch((error) => showError(error.message));
    const portrait = Object.assign(document.createElement('span'), { className: 'portrait' });
    if (guest.hasSelfie) portrait.append(Object.assign(new Image(), { src: `/api/players/${guest.id}/selfie?v=${guest.faceVersion}`, alt: '' }));
    else portrait.innerHTML = avatarSvg(guest.avatar);
    // How many questions they have answered. A star: they are in the running for “Who said that?”.
    portrait.append(Object.assign(document.createElement('b'), { className: guest.interviewed ? 'answers star' : 'answers', textContent: guest.interviewed ? `★ ${guest.answers ?? ''}` : `${guest.answers}/${guest.questions}` }));
    button.append(portrait, Object.assign(document.createElement('span'), { className: 'guest-name', textContent: guest.name }));
    const item = document.createElement('li');
    item.className = guest.connected ? 'connected' : '';
    item.append(button);
    return item;
  }));
}

function showError(message) {
  $('error').textContent = message;
}

async function api(url, body) {
  let response;
  try {
    response = await fetch(url, body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('The game server is not answering. Is it still running?');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
