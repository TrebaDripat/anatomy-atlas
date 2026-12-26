// Фабрика материалов: физически корректные ткани, процедурные CanvasTexture, «рентген», подсветка, срез с заливкой, бегущий поток.
import * as THREE from 'three';
import { noise, fbm, worley, clamp, smooth } from './kernel.js';

/** Общие uniform-ы всех материалов. */
export const G = { uTime: { value: 0 }, uFlowOn: { value: 1 }, uAccent: { value: new THREE.Color('#38BDF8') }, uCapLight: { value: 1 } };

// ───────── пресеты тканей. tex: рисунок; ts — повторов на см; ta — сила цвета; tb — сила рельефа; uv — текстура по UV (волокна вдоль v)
export const MAT = {
  bone:      { color: '#E4DCC8', rough: 0.68, tex: 'bone', ts: 0.21, ta: 0.48, tb: 0.3, cap: '#B4574A', sheen: 0.12 },
  tooth:     { color: '#F1ECE0', rough: 0.22, cc: 0.7, tex: 'organ', ts: 0.5, ta: 0.1, tb: 0.05, cap: '#E9DDBE' },
  cartilage: { color: '#BFD0D6', rough: 0.36, cc: 0.35, tex: 'organ', ts: 0.4, ta: 0.18, tb: 0.12, cap: '#D4E0E2' },
  ligament:  { color: '#D8D0BE', rough: 0.5, cc: 0.12, tex: 'fiber', ts: 0.5, ta: 0.5, tb: 0.5, uv: true, cap: '#CFC4AC' },
  muscle:    { color: '#9E3B3E', rough: 0.55, cc: 0.12, tex: 'fiber', ts: 0.3, ta: 0.95, tb: 0.95, uv: true, cap: '#A2383A', sheen: 0.35, sheenC: '#FF9A8A' },
  tendon:    { color: '#DDD3C0', rough: 0.42, cc: 0.25, tex: 'fiber', ts: 0.4, ta: 0.5, tb: 0.5, uv: true, cap: '#D8CDB6' },
  heart:     { color: '#A5322F', rough: 0.34, cc: 0.4, tex: 'fiber', ts: 0.35, ta: 0.55, tb: 0.35, cap: '#8E2F2C', sheen: 0.3, sheenC: '#FF8A78' },
  organ:     { color: '#B4574E', rough: 0.28, cc: 0.35, tex: 'organ', ts: 0.22, ta: 0.6, tb: 0.35, cap: '#9A4038' },
  liver:     { color: '#7A342F', rough: 0.28, cc: 0.4, tex: 'lobule', ts: 0.3, ta: 0.55, tb: 0.28, cap: '#6E2C28' },
  lung:      { color: '#C97E88', rough: 0.42, cc: 0.25, tex: 'lung', ts: 0.12, ta: 0.55, tb: 0.24, cap: '#B8606A', sheen: 0.3, sheenC: '#FFC2C8' },
  brain:     { color: '#D9A79C', rough: 0.36, cc: 0.4, tex: 'pial', ts: 0.16, ta: 0.22, tb: 0.12, cap: '#D8C3B2' },
  whiteMatter:{ color: '#EADFCD', rough: 0.45, cc: 0.2, tex: 'organ', ts: 0.3, ta: 0.22, tb: 0.15, cap: '#EADFCD' },
  gut:       { color: '#CF9080', rough: 0.3, cc: 0.4, tex: 'pial', ts: 0.18, ta: 0.7, tb: 0.25, cap: '#A9524A' },
  colon:     { color: '#B98A78', rough: 0.34, cc: 0.35, tex: 'pial', ts: 0.14, ta: 0.6, tb: 0.25, cap: '#8A4A3A' },
  mucosa:    { color: '#C8605C', rough: 0.24, cc: 0.55, tex: 'mucosa', ts: 0.35, ta: 0.5, tb: 0.6, cap: '#B24A48' },
  kidney:    { color: '#8C3B34', rough: 0.28, cc: 0.4, tex: 'organ', ts: 0.22, ta: 0.5, tb: 0.25, cap: '#8A3A30' },
  spleen:    { color: '#6C2A3C', rough: 0.3, cc: 0.35, tex: 'organ', ts: 0.25, ta: 0.55, tb: 0.3, cap: '#5E2030' },
  gland:     { color: '#C98F63', rough: 0.34, cc: 0.3, tex: 'fat', ts: 0.35, ta: 0.35, tb: 0.35, cap: '#C08458' },
  thyroid:   { color: '#A8483F', rough: 0.3, cc: 0.35, tex: 'fat', ts: 0.6, ta: 0.4, tb: 0.5, cap: '#9A3E36' },
  fat:       { color: '#E2BE6C', rough: 0.4, cc: 0.25, tex: 'fat', ts: 0.4, ta: 0.6, tb: 0.9, cap: '#DDB65E' },
  artery:    { color: '#D9383A', rough: 0.34, cc: 0.35, tex: 'vessel', ts: 0.5, ta: 0.3, tb: 0.2, uv: true, cap: '#7E1418' },
  vein:      { color: '#3A6FB8', rough: 0.36, cc: 0.35, tex: 'vessel', ts: 0.5, ta: 0.3, tb: 0.2, uv: true, cap: '#1E3A66' },
  nerve:     { color: '#E5C158', rough: 0.48, cc: 0.15, tex: 'fiber', ts: 0.8, ta: 0.45, tb: 0.35, uv: true, cap: '#EAD08A' },
  lymph:     { color: '#7FB58A', rough: 0.36, cc: 0.35, tex: 'organ', ts: 0.5, ta: 0.45, tb: 0.35, cap: '#6BA077' },
  airway:    { color: '#D8B6AE', rough: 0.38, cc: 0.3, tex: 'mucosa', ts: 0.3, ta: 0.35, tb: 0.3, cap: '#C08078' },
  membrane:  { color: '#C9D8E4', rough: 0.2, cc: 0.6, opacity: 0.28, tex: null, cap: '#A8C0D0' },
  fluid:     { color: '#7FC8E8', rough: 0.08, cc: 1, opacity: 0.38, tex: null, cap: '#7FC8E8' },
  glass:     { color: '#DCEFF8', rough: 0.05, cc: 1, opacity: 0.3, tex: null, cap: '#DCEFF8' },
  skin:      { color: '#D9A58A', rough: 0.52, cc: 0.06, tex: 'skin', ts: 0.22, ta: 0.35, tb: 0.35, cap: '#E0B48E', sheen: 0.3, sheenC: '#FFC9B0' },
  glow:      { color: '#FFFFFF', rough: 0.6, tex: null, emissive: 1, cap: '#FFFFFF' },
};

// ───────── процедурные CanvasTexture: R,G — градиент рельефа, B — вариация цвета
const cache = new Map();
function heights(kind, N) {
  const H = new Float32Array(N * N), A = new Float32Array(N * N), n2 = (u, v, f, s = 0) => noise(u * f + s, v * f + s * 1.7, 3.3 + s, f);
  const fb = (u, v, f, o = 4) => { let s = 0, a = 1, w = 0; for (let i = 0; i < o; i++) { s += a * n2(u, v, f, i * 7); w += a; a *= 0.55; f *= 2; } return s / w; };
  const cell = (u, v, f, s = 0) => worley(u * f, v * f, 0.5 + s, f);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N; let h = 0, a = 0.5;
    if (kind === 'bone') { const [p] = cell(u, v, 22), big = fb(u, v, 4); h = 0.5 * fb(u, v, 12) + 0.5 * big - 1.1 * smooth(0.22, 0.05, p); a = 0.5 + 0.22 * big + 0.12 * fb(u, v, 24, 2) - 0.3 * smooth(0.2, 0.05, p); }
    else if (kind === 'fiber') { const w = n2(u, v, 3) * 0.018, x = u + w, s1 = noise(x * 28, v * 2, 1.7, 28, 2), s2 = noise(x * 64, v * 4, 8.1, 64, 4), b = noise(x * 9, v * 2, 4.4, 9, 2); const g = Math.abs(s1); h = 1.1 * s1 + 0.7 * s2 + 0.8 * Math.abs(b) * 1.4; a = 0.5 + 0.2 * s1 + 0.14 * s2 + 0.16 * b - 0.22 * smooth(0.09, 0, Math.abs(b)) + 0.12 * smooth(0.05, 0, g); }
    else if (kind === 'organ') { const b = fb(u, v, 5), [p, q] = cell(u, v, 26); h = 0.7 * b + 0.35 * (q - p); a = 0.5 + 0.28 * b + 0.12 * (q - p - 0.35) + 0.1 * fb(u, v, 32, 2); }
    else if (kind === 'lobule') { const [p, q] = cell(u, v, 20), e = smooth(0, 0.28, q - p), b = fb(u, v, 4); h = 0.8 * e + 0.5 * b; a = 0.42 + 0.14 * e + 0.24 * b; }
    else if (kind === 'lung') { const w = n2(u, v, 5) * 0.03, [p, q] = cell(u + w, v - w, 7), e = smooth(0, 0.12, q - p), [p2, q2] = cell(u, v, 30, 3), b = fb(u, v, 4), soot = smooth(0.1, 0.55, b + 0.35 * n2(u, v, 14)); h = 0.9 * e + 0.5 * (q2 - p2) + 0.4 * b; a = 0.56 + 0.1 * b - 0.3 * (1 - e) * (0.45 + soot) + 0.14 * (q2 - p2 - 0.3) - 0.1 * soot; }
    else if (kind === 'pial') { const w = fb(u, v, 5, 3) * 0.09, r1 = Math.abs(noise((u + w) * 6, (v - w) * 6, 2.2, 6)), r2 = Math.abs(noise((u - w) * 13, (v + w) * 13, 6.2, 13)), b = fb(u, v, 5); h = 0.5 * b + 0.5 * smooth(0.05, 0, r1) + 0.3 * smooth(0.05, 0, r2); a = 0.55 + 0.16 * b - 0.3 * smooth(0.045, 0.0, r1) - 0.16 * smooth(0.05, 0, r2); }
    else if (kind === 'mucosa') { const [p, q] = cell(u, v, 24), b = fb(u, v, 6); h = 1.1 * smooth(0.55, 0, p) + 0.5 * b; a = 0.42 + 0.2 * smooth(0.5, 0, p) + 0.22 * b + 0.1 * (q - p); }
    else if (kind === 'fat') { const w = n2(u, v, 6) * 0.03, [p, q] = cell(u + w, v + w, 9), b = fb(u, v, 5); h = 1.5 * Math.sqrt(clamp(q - p)) + 0.2 * b; a = 0.36 + 0.3 * smooth(0, 0.3, q - p) + 0.15 * b; }
    else if (kind === 'vessel') { const s = noise(u * 5, v * 16, 1.1, 5, 16), b = fb(u, v, 5); h = 0.4 * s + 0.6 * b; a = 0.5 + 0.2 * b + 0.1 * s; }
    else { const b = fb(u, v, 5), [p, q] = cell(u, v, 34); h = 0.6 * (q - p) + 0.3 * b; a = 0.5 + 0.16 * b + 0.08 * (q - p - 0.3); }
    H[j * N + i] = h; A[j * N + i] = a;
  }
  return [H, A];
}
/** Возвращает (с кешированием) тайлящуюся CanvasTexture ткани. */
export function detailTexture(kind) {
  if (cache.has(kind)) return cache.get(kind);
  const N = kind === 'fiber' || kind === 'lung' ? 512 : 256, [H, A] = heights(kind, N), c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), im = g.createImageData(N, N), k = N / 40;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = j * N + i, dx = (H[j * N + (i + 1) % N] - H[j * N + (i + N - 1) % N]) * k, dy = (H[((j + 1) % N) * N + i] - H[((j + N - 1) % N) * N + i]) * k; im.data[q * 4] = 255 * clamp(0.5 + dx * 0.5); im.data[q * 4 + 1] = 255 * clamp(0.5 + dy * 0.5); im.data[q * 4 + 2] = 255 * clamp(A[q]); im.data[q * 4 + 3] = 255; }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; cache.set(kind, t); return t;
}

const FRAG_PARS = /* glsl */`
uniform float uHi, uGhost, uTime, uTexS, uTexA, uTexB, uFlowOn, uDim, uCapLight, uMaxIn; uniform vec3 uAccent, uCapCol, uFlow, uFlowCol, uGhostCol; uniform sampler2D uDet;
varying vec3 vOP; varying vec3 vON; varying vec2 vDUv;
#ifdef CAPS
uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix;
#endif
vec4 detTri(vec3 p, vec3 n){ vec3 w=pow(abs(n),vec3(4.0)); w/=(w.x+w.y+w.z+1e-5); vec3 a=texture2D(uDet,p.zy*uTexS).rgb,b=texture2D(uDet,p.xz*uTexS+0.37).rgb,c=texture2D(uDet,p.xy*uTexS+0.71).rgb;
  a.rg-=0.5; b.rg-=0.5; c.rg-=0.5; return vec4(w.x*vec3(0.0,a.g,a.r)+w.y*vec3(b.r,0.0,b.g)+w.z*vec3(c.r,c.g,0.0), w.x*a.b+w.y*b.b+w.z*c.b); }
vec3 bumpN(vec3 pos, vec3 N, vec2 dH, float fd){ vec3 sx=dFdx(pos), sy=dFdy(pos), r1=cross(sy,N), r2=cross(N,sx); float det=dot(sx,r1)*fd; vec3 g=sign(det)*(dH.x*r1+dH.y*r2); return normalize(abs(det)*N-g); }
`;
const FRAG_COLOR = /* glsl */`
float dA = 0.5; vec2 dHs = vec2(0.0);
#ifdef TEX_UV
{ vec3 q=texture2D(uDet, vDUv*uTexS).rgb; dA=q.b; vec2 gr=(q.rg-0.5)*2.0*uTexB; dHs=vec2(dot(gr,dFdx(vDUv)),dot(gr,dFdy(vDUv))); }
#elif defined(TEX_TRI)
{ vec4 q=detTri(vOP, normalize(vON)); dA=q.w; vec3 gr=q.xyz*2.0*uTexB; dHs=vec2(dot(gr,dFdx(vOP)),dot(gr,dFdy(vOP))); }
#endif
#if defined(TEX_UV) || defined(TEX_TRI)
diffuseColor.rgb *= pow(vec3(max(0.05,dA*2.0)), vec3(0.85,1.25,1.25)*uTexA);
#endif
`;
const FRAG_END = /* glsl */`
{
  float ndv=abs(dot(normalize(normal),normalize(vViewPosition))), fr=pow(clamp(1.0-ndv,0.0,1.0),2.4);
#ifdef FLOW
  { float b=fract(vDUv.y/uFlow.x-uTime*uFlow.y), w=smoothstep(0.0,0.10,b)*smoothstep(uFlow.z,uFlow.z*0.35,b); outgoingLight+=uFlowCol*w*uFlowOn*(0.35+0.65*ndv); }
#endif
#ifdef GLOW
  outgoingLight += diffuseColor.rgb*uCapLight;
#endif
  outgoingLight = mix(outgoingLight, vec3(dot(outgoingLight,vec3(0.3,0.5,0.2)))*0.35, uDim);
  outgoingLight += uAccent*uHi*(0.05+0.95*fr);
  float gh = clamp(uGhost,0.0,1.0);
#ifdef XRAY
  outgoingLight = mix(outgoingLight, uGhostCol*(0.10+1.15*fr)+outgoingLight*0.12, gh);
#endif
  diffuseColor.a = mix(diffuseColor.a, min(1.0, diffuseColor.a*(0.22+2.4*fr)+uHi*0.10*fr), gh);
  if(!(dot(outgoingLight,vec3(1.0))<200.0)) outgoingLight=vec3(0.0); // защита от NaN/Inf: bloom размазал бы их на весь кадр
  if(!(diffuseColor.a>=0.0)) diffuseColor.a=0.0;
#ifdef CAPS
  // заливка среза: фрагмент задней грани переносится на секущую плоскость вдоль луча взгляда
  vec4 pl=clippingPlanes[0]; vec3 vp=-vViewPosition; float t=-pl.w/dot(vp,pl.xyz); if(!(t>0.0&&t<1.0)) discard;
  vec3 cp=vp*t; mat4 mvi=inverse(modelViewMatrix); vec3 op=(mvi*vec4(cp,1.0)).xyz, on=normalize((mvi*vec4(pl.xyz,0.0)).xyz); float inn=length(vp-cp); if(inn>uMaxIn) discard; // точка дальше толщины тела — ошибка чётности незамкнутой сетки
  vec3 cc=mix(diffuse*vColor.rgb, uCapCol, smoothstep(0.10,0.42,inn));
  #if defined(TEX_UV) || defined(TEX_TRI)
  cc*=pow(vec3(max(0.05,detTri(op,on).w*2.0)),vec3(0.6,0.9,0.9)*max(uTexA,0.35));
  #endif
  cc=mix(cc,vec3(dot(cc,vec3(0.35,0.5,0.15))),0.16); float l=0.55+0.45*abs(dot(pl.xyz,normalize(cp))); outgoingLight=cc*l*0.95+0.012+uAccent*uHi*0.35; diffuseColor.a=1.0;
  vec4 cl=projectionMatrix*vec4(cp,1.0); float cd=cl.z/cl.w*0.5+0.5; gl_FragDepth=cd+(gl_FragCoord.z-cd)*0.004;
#endif
}
`;

/** Создаёт материал по дескриптору {mat, color, opacity, rough, cc, tex, ts, ta, tb, uv, cap, flow, double, emissive}. */
export function makeMaterial(o = {}, share = null) {
  const p = { ...(MAT[o.mat] || MAT.organ), ...Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && ['color', 'opacity', 'rough', 'cc', 'tex', 'ts', 'ta', 'tb', 'uv', 'cap', 'sheen', 'sheenC', 'emissive'].includes(k))) };
  const m = new THREE.MeshPhysicalMaterial({ color: p.color, roughness: p.rough, metalness: 0, clearcoat: p.cc || 0, clearcoatRoughness: 0.32, vertexColors: true, side: o.double ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: 1 });
  if (p.sheen) { m.sheen = p.sheen; m.sheenRoughness = 0.5; m.sheenColor.set(p.sheenC || '#FFF1DC'); }
  const u = share || { uHi: { value: 0 }, uGhost: { value: 0 }, uDim: { value: 0 }, uMaxIn: { value: 1e6 }, uTexS: { value: p.ts || 0.2 }, uTexA: { value: p.ta || 0 }, uTexB: { value: p.tb || 0 }, uDet: { value: p.tex ? detailTexture(p.tex) : null }, uCapCol: { value: new THREE.Color(p.cap || p.color) }, uGhostCol: { value: new THREE.Color(o.xray || '#86BEE6') }, uFlow: { value: new THREE.Vector3(12, 0.5, 0.5) }, uFlowCol: { value: new THREE.Color('#FF8A70') } };
  const d = m.defines = { ...m.defines };
  if (p.tex) d[p.uv ? 'TEX_UV' : 'TEX_TRI'] = '';
  if (p.emissive) d.GLOW = '';
  if (o.mat === 'skin' || o.xray) d.XRAY = '';
  if (o.flow && !share) { const f = { len: 14, speed: 0.6, width: 0.5, color: '#FF7A5A', gain: 0.55, ...o.flow }; d.FLOW = ''; u.uFlow.value.set(f.len, f.speed * (f.dir || 1), f.width); u.uFlowCol.value.set(f.color).multiplyScalar(f.gain); }
  m.userData = { u, base: p.opacity ?? 1, double: !!o.double };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u, { uTime: G.uTime, uFlowOn: G.uFlowOn, uAccent: G.uAccent, uCapLight: G.uCapLight });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON; varying vec2 vDUv;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP=position; vON=normal; vDUv=uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS).replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+(0.5-dA)*uTexA*0.45,0.06,1.0);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#if defined(TEX_UV) || defined(TEX_TRI)\nnormal=bumpN(-vViewPosition,normal,dHs,faceDirection);\n#endif')
      .replace('#include <opaque_fragment>', FRAG_END + '\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'atlas:' + Object.keys(m.defines).filter(k => /TEX|FLOW|CAPS|GLOW|XRAY/.test(k)).sort().join();
  setOpacity(m, 1); return m;
}
/** Непрозрачность слоя 0..1 (умножается на собственную прозрачность ткани); <1 включает френелевский «рентген». */
export function setOpacity(m, k) {
  const op = m.userData.base * k, tr = op < 0.995; m.opacity = op; m.userData.u.uGhost.value = tr ? clamp(1.25 - op) : 0;
  if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; } m.depthWrite = !tr || op > 0.8;
}
/** Материал заливки среза: задние грани, спроецированные на плоскость, там, где stencil насчитал «точка плоскости внутри тела». */
export function makeCapMaterial(o, base, planes) {
  const m = makeMaterial(o, base.userData.u); m.defines.CAPS = ''; m.side = THREE.BackSide; m.transparent = false; m.opacity = 1; m.depthWrite = true; m.clippingPlanes = planes;
  m.stencilWrite = true; m.stencilFunc = THREE.NotEqualStencilFunc; m.stencilRef = 0; m.stencilWriteMask = 0; return m;
}
