import { execFile } from 'node:child_process';

// Where the eyes are on a selfie, so that the TV can drop sunglasses on them. The Mac's own face
// finder does it: the photo never leaves the machine. Runs in osascript, which every Mac has.
const FINDER = `
ObjC.import('CoreImage');
function run([path]) {
  const image = $.CIImage.imageWithContentsOfURL($.NSURL.fileURLWithPath(path));
  const { width, height } = image.extent.size;
  const detector = $.CIDetector.detectorOfTypeContextOptions($.CIDetectorTypeFace, $(), $({ CIDetectorAccuracy: 'CIDetectorAccuracyHigh' }));
  const found = detector.featuresInImage(image);
  let best = null;
  for (let i = 0; i < found.count; i += 1) {
    const one = found.objectAtIndex(i);
    if (!one.hasLeftEyePosition || !one.hasRightEyePosition) continue;
    const size = one.bounds.size.width;
    if (best && best.size >= size) continue;
    best = { size, width, height, eyes: [one.leftEyePosition, one.rightEyePosition].map(({ x, y }) => [x, height - y]) };
  }
  return JSON.stringify(best);
}`;

// The TV shows the middle square of the photo. In hundredths of that square: the point between the
// eyes and the distance from one to the other, then how far the head leans, in degrees.
export function placeGlasses({ width, height, eyes }) {
  const side = Math.min(width, height);
  const [[ax, ay], [bx, by]] = eyes
    .map(([x, y]) => [((x - (width - side) / 2) / side) * 100, ((y - (height - side) / 2) / side) * 100])
    .sort(([a], [b]) => a - b);
  const round = (value) => Math.round(value * 10) / 10;
  return { x: round((ax + bx) / 2), y: round((ay + by) / 2), gap: round(Math.hypot(bx - ax, by - ay)), tilt: round((Math.atan2(by - ay, bx - ax) * 180) / Math.PI) };
}

let turn = Promise.resolve(); // one photo at a time: the Mac has a game to run

// Null when no face is found, or on a machine that cannot look.
export function findEyes(file) {
  const search = turn.then(() => new Promise((resolve) => {
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', FINDER, file], { timeout: 8000 }, (error, stdout) => {
      try {
        const face = error ? null : JSON.parse(stdout);
        resolve(face && placeGlasses(face));
      } catch { resolve(null); }
    });
  }));
  turn = search;
  return search;
}
