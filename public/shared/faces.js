// The drawn faces from the designs. Imported by the server too, to validate a chosen avatar.
const DISCS = ['#FFD84D', '#FF9A3C', '#A9DDF7', '#FFFFFF', '#FF9EC4'];
const HAIRS = ['#2B1B14', '#D9DEE2', '#1F1A17', '#E0A83A', '#A4491C', '#7A3B1D'];
const SKINS = ['#9A6240', '#F3C5A2', '#C98B5E', '#F8D2B4', '#F6C9A4'];
const LONG_HAIR = 'M18 42C16 16 64 16 62 42L64 62H16Z';
const FRINGE = 'M18 40C18 14 62 14 62 40C50 34 44 26 36 30C30 34 24 36 18 40Z';

const pick = (list) => Math.floor(Math.random() * list.length);
const isIndex = (value, list) => Number.isInteger(value) && value >= 0 && value < list.length;

export function randomAvatar() {
  return { disc: pick(DISCS), hair: pick(HAIRS), skin: pick(SKINS), long: Math.random() < 0.5 };
}

export function isAvatar(avatar) {
  return Boolean(avatar)
    && isIndex(avatar.disc, DISCS)
    && isIndex(avatar.hair, HAIRS)
    && isIndex(avatar.skin, SKINS)
    && typeof avatar.long === 'boolean';
}

export function avatarSvg({ disc, hair, skin, long }) {
  return `<svg aria-hidden="true" viewBox="0 0 80 80">
<circle cx="40" cy="40" r="40" fill="${DISCS[disc]}"/>
${long ? `<path d="${LONG_HAIR}" fill="${HAIRS[hair]}"/>` : ''}
<circle cx="40" cy="43" r="22" fill="${SKINS[skin]}"/>
<path d="${FRINGE}" fill="${HAIRS[hair]}"/>
<circle cx="32" cy="44" r="2.6" fill="#14201E"/><circle cx="48" cy="44" r="2.6" fill="#14201E"/>
<path d="M32 52Q40 60 48 52" fill="none" stroke="#14201E" stroke-width="2.6" stroke-linecap="round"/>
</svg>`;
}
