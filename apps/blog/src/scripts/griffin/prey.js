/* What it hunts: animals in the meadows, and a few things in the air. */
import { Float32BufferAttribute, Group, Mesh, Quaternion, Vector3 } from 'three';
import { createKnights } from './knights.js';
import { hill, meadowAhead } from './land.js';
import {
  abs,
  atan2,
  clamp,
  cos,
  damp,
  exp,
  hypot,
  max,
  mix,
  PI,
  random,
  sin,
  smooth,
} from './math.js';
import * as model from './model.js';

const { M } = model;
const UP = new Vector3(0, 1, 0);
const STILL = new Vector3();
const FLOOR = 4.6; // fliers stay above the treetops
const PASTURE = 4.5; // how far ground animals stray from the heart of their meadow

/*
 * count: how many keep together. catch: which part of the griffin grabs it.
 * heldSize: how much smaller it folds up once caught. whole: swallowed in one bite.
 * dodges: swerves before the strike. escapes: the chance it slips the first strike.
 * Ground animals have legs: [length, radius, x, y, front z, back z, material]. hop: how high
 * they bound, and stride: how fast their legs go.
 * Fliers have from: where they can appear, flap: [speed, size, rest angle], and
 * wings: [length, width, sweep in radians, z, material], each mirrored.
 */
export const KINDS = {
  sheep: {
    parts: model.sheepParts,
    colors: [M.WOOL, M.WOOL, M.WOOL, M.COAL],
    size: 1.15,
    heldSize: 0.85,
    count: 3,
    speed: 3.6,
    catch: 'talons',
    dodges: 1,
    escapes: 0.15,
    legs: [0.3, 0.05, 0.14, -0.16, 0.22, -0.24, M.COAL],
    hop: 0.14,
    stride: 3.2,
  },
  deer: {
    parts: model.deerParts,
    colors: [M.FAWN, M.FAWN, M.CRM],
    size: 1.15,
    heldSize: 0.8,
    count: 2,
    speed: 5.6,
    catch: 'talons',
    dodges: 2,
    escapes: 0.4,
    legs: [0.56, 0.05, 0.1, -0.1, 0.26, -0.32, M.FAWN],
    hop: 0.42,
    stride: 1.7,
  },
  rabbit: {
    parts: model.rabbitParts,
    colors: [M.FAWN, M.FAWN, M.WOOL],
    size: 1.3,
    heldSize: 1,
    count: 3,
    speed: 4.8,
    catch: 'talons',
    dodges: 2,
    escapes: 0.45,
    legs: [0.12, 0.045, 0.08, -0.1, 0.1, -0.14, M.FAWN],
    hop: 0.45,
    stride: 2.4,
  },
  boar: {
    parts: model.boarParts,
    colors: [M.HIDE, M.HIDE, M.COAL],
    size: 1.2,
    heldSize: 0.85,
    count: 1,
    speed: 4.6,
    catch: 'talons',
    dodges: 1,
    escapes: 0.25,
    legs: [0.24, 0.055, 0.13, -0.16, 0.22, -0.26, M.COAL],
    hop: 0.1,
    stride: 3.6,
  },
  unicorn: {
    parts: model.unicornParts,
    colors: [M.WOOL, M.FAE, M.GLD],
    size: 1.2,
    heldSize: 0.78,
    count: 1,
    speed: 5.4,
    catch: 'talons',
    dodges: 2,
    escapes: 0.4,
    legs: [0.52, 0.055, 0.12, -0.12, 0.26, -0.3, M.WOOL],
    hop: 0.26,
    stride: 2,
  },
  jackalope: {
    parts: () => model.rabbitParts(true),
    colors: [M.FAWN, M.FAWN, M.CRM],
    size: 1.5,
    heldSize: 0.9,
    count: 1,
    speed: 5.2,
    catch: 'talons',
    dodges: 3,
    escapes: 0.6,
    legs: [0.12, 0.045, 0.08, -0.1, 0.1, -0.14, M.FAWN],
    hop: 0.6,
    stride: 2.2,
  },
  faerie: {
    parts: model.faerieParts,
    colors: [M.FAE, M.FAE, M.GLD, M.CRM],
    size: 1.2,
    whole: true,
    count: 3,
    speed: 4.8,
    catch: 'beak',
    from: ['below', 'above', 'ahead'],
    dodges: 1,
    escapes: 0.5,
    wings: [
      [0.52, 0.19, -0.6, -0.06, M.DRAKE],
      [0.38, 0.16, 0.3, -0.08, M.FAE],
    ],
    flap: [40, 0.6, 0.35],
  },
  wyrmling: {
    parts: model.wyrmlingParts,
    colors: [M.DRAKE, M.DRAKE, M.GLD],
    size: 1.35,
    heldSize: 0.85,
    count: 1,
    speed: 6,
    catch: 'talons',
    from: ['behind', 'headOn', 'crossing', 'above'],
    dodges: 2,
    escapes: 0.7,
    wings: [
      [1, 0.15, -0.12, 0.16, M.DRAKE],
      [0.92, 0.16, 0.2, 0.12, M.DRAKE],
      [0.74, 0.17, 0.55, 0.06, M.DRAKE],
      [0.5, 0.16, 0.95, 0, M.DRAKE],
    ],
    flap: [13, 0.7, 0.25],
  },
  goose: {
    parts: model.gooseParts,
    colors: [M.WOOL, M.WOOL, M.CRM],
    size: 1.25,
    heldSize: 0.85,
    count: 3,
    speed: 5.4,
    catch: 'talons',
    from: ['ahead', 'crossing', 'crossing'],
    dodges: 1,
    escapes: 0.3,
    wings: [
      [0.95, 0.13, 0.05, 0.1, M.W1],
      [0.78, 0.14, 0.32, 0.04, M.W1],
      [0.5, 0.15, 0.6, -0.02, M.W1],
    ],
    flap: [11, 0.65, 0.1],
  },
};

/* How far ahead, up and to the side each flier starts, and how it moves relative to the griffin. */
const ARRIVALS = {
  below: () => ({ ahead: random(5.5, 7), up: -random(6, 7.5), side: random(-1.5, 1.5) }),
  above: () => ({ ahead: random(4.5, 6), up: random(4, 5.5), side: random(-1.5, 1.5) }),
  ahead: () => ({ ahead: random(7, 9), up: random(-2, 2), side: random(-1, 1) }),
  behind: () => ({ ahead: -9, up: random(0.5, 2.5), side: random(1.4, 2), rush: 15 }),
  headOn: () => ({ ahead: 14, up: random(-1, 1.5), side: random(1.2, 1.8), rush: -13 }),
  crossing: () => ({ ahead: random(6, 8), up: random(-4, 3), side: random(4, 6), across: -4.5 }),
};

export async function createPrey(scene, skin, build, effects) {
  const bodies = {};
  for (const [name, kind] of Object.entries(KINDS)) bodies[name] = await build(kind.parts());
  const knights = await createKnights(scene, skin, build);

  const wings = {};
  const legs = {};
  for (const kind of Object.values(KINDS)) {
    const legMaterial = kind.legs?.at(-1);
    if (kind.legs) legs[legMaterial] ??= model.legGeometry(legMaterial);
    for (const [, , , , material] of kind.wings ?? []) {
      if (wings[material]) continue;
      const wing = model.bladeGeometry();
      const { count } = wing.attributes.position;
      wing.setAttribute(
        'aMat',
        new Float32BufferAttribute(new Float32Array(count).fill(material), 1),
      );
      wings[material] = wing;
    }
  }

  const list = [];
  const ahead = new Vector3();
  const aside = new Vector3();
  const start = new Vector3();
  const turn = new Quaternion();

  const attach = (parent, geometry) => {
    const part = new Mesh(geometry, skin);
    part.frustumCulled = false;
    parent.add(part);
    return part;
  };
  const hinge = (parent, x, y, z) => {
    const group = new Group();
    group.position.set(x, y, z);
    parent.add(group);
    return group;
  };

  /** A band is whatever arrives together. home: the heart of its meadow, for ground animals. */
  function add(name, position, velocity, band) {
    const kind = KINDS[name];
    const group = new Group();
    group.scale.setScalar(kind.size);
    group.position.copy(position);
    attach(group, bodies[name]);
    const flaps = [];
    const steps = [];
    for (const side of [1, -1]) {
      for (const [length, width, sweep, z, material] of kind.wings ?? []) {
        const joint = hinge(group, side * 0.06, 0.06, z);
        const wing = attach(joint, wings[material]);
        wing.scale.set(length, 0.014, width);
        wing.rotation.y = side > 0 ? sweep : PI - sweep;
        flaps.push({ joint, side });
      }
      if (!kind.legs) continue;
      const [length, radius, x, y, front, back, material] = kind.legs;
      for (const z of [front, back]) {
        const joint = hinge(group, side * x, y, z);
        attach(joint, legs[material]).scale.set(radius, length, radius);
        // Front legs swing together, then back legs: a gallop.
        steps.push({ joint, offset: (z === front ? 0 : 2.5) + side * 0.25 });
      }
    }
    scene.add(group);
    const animal = {
      name,
      kind,
      band,
      group,
      flaps,
      steps,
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
      yaw: random(0, 2 * PI),
      pace: 0, // ground speed
      stride: random(0, PI),
      jink: 0, // seconds left on a sudden change of course
      air: 0, // how high it has leapt, and how fast it is rising
      rise: 0,
    };
    list.push(animal);
    return animal;
  }

  function fly(animal, time, dt) {
    const { position, velocity, name, seed } = animal;
    const t = time * 3 + seed;
    position.addScaledVector(velocity, dt);
    position.addScaledVector(animal.rush, dt).addScaledVector(animal.dart, dt);
    animal.rush.multiplyScalar(exp(-0.9 * dt));
    animal.dart.multiplyScalar(exp(-2.2 * dt));
    if (name === 'faerie') {
      position.x += cos(t * 1.6 + seed) * dt * 2.6;
      position.y += sin(t * 1.9 + seed * 2) * dt * 2.2;
      position.z += sin(t * 1.4 + seed * 3) * dt * 2.6;
      if (Math.random() < dt * 9)
        effects.burst(position, 1, [M.FAE, M.GLD, M.CRM], 0.5, STILL, 0.6);
    } else {
      position.x += cos(t * 1.3) * dt * 1.4;
      position.y += sin(t * 1.7) * dt * 1.6;
    }
    const floor = hill(position.x, position.z) + FLOOR;
    if (position.y < floor) position.y = damp(position.y, floor, 5, dt);
    start.copy(velocity).add(animal.rush).add(animal.dart);
    const lean = name === 'faerie' ? 0.35 : -0.1;
    animal.group.rotation.set(lean, atan2(start.x, start.z), sin(t) * 0.3, 'YXZ');
  }

  /** Grazes, and bolts when the griffin comes for it. */
  function roam(animal, time, dt, s) {
    const { position, velocity, kind, band, seed } = animal;
    const hunted = !band.safe && s.target?.band === band;
    const gap = hypot(s.pos.x - position.x, s.pos.z - position.z);
    const afraid = hunted ? smooth(26, 14, gap) : band.safe && !band.knights.length ? 1 : 0;

    ahead.set(sin(animal.yaw), 0, cos(animal.yaw));
    if (animal.jink > 0) animal.jink -= dt;
    else if (afraid > 0.1) {
      ahead.set(position.x - s.pos.x, 0, position.z - s.pos.z).normalize();
      ahead.applyAxisAngle(UP, 0.7 * sin(time * 1.3 + seed));
    } else ahead.applyAxisAngle(UP, sin(time * 0.7 + seed) * 0.6);
    // Turns back at the edge of its pasture, and keeps clear of the others.
    aside.set(band.home.x - position.x, 0, band.home.z - position.z);
    ahead.addScaledVector(aside, (aside.length() / PASTURE) ** 3 / PASTURE);
    for (const other of list) {
      if (other === animal || other.band !== band || other.held) continue;
      aside.copy(position).sub(other.position).setY(0);
      const near = max(aside.length(), 0.01);
      if (near < 1.8) ahead.addScaledVector(aside, (1.8 - near) / near);
    }
    const bend = atan2(ahead.x, ahead.z) - animal.yaw;
    const most = mix(0.8, 7, afraid) * dt;
    animal.yaw += clamp(atan2(sin(bend), cos(bend)), -most, most);

    const stroll = 0.7 * smooth(0.1, 0.5, sin(time * 0.6 + seed));
    animal.pace = damp(animal.pace, mix(stroll, kind.speed, afraid), 5, dt);
    velocity.set(sin(animal.yaw), 0, cos(animal.yaw)).multiplyScalar(animal.pace);
    position.addScaledVector(velocity, dt).addScaledVector(animal.dart, dt);
    animal.dart.multiplyScalar(exp(-2.6 * dt));
    animal.stride += animal.pace * kind.stride * dt;
    animal.rise -= 15 * dt;
    animal.air = max(0, animal.air + animal.rise * dt);

    const run = smooth(0.3, 3, animal.pace);
    const [length, , , y] = kind.legs;
    const bound = abs(sin(animal.stride)) * kind.hop * mix(0.25, 1, run);
    const ground = hill(position.x, position.z);
    position.y = ground + (length - y) * kind.size + bound + animal.air;
    const uphill = hill(position.x + ahead.x * 0.1, position.z + ahead.z * 0.1);
    const slope = velocity.lengthSq() ? atan2(uphill - ground, 0.1 * max(ahead.length(), 0.1)) : 0;
    const rock = 0.22 * cos(animal.stride) * Math.sign(sin(animal.stride)) * run;
    animal.group.rotation.set(-clamp(slope, -0.4, 0.4) - rock, animal.yaw, 0, 'YXZ');
    const swing = mix(0.35, 0.95, run) * smooth(0, 0.4, animal.pace);
    for (const { joint, offset } of animal.steps)
      joint.rotation.x = swing * sin(animal.stride * 2 + offset);
    effects.shade(position.x, position.z, 0.42 * kind.size);
  }

  function dangle(animal, time, dt, griffin) {
    const { position, group, kind } = animal;
    griffin.hold(kind.catch, start, turn);
    position.lerp(start, 1 - exp(-28 * dt));
    group.quaternion.slerp(turn, 1 - exp(-18 * dt));
    // Bites take it from the front.
    animal.size = damp(animal.size, animal.left, 30, dt);
    group.scale.set(0.5 + 0.5 * animal.size, 0.5 + 0.5 * animal.size, animal.size);
    group.scale.multiplyScalar(kind.size * kind.heldSize);
    animal.struggle = damp(animal.struggle, 0.25, 1.6, dt);
    for (const { joint, offset } of animal.steps)
      joint.rotation.x = animal.struggle * sin(time * 22 + offset);
  }

  return {
    list,
    knights: knights.list,

    /** Releases one kind around a point in the air. */
    release(name, position, velocity) {
      const { count } = KINDS[name];
      const band = { safe: false, knights: [], home: null };
      return Array.from({ length: count }, (_, i) => {
        start.copy(position);
        if (name === 'goose') {
          // half of a V: each a little behind and to the side of the last
          aside.crossVectors(UP, velocity).normalize();
          start.addScaledVector(aside, i * 1.1).addScaledVector(velocity, -i * 0.2);
        } else if (count > 1) {
          start.add(ahead.set(random(-1.6, 1.6), random(-1, 1), random(-1.6, 1.6)));
        }
        return add(name, start, velocity, band);
      });
    },

    /**
     * Sends one kind in: ground animals to a meadow up ahead, fliers from a random direction.
     * Returns false when there is no meadow within reach yet. `cameraForward` keeps
     * fliers from landing between the griffin and the camera; `spread` widens the approach
     * in a wide panel. guards: how many knights watch over ground animals.
     */
    arrive(name, s, cameraForward, spread, guards = 0) {
      const { from, speed, count } = KINDS[name];
      if (!from) {
        const home = meadowAhead(s);
        if (!home) return false;
        const band = { safe: false, knights: [], home };
        const first = random(0, 2 * PI);
        for (let i = 0; i < count; i++) {
          const angle = first + (i / count) * 2 * PI;
          const out = count > 1 ? random(1.2, 2.2) : 0;
          start.set(home.x + sin(angle) * out, 0, home.z + cos(angle) * out);
          add(name, start, STILL, band);
        }
        knights.post(band, guards);
        return true;
      }
      const arrival = ARRIVALS[from[Math.floor(Math.random() * from.length)]]();
      ahead.set(sin(s.yaw), 0, cos(s.yaw));
      aside.crossVectors(UP, ahead);
      if (aside.dot(cameraForward) < 0) aside.negate(); // the far side
      const position = new Vector3()
        .copy(s.pos)
        .addScaledVector(ahead, arrival.ahead * spread)
        .addScaledVector(aside, arrival.side);
      position.y = max(hill(position.x, position.z) + FLOOR + 0.2, position.y + arrival.up);
      const velocity = ahead.clone().multiplyScalar(speed);
      if (arrival.across) velocity.addScaledVector(aside, arrival.across);
      const rush = ahead.clone().multiplyScalar(arrival.rush ?? 0);
      for (const animal of this.release(name, position, velocity)) animal.rush.copy(rush);
      return true;
    },

    /** The nearest knight on guard over an animal, or null. */
    defender: ({ band, position }) => knights.nearest(band, position),

    /** Its knights drive the griffin off. */
    repel: (band) => knights.strike(band),

    /** The hunt for this band is over, for good or ill. */
    spare(band) {
      band.safe = true;
    },

    /** A sudden change of course. */
    swerve(animal) {
      animal.dodges -= 1;
      const angle = (Math.random() < 0.5 ? 1 : -1) * random(0.5, 1.1);
      if (animal.kind.legs) {
        animal.yaw += angle * 1.6;
        animal.jink = 0.45;
        return;
      }
      animal.velocity.applyAxisAngle(UP, angle);
      animal.dart.set(0, random(-4, 5), 0);
    },

    /** Slips away from a strike: a leap aside, a puff of flame, or a blink of faerie magic. */
    escape(animal, s) {
      const { name, kind, position, dart } = animal;
      animal.escapes -= 1;
      dart.set(sin(s.yaw), 0, cos(s.yaw));
      if (kind.legs) {
        dart.applyAxisAngle(UP, (Math.random() < 0.5 ? 1 : -1) * random(1, 1.5)).multiplyScalar(8);
        animal.yaw = atan2(dart.x, dart.z);
        animal.jink = 0.5;
        animal.rise = 5;
        return;
      }
      if (name === 'faerie') {
        effects.burst(position, 9, kind.colors, 2.4, STILL, 0.7);
        position.addScaledVector(dart, random(2.5, 4)).y += random(1.2, 2.2);
        effects.burst(position, 9, kind.colors, 2.4, STILL, 0.7);
        dart.set(0, 0, 0);
        return;
      }
      if (name === 'wyrmling') {
        start.copy(s.pos).sub(position).normalize().multiplyScalar(11).add(s.velocity);
        effects.burst(position, 16, [M.CLOTH, M.GLD, M.GLD], 2.2, start, 1.1);
      }
      dart.applyAxisAngle(UP, random(-0.9, 0.9));
      dart.multiplyScalar(random(6, 8)).y = random(4.5, 7) * (Math.random() < 0.65 ? 1 : -1);
    },

    remove(animal) {
      scene.remove(animal.group);
      list.splice(list.indexOf(animal), 1);
    },

    /** s: the flight state. */
    update(dt, s, griffin) {
      for (const animal of [...list]) {
        const { kind, seed } = animal;
        if (animal.held) dangle(animal, s.time, dt, griffin);
        else if (kind.legs) roam(animal, s.time, dt, s);
        else fly(animal, s.time, dt);
        if (!kind.wings) continue;
        const { struggle } = animal;
        const [speed, size, rest] = kind.flap;
        const flap = rest + sin(s.time * speed * (0.4 + 0.6 * struggle) + seed) * size * struggle;
        for (const { joint, side } of animal.flaps) joint.rotation.z = side * flap;
      }
      knights.update(dt, s, effects);
    },
  };
}
