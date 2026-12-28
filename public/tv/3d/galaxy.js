import * as THREE from 'three';
import { EffectComposer } from '/vendor/three/postprocessing/EffectComposer.js';
import { OutputPass } from '/vendor/three/postprocessing/OutputPass.js';
import { RenderPass } from '/vendor/three/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '/vendor/three/postprocessing/UnrealBloomPass.js';
import { KINDS } from '/shared/kinds.js';
import { Fireworks } from '/tv/3d/fireworks.js';
import { Planets } from '/tv/3d/planets.js';
import { Ring } from '/tv/3d/ring.js';
import { makeNebula, makeSpiral, makeStars, makeWarp } from '/tv/3d/sky.js';
import { WorldStage } from '/tv/3d/world.js';

// The sky behind everything on the TV. The pages above it are ordinary HTML with see-through
// backgrounds; this draws the galaxy, flies from planet to planet, and hosts what is really in
// three dimensions: the ring, the fireworks, the map of the world and the race.
const MOST_PIXELS = 1600 * 900; // a 4K television would ask too much of a laptop
const FOV = 50;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const { lerp } = THREE.MathUtils;

export class Galaxy {
  fireworks = new Fireworks();
  world;
  onTick = null;
  #renderer;
  #composer;
  #pass;
  #bloom;
  #scene = new THREE.Scene();
  #camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 1600);
  #planets = new Planets();
  #ring = new Ring();
  #warp;
  #stars;
  #time = 0;
  #last = performance.now();
  #shot = null; // where the camera is going: { place(time), look(time), fov }
  #flight = null; // how it gets there
  #calm;
  #slow = 0;
  #quality = 1;
  #show = 0; // fireworks a second, on their own

  constructor(canvas, { calm = false } = {}) {
    this.#calm = calm;
    this.#renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.#renderer.toneMapping = THREE.NeutralToneMapping; // keeps the colours of the game as they are
    this.#scene.background = new THREE.Color('#05071A');
    this.#scene.add(this.#planets.group, this.#camera, new THREE.AmbientLight('#8890FF', 0.6));
    const sun = new THREE.DirectionalLight('#FFF3DA', 2.4);
    sun.position.set(0.6, 0.55, 0.7);
    this.#scene.add(sun);
    this.#stars = makeStars();
    this.#scene.add(makeNebula(), this.#stars, makeSpiral());
    this.#warp = makeWarp();
    this.#camera.add(this.#warp, this.fireworks.group, this.#ring.group);
    this.#ring.onTick = (share) => this.onTick?.(share);
    this.world = new WorldStage();

    this.#composer = new EffectComposer(this.#renderer, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 2 }));
    this.#pass = new RenderPass(this.#scene, this.#camera);
    this.#bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.5, 0.5, 0.92);
    this.#composer.addPass(this.#pass);
    this.#composer.addPass(this.#bloom);
    this.#composer.addPass(new OutputPass());

    this.#planets.build(24);
    this.#shot = { place: () => this.#now.place, look: () => this.#now.look };
    this.home(0);
    addEventListener('resize', () => this.#resize());
    this.#resize();
    const loop = (now) => {
      requestAnimationFrame(loop);
      if (document.hidden) return;
      this.#draw(now);
    };
    requestAnimationFrame(loop);
  }

  #resize() {
    const width = innerWidth;
    const height = innerHeight;
    const ratio = Math.min(devicePixelRatio, Math.sqrt(MOST_PIXELS / (width * height))) * this.#quality;
    this.#renderer.setPixelRatio(ratio);
    this.#renderer.setSize(width, height, false);
    this.#composer.setPixelRatio(ratio);
    this.#composer.setSize(width, height);
    for (const camera of [this.#camera, this.world.camera]) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    // The stage is 1280x720 fitted in the window. On a narrower window, a wider angle shows as much.
    const fov = width / height >= 16 / 9 ? FOV : (Math.atan(Math.tan((FOV * Math.PI) / 360) * (16 / 9) / (width / height)) * 360) / Math.PI;
    this.#camera.userData.fov = fov / FOV;
    this.fireworks.resize({ fov: FOV, pixels: Math.min(height, (width * 9) / 16) * ratio });
  }

  // If the machine cannot keep up, fewer pixels rather than fewer images.
  #watch(dt) {
    this.#slow = this.#slow * 0.97 + (dt > 0.034 ? 0.03 : 0);
    if (this.#slow < 0.55 || this.#quality <= 0.5) return;
    this.#slow = 0;
    this.#quality -= 0.17;
    this.#resize();
  }

  #draw(now) {
    const dt = Math.min(0.05, (now - this.#last) / 1000);
    this.#watch((now - this.#last) / 1000);
    this.#last = now;
    this.#time += dt;
    this.#planets.update(dt, this.#time);
    this.#stars.material.uniforms.uTime.value = this.#time;
    this.#ring.update(dt, this.#time);
    this.#move(dt);
    if (this.#show && Math.random() < this.#show * dt) this.fireworks.launch();
    this.fireworks.update(dt);
    if (this.world.isOpen) this.world.update(dt, this.#time);
    this.#composer.render(dt);
  }

  // ---- The camera

  #move(dt) {
    const drift = this.#calm ? 0 : 1;
    const target = { place: this.#shot.place(this.#time * drift), look: this.#shot.look(this.#time * drift), fov: this.#shot.fov ?? FOV };
    let { place, look, fov } = target;
    let speed = 0;
    if (this.#flight) {
      const flight = this.#flight;
      flight.age += dt;
      const share = Math.min(1, flight.age / flight.length);
      const eased = ease(share);
      place = flight.from.place.clone().lerp(place, eased);
      place.addScaledVector(flight.lift, Math.sin(eased * Math.PI));
      look = flight.from.look.clone().lerp(look, ease(Math.min(1, share * 1.25)));
      speed = flight.warp * Math.sin(Math.min(1, share * 1.08) * Math.PI) ** 2;
      fov = lerp(flight.from.fov, fov, eased) + speed * 34;
      if (share >= 1) {
        this.#flight = null;
        flight.done();
      }
    }
    this.#camera.position.copy(place);
    this.#camera.up.set(speed * 0.25, 1, 0).normalize();
    this.#camera.lookAt(look);
    this.#camera.fov = fov * (this.#camera.userData.fov ?? 1);
    this.#camera.updateProjectionMatrix();
    this.#now = { place, look, fov };
    const { uSpeed, uTime } = this.#warp.material.uniforms;
    uSpeed.value = speed;
    uTime.value = this.#time;
    this.#warp.visible = speed > 0.01;
    // Fireworks and the ring hang at a fixed size, whatever the angle of the lens.
    const zoom = Math.tan((this.#camera.fov * Math.PI) / 360) / Math.tan((FOV * Math.PI) / 360);
    this.fireworks.group.scale.set(zoom, zoom, 1);
  }

  #now = { place: new THREE.Vector3(0, 60, 160), look: new THREE.Vector3(), fov: FOV };

  #to(shot, ms, { warp = 0, lift = new THREE.Vector3() } = {}) {
    const from = { place: this.#now.place.clone(), look: this.#now.look.clone(), fov: Math.min(this.#now.fov, FOV + 12) };
    this.#flight?.done();
    this.#shot = shot;
    this.#flight = null;
    if (this.#calm || ms <= 0) return Promise.resolve();
    return new Promise((done) => { this.#flight = { from, age: 0, length: ms / 1000, warp, lift, done }; });
  }

  // The whole galaxy, turning slowly.
  home(ms = 2600) {
    const radius = 128;
    this.closeWorld();
    return this.#to({
      place: (time) => new THREE.Vector3(Math.cos(time * 0.035 + 0.7) * radius, 52 + Math.sin(time * 0.11) * 6, Math.sin(time * 0.035 + 0.7) * radius),
      look: () => new THREE.Vector3(0, 12, 0),
    }, ms, { warp: ms > 0 ? 0.35 : 0 });
  }

  // Close to a planet, which fills the bottom of the picture: the words go above.
  visit(number, ms = 2300) {
    const { center, out, side, size } = this.#around(number);
    this.closeWorld();
    return this.#to({
      place: (time) => center.clone().addScaledVector(out, size * 4.1).addScaledVector(side, size * Math.sin(time * 0.12) * 0.5).add(new THREE.Vector3(0, size * 1.35, 0)),
      look: () => center.clone().add(new THREE.Vector3(0, size * 0.95, 0)),
    }, ms, { warp: ms > 1000 ? 1 : 0, lift: out.clone().multiplyScalar(9).add(new THREE.Vector3(0, 10, 0)) });
  }

  // Just above the ground, the curve of the planet at the bottom, for the long minutes of a round.
  land(number, ms = 1800) {
    const { center, out, side, size } = this.#around(number);
    return this.#to({
      place: (time) => center.clone().addScaledVector(out, size * 2.1).addScaledVector(side, size * Math.sin(time * 0.07) * 0.55).add(new THREE.Vector3(0, size * 1.5, 0)),
      look: (time) => center.clone().addScaledVector(side, size * Math.sin(time * 0.05) * 0.4).add(new THREE.Vector3(0, size * 1.62, 0)),
    }, ms);
  }

  // Back up, with the road behind and what is still to come.
  overview(number, ms = 2400) {
    const { center, out, side } = this.#around(Math.max(1, number));
    this.closeWorld();
    return this.#to({
      place: (time) => center.clone().addScaledVector(out, 46).addScaledVector(side, Math.sin(time * 0.08) * 7).add(new THREE.Vector3(0, 27, 0)),
      look: () => center.clone().add(new THREE.Vector3(0, 9, 0)),
    }, ms, { warp: ms > 1000 ? 0.45 : 0 });
  }

  #around(number) {
    const center = this.#planets.at(number);
    const out = this.#planets.outward(number);
    return { center, out, side: new THREE.Vector3(-out.z, 0, out.x), size: this.#planets.size(number) };
  }

  // ---- The game

  prepare(total) {
    this.#planets.build(Math.max(2, total)); // a road needs two ends
  }

  // Lights up the planets already visited, and the one the game is on.
  light(number, kind, options) {
    this.#planets.wake(number, KINDS[kind]?.color ?? KINDS.pictures.color, options);
  }

  reset() {
    this.#planets.sleep();
    this.#ring.hide();
    this.celebrate(0);
    this.closeWorld();
  }

  spin(kind, ms) {
    this.#ring.spin(kind, ms);
  }

  hideRing() {
    this.#ring.hide();
  }

  // How many fireworks go up by themselves each second. 0 stops them.
  celebrate(rate) {
    this.#show = this.#calm ? 0 : rate;
    if (!rate) this.fireworks.clear();
  }

  // Shows the map of the world, or the race on it, in place of the galaxy.
  openWorld(setup) {
    setup(this.world);
    this.#use(this.world.scene, this.world.camera);
  }

  closeWorld() {
    if (!this.world.isOpen) return;
    this.world.close();
    this.#use(this.#scene, this.#camera);
  }

  #use(scene, camera) {
    this.#pass.scene = scene;
    this.#pass.camera = camera;
    camera.add(this.fireworks.group);
  }
}
