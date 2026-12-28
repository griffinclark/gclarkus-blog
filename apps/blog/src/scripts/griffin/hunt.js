/*
 * A pixel-art griffin hunting over a moonlit forest, drawn with three.js.
 * The panel around it (../griffin-panel.ts) decides whether to load this at all.
 */
import {
  Camera,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix3,
  Mesh,
  NearestFilter,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { createEffects } from './effects.js';
import { createFlight } from './flight.js';
import { FOREST, hill, meadow } from './land.js';
import {
  clamp,
  cos,
  damp,
  exp,
  hypot,
  max,
  min,
  mix,
  PI,
  radians,
  random,
  sin,
  smooth,
} from './math.js';
import { hex, LAND, mesh, MOON as MOON_RAMP, RAMPS } from './model.js';
import { createPrey } from './prey.js';
import { createGriffin } from './rig.js';
import * as shaders from './shaders.js';
import { createWheelZoom } from './wheel.js';

const FRAME = 1 / 34; // draws at 30 frames a second, which suits the look and saves battery
const MAX_PREY = 9;
const PINES = 2600;
const FEW_PINES = 1500; // enough for a short panel
const PHONE = 640; // matches GriffinPanel.astro
const FOV = 40;
const WIDEST = 0.9; // tangent of half the widest view, before the edges start to stretch
const MOON = { x: 0.1, y: 0.155, radius: 0.1115 };

/** CSS pixels per drawn pixel, rounded so each covers whole device pixels. */
function pixelSize(width, height) {
  const size = height < 420 ? 2.5 : width > 1000 ? 5 : 4;
  const ratio = window.devicePixelRatio || 1;
  return Math.max(1, Math.round(size * ratio)) / ratio;
}

function rampTexture(rows) {
  const width = rows[0].split(' ').length;
  const data = new Uint8Array(width * rows.length * 4);
  rows.forEach((row, y) =>
    row.split(' ').forEach((color, x) => data.set([...hex(color), 255], (y * width + x) * 4)),
  );
  const texture = new DataTexture(data, width, rows.length);
  texture.needsUpdate = true;
  return texture;
}

function pineGeometry(count) {
  const positions = [];
  const tones = [];
  const SIDES = 7;
  [
    [0.62, 0, 1.5],
    [0.48, 0.85, 1.35],
    [0.33, 1.6, 1.35],
  ].forEach(([radius, y, height], tier) => {
    for (let i = 0; i < SIDES; i++) {
      const a = (i / SIDES) * 2 * PI;
      const b = ((i + 1) / SIDES) * 2 * PI;
      const lit = 0.5 + 0.5 * cos((a + b) / 2 - 2.2);
      positions.push(
        cos(a) * radius,
        y,
        sin(a) * radius,
        0,
        y + height,
        0,
        cos(b) * radius,
        y,
        sin(b) * radius,
      );
      const low = lit * 0.9 + tier * 0.4;
      tones.push(low, 1.2 + lit * 2.6 + tier * 0.7, low);
    }
  });
  const trees = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const bush = i % 14 === 5; // the only thing that grows in the meadows
    const size = bush ? random(0.12, 0.24) : random(0.75, 1.55) * (i % 9 ? 1 : 1.35);
    let x, z;
    do {
      x = random(0, FOREST);
      z = random(0, FOREST);
    } while (bush ? meadow(x, z) < 0.5 : meadow(x, z) > 0);
    trees.set([x, z, size, random(0, 2 * PI)], i * 4);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aTone', new Float32BufferAttribute(tones, 1));
  geometry.setAttribute('aTree', new InstancedBufferAttribute(trees, 4));
  geometry.instanceCount = count;
  return geometry;
}

/**
 * Builds the scene inside `container` and resolves when it is ready to play.
 * Building yields between parts, so the page stays responsive on slow phones.
 *
 * @param {HTMLElement} container
 * @param {object} [options]
 * @param {(caught: number) => void} [options.onCatch]
 * @param {() => void} [options.onLost] The browser took the graphics context away.
 * @param {AbortSignal} [options.signal] Abandons the build.
 */
export async function createHunt(
  container,
  { onCatch = () => {}, onLost = () => {}, signal } = {},
) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'low-power',
  });
  renderer.setPixelRatio(1);
  renderer.autoClear = false;
  const listening = new AbortController();
  const events = { signal: listening.signal };
  const observers = [];
  let frame = 0;

  function destroy() {
    cancelAnimationFrame(frame);
    listening.abort();
    observers.forEach((observer) => observer.disconnect());
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }
  const pause = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    signal?.throwIfAborted();
  };
  const build = async (parts) => {
    const geometry = mesh(parts);
    await pause();
    return geometry;
  };

  try {
    const scene = new Scene();
    const camera = new PerspectiveCamera(FOV, 1, 0.5, 150);
    const shared = {
      uPalette: { value: rampTexture(Object.values(RAMPS)) },
      uLand: { value: rampTexture(LAND) },
      uMoonRamp: { value: rampTexture(MOON_RAMP) },
      uMoon: { value: new Vector3() },
      uEye: { value: camera.position },
      uCenter: { value: new Vector3() },
      uTime: { value: 0 },
    };
    const material = (shader, uniforms = {}, options = {}) =>
      new ShaderMaterial({
        glslVersion: GLSL3,
        uniforms: { ...shared, ...uniforms },
        ...shader,
        ...options,
      });
    const add = (geometry, surface, order = 0) => {
      const object = new Mesh(geometry, surface);
      object.frustumCulled = false;
      object.renderOrder = order;
      scene.add(object);
      return object;
    };

    const flat = { depthTest: false, depthWrite: false };
    const lens = {
      uTan: { value: new Vector2() },
      uCamera: { value: new Matrix3() },
      uMoonDirection: { value: new Vector3() },
      uMoonRadius: { value: MOON.radius },
    };
    add(new PlaneGeometry(2, 2), material(shaders.sky, lens, flat), -1);
    add(new PlaneGeometry(122, 122, 61, 61).rotateX(-PI / 2), material(shaders.ground));
    const pines = pineGeometry(PINES);
    add(pines, material(shaders.pines, {}, { side: DoubleSide }));

    const griffin = await createGriffin(
      scene,
      material(shaders.creature, { uId: { value: 1 } }),
      build,
    );
    const effects = createEffects(
      scene,
      material(shaders.creature, { uId: { value: 0 } }),
      material(shaders.shadow),
    );
    const prey = await createPrey(
      scene,
      material(shaders.creature, { uId: { value: 2 } }),
      build,
      effects,
    );
    const view = { forward: new Vector3(0, 0, -1), spread: 1 };
    const flight = createFlight({ griffin, prey, effects, view, onCatch });
    const s = flight.state;

    let playing = false;

    /* Camera: faces the moon, sways a little, and widens to hold hunter and prey. */
    const focus = new Vector3();
    const aim = new Vector3();
    const lead = new Vector3();
    const right = new Vector3();
    const above = new Vector3();
    // zoom: below 1 in a wide header, which narrows the lens and moves the camera back.
    const shot = { yaw: 0, pitch: 0.1, wide: 1, distance: 10, lift: 0, zoom: 1, ready: false };
    const wheel = createWheelZoom();
    let pulled = 1; // follows wheel.distance: below 1 is closer than usual
    const dip = () => 0.075 * (1 - shot.zoom); // keeps the treetops in a narrow view
    /** Who shares the picture with the griffin. */
    const watched = () => s.foe ?? (s.target?.held ? null : s.target);
    function film(dt) {
      const tan = Math.tan(radians(camera.fov / 2));
      const fit = max(4.6 / (2 * tan * camera.aspect), 3.9 / (2 * tan));
      let gap = 0;
      lead.set(0, 0, 0);
      const subject = watched();
      const { tumbling } = flight;
      const below = subject && !tumbling && (subject === s.foe || Boolean(subject.kind.legs));
      if (subject) {
        lead.copy(subject.position).sub(s.pos);
        right.setFromMatrixColumn(camera.matrixWorld, 0);
        above.setFromMatrixColumn(camera.matrixWorld, 1);
        let x = right.dot(lead);
        let y = above.dot(lead);
        gap = hypot(x / max(1, camera.aspect / 1.5), y); // a wide header has room to spare sideways
        const half = tan * shot.distance;
        x = clamp(x * 0.5, -0.52 * half * camera.aspect, 0.52 * half * camera.aspect);
        y = clamp(y * 0.5, (below ? -0.62 : tumbling ? -0.25 : -0.5) * half, 0.5 * half);
        lead.copy(right).multiplyScalar(x).addScaledVector(above, y);
      }
      const near = s.mode === 'eat' ? 0.9 : 1; // leans in for the meal
      const widen = below ? clamp((gap - 1.8) * 0.18, 0, 0.75) : clamp((gap - 2.5) * 0.1, 0, 0.6);
      const room = tumbling ? 1.4 : near + widen;
      shot.wide = damp(shot.wide, room, room > shot.wide ? 4 : 1.8, dt);
      pulled = playing ? damp(pulled, wheel.distance, 10, dt) : wheel.distance;
      shot.distance = fit * shot.wide * pulled;
      shot.yaw = damp(shot.yaw, 0.13 * sin(s.time * 0.21) - 0.02 * s.side, 1.2, dt);
      const tilt = s.mode === 'chase' || s.mode === 'strike' ? 0.16 - 0.1 * clamp(s.pitch) : 0.06;
      // Looks down into a meadow, over the trees around it.
      const low = smooth(9, 3, s.pos.y - hill(s.pos.x, s.pos.z));
      shot.pitch = damp(shot.pitch, mix(tilt * shot.zoom + dip(), 0.36, low), 2.2, dt);
      aim.copy(s.pos).add(lead);
      aim.y += 0.25 - shot.lift * 2 * tan * shot.distance;
      if (shot.ready) {
        // hang back through a loop, so the circle shows
        const keep = tumbling ? 0.35 : 1;
        focus.x += s.velocity.x * dt;
        focus.y += s.velocity.y * dt * keep;
        focus.z += s.velocity.z * dt;
        focus.lerp(aim, 1 - exp(-dt * (tumbling ? 2 : below ? 5 : 3.4)));
      } else focus.copy(aim);
      shot.ready = true;
      const jolt = s.shake * s.shake * 0.22;
      camera.position
        .set(sin(shot.yaw) * cos(shot.pitch), sin(shot.pitch), cos(shot.yaw) * cos(shot.pitch))
        .multiplyScalar(shot.distance / pulled)
        .add(focus);
      clearTrees(low);
      // The wheel moves the camera along its line of sight, so the view of the griffin holds.
      camera.position.sub(focus).multiplyScalar(pulled).add(focus);
      if (pulled > 1) clearTrees(low);
      camera.lookAt(focus.x + random(-jolt, jolt), focus.y + random(-jolt, jolt), focus.z);
      camera.updateMatrixWorld();
      camera.getWorldDirection(view.forward);
      view.spread = mix(1, 1.45, smooth(0.8, 1.6, camera.aspect)) * max(1, pulled);
    }
    function clearTrees(low) {
      const floor = hill(camera.position.x, camera.position.z) + mix(4.6, 7, low);
      camera.position.y = max(camera.position.y, floor);
    }

    const pointer = { x: 0, y: 0, left: 0 };
    const gaze = new Vector3();
    const underPointer = (depth) =>
      gaze
        .set(pointer.x, pointer.y, 0.5)
        .unproject(camera)
        .sub(camera.position)
        .normalize()
        .multiplyScalar(depth)
        .add(camera.position);

    function step(seconds) {
      const dt = flight.step(seconds);
      let look = null;
      if (watched()) look = watched().position;
      else if (pointer.left > 0) look = underPointer(shot.distance * 0.55);
      pointer.left -= dt;
      griffin.pose(s, look, dt);
      effects.clearShade();
      const height = s.pos.y - hill(s.pos.x, s.pos.z);
      if (meadow(s.pos.x, s.pos.z) > 0.2) effects.shade(s.pos.x, s.pos.z, smooth(9, 2, height));
      prey.update(dt, s, griffin);
      for (const animal of [...prey.list]) {
        if (animal.held || animal.position.distanceTo(s.pos) < 62) continue;
        prey.remove(animal);
        flight.lost(animal);
      }
      effects.update(dt, s, flight.forward);
      film(dt);
    }

    /* Output: draw small, ink the outlines, and let CSS scale it up. */
    const target = new WebGLRenderTarget(4, 4, { count: 2 });
    for (const texture of target.textures) texture.minFilter = texture.magFilter = NearestFilter;
    const page = new Scene();
    const cover = { uColor: { value: target.textures[0] }, uDepth: { value: target.textures[1] } };
    const outline = new Mesh(new PlaneGeometry(2, 2), material(shaders.outline, cover, flat));
    outline.frustumCulled = false;
    page.add(outline);
    const screen = new Camera();

    function resize() {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (!width || !height) return;
      pines.instanceCount = height < 420 ? FEW_PINES : PINES;
      const size = pixelSize(width, height);
      const columns = Math.ceil(width / size);
      const rows = Math.ceil(height / size);
      renderer.setSize(columns, rows, false);
      target.setSize(columns, rows);
      canvas.style.width = `${columns * size}px`;
      canvas.style.height = `${rows * size}px`;
      camera.aspect = columns / rows;
      shot.lift = width <= PHONE ? 18 / height : 0; // clears the buttons at the bottom
      const tan = Math.tan(radians(FOV / 2));
      shot.zoom = min(1, WIDEST / (tan * camera.aspect));
      camera.fov = 2 * Math.atan(tan * shot.zoom) * (180 / PI);
      lens.uMoonDirection.value.set(MOON.x, MOON.y * shot.zoom - dip(), -1).normalize();
      lens.uMoonRadius.value = MOON.radius * shot.zoom;
      camera.updateProjectionMatrix();
    }
    function draw() {
      const tan = Math.tan(radians(camera.fov / 2));
      lens.uTan.value.set(tan * camera.aspect, tan);
      lens.uCamera.value.setFromMatrix4(camera.matrixWorld);
      shared.uCenter.value.copy(s.pos);
      shared.uTime.value = s.time;
      shared.uMoon.value
        .copy(lens.uMoonDirection.value)
        .negate()
        .add(gaze.set(0.5, 0.9, -0.6))
        .normalize()
        .transformDirection(camera.matrixWorldInverse);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(page, screen);
    }

    /* Plays only while wanted, on screen and in the front tab. */
    let onScreen = true;
    let last = 0;
    function tick(now) {
      frame = requestAnimationFrame(tick);
      const elapsed = (now - last) / 1000;
      if (elapsed < FRAME) return;
      last = now;
      const steps = clamp(Math.round(elapsed * 60), 1, 4);
      for (let i = 0; i < steps; i++) step(min(elapsed, 0.1) / steps);
      draw();
    }
    function sync() {
      const run = playing && onScreen && !document.hidden;
      if (run && !frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      } else if (!run && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    }

    const track = (event) => {
      const box = canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - box.left) / box.width) * 2 - 1;
      pointer.y = 1 - ((event.clientY - box.top) / box.height) * 2;
    };
    canvas.addEventListener(
      'pointermove',
      (event) => {
        track(event);
        pointer.left = 1.5;
      },
      events,
    );
    canvas.addEventListener(
      'click',
      (event) => {
        if (!playing || prey.list.filter(({ band }) => !band.safe).length >= MAX_PREY) return;
        track(event);
        flight.release(underPointer(shot.distance * 1.02));
      },
      events,
    );
    canvas.addEventListener(
      'wheel',
      (event) => {
        if (!wheel.turn(event)) return;
        event.preventDefault();
        if (playing) return;
        film(0);
        draw();
      },
      { ...events, passive: false },
    );
    canvas.addEventListener(
      'webglcontextlost',
      () => {
        if (!listening.signal.aborted) onLost();
      },
      events,
    );
    document.addEventListener('visibilitychange', sync, events);

    resize();
    for (let i = 0; i < 90; i++) step(1 / 60); // settle the tail and the camera
    await pause();
    renderer.setRenderTarget(target); // shaders compile differently for a target and the screen
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    await renderer.compileAsync(page, screen);
    signal?.throwIfAborted();
    draw();
    container.append(canvas);
    observers.push(
      // The panel changes shape between pages, so frame the shot again before drawing.
      new ResizeObserver(() => {
        resize();
        shot.ready = false;
        film(0);
        draw();
      }),
      new IntersectionObserver((entries) => {
        onScreen = entries.at(-1).isIntersecting;
        sync();
      }),
    );
    observers.forEach((observer) => observer.observe(container));

    return {
      play() {
        playing = true;
        sync();
      },
      pause() {
        playing = false;
        sync();
      },
      destroy,
      // For tests, and for rendering the still images by hand.
      step,
      draw,
      camera,
      canvas,
      state: s,
      prey,
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
