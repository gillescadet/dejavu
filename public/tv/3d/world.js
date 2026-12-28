import * as THREE from 'three';
import { roundTexture } from '/tv/3d/fireworks.js';
import { glowTexture, makeNebula, makeStars } from '/tv/3d/sky.js';

// The map of the world, as a table of small glowing columns floating in space. Two games are played
// on it: the pins of "Pin it" fall on it, and the rockets of the Great Race cross it.
const UNIT = 50 / 180; // the map is 100 wide
const STRETCH = 1.25;
const ROUTE = [['San Francisco', 37.8, -122.4], ['New York', 40.7, -74], ['Rio', -22.9, -43.2], ['Paris', 48.9, 2.3], ['Cairo', 30, 31.2], ['Delhi', 28.6, 77.2], ['Tokyo', 35.7, 139.7], ['Sydney', -33.9, 151.2]];
const { damp } = THREE.MathUtils;
const glow = glowTexture();
const SOFT = '#DEDEDE'; // a white photo must not shine like a lamp

const spot = (lat, lon, y = 0) => new THREE.Vector3(lon * UNIT, y, -lat * UNIT * STRETCH + 4);

function label(text, { size = 1, color = '#FFFFFF', back = 'rgba(11,16,48,.82)' } = {}) {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  const font = '64px "Bagel Fat One"';
  c.font = font;
  canvas.width = Math.ceil(c.measureText(text).width) + 56;
  canvas.height = 96;
  c.font = font;
  c.fillStyle = back;
  c.beginPath();
  c.roundRect(0, 0, canvas.width, 96, 48);
  c.fill();
  c.fillStyle = color;
  c.textBaseline = 'middle';
  c.fillText(text, 28, 52);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: SOFT, transparent: true, depthWrite: false, depthTest: false }));
  sprite.scale.set((canvas.width / 96) * 1.7 * size, 1.7 * size, 1);
  sprite.renderOrder = 8;
  return sprite;
}

function faceSprite(image, rim, size) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: roundTexture(image, rim), color: SOFT, transparent: true, depthWrite: false, depthTest: false }));
  sprite.scale.setScalar(size);
  sprite.renderOrder = 7;
  return sprite;
}

// Bright at the ground, gone at the top.
function beamTexture() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: 128 });
  const c = canvas.getContext('2d');
  const fade = c.createLinearGradient(0, 0, 0, 128);
  fade.addColorStop(0, '#000000');
  fade.addColorStop(1, '#FFFFFF');
  c.fillStyle = fade;
  c.fillRect(0, 0, 4, 128);
  return new THREE.CanvasTexture(canvas);
}

export class WorldStage {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1600);
  isOpen = false;
  onLand = null; // a pin has touched the ground
  #actors = new THREE.Group(); // what one game puts on the map
  #stars = makeStars();
  #tick = null; // what moves in the current game
  #view = { place: new THREE.Vector3(0, 60, 60), look: new THREE.Vector3(0, 0, 4), aim: null };
  #later = [];
  #time = 0;
  #rockets = new Map();
  #shift = 0;

  constructor() {
    this.scene.background = new THREE.Color('#060922');
    this.scene.fog = new THREE.Fog('#060922', 90, 190);
    const sun = new THREE.DirectionalLight('#FFE9C9', 2.6);
    sun.position.set(-30, 50, 25);
    this.scene.add(new THREE.HemisphereLight('#A9C4FF', '#2A1458', 1.5), sun, this.camera, makeNebula(), this.#stars, this.#actors);
    this.#build();
  }

  async #build() {
    const sea = new THREE.Mesh(new THREE.BoxGeometry(108, 1.2, 58), new THREE.MeshStandardMaterial({ color: '#1A2B86', roughness: 0.38, metalness: 0.35 }));
    sea.position.set(0, -0.66, 0);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(sea.geometry), new THREE.LineBasicMaterial({ color: '#8FE4FF' }));
    edge.position.copy(sea.position);
    this.scene.add(sea, edge);

    const { land } = await (await fetch('/shared/world.json')).json();
    const canvas = Object.assign(document.createElement('canvas'), { width: 1440, height: 720 });
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.beginPath();
    for (const polygon of land) {
      for (const ring of polygon) {
        for (let i = 0; i < ring.length; i += 2) c[i ? 'lineTo' : 'moveTo']((ring[i] + 180) * 4, (90 - ring[i + 1]) * 4);
        c.closePath();
      }
    }
    c.fill('evenodd');
    const { data } = c.getImageData(0, 0, 1440, 720);
    const spots = [];
    let row = 0;
    for (let lat = 80; lat > -57; lat -= 1.42, row += 1) {
      for (let lon = -179 + (row % 2) * 1.02; lon < 180; lon += 2.04) {
        if (data[(Math.floor((90 - lat) * 4) * 1440 + Math.floor((lon + 180) * 4)) * 4 + 3] > 120) spots.push([lat, lon]);
      }
    }
    const columns = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.29, 0.31, 1, 6), new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1, emissive: '#1B3A7A', emissiveIntensity: 0.35 }), spots.length);
    const matrix = new THREE.Matrix4();
    const warm = new THREE.Color('#5BE7B4');
    const cold = new THREE.Color('#9C8CFF');
    spots.forEach(([lat, lon], index) => {
      const tall = 0.42 + Math.random() ** 3 * 0.55;
      const place = spot(lat, lon);
      matrix.makeScale(1, tall, 1).setPosition(place.x, tall / 2 - 0.05, place.z);
      columns.setMatrixAt(index, matrix);
      columns.setColorAt(index, warm.clone().lerp(cold, Math.min(1, Math.abs(lat) / 62)).multiplyScalar(0.72 + Math.random() * 0.4));
    });
    this.scene.add(columns);
  }

  close() {
    this.isOpen = false;
    this.#tick = null;
    this.#later = [];
    this.#rockets.clear();
    this.#actors.traverse((one) => {
      one.geometry?.dispose();
      if (one.material?.map && one.material.map !== glow) one.material.map.dispose();
      one.material?.dispose();
    });
    this.#actors.clear();
  }

  #open() {
    this.close();
    this.isOpen = true;
  }

  #after(seconds, action) {
    this.#later.push({ at: this.#time + seconds, action });
  }

  // ---- Pins

  // The empty map, while everyone looks for the place.
  waitForPins() {
    this.#open();
    this.#view = { place: new THREE.Vector3(0, 46, 50), look: new THREE.Vector3(0, 0, 6), aim: null, shift: 0 };
    this.camera.position.copy(this.#view.place);
    this.#tick = (dt, time) => { this.#view.place.set(Math.sin(time * 0.12) * 12, 46, 50); };
  }

  // The pins fall one after the other, the farthest first, then a light shows the place.
  // `pins` are the closest first: { id, name, lat, lon, km, image, color }.
  dropPins({ target, pins, name }) {
    if (!this.isOpen) this.waitForPins();
    const place = spot(target.lat, target.lon);
    const pace = Math.min(0.42, 2.6 / Math.max(1, pins.length));
    [...pins].reverse().forEach((pin, index) => {
      this.#after(0.2 + index * pace, () => this.#addPin(pin, pins.length));
    });
    const last = 0.9 + pins.length * pace;
    this.#after(last, () => {
      const light = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.95, 26, 24, 1, true), new THREE.MeshBasicMaterial({ map: beamTexture(), color: '#FFD36B', transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      light.position.copy(place).setY(13);
      const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#FFD36B', blending: THREE.AdditiveBlending, depthWrite: false }));
      star.position.copy(place).setY(1);
      star.scale.setScalar(9);
      const title = label(name, { size: 1.5, color: '#0B1030', back: '#FFD36B' });
      title.position.copy(place).add(new THREE.Vector3(0, 9.5, 0));
      this.#actors.add(light, star, title);
      for (let i = 0; i < 3; i += 1) this.#wave(place, i * 0.5);
      pins.slice(0, 3).forEach((pin, index) => this.#line(spot(pin.lat, pin.lon, 0.8), place.clone().setY(0.8), ['#FFD36B', '#8FE4FF', '#FF8CC0'][index]));
      this.onLand?.('target');
      const near = pins.slice(0, 3).map((pin) => spot(pin.lat, pin.lon));
      const reach = Math.max(9, ...near.map((one) => one.distanceTo(place)));
      const distance = Math.min(66, 24 + reach * 1.05);
      const middle = near.reduce((sum, one) => sum.add(one), place.clone().multiplyScalar(2)).divideScalar(near.length + 2);
      this.#tick = (dt, time) => { this.#view.place.set(middle.x + Math.sin(time * 0.25) * 4, distance * 0.62, middle.z + distance * 0.72); };
      this.#view.aim = middle.setY(2);
      this.#view.shift = 0.13; // the list of the players covers the left
    });
  }

  #wave(place, delay) {
    const wave = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color: '#FFD36B', transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    wave.rotation.x = -Math.PI / 2;
    wave.position.copy(place).setY(1.1);
    wave.userData.move = (dt, time) => {
      const share = ((time * 0.55 + delay) % 1.5) / 1.5;
      wave.scale.setScalar(1 + share * 7);
      wave.material.opacity = 1 - share;
    };
    this.#actors.add(wave);
  }

  #line(from, to, color) {
    const far = from.distanceTo(to);
    if (far < 0.5) return;
    const curve = new THREE.QuadraticBezierCurve3(from, from.clone().lerp(to, 0.5).setY(1 + far * 0.32), to);
    const line = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.11, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    const { count } = line.geometry.index;
    const born = this.#time;
    line.userData.move = () => line.geometry.setDrawRange(0, Math.floor((Math.min(1, (this.#time - born) / 0.8) * count) / 3) * 3);
    this.#actors.add(line);
  }

  #addPin({ lat, lon, image, color, name }, crowd) {
    const pin = new THREE.Group();
    const size = crowd > 12 ? 2.5 : 3.3;
    const stick = new THREE.Mesh(new THREE.ConeGeometry(0.32, 3.2, 12), new THREE.MeshStandardMaterial({ color, roughness: 0.3, emissive: color, emissiveIntensity: 0.35 }));
    stick.rotation.x = Math.PI;
    stick.position.y = 1.6;
    const head = faceSprite(image, color, size);
    head.position.y = 3.2 + size * 0.42;
    pin.add(stick, head);
    if (crowd <= 10) {
      const tag = label(name, { size: 0.62 });
      tag.position.y = 3 + size * 1.12;
      pin.add(tag);
    }
    pin.position.copy(spot(lat, lon, 34));
    let speed = 0;
    let landed = false;
    pin.userData.move = (dt) => {
      if (pin.position.y <= 0.5 && Math.abs(speed) < 2) { pin.position.y = 0.5; return; }
      speed -= 95 * dt;
      pin.position.y += speed * dt;
      if (pin.position.y > 0.5) return;
      pin.position.y = 0.5;
      speed *= -0.32;
      if (!landed) this.onLand?.('pin');
      landed = true;
    };
    this.#actors.add(pin);
  }

  // ---- The Great Race

  // `players` are { id, name, image, color }.
  openRace(players) {
    this.#open();
    const points = ROUTE.map(([, lat, lon]) => spot(lat, lon, 1.7));
    const route = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const road = new THREE.Mesh(new THREE.TubeGeometry(route, 260, 0.13, 8), new THREE.MeshBasicMaterial({ color: '#FFD36B', transparent: true, opacity: 0.75 }));
    this.#actors.add(road);
    ROUTE.forEach(([name], index) => {
      const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: index === ROUTE.length - 1 ? '#FF8CC0' : '#FFD36B', blending: THREE.AdditiveBlending, depthWrite: false }));
      star.position.copy(points[index]);
      star.scale.setScalar(index === ROUTE.length - 1 ? 8 : 3.4);
      const tag = label(index === ROUTE.length - 1 ? `🏁 ${name}` : name, { size: 0.72, back: 'rgba(11,16,48,.6)' });
      tag.position.copy(points[index]).add(new THREE.Vector3(0, -0.6, 3.6));
      tag.renderOrder = 5;
      this.#actors.add(star, tag);
    });
    for (let i = 0; i < 2; i += 1) this.#wave(points.at(-1), i * 0.7);
    const gap = Math.min(1.9, 11 / Math.max(1, players.length));
    players.forEach((player, index) => {
      const rocket = makeRocket(player, players.length);
      rocket.route = route;
      rocket.lane = (index - (players.length - 1) / 2) * gap;
      this.#rockets.set(player.id, rocket);
      this.#actors.add(rocket.group);
    });
    this.#view = { place: new THREE.Vector3(-58, 17, 27), look: new THREE.Vector3(-34, 0, -4), aim: null };
    this.camera.position.set(-20, 60, 60);
    this.#tick = (dt, time) => {
      let first = 0;
      let sum = 0;
      for (const rocket of this.#rockets.values()) {
        this.#fly(rocket, dt, time);
        first = Math.max(first, rocket.shown);
        sum += rocket.shown;
      }
      const pack = sum / Math.max(1, this.#rockets.size);
      const center = route.getPointAt(Math.min(1, (first * 0.55 + pack * 0.45) / 100));
      const wide = Math.min(1, (first - pack) / 40);
      this.#view.aim = new THREE.Vector3(center.x * 0.82 + 3, 0, 1.5 + center.z * 0.3);
      this.#view.place.set(center.x * 0.62 + Math.sin(time * 0.2) * 3, 27 + wide * 10, 35 + wide * 9);
    };
  }

  // What the server says of each rocket: { id, at, arrived, hits, boosting, stalled }.
  moveRockets(list) {
    for (const { id, at, arrived, hits, boosting, stalled } of list) {
      const rocket = this.#rockets.get(id);
      if (!rocket) continue;
      if (hits > rocket.hits) this.#asteroid(rocket);
      Object.assign(rocket, { at, arrived, hits, boosting, stalled });
    }
  }

  hasRocket(id) {
    return this.#rockets.has(id);
  }

  #fly(rocket, dt, time) {
    const { group, flame, route, lane } = rocket;
    const before = rocket.shown;
    rocket.shown = damp(rocket.shown, rocket.at, 3.2, dt);
    const speed = dt ? (rocket.shown - before) / dt : 0;
    const share = Math.max(0.001, Math.min(0.999, rocket.shown / 100));
    const place = route.getPointAt(share);
    const ahead = route.getTangentAt(share);
    const across = new THREE.Vector3(-ahead.z, 0, ahead.x);
    group.position.copy(place).addScaledVector(across, lane).add(new THREE.Vector3(0, 1.1 + Math.sin(time * 2.4 + lane * 2) * 0.16 + (rocket.arrived !== null ? 1.4 : 0), 0));
    rocket.body.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ahead.clone().setY(0.12).normalize());
    rocket.shake = damp(rocket.shake, rocket.stalled ? 1 : 0, 6, dt);
    rocket.body.rotateY(time * (rocket.stalled ? 9 : 0.6));
    group.position.x += Math.sin(time * 47) * 0.16 * rocket.shake;
    const power = (rocket.boosting ? 1.6 : 0.55) + Math.min(2.2, Math.max(0, speed) * 0.16);
    const flicker = 0.85 + Math.sin(time * 60 + lane) * 0.15;
    flame.scale.set(0.9, power * flicker * (rocket.stalled ? 0.25 : 1), 0.9);
    flame.position.y = -0.85 - flame.scale.y * 0.62;
    flame.material.color.set(rocket.boosting ? '#8FE4FF' : '#FF9A3C');
  }

  #asteroid(rocket) {
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), new THREE.MeshStandardMaterial({ color: '#8C7466', roughness: 1, flatShading: true, emissive: '#FF5A2A', emissiveIntensity: 0.5 }));
    const born = this.#time;
    const from = rocket.group.position.clone().add(new THREE.Vector3(16, 24, -10));
    rock.userData.move = (dt) => {
      const share = (this.#time - born) / 0.55;
      rock.rotation.x += dt * 9;
      if (share >= 1) { rock.visible = false; return; }
      rock.position.copy(from).lerp(rocket.group.position, share ** 1.6);
    };
    this.#actors.add(rock);
  }

  update(dt, time) {
    this.#time += dt;
    this.#stars.material.uniforms.uTime.value = time;
    const due = this.#later.filter(({ at }) => at <= this.#time);
    this.#later = this.#later.filter(({ at }) => at > this.#time);
    for (const { action } of due) action();
    for (const one of this.#actors.children) one.userData.move?.(dt, this.#time);
    this.#tick?.(dt, this.#time);
    const { place, look, aim } = this.#view;
    if (aim) for (const axis of ['x', 'y', 'z']) look[axis] = damp(look[axis], aim[axis], 1.7, dt);
    for (const axis of ['x', 'y', 'z']) this.camera.position[axis] = damp(this.camera.position[axis], place[axis], 1.5, dt);
    this.camera.lookAt(look);
    this.#shift = damp(this.#shift, this.#view.shift ?? 0, 1.7, dt);
    const wide = this.camera.aspect * 9;
    this.camera.setViewOffset(wide, 9, -wide * this.#shift, 0, wide, 9);
  }
}

function makeRocket({ image, color, name }, crowd) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.25, emissive: color, emissiveIntensity: 0.25 });
  const white = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.3, emissive: '#FFFFFF', emissiveIntensity: 0.12 });
  const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.05, 6, 16), white);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.43, 0.95, 16), paint);
  nose.position.y = 1.05;
  body.add(hull, nose);
  for (let i = 0; i < 3; i += 1) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.62, 0.55), paint);
    const holder = new THREE.Group();
    fin.position.set(0, -0.62, 0.52);
    holder.rotation.y = (i / 3) * Math.PI * 2;
    holder.add(fin);
    body.add(holder);
  }
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.33, 1.3, 14, 1, true), new THREE.MeshBasicMaterial({ color: '#FF9A3C', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  flame.rotation.x = Math.PI;
  body.add(flame);
  const size = crowd > 12 ? 2.2 : 3;
  body.scale.setScalar(crowd > 12 ? 1 : 1.5);
  const face = faceSprite(image, color, size);
  face.position.y = 1.7 + size * 0.5;
  group.add(body, face);
  if (crowd <= 10) {
    const tag = label(name, { size: 0.55 });
    tag.position.y = 1.8 + size * 1.18;
    group.add(tag);
  }
  return { group, body, flame, at: 0, shown: 0, shake: 0, hits: 0, boosting: false, stalled: false, arrived: null };
}
