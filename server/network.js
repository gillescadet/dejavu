import { execFileSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';

// The address phones can reach. Read on every call, because the Mac can change network.
// Set DEJAVU_ADDRESS to force one (useful with a VPN or several networks).
export function lanAddress() {
  if (process.env.DEJAVU_ADDRESS) return process.env.DEJAVU_ADDRESS;
  const candidates = [];
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    for (const { family, internal, address } of addresses ?? []) {
      if (family !== 'IPv4' || internal || address.startsWith('169.254.')) continue;
      // en0, en1... are Wi-Fi and Ethernet; anything else is usually a VPN or a virtual bridge.
      const rank = /^en\d+$/.test(name) ? Number(name.slice(2)) : 1000;
      candidates.push({ rank, address });
    }
  }
  candidates.sort((a, b) => a.rank - b.rank);
  return candidates[0]?.address ?? null;
}

// The Mac's own name on the network, such as "dadbook.local". It survives a change of address,
// so phones use it to find the game again. Not all phones can look it up, so codes use the address.
export function localName() {
  try {
    return `${execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8' }).trim().toLowerCase()}.local`;
  } catch {
    return null;
  }
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

// True only for a browser on this Mac that opened the page at localhost.
// The Host check stops a web page elsewhere from reaching us under its own domain name.
export function isLocal(req) {
  if (!LOOPBACK.has(req.socket.remoteAddress)) return false;
  const host = req.headers.host ?? '';
  return URL.canParse(`http://${host}`) && LOCAL_NAMES.has(new URL(`http://${host}`).hostname);
}

export function isSameOrigin(req) {
  const { origin, host } = req.headers;
  if (!origin) return true;
  return URL.canParse(origin) && new URL(origin).host === host;
}
