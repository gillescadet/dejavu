import { avatarSvg } from '/shared/faces.js';
import { themeOf } from '/shared/theme.js';
import { Effects } from '/tv/effects.js';
import { Sound } from '/tv/sound.js';

// What every scene of the TV shares: the latest news from the server, the scene on screen, the
// sounds, the confetti and the sky.
export const $ = (id) => document.getElementById(id);
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const theme = themeOf(document.documentElement.dataset.theme);
export const effects = new Effects($('fx'));
export const sound = new Sound();

export let view = null;
export let scene = null;
export let endsAt = 0;
export let showing = null; // what the current scene displays, so that late news does not start it again
export function setView(next) {
  view = next;
  endsAt = performance.now() + next.remaining;
}
export function setShowing(what) {
  showing = what;
}

// The sky does nothing until it is ready, and forever if this browser has no 3D: the game goes on.
const nothing = () => {};
const DARK = {
  ready: false, prepare: nothing, light: nothing, reset: nothing, home: nothing, visit: nothing, land: nothing, overview: nothing, spin: nothing, hideRing: nothing,
  celebrate: nothing, openWorld: nothing, closeWorld: nothing, fireworks: { burst: nothing, launch: nothing, write: nothing, face: nothing }, world: { isOpen: false, moveRockets: nothing, dropPins: nothing, hasRocket: () => true },
};
export let sky = DARK;
export async function openSky() {
  try {
    const { Galaxy } = await import('/tv/3d/galaxy.js');
    await document.fonts.load('40px "Bagel Fat One"'); // the ring writes with it
    sky = Object.assign(new Galaxy($('sky'), { calm }), { ready: true });
    sky.fireworks.onLaunch = () => sound.rocket();
    sky.fireworks.onBurst = (size) => sound.burst(size);
    sky.world.onLand = (what) => (what === 'pin' ? sound.bump() : sound.land());
    sky.onTick = (share) => sound.tick(share > 0.8);
  } catch (error) {
    console.error('No 3D sky:', error);
    document.body.classList.add('flat');
  }
}

// Fades to another scene. The sky behind does the travelling.
export function enter(id) {
  if (scene === id) return;
  for (const element of document.querySelectorAll('.scene.leaving')) element.classList.remove('leaving');
  if (scene) {
    const old = $(scene);
    old.classList.remove('on');
    old.classList.add('leaving');
    setTimeout(() => old.classList.remove('leaving'), 450);
  }
  $(id).classList.remove('leaving');
  $(id).classList.add('on');
  scene = id;
}

export function make(tag, className, text) {
  return Object.assign(document.createElement(tag), { className, textContent: text ?? '' });
}

export const findPlayer = (id) => view.players.find((player) => player.id === id);

const selfieOf = (player) => `/api/players/${player.id}/selfie?v=${player.faceVersion}`;

export function face(player) {
  const element = make('span', 'face');
  element.dataset.player = player.id;
  if (player.hasSelfie) element.append(Object.assign(new Image(), { src: selfieOf(player), alt: '' }));
  else element.innerHTML = avatarSvg(player.avatar);
  return element;
}

// The same face for the sky, which needs a loaded picture.
export async function faceImage(player) {
  const image = new Image();
  image.src = player.hasSelfie ? selfieOf(player) : `data:image/svg+xml,${encodeURIComponent(avatarSvg(player.avatar).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" '))}`;
  try { await image.decode(); } catch { return null; }
  return image;
}

const COLORS = ['#FFD36B', '#FF9A3C', '#FF8CC0', '#B79CFF', '#8FE4FF', '#7CF0B2'];
export function colorOf({ id }) {
  const ids = view.players.map((player) => player.id).sort();
  return COLORS[Math.max(0, ids.indexOf(id)) % COLORS.length];
}

// Everyone with their face and colour, for the map and the race.
export async function crowd(players) {
  return Promise.all(players.map(async (player) => ({ ...player, image: await faceImage(findPlayer(player.id) ?? player), color: colorOf(player) })));
}

// Confetti in front, and fireworks behind.
export function celebrate(x = 640, y = 300, count = 170) {
  effects.burst(x, y, count);
  sky.fireworks.burst(x, y, { size: 1.4, kind: 'ball' });
}
