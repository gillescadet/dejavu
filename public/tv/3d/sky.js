import * as THREE from 'three';
import { NOISE } from '/tv/3d/noise.js';

// What is far away: stars, clouds, the heart of the galaxy, and the streaks of a fast flight.
export function makeStars() {
  const count = 5200;
  const position = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const look = new Float32Array(count * 2); // size, twinkle
  const tints = ['#FFFFFF', '#FFE7BD', '#BFE9FF', '#FFC9E6', '#CBBEFF'].map((one) => new THREE.Color(one));
  for (let i = 0; i < count; i += 1) {
    const place = new THREE.Vector3().randomDirection().multiplyScalar(420 + Math.random() * 380);
    position.set([place.x, place.y, place.z], i * 3);
    const tint = tints[Math.floor(Math.random() * tints.length)];
    color.set([tint.r, tint.g, tint.b], i * 3);
    look.set([1 + Math.random() ** 6 * 5, Math.random() * 6.3], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('aLook', new THREE.BufferAttribute(look, 2));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec3 aColor;
      attribute vec2 aLook;
      uniform float uTime;
      varying vec3 vColor;
      void main() {
        vColor = aColor * (0.55 + 0.45 * sin(uTime * (0.6 + aLook.y * 0.3) + aLook.y * 9.0)) * min(1.0, aLook.x * 0.6);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = 1.3 + aLook.x * 1.15;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vColor;
      void main() {
        float glow = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vColor * glow * 1.5, 1.0);
      }`,
  });
  const stars = new THREE.Points(geometry, material);
  stars.frustumCulled = false;
  return stars;
}

// Clouds of coloured gas, painted once on the inside of a huge ball.
export function makeNebula() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vPlace; void main() { vPlace = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec3 vPlace;
      ${NOISE}
      void main() {
        vec3 p = normalize(vPlace);
        float cloud = smoothstep(0.02, 0.62, fbm(p * 1.7 + 3.1) + 0.28 - abs(p.y) * 0.42);
        float second = smoothstep(0.05, 0.6, fbm(p * 2.6 + 9.4) + 0.12);
        vec3 color = vec3(0.012, 0.016, 0.06);
        color += vec3(0.15, 0.05, 0.32) * cloud;
        color += vec3(0.02, 0.17, 0.30) * second * (0.35 + cloud);
        color += vec3(0.36, 0.09, 0.20) * pow(cloud * second, 2.0) * 0.9;
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 32), material);
  ball.frustumCulled = false;
  return ball;
}

// The heart of the galaxy: arms of tiny stars around a glow.
export function makeSpiral() {
  const count = 14_000;
  const position = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const core = new THREE.Color('#FFE3A8');
  const edge = new THREE.Color('#6E58FF');
  const pink = new THREE.Color('#FF7AB6');
  for (let i = 0; i < count; i += 1) {
    const far = 5 + Math.random() ** 1.6 * 170;
    const arm = ((i % 3) / 3) * Math.PI * 2;
    const spread = (Math.random() + Math.random() + Math.random() - 1.5) * (0.35 + 9 / (far + 12));
    const angle = arm + far * 0.034 + spread;
    position.set([Math.cos(angle) * far, (Math.random() - 0.5) * (1.5 + 13 * Math.exp(-far / 22)) - 9, Math.sin(angle) * far], i * 3);
    const tint = core.clone().lerp(Math.random() < 0.3 ? pink : edge, Math.min(1, far / 85)).multiplyScalar((0.25 + Math.random() * 0.5) * Math.min(1, 0.3 + far / 26));
    color.set([tint.r, tint.g, tint.b], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  const group = new THREE.Group();
  group.add(new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.85, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
  const heart = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#FFC27A', transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
  heart.scale.setScalar(96);
  heart.position.y = -9;
  group.add(heart);
  return group;
}

export function glowTexture() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const c = canvas.getContext('2d');
  const glow = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (let i = 0; i <= 12; i += 1) glow.addColorStop(i / 12, `rgba(255,255,255,${((1 - i / 12) ** 2.8).toFixed(3)})`);
  c.fillStyle = glow;
  c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

// Streaks of light while flying fast.
export function makeWarp() {
  const count = 420;
  const position = new Float32Array(count * 6);
  const end = new Float32Array(count * 2);
  const seed = new Float32Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const far = 5 + Math.random() * 34;
    const chance = Math.random();
    for (let j = 0; j < 2; j += 1) {
      position.set([Math.cos(angle) * far, Math.sin(angle) * far, 0], (i * 2 + j) * 3);
      end[i * 2 + j] = j;
      seed[i * 2 + j] = chance;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSpeed: { value: 0 } }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float aEnd;
      attribute float aSeed;
      uniform float uTime;
      uniform float uSpeed;
      varying float vShine;
      varying float vSeed;
      void main() {
        float along = fract(aSeed * 7.31 + uTime * (0.9 + aSeed)) * 150.0;
        vec3 place = vec3(position.xy, -150.0 + along - aEnd * uSpeed * 26.0);
        vShine = uSpeed * smoothstep(0.0, 40.0, along) * (1.0 - aEnd);
        vSeed = aSeed;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(place, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying float vShine;
      varying float vSeed;
      void main() {
        vec3 color = mix(vec3(0.6, 0.85, 1.0), vec3(1.0, 0.75, 0.9), step(0.6, vSeed));
        gl_FragColor = vec4(color * vShine * 1.4, 1.0);
      }`,
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.visible = false;
  return lines;
}
