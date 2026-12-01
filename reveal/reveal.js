// Liquid layer reveal, version 2: a fabricated board in a dark
// studio, lit by a soft key light that follows the cursor. Under the cursor
// a clear liquid dissolves the board, and you look down into it: the
// featured copper layers float as separate sheets in a smoked-glass
// dielectric, with parallax, depth fog, soft shadows and caustics, and
// signal pulses running along the traces.
//
//   import { mountReveal } from './reveal.js';
//   const r = mountReveal(canvas, 'boards/h264/manifest.json', { mask: 'black' });
//   await r.ready;          // textures loaded, first frame drawn
//   r.set({ mask: 'green' }); // change options live
//   r.destroy();
//
// Vanilla WebGL2, no dependencies, no build step. The data comes from the
// xt_reveal crate (manifest.json, one greyscale PNG per layer, one 16-bit
// signal field per featured layer); the options are listed in README.md.

const MASKS = {
  green: { color: '#0b4a2a', rough: 0.3 },
  black: { color: '#0b0c0d', rough: 0.46 },
  blue: { color: '#0f3478', rough: 0.3 },
  red: { color: '#7c1515', rough: 0.3 },
  white: { color: '#dfe1dc', rough: 0.36 },
  purple: { color: '#361b5f', rough: 0.3 },
};

const DEFAULTS = {
  mask: 'green', // a preset name above, or a CSS hex colour
  gloss: null, // 0 (matte) .. 1 (glossy); null takes the preset's
  silk: '#efeee8',
  finish: 'enig', // 'enig' (gold) or 'hasl' (silver)
  layers: null, // null: the manifest's featured layers; 'all'; or layer numbers, top is 1
  separation: 1.0, // exaggeration of the depth between copper layers
  tilt: 9, // degrees the board tilts toward the cursor
  fov: 24, // vertical field of view, degrees
  padding: 0.1, // empty border around the board, fraction of the canvas
  background: 'studio', // 'studio': a dark stage; null: transparent canvas; or a CSS hex colour
  shadow: 0.6, // drop-shadow strength
  exposure: 1.0,
  bloom: 1.0, // 0 turns the glow on highlights off
  grain: 1.0, // film grain strength (0 off)
  signals: true, // light pulses along the revealed traces
  pulseColor: '#8fe3ff',
  intro: true, // the board resolves from darkness under a sweeping light on load
  maxDpr: 2, // device-pixel-ratio cap
  textureSize: 0, // long side of the layer textures; 0 picks from the screen
  radius: 0.11, // liquid blob radius, fraction of the board's long side
  decay: 1.1, // seconds the liquid takes to fade (time constant)
  idle: true, // play a gentle scripted path while nobody points at the board
  demo: false, // always follow the scripted path (for screenshots)
  time: null, // seconds: simulate to this time on the scripted path, then freeze
  reducedMotion: 'auto', // 'auto' follows prefers-reduced-motion; true or false forces it
  captureTouch: false, // true: touch drags reveal instead of scrolling the page
  adaptive: true, // lower the render resolution while frames are slow
  onError: null, // called with an Error if loading fails
};

const STEP = 1 / 60; // fixed simulation step, seconds
const MAXL = 12; // most copper layers the shader takes

// ---------------------------------------------------------------- shaders --

const VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
precision highp usampler2DArray;
in vec2 vUv;
out vec4 outColor;
`;

// Packs outline, holes, top mask openings and top silk into one RGBA texture.
const FS_PACK = HEAD + `
uniform sampler2DArray uSrc;
void main() {
  outColor = vec4(texture(uSrc, vec3(vUv, 0.0)).r, texture(uSrc, vec3(vUv, 1.0)).r,
                  texture(uSrc, vec3(vUv, 2.0)).r, texture(uSrc, vec3(vUv, 3.0)).r);
}`;

// Relief source: top copper, silk, outline, holes, downsampled.
const FS_RELIEF_SRC = HEAD + `
uniform sampler2D uStruct;
uniform sampler2DArray uCopper;
uniform float uLod;
void main() {
  vec4 s = textureLod(uStruct, vUv, uLod);
  float cu = textureLod(uCopper, vec3(vUv, 0.0), uLod).r;
  outColor = vec4(cu, s.a, s.r, s.g);
}`;

// Separable Gaussian with a sigma per channel (in texels).
const FS_BLUR = HEAD + `
uniform sampler2D uSrc;
uniform vec2 uDir;
uniform vec4 uSigma;
uniform float uStep;
void main() {
  vec4 acc = vec4(0.0), wsum = vec4(0.0);
  for (int i = -12; i <= 12; i++) {
    float x = float(i) * uStep;
    vec4 w = exp(-x * x / (2.0 * uSigma * uSigma));
    acc += w * texture(uSrc, vUv + uDir * x);
    wsum += w;
  }
  outColor = acc / wsum;
}`;

// ---- liquid simulation (stable fluids on a coarse grid, ink on a finer one)

const FS_CURL = HEAD + `
uniform sampler2D uVel;
uniform vec2 uTexel;
void main() {
  float l = texture(uVel, vUv - vec2(uTexel.x, 0)).y, r = texture(uVel, vUv + vec2(uTexel.x, 0)).y;
  float b = texture(uVel, vUv - vec2(0, uTexel.y)).x, t = texture(uVel, vUv + vec2(0, uTexel.y)).x;
  outColor = vec4(0.5 * (r - l - t + b), 0, 0, 1);
}`;

const FS_VEL = HEAD + `
uniform sampler2D uVel, uCurl;
uniform vec2 uTexel, uAspect, uPos, uForce;
uniform float uDt, uDiss, uRadius, uActive, uVort, uGrip;
void main() {
  vec2 v = texture(uVel, vUv).xy;
  vec2 back = vUv - uDt * v * uTexel;
  vec2 nv = texture(uVel, back).xy * uDiss;
  float cl = abs(texture(uCurl, vUv - vec2(uTexel.x, 0)).x), cr = abs(texture(uCurl, vUv + vec2(uTexel.x, 0)).x);
  float cb = abs(texture(uCurl, vUv - vec2(0, uTexel.y)).x), ct = abs(texture(uCurl, vUv + vec2(0, uTexel.y)).x);
  float c = texture(uCurl, vUv).x;
  vec2 g = vec2(cr - cl, ct - cb);
  g /= length(g) + 1e-5;
  nv += uDt * uVort * c * vec2(g.y, -g.x);
  vec2 d = (vUv - uPos) * uAspect;
  nv = mix(nv, uForce, uActive * uGrip * exp(-dot(d, d) / (uRadius * uRadius)));
  outColor = vec4(clamp(nv, -400.0, 400.0), 0, 1);
}`;

const FS_DIV = HEAD + `
uniform sampler2D uVel;
uniform vec2 uTexel;
void main() {
  float l = texture(uVel, vUv - vec2(uTexel.x, 0)).x, r = texture(uVel, vUv + vec2(uTexel.x, 0)).x;
  float b = texture(uVel, vUv - vec2(0, uTexel.y)).y, t = texture(uVel, vUv + vec2(0, uTexel.y)).y;
  outColor = vec4(0.5 * (r - l + t - b), 0, 0, 1);
}`;

const FS_JACOBI = HEAD + `
uniform sampler2D uP, uDiv;
uniform vec2 uTexel;
void main() {
  float l = texture(uP, vUv - vec2(uTexel.x, 0)).x, r = texture(uP, vUv + vec2(uTexel.x, 0)).x;
  float b = texture(uP, vUv - vec2(0, uTexel.y)).x, t = texture(uP, vUv + vec2(0, uTexel.y)).x;
  outColor = vec4(0.25 * (l + r + b + t - texture(uDiv, vUv).x), 0, 0, 1);
}`;

const FS_PROJECT = HEAD + `
uniform sampler2D uP, uVel;
uniform vec2 uTexel;
void main() {
  float l = texture(uP, vUv - vec2(uTexel.x, 0)).x, r = texture(uP, vUv + vec2(uTexel.x, 0)).x;
  float b = texture(uP, vUv - vec2(0, uTexel.y)).x, t = texture(uP, vUv + vec2(0, uTexel.y)).x;
  outColor = vec4(texture(uVel, vUv).xy - 0.5 * vec2(r - l, t - b), 0, 1);
}`;

// Ink: advected by the velocity, a little viscous spreading, decay plus a
// small constant erosion (thin parts vanish first, so trails break into
// droplets), and a deposit under the lagging cursor.
const FS_INK = HEAD + `
uniform sampler2D uInk, uVel;
uniform vec2 uTexel, uVelTexel, uAspect, uPos;
uniform float uDt, uKeep, uErode, uRadius, uRate, uActive, uVisc;
void main() {
  vec2 v = texture(uVel, vUv).xy;
  vec2 back = vUv - uDt * v * uVelTexel;
  float h = texture(uInk, back).x;
  float n = texture(uInk, back + vec2(0, uTexel.y)).x + texture(uInk, back - vec2(0, uTexel.y)).x
          + texture(uInk, back + vec2(uTexel.x, 0)).x + texture(uInk, back - vec2(uTexel.x, 0)).x;
  h = mix(h, 0.25 * n, uVisc);
  h = h * uKeep - uErode * uDt;
  vec2 d = (vUv - uPos) * uAspect;
  float r2 = dot(d, d) / (uRadius * uRadius);
  h += uActive * uRate * uDt * exp(-r2) * (1.0 + 0.6 * exp(-4.0 * r2));
  outColor = vec4(clamp(h, 0.0, 1.6), 0, 0, 1);
}`;

// Calm mode (reduced motion, or no float render targets): the ink is a sum
// of soft blobs along the recent cursor trail, no feedback.
const FS_BALLS = HEAD + `
uniform vec4 uBalls[48];
uniform int uCount;
uniform vec2 uAspect;
uniform float uRadius;
void main() {
  float h = 0.0;
  for (int i = 0; i < 48; i++) {
    if (i >= uCount) break;
    vec2 d = (vUv - uBalls[i].xy) * uAspect;
    h += uBalls[i].z * exp(-dot(d, d) / (uRadius * uRadius * uBalls[i].w));
  }
  outColor = vec4(min(h, 1.6) / 1.6, 0, 0, 1);
}`;

// ---- the board

const FS_BOARD = HEAD + `
uniform sampler2D uStruct;      // r outline, g holes, b top mask openings, a top silk
uniform sampler2DArray uCopper; // one slice per copper layer, 0 is top
uniform sampler2D uRelief;      // blurred: r top copper, g silk, b outline, a holes
uniform sampler2D uShadow;      // heavily blurred outline (b)
uniform sampler2D uInk;         // liquid height
uniform usampler2DArray uSignal; // per featured layer: r distance, g label
uniform sampler2D uNoise;       // tiling fractal noise, for organic dissolve fronts

uniform vec3 uCam;     // camera position, board frame (mm, z up, top surface at 0)
uniform mat3 uRT;      // world to board rotation
uniform vec2 uTan;     // tan of the half field of view, x and y
uniform vec4 uVB;      // view box: x0, y1 (top), width, height (mm, board frame centred)
uniform vec2 uTexel;   // one layer texel in uv
uniform float uL;      // the board's long side, mm

// the layer model (depths in mm below the top surface, exaggerated)
uniform int uN;                 // copper layers
uniform float uZ[${MAXL}];       // depth of each copper layer
uniform float uCut[${MAXL}];     // the liquid level by which it has dissolved
uniform float uSlot[${MAXL}];    // featured slot (0..), or -1 for a plane film
uniform float uSig[${MAXL}];     // signal slice, or -1
uniform float uNF;              // featured layers
uniform float uZm, uDepth, uFloor;
uniform float uDepthIn;          // the stack's depth inside the liquid (deeper than the edge shows)
uniform float uH0, uHStep, uInkScale, uNoiseAmp;

// the key light: a softbox (board frame)
uniform vec3 uKeyC;             // centre
uniform vec3 uKeyN;             // facing (towards the board)
uniform vec3 uKeyU, uKeyV;      // half axes, mm
uniform float uKeyLe;           // radiance
uniform vec3 uMaskCol, uSilkCol, uFinishF0, uPulseCol;
uniform float uMaskRough, uFinishRough;
uniform float uTime, uSigOn, uSigUnit;
uniform vec2 uSigSize;
uniform vec4 uBg;               // background colour (linear), alpha 0 = transparent
uniform float uStudio;          // 1: draw the studio floor
uniform float uShadowK;
uniform float uDirect;          // 1: tone map here (no float render targets)
uniform float uExposure;
uniform float uDebug;

const float EMPTY = 1e6;

vec2 toUv(vec2 p) { return vec2((p.x - uVB.x) / uVB.z, (uVB.y - p.y) / uVB.w); }
float ink(vec2 uv) { return texture(uInk, uv).r * uInkScale; }

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// The liquid level at a board point: 0 at the rim of the liquid, +1 for
// every featured layer dissolved. The noise makes the dissolve fronts
// organic instead of concentric.
float level(vec2 p) {
  float h = ink(toUv(p));
  float n = textureLod(uNoise, p / uL * 1.7, 0.0).r - 0.5;
  return (h - uH0) / uHStep + uNoiseAmp * n * smoothstep(0.0, uH0 * 1.5, h);
}

// ---- lighting

vec3 toWorld(vec3 v) { return transpose(uRT) * v; }

// The dim rest of the studio, seen in reflections: a dark gradient, a faint
// cool strip on the right and a faint warm one on the left.
vec3 env(vec3 r, float rough) {
  r = normalize(toWorld(r));
  float soft = 0.05 + rough * 0.5;
  vec3 col = mix(vec3(0.002, 0.0022, 0.003), vec3(0.012, 0.013, 0.015), smoothstep(-0.3, 1.0, r.z));
  col += vec3(1.0, 0.96, 0.9) * 0.13 * smoothstep(0.55, 0.98, r.z); // a broad, dim ceiling bounce
  vec3 sc = normalize(vec3(0.62, -0.2, 1.0));
  float sd = abs(dot(r, normalize(cross(sc, vec3(0.0, 1.0, 0.0)))));
  col += vec3(0.5, 0.62, 0.8) * 0.5 * smoothstep(0.03 + soft, 0.03 - soft * 0.5, sd) * smoothstep(0.55, 0.9, dot(r, sc));
  vec3 sc2 = normalize(vec3(-0.75, 0.4, 1.0));
  float sd2 = abs(dot(r, normalize(cross(sc2, vec3(0.3, 1.0, 0.0)))));
  col += vec3(1.0, 0.9, 0.78) * 0.18 * smoothstep(0.05 + soft, 0.05 - soft * 0.5, sd2) * smoothstep(0.55, 0.9, dot(r, sc2));
  return col;
}

float fresnelS(float f0, float c) { return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }
vec3 fresnelV(vec3 f0, float c) { return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }

// Irradiance from the softbox on a surface with normal n at p. The box
// throws its light forward (a pool under it), falling off with distance.
float keyE(vec3 p, vec3 n) {
  vec3 d = uKeyC - p;
  float d2 = dot(d, d);
  vec3 l = d * inversesqrt(d2);
  float ce = max(dot(uKeyN, -l), 0.0);
  float A = 4.0 * length(uKeyU) * length(uKeyV);
  return uKeyLe * A * ce * ce * ce * ce * max(dot(n, l), 0.0) / (d2 + 0.3 * A);
}

// Radiance of the softbox seen from p along r, its edges blurred by the
// roughness of the reflecting surface (energy roughly kept).
float keySeen(vec3 p, vec3 r, float rough) {
  float dn = dot(r, uKeyN);
  if (dn >= -1e-3) return 0.0;
  float t = dot(uKeyC - p, uKeyN) / dn;
  if (t <= 0.0) return 0.0;
  vec3 x = p + r * t - uKeyC;
  float hu = length(uKeyU), hv = length(uKeyV);
  vec2 q = abs(vec2(dot(x, uKeyU) / hu, dot(x, uKeyV) / hv)) - vec2(hu, hv) + hv * 0.35;
  float sdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - hv * 0.35;
  float blur = hv * 0.06 + rough * rough * t * 1.3 + rough * hv * 1.2;
  float m = 1.0 - smoothstep(-blur * 0.6, blur * 1.4, sdf);
  return uKeyLe * m * (hu * hv) / ((hu + blur) * (hv + blur));
}

// Plastic: a diffuse base under a clear coat.
vec3 plastic(vec3 base, vec3 n, vec3 v, vec3 p, float rough, float specK, float shade) {
  float f = fresnelS(0.04, dot(n, v));
  vec3 r = reflect(-v, n);
  vec3 c = base * (keyE(p, n) * shade + 0.06) * (1.0 - f);
  c += f * specK * (vec3(1.0, 0.97, 0.93) * keySeen(p, r, rough) * shade + env(r, rough));
  return c;
}

// Metal: reflection coloured by f0, and a little diffuse for the grain.
vec3 metal(vec3 f0, vec3 n, vec3 v, vec3 p, float rough, float shade) {
  vec3 r = reflect(-v, n);
  vec3 F = fresnelV(f0, dot(n, v));
  vec3 c = F * (vec3(1.0, 0.97, 0.93) * keySeen(p, r, rough) * shade + env(r, rough));
  c += f0 * 0.05 * (keyE(p, n) * shade + 0.03);
  return c;
}

vec3 bumpN(vec2 g, float k) { return normalize(vec3(-g * k, 1.0)); }

vec2 gradCopper(vec2 uv, float k, float lod) {
  vec2 e = uTexel * exp2(lod) * 1.5;
  float l = textureLod(uCopper, vec3(uv - vec2(e.x, 0), k), lod).r, r = textureLod(uCopper, vec3(uv + vec2(e.x, 0), k), lod).r;
  float b = textureLod(uCopper, vec3(uv + vec2(0, e.y), k), lod).r, t = textureLod(uCopper, vec3(uv - vec2(0, e.y), k), lod).r;
  return vec2(r - l, t - b);
}

// A coverage value made crisp when magnified: the 0.5 contour, about one
// pixel wide, falling back to the plain coverage when minified. w is the
// value's screen-space derivative (taken in uniform control flow).
float crisp(float v, float w) {
  return clamp((v - 0.5) / clamp(w * 1.2, 1e-3, 1.0) + 0.5, 0.0, 1.0);
}

// FR-4: the glass weave shows faintly through the resin.
float weave(vec2 p) {
  vec2 q = p * 6.0;
  float a = sin(q.x * 3.14159) * 0.5 + 0.5, b = sin(q.y * 3.14159) * 0.5 + 0.5;
  float over = step(0.5, fract(floor(q.x) * 0.5 + floor(q.y) * 0.5));
  return mix(a, b, over);
}

// ---- signal pulses

uint uhash(uint x) {
  x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16;
  return x;
}

// Distance (mm), label and trace flag at a point of a signal slice: a
// bilinear blend of the valid texels around it.
vec3 sigAt(vec2 uv, float slice) {
  vec2 p = uv * uSigSize - 0.5;
  vec2 f = fract(p);
  ivec2 i0 = ivec2(floor(p));
  ivec2 hi = ivec2(uSigSize) - 1;
  float d = 0.0, w = 0.0, best = -1.0;
  uint lab = 0u;
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    uvec2 t = texelFetch(uSignal, ivec3(clamp(i0 + o, ivec2(0), hi), int(slice)), 0).rg;
    float wk = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y);
    if (t.r > 0u) {
      d += wk * float(t.r - 1u);
      w += wk;
      if (wk > best) { best = wk; lab = t.g; }
    }
  }
  if (w <= 0.0) return vec3(-1.0, 0.0, 0.0);
  return vec3(d / w * uSigUnit, float(lab & 0x7fffu), (lab & 0x8000u) != 0u ? 1.0 : 0.0);
}

// Sparse, quick pulses that run away from the pads and vias and fade.
float pulse(vec3 s) {
  if (s.x < 0.0 || s.z < 0.5) return 0.0;
  // spacing, speed and fade follow the board's size (22 mm, 46 mm/s and
  // 26 mm on a 120 mm board)
  float P = 0.18 * uL;      // between possible pulses of one source
  float V = 0.38 * uL;      // per second
  float u = s.x / P - uTime * V / P;
  float k = floor(u);
  float f = fract(u);
  uint h = uhash(uint(s.y) * 2654435761u + uint(int(k) + 100000) * 40503u);
  float on = step(float(h & 1023u) / 1023.0, 0.28);
  float head = pow(f, 5.0) * smoothstep(1.0, 0.96, f);
  return on * head * exp(-s.x / (0.22 * uL));
}

// How much of a layer is left at a liquid level: it thins out over most of
// a step, so deeper layers come through gradually, not as rings.
float presence(float lv, float cut) { return 1.0 - smoothstep(cut - 0.85, cut - 0.05, lv); }

// ---- looking into the liquid

// Radiance seen along a ray that enters the liquid at P (board frame,
// z = 0) with slope sl (mm across per mm down, already refracted). Walks
// the copper layers top to bottom through the smoked dielectric.
vec3 inside(vec2 P, vec2 sl, vec3 vB, float caust, float lvlP, float lvW) {
  vec3 C = vec3(0.0);
  float T = 1.0;
  // the solder mask's own cut wall, just under the surface
  {
    vec2 q = P + sl * uZm * 0.5;
    if (level(q) < 0.0) {
      vec3 pm = vec3(q, -uZm * 0.5);
      return plastic(uMaskCol * 0.3, normalize(vec3(-sl, 0.5)), vB, pm, 0.6, 0.3, 1.0);
    }
  }
  float rayK = sqrt(1.0 + dot(sl, sl)); // path length per mm of depth
  const vec3 FOG = vec3(0.012, 0.007, 0.003);  // amber resin, lit
  const float SIGMA = 0.13;                   // per mm of exaggerated depth
  float zPrev = 0.0;
  float above = 0.0; // cut of the featured layer above, for the barrels
  for (int k = 0; k < ${MAXL}; k++) {
    if (k >= uN) break;
    float z = uZ[k];
    // via barrels in the gap above this layer, while they are still there
    if (lvlP < above - 0.45) {
      for (int j = 1; j <= 2; j++) {
        float s = mix(zPrev, z, float(j) / 3.0);
        vec2 q = P + sl * s;
        vec4 st = textureLod(uStruct, toUv(q), 0.0);
        if (st.g > 0.5 && st.r > 0.5) {
          vec2 e = uTexel * 2.0;
          vec2 uq = toUv(q);
          float gx = textureLod(uStruct, uq + vec2(e.x, 0), 0.0).g - textureLod(uStruct, uq - vec2(e.x, 0), 0.0).g;
          float gy = textureLod(uStruct, uq - vec2(0, e.y), 0.0).g - textureLod(uStruct, uq + vec2(0, e.y), 0.0).g;
          vec3 n = length(vec2(gx, gy)) > 1e-4 ? normalize(vec3(-gx, -gy, 0.0)) : normalize(vec3(-sl, 0.0));
          vec3 pb = vec3(q, -s);
          vec3 col = metal(vec3(0.95, 0.62, 0.45), n, vB, pb, 0.35, 1.0) + vec3(0.03, 0.015, 0.008) * keyE(pb, vec3(0, 0, 1));
          float att = exp(-SIGMA * (s - zPrev) * rayK);
          return C + T * (att * col + (1.0 - att) * FOG * (0.2 + keyE(pb, vec3(0, 0, 1)) * 0.3));
        }
      }
    }
    vec2 q = P + sl * z;
    vec3 p3 = vec3(q, -z);
    float eHere = keyE(p3, vec3(0, 0, 1));
    float att = exp(-SIGMA * (z - zPrev) * rayK);
    C += T * (1.0 - att) * FOG * (0.15 + eHere * 0.6);
    T *= att;
    zPrev = z;
    vec2 uq = toUv(q);
    float lv = level(q);
    float slot = uSlot[k];
    float pres = presence(lv, uCut[k]);
    // a dissolved featured sheet lingers as a faint ghost of its traces for
    // a while, so the deep view still has layers floating above it
    float ghost = slot >= 0.0 && pres < 0.22 ? 0.22 * (1.0 - smoothstep(uCut[k] + 0.2, uCut[k] + 1.3, lv)) : 0.0;
    pres = max(pres, ghost);
    if (slot >= 0.0) above = uCut[k];
    if (pres <= 0.0) continue;
    vec4 st = textureLod(uStruct, uq, 0.0);
    float holeOpen = smoothstep(0.35, 0.65, st.g);
    if (slot < 0.0) {
      // a plane: a faint dark film, its clearances around the vias lighter
      float cu = textureLod(uCopper, vec3(uq, float(k)), 1.5).r;
      float a = 0.28 * cu * pres * (1.0 - holeOpen);
      C += T * a * vec3(0.01, 0.006, 0.004) * (0.3 + eHere);
      T *= 1.0 - a;
      continue;
    }
    // a featured copper sheet, in focus at the top of what is left
    float lod = ghost > 0.0 ? 0.5 : clamp((slot - max(lvlP - 0.35, 0.0)) * 1.1, 0.0, 2.5);
    float cuRaw = textureLod(uCopper, vec3(uq, float(k)), lod).r;
    float cu = lod < 0.3 ? smoothstep(0.3, 0.7, cuRaw) : cuRaw;
    float a = cu * pres * (1.0 - holeOpen);
    if (a > 0.001) {
      // traces and pads carry a signal field; the rest is pour, kept dark
      float si = uSig[k];
      vec3 sg3 = si >= 0.0 ? sigAt(uq, si) : vec3(0.0, 0.0, 1.0);
      float routed = sg3.x >= 0.0 ? 1.0 : 0.0;
      // pours are shown like planes: a dark film the routing below shows through
      a *= ghost > 0.0 ? routed : mix(0.4, 1.0, routed);
      // shadows: the intact board top and every sheet above that is left
      vec3 l = normalize(uKeyC - p3);
      vec2 toL = l.xy / max(l.z, 0.15);
      float sh = 1.0;
      // the light came in through the surface here: blocked by the intact
      // board, or focused by the meniscus into a bright crescent (a caustic)
      float lvE = level(q + toL * z);
      sh *= mix(0.1, 1.0, smoothstep(-0.05, 0.1, lvE));
      float focus = smoothstep(0.0, 0.12, lvE) * (1.0 - smoothstep(0.18, 0.55, lvE));
      int casters = 0;
      for (int j = ${MAXL} - 1; j >= 0; j--) {
        if (j >= k || uSlot[j] < 0.0) continue;
        if (casters++ >= 2) break;
        float gap = z - uZ[j];
        vec2 qs = q + toL * gap;
        float pj = presence(level(qs), uCut[j]);
        if (pj <= 0.0) continue;
        float cl = log2(max(1.0, gap * 0.35 / (uTexel.x * uVB.z)));
        float occ = textureLod(uCopper, vec3(toUv(qs), float(j)), clamp(cl, 0.0, 6.0)).r;
        sh *= 1.0 - 0.85 * occ * pj;
      }
      float c = clamp(1.0 + caust * z + focus * 1.6, 0.4, 3.5);
      vec3 f0 = mix(vec3(0.97, 0.53, 0.3), vec3(0.9, 0.47, 0.27), slot / max(uNF, 1.0));
      f0 *= mix(0.2, 1.0, routed);
      vec3 col = metal(f0, vec3(0, 0, 1), vB, p3, mix(0.7, 0.5, routed), sh * c * 0.55);
      col += f0 * vec3(0.05, 0.028, 0.016) * sh * c * eHere; // oxidised warmth
      // the thin edges of the foil catch the light
      float edge = clamp(cuRaw - textureLod(uCopper, vec3(uq, float(k)), lod + 1.8).r, 0.0, 1.0);
      col += f0 * edge * (0.25 + 0.6 * eHere * sh) * routed;
      col *= mix(0.45, 1.0, pres); // a ghost is dim
      // a thin hot line where the liquid is eating into this copper
      float fr = abs(lv - (uCut[k] - 0.45)) / max(lvW * 1.6, 1e-3);
      col += vec3(1.0, 0.74, 0.46) * 1.6 * (1.0 - smoothstep(0.0, 1.0, fr)) * step(ghost, 0.0) * routed;
      // signal pulses
      if (uSigOn > 0.5 && si >= 0.0) col += uPulseCol * pulse(sg3) * 5.0 * pres;
      if (uDebug > 0.5 && sg3.x >= 0.0) col = vec3(fract(sg3.x / 3.0), sg3.z, fract(sg3.y / 97.0));
      C += T * a * col;
      T *= 1.0 - a;
    }
    if (T < 0.01) break;
  }
  // the bottom of the board, seen from inside: resin glowing under the light
  vec3 pf = vec3(P + sl * uDepthIn, -uDepthIn);
  float att = exp(-SIGMA * (uDepthIn - zPrev) * rayK);
  float eF = keyE(pf, vec3(0, 0, 1));
  C += T * (1.0 - att) * FOG * (0.15 + eF * 0.6);
  T *= att;
  vec3 lF = normalize(uKeyC - pf);
  float lvF = level(pf.xy + lF.xy / max(lF.z, 0.15) * uDepthIn);
  float fF = smoothstep(-0.05, 0.1, lvF) * (1.0 + 1.6 * smoothstep(0.0, 0.12, lvF) * (1.0 - smoothstep(0.18, 0.55, lvF)));
  C += T * (uMaskCol * 0.2 + vec3(0.07, 0.04, 0.016)) * (0.05 + eF * fF * 0.35) * (0.9 + 0.1 * weave(pf.xy));
  return C;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 dW = normalize(vec3(ndc * uTan, -1.0));
  vec3 d = uRT * dW;
  vec3 vB = -d;
  if (d.z >= -1e-4) { outColor = vec4(0.0); return; }
  vec3 Pw = uCam + d * (-uCam.z / d.z);
  vec2 P = Pw.xy;
  vec2 slope = d.xy / -d.z; // mm across per mm down

  vec2 uv0 = toUv(P);
  float h0 = ink(uv0);
  float lv0 = level(P);
  vec4 s0 = texture(uStruct, uv0);
  float cu0 = texture(uCopper, vec3(uv0, 0.0)).r;
  vec4 sW = fwidth(s0);
  float cuW = fwidth(cu0);
  float lvW = max(fwidth(lv0), 1e-3);
  float edgeW = max(sW.r, 1e-3);
  float alpha = clamp((s0.r - 0.5) / edgeW + 0.5, 0.0, 1.0);
  vec3 col = vec3(0.0);
  bool onBoard = s0.r > 0.02;

  // the liquid surface: flat inside, a meniscus at the rim
  vec2 ie = vec2(1.6 / 384.0);
  vec2 hg = vec2(0.0);
  float lap = 0.0;
  if (h0 > 0.01) {
    float hx1 = ink(uv0 + vec2(ie.x, 0)), hx0 = ink(uv0 - vec2(ie.x, 0));
    float hy1 = ink(uv0 - vec2(0, ie.y)), hy0 = ink(uv0 + vec2(0, ie.y));
    float ex = ie.x * uVB.z, ey = ie.y * uVB.w;
    hg = vec2((hx1 - hx0) / (2.0 * ex), (hy1 - hy0) / (2.0 * ey));
    lap = (hx1 + hx0 - 2.0 * h0) / (ex * ex) + (hy1 + hy0 - 2.0 * h0) / (ey * ey);
  }
  // meniscus: the surface rises over the first part of the level
  float mt = clamp((lv0 + 0.12) / 0.57, 0.0, 1.0);
  vec2 sg = hg / uHStep * (6.0 * mt * (1.0 - mt) / 0.57) * uL * 0.0075; // surface slope
  bool liquid = lv0 > 0.0 && onBoard;

  if (liquid) {
    // ---- into the liquid: refracted at the meniscus, split slightly by colour there
    vec2 sl = slope / 1.45 - sg * 0.6;
    float caust = -lap * uL * uL * 0.00018;
    col = inside(P, sl, vB, caust, lv0, lvW);
    alpha = 1.0;
  } else if (onBoard && !(s0.g > 0.5 && s0.b > 0.5)) {
    // ---- the fabricated surface
    vec4 s = s0;
    vec4 rel = texture(uRelief, uv0);
    float cu = cu0;
    vec2 re = uTexel * 2.0;
    vec4 rx = texture(uRelief, uv0 + vec2(re.x, 0)) - texture(uRelief, uv0 - vec2(re.x, 0));
    vec4 ry = texture(uRelief, uv0 - vec2(0, re.y)) - texture(uRelief, uv0 + vec2(0, re.y));
    float open = crisp(s.b, sW.b);
    float pad = open * crisp(cu, cuW);
    float tented = s.g * (1.0 - open);
    vec3 p3 = vec3(P, 0.0);
    vec2 g = vec2(rx.r, ry.r) * 0.9 + vec2(rx.g, ry.g) * 0.5 - vec2(rx.a, ry.a) * 0.8 + vec2(rx.b, ry.b) * 0.6;
    vec3 nM = bumpN(g, 1.0);
    vec3 maskBase = mix(uMaskCol * 0.65, uMaskCol * 1.3 + 0.004, smoothstep(0.05, 0.9, rel.r));
    maskBase *= 1.0 - 0.35 * tented;
    vec3 cMask = plastic(maskBase, nM, vB, p3, uMaskRough, 1.0, 1.0);
    vec3 nP = pad > 0.002 ? bumpN(gradCopper(uv0, 0.0, 0.0), 1.4) : vec3(0.0, 0.0, 1.0);
    float grain = 0.94 + 0.06 * hash12(floor(P * 55.0));
    vec3 cPad = metal(uFinishF0 * grain, nP, vB, p3, uFinishRough, 1.0);
    vec3 cLam = plastic(vec3(0.08, 0.065, 0.03) * (0.8 + 0.2 * weave(P)), vec3(0, 0, 1), vB, p3, 0.5, 0.5, 1.0);
    float silk = crisp(s.a, sW.a) * (1.0 - open);
    vec3 cSilk = plastic(uSilkCol * 0.6, bumpN(vec2(rx.g, ry.g), 0.8), vB, p3, 0.8, 0.3, 1.0);
    col = mix(mix(cMask, cLam, open), cPad, pad);
    col = mix(col, cSilk, silk);
    col *= mix(0.45, 1.0, smoothstep(0.08, 0.5, rel.b)); // the edge rounds off
  } else {
    // ---- a drill, or past the edge: march down to the barrel or the side
    float hitS = -1.0;
    vec2 hp = P;
    if (texture(uShadow, uv0).b > 0.002) {
      const int NS = 24;
      float ds = uDepth / float(NS);
      float sa = 0.0, sb = 0.0;
      for (int i = 1; i <= NS; i++) {
        sb = ds * float(i);
        vec4 st = textureLod(uStruct, toUv(P + slope * sb), 0.0);
        if (st.r > 0.5 && !(st.g > 0.5)) { hitS = sb; break; }
        sa = sb;
      }
      if (hitS > 0.0) {
        for (int i = 0; i < 5; i++) {
          float sm = 0.5 * (sa + sb);
          vec4 st = textureLod(uStruct, toUv(P + slope * sm), 0.0);
          if (st.r > 0.5 && !(st.g > 0.5)) sb = sm; else sa = sm;
        }
        hitS = sb;
        hp = P + slope * sb;
      }
    }
    if (hitS > 0.0) {
      vec2 huv = toUv(hp);
      vec2 e = uTexel * 2.0;
      vec4 sx = textureLod(uStruct, huv + vec2(e.x, 0), 0.0) - textureLod(uStruct, huv - vec2(e.x, 0), 0.0);
      vec4 sy = textureLod(uStruct, huv - vec2(0, e.y), 0.0) - textureLod(uStruct, huv + vec2(0, e.y), 0.0);
      vec2 gg = vec2(sx.g - sx.r, sy.g - sy.r);
      vec3 n = length(gg) > 1e-4 ? normalize(vec3(gg, 0.0)) : normalize(vec3(-slope, 0.0));
      float plated = textureLod(uCopper, vec3(huv, 0.0), 0.0).r;
      vec3 p3 = vec3(hp, -hitS);
      if (onBoard && plated > 0.5) {
        col = metal(uFinishF0 * vec3(1.0, 0.9, 0.82), n, vB, p3, 0.3, 1.0);
      } else {
        // the board's side: laminate, mask bands at top and bottom, copper lines
        col = plastic(vec3(0.06, 0.05, 0.025) * (0.85 + 0.15 * weave(hp * 3.0 + hitS)), n, vB, p3, 0.6, 0.4, 1.0);
        if (hitS < uZm || hitS > uDepth - uZm) col = plastic(uMaskCol * 0.6, n, vB, p3, 0.4, 0.6, 1.0);
        for (int k = 0; k < ${MAXL}; k++) {
          if (k >= uN) break;
          float cuE = textureLod(uCopper, vec3(huv, float(k)), 0.0).r;
          col = mix(col, metal(vec3(0.95, 0.62, 0.45), n, vB, p3, 0.35, 1.0), cuE * (1.0 - smoothstep(0.0, uZm * 0.6, abs(hitS - uZ[k] * uDepth / uDepthIn))));
        }
      }
      col *= mix(1.0, 0.25, smoothstep(0.0, uDepth, hitS));
      alpha = 1.0;
    } else {
      // ---- the floor under the board: the studio, and the board's shadow
      vec3 pf = vec3(P + slope * uFloor, -uFloor);
      vec3 l = normalize(uKeyC - pf);
      float sh = texture(uShadow, toUv(pf.xy)).b;
      float shK = texture(uShadow, toUv(pf.xy + l.xy / max(l.z, 0.2) * (uFloor - uDepth))).b;
      float a = clamp(max(shK, sh * 0.5) * uShadowK, 0.0, 1.0);
      vec3 floorC = uBg.rgb + vec3(1.0, 0.95, 0.9) * 0.012 * keyE(pf, vec3(0, 0, 1));
      vec4 o;
      if (uStudio > 0.5) o = vec4(floorC * (1.0 - a), 1.0);
      else if (uBg.a > 0.0) o = vec4(uBg.rgb * (1.0 - a), 1.0);
      else o = vec4(0.0, 0.0, 0.0, a);
      if (uDirect > 0.5) {
        vec3 c = o.rgb * uExposure;
        c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
        o.rgb = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
      }
      outColor = o;
      return;
    }
  }

  // ---- the liquid's surface: clear glass, a bright meniscus, a sharp catchlight
  if (lv0 > -0.12 && onBoard) {
    float gel = smoothstep(-0.12, 0.0, lv0);
    vec3 gn = normalize(vec3(-sg, 1.0));
    vec3 r = reflect(-vB, gn);
    float f = fresnelS(0.02, dot(gn, vB));
    vec3 p3 = vec3(P, 0.0);
    vec3 refl = vec3(1.0, 0.98, 0.95) * keySeen(p3, r, 0.1) * mix(0.07, 1.0, smoothstep(0.3, 0.0, lv0)) + env(r, 0.02) * 2.0;
    col = col * (1.0 - gel * f) + gel * refl * f;
    // a hairline of light along the meniscus, brightest facing the light
    vec2 gdir = length(hg) > 1e-6 ? normalize(hg) : vec2(0.0);
    vec2 ldir = normalize((uKeyC - p3).xy + 1e-6);
    float line = 1.0 - smoothstep(0.0, 1.8 * lvW, abs(lv0 + 0.03));
    col += line * (0.12 + 1.4 * pow(max(dot(-gdir, ldir), 0.0), 2.0)) * vec3(1.0, 0.98, 0.95) * keyE(p3, vec3(0, 0, 1)) * 0.35;
    // the dark contact line where the liquid meets the mask
    float contact = smoothstep(-0.14, -0.08, lv0) * (1.0 - smoothstep(-0.06, 0.0, lv0));
    col *= 1.0 - 0.6 * contact;
  }

  col *= alpha;
  if (uDirect > 0.5) {
    vec3 c = col * uExposure;
    c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
    c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
    if (uStudio > 0.5 || uBg.a > 0.0) outColor = vec4(c + (1.0 - alpha) * pow(uBg.rgb, vec3(1.0 / 2.2)), 1.0);
    else outColor = vec4(c, alpha);
    return;
  }
  // On an opaque canvas the alpha channel is free: values above 1 mark the
  // meniscus (2 + level) for the composite's colour split.
  float disp = onBoard && lv0 > 0.0 && lv0 < 0.5 && length(sg) > 0.02 ? 2.0 + lv0 : 1.0;
  if (uStudio > 0.5 || uBg.a > 0.0) outColor = vec4(col + (1.0 - alpha) * uBg.rgb, disp);
  else outColor = vec4(col, alpha);
}`;

// ---- post: bloom and the final grade

// Bright pass and 2x downsample (4 bilinear taps = a 4x4 box).
const FS_BRIGHT = HEAD + `
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThreshold, uExposure;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5) * uTexel * 2.0;
    c += texture(uSrc, vUv + o).rgb;
  }
  c *= 0.25 * uExposure;
  float br = max(c.r, max(c.g, c.b));
  float k = smoothstep(uThreshold, uThreshold * 2.5, br) * min(1.0, 2.5 / max(br, 1e-3));
  outColor = vec4(c * k, 1.0);
}`;

// Dual-filter downsample.
const FS_DOWN = HEAD + `
uniform sampler2D uSrc;
uniform vec2 uTexel;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 4.0;
  c += texture(uSrc, vUv + uTexel * vec2(-1, -1)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1, -1)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1, 1)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1, 1)).rgb;
  outColor = vec4(c / 8.0, 1.0);
}`;

// Dual-filter upsample, added to the finer level.
const FS_UP = HEAD + `
uniform sampler2D uSrc;
uniform vec2 uTexel;
void main() {
  vec3 c = vec3(0.0);
  c += texture(uSrc, vUv + uTexel * vec2(-2, 0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(2, 0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(0, -2)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(0, 2)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1, -1)).rgb * 2.0;
  c += texture(uSrc, vUv + uTexel * vec2(1, -1)).rgb * 2.0;
  c += texture(uSrc, vUv + uTexel * vec2(-1, 1)).rgb * 2.0;
  c += texture(uSrc, vUv + uTexel * vec2(1, 1)).rgb * 2.0;
  outColor = vec4(c / 12.0, 1.0);
}`;

// Filmic tone map (ACES fit), bloom, vignette and grain.
const FS_COMPOSITE = HEAD + `
uniform sampler2D uScene, uBloom;
uniform float uExposure, uBloomK, uGrain, uTime, uVignette;
uniform vec2 uAspect;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
// The ACES fit bleaches saturated highlights (copper turns pink, gold
// white); half of it is replaced by the same curve applied to the largest
// channel, which keeps the hue.
vec3 grade(vec3 x) {
  float m = max(max(x.r, x.g), max(x.b, 1e-5));
  float t = aces(vec3(m)).r;
  return mix(aces(x), x * (t / m), 0.5);
}
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
uniform vec2 uTexel;
uniform float uDisp; // pixels of colour split at the meniscus
void main() {
  vec4 s = texture(uScene, vUv);
  vec3 b = texture(uBloom, vUv).rgb;
  if (s.a > 1.5) {
    // the meniscus: split the colours along its normal (the direction the
    // level rises, read from the neighbours' marks), most at the rim
    float lv = s.a - 2.0;
    float l = texture(uScene, vUv - vec2(uTexel.x, 0)).a, r = texture(uScene, vUv + vec2(uTexel.x, 0)).a;
    float d = texture(uScene, vUv - vec2(0, uTexel.y)).a, u = texture(uScene, vUv + vec2(0, uTexel.y)).a;
    // an unmarked neighbour counts as level lv: a one-sided difference
    vec2 g = vec2((r > 1.5 ? r - 2.0 : lv) - (l > 1.5 ? l - 2.0 : lv), (u > 1.5 ? u - 2.0 : lv) - (d > 1.5 ? d - 2.0 : lv));
    vec2 off = length(g) > 1e-5 ? normalize(g) * uTexel * uDisp * (1.0 - smoothstep(0.0, 0.14, lv)) : vec2(0.0);
    s.r = texture(uScene, vUv - off).r;
    s.b = texture(uScene, vUv + off).b;
    s.a = 1.0;
  }
  s.a = min(s.a, 1.0);
  float a = s.a;
  vec3 c = s.rgb * uExposure + b * uBloomK;
  vec2 q = (vUv - 0.5) * uAspect;
  c *= 1.0 - uVignette * smoothstep(0.25, 1.1, dot(q, q) * 2.2);
  c = grade(c);
  c = pow(c, vec3(1.0 / 2.2));
  float n = hash(gl_FragCoord.xy + fract(uTime * 7.31) * 517.0) - 0.5;
  c += n * uGrain * (0.035 + 0.02 * (1.0 - c));
  float bl = max(b.r, max(b.g, b.b)) * uBloomK;
  a = clamp(max(a, bl * 0.6), 0.0, 1.0);
  if (a < 0.999) c = min(c, vec3(a));
  outColor = vec4(c, a);
}`;

// ------------------------------------------------------------------ utils --

function hexToLinear(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  const n = m ? parseInt(m[1], 16) : 0x0b4a2a;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.pow(v / 255, 2.2));
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Rotation that tilts the board: about x by ax, then about y by ay
// (board frame to world). Returned row-major as [r00..r22].
function tiltMatrix(ax, ay) {
  const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay);
  return [cy, sy * sx, sy * cx, 0, cx, -sx, -sy, cy * sx, cy * cx];
}

// The scripted cursor: a sweep, a pause that digs deep, then a loop.
// Position in board-normalised units (-1..1 across the board).
function scriptedPath(t) {
  const T = 11;
  const u = ((t % T) + T) % T;
  const ease = (x) => x * x * (3 - 2 * x);
  if (u < 2.4) {
    const k = ease(u / 2.4);
    return [-0.75 + 1.0 * k, -0.45 + 0.55 * k + 0.25 * Math.sin(k * Math.PI)];
  }
  if (u < 5.2) {
    const w = u - 2.4;
    return [0.25 + 0.015 * Math.sin(w * 2.3), 0.1 + 0.015 * (Math.cos(w * 1.7) - 1)];
  }
  const w = (u - 5.2) / (T - 5.2);
  const a = ease(Math.min(1, w / 0.85)) * Math.PI * 2;
  const p = [-0.2 + 0.45 * Math.cos(a), 0.1 + 0.4 * Math.sin(2 * a)];
  const k = ease(Math.max(0, (w - 0.85) / 0.15));
  return [p[0] + (-0.75 - p[0]) * k, p[1] + (-0.45 - p[1]) * k];
}

// Tiling fractal value noise, size x size bytes: three octaves on integer
// lattices so the tile wraps seamlessly. Hashes are integer, so the
// texture is the same everywhere.
function noiseTexture(size) {
  const hash = (x, y, o) => {
    let h = (x * 374761393 + y * 668265263 + o * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const oct = [[4, 0.55], [11, 0.3], [27, 0.15]];
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      oct.forEach(([f, w], o) => {
        const u = (x / size) * f, t = (y / size) * f;
        const i = Math.floor(u), j = Math.floor(t);
        const a = u - i, b = t - j;
        const sa = a * a * (3 - 2 * a), sb = b * b * (3 - 2 * b);
        const g = (ii, jj) => hash(((ii % f) + f) % f, ((jj % f) + f) % f, o);
        v += w * ((g(i, j) * (1 - sa) + g(i + 1, j) * sa) * (1 - sb) + (g(i, j + 1) * (1 - sa) + g(i + 1, j + 1) * sa) * sb);
      });
      out[y * size + x] = Math.round(v * 255);
    }
  }
  return out;
}

// Reads a 16-bit greyscale-and-alpha PNG (what xt_reveal writes for the
// signal fields) into [width, height, Uint16Array of (grey, alpha) pairs].
// Browsers decode PNGs to 8 bits, so the file is inflated here.
async function decodePng16(buf) {
  const b = new Uint8Array(buf);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 8 || sig.some((v, i) => b[i] !== v)) throw new Error('not a PNG file');
  const dv = new DataView(buf);
  let pos = 8, w = 0, h = 0;
  const parts = [];
  while (pos + 8 <= b.length) {
    const len = dv.getUint32(pos);
    const kind = String.fromCharCode(b[pos + 4], b[pos + 5], b[pos + 6], b[pos + 7]);
    const body = b.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR') {
      w = dv.getUint32(pos + 8); h = dv.getUint32(pos + 12);
      if (body[8] !== 16 || body[9] !== 4 || body[12] !== 0) throw new Error('signal field: not a 16-bit grey-alpha PNG');
    } else if (kind === 'IDAT') parts.push(body);
    else if (kind === 'IEND') break;
    pos += 12 + len;
  }
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());
  const stride = w * 4, bpp = 4;
  if (raw.length < (stride + 1) * h) throw new Error('signal field: short image data');
  const out = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1, row = y * stride, up = row - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[row + x - bpp] : 0;
      const u = y > 0 ? out[up + x] : 0;
      const c = x >= bpp && y > 0 ? out[up + x - bpp] : 0;
      let p = 0;
      if (f === 1) p = a;
      else if (f === 2) p = u;
      else if (f === 3) p = (a + u) >> 1;
      else if (f === 4) {
        const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
      }
      out[row + x] = (raw[src + x] + p) & 255;
    }
  }
  const pairs = new Uint16Array(w * h * 2);
  for (let i = 0; i < w * h * 2; i++) pairs[i] = (out[i * 2] << 8) | out[i * 2 + 1];
  return [w, h, pairs];
}

// ------------------------------------------------------------------ mount --

/**
 * Mounts the reveal on a canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {string} manifestUrl URL of an xt_reveal manifest.json
 * @param {object} options see DEFAULTS above and README.md
 * @returns {{ready: Promise<void>, set(o: object): void, destroy(): void, stats(): object}}
 */
export function mountReveal(canvas, manifestUrl, options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const base = new URL(manifestUrl, document.baseURI);
  let gl = null;
  let manifest = null;
  let destroyed = false;
  let lost = false;
  let raf = 0;
  let res = null; // GPU resources
  let images = null; // decoded layer images, kept for context restore
  const reducedQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => (opt.reducedMotion === 'auto' ? !!(reducedQuery && reducedQuery.matches) : !!opt.reducedMotion);
  const frozen = () => opt.time !== null && opt.time !== undefined && opt.time !== '';

  const st = {
    t: 0, // simulated seconds
    acc: 0,
    pointer: null, // last real pointer, canvas-normalised [-1, 1], y up
    pointerOn: false,
    lastReal: -1e9,
    target: [0, 0],
    pos: [0.5, 0.5],
    vel: [0, 0],
    active: 0,
    tilt: [0, 0],
    tiltVel: [0, 0],
    light: [-0.45, 0.45], // where the key light aims, board-normalised; follows the cursor
    lightVel: [0, 0],
    lightGoal: [-0.45, 0.45],
    balls: [],
    ballClock: 0,
    first: true,
  };
  const perf = { scale: 1, frames: 0, acc: 0, last: 0, slow: 0, fast: 0, fps: 0, tick: 0, pending: null, gpuMs: null };

  const ready = (async () => {
    const r = await fetch(base);
    if (!r.ok) throw new Error(`${base}: HTTP ${r.status}`);
    manifest = await r.json();
    if (manifest.format !== 'xt_reveal') throw new Error(`${base}: not an xt_reveal manifest`);
    images = await loadImages();
    if (destroyed) return;
    initGL();
    attach();
    if (frozen()) {
      const steps = Math.round(Number(opt.time) / STEP);
      for (let i = 0; i < steps; i++) step(true);
      draw();
      canvas.dataset.ready = '1';
    } else {
      loop(0);
      canvas.dataset.ready = '1';
    }
  })();
  ready.catch((e) => {
    console.error(e);
    if (opt.onError) opt.onError(e);
  });

  // ---- which layers are featured

  function featuredLayers() {
    const n = manifest.copper_count;
    const all = [...Array(n).keys()];
    const o = opt.layers;
    if (o === 'all') return all;
    if (o != null && o !== '') {
      const list = (Array.isArray(o) ? o : String(o).split(/[ ,]+/)).map(Number).filter((k) => k >= 1 && k <= n).map((k) => k - 1);
      if (list.length) return [...new Set(list)].sort((a, b) => a - b);
    }
    const st2 = manifest.stackup || [];
    const f = all.filter((k) => !st2[k] || st2[k].featured !== false);
    return f.length ? f : all;
  }

  // ---- loading

  function textureLong() {
    const long = Math.max(manifest.width, manifest.height);
    let cap = opt.textureSize || 0;
    if (!cap) {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, opt.maxDpr);
      const screenLong = Math.max(rect.width, rect.height, 320) * dpr;
      const mobile = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || screenLong < 900;
      cap = Math.min(mobile ? 2048 : 4096, Math.max(1024, Math.ceil(screenLong * 1.6)));
    }
    const slices = 4 + manifest.copper_count;
    const budget = (cap <= 2048 ? 64 : 200) * 1024 * 1024;
    const aspect = Math.min(manifest.width, manifest.height) / long;
    const maxBySize = Math.sqrt(budget / (slices * 1.34 * aspect));
    return Math.max(256, Math.floor(Math.min(long, cap, maxBySize)));
  }

  async function loadImages() {
    const layer = (kind, side, copper) =>
      manifest.layers.find((l) => l.kind === kind && (side == null || l.side === side) && (copper == null || l.copper === copper));
    const want = [layer('outline'), layer('holes'), layer('mask', 'top'), layer('silk', 'top')];
    for (let i = 0; i < manifest.copper_count; i++) want.push(layer('copper', null, i));
    const long = textureLong();
    const k = long / Math.max(manifest.width, manifest.height);
    const w = Math.max(1, Math.round(manifest.width * k)), h = Math.max(1, Math.round(manifest.height * k));
    const one = async (entry) => {
      if (!entry) return null;
      const resp = await fetch(new URL(entry.file, base));
      if (!resp.ok) throw new Error(`${entry.file}: HTTP ${resp.status}`);
      const blob = await resp.blob();
      const o = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
      if (w !== manifest.width) Object.assign(o, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
      try {
        return await createImageBitmap(blob, o);
      } catch (e) {
        const full = await createImageBitmap(blob);
        if (full.width === w) return full;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(full, 0, 0, w, h);
        return c;
      }
    };
    // signal fields: one per copper layer that has one (pulses are optional)
    const signals = new Map();
    const sigLoads = [];
    if (typeof DecompressionStream !== 'undefined' && manifest.signal) {
      for (const l of manifest.layers.filter((x) => x.kind === 'signal')) {
        sigLoads.push((async () => {
          try {
            const resp = await fetch(new URL(l.file, base));
            if (!resp.ok) return;
            const [sw, sh, data] = await decodePng16(await resp.arrayBuffer());
            signals.set(l.copper, { w: sw, h: sh, data });
          } catch (e) {
            console.warn('signal field', l.file, e);
          }
        })());
      }
    }
    const [list] = await Promise.all([Promise.all(want.map(one)), Promise.all(sigLoads)]);
    return { list, w, h, signals };
  }

  // ---- GL setup

  function initGL() {
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: frozen() });
    if (!gl) throw new Error('WebGL2 is not available');
    const floatRT = !opt.noFloat && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    gl.getExtension('OES_texture_float_linear');
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const progs = {};
    const make = (name, fs) => (progs[name] = program(fs));
    make('pack', FS_PACK); make('rsrc', FS_RELIEF_SRC); make('blur', FS_BLUR);
    make('curl', FS_CURL); make('vel', FS_VEL); make('div', FS_DIV); make('jac', FS_JACOBI);
    make('proj', FS_PROJECT); make('ink', FS_INK); make('balls', FS_BALLS); make('board', FS_BOARD);
    make('bright', FS_BRIGHT); make('down', FS_DOWN); make('up', FS_UP); make('comp', FS_COMPOSITE);
    const vao = gl.createVertexArray();
    res = { progs, vao, floatRT, aniso, timer: gl.getExtension('EXT_disjoint_timer_query_webgl2') };
    perf.pending = null;

    const { list, w, h } = images;
    const n = manifest.copper_count;
    const levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const array = (count, srcs) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.R8, w, h, Math.max(1, count));
      const zero = new Uint8Array(w * h);
      for (let i = 0; i < count; i++) {
        if (srcs[i]) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, srcs[i]);
        else gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, zero);
      }
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      return t;
    };
    const src = array(4, list.slice(0, 4));
    res.copper = array(n, list.slice(4));

    res.struct = target(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, true, levels);
    run('pack', res.struct, (p) => { tex(p, 'uSrc', 0, src, gl.TEXTURE_2D_ARRAY); });
    gl.bindTexture(gl.TEXTURE_2D, res.struct.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.deleteTexture(src);

    // relief: blurred copper, silk, outline and holes for bumps and bevels
    const rk = Math.min(1, 2048 / Math.max(w, h)) * 0.5;
    const rw = Math.max(64, Math.round(w * rk)), rh = Math.max(64, Math.round(h * rk));
    const pxmm = rw / (manifest.view_box_mm[2] - manifest.view_box_mm[0]);
    const r0 = target(rw, rh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, true);
    const r1 = target(rw, rh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, true);
    run('rsrc', r0, (p) => {
      tex(p, 'uStruct', 0, res.struct.tex); tex(p, 'uCopper', 1, res.copper, gl.TEXTURE_2D_ARRAY);
      gl.uniform1f(p.u('uLod'), Math.max(0, Math.log2(w / rw)));
    });
    const sig = [0.05, 0.035, 0.18, 0.06].map((mm) => Math.max(0.6, mm * pxmm));
    blur(r0, r1, sig, 1);
    res.relief = r0;
    deleteTarget(r1);

    // shadow: the outline blurred wide, at low resolution
    const sk = 384 / Math.max(w, h);
    const sw = Math.max(32, Math.round(w * sk)), sh = Math.max(32, Math.round(h * sk));
    const s0 = target(sw, sh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, true);
    const s1 = target(sw, sh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, true);
    run('rsrc', s0, (p) => {
      tex(p, 'uStruct', 0, res.struct.tex); tex(p, 'uCopper', 1, res.copper, gl.TEXTURE_2D_ARRAY);
      gl.uniform1f(p.u('uLod'), Math.max(0, Math.log2(w / sw)));
    });
    const ss = sw * 0.022;
    blur(s0, s1, [ss, ss, ss, ss], Math.max(1, ss / 5));
    blur(s0, s1, [ss, ss, ss, ss], Math.max(1, ss / 5));
    res.shadow = s0;
    deleteTarget(s1);

    // signal fields: an RG16UI array, one slice per copper layer that has one
    res.sigSlice = new Map();
    const sigs = [...images.signals.entries()].sort((a, b) => a[0] - b[0]);
    const sw0 = sigs.length ? sigs[0][1].w : 1, sh0 = sigs.length ? sigs[0][1].h : 1;
    res.signal = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, res.signal);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RG16UI, sw0, sh0, Math.max(1, sigs.length));
    sigs.forEach(([k, s], i) => {
      if (s.w !== sw0 || s.h !== sh0) return;
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, sw0, sh0, 1, gl.RG_INTEGER, gl.UNSIGNED_SHORT, s.data);
      res.sigSlice.set(k, i);
    });
    if (!sigs.length) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, 1, 1, 1, gl.RG_INTEGER, gl.UNSIGNED_SHORT, new Uint16Array(2));
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    res.sigSize = [sw0, sh0];

    // tiling fractal value noise for the dissolve fronts (deterministic)
    res.noise = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, res.noise);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, noiseTexture(256));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

    // liquid
    const vb = manifest.view_box_mm;
    const vw = vb[2] - vb[0], vh = vb[3] - vb[1];
    const L = Math.max(vw, vh);
    const fit = (m) => [Math.max(16, Math.round((m * vw) / L)), Math.max(16, Math.round((m * vh) / L))];
    const [iw, ih] = fit(384), [fw, fh] = fit(128);
    if (floatRT) {
      const f16 = (w2, h2, fmt) => target(w2, h2, fmt === 2 ? gl.RG16F : gl.R16F, fmt === 2 ? gl.RG : gl.RED, gl.HALF_FLOAT, true);
      res.vel = [f16(fw, fh, 2), f16(fw, fh, 2)];
      res.curl = f16(fw, fh, 1);
      res.div = f16(fw, fh, 1);
      res.p = [f16(fw, fh, 1), f16(fw, fh, 1)];
      res.ink = [f16(iw, ih, 1), f16(iw, ih, 1)];
      for (const t of [...res.vel, res.curl, res.div, ...res.p, ...res.ink]) clear(t);
    }
    res.balls = floatRT ? target(iw, ih, gl.R16F, gl.RED, gl.HALF_FLOAT, true) : target(iw, ih, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, true);
    clear(res.balls);
    res.fluid = { fw, fh, iw, ih };
    res.post = null; // sized on the first draw
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function program(fs) {
    const sh = (type, srcText) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, srcText);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error('shader: ' + gl.getShaderInfoLog(s));
      }
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('link: ' + gl.getProgramInfoLog(p));
    const cache = new Map();
    return {
      p,
      u(name) {
        if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name));
        return cache.get(name);
      },
    };
  }

  function target(w, h, internal, format, type, linear, levels = 1) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (levels > 1) gl.texStorage2D(gl.TEXTURE_2D, levels, internal, w, h);
    else gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { tex: t, fbo, w, h };
  }

  function deleteTarget(t) {
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fbo);
  }

  function clear(t) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, t.w, t.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  function tex(p, name, unit, t, kind = gl.TEXTURE_2D) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(kind, t);
    gl.uniform1i(p.u(name), unit);
  }

  function run(name, to, set) {
    const p = res.progs[name];
    gl.useProgram(p.p);
    gl.bindVertexArray(res.vao);
    if (to) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.viewport(0, 0, to.w, to.h);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    set(p);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function blur(a, b, sigma, stepTexels) {
    run('blur', b, (p) => {
      tex(p, 'uSrc', 0, a.tex);
      gl.uniform2f(p.u('uDir'), 1 / a.w, 0);
      gl.uniform4fv(p.u('uSigma'), sigma);
      gl.uniform1f(p.u('uStep'), stepTexels);
    });
    run('blur', a, (p) => {
      tex(p, 'uSrc', 0, b.tex);
      gl.uniform2f(p.u('uDir'), 0, 1 / a.h);
      gl.uniform4fv(p.u('uSigma'), sigma);
      gl.uniform1f(p.u('uStep'), stepTexels);
    });
  }

  // The HDR scene target and the bloom chain, at the canvas size.
  function postTargets() {
    const W = canvas.width, H = canvas.height;
    if (res.post && res.post.W === W && res.post.H === H) return res.post;
    if (res.post) {
      deleteTarget(res.post.scene);
      for (const t of res.post.chain) deleteTarget(t);
    }
    const scene = target(W, H, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true);
    const chain = [];
    let w = W, h = H;
    for (let i = 0; i < 5; i++) {
      w = Math.max(1, Math.round(w / 2)); h = Math.max(1, Math.round(h / 2));
      chain.push(target(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true));
    }
    res.post = { W, H, scene, chain };
    return res.post;
  }

  // ---- geometry of the view

  function view() {
    const vb = manifest.view_box_mm, bb = manifest.board_bbox_mm;
    const hx = (bb[2] - bb[0]) / 2 || 10, hy = (bb[3] - bb[1]) / 2 || 10;
    const aspect = canvas.width / Math.max(1, canvas.height);
    const ty = Math.tan(((opt.fov * Math.PI) / 180) / 2), tx = ty * aspect;
    const pad = 1 / (1 - 2 * Math.min(0.4, opt.padding));
    const D = Math.max(hx / tx, hy / ty) * pad * 1.04;
    const R = tiltMatrix(st.tilt[0], st.tilt[1]);
    const RT = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
    const cam = [RT[2] * D, RT[5] * D, RT[8] * D];
    return { vb, tx, ty, D, RT, cam, L: Math.max(bb[2] - bb[0], bb[3] - bb[1]) || 20 };
  }

  function boardUv(v, nx, ny) {
    const dW = [nx * v.tx, ny * v.ty, -1];
    const RT = v.RT;
    const d = [
      RT[0] * dW[0] + RT[1] * dW[1] + RT[2] * dW[2],
      RT[3] * dW[0] + RT[4] * dW[1] + RT[5] * dW[2],
      RT[6] * dW[0] + RT[7] * dW[1] + RT[8] * dW[2],
    ];
    if (d[2] > -1e-6) return null;
    const t = -v.cam[2] / d[2];
    const px = v.cam[0] + d[0] * t, py = v.cam[1] + d[1] * t;
    const vw = v.vb[2] - v.vb[0], vh = v.vb[3] - v.vb[1];
    return [(px + vw / 2) / vw, (vh / 2 - py) / vh];
  }

  // Depths of the copper layers (mm, exaggerated), the level at which each
  // dissolves, and which are featured.
  function layerModel() {
    const n = Math.min(MAXL, manifest.copper_count);
    const v = view();
    const feat = featuredLayers().filter((k) => k < n);
    // the board's edge and drills show a moderate thickness; inside the
    // liquid the stack opens up deeper, for parallax
    const depth = v.L * 0.05 * opt.separation;
    const depthIn = v.L * 0.085 * opt.separation;
    const Zm = depth * 0.04;
    // physical depth of each copper layer's top, as a fraction of the stack
    const su = manifest.stackup || [];
    const phys = [];
    let z = 0;
    for (let k = 0; k < n; k++) {
      phys.push(z);
      const c = su[k] || {};
      z += (c.thickness_um || 35) + (c.dielectric_below_um || 0);
    }
    const tot = Math.max(1e-6, phys[n - 1] || 1);
    const Z = [], cut = [], slot = [], sig = [];
    let fi = 0;
    for (let k = 0; k < n; k++) {
      const u = n > 1 ? 0.55 * (phys[k] / tot) + 0.45 * (k / (n - 1)) : 0;
      Z.push(Zm * 1.2 + u * (depthIn - Zm * 2.6));
      const j = feat.indexOf(k);
      if (j >= 0) {
        slot.push(j);
        cut.push(j + 1);
        fi = j + 1;
      } else {
        slot.push(-1);
        cut.push(fi + 0.12); // a plane goes with the featured layer above it
      }
      sig.push(res.sigSlice && res.sigSlice.has(k) ? res.sigSlice.get(k) : -1);
    }
    // the last featured layer never dissolves: it is the floor of the reveal
    const nf = feat.length;
    for (let k = 0; k < n; k++) if (slot[k] === nf - 1) cut[k] = 1e3;
    for (let k = 0; k < n; k++) if (slot[k] < 0 && cut[k] > nf - 0.5) cut[k] = 1e3;
    const h0 = 0.12, hDeep = 1.3;
    const hStep = (hDeep - h0) / Math.max(0.8, nf - 0.4);
    return { n, nf, Z, cut, slot, sig, depth, depthIn, Zm, h0, hStep };
  }

  // ---- simulation

  function step(scripted) {
    st.t += STEP;
    const calm = reduced() || !res.floatRT;
    const v = view();
    let goal = null;
    let on = false;
    const idleFor = st.t - st.lastReal;
    let lightGoal = null;
    let idle = false;
    if (opt.demo === 'rest') {
      // nobody at the board: the light drifts, the board rests
      tiltGoal(0, 0);
    } else if (opt.demo || scripted || frozen()) {
      const p = scriptedPath(st.t);
      goal = [0.5 + p[0] * 0.5 * boardFrac(v)[0], 0.5 - p[1] * 0.5 * boardFrac(v)[1]];
      on = true;
      tiltGoal(p[0], p[1]);
      lightGoal = p;
    } else if (st.pointerOn && st.pointer) {
      goal = boardUv(v, st.pointer[0], st.pointer[1]);
      on = !!goal;
      tiltGoal(st.pointer[0], st.pointer[1]);
      if (goal) lightGoal = [(goal[0] - 0.5) * 2 / boardFrac(v)[0], -(goal[1] - 0.5) * 2 / boardFrac(v)[1]];
    } else if (opt.idle && !calm && idleFor > 3.5) {
      // idle: alive but calm, a slow shallow wander
      idle = true;
      const p = scriptedPath(st.t * 0.6 + 5.5);
      goal = [0.5 + p[0] * 0.45 * boardFrac(v)[0], 0.5 - p[1] * 0.45 * boardFrac(v)[1]];
      on = true;
      tiltGoal(p[0] * 0.5, p[1] * 0.5);
      lightGoal = [p[0] * 0.6, p[1] * 0.6];
    } else {
      tiltGoal(0, 0);
    }
    // the key light: up and to the left of the cursor, lagging it
    const rest = [-0.45 + 0.25 * Math.sin(st.t * 0.13), 0.45 + 0.12 * Math.cos(st.t * 0.11)];
    st.lightGoal = lightGoal && !reduced() ? [lightGoal[0] - 0.3, lightGoal[1] + 0.32] : reduced() ? [-0.45, 0.45] : rest;
    for (let i = 0; i < 2; i++) {
      const w = 4.2;
      const a = w * w * (st.lightGoal[i] - st.light[i]) - 2 * 0.95 * w * st.lightVel[i];
      st.lightVel[i] += a * STEP;
      st.light[i] += st.lightVel[i] * STEP;
    }
    if (goal) st.target = goal;
    if (st.first && goal) {
      st.pos = goal.slice();
      st.first = false;
    }
    st.active += ((on ? (idle ? 0.55 : 1) : 0) - st.active) * (1 - Math.exp(-STEP / 0.12));
    const w = calm ? 7 : 11, z = calm ? 1.0 : 0.72;
    for (let i = 0; i < 2; i++) {
      const a = w * w * (st.target[i] - st.pos[i]) - 2 * z * w * st.vel[i];
      st.vel[i] += a * STEP;
      st.pos[i] += st.vel[i] * STEP;
    }
    for (let i = 0; i < 2; i++) {
      const g = st.tiltGoal ? st.tiltGoal[i] : 0;
      const a = 30 * (g - st.tilt[i]) - 2 * 0.9 * Math.sqrt(30) * st.tiltVel[i];
      st.tiltVel[i] += a * STEP;
      st.tilt[i] += st.tiltVel[i] * STEP;
    }
    if (calm) stepCalm(v);
    else stepFluid(v);
  }

  function boardFrac(v) {
    const vb = v.vb, bb = manifest.board_bbox_mm;
    return [(bb[2] - bb[0]) / (vb[2] - vb[0]), (bb[3] - bb[1]) / (vb[3] - vb[1])];
  }

  function tiltGoal(x, y) {
    const k = reduced() ? 0 : ((opt.tilt * Math.PI) / 180);
    st.tiltGoal = [-Math.max(-1, Math.min(1, y)) * k, Math.max(-1, Math.min(1, x)) * k];
  }

  function aspectOf(v) {
    const vw = v.vb[2] - v.vb[0], vh = v.vb[3] - v.vb[1];
    return [vw / v.L, vh / v.L];
  }

  function stepFluid(v) {
    const f = res.fluid;
    const vt = [1 / f.fw, 1 / f.fh], it = [1 / f.iw, 1 / f.ih];
    const asp = aspectOf(v);
    const radius = opt.radius;
    const force = [st.vel[0] * f.fw * 0.8, st.vel[1] * f.fh * 0.8];
    run('curl', res.curl, (p) => { tex(p, 'uVel', 0, res.vel[0].tex); gl.uniform2fv(p.u('uTexel'), vt); });
    run('vel', res.vel[1], (p) => {
      tex(p, 'uVel', 0, res.vel[0].tex); tex(p, 'uCurl', 1, res.curl.tex);
      gl.uniform2fv(p.u('uTexel'), vt); gl.uniform2fv(p.u('uAspect'), asp);
      gl.uniform2fv(p.u('uPos'), st.pos); gl.uniform2fv(p.u('uForce'), force);
      gl.uniform1f(p.u('uDt'), STEP); gl.uniform1f(p.u('uDiss'), Math.exp(-STEP * 1.6));
      gl.uniform1f(p.u('uRadius'), radius * 1.3); gl.uniform1f(p.u('uActive'), st.active);
      gl.uniform1f(p.u('uVort'), 2.5); gl.uniform1f(p.u('uGrip'), 1 - Math.exp(-STEP * 10));
    });
    res.vel.reverse();
    run('div', res.div, (p) => { tex(p, 'uVel', 0, res.vel[0].tex); gl.uniform2fv(p.u('uTexel'), vt); });
    for (let i = 0; i < 14; i++) {
      run('jac', res.p[1], (p) => { tex(p, 'uP', 0, res.p[0].tex); tex(p, 'uDiv', 1, res.div.tex); gl.uniform2fv(p.u('uTexel'), vt); });
      res.p.reverse();
    }
    run('proj', res.vel[1], (p) => { tex(p, 'uP', 0, res.p[0].tex); tex(p, 'uVel', 1, res.vel[0].tex); gl.uniform2fv(p.u('uTexel'), vt); });
    res.vel.reverse();
    run('ink', res.ink[1], (p) => {
      tex(p, 'uInk', 0, res.ink[0].tex); tex(p, 'uVel', 1, res.vel[0].tex);
      gl.uniform2fv(p.u('uTexel'), it); gl.uniform2fv(p.u('uVelTexel'), vt);
      gl.uniform2fv(p.u('uAspect'), asp); gl.uniform2fv(p.u('uPos'), st.pos);
      gl.uniform1f(p.u('uDt'), STEP); gl.uniform1f(p.u('uKeep'), Math.exp(-STEP / Math.max(0.2, opt.decay)));
      gl.uniform1f(p.u('uErode'), 0.07); gl.uniform1f(p.u('uRadius'), radius);
      gl.uniform1f(p.u('uRate'), 1.5); gl.uniform1f(p.u('uActive'), st.active);
      gl.uniform1f(p.u('uVisc'), 0.2);
    });
    res.ink.reverse();
  }

  function stepCalm() {
    st.ballClock += STEP;
    if (st.ballClock >= 1 / 30) {
      st.ballClock = 0;
      st.balls.push({ x: st.pos[0], y: st.pos[1], age: 0, a: st.active });
      if (st.balls.length > 48) st.balls.shift();
    }
    for (const b of st.balls) b.age += STEP;
    st.balls = st.balls.filter((b) => b.age < 2.5);
  }

  function drawCalmInk(v) {
    const data = new Float32Array(48 * 4);
    let n = 0;
    for (const b of st.balls) {
      const life = Math.exp(-b.age / Math.max(0.2, opt.decay * 0.8));
      data.set([b.x, b.y, 0.16 * b.a * life * smoothstep(0, 0.15, b.age + 0.05), 1 + b.age * 0.6], n * 4);
      n++;
    }
    run('balls', res.balls, (p) => {
      gl.uniform4fv(p.u('uBalls'), data);
      gl.uniform1i(p.u('uCount'), n);
      gl.uniform2fv(p.u('uAspect'), aspectOf(v));
      gl.uniform1f(p.u('uRadius'), opt.radius);
    });
  }

  // ---- drawing

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, opt.maxDpr) * perf.scale;
    const w = Math.max(1, Math.round(rect.width * dpr)), h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  // Exposure and key light position of the entrance: the board resolves
  // from darkness while the key light sweeps in from the left.
  function intro() {
    if (!opt.intro) return { k: 1, sweep: 0 };
    const t = st.t;
    if (reduced()) return { k: smoothstep(0, 0.8, t), sweep: 0 };
    return { k: smoothstep(0.05, 1.9, t), sweep: 1 - smoothstep(0.0, 2.6, t) };
  }

  // The key softbox in the board frame: centre, facing, half axes, radiance.
  function softbox(v, aim, sweep) {
    const L = v.L;
    const RT = v.RT;
    const mul = (x) => [RT[0] * x[0] + RT[1] * x[1] + RT[2] * x[2], RT[3] * x[0] + RT[4] * x[1] + RT[5] * x[2], RT[6] * x[0] + RT[7] * x[1] + RT[8] * x[2]];
    // along the mirror direction of the camera's view of the aim point, so
    // its reflection (the sheen on the mask, the flare on the gold) sits there
    const dv = [aim[0] - v.cam[0], aim[1] - v.cam[1], aim[2] - v.cam[2]];
    const r = [dv[0], dv[1], -dv[2]];
    const H = L * (0.55 - 0.3 * sweep);
    const k = H / Math.max(1e-6, r[2]);
    const swing = mul([-L * 1.3 * sweep, L * 0.15 * sweep, 0]);
    const c = [aim[0] + r[0] * k + swing[0], aim[1] + r[1] * k + swing[1], aim[2] + H];
    const norm = (x) => { const l = Math.hypot(x[0], x[1], x[2]) || 1; return [x[0] / l, x[1] / l, x[2] / l]; };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const n = norm([aim[0] - c[0], aim[1] - c[1], aim[2] - c[2]]);
    const a = norm(cross(n, mul([0.45, 1, 0])));
    const b = norm(cross(a, n));
    const hu = L * 0.2, hv = L * 0.075;
    return { c, n, u: a.map((x) => x * hu), v: b.map((x) => x * hv), le: 10 * (1 - 0.75 * sweep) };
  }

  function draw() {
    if (!gl || lost) return;
    resize();
    const v = view();
    const m = layerModel();
    const calm = reduced() || !res.floatRT;
    if (calm) drawCalmInk(v);
    const mask = MASKS[opt.mask] || { color: opt.mask, rough: 0.32 };
    const rough = opt.gloss == null ? mask.rough : 0.06 + (1 - Math.max(0, Math.min(1, opt.gloss))) * 0.6;
    const vw = v.vb[2] - v.vb[0], vh = v.vb[3] - v.vb[1];
    const studio = opt.background === 'studio';
    const bg = studio ? [0.0045, 0.005, 0.006, 1] : opt.background ? [...hexToLinear(opt.background), 1] : [0, 0, 0, 0];
    const post = res.floatRT;
    const it = intro();
    const bbx = manifest.board_bbox_mm;
    const bw = (bbx[2] - bbx[0]) / 2 || 10, bh = (bbx[3] - bbx[1]) / 2 || 10;
    // the key softbox: aimed at a point that follows the cursor, up and to
    // the left of it in the studio (so it stays put while the board tilts);
    // during the entrance it sweeps in low from the left
    const key = softbox(v, [st.light[0] * bw, st.light[1] * bh, 0], it.sweep);
    const exposure = opt.exposure * (0.02 + 0.98 * it.k);
    const sceneTarget = post ? postTargets().scene : null;
    run('board', sceneTarget, (p) => {
      tex(p, 'uStruct', 0, res.struct.tex);
      tex(p, 'uCopper', 1, res.copper, gl.TEXTURE_2D_ARRAY);
      tex(p, 'uRelief', 2, res.relief.tex);
      tex(p, 'uShadow', 3, res.shadow.tex);
      tex(p, 'uInk', 4, calm ? res.balls.tex : res.ink[0].tex);
      tex(p, 'uSignal', 5, res.signal, gl.TEXTURE_2D_ARRAY);
      tex(p, 'uNoise', 6, res.noise);
      gl.uniform3fv(p.u('uCam'), v.cam);
      gl.uniformMatrix3fv(p.u('uRT'), false, [v.RT[0], v.RT[3], v.RT[6], v.RT[1], v.RT[4], v.RT[7], v.RT[2], v.RT[5], v.RT[8]]);
      gl.uniform2f(p.u('uTan'), v.tx, v.ty);
      gl.uniform4f(p.u('uVB'), -vw / 2, vh / 2, vw, vh);
      gl.uniform2f(p.u('uTexel'), 1 / images.w, 1 / images.h);
      gl.uniform1f(p.u('uL'), v.L);
      gl.uniform1i(p.u('uN'), m.n);
      const pad = (a) => { const o = new Float32Array(MAXL); o.set(a.slice(0, MAXL)); return o; };
      gl.uniform1fv(p.u('uZ'), pad(m.Z));
      gl.uniform1fv(p.u('uCut'), pad(m.cut));
      gl.uniform1fv(p.u('uSlot'), pad(m.slot));
      gl.uniform1fv(p.u('uSig'), pad(m.sig));
      gl.uniform1f(p.u('uNF'), m.nf);
      gl.uniform1f(p.u('uZm'), m.Zm);
      gl.uniform1f(p.u('uDepth'), m.depth);
      gl.uniform1f(p.u('uDepthIn'), m.depthIn);
      gl.uniform1f(p.u('uFloor'), m.depth + v.L * 0.03);
      gl.uniform1f(p.u('uH0'), m.h0);
      gl.uniform1f(p.u('uHStep'), m.hStep);
      gl.uniform1f(p.u('uInkScale'), calm ? 1.6 : 1.0);
      gl.uniform1f(p.u('uNoiseAmp'), 0.55);
      gl.uniform3fv(p.u('uKeyC'), key.c);
      gl.uniform3fv(p.u('uKeyN'), key.n);
      gl.uniform3fv(p.u('uKeyU'), key.u);
      gl.uniform3fv(p.u('uKeyV'), key.v);
      gl.uniform1f(p.u('uKeyLe'), key.le);
      gl.uniform3fv(p.u('uMaskCol'), hexToLinear(mask.color));
      gl.uniform3fv(p.u('uSilkCol'), hexToLinear(opt.silk));
      const hasl = opt.finish === 'hasl';
      gl.uniform3fv(p.u('uFinishF0'), hasl ? [0.82, 0.83, 0.84] : [1.0, 0.76, 0.34]);
      gl.uniform1f(p.u('uFinishRough'), hasl ? 0.5 : 0.45);
      gl.uniform1f(p.u('uMaskRough'), rough);
      gl.uniform3fv(p.u('uPulseCol'), hexToLinear(opt.pulseColor));
      gl.uniform1f(p.u('uTime'), st.t);
      gl.uniform1f(p.u('uSigOn'), opt.signals && !reduced() && res.sigSlice.size ? 1 : 0);
      gl.uniform1f(p.u('uSigUnit'), (manifest.signal && manifest.signal.unit_mm) || 0.01);
      gl.uniform2f(p.u('uSigSize'), res.sigSize[0], res.sigSize[1]);
      gl.uniform4fv(p.u('uBg'), bg);
      gl.uniform1f(p.u('uStudio'), studio ? 1 : 0);
      gl.uniform1f(p.u('uShadowK'), opt.shadow);
      gl.uniform1f(p.u('uDirect'), post ? 0 : 1);
      gl.uniform1f(p.u('uExposure'), exposure);
      gl.uniform1f(p.u('uDebug'), opt.debug ? 1 : 0);
    });
    if (!post) return;
    // bloom: bright pass at half size, down to 1/32, back up
    const P = res.post;
    run('bright', P.chain[0], (p) => {
      tex(p, 'uSrc', 0, P.scene.tex);
      gl.uniform2f(p.u('uTexel'), 1 / P.W, 1 / P.H);
      gl.uniform1f(p.u('uThreshold'), 1.1);
      gl.uniform1f(p.u('uExposure'), exposure);
    });
    for (let i = 1; i < P.chain.length; i++) {
      run('down', P.chain[i], (p) => {
        tex(p, 'uSrc', 0, P.chain[i - 1].tex);
        gl.uniform2f(p.u('uTexel'), 1 / P.chain[i - 1].w, 1 / P.chain[i - 1].h);
      });
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = P.chain.length - 1; i > 0; i--) {
      run('up', P.chain[i - 1], (p) => {
        tex(p, 'uSrc', 0, P.chain[i].tex);
        gl.uniform2f(p.u('uTexel'), 1 / P.chain[i].w, 1 / P.chain[i].h);
      });
    }
    gl.disable(gl.BLEND);
    run('comp', null, (p) => {
      tex(p, 'uScene', 0, P.scene.tex);
      tex(p, 'uBloom', 1, P.chain[0].tex);
      gl.uniform1f(p.u('uExposure'), exposure);
      gl.uniform1f(p.u('uBloomK'), 0.14 * opt.bloom);
      gl.uniform1f(p.u('uGrain'), opt.grain);
      gl.uniform1f(p.u('uTime'), frozen() || reduced() ? 0 : st.t);
      gl.uniform1f(p.u('uVignette'), studio ? 0.55 : 0.0);
      gl.uniform2f(p.u('uTexel'), 1 / P.W, 1 / P.H);
      gl.uniform1f(p.u('uDisp'), Math.max(0.6, P.H / 1000));
      gl.uniform2f(p.u('uAspect'), canvas.width / Math.max(canvas.width, canvas.height), canvas.height / Math.max(canvas.width, canvas.height));
    });
  }

  function loop(now) {
    if (destroyed || lost) return;
    raf = requestAnimationFrame(loop);
    if (!visible) return;
    const dt = perf.last ? Math.min(0.1, (now - perf.last) / 1000) : STEP;
    perf.last = now;
    st.acc += dt;
    const timer = res.timer;
    let query = null;
    if (timer && !perf.pending && perf.tick++ % 30 === 0) {
      query = gl.createQuery();
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    }
    let n = 0;
    while (st.acc >= STEP && n < 4) {
      step(false);
      st.acc -= STEP;
      n++;
    }
    if (n === 4) st.acc = 0;
    for (let i = 0; i < Math.max(1, opt.benchDraws || 1); i++) draw();
    if (query) {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      perf.pending = query;
    } else if (perf.pending && gl.getQueryParameter(perf.pending, gl.QUERY_RESULT_AVAILABLE)) {
      const disjoint = gl.getParameter(timer.GPU_DISJOINT_EXT);
      if (!disjoint) perf.gpuMs = gl.getQueryParameter(perf.pending, gl.QUERY_RESULT) / 1e6 / Math.max(1, opt.benchDraws || 1);
      gl.deleteQuery(perf.pending);
      perf.pending = null;
    }
    if (opt.adaptive) adapt(dt);
    else perfCount(dt);
  }

  function perfCount(dt) {
    perf.acc += dt;
    perf.frames++;
    if (perf.acc >= 1) {
      perf.fps = perf.frames / perf.acc;
      perf.acc = 0;
      perf.frames = 0;
    }
  }

  function adapt(dt) {
    perf.acc += dt;
    perf.frames++;
    if (perf.acc < 1) return;
    const ms = (perf.acc / perf.frames) * 1000;
    perf.fps = perf.frames / perf.acc;
    perf.acc = 0;
    perf.frames = 0;
    if (ms > 21) perf.slow++;
    else perf.slow = 0;
    if (ms < 15) perf.fast++;
    else perf.fast = 0;
    if (perf.slow >= 1 && perf.scale > 0.5) perf.scale = Math.max(0.5, perf.scale * 0.85);
    if (perf.fast >= 3 && perf.scale < 1) {
      perf.scale = Math.min(1, perf.scale * 1.1);
      perf.fast = 0;
    }
  }

  // ---- events

  let visible = true;
  let io = null, ro = null;
  const listeners = [];
  function on(target, type, fn, o) {
    target.addEventListener(type, fn, o);
    listeners.push([target, type, fn, o]);
  }

  function attach() {
    canvas.style.touchAction = opt.captureTouch ? 'none' : 'pan-y';
    const norm = (e) => {
      const r = canvas.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2];
    };
    const move = (e) => {
      st.pointer = norm(e);
      st.pointerOn = true;
      st.lastReal = st.t;
    };
    on(canvas, 'pointermove', move);
    on(canvas, 'pointerdown', move);
    on(canvas, 'pointerleave', () => { st.pointerOn = false; st.lastReal = st.t; });
    on(canvas, 'pointercancel', () => { st.pointerOn = false; st.lastReal = st.t; });
    on(canvas, 'webglcontextlost', (e) => {
      e.preventDefault();
      lost = true;
      cancelAnimationFrame(raf);
    });
    on(canvas, 'webglcontextrestored', () => {
      lost = false;
      try {
        initGL();
        st.first = true;
        if (frozen()) draw();
        else loop(0);
      } catch (e) {
        if (opt.onError) opt.onError(e);
      }
    });
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver((es) => { visible = es[0].isIntersecting && !document.hidden; });
      io.observe(canvas);
    }
    on(document, 'visibilitychange', () => { visible = !document.hidden; perf.last = 0; });
    if ('ResizeObserver' in window) {
      ro = new ResizeObserver(() => { if (frozen()) draw(); });
      ro.observe(canvas);
    }
  }

  return {
    ready,
    /** Changes options live (mask, gloss, silk, finish, layers, separation, tilt, ...). */
    set(o) {
      Object.assign(opt, o);
      if (frozen() && gl) draw();
    },
    /** Frame rate, render scale and the featured layers, for a debug overlay. */
    stats() {
      let gpu = null;
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      }
      return {
        fps: perf.fps, gpuMs: perf.gpuMs, scale: perf.scale, size: [canvas.width, canvas.height],
        texture: images ? [images.w, images.h] : null, float: res ? res.floatRT : null, gpu,
        featured: manifest ? featuredLayers().map((k) => k + 1) : null,
        signals: res && res.sigSlice ? [...res.sigSlice.keys()].map((k) => k + 1) : null,
      };
    },
    /**
     * Draws `n` frames back to back, waits for the GPU, and returns the
     * mean milliseconds per frame (simulation step included): a frame-cost
     * measurement that does not depend on timer queries.
     */
    measure(n = 60) {
      if (!gl) return null;
      const px = new Uint8Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t0 = performance.now();
      for (let i = 0; i < n; i++) {
        step(false);
        draw();
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return (performance.now() - t0) / n;
    },
    /** Stops everything and frees the GPU memory. */
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      for (const [t, type, fn, o] of listeners) t.removeEventListener(type, fn, o);
      if (io) io.disconnect();
      if (ro) ro.disconnect();
      const ext = gl && gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
      images = null;
    },
  };
}
