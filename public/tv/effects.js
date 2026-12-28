// Snow, confetti and balloon shreds, all on one canvas in stage units (1280x720).
const FESTIVE = document.documentElement.dataset.theme === 'christmas'
  ? ['#E0314B', '#FFD84D', '#0C4A44', '#FFFFFF', '#FF9A3C', '#A9DDF7']
  : ['#FFD36B', '#FF8CC0', '#8FE4FF', '#FFFFFF', '#FF9A3C', '#B79CFF'];
const random = (from, to) => from + Math.random() * (to - from);

export class Effects {
  #context;
  #pieces = [];
  #flakes = Array.from({ length: 46 }, () => ({ x: random(0, 1280), y: random(0, 720), size: random(3, 9), speed: random(18, 50), phase: random(0, 6) }));
  #calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  #last = performance.now();
  snowing = false;

  constructor(canvas) {
    this.#context = canvas.getContext('2d');
    const loop = (now) => {
      this.#draw(Math.min(0.05, (now - this.#last) / 1000), now / 1000);
      this.#last = now;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // A balloon bursting: shreds in its own colour.
  pop(x, y, color) {
    if (this.#calm) return;
    for (let i = 0; i < 26; i += 1) {
      const angle = random(0, Math.PI * 2);
      const speed = random(160, 620);
      this.#add({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, w: random(8, 22), h: random(6, 14), round: i % 3 === 0, color, life: random(0.5, 1), gravity: 700 });
    }
  }

  // One big burst from a point, as when the winner's balloon explodes.
  burst(x, y, count = 170) {
    if (this.#calm) return;
    for (let i = 0; i < count; i += 1) {
      const angle = random(0, Math.PI * 2);
      const speed = random(200, 1250);
      this.#add({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 260, w: random(10, 18), h: random(12, 34), round: i % 4 === 0, color: FESTIVE[i % FESTIVE.length], life: random(2.6, 5.5), gravity: 420 });
    }
  }

  rain(count = 14) {
    if (this.#calm) return;
    for (let i = 0; i < count; i += 1) {
      this.#add({ x: random(0, 1280), y: random(-60, -10), vx: random(-40, 40), vy: random(60, 200), w: random(10, 18), h: random(12, 30), round: i % 4 === 0, color: FESTIVE[i % FESTIVE.length], life: 7, gravity: 60 });
    }
  }

  clear() {
    this.#pieces = [];
  }

  #add(piece) {
    this.#pieces.push({ ...piece, age: 0, angle: random(0, 6), spin: random(-9, 9), flip: random(0, 6) });
  }

  #draw(dt, time) {
    const c = this.#context;
    c.clearRect(0, 0, 1280, 720);
    if (this.snowing) {
      c.fillStyle = '#FFFFFF';
      for (const flake of this.#flakes) {
        if (!this.#calm) flake.y += flake.speed * dt;
        if (flake.y > 730) { flake.y = -10; flake.x = random(0, 1280); }
        c.globalAlpha = 0.75;
        c.beginPath();
        c.arc(flake.x + Math.sin(time * 0.7 + flake.phase) * 22, flake.y, flake.size, 0, Math.PI * 2);
        c.fill();
      }
    }
    this.#pieces = this.#pieces.filter((piece) => piece.age < piece.life && piece.y < 760);
    for (const p of this.#pieces) {
      p.age += dt;
      p.vx *= 1 - 1.5 * dt;
      p.vy = p.vy * (1 - 1.2 * dt) + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      c.save();
      c.globalAlpha = Math.min(1, (p.life - p.age) * 3);
      c.translate(p.x, p.y);
      c.rotate(p.angle);
      c.scale(1, Math.cos(p.flip + p.age * 7)); // paper turning in the air
      c.fillStyle = p.color;
      c.beginPath();
      if (p.round) c.arc(0, 0, p.w / 2, 0, Math.PI * 2);
      else c.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, 4);
      c.fill();
      c.restore();
    }
    c.globalAlpha = 1;
  }
}
