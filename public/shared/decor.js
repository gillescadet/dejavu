// Flat decoration shared by the laptop, TV and phone pages, as SVG strings: Christmas, then New Year's Eve.
const BULBS = ['#E0314B', '#FFD84D', '#A9DDF7', '#FF9A3C', '#FF9EC4'];

// Fairy lights hanging in swags along the top edge.
export function lights(width, swags, { drop = 30, perSwag = 6, wire = '#14201E' } = {}) {
  const span = width / swags;
  let path = 'M0 2';
  let bulbs = '';
  for (let s = 0; s < swags; s += 1) {
    path += `Q${(s + 0.5) * span} ${2 + drop * 2} ${(s + 1) * span} 2`;
    for (let i = 0; i < perSwag; i += 1) {
      const t = (i + 0.5) / perSwag;
      const number = s * perSwag + i;
      const color = BULBS[number % BULBS.length];
      bulbs += `<g transform="translate(${((s + t) * span).toFixed(1)} ${(2 + 4 * t * (1 - t) * drop).toFixed(1)})">
<rect x="-4" y="-2" width="8" height="8" rx="2" fill="${wire}"/>
<g class="bulb" style="animation-delay:${-((number * 0.73) % 3).toFixed(2)}s"><circle cy="15" r="17" fill="${color}" opacity=".25"/><ellipse cy="15" rx="7.5" ry="10.5" fill="${color}"/></g></g>`;
    }
  }
  return `<svg class="lights" aria-hidden="true" width="${width}" height="${drop + 40}" viewBox="0 0 ${width} ${drop + 40}"><path d="${path}" fill="none" stroke="${wire}" stroke-width="3"/>${bulbs}</svg>`;
}

// Rolling snow along the bottom, with a few trees standing in it.
export function landscape({ snow = '#FFFFFF', back = '#D5F0FC', trees = [], width = 1280, height = 200 } = {}) {
  const w = width;
  const h = height;
  return `<svg class="landscape" aria-hidden="true" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<path d="M0 ${h * 0.5}C${w * 0.16} ${h * 0.2} ${w * 0.3} ${h * 0.3} ${w * 0.46} ${h * 0.52}S${w * 0.8} ${h * 0.18} ${w} ${h * 0.42}V${h}H0Z" fill="${back}"/>
${trees.map(([x, y, scale, color]) => tree(x, y, scale, color)).join('')}
<path d="M0 ${h * 0.78}C${w * 0.2} ${h * 0.48} ${w * 0.36} ${h * 0.92} ${w * 0.56} ${h * 0.76}S${w * 0.86} ${h * 0.52} ${w} ${h * 0.8}V${h}H0Z" fill="${snow}"/></svg>`;
}

function tree(x, y, scale, color = '#0C4A44') {
  return `<g transform="translate(${x} ${y}) scale(${scale})">
<rect x="-7" y="-14" width="14" height="24" rx="3" fill="#7A3B1D"/>
<g fill="${color}" stroke="${color}" stroke-width="10" stroke-linejoin="round"><path d="M0 -76L48 -14H-48Z"/><path d="M0 -112L38 -56H-38Z"/><path d="M0 -146L27 -98H-27Z"/></g>
<g fill="#FFFFFF" stroke="#FFFFFF" stroke-width="7" stroke-linejoin="round"><path d="M0 -146L13 -122C6 -116 2 -126 -4 -118C-8 -114 -12 -118 -13 -122Z"/></g>
<circle cx="-16" cy="-32" r="5" fill="#E0314B"/><circle cx="17" cy="-28" r="5" fill="#FFD84D"/><circle cx="4" cy="-66" r="5" fill="#A9DDF7"/><circle cx="-10" cy="-88" r="4.5" fill="#FF9A3C"/></g>`;
}

// Snow lying on top of a box. Stretches with it.
export function snowCap() {
  return '<svg class="snowcap" aria-hidden="true" viewBox="0 0 200 44" preserveAspectRatio="none"><path d="M0 22C0 6 14 0 34 0H166C186 0 200 6 200 22C200 34 184 34 180 24C176 16 166 18 162 28C158 42 140 42 136 28C132 18 120 18 116 24C112 32 100 32 96 24C90 14 78 18 74 30C68 46 48 44 44 28C40 16 28 18 24 26C18 36 0 34 0 22Z" fill="#FFFFFF"/></svg>';
}

// ---- New Year's Eve

// A quiet sky: stars that twinkle, a planet with its ring, and a few fireworks far away. The stars
// are always the same ones, so that a page that is drawn again does not flicker.
export function night({ width = 1280, height = 720, stars = 90, planet = null, bursts = [] } = {}) {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const dots = Array.from({ length: stars }, () => {
    const size = 0.6 + random() ** 3 * 2.4;
    const color = ['#FFFFFF', '#FFE9B8', '#BFEFFF', '#FFC9E3'][Math.floor(random() * 4)];
    return `<circle ${size > 1.7 ? `class="bulb" style="animation-delay:${(-random() * 3).toFixed(1)}s"` : ''} cx="${(random() * width).toFixed(0)}" cy="${(random() * height).toFixed(0)}" r="${size.toFixed(1)}" fill="${color}" opacity="${(0.35 + random() * 0.65).toFixed(2)}"/>`;
  }).join('');
  const world = planet && `<g transform="translate(${planet.x} ${planet.y}) rotate(-18)">
<circle r="${planet.r}" fill="${planet.color ?? '#6C4BD8'}"/><path d="M${-planet.r * 0.94} ${-planet.r * 0.34}A${planet.r} ${planet.r} 0 0 1 ${planet.r * 0.94} ${-planet.r * 0.34}Q0 ${planet.r * 0.1} ${-planet.r * 0.94} ${-planet.r * 0.34}Z" fill="#FFFFFF" opacity=".14"/>
<path d="M${-planet.r * 0.98} 0A${planet.r * 1.7} ${planet.r * 0.42} 0 1 0 ${planet.r * 0.98} 0" fill="none" stroke="#FFD36B" stroke-width="${planet.r * 0.12}" stroke-linecap="round" opacity=".85"/></g>`;
  const fires = bursts.map(([x, y, r, color], index) => `<g class="bulb" style="animation-delay:${-index * 0.9}s" transform="translate(${x} ${y})" stroke="${color}" stroke-width="${Math.max(2, r * 0.05)}" stroke-linecap="round">${
    Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2; const far = i % 2 ? 1 : 0.72; return `<path d="M${(Math.cos(a) * r * 0.32).toFixed(1)} ${(Math.sin(a) * r * 0.32).toFixed(1)}L${(Math.cos(a) * r * far).toFixed(1)} ${(Math.sin(a) * r * far).toFixed(1)}"/>`; }).join('')}</g>`).join('');
  return `<svg class="night" aria-hidden="true" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice">${dots}${fires}${world ?? ''}</svg>`;
}
