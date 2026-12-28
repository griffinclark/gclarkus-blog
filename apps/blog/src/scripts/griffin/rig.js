/* The griffin as a puppet: body parts on joints, two folding wings and a trailing tail. */
import {
  CapsuleGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from 'three';
import { atan2, clamp, cos, damp, hypot, max, mix, PI, radians, sin } from './math.js';
import * as model from './model.js';

const { M } = model;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

const matrix = new Matrix4();
const d = new Vector3();
const n = new Vector3();
const w = new Vector3();
const p = new Vector3();

/** Places one instance: +x along `direction`, +y along `normal`. side -1 mirrors it. */
function place(mesh, index, position, direction, normal, length, thickness, width, side = 1) {
  d.copy(direction);
  n.copy(normal);
  p.copy(position);
  for (const v of [d, n, p]) v.x *= side;
  w.crossVectors(d, n);
  matrix.makeBasis(d.multiplyScalar(length), n.multiplyScalar(thickness), w.multiplyScalar(width));
  mesh.setMatrixAt(index, matrix.setPosition(p));
}

/*
 * Three rows of feathers per wing, as in the logo: cream, mint, green.
 * lengths: at the wing tip, the wrist and the body.
 */
const ROWS = [
  {
    count: 14,
    material: M.W1,
    lengths: [1.1, 1.16, 0.74],
    width: 0.142,
    thickness: 0.016,
    lift: 0,
  },
  {
    count: 11,
    material: M.W2,
    lengths: [0.58, 0.7, 0.48],
    width: 0.13,
    thickness: 0.03,
    lift: 0.012,
  },
  {
    count: 9,
    material: M.W3,
    lengths: [0.34, 0.4, 0.32],
    width: 0.115,
    thickness: 0.046,
    lift: 0.02,
  },
];
const FEATHERS = ROWS.flatMap((row) =>
  Array.from({ length: row.count }, (_, index) => ({ ...row, index, k: index / (row.count - 1) })),
);
const BONES = [
  { length: 0.52, radius: 0.135, at: 0.15 },
  { length: 0.74, radius: 0.105, at: 0.5 },
  { length: 0.42, radius: 0.07, at: 0.85 },
];
const HAND = 0.4; // the share of feathers that grow from the hand
const SHOULDER = [0.25, -0.16, 0.22];
const UPPER_ARM = 0.46;
const FOREARM = 0.54;
const PALM = [0, -0.17, 0.03]; // inside the closed talons
const GRIP = 1.29; // how much bigger the talons get when they reach
const MOUTH = [0, -0.2, 0.58];
const TAIL = { links: 12, length: 0.118 };

export async function createGriffin(scene, skin, build) {
  const root = new Group();
  const body = new Group();
  root.add(body);
  scene.add(root);

  const part = (parent, geometry) => {
    const mesh = new Mesh(geometry, skin);
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };
  const joint = (parent, x, y, z) => {
    const group = new Group();
    group.position.set(x, y, z);
    parent.add(group);
    return group;
  };
  const instances = (parent, geometry, count) => {
    const mesh = new InstancedMesh(geometry, skin, count);
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };

  part(body, await build(model.bodyParts()));
  const neck = joint(body, 0, 0.22, 0.72);
  const head = joint(neck, 0, 0.16, 0.26);
  part(head, await build(model.headParts()));
  const jaw = joint(head, 0, -0.13, 0.2);
  part(jaw, await build(model.jawPart()));

  const limb = {
    arm: await build(model.armPart()),
    shin: await build(model.shinPart()),
    open: await build(model.footParts(false)),
    closed: await build(model.footParts(true)),
    thigh: await build(model.thighPart()),
    paw: await build(model.pawPart()),
  };
  const legs = [1, -1].map((side) => {
    const half = new Group();
    half.scale.x = side;
    body.add(half);
    const arm = joint(half, ...SHOULDER);
    const shin = joint(arm, 0, -UPPER_ARM, 0);
    const foot = joint(shin, 0, -FOREARM, 0);
    const thigh = joint(half, 0.2, -0.1, -0.74);
    const paw = joint(thigh, 0, -0.46, 0.08);
    part(arm, limb.arm);
    part(shin, limb.shin);
    const open = part(foot, limb.open);
    const closed = part(foot, limb.closed);
    part(thigh, limb.thigh).scale.set(1.1, 1.05, 1.15);
    part(paw, limb.paw).scale.setScalar(1.15);
    return { arm, shin, foot, open, closed, thigh, paw };
  });

  const featherGeometry = model.bladeGeometry();
  const materials = [...FEATHERS, ...FEATHERS].map((feather) => feather.material);
  featherGeometry.setAttribute(
    'aMat',
    new InstancedBufferAttribute(new Float32Array(materials), 1),
  );
  const feathers = instances(body, featherGeometry, FEATHERS.length * 2);
  const boneGeometry = model.plain(
    new CapsuleGeometry(1, 1, 4, 8)
      .rotateZ(-PI / 2)
      .scale(1 / 1.6, 1, 1)
      .translate(0.5, 0, 0),
    M.FUR,
  );
  const bones = instances(body, boneGeometry, BONES.length * 2);
  const links = instances(scene, boneGeometry, TAIL.links - 1);
  const tuft = part(scene, await build(model.tuftPart()));

  /* Wings */
  const joints = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const direction = new Vector3();
  const normal = new Vector3();
  const base = new Vector3();
  const turn = new Quaternion();
  const step = new Quaternion();

  /**
   * lift: flap angle at the shoulder, elbow and wrist. fold: 0 spread, 1 swept back.
   * `along` runs from 0 at the shoulder to 1 at the tip; sweep is 0 straight out, 90 straight back.
   */
  function poseWing(side, { lift, twist, fold, flex }) {
    const flap = (along) => {
      if (along < 0.3) return lift[0] * mix(0.8, 1, along / 0.3);
      if (along < 0.7) return lift[0] + (lift[1] * (along - 0.3)) / 0.4;
      return lift[0] + lift[1] + (lift[2] * (along - 0.7)) / 0.3;
    };
    const aim = (along, sweep) => {
      turn.setFromAxisAngle(Z, flap(along));
      turn.multiply(step.setFromAxisAngle(X, twist * (0.4 + along)));
      turn.multiply(step.setFromAxisAngle(Y, radians(sweep)));
      direction.copy(X).applyQuaternion(turn);
      normal.copy(Y).applyQuaternion(turn);
    };
    const sweeps = [mix(16, 46, fold), mix(-20, -34, fold), mix(14, 66, fold)];
    const first = side < 0 ? 1 : 0;

    joints[0].set(0.24, 0.17, 0.12);
    BONES.forEach(({ length, radius, at }, i) => {
      aim(at, sweeps[i]);
      joints[i + 1].copy(joints[i]).addScaledVector(direction, length * (i ? 1 - 0.12 * fold : 1));
      const slot = first * BONES.length + i;
      place(bones, slot, joints[i], direction, normal, length, radius * 0.85, radius, side);
    });

    FEATHERS.forEach((feather, i) => {
      const { k, lengths, lift: raise, index, width, thickness, material } = feather;
      let along, open, length;
      if (k < HAND) {
        const t = k / HAND;
        base.lerpVectors(joints[3], joints[2], t);
        along = 1 - 0.3 * t;
        open = mix(-4, 60, t ** 0.9);
        length = mix(lengths[0], lengths[1], sin((t * PI) / 2));
      } else {
        const t = (k - HAND) / (1 - HAND);
        if (t < 0.72) base.lerpVectors(joints[2], joints[1], t / 0.72);
        else base.lerpVectors(joints[1], joints[0], ((t - 0.72) / 0.28) * 0.75);
        along = 0.7 - 0.55 * t;
        open = mix(58, 98, t);
        length = mix(lengths[1], lengths[2], t);
      }
      aim(along, mix(open, mix(72, 92, k), fold));
      base.addScaledVector(normal, raise - 0.003 * index);
      direction.addScaledVector(normal, flex * (1 - k) * (material === M.W1 ? 1 : 0.5)).normalize();
      normal.addScaledVector(direction, -normal.dot(direction)).normalize();
      const wide = width * (1 - 0.3 * fold) * (1.05 - 0.15 * k);
      const slot = first * FEATHERS.length + i;
      place(feathers, slot, base, direction, normal, length, thickness, wide, side);
    });
  }

  /* Tail */
  const tail = Array.from({ length: TAIL.links }, () => new Vector3());
  let tailReady = false;
  const back = new Vector3();
  const bend = new Vector3();
  function poseTail(time) {
    body.localToWorld(tail[0].set(0, 0, -1.18));
    back.set(0, 0.1, -1).transformDirection(body.matrixWorld);
    for (let i = 1; i < TAIL.links; i++) {
      const k = i / TAIL.links;
      if (!tailReady) tail[i].copy(tail[i - 1]).addScaledVector(back, TAIL.length);
      bend
        .copy(tail[i])
        .sub(tail[i - 1])
        .addScaledVector(back, 0.1 * (1 - k));
      bend.y += (k < 0.35 ? -0.022 : 0.052 * (k - 0.2)) + 0.022 * sin(time * 2.6 - i * 0.55) * k;
      bend.x += 0.022 * sin(time * 1.9 - i * 0.5) * k;
      tail[i].copy(tail[i - 1]).addScaledVector(bend.normalize(), TAIL.length);
    }
    tailReady = true;
    for (let i = 0; i < TAIL.links - 1; i++) {
      direction
        .copy(tail[i + 1])
        .sub(tail[i])
        .normalize();
      normal.set(0, 1, 0).addScaledVector(direction, -direction.y).normalize();
      const radius = mix(0.078, 0.055, i / TAIL.links);
      place(links, i, tail[i], direction, normal, TAIL.length * 1.2, radius, radius);
    }
    links.instanceMatrix.needsUpdate = true;
    tuft.position.copy(tail[TAIL.links - 1]);
    tuft.quaternion.setFromUnitVectors(Y, direction);
  }

  /**
   * Bends an arm so its closed talons sit at a height and distance ahead of the shoulder.
   * tilt: 0 with the palm down, -PI with it up.
   */
  function bendArm(up, ahead, tilt) {
    const [, y, z] = PALM;
    up -= (y * cos(tilt) - z * sin(tilt)) * GRIP;
    ahead -= (y * sin(tilt) + z * cos(tilt)) * GRIP;
    const reach = clamp(hypot(up, ahead), 0.3, UPPER_ARM + FOREARM - 0.02);
    const toward = atan2(-ahead, -up);
    const corner = (near, far) =>
      Math.acos(clamp((near * near + reach * reach - far * far) / (2 * near * reach), -1, 1));
    const arm = toward + corner(UPPER_ARM, FOREARM);
    const forearm = toward - corner(FOREARM, UPPER_ARM);
    return { arm, shin: forearm - arm, foot: tilt - forearm };
  }

  const palm = new Vector3();
  function palms(out) {
    out.set(0, 0, 0);
    for (const { foot } of legs) out.add(foot.localToWorld(palm.set(...PALM)));
    return out.multiplyScalar(0.5);
  }
  const across = new Quaternion().setFromAxisAngle(Y, PI / 2);

  const look = { x: 0, y: 0 };
  const seen = new Vector3();
  let reached = 0;
  let lastLift = 0;
  let flex = 0;

  return {
    root,
    /** Where the talons or the beak are, for catching prey. */
    talons(out) {
      palms(seen);
      out.set(0, -0.62, 1).applyQuaternion(root.quaternion).add(root.position);
      return out.lerp(seen, reached);
    },
    beak: (out) => head.localToWorld(out.set(...MOUTH)),
    /** Where caught prey sits: lengthwise in the talons, or crosswise in the beak. */
    hold(where, position, quaternion) {
      if (where === 'talons') {
        palms(position);
        body.getWorldQuaternion(quaternion);
      } else {
        this.beak(position);
        head.getWorldQuaternion(quaternion).multiply(across);
      }
    },

    /** s: the flight state. target: a world position to look at, or null. */
    pose(s, target, dt) {
      const beat = sin(s.phase);
      const lift =
        radians(13) +
        s.amp * beat * (beat > 0 ? 0.95 : 0.72) -
        s.tuck * radians(16) +
        s.flare * radians(34);
      const speed = (lift - lastLift) / max(dt, 1e-4);
      lastLift = lift;
      flex = damp(flex, clamp(-speed * 0.055, -0.38, 0.38) + 0.05 + s.flare * 0.16, 14, dt);
      const wing = {
        lift: [
          lift,
          s.amp * 0.62 * sin(s.phase - 0.75) - radians(4) + s.flare * radians(10),
          s.amp * 0.8 * sin(s.phase - 1.35) + radians(5) + s.flare * radians(14),
        ],
        twist: -0.16 - 0.26 * s.amp * cos(s.phase) - s.flare * 0.55,
        flex,
      };
      const upstroke = max(0, cos(s.phase)) * s.amp * 0.36;
      for (const side of [1, -1]) {
        const inside = max(0, -s.roll * side) * 0.16;
        poseWing(side, { ...wing, fold: clamp(clamp(s.tuck + inside) + upstroke) });
      }
      feathers.instanceMatrix.needsUpdate = true;
      bones.instanceMatrix.needsUpdate = true;

      root.position.copy(s.pos);
      root.rotation.set(-s.pitch, s.yaw, s.roll + s.spin, 'YXZ');
      body.position.y = -0.17 * s.amp * sin(s.phase - 0.35) - s.orbit;
      body.rotation.x = -0.62 * s.flare + 0.05 * s.amp * cos(s.phase);

      // Holding: slung under the chest, then turned palms up and raised to the beak.
      reached = s.reach;
      body.worldToLocal(this.beak(seen));
      const carry = bendArm(
        mix(-0.78, seen.y - 0.13, s.raise) - SHOULDER[1],
        mix(0.66, seen.z + 0.04, s.raise) - SHOULDER[2],
        mix(0, -2.7, s.raise),
      );

      legs.forEach((leg, i) => {
        const offset = i ? 0.06 : 0;
        const sway = 0.06 * sin(s.time * 2.1 + i);
        const r = s.reach;
        const h = s.hold;
        leg.arm.rotation.set(
          mix(mix(0.8 + sway, -1.05 - offset, r), carry.arm, h),
          0,
          mix(mix(0.04, 0.16, r), -0.17, h),
        );
        leg.shin.rotation.x = mix(mix(-2.25 - offset, -0.28, r), carry.shin, h);
        leg.foot.rotation.x = mix(mix(1.25, -0.62, r), carry.foot, h);
        leg.foot.scale.setScalar(mix(1.03, GRIP, max(r, h)));
        leg.closed.visible = h > 0.3;
        leg.open.visible = !leg.closed.visible;
        leg.thigh.rotation.set(mix(1.02 + sway, -0.15, s.flare), 0, 0.05);
        leg.paw.rotation.x = mix(0.42 - offset, 0.25, s.flare);
      });

      root.updateMatrixWorld(true);
      let lookY = clamp(s.yawRate * 0.5, -0.5, 0.5) + s.scan;
      let lookX = 0;
      if (target) {
        neck.worldToLocal(seen.copy(target));
        lookY = clamp(atan2(seen.x, max(seen.z, 0.01)), -1, 1);
        lookX = clamp(-atan2(seen.y, hypot(seen.x, seen.z)), -0.6, 0.9);
      }
      lookY = mix(lookY, 0, s.bow);
      lookX = mix(lookX, 0.62, s.bow);
      look.y = damp(look.y, lookY, 7, dt);
      look.x = damp(look.x, lookX, 7, dt);
      neck.rotation.set(look.x * 0.35 + s.flare * 0.2, look.y * 0.4, 0);
      head.rotation.set(
        look.x * 0.65 - body.rotation.x * 0.5,
        look.y * 0.6 + 0.4 * s.worry * sin(s.time * 34),
        -s.roll * 0.35,
      );
      jaw.rotation.x = 0.04 + s.jaw * 0.5;
      head.updateWorldMatrix(true, true);
      poseTail(s.time);
    },
  };
}
