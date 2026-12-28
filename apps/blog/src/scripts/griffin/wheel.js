/* Turns the scroll wheel into a camera distance, without trapping someone scrolling the page. */
import { abs, clamp, exp } from './math.js';

const CLOSEST = 0.45;
const FARTHEST = 2.2;
const SPEED = 0.0015; // one click of a mouse wheel is about 100 pixels, or 15%
const LINE = 33; // pixels in a line, for browsers that count in lines
const PAUSE_MS = 200; // a longer gap starts a new scroll

export function createWheelZoom() {
  let distance = 1;
  let latest = -Infinity; // when the wheel last moved the camera, or tried to in the same scroll

  return {
    /** The camera's distance, as a share of where it would otherwise be. */
    get distance() {
      return distance;
    },

    /** Returns true when the scroll was used here, so the page should stay still. */
    turn({ deltaX, deltaY, deltaMode, ctrlKey, cancelable, timeStamp }) {
      // Ctrl and the wheel, or a pinch, zooms the whole page.
      if (!cancelable || ctrlKey || abs(deltaY) <= abs(deltaX)) return false;
      const pixels = deltaMode ? deltaY * LINE : deltaY;
      const next = clamp(distance * exp(pixels * SPEED), CLOSEST, FARTHEST);
      // At the limit the page scrolls, but only from the next scroll, so a long one can't leak.
      if (next === distance && timeStamp - latest > PAUSE_MS) return false;
      distance = next;
      latest = timeStamp;
      return true;
    },
  };
}
