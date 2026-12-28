/*
 * Shapes and colors. The griffin is a port of the vbear logo's 3D model
 * (docs/logo/source/griffin_detailed.py in griffinclark/vbear) in a flying pose:
 * the same head, talons, feather outline and color ramps. When the logo changes,
 * change this to match. The animals, faeries and knights belong to this page alone.
 */
import { BufferGeometry, CylinderGeometry, Float32BufferAttribute } from 'three';
import { abs, clamp, cos, hypot, max, min, PI, sin, sqrt } from './math.js';

/** Color ramps, dark to light. */
export const RAMPS = {
  FUR: '0b2418 134030 1f6a53 2a8a6b 57b092 9bd8c1',
  CRM: '3f6256 83a093 c6c8b9 ece4d3 fffaf0 ffffff',
  GLD: '6b3d10 a9691d dd9a34 f6c263 ffe2a0 fff6da',
  CLW: '070d0a 0f1b15 22332b 47594f 8fa196 d9e4dc',
  W1: '3f6a5c 7fa596 c4cfc0 ebe5d6 fffaf0 ffffff',
  W2: '1c5a47 398f73 6fc3a5 98d9c1 c6ecdd effaf5',
  W3: '0f3a2b 1d6750 2c8f70 4dae8f 86d0b6 c4ecdd',
  EYE: '091811 a9691d f6c263 ffd98a fff6da ffffff',
  HEAD: '3f6256 83a093 c6c8b9 ece4d3 fffaf0 ffffff',
  RUFF: '3f6256 83a093 c6c8b9 ece4d3 fffaf0 ffffff',
  WOOL: '4a5a5c 7f9092 b9c4c0 e6e8df fdfbf4 ffffff',
  FAWN: '3a1d10 6b3a1e a5622f cf8c4c ecb981 fbe6c8',
  HIDE: '24130f 45261d 714132 9c6248 c98f6e efc9ab',
  DRAKE: '2a1a3d 4b2f6b 7a55a3 a884cf cdb4ea f3eafd',
  FAE: '7a2257 b8458a e873b4 ff9fd2 ffd0ea fff4fb',
  CLOTH: '3d0f14 86211f cf3f2c ff6b45 ffa479 ffe3cf',
  STEEL: '1a242c 3a4a57 6b7f8d 9fb4c0 d3e2e9 ffffff',
  COAL: '0b0d10 171b20 262d34 3c4650 63717d a9b6bf',
};
export const MATERIALS = Object.keys(RAMPS);
/** The row of each material in the ramp texture. */
export const M = Object.fromEntries(MATERIALS.map((n, i) => [n, i]));
export const hex = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
// The whole landscape uses one ramp: the site's phthalo, from night to moonlit mist.
export const LAND = ['06120c 0a1c13 0e281c 123524 164331 1b523f 226650 2f8268 58a98d'];
export const MOON = ['58a98d 8fc9b2 bfe3d3 e4f5ec'];

/* ---------- Signed distance shapes ---------- */
const ellipsoid = (x, y, z, cx, cy, cz, a, b, c) => {
  x -= cx;
  y -= cy;
  z -= cz;
  const k0 = hypot(x / a, y / b, z / c),
    k1 = hypot(x / (a * a), y / (b * b), z / (c * c));
  return (k0 * (k0 - 1)) / max(k1, 1e-5);
};
const capsule = (x, y, z, a, b, ra, rb) => {
  const bx = b[0] - a[0],
    by = b[1] - a[1],
    bz = b[2] - a[2],
    px = x - a[0],
    py = y - a[1],
    pz = z - a[2];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return hypot(px - h * bx, py - h * by, pz - h * bz) - (ra + (rb - ra) * h);
};
const blend = (a, b, k) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k);
  return b + (a - b) * h - k * h * (1 - h);
};

/* Surface nets: turns a distance function into a mesh. */
export function mesh(parts) {
  const P = [],
    N = [],
    A = [],
    K = [],
    I = [];
  const all = (x, y, z) => {
    let d = 9;
    for (const p of parts) d = min(d, p.f(x, y, z));
    return d;
  };
  for (const { f, lo, hi, h, m } of parts) {
    const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / h) + 1),
      [X, Y, Z] = n;
    const V = new Float32Array(X * Y * Z),
      id = new Int32Array(X * Y * Z).fill(-1),
      at = (i, j, k) => i + X * (j + Y * k);
    for (let k = 0; k < Z; k++)
      for (let j = 0; j < Y; j++)
        for (let i = 0; i < X; i++) V[at(i, j, k)] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
    const grad = (x, y, z, g = f) => {
      const e = 0.006,
        q = [
          g(x + e, y, z) - g(x - e, y, z),
          g(x, y + e, z) - g(x, y - e, z),
          g(x, y, z + e) - g(x, y, z - e),
        ],
        l = hypot(...q) || 1;
      return q.map((c) => c / l);
    };
    for (let k = 0; k < Z - 1; k++)
      for (let j = 0; j < Y - 1; j++)
        for (let i = 0; i < X - 1; i++) {
          let c = 0,
            sx = 0,
            sy = 0,
            sz = 0,
            mask = 0;
          const v = [];
          for (let q = 0; q < 8; q++) {
            v[q] = V[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))];
            if (v[q] < 0) mask |= 1 << q;
          }
          if (!mask || mask === 255) continue;
          for (let a = 0; a < 8; a++)
            for (const bit of [1, 2, 4]) {
              const b = a | bit;
              if (b === a || v[a] < 0 === v[b] < 0) continue;
              const t = v[a] / (v[a] - v[b]);
              c++;
              sx += (a & 1) + (bit === 1 ? t : 0);
              sy += ((a >> 1) & 1) + (bit === 2 ? t : 0);
              sz += (a >> 2) + (bit === 4 ? t : 0);
            }
          let p = [lo[0] + (i + sx / c) * h, lo[1] + (j + sy / c) * h, lo[2] + (k + sz / c) * h],
            g = grad(...p);
          const d = clamp(f(...p), -h, h);
          p = p.map((q, a) => q - g[a] * d);
          g = grad(...p);
          let ao = 1;
          for (const [r, w] of [
            [0.05, 0.3],
            [0.11, 0.32],
            [0.24, 0.3],
          ])
            ao -= w * clamp(1 - all(p[0] + g[0] * r, p[1] + g[1] * r, p[2] + g[2] * r) / r);
          id[at(i, j, k)] = P.length / 3;
          P.push(...p);
          N.push(...g);
          A.push(clamp(ao));
          K.push(m);
        }
    for (let k = 1; k < Z - 1; k++)
      for (let j = 1; j < Y - 1; j++)
        for (let i = 1; i < X - 1; i++) {
          const s = V[at(i, j, k)] < 0;
          const quad = (o, a, b, c, d) => {
            if (s === o) return;
            const q = [a, b, c, d].map((r) => id[r]);
            if (q.some((r) => r < 0)) return;
            if (s) I.push(q[0], q[1], q[2], q[0], q[2], q[3]);
            else I.push(q[0], q[2], q[1], q[0], q[3], q[2]);
          };
          quad(
            V[at(i + 1, j, k)] < 0,
            at(i, j - 1, k - 1),
            at(i, j, k - 1),
            at(i, j, k),
            at(i, j - 1, k),
          );
          quad(
            V[at(i, j + 1, k)] < 0,
            at(i - 1, j, k - 1),
            at(i - 1, j, k),
            at(i, j, k),
            at(i, j, k - 1),
          );
          quad(
            V[at(i, j, k + 1)] < 0,
            at(i - 1, j - 1, k),
            at(i, j - 1, k),
            at(i, j, k),
            at(i - 1, j, k),
          );
        }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new Float32BufferAttribute(N, 3));
  g.setAttribute('aAo', new Float32BufferAttribute(A, 1));
  g.setAttribute('aMat', new Float32BufferAttribute(K, 1));
  g.setIndex(I);
  return g;
}

/* ---------- Body parts ---------- */
// The head keeps the logo's coordinates; HO is its center there.
export const HO = [0, 0.98, 0.42],
  EYE = [0.215, 0.985, 0.6];
const inHead = (f) => (x, y, z) => f(abs(x), y + HO[1], z + HO[2], x);
// Cell sizes are tuned for a chunky picture: finer meshes would not change a pixel.
const box = (lo, hi, cell) => ({ lo, hi, h: cell * 1.2 });
export function headParts() {
  const head = inHead((x, y, z) => {
    let d = ellipsoid(x, y, z, 0, 0.98, 0.42, 0.295, 0.285, 0.34);
    d = blend(d, ellipsoid(x, y, z, 0.13, 1.085, 0.55, 0.15, 0.08, 0.17), 0.07);
    d = blend(d, ellipsoid(x, y, z, 0.14, 0.86, 0.56, 0.14, 0.12, 0.17), 0.08);
    d = blend(d, capsule(x, y, z, [0, 0.8, 0.02], [0, 0.9, 0.36], 0.29, 0.25), 0.12);
    for (const [a, b, r] of [
      [[0, 1.05, 0.12], [0, 1.08, -0.24], 0.12],
      [[0, 0.92, 0.06], [0, 0.88, -0.34], 0.13],
      [[0.15, 0.98, 0.14], [0.27, 0.98, -0.2], 0.1],
      [[0.2, 0.84, 0.18], [0.37, 0.74, -0.14], 0.11],
      [[0.14, 0.7, 0.16], [0.24, 0.54, -0.12], 0.12],
    ])
      d = blend(d, capsule(x, y, z, a, b, r, 0.014), 0.045);
    return blend(
      d,
      blend(
        capsule(x, y, z, [0.105, 1.02, 0.82], [0.24, 1.078, 0.655], 0.04, 0.054),
        capsule(x, y, z, [0.24, 1.078, 0.655], [0.37, 1.2, 0.4], 0.054, 0.01),
        0.02,
      ),
      0.022,
    );
  });
  const crest = inHead((x, y, z) => {
    let d = capsule(x, y, z, [0.17, 1.17, 0.24], [0.33, 1.42, -0.22], 0.1, 0.01);
    for (const [a, b, r] of [
      [[0.09, 1.2, 0.26], [0.16, 1.44, -0.22], 0.085],
      [[0, 1.22, 0.3], [0, 1.44, -0.12], 0.085],
      [[0.12, 1.18, 0.12], [0.24, 1.24, -0.36], 0.08],
      [[0, 1.18, 0.1], [0, 1.27, -0.4], 0.08],
    ])
      d = blend(d, capsule(x, y, z, a, b, r, 0.01), 0.025);
    return d;
  });
  const beak = inHead((x, y, z) =>
    blend(
      blend(
        capsule(x, y, z, [0, 0.965, 0.64], [0, 0.945, 0.9], 0.165, 0.105),
        capsule(x, y, z, [0, 0.945, 0.9], [0, 0.7, 1.025], 0.105, 0.01),
        0.05,
      ),
      ellipsoid(x, y, z, 0, 1.0, 0.7, 0.13, 0.1, 0.12),
      0.03,
    ),
  );
  const B = [
    [-0.55, -0.62, -0.9],
    [0.55, 0.4, 0.55],
  ];
  return [
    { f: head, m: M.HEAD, ...box(...B, 0.036) },
    { f: crest, m: M.FUR, ...box([-0.48, 0.02, -0.9], [0.48, 0.56, 0.1], 0.034) },
    { f: beak, m: M.GLD, ...box([-0.22, -0.36, 0.02], [0.22, 0.2, 0.68], 0.028) },
    {
      f: inHead((x, y, z) => hypot(x - EYE[0], y - EYE[1], z - EYE[2]) - 0.086),
      m: M.EYE,
      ...box([-0.32, -0.1, 0.06], [0.32, 0.12, 0.3], 0.026),
    },
  ];
}
export const jawPart = () => [
  {
    f: (x, y, z) => capsule(x, y, z, [0, -0.02, 0.04], [0, -0.05, 0.3], 0.1, 0.035),
    m: M.GLD,
    ...box([-0.14, -0.16, -0.1], [0.14, 0.12, 0.38], 0.028),
  },
];

export function bodyParts() {
  const fur = (x, y, z) => {
    x = abs(x);
    let d = capsule(x, y, z, [0, -0.02, -0.8], [0, -0.05, 0.16], 0.27, 0.37);
    d = blend(d, ellipsoid(x, y, z, 0.15, -0.05, -0.74, 0.22, 0.27, 0.36), 0.1);
    d = blend(d, ellipsoid(x, y, z, 0.24, 0.1, 0.08, 0.22, 0.22, 0.34), 0.1);
    return blend(d, capsule(x, y, z, [0, 0, -0.95], [0, 0.02, -1.22], 0.15, 0.07), 0.1);
  };
  const S = []; // backward-pointing spikes around the chest
  for (let r = 0; r < 2; r++)
    for (let i = 0; i < 12; i++) {
      const a = ((i + r * 0.5) / 12) * 2 * PI,
        low = 0.5 - 0.5 * sin(a),
        z = r ? 0.3 : 0.12,
        c = cos(a),
        s = sin(a);
      S.push([
        [c * 0.27, -0.02 + s * 0.27 + (r ? 0.05 : 0), z],
        [c * 0.45, -0.03 + s * 0.43, z - 0.36 - 0.14 * low],
        0.13,
      ]);
    }
  const ruff = (x, y, z) => {
    let d = capsule(x, y, z, [0, -0.05, 0.16], [0, 0.24, 0.76], 0.385, 0.255);
    for (const [a, b, r] of S) d = blend(d, capsule(x, y, z, a, b, r, 0.014), 0.035);
    return d;
  };
  return [
    { f: fur, m: M.FUR, ...box([-0.62, -0.52, -1.38], [0.62, 0.46, 0.62], 0.05) },
    { f: ruff, m: M.RUFF, ...box([-0.6, -0.62, -0.52], [0.6, 0.6, 1.1], 0.042) },
  ];
}
// Legs are modeled hanging straight down from their joint.
const fringe = [...Array(7)].map((_, t) => {
  const c = cos(t * 0.8976 + 0.3),
    s = sin(t * 0.8976 + 0.3);
  return [[0.055 * c, -0.4, 0.055 * s], [0.1 * c, -0.62 - 0.05 * (t % 2), 0.1 * s], 0.064];
});
export const armPart = () => [
  {
    f: (x, y, z) => {
      let d = capsule(x, y, z, [0, 0, 0], [0, -0.48, 0], 0.2, 0.12);
      for (const [a, b, r] of fringe) d = blend(d, capsule(x, y, z, a, b, r, 0.008), 0.018);
      return d;
    },
    m: M.FUR,
    ...box([-0.26, -0.74, -0.26], [0.26, 0.26, 0.26], 0.042),
  },
];
export const shinPart = () => [
  {
    f: (x, y, z) => capsule(x, y, z, [0, 0.02, 0], [0, -0.52, 0], 0.092, 0.076),
    m: M.GLD,
    ...box([-0.14, -0.64, -0.14], [0.14, 0.16, 0.14], 0.036),
  },
];
// The talons hang from the end of the shin: a palm, and toes that bend at two joints.
export const palmPart = () => [
  {
    f: (x, y, z) => ellipsoid(x, y, z, 0, -0.02, 0.02, 0.1, 0.08, 0.11),
    m: M.GLD,
    ...box([-0.18, -0.16, -0.16], [0.18, 0.12, 0.2], 0.034),
  },
];
// Toes are modeled open, pointing along +z from their joint. length: how far the tip reaches.
export const KNUCKLE = 0.62; // where the second joint is, as a share of the length
export const toePart = (length) => [
  {
    f: (x, y, z) => capsule(x, y, z, [0, 0, 0], [0, 0, length * KNUCKLE], 0.062, 0.056),
    m: M.GLD,
    ...box([-0.12, -0.12, -0.12], [0.12, 0.12, length * KNUCKLE + 0.12], 0.034),
  },
];
export const clawPart = (length) => {
  const tip = [0, -0.07, length * (1 - KNUCKLE)];
  const root = [0, -0.09, tip[2] + 0.075];
  const point = [0, -0.23, tip[2] + 0.1];
  return [
    {
      f: (x, y, z) => capsule(x, y, z, [0, 0, 0], tip, 0.056, 0.043),
      m: M.GLD,
      ...box([-0.12, -0.18, -0.12], [0.12, 0.12, tip[2] + 0.1], 0.034),
    },
    {
      f: (x, y, z) =>
        blend(
          capsule(x, y, z, tip, root, 0.038, 0.032),
          capsule(x, y, z, root, point, 0.032, 0.005),
          0.02,
        ),
      m: M.CLW,
      ...box([-0.09, -0.3, tip[2] - 0.09], [0.09, 0.02, point[2] + 0.08], 0.026),
    },
  ];
};
export const thighPart = () => [
  {
    f: (x, y, z) =>
      blend(
        ellipsoid(x, y, z, 0, -0.12, 0, 0.19, 0.32, 0.27),
        capsule(x, y, z, [0, -0.22, 0.02], [0, -0.48, 0.08], 0.17, 0.115),
        0.1,
      ),
    m: M.FUR,
    ...box([-0.26, -0.68, -0.34], [0.26, 0.28, 0.34], 0.05),
  },
];
export const shankPart = () => [
  {
    f: (x, y, z) => capsule(x, y, z, [0, 0, 0], [0, -0.42, -0.1], 0.118, 0.08),
    m: M.FUR,
    ...box([-0.2, -0.56, -0.26], [0.2, 0.16, 0.18], 0.04),
  },
];
export const pawPart = () => [
  {
    f: (x, y, z) => {
      let d = blend(
        ellipsoid(x, y, z, 0, 0, 0, 0.085, 0.08, 0.085),
        ellipsoid(x, y, z, 0, -0.05, 0.08, 0.105, 0.075, 0.16),
        0.06,
      );
      for (const q of [-0.07, 0, 0.07])
        d = blend(d, ellipsoid(x, y, z, q, -0.07, 0.21 - abs(q) * 0.4, 0.045, 0.055, 0.08), 0.016);
      return d;
    },
    m: M.FUR,
    ...box([-0.2, -0.2, -0.18], [0.2, 0.16, 0.36], 0.04),
  },
];
export const tuftPart = () => [
  {
    f: (x, y, z) => {
      let d = ellipsoid(x, y, z, 0, 0.06, 0, 0.12, 0.14, 0.12);
      for (const [a, b, c, r] of [
        [-0.13, 0.5, 0, 0.1],
        [0.13, 0.42, 0.03, 0.09],
        [-0.02, 0.58, 0.06, 0.09],
        [-0.16, 0.3, 0.05, 0.07],
        [0.02, 0.5, -0.09, 0.085],
        [0.16, 0.25, -0.04, 0.07],
      ])
        d = blend(d, capsule(x, y, z, [0, 0.03, 0], [a, b, c], r, 0.008), 0.025);
      return d;
    },
    m: M.CRM,
    ...box([-0.28, -0.16, -0.24], [0.28, 0.66, 0.24], 0.038),
  },
];
/* ---------- Prey ---------- */
// Each faces +z, with its middle at the origin. Legs are added by prey.js, so they can run.
const mirrored = (f) => (x, y, z) => f(abs(x), y, z);
/** Joins capsules, each [from, to, radius, end radius], into one smooth shape. */
const limbs =
  (k, ...pieces) =>
  (x, y, z) =>
    pieces.reduce((d, piece) => {
      const next = capsule(x, y, z, ...piece);
      return d === null ? next : blend(d, next, k);
    }, null);
const part = (m, cell, lo, hi, f) => ({ f: mirrored(f), m, ...box(lo, hi, cell) });

export function sheepParts() {
  return [
    part(M.WOOL, 0.042, [-0.38, -0.36, -0.54], [0.38, 0.42, 0.62], (x, y, z) => {
      const fleece = blend(
        ellipsoid(x, y, z, 0, 0, -0.04, 0.28, 0.27, 0.42),
        ellipsoid(x, y, z, 0, 0.24, 0.42, 0.11, 0.1, 0.12),
        0.05,
      );
      return fleece - 0.024 * sin(x * 19) * sin(y * 19 + 1) * sin(z * 19);
    }),
    part(M.COAL, 0.032, [-0.32, -0.14, 0.28], [0.32, 0.3, 0.8], (x, y, z) =>
      min(
        ellipsoid(x, y, z, 0, 0.09, 0.54, 0.105, 0.13, 0.18),
        capsule(x, y, z, [0.08, 0.15, 0.46], [0.26, 0.1, 0.42], 0.045, 0.03),
      ),
    ),
  ];
}

const antlers = (x, y, z, width, height) =>
  limbs(
    0.015,
    [[0.04, 0, 0], [0.55 * width, 0.5 * height, -0.1], 0.032, 0.028],
    [[0.55 * width, 0.5 * height, -0.1], [0.7 * width, height, 0.02], 0.028, 0.022],
    [[0.45 * width, 0.42 * height, -0.08], [0.4 * width, 0.72 * height, 0.12], 0.026, 0.022],
    [[0.55 * width, 0.5 * height, -0.1], [width, 0.74 * height, -0.14], 0.026, 0.022],
  )(x, y, z);

export function deerParts() {
  return [
    part(M.FAWN, 0.04, [-0.32, -0.28, -0.62], [0.32, 0.76, 0.88], (x, y, z) => {
      const body = limbs(
        0.08,
        [[0, 0, -0.34], [0, 0.01, 0.28], 0.2, 0.2],
        [[0, 0.08, 0.32], [0, 0.44, 0.52], 0.13, 0.09],
        [[0, 0.46, 0.52], [0, 0.4, 0.76], 0.1, 0.055],
      )(x, y, z);
      return min(body, capsule(x, y, z, [0.06, 0.52, 0.46], [0.23, 0.58, 0.4], 0.045, 0.028));
    }),
    part(M.CRM, 0.03, [-0.44, 0.44, 0.24], [0.44, 1.1, 0.72], (x, y, z) =>
      antlers(x, y - 0.52, z - 0.48, 0.34, 0.5),
    ),
    part(M.CRM, 0.034, [-0.14, -0.04, -0.7], [0.14, 0.26, -0.42], (x, y, z) =>
      ellipsoid(x, y, z, 0, 0.1, -0.55, 0.07, 0.1, 0.08),
    ),
  ];
}

export function rabbitParts(horned = false) {
  const parts = [
    part(M.FAWN, 0.03, [-0.24, -0.24, -0.36], [0.24, 0.62, 0.4], (x, y, z) => {
      let d = blend(
        ellipsoid(x, y, z, 0, 0, -0.07, 0.15, 0.16, 0.23),
        ellipsoid(x, y, z, 0.1, -0.05, -0.15, 0.08, 0.12, 0.13),
        0.04,
      );
      d = blend(d, ellipsoid(x, y, z, 0, 0.14, 0.18, 0.11, 0.11, 0.14), 0.05);
      return min(d, capsule(x, y, z, [0.045, 0.22, 0.14], [0.1, 0.52, 0.02], 0.045, 0.034));
    }),
    part(M.WOOL, 0.03, [-0.12, -0.1, -0.42], [0.12, 0.16, -0.18], (x, y, z) =>
      ellipsoid(x, y, z, 0, 0.03, -0.3, 0.08, 0.08, 0.08),
    ),
  ];
  if (horned)
    parts.push(
      part(M.CRM, 0.028, [-0.4, 0.14, 0.04], [0.4, 0.66, 0.42], (x, y, z) =>
        antlers(x, y - 0.21, z - 0.24, 0.3, 0.38),
      ),
    );
  return parts;
}

export function boarParts() {
  return [
    part(M.HIDE, 0.042, [-0.34, -0.36, -0.52], [0.34, 0.42, 0.84], (x, y, z) => {
      const body = blend(
        ellipsoid(x, y, z, 0, 0, -0.04, 0.23, 0.24, 0.43),
        ellipsoid(x, y, z, 0, 0.06, 0.2, 0.21, 0.26, 0.26),
        0.08,
      );
      const head = blend(body, capsule(x, y, z, [0, 0.02, 0.4], [0, -0.1, 0.72], 0.17, 0.08), 0.06);
      return min(head, capsule(x, y, z, [0.09, 0.16, 0.42], [0.17, 0.3, 0.4], 0.05, 0.03));
    }),
    part(M.COAL, 0.036, [-0.12, 0.12, -0.48], [0.12, 0.5, 0.42], (x, y, z) =>
      limbs(
        0.03,
        [[0, 0.24, -0.36], [0, 0.31, 0.04], 0.045, 0.065],
        [[0, 0.31, 0.04], [0, 0.32, 0.3], 0.065, 0.05],
      )(x, y, z),
    ),
    part(M.CRM, 0.026, [-0.24, -0.2, 0.52], [0.24, 0.16, 0.86], (x, y, z) =>
      capsule(x, y, z, [0.08, -0.1, 0.66], [0.17, 0.06, 0.72], 0.034, 0.024),
    ),
  ];
}

export function unicornParts() {
  return [
    part(M.WOOL, 0.04, [-0.3, -0.3, -0.6], [0.3, 0.84, 0.94], (x, y, z) => {
      const body = limbs(
        0.08,
        [[0, 0, -0.3], [0, 0, 0.28], 0.22, 0.21],
        [[0, 0.1, 0.32], [0, 0.5, 0.54], 0.15, 0.1],
        [[0, 0.52, 0.54], [0, 0.38, 0.82], 0.11, 0.07],
      )(x, y, z);
      return min(body, capsule(x, y, z, [0.05, 0.6, 0.5], [0.09, 0.74, 0.46], 0.04, 0.026));
    }),
    part(M.FAE, 0.036, [-0.18, -0.46, -0.94], [0.18, 0.84, 0.6], (x, y, z) =>
      min(
        limbs(
          0.03,
          [[0, 0.68, 0.5], [0, 0.44, 0.34], 0.07, 0.09],
          [[0, 0.44, 0.34], [0, 0.16, 0.2], 0.09, 0.06],
        )(x, y, z),
        limbs(
          0.03,
          [[0, 0.1, -0.5], [0, 0.02, -0.7], 0.06, 0.09],
          [[0, 0.02, -0.7], [0, -0.34, -0.78], 0.09, 0.04],
        )(x, y, z),
      ),
    ),
    part(M.GLD, 0.028, [-0.1, 0.52, 0.56], [0.1, 1.18, 0.98], (x, y, z) =>
      capsule(x, y, z, [0, 0.6, 0.66], [0, 1.08, 0.88], 0.05, 0.022),
    ),
  ];
}

export function gooseParts() {
  return [
    part(M.WOOL, 0.034, [-0.24, -0.22, -0.52], [0.24, 0.32, 0.74], (x, y, z) =>
      limbs(
        0.06,
        [[0, 0, -0.12], [0, 0, 0.1], 0.15, 0.14],
        [[0, 0.02, -0.2], [0, 0.05, -0.44], 0.1, 0.05],
        [[0, 0.03, 0.16], [0, 0.13, 0.52], 0.08, 0.05],
        [[0, 0.14, 0.54], [0, 0.14, 0.6], 0.075, 0.07],
      )(x, y, z),
    ),
    part(M.GLD, 0.028, [-0.1, 0.02, 0.56], [0.1, 0.24, 0.86], (x, y, z) =>
      capsule(x, y, z, [0, 0.13, 0.64], [0, 0.1, 0.78], 0.045, 0.026),
    ),
  ];
}

export function wyrmlingParts() {
  return [
    part(M.DRAKE, 0.036, [-0.24, -0.26, -1.06], [0.24, 0.48, 0.88], (x, y, z) => {
      const body = limbs(
        0.06,
        [[0, 0, 0.2], [0, -0.04, -0.24], 0.16, 0.12],
        [[0, -0.04, -0.24], [0, 0.04, -0.94], 0.11, 0.032],
        [[0, 0.05, 0.26], [0, 0.22, 0.46], 0.1, 0.085],
        [[0, 0.26, 0.5], [0, 0.2, 0.74], 0.105, 0.06],
      )(x, y, z);
      return min(body, capsule(x, y, z, [0.09, -0.1, 0.1], [0.14, -0.2, -0.06], 0.05, 0.035));
    }),
    part(M.GLD, 0.03, [-0.2, -0.24, -0.4], [0.2, 0.56, 0.64], (x, y, z) =>
      min(
        ellipsoid(x, y, z, 0, -0.09, 0.02, 0.1, 0.1, 0.26),
        capsule(x, y, z, [0.05, 0.32, 0.48], [0.11, 0.48, 0.32], 0.036, 0.024),
      ),
    ),
  ];
}

export function faerieParts() {
  return [
    part(M.FAE, 0.028, [-0.2, -0.36, -0.24], [0.2, 0.12, 0.16], (x, y, z) =>
      capsule(x, y, z, [0, 0.03, 0], [0, -0.2, -0.05], 0.06, 0.115),
    ),
    part(M.GLD, 0.028, [-0.18, 0.02, -0.24], [0.18, 0.44, 0.14], (x, y, z) =>
      min(
        ellipsoid(x, y, z, 0, 0.21, -0.04, 0.12, 0.12, 0.1),
        ellipsoid(x, y, z, 0, 0.34, -0.05, 0.05, 0.055, 0.05), // a bun
      ),
    ),
    part(M.CRM, 0.026, [-0.32, -0.58, -0.26], [0.32, 0.32, 0.26], (x, y, z) =>
      min(
        ellipsoid(x, y, z, 0, 0.17, 0.03, 0.095, 0.095, 0.085),
        min(
          capsule(x, y, z, [0.05, 0.02, 0.01], [0.2, -0.05, 0.12], 0.034, 0.028),
          capsule(x, y, z, [0.045, -0.26, -0.06], [0.06, -0.48, -0.16], 0.036, 0.028),
        ),
      ),
    ),
  ];
}

/* ---------- Knights ---------- */
export function knightParts() {
  return [
    part(M.CLOTH, 0.036, [-0.28, -0.32, -0.24], [0.28, 0.36, 0.24], (x, y, z) =>
      blend(
        capsule(x, y, z, [0, -0.02, 0], [0, 0.2, 0], 0.16, 0.15),
        ellipsoid(x, y, z, 0, -0.17, 0, 0.21, 0.1, 0.17),
        0.05,
      ),
    ),
    part(M.STEEL, 0.034, [-0.34, 0.14, -0.22], [0.34, 0.76, 0.24], (x, y, z) =>
      min(
        ellipsoid(x, y, z, 0, 0.5, 0, 0.15, 0.18, 0.16),
        ellipsoid(x, y, z, 0.21, 0.26, 0, 0.09, 0.08, 0.09),
      ),
    ),
    part(M.COAL, 0.024, [-0.18, 0.42, 0.02], [0.18, 0.6, 0.22], (x, y, z) =>
      ellipsoid(x, y, z, 0, 0.51, 0.12, 0.12, 0.03, 0.06),
    ),
    part(M.CLOTH, 0.032, [-0.12, 0.54, -0.42], [0.12, 0.98, 0.14], (x, y, z) =>
      limbs(
        0.03,
        [[0, 0.66, 0.02], [0, 0.84, -0.08], 0.045, 0.07],
        [[0, 0.84, -0.08], [0, 0.66, -0.3], 0.07, 0.035],
      )(x, y, z),
    ),
  ];
}
/** An arm held straight out along +z, with a sword in line with it. */
export function swordParts() {
  return [
    part(M.STEEL, 0.032, [-0.12, -0.12, -0.1], [0.12, 0.12, 1.2], (x, y, z) =>
      min(
        capsule(x, y, z, [0, 0, 0], [0, 0, 0.26], 0.065, 0.055),
        capsule(x, y, z, [0, 0, 0.36], [0, 0, 1.1], 0.042, 0.026),
      ),
    ),
    part(M.GLD, 0.028, [-0.2, -0.1, 0.24], [0.2, 0.1, 0.46], (x, y, z) =>
      capsule(x, y, z, [0, 0, 0.34], [0.13, 0, 0.36], 0.04, 0.034),
    ),
  ];
}
export function shieldParts() {
  return [
    part(M.CRM, 0.032, [-0.26, -0.36, -0.12], [0.26, 0.28, 0.12], (x, y, z) =>
      ellipsoid(x, y, z, 0, 0, 0, 0.2 * (1 - 0.7 * clamp(-y / 0.36)) + 0.02, 0.28, 0.05),
    ),
    part(M.CLOTH, 0.028, [-0.2, -0.26, -0.04], [0.2, 0.22, 0.14], (x, y, z) =>
      min(
        capsule(x, y, z, [0, 0.14, 0.045], [0, -0.18, 0.045], 0.032, 0.032),
        capsule(x, y, z, [0, 0.05, 0.045], [0.11, 0.05, 0.035], 0.032, 0.032),
      ),
    ),
  ];
}

/** A straight leg of unit length and radius, hanging down from its joint. */
export const legGeometry = (material) =>
  plain(new CylinderGeometry(1, 0.8, 1, 6).translate(0, -0.5, 0), material);

/** One feather: unit length along +x, shaped by the logo's blade() outline. */
export function bladeGeometry() {
  const P = [],
    N = [],
    U = [],
    I = [],
    H = [0, 0.08, 0.2, 0.38, 0.56, 0.7, 0.82, 0.92, 1],
    T = [-1, -0.5, 0, 0.5, 1];
  const w = (h) =>
    (0.5 + 0.5 * min(1, h * 2.6)) *
    (1 - 0.86 * clamp((h - 0.55) / 0.45) ** 1.9) *
    (h > 0.99 ? 0.3 : 1);
  for (const s of [1, -1]) {
    const o = P.length / 3;
    H.forEach((h) =>
      T.forEach((t) => {
        P.push(h, s * sqrt(1 - t * t * 0.98), t * w(h));
        const l = hypot(1, t * 0.5);
        N.push(0, s / l, (t * 0.5) / l);
        U.push(h, t);
      }),
    );
    for (let i = 0; i < H.length - 1; i++)
      for (let j = 0; j < 4; j++) {
        const a = o + i * 5 + j,
          b = a + 5;
        s > 0 ? I.push(a, a + 1, b, b, a + 1, b + 1) : I.push(a, b, a + 1, b, b + 1, a + 1);
      }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new Float32BufferAttribute(U, 2));
  g.setAttribute('aAo', new Float32BufferAttribute(new Float32Array(P.length / 3).fill(1), 1));
  g.setIndex(I);
  return g;
}
export function plain(g, m) {
  // give a stock three geometry the attributes the shader reads
  const n = g.attributes.position.count;
  g.setAttribute('aAo', new Float32BufferAttribute(new Float32Array(n).fill(1), 1));
  if (m !== undefined)
    g.setAttribute('aMat', new Float32BufferAttribute(new Float32Array(n).fill(m), 1));
  return g;
}
