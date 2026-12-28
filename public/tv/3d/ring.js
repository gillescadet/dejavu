import * as THREE from 'three';
import { KINDS } from '/shared/kinds.js';

// The ring that decides where the journey goes next: a carousel of cards, one for each kind of
// round, twice around. It really stops on what the server has drawn.
const CARDS = [...Object.keys(KINDS), ...Object.keys(KINDS)];
const RADIUS = 13;
const WIDTH = 5.1;
const HEIGHT = 6.4;
const TURNS = 3;

function cardTexture({ title, icon, color }) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 408, height: 512 });
  const c = canvas.getContext('2d');
  c.beginPath();
  c.roundRect(6, 6, 396, 500, 56);
  c.fillStyle = color;
  c.fill();
  const shine = c.createLinearGradient(0, 0, 0, 512);
  shine.addColorStop(0, 'rgba(255,255,255,.55)');
  shine.addColorStop(0.45, 'rgba(255,255,255,0)');
  shine.addColorStop(1, 'rgba(11,16,48,.28)');
  c.fillStyle = shine;
  c.fill();
  c.lineWidth = 12;
  c.strokeStyle = 'rgba(255,255,255,.9)';
  c.stroke();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '190px "Apple Color Emoji", sans-serif';
  c.fillText(icon, 204, 206);
  c.fillStyle = '#0B1030';
  const words = title.split(' ');
  const lines = words.length > 2 ? [words.slice(0, 2).join(' '), words.slice(2).join(' ')] : title.length > 10 ? words : [title];
  const size = Math.min(66, 560 / Math.max(...lines.map(({ length }) => length)));
  c.font = `${size}px "Bagel Fat One"`;
  lines.forEach((line, index) => c.fillText(line, 204, (lines.length > 1 ? 372 : 404) + index * size * 1.06));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export class Ring {
  group = new THREE.Group();
  #wheel = new THREE.Group();
  #cards = [];
  #spin = null;
  #visible = 0;
  #wanted = 0;
  #last = 0;
  onTick = null;

  constructor() {
    // A slightly bent card, so that the ring looks round.
    const geometry = new THREE.PlaneGeometry(WIDTH, HEIGHT, 12, 1);
    const { position } = geometry.attributes;
    for (let i = 0; i < position.count; i += 1) {
      const angle = position.getX(i) / RADIUS;
      position.setX(i, Math.sin(angle) * RADIUS);
      position.setZ(i, (Math.cos(angle) - 1) * RADIUS);
    }
    const textures = Object.fromEntries(Object.entries(KINDS).map(([id, kind]) => [id, cardTexture(kind)]));
    CARDS.forEach((id, index) => {
      const card = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: textures[id], transparent: true, side: THREE.DoubleSide, toneMapped: false }));
      const angle = (index / CARDS.length) * Math.PI * 2;
      const holder = new THREE.Group();
      holder.rotation.y = angle;
      card.position.z = RADIUS;
      holder.add(card);
      this.#wheel.add(holder);
      this.#cards.push({ id, card, angle });
    });
    for (const y of [HEIGHT / 2 + 0.55, -HEIGHT / 2 - 0.55]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(RADIUS, 0.13, 12, 120), new THREE.MeshBasicMaterial({ color: '#FFD36B' }));
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = y;
      this.#wheel.add(hoop);
    }
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.7, 4), new THREE.MeshBasicMaterial({ color: '#FFF1C9' }));
    arrow.rotation.x = Math.PI;
    arrow.position.set(0, HEIGHT / 2 + 2.1, RADIUS);
    this.group.add(this.#wheel, arrow);
    this.group.position.set(0, -0.4, -36);
    this.group.rotation.x = 0.13;
    this.group.visible = false;
  }

  // Turns for `ms`, then stops on a card of this kind.
  spin(kind, ms) {
    const targets = this.#cards.filter(({ id }) => id === kind);
    const target = targets[Math.floor(Math.random() * targets.length)] ?? this.#cards[0];
    const from = this.#wheel.rotation.y % (Math.PI * 2);
    // Turning by -angle brings a card to the front.
    let to = -target.angle - TURNS * Math.PI * 2;
    while (to > from - TURNS * Math.PI * 2) to -= Math.PI * 2;
    this.#spin = { from, to, age: 0, length: ms / 1000, target };
    this.#wanted = 1;
    this.group.visible = true;
    for (const { card } of this.#cards) { card.material.color.setScalar(0.86); card.scale.setScalar(1); card.position.z = RADIUS; }
  }

  hide() {
    this.#wanted = 0;
  }

  update(dt, time) {
    this.#visible += (this.#wanted - this.#visible) * Math.min(1, dt * 7);
    if (!this.#wanted && this.#visible < 0.02) { this.group.visible = false; return; }
    this.group.scale.setScalar(Math.max(0.001, this.#visible));
    this.group.position.y = -0.4 - (1 - this.#visible) * 14;
    if (!this.#spin) return;
    const spin = this.#spin;
    spin.age += dt;
    const share = Math.min(1, spin.age / spin.length);
    this.#wheel.rotation.y = spin.from + (spin.to - spin.from) * (1 - (1 - share) ** 3.4);
    const step = Math.floor((-this.#wheel.rotation.y / (Math.PI * 2)) * CARDS.length + 0.5);
    if (step !== this.#last && share < 1) { this.#last = step; this.onTick?.(share); }
    if (share < 1) return;
    // The chosen card comes forward, and the others step back into the dark.
    const after = Math.min(1, (spin.age - spin.length) / 0.45);
    for (const one of this.#cards) {
      if (one === spin.target) {
        one.card.position.z = RADIUS + 3.4 * after;
        one.card.scale.setScalar(1 + 0.16 * after + 0.02 * Math.sin(time * 5));
      } else one.card.material.color.setScalar(0.86 - 0.6 * after);
    }
  }
}
