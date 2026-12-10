import{c as H}from"./chunk-G7RRI7MP.js";var K=class{live_={geometry:new Set,material:new Set,texture:new Set};disposed_=0;track(t,r){return this.live_[t].add(r),r}release(t,r){this.live_[t].delete(r)&&(r.dispose(),this.disposed_++)}live(){let t=this.live_.geometry.size,r=this.live_.material.size,h=this.live_.texture.size;return{geometry:t,material:r,texture:h,total:t+r+h}}disposedCount(){return this.disposed_}disposeAll(){let t=0;for(let r of["geometry","material","texture"]){for(let h of this.live_[r])h.dispose(),t++;this.live_[r].clear()}return this.disposed_+=t,t}};function Q(e,t,r={}){let h=r.resolution??160,L=r.blur??.035,V=r.margin??.18,g=1/0,x=1/0,S=-1/0,_=-1/0;for(let n of t)for(let m of n){let u=e[m*3],i=e[m*3+1];u<g&&(g=u),u>S&&(S=u),i<x&&(x=i),i>_&&(_=i)}if(!(S>g)||!(_>x))return;let N=Math.max(S-g,_-x),C=N*V,M=g-C,y=x-C,U=S-g+2*C,j=_-x+2*C,c=Math.max(U,j)/h,s=Math.max(2,Math.ceil(U/c)),f=Math.max(2,Math.ceil(j/c)),d=new Float32Array(s*f);for(let n of t)for(let m=0;m+2<n.length;m+=3){let u=n[m],i=n[m+1],l=n[m+2],a=(e[u*3]-M)/c,o=(e[u*3+1]-y)/c,v=(e[i*3]-M)/c,p=(e[i*3+1]-y)/c,A=(e[l*3]-M)/c,k=(e[l*3+1]-y)/c,P=(v-a)*(k-o)-(p-o)*(A-a);if(P===0)continue;let X=Math.max(0,Math.floor(Math.min(a,v,A)-.5)),Y=Math.min(s-1,Math.ceil(Math.max(a,v,A)-.5)),q=Math.max(0,Math.floor(Math.min(o,p,k)-.5)),W=Math.min(f-1,Math.ceil(Math.max(o,p,k)-.5));for(let E=q;E<=W;E++){let R=E+.5;for(let T=X;T<=Y;T++){let D=T+.5,$=((v-D)*(k-R)-(p-R)*(A-D))/P,G=((A-D)*(o-R)-(k-R)*(a-D))/P,z=1-$-G;$>=0&&G>=0&&z>=0&&(d[E*s+T]=1)}}}let w=Math.max(1,Math.round(N*L/c)),F=new Float32Array(s*f),B=n=>{let m=n?f:s,u=n?s:f,i=(l,a)=>n?l*s+a:a*s+l;for(let l=0;l<m;l++){let a=0;for(let o=-w;o<=w;o++)a+=o>=0&&o<u?d[i(l,o)]:0;for(let o=0;o<u;o++){F[i(l,o)]=a/(2*w+1);let v=o+w+1,p=o-w;v<u&&(a+=d[i(l,v)]),p>=0&&(a-=d[i(l,p)])}}[d,F]=[F,d]};for(let n=0;n<3;n++)B(!0),B(!1);let O=new Uint8Array(s*f);for(let n=0;n<O.length;n++)O[n]=Math.round(Math.min(1,d[n])*255);return{data:O,width:s,height:f,min:[M,y],max:[M+s*c,y+f*c]}}var b=(e,t,r)=>{if(!e.includes(t))throw new Error(`site look: three's shader no longer contains ${t}`);return e.replace(t,r)},Z=`
vec3 siteLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
`;function re(e,t){Object.assign(e.uniforms,t),e.vertexShader=b(e.vertexShader,"#include <common>",`#include <common>
uniform float uFactor;
attribute vec3 aDisp;
attribute float aScalar;
varying float vScalar;`),e.vertexShader=b(e.vertexShader,"#include <begin_vertex>",`vec3 transformed = position + uFactor * aDisp;
vScalar = aScalar;`),e.fragmentShader=b(e.fragmentShader,"#include <common>",`#include <common>
uniform vec3 uTable[${64}];
uniform float uMin;
uniform float uMax;
uniform float uContour;
uniform float uClampAbove;
uniform vec3 uAbove;
uniform vec3 uBelow;
uniform vec3 uPlain;
varying float vScalar;
${Z}`),e.fragmentShader=b(e.fragmentShader,"#include <color_fragment>",`
  {
    vec3 c = uPlain;
    if (uContour > 0.5) {
      float span = max(uMax - uMin, 1.0e-30);
      float t = (vScalar - uMin) / span;
      float tol = span * ${H.toExponential(1)};
      // A value past either end of the range takes that end's colour: the ends are the reported extremes, not the data's.
      float s = clamp(t, 0.0, 1.0) * ${63 .toFixed(1)};
      int i0 = int(floor(s));
      int i1 = min(i0 + 1, ${63});
      c = mix(uTable[i0], uTable[i1], s - float(i0));
    }
    diffuseColor.rgb = siteLinear(c);
  }`)}function oe(e,t){e.uniforms.uShift=t,e.vertexShader=b(e.vertexShader,"#include <common>",`#include <common>
uniform vec3 uShift;`),e.vertexShader=b(e.vertexShader,"#include <begin_vertex>","vec3 transformed = position + uShift;")}var ae=`
uniform float uFactor;
attribute vec3 aDisp;
attribute float aMark;
varying float vMark;
#include <clipping_planes_pars_vertex>
void main() {
  vec3 p = position + uFactor * aDisp;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  vMark = aMark;
  #include <clipping_planes_vertex>
}
`,ie=`
uniform vec3 uColor;
uniform float uOpacity;
varying float vMark;
#include <clipping_planes_pars_fragment>
void main() {
  #include <clipping_planes_fragment>
  gl_FragColor = vec4(uColor, uOpacity * smoothstep(0.0, 1.0, vMark));
}
`,le=`
uniform vec3 uColor;
#include <clipping_planes_pars_fragment>
void main() {
  #include <clipping_planes_fragment>
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  float inner = smoothstep(0.50, 0.58, r);
  float outer = 1.0 - smoothstep(0.80, 0.88, r);
  float ring = inner * outer;
  float halo = (smoothstep(0.38, 0.5, r) * (1.0 - smoothstep(0.88, 1.0, r))) * 0.55;
  vec3 c = mix(vec3(0.02, 0.03, 0.06), uColor, step(0.5, ring));
  float a = max(ring, halo);
  if (a < 0.01) discard;
  gl_FragColor = vec4(c, a);
}
`,ce=`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`,se=`
uniform sampler2D uMap;
uniform float uStrength;
varying vec2 vUv;
void main() {
  float a = texture2D(uMap, vUv).r * uStrength;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;export{K as a,Q as b,re as c,oe as d,ae as e,ie as f,le as g,ce as h,se as i};
