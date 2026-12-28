/* The things it hunts. Each kind flies, dodges and arrives in its own way. */
import { Float32BufferAttribute, Group, Mesh, Quaternion, Vector3 } from 'three';
import { cos, damp, exp, max, PI, random, sin } from './math.js';
import * as model from './model.js';
import { hill } from './shaders.js';

const { M } = model;
const UP = new Vector3(0, 1, 0);
const FLOOR = 4.6; // stays above the treetops

/*
 * catch: which part of the griffin grabs it. from: where it can appear.
 * heldSize: how much smaller it folds up once caught.
 * dodges: swerves before the strike. escapes: the chance it slips the first strike.
 * wings: [length, width, sweep in radians, z, material], each mirrored. flap: [speed, size, rest angle].
 */
export const KINDS = {
  beetle: {
    parts: model.beetleParts,
    heldSize: 1,
    colors: [M.BUG, M.BUG, M.SHELL, M.GLD],
    size: 1.25,
    count: 1,
    speed: 4.6,
    catch: 'talons',
    from: ['below', 'below', 'crossing'],
    dodges: 1,
    escapes: 0.15,
    wings: [[0.62, 0.17, 0.35, -0.02, M.W2]],
    flap: [62, 0.75, 0.55],
  },
  moth: {
    parts: model.mothParts,
    heldSize: 0.78,
    colors: [M.MOTH, M.MOTH, M.CRM],
    size: 1.3,
    count: 1,
    speed: 3.6,
    catch: 'beak',
    from: ['above', 'above', 'crossing'],
    dodges: 2,
    escapes: 0.3,
    wings: [
      [0.8, 0.34, -0.42, 0.12, M.W1],
      [0.56, 0.3, 0.75, -0.06, M.MOTH],
    ],
    flap: [26, 0.8, 0.25],
  },
  dragonfly: {
    parts: model.dragonflyParts,
    heldSize: 1.05,
    colors: [M.FLY, M.FLY, M.W2],
    size: 1.35,
    count: 1,
    speed: 6.2,
    catch: 'talons',
    from: ['behind', 'headOn', 'crossing', 'above'],
    dodges: 2,
    escapes: 0.45,
    wings: [
      [0.78, 0.12, -0.12, 0.12, M.FLY],
      [0.7, 0.13, 0.28, -0.02, M.FLY],
    ],
    flap: [70, 0.3, 0.1],
  },
  gnats: {
    parts: model.beetleParts,
    colors: [M.BUG, M.GLD],
    size: 0.62,
    count: 4,
    speed: 4.8,
    catch: 'beak',
    from: ['below', 'above', 'ahead'],
    dodges: 0,
    escapes: 0,
    wings: [[0.7, 0.24, 0.2, 0, M.W2]],
    flap: [66, 0.8, 0.5],
  },
};

/* How far ahead, up and to the side each one starts, and how it moves relative to the griffin. */
const ARRIVALS = {
  below: () => ({ ahead: random(5.5, 7), up: -random(6, 7.5), side: random(-1.5, 1.5) }),
  above: () => ({ ahead: random(4.5, 6), up: random(4, 5.5), side: random(-1.5, 1.5) }),
  ahead: () => ({ ahead: random(7, 9), up: random(-2, 2), side: random(-1, 1) }),
  behind: () => ({ ahead: -9, up: random(0.5, 2.5), side: random(1.4, 2), rush: 15 }),
  headOn: () => ({ ahead: 14, up: random(-1, 1.5), side: random(1.2, 1.8), rush: -13 }),
  crossing: () => ({ ahead: random(6, 8), up: random(-4, 3), side: random(4, 6), across: -4.5 }),
};

export async function createPrey(scene, skin, build) {
  const bodies = {};
  for (const [name, kind] of Object.entries(KINDS)) {
    bodies[name] = name === 'gnats' ? bodies.beetle : await build(kind.parts());
  }
  const wings = {};
  for (const [, , , , material] of Object.values(KINDS).flatMap((kind) => kind.wings)) {
    if (wings[material]) continue;
    const wing = model.bladeGeometry();
    const { count } = wing.attributes.position;
    wing.setAttribute(
      'aMat',
      new Float32BufferAttribute(new Float32Array(count).fill(material), 1),
    );
    wings[material] = wing;
  }

  const list = [];
  const ahead = new Vector3();
  const aside = new Vector3();
  const start = new Vector3();
  const turn = new Quaternion();

  function add(name, position, velocity) {
    const kind = KINDS[name];
    const group = new Group();
    group.scale.setScalar(kind.size);
    group.position.copy(position);
    const body = new Mesh(bodies[name], skin);
    body.frustumCulled = false;
    group.add(body);
    const hinges = [];
    for (const [length, width, sweep, z, material] of kind.wings) {
      for (const side of [1, -1]) {
        const hinge = new Group();
        hinge.position.set(side * 0.06, 0.06, z);
        const wing = new Mesh(wings[material], skin);
        wing.frustumCulled = false;
        wing.scale.set(length, 0.014, width);
        wing.rotation.y = side > 0 ? sweep : PI - sweep;
        hinge.add(wing);
        group.add(hinge);
        hinges.push({ hinge, side });
      }
    }
    scene.add(group);
    const bug = {
      name,
      kind,
      group,
      hinges,
      position: group.position,
      velocity: velocity.clone(),
      rush: new Vector3(),
      dart: new Vector3(),
      seed: random(0, 100),
      dodges: kind.dodges,
      escapes: Math.random() < kind.escapes ? 1 : 0,
      held: false,
      struggle: 1,
      size: 1, // what is drawn of it
      left: 1, // what is left of it
    };
    list.push(bug);
    return bug;
  }

  return {
    list,

    /** Releases one kind (gnats come as a swarm) around a point. */
    release(name, position, velocity) {
      const { count } = KINDS[name];
      for (let i = 0; i < count; i++) {
        start.copy(position);
        if (count > 1) start.add(ahead.set(random(-1.4, 1.4), random(-1, 1), random(-1.4, 1.4)));
        add(name, start, velocity);
      }
    },

    /**
     * Sends one kind in from a random direction. `depth` keeps it from landing between
     * the griffin and the camera; `spread` widens the approach in a wide panel.
     */
    arrive(name, flight, cameraForward, spread) {
      const { from, speed } = KINDS[name];
      const arrival = ARRIVALS[from[Math.floor(Math.random() * from.length)]]();
      ahead.set(sin(flight.yaw), 0, cos(flight.yaw));
      aside.crossVectors(UP, ahead);
      if (aside.dot(cameraForward) < 0) aside.negate(); // the far side
      const position = new Vector3()
        .copy(flight.pos)
        .addScaledVector(ahead, arrival.ahead * spread)
        .addScaledVector(aside, arrival.side);
      position.y = max(hill(position.x, position.z) + FLOOR + 0.2, position.y + arrival.up);
      const velocity = ahead.clone().multiplyScalar(speed);
      if (arrival.across) velocity.addScaledVector(aside, arrival.across);
      const rush = ahead.clone().multiplyScalar(arrival.rush ?? 0);
      const before = list.length;
      this.release(name, position, velocity);
      for (const bug of list.slice(before)) bug.rush.copy(rush);
    },

    /** A sudden change of course. */
    swerve(bug) {
      bug.dodges -= 1;
      bug.velocity.applyAxisAngle(UP, (Math.random() < 0.5 ? 1 : -1) * random(0.5, 1.1));
      bug.dart.set(0, random(-4, 5), 0);
    },

    /** Slips away from a strike. */
    escape(bug, flight) {
      bug.escapes -= 1;
      bug.dart.set(sin(flight.yaw), 0, cos(flight.yaw)).applyAxisAngle(UP, random(-0.9, 0.9));
      bug.dart.multiplyScalar(random(6, 8)).y = random(4.5, 7) * (Math.random() < 0.65 ? 1 : -1);
    },

    remove(bug) {
      scene.remove(bug.group);
      list.splice(list.indexOf(bug), 1);
    },

    update(time, dt, griffin) {
      for (const bug of [...list]) {
        const { position, velocity, kind, seed } = bug;
        const t = time * 3 + seed;
        let struggle = 1;
        if (bug.held) {
          griffin.hold(kind.catch, start, turn);
          position.lerp(start, 1 - exp(-28 * dt));
          bug.group.quaternion.slerp(turn, 1 - exp(-18 * dt));
          // Bites take it from the front, wings first.
          bug.size = damp(bug.size, bug.left, 30, dt);
          bug.group.scale.set(0.5 + 0.5 * bug.size, 0.5 + 0.5 * bug.size, bug.size);
          bug.group.scale.multiplyScalar(kind.size * kind.heldSize);
          bug.struggle = damp(bug.struggle, 0.25, 1.6, dt);
          struggle = bug.struggle;
        } else {
          let pace = 1;
          if (bug.name === 'dragonfly') {
            // hovers, then shoots off on a new heading
            const beat = (t * 0.28) % 1;
            pace = beat < 0.35 ? 1.6 : 0.8;
            if (beat < 0.35 && !bug.shot) velocity.applyAxisAngle(UP, random(-0.7, 0.7));
            bug.shot = beat < 0.35;
          }
          position.addScaledVector(velocity, dt * pace);
          position.addScaledVector(bug.rush, dt).addScaledVector(bug.dart, dt);
          bug.rush.multiplyScalar(exp(-0.9 * dt));
          bug.dart.multiplyScalar(exp(-2.2 * dt));
          if (bug.name === 'moth') {
            position.x += sin(t * 1.9) * dt * 2.2;
            position.y += (sin(t * 2.7) * 2.6 + sin(t * 1.1) * 1.4) * dt;
          } else if (bug.name === 'gnats') {
            position.x += cos(t * 1.6 + seed) * dt * 2.6;
            position.y += sin(t * 1.9 + seed * 2) * dt * 2.2;
            position.z += sin(t * 1.4 + seed * 3) * dt * 2.6;
          } else {
            position.x += cos(t * 1.3) * dt * 1.4;
            position.y += sin(t * 1.7) * dt * 1.6;
          }
          const floor = hill(position.x, position.z) + FLOOR;
          if (position.y < floor) position.y = damp(position.y, floor, 5, dt);
          start.copy(velocity).add(bug.rush).add(bug.dart);
          bug.group.rotation.set(-0.2, Math.atan2(start.x, start.z), sin(t) * 0.3, 'YXZ');
        }
        const [speed, size, rest] = kind.flap;
        const flap = rest + sin(time * speed * (0.4 + 0.6 * struggle) + seed) * size * struggle;
        for (const { hinge, side } of bug.hinges) hinge.rotation.z = side * flap;
      }
    },
  };
}
