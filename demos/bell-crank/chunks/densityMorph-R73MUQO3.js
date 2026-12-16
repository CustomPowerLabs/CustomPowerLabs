import{a as Q,b as Z,c as le,d as me,e as ue,f as he,g as ce,h as ee,i as de,j as pe,k as ve,l as fe,m as ge,n as ye,o as xe}from"./chunk-VUZV5AYB.js";import{a as Te}from"./chunk-IYRDP4YK.js";import"./chunk-6FNLY2OS.js";import{a as Re,b as De,h as ze,i as Pe}from"./chunk-YHGUNVPV.js";import{A as ne,B as X,D as se,E as O,H as x,J as N,O as E,P as Me,S as ke,U as Ce,V as Fe,W as Ae,Y as $,Z as Y,c as we,d as be,g as te,h as ae,i as _,j as re,l as ie,m as L,n as K,o as oe,p as Se,q as j,x as q,z as f}from"./chunk-UG2N5NJV.js";import"./chunk-E3GIENTF.js";import"./chunk-35THF6DK.js";import"./chunk-G7RRI7MP.js";var S=(r,e,t)=>{if(!r.includes(e))throw new Error(`density morph: three's shader no longer contains ${e}`);return r.replace(e,t)},$e=`
varying vec3 vMorphPos;
uniform highp sampler3D uVol;
uniform highp sampler3D uCls;
uniform vec3 uTex;
uniform vec3 uBoxMin;
uniform vec3 uBoxMax;
uniform vec3 uOrigin;
uniform float uCell;
uniform vec3 uCam;
uniform vec3 uFwd;
uniform mat4 uModelView;
uniform mat4 uProj;
uniform vec4 uCR;
uniform vec4 uCRd;
uniform vec2 uDecode;
uniform float uLevel;
uniform float uLevelRate;
uniform float uXRate;
uniform float uStep;
uniform int uMaxSteps;
uniform float uCheap;
uniform float uDepthPush;
uniform vec3 uHeatA;
uniform vec3 uHeatB;
uniform float uHeatGain;
uniform float uHeatRef;
uniform float uAA;
uniform float uPixel;
uniform float uPixelFixed;
uniform float uFill;
uniform float uFarMax; // the B channel's range: (s + KEEP_DEPTH) / uFarMax, s the signed distance (cells) to the keep regions; uFarMax = farMax + KEEP_DEPTH

// The value of the four-frame texture at cell coordinates g, by eight linear fetches (the cubic B-spline of the samples).
vec4 morphTricubic(vec3 g) {
  vec3 q = g - 0.5;
  vec3 f = floor(q);
  vec3 a = q - f;
  vec3 a2 = a * a;
  vec3 a3 = a2 * a;
  vec3 w0 = (1.0 - 3.0 * a + 3.0 * a2 - a3) / 6.0;
  vec3 w1 = (4.0 - 6.0 * a2 + 3.0 * a3) / 6.0;
  vec3 w2 = (1.0 + 3.0 * a + 3.0 * a2 - 3.0 * a3) / 6.0;
  vec3 w3 = a3 / 6.0;
  vec3 g0 = w0 + w1;
  vec3 g1 = w2 + w3;
  vec3 p0 = (f + 0.5 + w1 / g0) / uTex;
  vec3 p1 = (f + 2.5 + w3 / g1) / uTex;
  vec4 t000 = textureLod(uVol, vec3(p0.x, p0.y, p0.z), 0.0);
  vec4 t100 = textureLod(uVol, vec3(p1.x, p0.y, p0.z), 0.0);
  vec4 t010 = textureLod(uVol, vec3(p0.x, p1.y, p0.z), 0.0);
  vec4 t110 = textureLod(uVol, vec3(p1.x, p1.y, p0.z), 0.0);
  vec4 t001 = textureLod(uVol, vec3(p0.x, p0.y, p1.z), 0.0);
  vec4 t101 = textureLod(uVol, vec3(p1.x, p0.y, p1.z), 0.0);
  vec4 t011 = textureLod(uVol, vec3(p0.x, p1.y, p1.z), 0.0);
  vec4 t111 = textureLod(uVol, vec3(p1.x, p1.y, p1.z), 0.0);
  vec4 z0 = g0.y * (g0.x * t000 + g1.x * t100) + g1.y * (g0.x * t010 + g1.x * t110);
  vec4 z1 = g0.y * (g0.x * t001 + g1.x * t101) + g1.y * (g0.x * t011 + g1.x * t111);
  return g0.z * z0 + g1.z * z1;
}

float morphDensity(vec3 g) { return uDecode.y + uDecode.x * dot(morphTricubic(g), uCR); }

// The classes texture at cell coordinates g, by the hardware's trilinear read. x: the keep regions, y: the design space (each a stored signed distance, 0.5 + d / 4 cells, so a half is the
// surface and the read crosses it within a few hundredths of a cell of the true one), z: the signed distance to the keep regions, (s + 4) / uFarMax.
vec4 morphCls(vec3 g) { return textureLod(uCls, (g + 1.0) / uTex, 0.0); }

// The opening's front, positive behind it: the keep's signed distance s (cells, negative inside a keep) against uFill. At the first instant (uFill 0) its zero is the keep's own surface.
float morphFront(vec4 c) { return (uFill - (c.b * uFarMax - 4.0)) * 0.25; }

// The same read with the gradient of each channel per cell: central differences of the trilinear read one cell either side. The trilinear read's own gradient is constant across a cell
// and jumps at its faces, which shows as flat facets round a boss; a difference over two cells is continuous across them, so a bore and a boss shade as the cylinders they are. The normals
// where the body meets a keep region, the design space or the opening's front come from it.
#ifndef CLS_D
#define CLS_D 0.6
#endif
vec4 morphClsGrad(vec3 g, out vec3 gx, out vec3 gy, out vec3 gz) {
  vec4 xp = morphCls(g + vec3(CLS_D, 0.0, 0.0)), xm = morphCls(g - vec3(CLS_D, 0.0, 0.0));
  vec4 yp = morphCls(g + vec3(0.0, CLS_D, 0.0)), ym = morphCls(g - vec3(0.0, CLS_D, 0.0));
  vec4 zp = morphCls(g + vec3(0.0, 0.0, CLS_D)), zm = morphCls(g - vec3(0.0, 0.0, CLS_D));
  vec4 ddx = (xp - xm) / (2.0 * CLS_D);
  vec4 ddy = (yp - ym) / (2.0 * CLS_D);
  vec4 ddz = (zp - zm) / (2.0 * CLS_D);
  gx = vec3(ddx.x, ddy.x, ddz.x);
  gy = vec3(ddx.y, ddy.y, ddz.y);
  gz = vec3(ddx.z, ddy.z, ddz.z);
  return morphCls(g);
}

// The body's own function, positive inside it: the density above the level, inside the design space and inside the opening's flood (which grows from the keep regions as uFill rises),
// or a keep region, which is solid whatever the rest says. Its zero set is the surface.
float morphSurface(vec3 g) {
  vec4 c = morphCls(g);
  float m = min(min(morphDensity(g) - uLevel, c.g - 0.5), morphFront(c));
  return max(m, c.r - 0.5);
}

// The value, its rate in position among the frames, and the gradient (per cell) from the exact 4 x 4 x 4 taps in float arithmetic.
void morphExact(vec3 g, out float rho, out float rhoT, out vec3 grad) {
  vec3 q = g - 0.5;
  vec3 f = floor(q);
  vec3 a = q - f;
  vec3 a2 = a * a;
  vec3 a3 = a2 * a;
  vec4 wx = vec4((1.0 - 3.0 * a.x + 3.0 * a2.x - a3.x) / 6.0, (4.0 - 6.0 * a2.x + 3.0 * a3.x) / 6.0, (1.0 + 3.0 * a.x + 3.0 * a2.x - 3.0 * a3.x) / 6.0, a3.x / 6.0);
  vec4 wy = vec4((1.0 - 3.0 * a.y + 3.0 * a2.y - a3.y) / 6.0, (4.0 - 6.0 * a2.y + 3.0 * a3.y) / 6.0, (1.0 + 3.0 * a.y + 3.0 * a2.y - 3.0 * a3.y) / 6.0, a3.y / 6.0);
  vec4 wz = vec4((1.0 - 3.0 * a.z + 3.0 * a2.z - a3.z) / 6.0, (4.0 - 6.0 * a2.z + 3.0 * a3.z) / 6.0, (1.0 + 3.0 * a.z + 3.0 * a2.z - 3.0 * a3.z) / 6.0, a3.z / 6.0);
  vec4 dx = vec4(-(1.0 - a.x) * (1.0 - a.x) * 0.5, (3.0 * a2.x - 4.0 * a.x) * 0.5, (-3.0 * a2.x + 2.0 * a.x + 1.0) * 0.5, a2.x * 0.5);
  vec4 dy = vec4(-(1.0 - a.y) * (1.0 - a.y) * 0.5, (3.0 * a2.y - 4.0 * a.y) * 0.5, (-3.0 * a2.y + 2.0 * a.y + 1.0) * 0.5, a2.y * 0.5);
  vec4 dz = vec4(-(1.0 - a.z) * (1.0 - a.z) * 0.5, (3.0 * a2.z - 4.0 * a.z) * 0.5, (-3.0 * a2.z + 2.0 * a.z + 1.0) * 0.5, a2.z * 0.5);
  ivec3 base = ivec3(f);
  ivec3 top = ivec3(uTex) - 1;
  float v = 0.0;
  float vt = 0.0;
  float gx = 0.0;
  float gy = 0.0;
  float gz = 0.0;
  for (int k = 0; k < 4; k++) {
    for (int j = 0; j < 4; j++) {
      for (int i = 0; i < 4; i++) {
        vec4 s = texelFetch(uVol, clamp(base + ivec3(i, j, k), ivec3(0), top), 0);
        float r = dot(s, uCR);
        float wxyz = wx[i] * wy[j] * wz[k];
        v += r * wxyz;
        vt += dot(s, uCRd) * wxyz;
        gx += r * dx[i] * wy[j] * wz[k];
        gy += r * wx[i] * dy[j] * wz[k];
        gz += r * wx[i] * wy[j] * dz[k];
      }
    }
  }
  rho = uDecode.y + uDecode.x * v;
  rhoT = uDecode.x * vt;
  grad = uDecode.x * vec3(gx, gy, gz);
}

// A cheaper gradient (the quality ladder's lower rungs): four tricubic values at the corners of a tetrahedron.
vec3 morphGradCheap(vec3 g, out float rhoT) {
  const float h = 0.35;
  vec3 k0 = vec3(1.0, -1.0, -1.0);
  vec3 k1 = vec3(-1.0, -1.0, 1.0);
  vec3 k2 = vec3(-1.0, 1.0, -1.0);
  vec3 k3 = vec3(1.0, 1.0, 1.0);
  rhoT = uDecode.x * dot(morphTricubic(g), uCRd);
  return (k0 * morphDensity(g + k0 * h) + k1 * morphDensity(g + k1 * h) + k2 * morphDensity(g + k2 * h) + k3 * morphDensity(g + k3 * h)) / (4.0 * h);
}

// Interleaved gradient noise: a fixed per-pixel offset of the ray's start, so the march's steps leave no bands.
float morphJitter(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`,Ye=`
  vec3 mP = (vMorphPos - uOrigin) / uCell;
  vec3 mRo = isOrthographic ? mP - normalize(uFwd) * 4096.0 : (uCam - uOrigin) / uCell;
  vec3 mRd = isOrthographic ? normalize(uFwd) : normalize(mP - mRo);
  vec3 mSafe = mix(vec3(1.0e-6), mRd, greaterThan(abs(mRd), vec3(1.0e-6)));
  vec3 mA = (uBoxMin - mRo) / mSafe;
  vec3 mB = (uBoxMax - mRo) / mSafe;
  vec3 mLo = min(mA, mB);
  vec3 mHi = max(mA, mB);
  float mNear = max(max(max(mLo.x, mLo.y), mLo.z), 0.0);
  float mFar = min(min(mHi.x, mHi.y), mHi.z);
  if (mFar <= mNear) discard;
  float mT = mNear + morphJitter(gl_FragCoord.xy) * uStep;
  float mTPrev = mNear;
  float mFPrev = -0.5;
  bool mHit = false;
  float mTHit = 0.0;
  float mBest = -1.0e9;
  float mBestT = mNear;
  for (int i = 0; i < 480; i++) {
    if (i >= uMaxSteps || mT > mFar) break;
    float mF = morphSurface(mRo + mRd * mT);
    if (mF > mBest) { mBest = mF; mBestT = mT; }
    if (mF >= 0.0) {
      float a = mTPrev;
      float b = mT;
      float fa = mFPrev;
      float fb = mF;
      float tm = a + (b - a) * (-fa / (fb - fa));
      for (int j = 0; j < 4; j++) {
        float fm = morphSurface(mRo + mRd * tm);
        if (fm >= 0.0) { b = tm; fb = fm; } else { a = tm; fa = fm; }
        tm = a + (b - a) * (-fa / (fb - fa));
      }
      mTHit = tm;
      mHit = true;
      break;
    }
    mFPrev = mF;
    mTPrev = mT;
    mT += uStep;
  }
  // A ray that finds no surface but passes within a pixel of one is the surface's silhouette: it is shaded at its closest approach with the share of the pixel the surface covers, which
  // the multisampling turns into a smooth edge (alpha to coverage). The distance is the function's value over its gradient there, so empty space, where the density is flat, never counts.
  float mCover = 1.0;
  if (!mHit) {
    if (uAA < 0.5 || mBest < -0.25) discard;
    vec3 mGb = mRo + mRd * mBestT;
    vec3 mCa, mCb, mCc;
    vec4 mCls = morphClsGrad(mGb, mCa, mCb, mCc);
    float mAb = morphDensity(mGb) - uLevel;
    float mGg = mCls.g - 0.5;
    float mFb = morphFront(mCls);
    float mLeast = min(min(mAb, mGg), mFb);
    float mTop = mCls.r - 0.5;
    // the term that decides (a keep when it is the greater, else the least of the three) and its gradient: the distance is its value over its gradient
    float mVal;
    float mGl;
    if (mTop > mLeast) { mVal = mTop; mGl = length(mCa); }
    else if (mLeast == mAb) { float mUnused; mVal = mAb; mGl = length(morphGradCheap(mGb, mUnused)); }
    else if (mLeast == mGg) { mVal = mGg; mGl = length(mCb); }
    else { mVal = mFb; mGl = 0.25 * uFarMax * length(mCc); }
    float mDist = -mVal / max(mGl, 1.0e-4);
    vec3 mVb = (uModelView * vec4(uOrigin + mGb * uCell, 1.0)).xyz;
    float mPx = (uPixelFixed > 0.0 ? uPixelFixed : length(mVb) * uPixel) / uCell;
    mCover = 1.0 - smoothstep(0.0, 1.0, mDist / max(mPx, 1.0e-6));
    if (mCover < 0.03) discard;
    mTHit = mBestT;
  }
  vec3 mG = mRo + mRd * mTHit;
  float mRho;
  float mRhoT;
  vec3 mGrad;
  if (uCheap > 0.5) { mGrad = morphGradCheap(mG, mRhoT); mRho = morphDensity(mG); } else { morphExact(mG, mRho, mRhoT, mGrad); }
  // Which surface is this hit on: the density's, the design space's boundary, the opening's front or a keep region? Their normals blend over the little distance (in field units) by which
  // each is the nearer, so a crease where two meet is one pixel wide and not a staircase.
  vec3 mKa, mKb, mKc;
  vec4 mC = morphClsGrad(mG, mKa, mKb, mKc);
  float mNl = length(mGrad);
  float mtA = mRho - uLevel;
  float mtG = mC.g - 0.5;
  float mtF = morphFront(mC);
  vec3 mgF = -0.25 * uFarMax * mKc;
  float mtm = min(min(mtA, mtG), mtF);
  float meA = exp(-(mtA - mtm) / 0.04);
  float meG = exp(-(mtG - mtm) / 0.04);
  float meF = exp(-(mtF - mtm) / 0.04);
  vec3 mnA = mNl > 1.0e-9 ? -mGrad / mNl : -mRd;
  vec3 mnG = length(mKb) > 1.0e-9 ? -normalize(mKb) : -mRd;
  vec3 mnF = length(mgF) > 1.0e-9 ? -normalize(mgF) : -mRd;
  vec3 mnM = meA * mnA + meG * mnG + meF * mnF;
  mnM = length(mnM) > 1.0e-9 ? normalize(mnM) : mnA;
  vec3 mnK = length(mKa) > 1.0e-9 ? -normalize(mKa) : -mRd;
  float mwK = smoothstep(-0.05, 0.05, (mC.r - 0.5) - mtm);
  vec3 mN = normalize(mix(mnM, mnK, mwK));
  float mW = meA / (meA + meG + meF) * (1.0 - mwK);
  // How fast the surface is moving inwards, in cells per unit of the play: the density's rate over its gradient (a floor keeps a blurred grey region from reading as a rush).
  float mSpeed = mW * max((uLevelRate - mRhoT) * uXRate, 0.0) / max(mNl, 0.05);
  vec3 mView = (uModelView * vec4(uOrigin + mG * uCell, 1.0)).xyz;
  vViewPosition = -mView;
  vec3 mNView = normalize(mat3(uModelView) * mN);
  vec3 mPush = mView + normalize(mView) * uDepthPush;
  vec4 mClip = uProj * vec4(mPush, 1.0);
  gl_FragDepth = (mClip.z / mClip.w) * 0.5 + 0.5;
`,Je=`
  float faceDirection = 1.0;
  vec3 normal = mNView;
  vec3 nonPerturbedNormal = normal;
`,Qe=`
  float mI = clamp(mSpeed / uHeatRef, 0.0, 1.6);
  // A rim: the heat gathers where the surface turns away from the eye (the edge of the cut). The turn is measured on the drawn surface itself (how fast its depth changes from pixel to pixel
  // against the pixel's footprint: the tangent of the angle from the view), not on the field's gradient, which is no normal where the field is flat and the surface sweeps through a plateau at once.
  float mPxW = uPixelFixed > 0.0 ? uPixelFixed : length(mView) * uPixel;
  float mSlope = length(vec2(dFdx(mView.z), dFdy(mView.z))) / max(mPxW, 1.0e-9);
  // both must say glancing: the drawn surface's slope (steady, but it speckles where the march's hits jump) and the field's normal (smooth, but wrong on a plateau)
  float mGlance = smoothstep(0.64, 0.97, 1.0 - abs(dot(mNView, normalize(vViewPosition))));
  float mEdge = mix(0.03, 1.0, min(mGlance, smoothstep(5.0, 14.0, mSlope)));
  float mH = smoothstep(0.30, 1.0, mI);
  mH *= mH;
  // Either hot or metal, with a short ramp between: a half-way tint of orange on grey reads as dirt, not as heat.
  float mHot = smoothstep(0.10, 0.55, mH * mEdge);
  vec3 mHeat = mix(uHeatA, uHeatB, smoothstep(0.5, 1.4, mI)) * mHot * uHeatGain;
  float mDim = mHot * 0.94;
  gl_FragColor = vec4(outgoingLight * (1.0 - mDim) + mHeat, mCover);
`;function _e(r,e){Object.assign(r.uniforms,e),r.vertexShader=S(r.vertexShader,"#include <common>",`#include <common>
varying vec3 vMorphPos;`),r.vertexShader=S(r.vertexShader,"#include <begin_vertex>",`vec3 transformed = vec3( position );
vMorphPos = position;`);let t=r.fragmentShader;t=S(t,"varying vec3 vViewPosition;","vec3 vViewPosition;"),t=S(t,"#include <common>",`#include <common>
${$e}`),t=S(t,"#include <clipping_planes_fragment>",`#include <clipping_planes_fragment>
${Ye}`),t=S(t,"#include <normal_fragment_begin>",Je),t=S(t,"#include <opaque_fragment>",Qe),r.fragmentShader=t}function Le(r,e){Object.assign(r.uniforms,e),r.vertexShader=S(r.vertexShader,"#include <common>",`#include <common>
varying vec3 vFinalPos;`),r.vertexShader=S(r.vertexShader,"#include <begin_vertex>",`vec3 transformed = vec3( position );
vFinalPos = position;`),r.fragmentShader=S(r.fragmentShader,"#include <common>",`#include <common>
varying vec3 vFinalPos;
uniform vec3 uSweepDir;
uniform vec2 uSweepRange;
uniform float uSweep;
uniform float uSweepWidth;
uniform vec3 uSweepColour;`),r.fragmentShader=S(r.fragmentShader,"#include <emissivemap_fragment>",`#include <emissivemap_fragment>
  {
    float span = max(uSweepRange.y - uSweepRange.x, 1.0e-9);
    float w = max(uSweepWidth * span, 1.0e-9);
    float centre = uSweepRange.x - 2.0 * w + (span + 4.0 * w) * uSweep;
    float d = (dot(vFinalPos, uSweepDir) - centre) / w;
    totalEmissiveRadiance += uSweepColour * exp(-d * d) * step(0.0, uSweep);
  }`)}var Ee=`
uniform float uInflate;
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position + normal * uInflate, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`,Ge=`
uniform float uShell;
uniform float uRim;
uniform vec3 uColourA;
uniform vec3 uColourB;
varying vec3 vN;
varying vec3 vV;
void main() {
  float c = abs(dot(normalize(vN), normalize(vV)));
  float rim = pow(1.0 - c, 3.0);
  float a = uShell * (0.004 + uRim * rim);
  gl_FragColor = vec4(mix(uColourA, uColourB, rim) * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`,Ve=`
attribute vec3 aVelocity;
attribute float aT0;
attribute float aSeed;
uniform float uU;
uniform float uLife;
uniform vec3 uGravity;
uniform float uScale;
uniform float uSize;
varying float vAlpha;
void main() {
  float a = uU - aT0;
  float k = a / uLife;
  if (a < 0.0 || k > 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    return;
  }
  vec3 p = position + aVelocity * a + 0.5 * uGravity * a * a;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vAlpha = smoothstep(0.0, 0.06, k) * pow(1.0 - k, 1.7) * (0.55 + 0.45 * aSeed);
  gl_PointSize = max(2.2, uSize * (0.65 + 0.7 * aSeed) * uScale / max(-mv.z, 1.0e-4));
}
`,Be=`
uniform vec3 uColour;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, r);
  a *= a * vAlpha;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColour * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;var G=[{step:.4,cheapNormal:!1},{step:.6,cheapNormal:!1},{step:.9,cheapNormal:!1},{step:1.1,cheapNormal:!0},{step:1.4,cheapNormal:!0}],Ze={colour:[.8,.82,.85],metalness:.92,roughness:.34},et=[1,.3,.05],tt=[1,.66,.22],He=[.62,.66,.72],at=[.9,.93,.97],V={radius:.028,headRadius:.085,head:.3},rt=.72,it=36,ot=1,Oe=12,nt=600,Ne={from:.22,to:.6};function I(r){return new O().setRGB(r[0],r[1],r[2],j)}var A=r=>new f(r.r,r.g,r.b);function Ie(r,e){return r.length===0?0:r[Math.min(r.length-1,Math.max(0,Math.floor(e*r.length)))]}var We=[0,1,3,0,3,2,4,6,7,4,7,5,0,4,5,0,5,1,2,3,7,2,7,6,0,2,6,0,6,4,1,5,7,1,7,3];function st(){return typeof matchMedia=="function"&&matchMedia("(prefers-reduced-motion: reduce)").matches}var lt=()=>new Promise(r=>setTimeout(r,0));function mt(r,e,t){let a=r.manifest.quantisation,i=r.iterations[r.iterations.length-1],o=e.smoothed(i.grid),n=new Float32Array(r.cells);for(let m=0;m<n.length;m++){let s=r.classes?r.classes[m]:1;n[m]=s===1||s===2?a.offset+a.scale*Math.max(o[m],t.keepRamp[m]):0}return Z(new Q(r.manifest.grid,n),{level:.5,upsample:1,origin:r.manifest.origin_m,cell:r.manifest.cell_m})}async function ut(r,e,t){if(r.iterations.length===0)throw new RangeError("the history holds no saved grid");let a=r.manifest,{nx:i,ny:o,nz:n}=a.grid,m=t.maxTexture3D();if(Math.max(i,o,n)+2>m)throw new RangeError(`The history's grid (${i} x ${o} x ${n} cells) does not fit this machine's 3-D textures (${m} texels along an axis, one of them padding on each side): the morph cannot be drawn here.`);let s=[],c=async(w,M)=>{let R=performance.now(),v=M();return s.push({step:w,ms:Math.round((performance.now()-R)*10)/10}),await lt(),v},p=ue(a.grid),u=await c("distance fields",()=>ge(a.grid,r.classes,a.origin_m,a.cell_m,e.exact??[],e.smooth)),d=await c("smoothing set-up",()=>new he(p,r.classes,u.keepRamp,e.smooth)),C=await c("plan",()=>new ce(r,{level:e.level??"carve",timeBlend:e.timeBlend??.6,phases:e.phases??{},hasFinal:e.final!==void 0})),g=e.final??await c("part mesh",()=>mt(r,d,u)),b=e.shell!==!1?await c("glass mesh",()=>Z(new Q(a.grid,e.shellSmooth?xe(u.shellField,a.grid,e.shellSmooth):u.shellField),{level:.5,upsample:1,origin:a.origin_m,cell:a.cell_m})):void 0;for(let w of new Set(C.at(0).indices))await c(`smooth frame ${w}`,()=>d.smoothed(r.iterations[w].grid));return{layout:p,fields:u,packer:d,plan:C,partMesh:g,shell:b,steps:s}}var Ue=class r{history;stage;plan;clock=new le;tracker=new Re;group=new se;layout;fields;packer;volume;windowData;body;bodyMaterial;uniforms;shell;shellUniforms;arrows=[];final;shadows=[];sparks;environment;hostEnvironment;lit=[];offs=[];startup=[];restoreShadow;removeLayer;removeHook;diagonal;cameraPlan;lastCamera;cameraFree=!1;skip=0;stepCells=.4;onDisposeCallbacks=new Set;windowStart=-1;samples=-1;uploads=0;applied;auto;level;disposed=!1;lastDraw=0;intervals=[];recent=[];drawn=0;tmpMatrix=new X;tmpVec=new f;tmpSize=new q;static async create(e,t,a,i){let o=await ut(e,t,a);return i?.(),new r(e,t,a,o)}constructor(e,t,a,i){this.history=e,this.stage=a,this.startup.push(...i.steps);let o=performance.now(),n=o,m=l=>{let h=performance.now();this.startup.push({step:l,ms:Math.round((h-n)*10)/10}),n=h},s=e.manifest,{nx:c,ny:p,nz:u}=s.grid;this.layout=i.layout,this.fields=i.fields,this.packer=i.packer;let d=t.finish??Ze;this.plan=i.plan,this.auto=(t.quality??"auto")==="auto",this.level=typeof t.quality=="number"?Math.min(G.length-1,Math.max(0,Math.round(t.quality))):0,this.diagonal=Math.hypot(c+1,p+1,u+1),m("state"),this.hostEnvironment=t.environment==="host"&&a.hostEnvironment()!==void 0,this.buildEnvironment();let C=this.hostEnvironment||a.environment?1:.5;m("environment"),this.windowData=new Uint8Array(this.layout.tx*this.layout.ty*this.layout.tz*4),this.volume=this.tracker.track("texture",new ne(this.windowData,this.layout.tx,this.layout.ty,this.layout.tz));for(let l of[this.volume])l.format=oe,l.type=K,l.minFilter=L,l.magFilter=L,l.wrapS=l.wrapT=l.wrapR=ie,l.unpackAlignment=1,l.generateMipmaps=!1;let g=this.tracker.track("texture",new ne(this.fields.texels,this.layout.tx,this.layout.ty,this.layout.tz));g.format=oe,g.type=K,g.minFilter=L,g.magFilter=L,g.wrapS=g.wrapT=g.wrapR=ie,g.unpackAlignment=1,g.generateMipmaps=!1,g.needsUpdate=!0,this.uploads++;let b=t.heat??{},w=I(b.colourA??et),M=I(b.colourB??tt),R=Math.max(0,b.gain??1),v=s.quantisation,B=l=>l+.5;this.uniforms={uVol:{value:this.volume},uCls:{value:g},uTex:{value:new f(this.layout.tx,this.layout.ty,this.layout.tz)},uBoxMin:{value:new f(-.5,-.5,-.5)},uBoxMax:{value:new f(B(c),B(p),B(u))},uOrigin:{value:new f(...s.origin_m)},uCell:{value:s.cell_m},uCam:{value:new f},uFwd:{value:new f(0,0,-1)},uModelView:{value:new X},uProj:{value:new X},uCR:{value:[0,1,0,0]},uCRd:{value:[0,0,0,0]},uDecode:{value:new q(v.scale*255,v.offset)},uLevel:{value:.5},uLevelRate:{value:0},uXRate:{value:1},uStep:{value:.5},uMaxSteps:{value:240},uCheap:{value:0},uDepthPush:{value:0},uHeatA:{value:A(w)},uHeatB:{value:A(M)},uHeatGain:{value:1.5*R},uHeatRef:{value:26},uAA:{value:0},uPixel:{value:.001},uPixelFixed:{value:0},uFill:{value:1e4},uFarMax:{value:this.fields.farMax+fe}};let z=new f((c+1)*s.cell_m,(p+1)*s.cell_m,(u+1)*s.cell_m),k=new f(s.origin_m[0]+c*s.cell_m/2,s.origin_m[1]+p*s.cell_m/2,s.origin_m[2]+u*s.cell_m/2),P=this.tracker.track("geometry",new N);{let l=[];for(let h=0;h<8;h++)l.push(k.x+(h&1?.5:-.5)*z.x,k.y+(h&2?.5:-.5)*z.y,k.z+(h&4?.5:-.5)*z.z);P.setAttribute("position",new x(new Float32Array(l),3)),P.setAttribute("normal",new x(new Float32Array(24),3)),P.setIndex(We)}this.bodyMaterial=this.tracker.track("material",new Y({color:new O().setRGB(d.colour[0],d.colour[1],d.colour[2],j),metalness:d.metalness,roughness:d.roughness,envMap:this.envTexture(),envMapIntensity:C,side:we,alphaToCoverage:!0})),this.lit.push(this.bodyMaterial),this.bodyMaterial.onBeforeCompile=l=>{_e(l,this.uniforms)},this.bodyMaterial.customProgramCacheKey=()=>"density-morph-body",this.body=new E(P,this.bodyMaterial),this.body.frustumCulled=!1,this.body.renderOrder=10,this.body.onBeforeRender=(l,h,y)=>this.beforeBody(l,y),this.group.add(this.body);let F={min:[s.origin_m[0],s.origin_m[1],s.origin_m[2]],max:[s.origin_m[0]+c*s.cell_m,s.origin_m[1]+p*s.cell_m,s.origin_m[2]+u*s.cell_m]},J=Math.max(c,p,u)*s.cell_m,W=i.partMesh,Ke=ct(W.positions,F);if(m("part"),i.shell){let l=i.shell,h=this.tracker.track("geometry",new N);h.setAttribute("position",new x(l.positions,3)),h.setAttribute("normal",new x(l.normals,3)),h.setIndex(new x(l.indices,1)),this.shellUniforms={uShell:{value:1}};let y=this.tracker.track("material",new $({vertexShader:Ee,fragmentShader:Ge,side:be,transparent:!1,depthWrite:!1,blending:te,blendEquation:ae,blendSrc:_,blendDst:re,blendSrcAlpha:_,blendDstAlpha:re,uniforms:{...this.shellUniforms,uInflate:{value:s.cell_m*.18},uRim:{value:t.shellRim??.085},uColourA:{value:A(I(t.shellTint?He.map((D,H)=>D+(t.shellTint[H]-D)*.5):He))},uColourB:{value:A(I(t.shellTint??at))}}}));this.shell=new E(h,y),this.shell.frustumCulled=!1,this.shell.renderOrder=5,this.group.add(this.shell)}m("glass");let je=A(w).lerp(A(M),.45);for(let l of t.arrows??[])this.arrows.push(this.makeArrow(this.snapToKeep(l,t.snapArrows!==!1,J),J,je));if(t.final&&(this.final=this.makeFinal(t.final,d,C)),m("arrows and final"),this.restoreShadow=a.hostShadow(!1),t.shadow!==!1&&(this.addShadow("space",ht(F),new Uint32Array(We),F.min[2]),this.addShadow("part",W.positions,W.indices,Ke.min[2])),m("shadows"),t.sparks!==void 0&&t.sparks!==!1){let l=t.sparks===!0?{}:t.sparks,h=ve(e,this.plan,{count:l.count,seed:l.seed,life:l.life});if(h.count>0){let y=this.tracker.track("geometry",new N);y.setAttribute("position",new x(h.birth.subarray(0,h.count*3),3)),y.setAttribute("aVelocity",new x(h.velocity.subarray(0,h.count*3),3)),y.setAttribute("aT0",new x(h.t0.subarray(0,h.count),1)),y.setAttribute("aSeed",new x(h.seed.subarray(0,h.count),1));let D={uU:{value:0},uLife:{value:h.life},uGravity:{value:new f(...h.gravity)},uScale:{value:1e3},uSize:{value:J*.0056},uColour:{value:A(w).lerp(A(M),.65).multiplyScalar(1.3*Math.max(.2,R))}},H=this.tracker.track("material",new $({vertexShader:Ve,fragmentShader:Be,uniforms:D,transparent:!0,depthWrite:!1,blending:te,blendEquation:ae,blendSrc:_,blendDst:_,blendSrcAlpha:_,blendDstAlpha:_})),T=new ke(y,H);T.frustumCulled=!1,T.renderOrder=30,T.onBeforeRender=(U,pt,Xe)=>{D.uScale.value=this.pixelScale(U,Xe)},this.sparks={points:T,set:h,uniforms:D},this.group.add(T)}}if(t.camera!==!1&&a.getCamera().projection==="perspective"){let l=t.camera??{},h=a.getCamera(),y=[h.position[0]-h.target[0],h.position[1]-h.target[1],h.position[2]-h.target[2]],D=Math.hypot(y[0],y[1],y[2])||1,H=Math.atan2(y[1],y[0])*180/Math.PI,T=Math.asin(Math.max(-1,Math.min(1,y[2]/D)))*180/Math.PI,U=st();this.cameraPlan={azimuthDeg:l.azimuthDeg??H,orbitDeg:U?0:l.orbitDeg??30,elevationDeg:l.elevationDeg??Math.min(32,Math.max(18,T)),fill:l.fill??.72,space:ee(F),part:U?ee(F):de(W.positions)}}let qe=Math.hypot(c,p,u)*s.cell_m/2*1.15;if(a.setDepthExtra([k.x,k.y,k.z],qe),this.removeLayer=a.addLayer(this.group),this.removeHook=a.addDrawHook(l=>this.onDraw(l)),this.offs.push(a.onResize(()=>this.reframe()),a.onContextRestored(()=>this.rebuildEnvironment())),typeof document<"u"){let l=()=>{this.lastDraw=0,this.skip=1};document.addEventListener("visibilitychange",l),this.offs.push(()=>document.removeEventListener("visibilitychange",l))}this.setRung(this.level),this.apply(0),m("first frame set up"),a.compile().catch(()=>{}),this.startup.push({step:"scene set-up (the constructor)",ms:Math.round((performance.now()-o)*10)/10})}envTexture(){return this.hostEnvironment?this.stage.hostEnvironment()??null:this.environment?this.environment.texture:null}buildEnvironment(e=!1){if(this.hostEnvironment)return;let t=Te();e||this.environment?.dispose(),this.environment=this.stage.makeEnvironment(t.room,.03),t.dispose()}rebuildEnvironment(){if(this.disposed)return;this.buildEnvironment(!0);let e=this.envTexture();for(let t of this.lit)t.envMap=e,t.needsUpdate=!0;this.stage.invalidate()}reframe(){this.disposed||!this.cameraPlan||this.cameraFree||!this.applied||(this.lastCamera=void 0,this.driveCamera(this.clock.position()))}snapToKeep(e,t,a){if(!t||!this.fields.hasKeep)return e;let i=this.history.manifest,o=Math.hypot(e.direction[0],e.direction[1],e.direction[2]);if(!(o>0))return e;let n=[e.direction[0]/o,e.direction[1]/o,e.direction[2]/o],m=[(e.tip[0]-i.origin_m[0])/i.cell_m,(e.tip[1]-i.origin_m[1])/i.cell_m,(e.tip[2]-i.origin_m[2])/i.cell_m],s=e.kind==="support"?1:-1,c=Math.min(this.diagonal,(e.length??a*(e.kind==="support"?.14:.24))/i.cell_m),p=v=>ye(this.fields,0,m[0]+n[0]*s*v,m[1]+n[1]*s*v,m[2]+n[2]*s*v),u=.25,d=16,C=8,g=(v,B)=>{let z=v,k=B;for(let P=0;P<14;P++){let F=(z+k)/2;p(F)>=.5?z=F:k=F}return(z+k)/2},b=-1,w=0;for(let v=0;v<=c;v+=u)if(p(v)>=.5)b=v,w=0;else if(w+=u,b>=0&&w>d)break;let M;if(b>=0)M=g(b,b+u);else for(let v=u;v<=C;v+=u)if(p(-v)>=.5){M=g(-v,-v+u);break}if(M===void 0)return e;let R=s*M*i.cell_m;return{...e,tip:[e.tip[0]+n[0]*R,e.tip[1]+n[1]*R,e.tip[2]+n[2]*R]}}makeArrow(e,t,a){let i=e.kind==="support",o=e.length??t*(i?.14:.24),n=new O(a.x,a.y,a.z),m=this.tracker.track("material",new Y({color:n,emissive:n,emissiveIntensity:.55,metalness:.15,roughness:.38,envMap:this.envTexture(),envMapIntensity:.6,transparent:!0}));this.lit.push(m);let s=o*(1-V.head),c=this.tracker.track("geometry",new Ce(o*V.radius,o*V.radius,s,24,1,!1));c.translate(0,s/2,0);let p=this.tracker.track("geometry",new Fe(o*V.headRadius,o*V.head,32,1,!1));p.translate(0,s+o*V.head/2,0);let u=new se;u.add(new E(c,m),new E(p,m));let d=new f(...e.direction).normalize();u.quaternion.setFromUnitVectors(new f(0,1,0),d),u.position.set(...e.tip).addScaledVector(d,-o),u.renderOrder=14;for(let C of u.children)C.renderOrder=14;return this.group.add(u),{group:u,material:m}}addShadow(e,t,a,i){let o=De(t,[a]);if(!o)return;let n=this.tracker.track("texture",new Me(o.data,o.width,o.height,Se,K));n.magFilter=L,n.minFilter=L,n.generateMipmaps=!1,n.unpackAlignment=1,n.needsUpdate=!0;let m=o.max[0]-o.min[0],s=o.max[1]-o.min[1],c=this.tracker.track("geometry",new Ae(1,1)),p={uMap:{value:n},uStrength:{value:0}},u=this.tracker.track("material",new $({vertexShader:ze,fragmentShader:Pe,transparent:!0,depthWrite:!1,uniforms:p})),d=new E(c,u);d.scale.set(m,s,1),d.position.set(o.min[0]+m/2,o.min[1]+s/2,i-Math.max(m,s)*.001),d.frustumCulled=!1,d.renderOrder=-2,this.group.add(d),this.shadows.push({mesh:d,uniforms:p,fade:e})}makeFinal(e,t,a){let i=this.tracker.track("geometry",new N);i.setAttribute("position",new x(e.positions,3)),i.setIndex(new x(e.indices,1)),e.normals?i.setAttribute("normal",new x(e.normals,3)):i.computeVertexNormals(),i.computeBoundingBox();let o=i.boundingBox,n=new f().subVectors(o.max,o.min),m=n.x>=n.y&&n.x>=n.z?new f(1,0,0):n.y>=n.z?new f(0,1,0):new f(0,0,1),s={value:-1},c=this.tracker.track("material",new Y({color:new O().setRGB(t.colour[0],t.colour[1],t.colour[2],j),metalness:t.metalness,roughness:t.roughness,envMap:this.envTexture(),envMapIntensity:a,transparent:!0,opacity:0,depthWrite:!0,polygonOffset:!0,polygonOffsetFactor:-1,polygonOffsetUnits:-4})),p={uSweepDir:{value:m},uSweepRange:{value:new q(o.min.dot(m),o.max.dot(m))},uSweep:s,uSweepWidth:{value:.09},uSweepColour:{value:A(I([.95,.96,1])).multiplyScalar(.3)}};this.lit.push(c),c.onBeforeCompile=d=>{Le(d,p)},c.customProgramCacheKey=()=>"density-morph-final";let u=new E(i,c);return u.frustumCulled=!1,u.renderOrder=12,u.visible=!1,this.group.add(u),{mesh:u,material:c,sweep:s}}pixelScale(e,t){let a=t;return a.isPerspectiveCamera?(e.getDrawingBufferSize(this.tmpSize),this.tmpSize.y/(2*Math.tan(a.fov*Math.PI/360))):0}beforeBody(e,t){let a=this.tmpMatrix.copy(this.body.matrixWorld).invert();this.uniforms.uCam.value.setFromMatrixPosition(t.matrixWorld).applyMatrix4(a),t.getWorldDirection(this.tmpVec),this.uniforms.uFwd.value.copy(this.tmpVec).transformDirection(a),this.uniforms.uModelView.value.multiplyMatrices(t.matrixWorldInverse,this.body.matrixWorld),this.uniforms.uProj.value.copy(t.projectionMatrix),e.getDrawingBufferSize(this.tmpSize);let i=t;if(i.isPerspectiveCamera)this.uniforms.uPixel.value=2*Math.tan(i.fov*Math.PI/360)/Math.max(1,this.tmpSize.y),this.uniforms.uPixelFixed.value=0;else{let o=t;this.uniforms.uPixelFixed.value=(o.top-o.bottom)/Math.max(1e-6,o.zoom)/Math.max(1,this.tmpSize.y)}if(this.samples<0){let o=e.getContext();this.samples=Number(o.getParameter(o.SAMPLES))||0}this.uniforms.uAA.value=this.samples>1&&G[this.level]&&!G[this.level].cheapNormal?1:0}driveCamera(e){if(!this.cameraPlan||this.cameraFree)return;let t=this.stage.getCamera();if(this.lastCamera&&!dt(t,this.lastCamera)){this.cameraFree=!0;return}let a=pe(this.cameraPlan,e,this.stage.viewShape());this.stage.setCamera({position:a.position,target:a.target,up:[0,0,1],projection:"perspective",zoom:1}),this.lastCamera=this.stage.getCamera()}apply(e){if(this.disposed)return;let t=this.plan.at(e);if(this.applied=t,t.k!==this.windowStart){let n=t.indices.map(m=>this.history.iterations[m].grid);this.packer.pack(n,this.windowData),this.volume.needsUpdate=!0,this.windowStart=t.k,this.uploads++}let a=this.uniforms;a.uCR.value=t.cr,a.uCRd.value=t.crd,a.uLevel.value=t.level,a.uLevelRate.value=t.levelRate,a.uXRate.value=t.xRate;let i=t.look;a.uDepthPush.value=i.handover>0?a.uCell.value*.25:0,this.body.visible=i.body>0,this.shell&&this.shellUniforms&&(this.shellUniforms.uShell.value=i.shell,this.shell.visible=i.shell>.003),a.uFill.value=this.fields.hasKeep?i.fill*(this.fields.farMax+1):1e4;for(let n of this.arrows)n.material.opacity=i.arrows,n.group.visible=i.arrows>.01;this.final&&(this.final.material.opacity=i.handover,this.final.mesh.visible=i.handover>.001,this.final.sweep.value=i.sweep),this.sparks&&(this.sparks.uniforms.uU.value=e,this.sparks.points.visible=i.body>0);let o=me(Ne.from,Ne.to,e);for(let n of this.shadows)n.uniforms.uStrength.value=rt*(n.fade==="space"?1-o:o),n.mesh.visible=n.uniforms.uStrength.value>.004;this.driveCamera(e),this.stage.invalidate()}onDraw(e){if(this.disposed)return!1;let t=this.lastDraw>0?(e-this.lastDraw)/1e3:0,a=this.clock.playing(),i=this.lastDraw>0?e-this.lastDraw:0;if(this.lastDraw=e,!a)return this.lastDraw=0,!1;this.recordInterval(i);let o=this.clock.advance(Math.min(t,ot),()=>this.apply(1));return o?this.apply(this.clock.position()):!this.clock.playing()&&this.clock.state()!=="ended"&&(this.lastDraw=0),o||(this.lastDraw=0),o}recordInterval(e){if(e>0){if(this.skip>0){this.skip--;return}this.drawn++,this.intervals.push(e),this.intervals.length>nt&&this.intervals.shift(),this.recent.push(e),this.recent.length>Oe&&this.recent.shift(),this.auto&&this.recent.length>=Oe&&this.level<G.length-1&&this.recent.filter(a=>a>it).length>=8&&(this.setRung(this.level+1),this.recent=[])}}setRung(e){this.level=Math.min(G.length-1,Math.max(0,e));let t=G[this.level],a=Math.max(t.step,this.diagonal/460);this.stepCells=a,this.uniforms.uStep.value=a,this.uniforms.uMaxSteps.value=Math.min(470,Math.ceil(this.diagonal/a)+3),this.uniforms.uCheap.value=t.cheapNormal?1:0,this.stage.invalidate()}play(e){this.disposed||(this.clock.state()==="ended"&&(this.cameraFree=!1,this.lastCamera=void 0),this.skip=1,this.clock.play(e),this.lastDraw=0,this.recent=[],this.apply(this.clock.position()))}seek(e){this.disposed||(this.clock.seek(e),this.lastDraw=0,this.apply(this.clock.position()))}pause(){this.disposed||(this.clock.pause(),this.lastDraw=0,this.stage.invalidate())}onEnd(e){return this.clock.onEnd(e)}onDispose(e){return this.onDisposeCallbacks.add(e),()=>{this.onDisposeCallbacks.delete(e)}}state(){return this.disposed?"disposed":this.clock.state()}position(){return this.clock.position()}quality(){return{level:this.level,auto:this.auto}}setQuality(e){if(!this.disposed){if(e==="auto"){this.auto=!0,this.recent=[];return}this.auto=!1,this.setRung(e)}}stats(){let e=[...this.intervals].sort((t,a)=>t-a);return{frames:this.plan.frames,grid:{...this.history.manifest.grid},levelStart:this.plan.level.start,levelEnd:this.plan.level.end,windowUploads:this.uploads,drawn:this.drawn,medianMs:Ie(e,.5),p95Ms:Ie(e,.95),qualityLevel:this.level,stepCells:this.stepCells,maxSteps:this.uniforms.uMaxSteps.value,sparks:this.sparks?this.sparks.set.count:0,startup:this.startup.map(t=>({...t}))}}currentFrame(){return this.applied}dispose(){if(!this.disposed){this.disposed=!0,this.clock.dispose();for(let e of this.offs)e();this.offs.length=0,this.removeHook(),this.removeLayer(),this.group.removeFromParent(),this.group.clear(),this.restoreShadow(),this.stage.setDepthExtra([0,0,0],0),this.tracker.disposeAll(),this.environment?.dispose(),this.environment=void 0,this.stage.invalidate();for(let e of[...this.onDisposeCallbacks])try{e()}catch{}this.onDisposeCallbacks.clear()}}};function ht(r){let e=new Float32Array(24);for(let t=0;t<8;t++)e[3*t]=t&1?r.max[0]:r.min[0],e[3*t+1]=t&2?r.max[1]:r.min[1],e[3*t+2]=t&4?r.max[2]:r.min[2];return e}function ct(r,e){if(r.length<3)return e;let t=[1/0,1/0,1/0],a=[-1/0,-1/0,-1/0];for(let i=0;i+2<r.length;i+=3)for(let o=0;o<3;o++){let n=r[i+o];n<t[o]&&(t[o]=n),n>a[o]&&(a[o]=n)}return{min:t,max:a}}function dt(r,e){let a=1e-5*(Math.hypot(e.position[0]-e.target[0],e.position[1]-e.target[1],e.position[2]-e.target[2])||1);for(let i=0;i<3;i++)if(Math.abs(r.position[i]-e.position[i])>a||Math.abs(r.target[i]-e.target[i])>a)return!1;return r.projection===e.projection}export{Ue as DensityMorphView,G as QUALITY_LADDER};
