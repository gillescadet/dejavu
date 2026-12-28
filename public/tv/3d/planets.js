import * as THREE from 'three';
import { NOISE } from '/tv/3d/noise.js';
import { glowTexture } from '/tv/3d/sky.js';

// One planet for each round, along a spiral. A planet sleeps in the dark until the game reaches it;
// then it wakes up in the colour of its kind of round, and it stays lit for the rest of the evening.
const SPACING = 26;
const SLEEPING = new THREE.Color('#3A4270');

const surface = {
  vertexShader: /* glsl */`
    varying vec3 vPlace;
    varying vec3 vNormal2;
    varying vec3 vWorld;
    void main() {
      vPlace = position;
      vNormal2 = normalize(mat3(modelMatrix) * normal);
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: /* glsl */`
    uniform vec3 uColor;
    uniform vec3 uSecond;
    uniform vec3 uLight;
    uniform float uSeed;
    uniform float uBands;
    uniform float uAwake;
    uniform float uTime;
    varying vec3 vPlace;
    varying vec3 vNormal2;
    varying vec3 vWorld;
    ${NOISE}
    void main() {
      vec3 p = normalize(vPlace);
      float hills = fbm(p * 2.2 + uSeed);
      float bands = sin((p.y * 9.0 + fbm(p * 3.0 + uSeed) * 3.4) * uBands);
      float mixing = uBands > 0.0 ? 0.5 + 0.5 * bands : smoothstep(-0.12, 0.16, hills);
      vec3 deep = uSecond * 0.55;
      vec3 color = mix(deep, uColor, mixing);
      color = mix(color, vec3(1.0, 0.97, 0.9), smoothstep(0.2, 0.42, fbm(p * 3.4 + uSeed * 2.0 + uTime * 0.012)) * 0.75);
      color = mix(vec3(dot(color, vec3(0.5))) * vec3(0.62, 0.74, 1.35), color, uAwake);
      float day = dot(vNormal2, normalize(uLight));
      float light = smoothstep(-0.25, 0.75, day);
      vec3 eye = normalize(cameraPosition - vWorld);
      float rim = pow(1.0 - max(dot(vNormal2, eye), 0.0), 2.6);
      vec3 lit = color * (0.2 + light * 1.0);
      // Lights of cities on the night side.
      float cities = smoothstep(0.33, 0.46, noise(p * 17.0 + uSeed)) * step(0.02, mixing - 0.4) * (1.0 - smoothstep(-0.1, 0.25, day));
      lit += vec3(1.0, 0.78, 0.4) * cities * 1.5 * uAwake;
      lit += uColor * rim * (0.3 + light * 0.8) * (0.25 + uAwake * 0.75);
      gl_FragColor = vec4(lit, 1.0);
      #include <colorspace_fragment>
    }`,
};

const air = {
  vertexShader: /* glsl */`
    varying vec3 vNormal2;
    varying vec3 vWorld;
    void main() {
      vNormal2 = normalize(mat3(modelMatrix) * normal);
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: /* glsl */`
    uniform vec3 uColor;
    uniform vec3 uLight;
    uniform float uAwake;
    varying vec3 vNormal2;
    varying vec3 vWorld;
    void main() {
      vec3 eye = normalize(cameraPosition - vWorld);
      float glow = pow(max(0.0, dot(-vNormal2, eye)), 3.2) * 1.7;
      float light = 0.35 + 0.65 * smoothstep(-0.5, 0.7, dot(vNormal2, normalize(uLight)));
      gl_FragColor = vec4(uColor * glow * light * (0.12 + uAwake * 0.88), 1.0);
      #include <colorspace_fragment>
    }`,
};

function random(seed) {
  let value = (seed * 9301 + 49297) % 233280;
  return () => { value = (value * 9301 + 49297) % 233280; return value / 233280; };
}

// A flat ring around some planets, with gaps like Saturn's.
function ringTexture() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 4 });
  const c = canvas.getContext('2d');
  const chance = random(5);
  for (let x = 0; x < 256; x += 1) {
    const alpha = Math.sin((x / 256) * Math.PI) ** 0.6 * (0.25 + chance() * 0.75) * (x > 150 && x < 166 ? 0.05 : 1);
    c.fillStyle = `rgba(255,255,255,${alpha})`;
    c.fillRect(x, 0, 1, 4);
  }
  return new THREE.CanvasTexture(canvas);
}

export class Planets {
  group = new THREE.Group();
  #list = [];
  #ball = new THREE.SphereGeometry(1, 64, 40);
  #ringTexture = ringTexture();
  #path = null;
  #light = new THREE.Vector3(0.6, 0.55, 0.7);

  get count() {
    return this.#list.length;
  }

  // Numbers go from 1, like rounds. 0 is where the journey starts, a little before planet 1.
  at(number) {
    const index = number - 1;
    const angle = 0.5 + index * (2.2 / Math.sqrt(4 + Math.max(0, index)));
    const radius = 34 + index * (SPACING / 6.2);
    return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(index * 1.9) * 4.5, Math.sin(angle) * radius);
  }

  size(number) {
    return this.#list[number - 1]?.size ?? 3;
  }

  // Which way is away from the centre of the galaxy.
  outward(number) {
    const place = this.at(number);
    return place.setY(0).normalize();
  }

  build(total) {
    if (this.#list.length === total) return;
    this.group.clear();
    this.#list = Array.from({ length: total }, (_, index) => {
      const number = index + 1;
      const chance = random(number * 17 + 3);
      const last = number === total;
      const size = last ? 5.4 : 2.7 + chance() * 1.3;
      const uniforms = {
        uColor: { value: SLEEPING.clone() }, uSecond: { value: SLEEPING.clone() }, uLight: { value: this.#light },
        uSeed: { value: chance() * 40 }, uBands: { value: chance() < 0.4 ? 0.8 + chance() * 0.9 : 0 }, uAwake: { value: 0 }, uTime: { value: 0 },
      };
      const planet = new THREE.Group();
      const ball = new THREE.Mesh(this.#ball, new THREE.ShaderMaterial({ ...surface, uniforms }));
      const halo = new THREE.Mesh(this.#ball, new THREE.ShaderMaterial({ ...air, uniforms, side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
      halo.scale.setScalar(1.22);
      planet.add(ball, halo);
      let ring = null;
      if (last || chance() < 0.34) {
        const geometry = new THREE.RingGeometry(1.45, 2.35, 96, 1);
        const { position, uv } = geometry.attributes;
        for (let i = 0; i < position.count; i += 1) uv.setXY(i, (Math.hypot(position.getX(i), position.getY(i)) - 1.45) / 0.9, 0.5);
        ring = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: this.#ringTexture, color: '#8A93C8', transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
        ring.rotation.set(Math.PI / 2 - 0.35 + chance() * 0.5, 0.25, 0);
        planet.add(ring);
      }
      const moon = chance() < 0.5 ? new THREE.Mesh(this.#ball, new THREE.MeshStandardMaterial({ color: '#C9CDE8', roughness: 1 })) : null;
      if (moon) {
        moon.scale.setScalar(0.14 + chance() * 0.1);
        planet.add(moon);
      }
      planet.position.copy(this.at(number));
      planet.scale.setScalar(size);
      planet.rotation.z = (chance() - 0.5) * 0.7;
      this.group.add(planet);
      return { number, planet, ball, ring, moon, uniforms, size, spin: 0.04 + chance() * 0.05, orbit: chance() * 6, awake: 0 };
    });
    // The road between the planets.
    const points = [];
    const curve = new THREE.CatmullRomCurve3(Array.from({ length: total }, (_, index) => this.at(index + 1)));
    for (const point of curve.getPoints(total * 14)) points.push(point);
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    this.#path = new THREE.Points(geometry, new THREE.PointsMaterial({ color: '#9FB0FF', size: 1.3, map: glowTexture(), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.group.add(this.#path);
  }

  // Lights up a planet in the colour of its kind of round. At once, or as the camera arrives.
  wake(number, color, { now = false } = {}) {
    const planet = this.#list[number - 1];
    if (!planet) return;
    const main = new THREE.Color(color);
    const hsl = main.getHSL({});
    planet.uniforms.uColor.value.copy(main);
    planet.uniforms.uSecond.value.setHSL((hsl.h + 0.95 + (number % 3) * 0.035) % 1, Math.min(1, hsl.s * 0.95), hsl.l * 0.62);
    planet.ring?.material.color.copy(main).lerp(new THREE.Color('#FFFFFF'), 0.35);
    planet.awake = 1;
    if (now) planet.uniforms.uAwake.value = 1;
  }

  sleep() {
    for (const { uniforms, ring } of this.#list) {
      uniforms.uAwake.value = 0;
      uniforms.uColor.value.copy(SLEEPING);
      uniforms.uSecond.value.copy(SLEEPING);
      ring?.material.color.set('#8A93C8');
    }
    for (const planet of this.#list) planet.awake = 0;
  }

  update(dt, time) {
    for (const one of this.#list) {
      one.ball.rotation.y += one.spin * dt;
      one.uniforms.uTime.value = time;
      one.uniforms.uAwake.value += (one.awake - one.uniforms.uAwake.value) * Math.min(1, dt * 1.6);
      if (one.moon) one.moon.position.set(Math.cos(time * 0.25 + one.orbit) * 2.1, Math.sin(time * 0.25 + one.orbit) * 0.5, Math.sin(time * 0.25 + one.orbit) * 2.1);
    }
  }
}
