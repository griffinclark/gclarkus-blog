/*
 * The lie of the land: hills, and the meadows where the ground animals live.
 * It is written twice, in JS and GLSL, so everything stands on the ground the shader draws.
 */
import { hypot, max, min, random, sin, smooth } from './math.js';

export const hill = (x, z) =>
  1.9 * sin(x * 0.071) + 1.5 * sin(z * 0.083 + 1.3) + 0.8 * sin((x + z) * 0.17);

/** Side of the square of forest that repeats around the griffin. */
export const FOREST = 130;

// Each meadow is an oval that stretches toward the camera, so no tree blocks the view.
const ACROSS = 10;
const DEEP = 14;
const TOWARD = 6;
const ROW = 3;
export const MEADOWS = Array.from({ length: ROW * ROW }, (_, i) => [
  ((i % ROW) + 0.5) * (FOREST / ROW) + random(-6, 6),
  (Math.floor(i / ROW) + 0.5) * (FOREST / ROW) + random(-4, 4),
]);

const nearestCopy = (d) => d - FOREST * Math.round(d / FOREST);

/** How open the forest is at a point: 0 among the trees, 1 out in a meadow. */
export function meadow(x, z) {
  let edge = 9;
  for (const [mx, mz] of MEADOWS) {
    const dx = nearestCopy(x - mx) / ACROSS;
    edge = min(edge, hypot(dx, (nearestCopy(z - mz) - TOWARD) / DEEP));
  }
  return 1 - smooth(0.65, 1, edge);
}

/** The heart of a meadow the griffin can swoop on from here, or null. */
export function meadowAhead({ pos, yaw }) {
  let best = null;
  let least = 52;
  for (const [mx, mz] of MEADOWS) {
    const x = nearestCopy(mx - pos.x);
    const z = nearestCopy(mz - pos.z);
    const distance = hypot(x, z);
    const ahead = (x * sin(yaw) + z * Math.cos(yaw)) / max(distance, 1);
    const cost = distance + Math.abs(z) * 0.5; // a run across the view shows more
    if (distance < 15 || ahead < 0.35 || cost > least) continue;
    least = cost;
    best = { x: pos.x + x, z: pos.z + z };
  }
  return best;
}

const vec2 = ([x, z]) => `vec2(${x.toFixed(3)}, ${z.toFixed(3)})`;
export const HILL = /* glsl */ `
  float hill(vec2 p) {
    return 1.9 * sin(p.x * .071) + 1.5 * sin(p.y * .083 + 1.3) + .8 * sin((p.x + p.y) * .17);
  }`;
export const MEADOW = /* glsl */ `
  const vec2 MEADOWS[${MEADOWS.length}] = vec2[${MEADOWS.length}](${MEADOWS.map(vec2).join(', ')});
  float meadow(vec2 p) {
    float edge = 9.;
    for (int i = 0; i < ${MEADOWS.length}; i++) {
      vec2 d = p - MEADOWS[i];
      d -= ${FOREST}. * floor(d / ${FOREST}. + .5);
      edge = min(edge, length((d - vec2(0., ${TOWARD}.)) / vec2(${ACROSS}., ${DEEP}.)));
    }
    return 1. - smoothstep(.65, 1., edge);
  }`;
