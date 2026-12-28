// A map of the world to put a pin on. One finger moves it, two zoom, a tap drops the pin.
const NORTH = 82;
const SOUTH = -58;
const mercator = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
const latitude = (y) => (Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) * 360) / Math.PI - 90;
const TOP = mercator(NORTH);
const BOTTOM = mercator(SOUTH);
const MOST = 14;
const CLOSER = 3.4; // after the first pin, the map comes nearer, so that a second tap can be precise

let world; // the coastlines, loaded once
export function loadWorld() {
  world ??= fetch('/shared/world.json').then((response) => response.json()).then(({ land, borders }) => {
    const trace = (path, points, close) => {
      let turn = 0; // a coast that crosses the date line goes on outside the map: see #draw
      for (let i = 0; i < points.length; i += 2) {
        const jump = i ? points[i] - points[i - 2] : 0;
        if (Math.abs(jump) > 180) turn -= Math.sign(jump);
        path[i ? 'lineTo' : 'moveTo']((points[i] + 180) / 360 + turn, mercator(Math.max(-84, Math.min(84, points[i + 1]))));
      }
      if (close) path.closePath();
    };
    const shapes = { land: new Path2D(), borders: new Path2D() };
    for (const polygon of land) for (const ring of polygon) trace(shapes.land, ring, true);
    for (const line of borders) trace(shapes.borders, line, false);
    return shapes;
  }).catch((error) => { world = null; throw error; });
  return world;
}

export class WorldMap {
  #canvas;
  #onPin;
  #shapes = null;
  #view = { x: 0.5, y: (TOP + BOTTOM) / 2, zoom: 1 };
  #pin = null;
  #fingers = new Map();
  #moved = false;
  #flipped = false;
  #animation = 0;

  constructor(canvas, onPin) {
    this.#canvas = canvas;
    this.#onPin = onPin;
    canvas.onpointerdown = (event) => this.#down(event);
    canvas.onpointermove = (event) => this.#move(event);
    canvas.onpointerup = (event) => this.#up(event);
    canvas.onpointercancel = (event) => this.#fingers.delete(event.pointerId);
    new ResizeObserver(() => this.#draw()).observe(canvas);
  }

  async open({ flipped }) {
    this.#flipped = flipped;
    this.#view = { x: 0.5, y: (TOP + BOTTOM) / 2, zoom: 1 };
    this.#pin = null;
    this.#fingers.clear();
    for (let i = 0; !this.#shapes && i < 20; i += 1) {
      try { this.#shapes = await loadWorld(); } catch { await new Promise((resolve) => setTimeout(resolve, 700)); }
    }
    this.#draw();
  }

  show(pin) {
    this.#pin = pin;
    this.#draw();
  }

  zoom(factor) {
    this.#glide({ ...this.#view, zoom: this.#view.zoom * factor });
  }

  whole() {
    this.#glide({ x: 0.5, y: (TOP + BOTTOM) / 2, zoom: 1 });
  }

  get #size() {
    return { width: this.#canvas.clientWidth, height: this.#canvas.clientHeight };
  }

  #clamp({ x, y, zoom }) {
    const { width, height } = this.#size;
    const near = Math.max(1, Math.min(MOST, zoom));
    const halfWidth = Math.min(0.5, 0.5 / near);
    const halfHeight = Math.min((BOTTOM - TOP) / 2, (0.5 * height) / width / near);
    return { zoom: near, x: Math.max(halfWidth, Math.min(1 - halfWidth, x)), y: Math.max(TOP + halfHeight, Math.min(BOTTOM - halfHeight, y)) };
  }

  // Where a finger is, in pixels of the map. A bat has turned everything upside down.
  #point({ clientX, clientY }) {
    const box = this.#canvas.getBoundingClientRect();
    return this.#flipped ? { x: box.right - clientX, y: box.bottom - clientY } : { x: clientX - box.left, y: clientY - box.top };
  }

  #place({ x, y }) {
    const { width, height } = this.#size;
    const scale = width * this.#view.zoom;
    return { x: this.#view.x + (x - width / 2) / scale, y: this.#view.y + (y - height / 2) / scale };
  }

  #down(event) {
    event.preventDefault();
    this.#canvas.setPointerCapture(event.pointerId);
    if (!this.#fingers.size) this.#moved = false;
    this.#fingers.set(event.pointerId, this.#point(event));
    if (this.#fingers.size > 1) this.#moved = true;
  }

  #move(event) {
    const before = this.#fingers.get(event.pointerId);
    if (!before) return;
    const now = this.#point(event);
    if (!this.#moved && Math.hypot(now.x - before.x, now.y - before.y) < 9) return; // a finger is never quite still
    this.#moved = true;
    cancelAnimationFrame(this.#animation);
    const others = [...this.#fingers].filter(([id]) => id !== event.pointerId).map(([, point]) => point);
    const [other] = others;
    const scale = this.#size.width * this.#view.zoom;
    if (other) {
      const factor = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(20, Math.hypot(before.x - other.x, before.y - other.y));
      const middle = { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 };
      const anchor = this.#place(middle);
      const zoom = Math.max(1, Math.min(MOST, this.#view.zoom * factor));
      const { width, height } = this.#size;
      this.#view = this.#clamp({ zoom, x: anchor.x - (middle.x - width / 2) / (width * zoom), y: anchor.y - (middle.y - height / 2) / (width * zoom) });
    } else this.#view = this.#clamp({ ...this.#view, x: this.#view.x - (now.x - before.x) / scale, y: this.#view.y - (now.y - before.y) / scale });
    this.#fingers.set(event.pointerId, now);
    this.#draw();
  }

  #up(event) {
    const point = this.#fingers.get(event.pointerId);
    this.#fingers.delete(event.pointerId);
    if (!point || this.#moved || this.#fingers.size) return;
    const { x, y } = this.#place(point);
    if (x < 0 || x > 1 || y < TOP || y > BOTTOM) return;
    this.show({ lat: latitude(y), lon: x * 360 - 180 });
    this.#onPin(this.#pin);
    if (this.#view.zoom < CLOSER * 0.8) this.#glide({ x, y, zoom: CLOSER });
  }

  #glide(target) {
    cancelAnimationFrame(this.#animation);
    const from = this.#view;
    const to = this.#clamp(target);
    const start = performance.now();
    const step = (now) => {
      const share = Math.min(1, (now - start) / 380);
      const eased = 1 - (1 - share) ** 3;
      const zoom = from.zoom * (to.zoom / from.zoom) ** eased;
      this.#view = this.#clamp({ zoom, x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased });
      this.#draw();
      if (share < 1) this.#animation = requestAnimationFrame(step);
    };
    this.#animation = requestAnimationFrame(step);
  }

  #draw() {
    const { width, height } = this.#size;
    if (!width || !height) return;
    const ratio = Math.min(3, devicePixelRatio || 1);
    if (this.#canvas.width !== Math.round(width * ratio)) this.#canvas.width = Math.round(width * ratio);
    if (this.#canvas.height !== Math.round(height * ratio)) this.#canvas.height = Math.round(height * ratio);
    const c = this.#canvas.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.fillStyle = '#17245E';
    c.fillRect(0, 0, width, height);
    if (!this.#shapes) return;
    const scale = width * this.#view.zoom;
    c.lineJoin = 'round';
    c.fillStyle = '#7CF0B2';
    c.lineWidth = 0.8 / scale;
    c.strokeStyle = 'rgb(11 16 48 / .55)';
    for (const turn of [-1, 0, 1]) { // the same world on both sides, for the lands that cross the date line
      c.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * (width / 2 + (turn - this.#view.x) * scale), ratio * (height / 2 - this.#view.y * scale));
      c.fill(this.#shapes.land, 'evenodd');
      c.stroke(this.#shapes.borders);
    }
    if (!this.#pin) return;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    const x = width / 2 + ((this.#pin.lon + 180) / 360 - this.#view.x) * scale;
    const y = height / 2 + (mercator(this.#pin.lat) - this.#view.y) * scale;
    c.fillStyle = 'rgb(0 0 0 / .35)';
    c.beginPath();
    c.ellipse(x, y, 9, 4, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#FF3D7F';
    c.strokeStyle = '#FFFFFF';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(x, y);
    c.bezierCurveTo(x - 5, y - 13, x - 15, y - 18, x - 15, y - 29);
    c.arc(x, y - 29, 15, Math.PI, 0);
    c.bezierCurveTo(x + 15, y - 18, x + 5, y - 13, x, y);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#FFFFFF';
    c.beginPath();
    c.arc(x, y - 29, 5.5, 0, Math.PI * 2);
    c.fill();
  }
}
