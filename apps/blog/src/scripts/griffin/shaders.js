/* GLSL for the hunt. Everything is drawn into a small target, one texel per chunky pixel. */
import { FOREST, HILL, MEADOW } from './land.js';
import { HO, M } from './model.js';

const EYE_CENTER = 'vec3(.215,.985,.600)';
const INK = 'vec3(.035,.094,.067)';

// Two outputs: color, and depth plus an id that the outline pass reads.
const COMMON = /* glsl */ `
  layout(location = 0) out vec4 outColor;
  layout(location = 1) out vec4 outDepth;
  float bayer(vec2 p) {
    ivec2 q = ivec2(p) & 3;
    int a[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
    return (float(a[q.y * 4 + q.x]) + .5) / 16. - .5;
  }
  vec4 pack(float z, float id) {
    float d = clamp(z / 90., 0., .9999) * 255.;
    return vec4(floor(d) / 255., fract(d), id / 255., 1.);
  }`;

/** Griffin, prey, knights and sparks: lit from the upper left, then snapped to a color ramp. */
export const creature = {
  vertexShader: /* glsl */ `
    in float aMat, aAo;
    out vec3 vLocal, vNormal, vView;
    out vec2 vUv;
    out float vAo;
    flat out float vMat, vIndex;
    void main() {
      vLocal = position; vUv = uv; vAo = aAo; vMat = aMat; vIndex = 0.;
      vec4 p = vec4(position, 1.);
      vec3 n = normal;
      #ifdef USE_INSTANCING
        mat3 im = mat3(instanceMatrix);
        p = instanceMatrix * p;
        n = im * (n / max(vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2])), 1e-6));
        vIndex = float(gl_InstanceID);
      #endif
      vec4 view = modelViewMatrix * p;
      vNormal = normalMatrix * n; vView = view.xyz;
      gl_Position = projectionMatrix * view;
    }`,
  fragmentShader:
    COMMON +
    /* glsl */ `
    uniform sampler2D uPalette;
    uniform float uId;
    uniform vec3 uMoon;
    in vec3 vLocal, vNormal, vView;
    in vec2 vUv;
    in float vAo;
    flat in float vMat, vIndex;

    // Overlapping feathers down the chest: returns their height, and the shadow under each tip.
    float scales(vec2 q, out float shadow) {
      float h = 0., row = ceil(q.y);
      bool done = false;
      shadow = 1.;
      for (int k = 1; k >= 0; k--) {
        float r = row + float(k), x = fract(q.x + .5 * mod(r, 2.)) - .5, y = r - q.y;
        float reach = 1.55 - 1.7 * pow(abs(x), 1.35);
        bool inside = y < reach && !done;
        if (inside) h = .35 + .65 * y / 1.55 - x * x;
        if (k == 1 && !inside) shadow = .55 + .45 * smoothstep(0., .42, y - reach);
        if (inside) done = true;
      }
      return h;
    }

    void main() {
      int m = int(vMat + .5);
      bool feather = m >= ${M.W1} && m <= ${M.W3};
      vec3 N = normalize(vNormal), V = normalize(-vView), L = normalize(vec3(-.5, .80, .60));
      float gain = 1., shine = .04, power = 16., detail = 0., shadow = 1.;
      if (m == ${M.FUR}) { gain = 1.12; shine = .10; }
      if (m == ${M.GLD}) { shine = .42; power = 42.; }
      if (m == ${M.CLW}) { gain = .8; shine = .7; power = 50.; }
      if (m == ${M.CRM} || m == ${M.HEAD} || m == ${M.RUFF} || m == ${M.W1}) gain = 1.10;
      if (m == ${M.W2}) gain = 1.05;
      if (feather && vUv.x > 0.) {
        detail = .16 * smoothstep(.25, .95, vUv.x) - .10 + (vUv.y > 0. ? -.07 : .04)
          - .15 * smoothstep(.66, 1., abs(vUv.y)) + .05 * (mod(vIndex, 2.) - .5);
      }
      if (m == ${M.RUFF}) {
        float h = scales(vec2(atan(vLocal.x, -(vLocal.y - .1)) * 2.35, vLocal.z * 7.2), shadow);
        detail = .10 * (h - .45);
      }
      float diffuse = clamp(dot(N, L) * .72 + .28, 0., 1.), sky = .5 + .5 * N.y;
      float base = (.72 * diffuse + .22 * sky) * (.40 + .60 * vAo) + .03;
      float rim = pow(clamp(1. - dot(N, V), 0., 1.), 2.2) * clamp(dot(N, uMoon) + .2, 0., 1.);
      float tone = base * gain * shadow + detail * (.45 + .55 * base) + .34 * rim * vAo
        + shine * pow(clamp(dot(N, normalize(L + V)), 0., 1.), power);
      if (feather) tone = max(tone, .30 + tone * .45 + detail * .7); // light passes through feathers
      if (m >= ${M.WOOL} && m < ${M.COAL}) tone = tone * .75 + .28; // prey glows a little
      if (m == ${M.FAE}) tone = tone * .5 + .5; // and faeries glow a lot
      tone += bayer(gl_FragCoord.xy) * .07;
      vec3 color = texelFetch(uPalette, ivec2(clamp(floor(tone * 6.), 0., 5.), m), 0).rgb;

      vec3 q = vec3(abs(vLocal.x), vLocal.y + ${HO[1]}, vLocal.z + ${HO[2]}), eye = ${EYE_CENTER};
      if (m == ${M.HEAD} && q.y < 1.06 + .3 * (q.x - .2)
        && length((q - eye - vec3(0., -.005, -.02)) * vec3(1., 1.55, .62)) < .118) color = ${INK};
      if (m == ${M.EYE}) {
        vec3 d = normalize(q - eye), gaze = normalize(vec3(.80, -.02, .60));
        float a = degrees(acos(clamp(dot(d, gaze), -1., 1.)));
        color = a < 24. ? vec3(.03, .06, .045)
          : a < 54. ? texelFetch(uPalette, ivec2(d.y < -.1 ? 3 : 2, m), 0).rgb : ${INK};
        if (d.y > .50 - .42 * d.z) color = ${INK}; // the brow cuts across the eye
        else if (dot(d, normalize(gaze + vec3(-.25, .20, -.25))) > .972) color = vec3(1.);
      }
      outColor = vec4(color, 1.);
      outDepth = pack(-vView.z, uId);
    }`,
};

const landFragment =
  COMMON +
  /* glsl */ `
  uniform sampler2D uLand;
  uniform vec3 uEye;
  in vec3 vWorld;
  in float vTone, vDepth;
  void main() {
    float fog = 1. - exp(-max(length(vWorld - uEye) - 12., 0.) * .030);
    float low = smoothstep(3.2, -2.6, vWorld.y);
    float tone = mix(vTone, mix(4.6, 6.1, low * .8), clamp(fog * .92 + low * .38, 0., 1.));
    tone = floor(tone + .5 + bayer(gl_FragCoord.xy) * .224);
    outColor = vec4(texelFetch(uLand, ivec2(clamp(tone, 0., 8.), 0), 0).rgb, 1.);
    outDepth = pack(vDepth, 0.);
  }`;

export const ground = {
  vertexShader:
    HILL +
    MEADOW +
    /* glsl */ `
    uniform vec3 uCenter;
    out vec3 vWorld;
    out float vTone, vDepth;
    void main() {
      vec3 p = position;
      p.xz += floor(uCenter.xz / 2.) * 2.;
      p.y = hill(p.xz);
      vWorld = p; vTone = 1. + 3.2 * meadow(p.xz); // grass catches the moonlight
      vec4 view = viewMatrix * vec4(p, 1.);
      vDepth = -view.z;
      gl_Position = projectionMatrix * view;
    }`,
  fragmentShader: landFragment,
};

export const pines = {
  vertexShader:
    HILL +
    /* glsl */ `
    uniform vec3 uCenter;
    in vec4 aTree; // x, z, scale, turn
    in float aTone;
    out vec3 vWorld;
    out float vTone, vDepth;
    void main() {
      vec2 base = aTree.xy + floor((uCenter.xz - aTree.xy) / ${FOREST}. + .5) * ${FOREST}.;
      float c = cos(aTree.w), s = sin(aTree.w);
      vec3 p = position * vec3(1.15, 1., 1.15) * aTree.z;
      p.xz = mat2(c, s, -s, c) * p.xz + base;
      p.y += hill(base) - .1;
      vWorld = p; vTone = aTone + (aTree.z - 1.) * .8;
      vec4 view = viewMatrix * vec4(p, 1.);
      vDepth = -view.z;
      gl_Position = projectionMatrix * view;
    }`,
  fragmentShader: landFragment,
};

/** A dark patch on the grass under each animal, which shows how high it is. */
export const shadow = {
  vertexShader:
    HILL +
    /* glsl */ `
    in vec3 aSpot; // x, z, radius
    out vec3 vWorld;
    out float vDepth;
    void main() {
      vec2 p = position.xz * aSpot.z + aSpot.xy;
      vWorld = vec3(p.x, hill(p) + .07, p.y);
      vec4 view = viewMatrix * vec4(vWorld, 1.);
      vDepth = -view.z;
      gl_Position = projectionMatrix * view;
    }`,
  fragmentShader:
    COMMON +
    /* glsl */ `
    uniform sampler2D uLand;
    in vec3 vWorld;
    in float vDepth;
    void main() {
      outColor = vec4(texelFetch(uLand, ivec2(0, 0), 0).rgb, 1.);
      outDepth = pack(vDepth, 0.);
    }`,
};

export const sky = {
  vertexShader: /* glsl */ `
    uniform vec2 uTan;
    uniform mat3 uCamera;
    out vec3 vDirection;
    void main() {
      vDirection = uCamera * vec3(position.xy * uTan, -1.);
      gl_Position = vec4(position.xy, 0., 1.);
    }`,
  fragmentShader:
    COMMON +
    /* glsl */ `
    uniform sampler2D uLand, uMoonRamp;
    uniform float uTime;
    uniform vec3 uMoonDirection;
    uniform float uMoonRadius;
    in vec3 vDirection;
    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3. - 2. * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
        mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    void main() {
      vec3 d = normalize(vDirection);
      float up = degrees(asin(d.y)), across = degrees(atan(d.x, -d.z)), dither = bayer(gl_FragCoord.xy);
      vec3 right = normalize(cross(vec3(0, 1, 0), uMoonDirection));
      vec2 q = vec2(dot(d, right), dot(d, cross(uMoonDirection, right))) / uMoonRadius;
      float r = length(q);
      float cloud = noise(vec2(across * .11 + uTime * .05, up * .55)) * .6
        + noise(vec2(across * .27 + uTime * .08, up * 1.3)) * .4;
      cloud = smoothstep(.50, .66, cloud) * smoothstep(-2., 3., up) * smoothstep(26., 8., up);
      if (r < 1.) {
        vec3 craters[5] = vec3[5](vec3(-.35, .30, .26), vec3(.28, .42, .16), vec3(.10, -.30, .32),
          vec3(-.45, -.35, .15), vec3(.55, -.10, .14));
        float crater = 0.;
        for (int i = 0; i < 5; i++)
          crater += smoothstep(craters[i].z, craters[i].z * .7, length(q - craters[i].xy));
        float tone = 2.9 - .9 * crater - .9 * smoothstep(.2, 1.1, length(q - vec2(-.25, .3))) - 1.3 * cloud;
        outColor = vec4(texelFetch(uMoonRamp, ivec2(clamp(floor(tone + .5 + dither * .7), 0., 3.), 0), 0).rgb, 1.);
      } else {
        float tone = mix(5.5, 1.1, smoothstep(-3., 28., up)) + 1.7 * exp(-max(r - 1., 0.) * 1.5) + cloud * 1.1;
        vec2 grid = vec2(across, up) * 1.15;
        float seed = hash(floor(grid) + 7.);
        bool star = up > 6. && seed > .965 && cloud < .2 && length(fract(grid) - .5) < .11
          && fract(seed * 91. + uTime * .12) > .18;
        if (star) tone = 8.;
        outColor = vec4(texelFetch(uLand, ivec2(clamp(floor(tone + .5 + dither * .49), 0., 8.), 0), 0).rgb, 1.);
      }
      outDepth = pack(89., 0.);
    }`,
};

/** Inks a one-pixel outline wherever a creature passes in front of something. */
export const outline = {
  vertexShader: `void main() { gl_Position = vec4(position.xy, 0., 1.); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D uColor, uDepth;
    out vec4 outColor;
    vec2 read(ivec2 p) {
      vec4 g = texelFetch(uDepth, clamp(p, ivec2(0), textureSize(uDepth, 0) - 1), 0);
      return vec2((floor(g.r * 255. + .5) + g.g) / 255. * 90., floor(g.b * 255. + .5));
    }
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy);
      ivec2 around[4] = ivec2[4](ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1));
      vec2 here = read(p);
      float ink = 0.;
      for (int i = 0; i < 4; i++) {
        vec2 there = read(p + around[i]);
        if (there.y > 0.)
          ink = max(ink, here.y == there.y ? .62 * step(.34, here.x - there.x) : step(.12, here.x - there.x));
      }
      outColor = vec4(mix(texelFetch(uColor, p, 0).rgb, ${INK}, ink), 1.);
    }`,
};
