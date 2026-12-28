/*
 * What the griffin decides to do. Each mode sets a goal (speed, wing beat, pose) and a
 * direction to steer in; step() eases the griffin toward it.
 */
import { Vector3 } from 'three';
import { hill, meadow } from './land.js';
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
import { M } from './model.js';

const TURN = 2 * PI;
const chance = (odds) => Math.random() < odds;

/*
 * Seconds after the catch. hold: when the talons start raising it to the beak
 * (0 when the beak already has it). bites: when each one lands.
 */
const MEALS = {
  talons: { hold: 0.75, bites: [1.25, 1.65, 2] },
  beak: { hold: 0, bites: [0.75, 1.1] },
};

const BRAKES = { strike: 5, shooed: 6 }; // how fast it changes speed

/** Deals items in random order, all of them before any repeats. */
function deck(...items) {
  let left = [];
  return () => {
    if (!left.length) left = items.map((item) => [Math.random(), item]).sort((a, b) => a[0] - b[0]);
    return left.pop()[1];
  };
}

export function createFlight({ griffin, prey, effects, view, onCatch }) {
  const nextPrey = deck(
    ...['sheep', 'deer', 'rabbit', 'boar', 'sheep', 'unicorn', 'jackalope'],
    ...['faerie', 'faerie', 'wyrmling', 'goose'],
  );
  const nextFlier = deck('faerie', 'goose', 'wyrmling');
  const nextGuard = deck(0, 1, 0, 2, 0); // knights watching over the ground animals
  const nextStunt = deck('roll', 'loop', 'hover', 'doubleRoll', 'reverse', 'roll', 'loop');

  const s = {
    mode: 'cruise',
    t: 0,
    time: 0,
    pos: new Vector3(0, 13, 0),
    velocity: new Vector3(),
    yaw: 2,
    pitch: 0,
    roll: 0,
    yawRate: 0,
    speed: 7,
    phase: 0,
    amp: 0.6,
    rate: 1,
    tuck: 0,
    flare: 0,
    reach: 0,
    tread: 0, // paddles the air with all four legs
    clench: 0, // talons balled up around nothing
    jaw: 0,
    scan: 0,
    hold: 0, // talons closed around something
    raise: 0, // from under the chest up to the beak
    bow: 0,
    worry: 0, // shakes its head
    spin: 0,
    orbit: 0,
    turning: null, // a roll around the direction of flight
    looped: 0,
    side: 1,
    bearing: 1.75,
    height: 13.5,
    wait: 2.2,
    stunts: 0,
    target: null,
    // What it will find next. It always starts with something on the ground.
    coming: { name: chance(0.5) ? 'sheep' : 'deer', guards: chance(0.4) ? 1 : 0 },
    foe: null, // the knight driving it off
    struck: false, // whether the blow has landed yet
    blind: 0,
    chased: 0,
    bites: 0,
    meal: 'beak',
    freeze: 0,
    shake: 0,
    caught: 0,
  };
  const want = new Vector3();
  const forward = new Vector3();
  const grip = new Vector3();
  const aim = new Vector3();
  const goal = {};

  const heading = (out, yaw, pitch) =>
    out.set(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
  const enter = (mode) => {
    s.mode = mode;
    s.t = 0;
    s.bites = 0;
  };
  const spin = (turns, duration) => {
    s.turning = { start: 0, end: turns * TURN, duration, t: 0 };
  };
  const nearest = () => {
    let best = null;
    let distance = Infinity;
    for (const animal of prey.list) {
      const gap = animal.position.distanceTo(s.pos);
      if (!animal.held && !animal.band.safe && gap < distance) [best, distance] = [animal, gap];
    }
    return best;
  };
  /** The lowest it can fly: above the treetops, or just over the grass in a meadow. */
  const floor = (x, z) => hill(x, z) + mix(4.4, 1.15, meadow(x, z));

  /** Picks a fresh course, so no two passes look alike. */
  function resumeCruise() {
    if (chance(0.7)) s.side *= -1;
    s.bearing = random(1, 1.95);
    s.height = random(12, 15);
    s.wait = random(0.9, 2.4);
    s.stunts = [0, 1, 1, 2][Math.floor(random(0, 4))];
    enter('cruise');
  }

  function stunt(name) {
    if (name === 'roll') spin(chance(0.5) ? 1 : -1, 1.1);
    else if (name === 'doubleRoll') spin(chance(0.5) ? 2 : -2, 1.9);
    else enter(name);
  }

  const crumbs = (animal, count, power) =>
    effects.burst(animal.position, count, animal.kind.colors, power, s.velocity, 0.62);

  function swallow(animal) {
    crumbs(animal, 6, 1.5);
    prey.remove(animal);
    s.caught += 1;
    onCatch(s.caught);
  }

  function grab(animal) {
    if (animal.kind.whole) {
      swallow(animal); // snapped up, then on to the next
      s.target = nearest();
      s.chased = 0;
      if (s.target) enter('chase');
      else resumeCruise();
      return;
    }
    animal.held = true;
    prey.spare(animal.band); // one is enough: the rest get away
    crumbs(animal, 5, 2.4);
    s.freeze = 0.08;
    s.shake = 0.7;
    s.side = sin(s.yaw) < 0 ? -1 : 1;
    enter('eat');
  }

  function flee(knight) {
    s.foe = knight;
    s.struck = false;
    prey.repel(knight.band);
    enter('shooed');
  }

  const modes = {
    // Long S-curves across the moon.
    cruise() {
      const yaw = s.side * s.bearing + 0.35 * sin(s.time * 0.5);
      const ground = hill(s.pos.x, s.pos.z);
      heading(want, yaw, 0).y = clamp((ground + s.height - s.pos.y) * 0.14, -0.4, 0.4);
      goal.amp = mix(0.16, 0.62, smooth(-0.35, 0.35, sin(s.time * 0.85)));
      goal.turn = 0.85;
      s.target = nearest();
      if (!s.target && s.t > s.wait && !s.turning) {
        if (s.stunts > 0) {
          s.stunts -= 1;
          s.wait = s.t + random(1.2, 2.2);
          stunt(nextStunt());
          return;
        }
        s.coming ??= { name: nextPrey(), guards: nextGuard() };
        const { name, guards } = s.coming;
        if (prey.arrive(name, s, view.forward, view.spread, guards)) s.coming = null;
        else s.wait = s.t + 0.3; // no meadow in reach yet
        s.target = nearest();
      }
      if (s.target) {
        s.wait = random(0.45, 0.95);
        enter('spot');
      }
    },

    // Glides with its head locked on.
    spot() {
      aim.copy(s.target.position).sub(s.pos);
      const behind = aim.dot(forward) < 0;
      if (behind) heading(want, s.yaw, 0);
      else want.set(aim.x, clamp(aim.y, -0.5, 0.8), aim.z);
      goal.amp = 0.12;
      goal.clench = 0.5 - 0.5 * cos(s.t * 12); // flexes its talons
      if (s.t < s.wait) return;
      s.chased = 0;
      enter('chase');
      if (aim.y < -5 && chance(0.4)) spin(chance(0.5) ? 1 : -1, 0.9); // corkscrews down
    },

    chase(dt) {
      const animal = s.target;
      const beak = animal.kind.catch === 'beak';
      griffin[animal.kind.catch](grip);
      aim.copy(animal.position).addScaledVector(animal.velocity, 0.12).sub(grip);
      const distance = max(aim.length(), 0.01);
      const flat = hypot(aim.x, aim.z);
      const grounded = Boolean(animal.kind.legs);
      if (grounded) aim.y += max(0, flat - 11) * 0.55; // stays high, then stoops
      const down = clamp((-aim.y / distance) * 1.6);
      s.chased += dt;
      s.blind -= dt;
      if (s.blind > 0) heading(want, s.yaw, clamp(s.pitch, -0.4, 0.4));
      else want.copy(aim);
      goal.speed = mix(10.5, 17, down);
      goal.tuck = mix(0.2, 1, down) * smooth(0, 0.35, s.t);
      goal.amp = mix(0.8, 0, down);
      goal.rate = 1.9;
      goal.turn = 3.4;
      goal.dive = 3.2;
      if (s.blind > 0) return;
      const knight = prey.defender(animal);
      if (knight && distance < 5) return flee(knight);
      const behind = aim.dot(forward) / distance < -0.45;
      if (behind && s.t > 0.2 && s.chased < 5 && distance > 4) return enter('reverse');
      if (distance < 7.5 && animal.dodges > 0 && s.chased < 6) {
        prey.swerve(animal);
        if (!s.turning && chance(0.45)) spin(chance(0.5) ? 1 : -1, 0.85);
      }
      if (distance < (beak ? 3.6 : 5)) enter('strike');
    },

    strike(dt) {
      const animal = s.target;
      const beak = animal.kind.catch === 'beak';
      griffin[animal.kind.catch](grip);
      aim.copy(animal.position).addScaledVector(animal.velocity, 0.12).sub(grip);
      want.copy(aim);
      const distance = aim.length();
      s.chased += dt;
      goal.speed = beak ? 10.5 : 9.5;
      goal.amp = beak ? 0.5 : 0.25;
      goal.flare = beak ? 0 : smooth(0, 0.22, s.t);
      goal.reach = beak ? 0 : 1;
      goal.jaw = 1;
      goal.turn = goal.dive = 6;
      if (animal.escapes > 0 && distance < 2.2) {
        prey.escape(animal, s);
        s.blind = 0.35;
        return enter('chase');
      }
      if (s.t > 0.18) animal.position.lerp(grip, 1 - exp(-dt * 14 * s.t));
      if (distance < 0.5 || s.t > 0.95) grab(animal);
    },

    // Carries its catch, turns toward the viewer, and eats it in a few bites.
    eat() {
      const animal = s.target;
      const { hold, bites } = MEALS[animal?.kind.catch ?? s.meal];
      const talons = hold > 0;
      if (animal) s.meal = animal.kind.catch;
      const climb = smooth(9, 5, s.pos.y - hill(s.pos.x, s.pos.z)); // up out of a meadow
      heading(want, s.side * 1.2, mix(0.2, 0.7, climb));
      goal.speed = mix(6.5, 8, climb);
      goal.amp = 0.42;
      goal.rate = 1.25;
      goal.turn = 2.4;
      goal.dive = 2;
      goal.hold = animal && talons ? 1 : 0;
      goal.raise = talons && s.t > hold ? 1 : 0;
      goal.bow = animal && s.t > hold ? (talons ? 1 : 0.35) : 0;
      goal.worry = !talons && s.t > 0.12 && s.t < 0.5 ? 1 : 0;

      const next = bites.find((bite) => bite > s.t);
      const last = bites.at(-1);
      if (animal) goal.jaw = next - s.t < 0.2 ? 1 : talons ? 0 : 0.35;
      const taken = bites.filter((bite) => bite <= s.t).length;
      if (animal && taken > s.bites) {
        s.bites = taken;
        animal.left = 1 - taken / bites.length;
        if (s.t < last) crumbs(animal, 5, 1.3);
        else {
          swallow(animal);
          s.target = null;
        }
      }
      if (s.t < last + 0.45) return;
      resumeCruise();
      if (chance(0.4)) spin(chance(0.5) ? 1 : -1, 1.1); // victory roll
    },

    // A knight drives it off: it rears back, loses a few feathers and flaps away squawking.
    shooed() {
      const { position } = s.foe;
      aim.copy(s.pos).sub(position).setY(0).normalize();
      const rearing = s.t < 0.55;
      if (rearing) heading(want, s.yaw, 0.35);
      else want.set(aim.x, s.t < 1.6 ? 0.9 : 0.4, aim.z);
      goal.speed = rearing ? -3.5 : 9;
      goal.flare = rearing ? 1 : 0;
      goal.reach = rearing ? 0.8 : 0;
      goal.tread = s.t < 1.3 ? 1 : 0; // swipes at the knight, then scrambles away
      goal.amp = 0.95;
      goal.rate = 2.5;
      goal.turn = 4.2;
      goal.dive = 5;
      goal.jaw = s.t < 1.9 && sin(s.t * 15) > -0.4 ? 1 : 0;
      goal.worry = s.t > 0.2 && s.t < 0.9 ? 1 : 0;
      if (!s.struck && s.t > 0.16) {
        s.struck = true;
        aim.copy(s.pos).lerp(position, 0.4);
        effects.burst(aim, 14, [M.W1, M.W2, M.W3, M.CRM], 3.4, s.velocity, 0.95);
        s.freeze = 0.07;
        s.shake = 0.9;
      }
      if (s.t < 2.3) return;
      prey.spare(s.foe.band);
      s.foe = s.target = null;
      resumeCruise();
    },

    // All the way over, back to where it started.
    loop(dt) {
      fly(dt, TURN / 2.1);
      goal.speed = 8.5;
      goal.amp = s.looped < PI ? 0.75 : 0.1;
      goal.rate = 1.8;
      goal.tuck = s.looped < PI ? 0 : 0.45;
      if (s.looped < TURN) return;
      s.looped = 0;
      s.pitch -= TURN;
      enter('cruise');
    },

    // Half a loop, then half a roll: ends up level, facing the other way.
    reverse(dt) {
      fly(dt, PI / 0.85);
      goal.speed = 9;
      goal.amp = 0.7;
      goal.rate = 1.9;
      if (s.looped < PI) return;
      s.looped = 0;
      s.pitch = PI - s.pitch;
      s.yaw += PI;
      s.side = sin(s.yaw) < 0 ? -1 : 1;
      s.turning = { start: s.spin + PI, end: s.spin >= 0 ? 0 : TURN, duration: 0.6, t: 0 };
      s.spin = s.turning.start;
      enter(s.target ? 'chase' : 'cruise');
    },

    // Treads air and scans the trees.
    hover() {
      heading(want, s.yaw, 0);
      goal.speed = 1.6;
      goal.flare = 0.62 * smooth(0, 0.4, s.t) * smooth(2.4, 2, s.t);
      goal.amp = 0.95;
      goal.rate = 1.9;
      goal.reach = 0.25;
      goal.tread = 0.7;
      goal.scan = 0.95 * sin(s.t * 3.1);
      if (s.t > 2.4 || prey.list.length) enter('cruise');
    },
  };

  /** Pulls the nose up at a fixed rate instead of steering. */
  function fly(dt, rate) {
    const change = rate * smooth(-0.1, 0.25, s.t) * dt;
    s.pitch += change;
    s.looped += change;
    goal.steer = false;
  }

  function steer(dt) {
    want.normalize();
    // Pulls up before the trees at the edge of a meadow.
    if (s.pos.y < floor(s.pos.x + forward.x * 4, s.pos.z + forward.z * 4))
      want.y = max(want.y, 0.75);
    const turn = atan2(want.x, want.z) - s.yaw;
    const yaw = atan2(sin(turn), cos(turn)) * 2.2;
    const pitch = Math.asin(clamp(want.y, -0.95, 0.95));
    s.yawRate = damp(s.yawRate, clamp(yaw, -goal.turn, goal.turn), 5, dt);
    s.pitch += clamp((pitch - s.pitch) * 4, -goal.dive, goal.dive) * dt;
  }

  return {
    state: s,
    forward,
    step(dt) {
      s.time += dt;
      if (s.freeze > 0) {
        s.freeze -= dt;
        dt *= 0.06; // a beat of slow motion on every catch
      }
      s.t += dt;
      Object.assign(goal, {
        speed: 7,
        amp: 0.5,
        rate: 1.05,
        tuck: 0,
        flare: 0,
        reach: 0,
        tread: 0,
        clench: 0,
        jaw: 0,
        scan: 0,
        hold: 0,
        raise: 0,
        bow: 0,
        worry: 0,
        turn: 1.1,
        dive: 1.2,
        steer: true,
      });
      heading(forward, s.yaw, s.pitch);
      modes[s.mode](dt);

      if (goal.steer) steer(dt);
      else s.yawRate = damp(s.yawRate, 0, 5, dt);
      s.yaw += s.yawRate * dt;
      s.roll = damp(s.roll, clamp(-s.yawRate * 0.85, -1, 1), 4, dt);
      s.speed = damp(s.speed, goal.speed, BRAKES[s.mode] ?? 2.4, dt);

      if (s.turning) {
        const { start, end, duration } = s.turning;
        s.turning.t += dt;
        const done = clamp(s.turning.t / duration);
        s.spin = mix(start, end, smooth(0, 1, done));
        s.orbit = 0.4 * sin(PI * done);
        goal.tuck = max(goal.tuck, 0.45 * sin(PI * done));
        if (done === 1) {
          s.turning = null;
          s.spin = s.orbit = 0;
        }
      }

      heading(forward, s.yaw, s.pitch);
      s.velocity.copy(forward).multiplyScalar(s.speed);
      s.pos.addScaledVector(s.velocity, dt);
      s.pos.y = max(s.pos.y, floor(s.pos.x, s.pos.z));

      s.amp = damp(s.amp, goal.amp, 5, dt);
      s.rate = damp(s.rate, goal.rate, 4, dt);
      s.phase += s.rate * TURN * dt;
      s.tuck = damp(s.tuck, goal.tuck, 6, dt);
      s.flare = damp(s.flare, goal.flare, goal.flare ? 13 : 4, dt);
      s.reach = damp(s.reach, goal.reach, goal.reach > 0.9 ? 12 : 4, dt);
      s.tread = damp(s.tread, goal.tread, 6, dt);
      s.clench = damp(s.clench, goal.clench, 16, dt);
      s.jaw = damp(s.jaw, goal.jaw, 24, dt);
      s.hold = damp(s.hold, goal.hold, 16, dt);
      s.raise = damp(s.raise, goal.raise, 9, dt);
      s.bow = damp(s.bow, goal.bow, 9, dt);
      s.worry = damp(s.worry, goal.worry, 14, dt);
      s.scan = damp(s.scan, goal.scan, 6, dt);
      s.shake = max(0, s.shake - dt * 3.5);
      return dt;
    },
    /** True while it is upside down or turning over, when the camera should hang back. */
    get tumbling() {
      return s.mode === 'loop' || s.mode === 'reverse' || abs(s.pitch) > 1.3;
    },
    /** Lets the panel release something at a chosen point. */
    release(position) {
      const velocity = heading(new Vector3(), s.yaw, 0).multiplyScalar(5.7);
      prey.release(nextFlier(), position, velocity);
    },
    lost(animal) {
      if (s.target !== animal) return;
      s.target = null;
      if (s.mode !== 'loop' && s.mode !== 'reverse') resumeCruise();
    },
  };
}
