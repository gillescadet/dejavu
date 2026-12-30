import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { Archive } from './archive.js';
import { askClaude } from './claude.js';
import { findEyes } from './eyes.js';
import { Game } from './game.js';
import { Host } from './host.js';
import { Hub, send } from './hub.js';
import { hasAnswered, Interviewer, MAX_QUESTIONS } from './interviewer.js';
import { createJudge } from './judge.js';
import { createJury } from './jury.js';
import { Media } from './media.js';
import { isLocal, isSameOrigin, lanAddress, localName } from './network.js';
import { paint as paintWithCodex } from './painter.js';
import { InvalidPlayer, PlayerStore, sameName } from './players.js';
import { loadSettings } from './settings.js';
import { Supply } from './supply.js';
import { createVoice } from './voice.js';
import { createWriter } from './writer.js';

const ROOT = path.join(import.meta.dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const MAX_BODY = 3_000_000;
export const UNKNOWN_PLAYER = 4004; // WebSocket close code: the phone must not retry

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.jpg': 'image/jpeg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.woff2': 'font/woff2',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const GAME_ACTIONS = new Set(['start', 'continue', 'pause', 'resume', 'skip', 'finish', 'reset', 'midnightNow']);

// "21:30" -> the next time a clock shows it. Just after midnight, "23:55" means a few minutes ago.
function nextTime(time) {
  if (!time) return null;
  const [hours, minutes] = time.split(':').map(Number);
  const at = new Date();
  at.setHours(hours, minutes, 0, 0);
  if (Date.now() - at.getTime() > 12 * 3_600_000) at.setDate(at.getDate() + 1);
  return at.getTime();
}

// Tests replace `ask`, `paint` and `speak`, which reach AI services.
export async function startServer({
  port, dataDir, settings = loadSettings(), address = lanAddress,
  ask = askClaude, paint = paintWithCodex, speak = createVoice({ dataDir, ...settings.voice }), eyes = findEyes,
}) {
  const players = new PlayerStore(dataDir);
  const media = new Media();
  const write = createWriter({ ask, model: settings.models.writer, checker: settings.models.checker });
  const supply = new Supply({ write, paint, archive: new Archive(dataDir), media });
  const judge = createJudge({ ask, model: settings.models.judge });
  const jury = createJury({ ask, model: settings.models.jury });
  const progressFile = path.join(dataDir, 'game.json');
  const saved = existsSync(progressFile) ? JSON.parse(readFileSync(progressFile, 'utf8')) : null;
  const game = new Game({ players, settings, supply, judge, jury, saved, isConnected: (id) => hub.isConnected(id) });
  game.on('progress', (progress) => {
    if (progress) writeFileSync(progressFile, JSON.stringify(progress));
    else rmSync(progressFile, { force: true });
  });
  // One line per round played, to see afterwards what worked. It names answers, so it stays on this Mac.
  game.on('played', (round) => appendFileSync(path.join(dataDir, 'results.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), ...round })}\n`));
  const host = new Host({
    game, ask, speak, model: settings.models.host, theme: settings.theme,
    show: ({ file, ...line }) => hub.toScreens({ type: 'say', ...line, url: file && media.publish(file) }),
  });
  const interviewer = new Interviewer({
    ask, model: settings.models.interviewer,
    save: () => players.save(),
    everyone: () => players.all(),
    changed: () => { hub.refresh(); hub.updateRoster(); },
  });
  // How far everyone is with their questions, never what they said.
  const guestAnswers = () => players.all().map((player) => ({ name: player.name, answers: player.stories?.turns.length ?? 0, of: MAX_QUESTIONS, ready: hasAnswered(player) }));
  const name = localName();
  let listeningOn = null; // the port, kept because a closing server no longer knows it
  // The time of the countdown, as the host typed it ("21:30"). It is kept until it is changed.
  const partyFile = path.join(dataDir, 'party.json');
  let midnightAt = existsSync(partyFile) ? JSON.parse(readFileSync(partyFile, 'utf8')).midnight : null;
  function setMidnight(time) {
    midnightAt = /^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? '') ? time : null;
    writeFileSync(partyFile, JSON.stringify({ midnight: midnightAt }));
    game.setMidnight(nextTime(midnightAt));
  }
  game.setMidnight(nextTime(midnightAt));
  const isAdmin = (player) => Boolean(settings.admin) && sameName(player.name, settings.admin);
  const hub = new Hub({
    players, game,
    extras: (player) => ({ admin: isAdmin(player), muted: host.muted, trouble: isAdmin(player) ? supply.trouble : null, guests: isAdmin(player) && game.phase === 'lobby' ? guestAnswers() : null, voices: isAdmin(player) && game.phase === 'lobby' ? speak.list?.() : null, spare: name && `${name}:${listeningOn}`, interview: interviewer.view(player), midnight: isAdmin(player) ? { time: midnightAt, ...game.midnight } : null }),
    isMuted: () => host.muted,
    log: (line) => console.log(`${new Date().toLocaleTimeString('en-GB')} ${line}`),
  });

  function onPhoneMessage(ws, id, { type, text, target, trick, action, voice, option, topic, time, ...details }) {
    const player = players.get(id);
    if (!player) return; // deleted a moment ago
    if (type === 'host' && isAdmin(player)) return onScreenMessage({ type, action });
    if (type === 'midnight' && isAdmin(player)) return setMidnight(time);
    if (type === 'voice' && isAdmin(player)) return playVoice(voice).catch((error) => console.error(`Voice: ${error.message}`));
    if (type === 'interview') {
      if (action === 'start') interviewer.start(player);
      if (action === 'answer') interviewer.answer(player, text);
      if (action === 'swap') interviewer.swap(player);
      if (action === 'stop') interviewer.stop(player);
      return;
    }
    const actions = {
      guess: () => game.guess(id, text),
      ready: () => game.ready(id),
      double: () => game.double(id),
      whisper: () => game.whisper(id),
      vote: () => game.vote(id, target),
      choose: () => game.choose(id, option),
      pick: () => game.pick(id, topic, text),
      play: () => game.play(id, { option, ...details }),
      sabotage: () => game.sabotage(id, target, trick),
    };
    if (!Object.hasOwn(actions, type)) return;
    const reason = actions[type]();
    if (reason) send(ws, { type: 'refused', action: type, reason });
  }

  // Chosen on the host's phone, heard on the TV.
  async function playVoice(id) {
    if (game.phase !== 'lobby') return;
    const sample = await speak.choose?.(id);
    if (!sample) return;
    hub.refresh();
    const { name } = speak.list().voices.find((voice) => voice.id === id);
    hub.toScreens({ type: 'sample', name, url: media.publish(sample.file), spare: sample.spare });
  }

  function onScreenMessage({ type, action }) {
    if (type !== 'host') return;
    if (GAME_ACTIONS.has(action)) game[action]();
    if (action === 'questions' && game.phase === 'lobby') interviewer.restart();
    if (action === 'mute') {
      host.muted = !host.muted;
      hub.refresh();
    }
  }

  async function route(req, res) {
    const { pathname } = new URL(req.url, 'http://server');
    const local = isLocal(req);

    if (req.method === 'GET') {
      if (pathname === '/') return sendPage(res, local ? 'register.html' : 'phone.html', settings.theme);
      if (/^\/p\/[\w-]+$/.test(pathname)) return sendPage(res, 'phone.html', settings.theme);
      if (pathname === '/tv' && local) return sendPage(res, 'tv.html', settings.theme);
      // Pictures are for the TV only: a phone could otherwise look ahead.
      if (pathname.startsWith('/media/') && local && media.find(pathname)) return sendFile(res, media.find(pathname));
      if (!pathname.startsWith('/api/')) return sendFile(res, publicPath(pathname));
    }

    // Everything below registers guests or shows their faces and codes: this Mac only.
    if (!local || !isSameOrigin(req)) throw new HttpError(403, 'Only available on the MacBook.');

    if (req.method === 'GET' && pathname === '/api/voices') return sendJson(res, 200, speak.list?.() ?? { voices: [], current: null });
    if (req.method === 'POST' && pathname === '/api/voices') {
      const sample = await speak.choose?.((await readJson(req)).id);
      if (!sample) throw new HttpError(422, 'This voice is not available.');
      return sendJson(res, 200, { url: media.publish(sample.file), spare: sample.spare });
    }
    if (req.method === 'POST' && pathname === '/api/players') {
      const player = players.add(await readJson(req));
      hub.updateRoster();
      return sendJson(res, 201, { id: player.id, name: player.name });
    }
    const [, id, what] = pathname.match(/^\/api\/players\/([\w-]+)\/(code|selfie|eyes|face|delete)$/) ?? [];
    const player = players.get(id);
    if (req.method === 'POST' && player && what === 'face') {
      players.changeFace(player, await readJson(req));
      hub.updateRoster();
      hub.refresh();
      return sendJson(res, 200, { id, name: player.name });
    }
    if (req.method === 'POST' && player && what === 'delete') {
      const { name } = await readJson(req);
      if (game.needs(id)) throw new HttpError(409, `${player.name} is in the game. End the game before deleting them.`);
      players.remove(player, name);
      hub.dropPhone(id, UNKNOWN_PLAYER);
      game.forget(id);
      hub.updateRoster();
      return sendJson(res, 200, { id });
    }
    if (req.method === 'GET' && player && what === 'code') return sendJson(res, 200, await codeFor(player));
    if (req.method === 'GET' && player?.hasSelfie && what === 'selfie') return sendFile(res, players.selfiePath(id));
    if (req.method === 'GET' && player?.hasSelfie && what === 'eyes') return sendJson(res, 200, await eyes(players.selfiePath(id)));
    throw new HttpError(404, 'Not found.');
  }

  async function codeFor(player) {
    const host = address();
    if (!host) throw new HttpError(503, 'This Mac is not on a network. Join the Wi-Fi, then try again.');
    const url = `http://${host}:${listeningOn}/p/${player.token}`;
    const svg = await QRCode.toString(url, { type: 'svg', margin: 2, color: { dark: '#3B1700', light: '#FFFFFF' } });
    return { id: player.id, name: player.name, url, svg };
  }

  const server = createServer((req, res) => {
    route(req, res).catch((error) => {
      const status = error instanceof InvalidPlayer ? 422 : error.status ?? 500;
      if (status === 500) console.error(error);
      if (res.headersSent) return res.destroy();
      sendJson(res, status, { error: status === 500 ? 'Something went wrong on the MacBook.' : error.message });
    });
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 16_384 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://server');
    const token = url.searchParams.get('token');
    // A phone may come back through another address of this Mac, so its origin can differ. Its token is enough.
    const allowed = url.pathname === '/ws' && (token || (isLocal(req) && isSameOrigin(req)));
    if (!allowed) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');

    sockets.handleUpgrade(req, socket, head, (ws) => {
      if (!token) return hub.addScreen(ws, onScreenMessage);
      const player = players.byToken(token);
      if (player) return hub.addPhone(ws, player, (message) => onPhoneMessage(ws, player.id, message), { slept: url.searchParams.has('slept') });
      send(ws, { type: 'unknown' });
      ws.close(UNKNOWN_PLAYER);
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, resolve);
  });

  listeningOn = server.address().port;

  return {
    port: listeningOn,
    async close() {
      game.stop();
      hub.close();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function publicPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'Bad address.');
  }
  const file = path.join(PUBLIC, decoded);
  if (!file.startsWith(PUBLIC + path.sep) || !(path.extname(file) in TYPES)) throw new HttpError(404, 'Not found.');
  return file;
}

// The page learns its theme from <html data-theme>, before its styles and scripts run.
async function sendPage(res, name, theme) {
  const page = await readFile(path.join(PUBLIC, name), 'utf8');
  res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache' });
  res.end(page.replace('<html ', `<html data-theme="${theme}" `));
}

async function sendFile(res, file) {
  let body;
  try {
    body = await readFile(file);
  } catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(404, 'Not found.');
    throw error;
  }
  const extension = path.extname(file);
  res.writeHead(200, {
    'Content-Type': TYPES[extension],
    'Cache-Control': extension === '.woff2' ? 'max-age=86400' : 'no-cache',
  });
  res.end(body);
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'That photo is too large.');
    chunks.push(chunk);
  }
  try {
    return Object(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  } catch {
    throw new HttpError(400, 'That request could not be read.');
  }
}

if (import.meta.main) {
  const envFile = path.join(ROOT, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const port = Number(process.env.PORT ?? 3000);
  try {
    await startServer({ port, dataDir: path.join(ROOT, 'data') });
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    console.error(`Port ${port} is already in use. Is Déjà Vu already running? Otherwise start it with PORT=3001.`);
    process.exit(1);
  }
  const lan = lanAddress();
  console.log(`Déjà Vu is running.\n  Registration: http://localhost:${port}\n  TV:           http://localhost:${port}/tv`);
  console.log(lan ? `  Phones reach this Mac at ${lan}` : '  No network found: phones cannot connect yet.');
}
