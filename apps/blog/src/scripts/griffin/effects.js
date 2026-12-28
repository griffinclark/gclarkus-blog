/* Pixel shrapnel and speed lines, in one instanced cube mesh, and shadows on the grass. */
import {
  BoxGeometry,
  CircleGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  Vector3,
} from 'three';
import { abs, min, PI, random, smooth } from './math.js';
import { M, plain } from './model.js';

const LINES = 26;
const TOTAL = 150;
const RANGE = [5, 6, 7];
const SHADOWS = 24;

export function createEffects(scene, material, shadowMaterial) {
  const geometry = plain(new BoxGeometry(1, 1, 1));
  const colors = new InstancedBufferAttribute(new Float32Array(TOTAL).fill(M.W2), 1);
  geometry.setAttribute('aMat', colors);
  const mesh = new InstancedMesh(geometry, material, TOTAL);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const patch = new InstancedBufferGeometry().copy(new CircleGeometry(1, 10).rotateX(-PI / 2));
  const spots = new InstancedBufferAttribute(new Float32Array(SHADOWS * 3), 3);
  patch.setAttribute('aSpot', spots);
  patch.instanceCount = 0;
  const shadows = new Mesh(patch, shadowMaterial);
  shadows.frustumCulled = false;
  scene.add(shadows);

  const lines = Array.from(
    { length: LINES },
    () => new Vector3(...RANGE.map((r) => random(-r, r))),
  );
  const bits = Array.from({ length: TOTAL - LINES }, () => ({
    position: new Vector3(),
    velocity: new Vector3(),
    life: 0,
    span: 1,
    size: 0,
  }));
  let next = 0;
  const matrix = new Matrix4();
  const at = new Vector3();
  const long = new Vector3();
  const up = new Vector3();
  const wide = new Vector3();

  return {
    /** Drops a shadow for this step. Call clearShade first, then once per animal. */
    shade(x, z, radius) {
      if (patch.instanceCount === SHADOWS) return;
      spots.setXYZ(patch.instanceCount, x, z, radius);
      patch.instanceCount += 1;
      spots.needsUpdate = true;
    },
    clearShade() {
      patch.instanceCount = 0;
    },

    burst(position, count, materials, power, drift, scale = 1) {
      for (let i = 0; i < count; i++) {
        const bit = bits[next];
        bit.position.copy(position);
        bit.velocity
          .set(random(-1, 1), random(-0.6, 1.2), random(-1, 1))
          .normalize()
          .multiplyScalar(random(0.3, 1) * power)
          .addScaledVector(drift, 0.7);
        bit.life = bit.span = random(0.5, 1.1);
        bit.size = random(0.07, 0.17) * scale;
        colors.array[LINES + next] = materials[Math.floor(random(0, materials.length))];
        next = (next + 1) % bits.length;
      }
      colors.needsUpdate = true;
    },

    update(dt, flight, forward) {
      const rush = smooth(8.5, 12, flight.speed) * flight.tuck;
      const thin = 0.04 * rush + 1e-5;
      up.set(0, 1, 0);
      if (abs(forward.y) > 0.9) up.set(1, 0, 0);
      wide.crossVectors(forward, up).normalize();
      up.crossVectors(wide, forward);
      long.copy(forward).multiplyScalar(1.5 * rush + 1e-4);
      up.multiplyScalar(thin);
      wide.multiplyScalar(thin);
      lines.forEach((line, i) => {
        line.addScaledVector(flight.velocity, -dt * 0.9);
        ['x', 'y', 'z'].forEach((axis, j) => {
          if (abs(line[axis]) > RANGE[j]) line[axis] -= Math.sign(line[axis]) * 2 * RANGE[j];
        });
        matrix.makeBasis(long, up, wide).setPosition(at.copy(line).add(flight.pos));
        mesh.setMatrixAt(i, matrix);
      });
      bits.forEach((bit, i) => {
        let size = 1e-5;
        if (bit.life > 0) {
          bit.life -= dt;
          bit.velocity.y -= 7 * dt;
          bit.velocity.multiplyScalar(1 - 1.2 * dt);
          bit.position.addScaledVector(bit.velocity, dt);
          size = max0(bit.size * min(1, (bit.life / bit.span) * 2));
        }
        matrix.makeScale(size, size, size).setPosition(bit.position);
        mesh.setMatrixAt(LINES + i, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

const max0 = (size) => Math.max(size, 1e-5);
