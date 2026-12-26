// Упаковка геометрии для передачи из воркера: компактные типы без потери видимого качества.
import { THREE } from './kernel.js';
const q16 = (a, s) => { const T = s ? Int16Array : Uint16Array, k = s ? 32767 : 65535, r = new T(a.length); for (let i = 0; i < a.length; i++) r[i] = Math.round(Math.min(1, Math.max(s ? -1 : 0, a[i])) * k); return r; };
const half = a => { const r = new Uint16Array(a.length), f = THREE.DataUtils.toHalfFloat; for (let i = 0; i < a.length; i++) r[i] = f(a[i]); return r; }; // цвет бывает ярче 1 (гребни), поэтому half-float
/** items из ctx → [сериализуемые записи, список ArrayBuffer для transfer]. */
export function packItems(items) {
  const buf = [], put = a => { buf.push(a.buffer); return a; }, seen = new Map();
  const out = items.map(it => {
    const g = it.geometry; let G = seen.get(g);
    if (!G) {
      const A = g.attributes, flat = a => (a.array.length === a.count * a.itemSize && !a.isInterleavedBufferAttribute ? a.array : Float32Array.from({ length: a.count * a.itemSize }, (_, i) => a.getComponent((i / a.itemSize) | 0, i % a.itemSize)));
      G = { p: put(new Float32Array(flat(A.position))), n: put(q16(flat(A.normal), true)), c: A.color ? put(half(flat(A.color))) : null, u: A.uv ? put(new Float32Array(flat(A.uv))) : null, i: g.index ? put(new Uint32Array(g.index.array)) : null, m: g.morphAttributes.position?.length ? g.morphAttributes.position.map(a => put(new Float32Array(a.array))) : null }; seen.set(g, G);
    }
    return { id: it.id, side: it.side, part: it.part, partLat: it.partLat, o: it.o, g: G };
  });
  return [out, buf];
}
export function unpackItems(list) {
  const seen = new Map();
  return list.map(it => {
    let g = seen.get(it.g);
    if (!g) { const G = it.g; g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(G.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(G.n, 3, true)); if (G.c) g.setAttribute('color', new THREE.Float16BufferAttribute(G.c, 3)); if (G.u) g.setAttribute('uv', new THREE.BufferAttribute(G.u, 2)); if (G.i) g.setIndex(new THREE.BufferAttribute(G.p.length / 3 > 65535 ? G.i : new Uint16Array(G.i), 1)); if (G.m) { g.morphAttributes.position = G.m.map(a => new THREE.BufferAttribute(a, 3)); g.morphTargetsRelative = true; } seen.set(it.g, g); }
    return { ...it, geometry: g, g: undefined };
  });
}
