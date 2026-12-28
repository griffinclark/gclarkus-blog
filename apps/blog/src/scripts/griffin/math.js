export const { abs, atan2, cos, exp, floor, hypot, max, min, PI, sin, sqrt } = Math;
export const clamp = (x, low = 0, high = 1) => min(high, max(low, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Moves a toward b at a rate that does not depend on the frame rate. */
export const damp = (a, b, rate, dt) => mix(a, b, 1 - exp(-rate * dt));
export const radians = (degrees) => (degrees * PI) / 180;
export const random = (low, high) => low + Math.random() * (high - low);
