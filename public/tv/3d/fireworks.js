import * as THREE from 'three';

// Fireworks as one cloud of points that the graphics chip moves by itself: each spark only knows
// where and when it was born and how fast it left. They hang in front of the camera, wherever it is.
const CAPACITY = 48_000;
export const PARTY = ['#FFD36B', '#FF8CC0', '#8FE4FF', '#B79CFF', '#FFFFFF', '#FF9A3C', '#7CF0B2'];
const DEPTH = 60;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (from, to) => from + Math.random() * (to - from);

export class Fireworks {
  group = new THREE.Group();
  #next = 0;
  #time = 0;
  #material;
  #attributes;
  #queue = []; // what will burst later: { at, action }
  #faces = [];
  #height = 40;
  onLaunch = null;
  onBurst = null;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    const add = (name, size) => {
      const attribute = new THREE.BufferAttribute(new Float32Array(CAPACITY * size), size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    };
    this.#attributes = { position: add('position', 3), aSpeed: add('aSpeed', 3), aColor: add('aColor', 3), aLife: add('aLife', 4) }; // born, life, size, weight
    this.#attributes.aLife.array.fill(-100);
    this.#material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: 1 } },
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec3 aSpeed;
        attribute vec3 aColor;
        attribute vec4 aLife;
        uniform float uTime;
        uniform float uScale;
        varying vec4 vColor;
        void main() {
          float age = uTime - aLife.x;
          float share = age / max(aLife.y, 0.001);
          if (age < 0.0 || share >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
          vec3 place = position + aSpeed * (1.0 - exp(-2.1 * age)) / 2.1;
          place.y -= aLife.w * age * age;
          float twinkle = share > 0.55 ? 0.55 + 0.45 * sin(age * 38.0 + position.x * 9.0 + aSpeed.y * 7.0) : 1.0;
          vColor = vec4(mix(aColor, vec3(1.0), smoothstep(0.12, 0.0, share)), (1.0 - share * share) * twinkle * smoothstep(0.0, 0.16, age)); // dim while all together, or the start is a white hole
          vec4 view = modelViewMatrix * vec4(place, 1.0);
          gl_Position = projectionMatrix * view;
          gl_PointSize = aLife.z * uScale * (1.0 - share * 0.45) * (60.0 / -view.z);
        }`,
      fragmentShader: /* glsl */`
        varying vec4 vColor;
        void main() {
          float far = length(gl_PointCoord - 0.5) * 2.0;
          float glow = smoothstep(1.0, 0.0, far);
          gl_FragColor = vec4(vColor.rgb * vColor.a * (glow * glow * 1.3 + smoothstep(0.35, 0.0, far)), 1.0);
        }`,
    });
    const points = new THREE.Points(geometry, this.#material);
    points.frustumCulled = false;
    this.group.add(points);
    this.group.position.z = -DEPTH;
    this.group.renderOrder = 10;
  }

  // How tall the picture is at the depth of the fireworks, and how large a spark should be in pixels.
  resize({ fov, pixels }) {
    this.#height = 2 * DEPTH * Math.tan((fov * Math.PI) / 360);
    this.#material.uniforms.uScale.value = pixels / 720;
  }

  // From the 1280x720 stage to the sky in front of the camera.
  #place(x, y) {
    return new THREE.Vector3(((x - 640) / 720) * this.#height, ((360 - y) / 720) * this.#height, 0);
  }

  #spark(place, speed, color, { life = 1.6, size = 9, weight = 1.7, delay = 0 } = {}) {
    const i = this.#next;
    this.#next = (this.#next + 1) % CAPACITY;
    const { position, aSpeed, aColor, aLife } = this.#attributes;
    position.setXYZ(i, place.x, place.y, place.z);
    aSpeed.setXYZ(i, speed.x, speed.y, speed.z);
    aColor.setXYZ(i, color.r, color.g, color.b);
    aLife.setXYZW(i, this.#time + delay, life, size, weight);
    for (const attribute of [position, aSpeed, aColor, aLife]) attribute.needsUpdate = true;
  }

  // Opens a flower of light at a point of the stage.
  burst(x, y, { color = pick(PARTY), size = 1, kind = pick(['ball', 'ball', 'ring', 'willow', 'double']) } = {}) {
    const place = this.#place(x, y);
    const main = new THREE.Color(color);
    const other = new THREE.Color(pick(PARTY));
    const count = Math.round(190 * Math.min(1.6, size));
    const tilt = new THREE.Euler(between(-0.9, 0.9), between(-0.9, 0.9), 0); // never seen from the side
    for (let i = 0; i < count; i += 1) {
      const direction = kind === 'ring' ? new THREE.Vector3(Math.cos((i / count) * Math.PI * 2), Math.sin((i / count) * Math.PI * 2), 0).applyEuler(tilt) : new THREE.Vector3().randomDirection();
      const inner = kind === 'double' && i % 3 === 0;
      const speed = direction.multiplyScalar((inner ? 9 : 21) * size * (kind === 'ball' ? between(0.75, 1.05) : between(0.93, 1.03)));
      // Each spark drags a short tail of smaller ones, which left a moment later.
      const look = kind === 'willow' ? { life: between(1.9, 2.8), size: 8, weight: 3.2 } : { life: between(1.1, 1.9), size: between(8, 13), weight: 1.7 };
      for (let tail = 0; tail < 5; tail += 1) this.#spark(place, speed, inner ? other : main, { ...look, size: look.size * (1 - tail * 0.16), delay: tail * 0.035 });
    }
    this.onBurst?.(size);
  }

  // A rocket goes up from the bottom of the screen, then opens.
  launch(x = between(150, 1130), y = between(90, 330), options = {}) {
    const from = this.#place(x + between(-60, 60), 760);
    const to = this.#place(x, y);
    const flight = 0.75;
    const color = new THREE.Color('#FFE2A0');
    for (let i = 0; i < 26; i += 1) {
      const share = i / 26;
      const place = from.clone().lerp(to, 1 - (1 - share) ** 1.8);
      this.#spark(place, new THREE.Vector3(between(-0.6, 0.6), between(-2.5, -0.5), 0), color, { life: 0.5, size: 7, weight: 0.6, delay: share * flight });
    }
    this.onLaunch?.();
    this.later(flight, () => { this.burst(x, y, options); options.then?.(); });
  }

  later(seconds, action) {
    this.#queue.push({ at: this.#time + seconds, action });
  }

  // Sparks that fly together and write something in the sky, for example the new year.
  write(text, { x = 640, y = 300, height = 250, color = '#FFD36B', life = 6 } = {}) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 300 });
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.font = '240px "Bagel Fat One"';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 450, 158);
    const { data } = c.getImageData(0, 0, 900, 300);
    const spots = [];
    for (let i = 0; i < 60_000 && spots.length < 2600; i += 1) {
      const px = Math.floor(Math.random() * 900);
      const py = Math.floor(Math.random() * 300);
      if (data[(py * 900 + px) * 4 + 3] > 128) spots.push([px, py]);
    }
    const middle = this.#place(x, y);
    const scale = height / 300;
    for (const [px, py] of spots) {
      const target = this.#place(x + (px - 450) * scale, y + (py - 150) * scale);
      // With this braking, a spark travels speed / 2.1 in all: it stops right on its letter.
      const speed = target.clone().sub(middle).multiplyScalar(2.1);
      this.#spark(middle, speed, new THREE.Color(Math.random() < 0.75 ? color : pick(PARTY)), { life: life * between(0.75, 1), size: between(5, 9), weight: 0 });
    }
    this.onBurst?.(1.6);
  }

  // The face of someone who is here, in the middle of a burst.
  face(image, x = between(180, 1100), y = between(130, 330)) {
    this.launch(x, y, {
      size: 1.15, kind: 'ring',
      then: () => {
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: roundTexture(image), color: '#D2D2D2', transparent: true, depthTest: false, depthWrite: false }));
        sprite.position.copy(this.#place(x, y));
        sprite.renderOrder = 12;
        this.group.add(sprite);
        this.#faces.push({ sprite, born: this.#time });
      },
    });
  }

  clear() {
    this.#queue = [];
    for (const { sprite } of this.#faces) this.#drop(sprite);
    this.#faces = [];
  }

  #drop(sprite) {
    this.group.remove(sprite);
    sprite.material.map.dispose();
    sprite.material.dispose();
  }

  update(dt) {
    this.#time += dt;
    this.#material.uniforms.uTime.value = this.#time;
    const due = this.#queue.filter(({ at }) => at <= this.#time);
    this.#queue = this.#queue.filter(({ at }) => at > this.#time);
    for (const { action } of due) action();
    this.#faces = this.#faces.filter(({ sprite, born }) => {
      const age = this.#time - born;
      if (age > 3.6) { this.#drop(sprite); return false; }
      const grown = Math.min(1, age / 0.35);
      const size = (0.17 + 0.012 * Math.sin(age * 4)) * this.#height * (grown < 1 ? 1.25 * Math.sin((grown * Math.PI) / 2) : 1);
      sprite.scale.set(size, size, 1);
      sprite.material.opacity = Math.min(1, (3.6 - age) * 1.4);
      sprite.position.y -= dt * 0.35;
      return true;
    });
  }
}

// A picture cut in a circle with a bright rim, as a texture. Also used by the pins and the rockets.
export function roundTexture(image, rim = '#FFFFFF') {
  const size = 192;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const c = canvas.getContext('2d');
  c.beginPath();
  c.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
  c.fillStyle = rim;
  c.fill();
  c.beginPath();
  c.arc(size / 2, size / 2, size / 2 - 11, 0, Math.PI * 2);
  c.clip();
  if (image) {
    const width = image.naturalWidth || image.width || size;
    const height = image.naturalHeight || image.height || size;
    const side = Math.min(width, height);
    c.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
