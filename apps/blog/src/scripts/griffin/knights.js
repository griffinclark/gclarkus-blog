/* Knights who stand guard over the ground animals and drive the griffin off. */
import { Group, Mesh, Vector3 } from 'three';
import { hill } from './land.js';
import {
  abs,
  atan2,
  clamp,
  cos,
  damp,
  hypot,
  max,
  min,
  mix,
  PI,
  random,
  sin,
  smooth,
} from './math.js';
import * as model from './model.js';

const SIZE = 1.25;
const RUN = 5;
const STAND = 0.52; // from the ground to the middle, before SIZE
const HIP = -0.22;
const REACH = 1.5; // how far in front of the animal a knight stands

// Sword arm angles: 0 points it straight ahead, and negative angles raise it.
const RESTING = -2.5;
const READY = -1.9;

export async function createKnights(scene, skin, build) {
  const shapes = {
    body: await build(model.knightParts()),
    sword: await build(model.swordParts()),
    shield: await build(model.shieldParts()),
    leg: model.legGeometry(model.M.STEEL),
  };
  const list = [];
  const post = new Vector3();

  function add(band, index) {
    const group = new Group();
    group.scale.setScalar(SIZE);
    const part = (shape, x, y, z) => {
      const mesh = new Mesh(shape, skin);
      mesh.frustumCulled = false;
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    };
    part(shapes.body, 0, 0, 0);
    const sword = part(shapes.sword, -0.24, 0.24, 0.02);
    part(shapes.shield, 0.25, 0.08, 0.16).rotation.y = 0.35;
    const legs = [1, -1].map((side) => {
      const leg = part(shapes.leg, side * 0.095, HIP, 0);
      leg.scale.set(0.065, STAND + HIP, 0.065);
      return leg;
    });
    scene.add(group);
    const angle = random(0, 2 * PI);
    group.position.set(band.home.x + 2.4 * sin(angle), 0, band.home.z + 2.4 * cos(angle));
    const knight = {
      band,
      group,
      sword,
      legs,
      position: group.position,
      side: index % 2 ? -1 : 1,
      seed: random(0, 10),
      yaw: angle,
      pace: 0,
      stride: 0,
      arm: RESTING,
      air: 0,
      rise: 0,
      swung: Infinity, // seconds since it struck at the griffin
    };
    band.knights.push(knight);
    list.push(knight);
  }

  return {
    list,

    post(band, count) {
      for (let i = 0; i < count; i++) add(band, i);
    },

    nearest(band, { x, z }) {
      let best = null;
      let least = Infinity;
      for (const knight of band.knights) {
        const gap = hypot(knight.position.x - x, knight.position.z - z);
        if (gap < least) [best, least] = [knight, gap];
      }
      return best;
    },

    /** Everyone on guard leaps up and swings. */
    strike(band) {
      for (const knight of band.knights) {
        knight.swung = 0;
        knight.rise = 4.6;
      }
    },

    update(dt, s, effects) {
      for (const knight of [...list]) {
        const { band, position, group, side, seed } = knight;
        if (position.distanceTo(s.pos) > 62) {
          scene.remove(group);
          list.splice(list.indexOf(knight), 1);
          continue;
        }
        knight.swung += dt;
        const alarmed = s.target?.band === band || knight.swung < 1.8;
        const charge = s.target?.band === band ? s.target.position : band.home;

        // Runs to stand between the griffin and what it is after.
        post.set(s.pos.x - charge.x, 0, s.pos.z - charge.z).normalize();
        if (alarmed) {
          const sideways = band.knights.length > 1 ? side * 0.75 : 0;
          post.set(
            charge.x + post.x * REACH + post.z * sideways,
            0,
            charge.z + post.z * REACH - post.x * sideways,
          );
        } else post.set(band.home.x + side * 2.4, 0, band.home.z + 1.2);
        const dx = post.x - position.x;
        const dz = post.z - position.z;
        const gap = hypot(dx, dz);
        const pace = min(gap * 3, alarmed ? RUN : 1.2);
        knight.pace = damp(knight.pace, gap > 0.15 ? pace : 0, 10, dt);
        if (gap > 0.01) {
          position.x += (dx / gap) * knight.pace * dt;
          position.z += (dz / gap) * knight.pace * dt;
        }

        const cheering = knight.swung > 1.6 && knight.swung < 4.5;
        const facing =
          alarmed || cheering
            ? atan2(s.pos.x - position.x, s.pos.z - position.z)
            : gap > 0.5
              ? atan2(dx, dz)
              : knight.yaw;
        const bend = facing - knight.yaw;
        knight.yaw += clamp(atan2(sin(bend), cos(bend)), -8 * dt, 8 * dt);

        if (cheering && knight.air === 0) knight.rise = 2.6; // hops for joy
        knight.rise -= 15 * dt;
        knight.air = max(0, knight.air + knight.rise * dt);
        if (knight.air === 0) knight.rise = 0;

        let arm = RESTING;
        if (knight.swung < 1.6)
          arm = mix(READY, 0.35, abs(sin(knight.swung * 9))); // shoo! shoo!
        else if (cheering) arm = -PI / 2 + 0.25 * sin(knight.swung * 14);
        else if (alarmed) arm = READY + 0.15 * sin(s.time * 9 + seed);
        knight.arm = damp(knight.arm, arm, 24, dt);
        knight.sword.rotation.x = knight.arm;

        knight.stride += knight.pace * 3.4 * dt;
        const step = 0.8 * smooth(0, 2, knight.pace);
        knight.legs.forEach((leg, i) => {
          leg.rotation.x = knight.air > 0 ? (i ? 0.5 : -0.5) : step * sin(knight.stride + i * PI);
        });
        const bob = 0.05 * abs(cos(knight.stride)) * step;
        position.y = hill(position.x, position.z) + STAND * SIZE + knight.air + bob;
        group.rotation.set(0.12 * step, knight.yaw, 0, 'YXZ');
        effects.shade(position.x, position.z, 0.36 * SIZE);
      }
    },
  };
}
