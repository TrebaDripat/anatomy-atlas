// Мышцы конечностей. Брюшки — «кольцевые» сетки: сечение каждого уровня находится лучами из середины брюшка до ближайшей
// границы (оболочка тела, кость, равноудалённая поверхность с соседом). Поэтому мышцы плотно упакованы и не пересекаются,
// а рёбра сетки идут вдоль волокон: рельеф пучков и UV получаются без растяжения.
import { THREE, capsule, table, spline, clamp, mix, smooth, noise, smax, hex, mixC, norm, sub, add, mul, cross, dot, lerp3, dist, merge, mirrorGeom, frames, pathLength, project } from './kernel.js';
import { BONY, PATHS, bodySDF } from './landmarks.js';

const RAD = Math.PI / 180;

// ───────────────────────── поля
/** Оболочка тела в полярной таблице вокруг оси конечности axis(y) ⇒ [x,z]: быстрая замена bodySDF. */
function polarEnv(axis, y0, y1, dy, nt) {
  const ny = Math.ceil((y1 - y0) / dy) + 1, R = new Float32Array(ny * nt), C = new Float32Array(ny * 2);
  for (let j = 0; j < ny; j++) {
    const y = y0 + j * dy, [cx, cz] = axis(y); C[j * 2] = cx; C[j * 2 + 1] = cz;
    for (let i = 0; i < nt; i++) {
      const a = i / nt * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a); let s = 0.5;
      for (let q = 0; q < 40; q++) { const x = cx + dx * s; if (x < 0.35 || s > 16) break; const d = bodySDF(x, y, cz + dz * s); if (d > -0.01) break; s += Math.max(0.02, -d * 0.9); }
      R[j * nt + i] = s;
    }
  }
  return (x, y, z) => {
    let f = (y - y0) / dy; f = f < 0 ? 0 : f > ny - 1.001 ? ny - 1.001 : f; const j = f | 0, u = f - j;
    const dx = x - mix(C[j * 2], C[j * 2 + 2], u), dz = z - mix(C[j * 2 + 1], C[j * 2 + 3], u);
    let t = Math.atan2(dz, dx) / (Math.PI * 2); if (t < 0) t += 1; t *= nt; const i = Math.min(nt - 1, t | 0), v = t - i, i1 = (i + 1) % nt, a = j * nt, b = a + nt;
    return (Math.sqrt(dx * dx + dz * dz) - mix(mix(R[a + i], R[a + i1], v), mix(R[b + i], R[b + i1], v), u)) * 0.96;
  };
}

/**
 * Брюшко, заданное сечениями по высоте: строки [y, x, z, a, b, ang, bend].
 * a — полуширина вдоль поверхности, b — полутолщина, ang — азимут наружной нормали (0 вперёд, 90 латерально, 180 назад, 270 медиально),
 * bend — радиус изгиба сечения (мышца огибает кость).
 */
function belly(name, rows, o = {}) {
  let ang = 0, bend = 0; rows = rows.map(r => { ang = r[5] ?? ang; bend = r[6] ?? bend; return [r[0], [r[1], r[2], Math.max(0.06, r[3]), Math.max(0.05, r[4]), ang, bend ? 1 / bend : 0]]; });
  const T = table(rows), ya = Math.min(rows[0][0], rows[rows.length - 1][0]), yb = Math.max(rows[0][0], rows[rows.length - 1][0]);
  const n = Math.max(4, Math.ceil((yb - ya) / 0.5)), D = new Float32Array((n + 1) * 7), inv = n / (yb - ya);
  for (let i = 0; i <= n; i++) { const q = T(ya + (yb - ya) * i / n); D.set([q[0], q[1], q[2], q[3], Math.sin(q[4] * RAD), Math.cos(q[4] * RAD), q[5]], i * 7); }
  const S = new Float32Array(7);
  const at = y => { let t = (y - ya) * inv; t = t < 0 ? 0 : t > n - 1e-4 ? n - 1e-4 : t; const i = t | 0, u = t - i, q = i * 7; for (let c = 0; c < 7; c++) S[c] = D[q + c] + (D[q + 7 + c] - D[q + c]) * u; return S; };
  const f = (x, y, z) => {
    const e = y < ya ? ya - y : y > yb ? y - yb : 0; if (e > 2) return e;
    let t = (y - ya) * inv; t = t < 0 ? 0 : t > n - 1e-4 ? n - 1e-4 : t; const i = t | 0, w = t - i, q = i * 7;
    const dx = x - (D[q] + (D[q + 7] - D[q]) * w), dz = z - (D[q + 1] + (D[q + 8] - D[q + 1]) * w), a = D[q + 2] + (D[q + 9] - D[q + 2]) * w, b = D[q + 3] + (D[q + 10] - D[q + 3]) * w;
    const h = dx * dx + dz * dz, far = a + b + 3; if (h > far * far) return Math.sqrt(h) - a - b;
    const ns = D[q + 4] + (D[q + 11] - D[q + 4]) * w, nc = D[q + 5] + (D[q + 12] - D[q + 5]) * w, k = D[q + 6] + (D[q + 13] - D[q + 6]) * w;
    let u = dx * nc - dz * ns, v = dx * ns + dz * nc;
    if (k > 0.01) { const r = 1 / k, p = r + v, l = Math.sqrt(u * u + p * p); u = r * Math.atan2(u, p); v = l - r; }
    const k0 = Math.sqrt(u * u / (a * a) + v * v / (b * b)), k1 = Math.sqrt(u * u / (a * a * a * a) + v * v / (b * b * b * b)), d = k1 < 1e-9 ? -Math.min(a, b) : k0 * (k0 - 1) / k1;
    return e > 0 ? (d > 0 ? Math.sqrt(d * d + e * e) : e) : d;
  };
  return { name, f, at, D, n, ya, yb, ...o };
}
/** Отступ от кожи: сухожилия лежат поверхностнее брюшек. */
const marg = (m, b) => mix(Math.min(m, 0.34), m, smooth(0.15, 0.6, b));
/** Прижать поверхностные брюшки к оболочке: центр сдвигается по нормали так, чтобы наружный край лёг на env = −m. */
function press(b, env) {
  const { D, n, ya, yb } = b, k = b.press ?? 0, sh = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const y = ya + (yb - ya) * i / n, q = i * 7, nx = D[q + 4], nz = D[q + 5]; let s = 0;
    for (let e = 0; e < 5; e++) { const d = env(D[q] + nx * s, y, D[q + 1] + nz * s) + marg(b.m, D[q + 3]); s -= clamp(d, -2, 2); }
    const w = typeof k === 'function' ? k(y) : k; const e = clamp(s - D[q + 3], -1.4, 1.4); sh[i] = e > 0 ? e * w : e;
  }
  for (let r = 0; r < 4; r++) for (let i = 1; i < n; i++) sh[i] = (sh[i - 1] + sh[i] * 2 + sh[i + 1]) / 4;
  for (let i = 0; i <= n; i++) { D[i * 7] += D[i * 7 + 4] * sh[i]; D[i * 7 + 1] += D[i * 7 + 5] * sh[i]; }
}
const bbox = b => { const m = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i <= b.n; i++) { const q = i * 7, r = b.D[q + 2] + 0.5; m[0] = Math.min(m[0], b.D[q] - r); m[1] = Math.min(m[1], b.D[q + 1] - r); m[2] = Math.max(m[2], b.D[q] + r); m[3] = Math.max(m[3], b.D[q + 1] + r); } return m; };
/** Соседи каждого брюшка внутри области. */
function pack(list, env) {
  for (const b of list) { b.m ??= 0.5; press(b, env); }
  const box = list.map(bbox);
  list.forEach((b, i) => { b.nb = list.filter((c, j) => j !== i && c.ya < b.yb + 0.5 && c.yb > b.ya - 0.5 && box[i][0] < box[j][2] && box[i][2] > box[j][0] && box[i][1] < box[j][3] && box[i][3] > box[j][1]).map(c => ({ f: c.f, thin: c.mat === 'tendon' && b.mat !== 'tendon' })); b.env = env; });
}

// ───────────────────────── кольцевая сетка
const TS = 0.3, foldV = v => v * 0.42;   // вдоль волокна текстура вытянута
const gN = (P, J, K, N, C) => { // нормали сетки P[j][k] центральными разностями; k замкнут
  for (let j = 0; j < J; j++) {
    const a = Math.max(0, j - 1) * K, b = Math.min(J - 1, j + 1) * K; let sg = 0;
    for (let k = 0; k < K; k++) {
      const p = (j * K + (k + 1) % K) * 3, q = (j * K + (k + K - 1) % K) * 3, r = (b + k) * 3, s = (a + k) * 3, o = (j * K + k) * 3;
      const ux = P[p] - P[q], uy = P[p + 1] - P[q + 1], uz = P[p + 2] - P[q + 2], vx = P[r] - P[s], vy = P[r + 1] - P[s + 1], vz = P[r + 2] - P[s + 2];
      let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z) || 1; N[o] = x / l; N[o + 1] = y / l; N[o + 2] = z / l;
      sg += (P[o] - C[j * 3]) * N[o] + (P[o + 1] - C[j * 3 + 1]) * N[o + 1] + (P[o + 2] - C[j * 3 + 2]) * N[o + 2];
    }
    if (sg < 0) for (let k = j * K * 3; k < (j + 1) * K * 3; k++) N[k] = -N[k];
  }
};
/**
 * Собирает замкнутую геометрию из колец. P — J×K точек. relief(j,k) — смещение по нормали (см), uv(j,k) (k = 0..K) и color(j,k,nx,ny,nz) — атрибуты.
 */
function ringMesh(P, J, K, { relief, uv, color, us = 1, fit = true }) {
  const C = new Float32Array(J * 3), N = new Float32Array(J * K * 3);
  if (fit) for (let i = 0; i < P.length; i += 3) if (bodySDF(P[i], P[i + 1], P[i + 2]) > -0.33) P.set(project(bodySDF, [P[i], P[i + 1], P[i + 2]], -0.36, 4), i); // подмышка и промежность: не выходить к коже
  const cen = () => { C.fill(0); for (let j = 0; j < J; j++) for (let k = 0; k < K; k++) for (let c = 0; c < 3; c++) C[j * 3 + c] += P[(j * K + k) * 3 + c] / K; };
  cen(); gN(P, J, K, N, C);
  if (relief) { for (let j = 0; j < J; j++) for (let k = 0; k < K; k++) { const o = (j * K + k) * 3, h = relief(j, k); P[o] += N[o] * h; P[o + 1] += N[o + 1] * h; P[o + 2] += N[o + 2] * h; } cen(); gN(P, J, K, N, C); }
  const W = K + 1, n = J * W + 2, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), tex = new Float32Array(n * 2), idx = [];
  for (let j = 0; j < J; j++) for (let k = 0; k <= K; k++) {
    const o = (j * K + k % K) * 3, v = j * W + k; for (let c = 0; c < 3; c++) { pos[v * 3 + c] = P[o + c]; nor[v * 3 + c] = N[o + c]; }
    const q = uv(j, k % K === 0 && k ? K : k), r = color(j, k, N[o], N[o + 1], N[o + 2]); tex[v * 2] = q[0] * us; tex[v * 2 + 1] = foldV(q[1]); col[v * 3] = r[0]; col[v * 3 + 1] = r[1]; col[v * 3 + 2] = r[2];
  }
  // ориентация обхода: сравниваем с нормалью в середине
  const jm = (J >> 1) * W, tri = (a, b, c) => { const e = [0, 1, 2].map(i => pos[b * 3 + i] - pos[a * 3 + i]), f = [0, 1, 2].map(i => pos[c * 3 + i] - pos[a * 3 + i]), m = cross(e, f); return m[0] * nor[a * 3] + m[1] * nor[a * 3 + 1] + m[2] * nor[a * 3 + 2]; };
  let s = 0; for (let k = 0; k < K; k++) s += Math.sign(tri(jm + k, jm + k + 1, jm + W + k)); const flip = s < 0;
  const T = (a, b, c) => (flip ? idx.push(a, c, b) : idx.push(a, b, c));
  for (let j = 0; j < J - 1; j++) for (let k = 0; k < K; k++) { const a = j * W + k, b = a + 1, c = a + W, d = c + 1; if ((j + k) & 1) { T(a, b, c); T(b, d, c); } else { T(a, b, d); T(a, d, c); } }
  for (const e of [0, 1]) { const j = e ? J - 1 : 0, v = J * W + e, j2 = e ? J - 2 : 1, t = norm([0, 1, 2].map(c => C[j * 3 + c] - C[j2 * 3 + c])); for (let c = 0; c < 3; c++) { pos[v * 3 + c] = C[j * 3 + c] + t[c] * 0.03; nor[v * 3 + c] = t[c]; col[v * 3 + c] = col[j * W * 3 + c]; } tex.set(tex.subarray(j * W * 2, j * W * 2 + 2), v * 2); for (let k = 0; k < K; k++) e ? T(v, j * W + k, j * W + k + 1) : T(v, j * W + k + 1, j * W + k); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(tex, 2)); g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1)); return g;
}

// ───────────────────────── цвет и рельеф ткани
const palette = () => ({ lo: hex('#742D2C'), mid: hex('#9B423E'), hi: hex('#B8665A'), pink: hex('#C79A8B'), ten: hex('#DBD1BD'), tenLo: hex('#C0B097') });
let PAL = null;
/** Цвет волокна: tone −1..1 (оттенок брюшка), s — поперёк, v — вдоль (см), ten 0..1 — сухожильность, occ — затенение, h — высота рельефа −1..1 */
function fibreColor(tone, s, v, ten, occ, h, seed) {
  PAL ||= palette(); const n1 = noise(s * 1.7 + seed, v * 0.1, seed * 1.3), n2 = noise(s * 0.5 + seed, v * 0.07, 4.1);
  let c = mixC(PAL.mid, n1 + h * 0.8 > 0 ? PAL.hi : PAL.lo, clamp(Math.abs(n1 * 0.7 + h * 0.45) + 0.0, 0, 0.85)); const l = 1 + tone * 0.22 + n2 * 0.12; c = [c[0] * l, c[1] * l, c[2] * l];
  if (ten > 0.001) { const t = mixC(PAL.ten, PAL.tenLo, clamp(0.35 - n1 * 0.9)); c = ten < 0.5 ? mixC(c, PAL.pink, ten * 2) : mixC(PAL.pink, t, ten * 2 - 1); }
  return [Math.min(1, c[0] * occ), Math.min(1, c[1] * occ ** 1.25), Math.min(1, c[2] * occ ** 1.25)];
}
/** Высота пучков −1..1: мягкие валики с узкими бороздами. */
const bundles = (s, v, w, seed) => { const a = noise(s / w + seed, v * 0.05 / Math.max(0.5, w), seed * 0.7), b = noise(s / w * 2.1 + seed * 3, v * 0.09, seed); return clamp(1 - Math.abs(a) * 2.6, -1, 1) * -0.75 + 0.3 + b * 0.45; };

/**
 * Сетка брюшка по упаковке. b.J, b.K — число колец и точек; b.ten = [y полного сухожилия сверху, y начала мяса, y конца мяса, y полного сухожилия снизу];
 * b.pen — угол перистости (°); b.apo = [{th, w, y0, y1, k}] — апоневроз на поверхности (th — угол от наружной середины, w — полуширина, °); b.w — ширина пучка, b.amp — высота рельефа.
 */
function meshBelly(b, solids = [], q = 1) {
  const J = Math.max(8, Math.round((b.J || 40) * Math.sqrt(q))), K = 2 * Math.round((b.K || 40) * Math.sqrt(q) / 2), { ya, yb, env, nb, f, m, seed = b.name.length * 1.37 + (b.name.charCodeAt(0) % 17) } = b, grow = b.grow ?? 0.75, gap = b.gap ?? 0.035, kg = b.kg ?? 0.85;
  const L = yb - ya, S = new Float32Array(J * K), O = new Float32Array(J * K * 4), P = new Float32Array(J * K * 3), Y = new Float32Array(J), dep = new Float32Array(J * K), sol = solids.filter(s => s.ya < yb && s.yb > ya);
  const G = (x, y, z) => {
    const e = env(x, y, z) + mm, fi = f(x, y, z); let g = smax(e, fi - gr, 0.5); const k = kg * (1 - 0.7 * smooth(0, 1.3, -e));
    for (let i = 0; i < nb.length; i++) { const q = nb[i], d = q.f(x, y, z); if (q.thin) { const h = 0.03 - d; if (h > g - 0.12) g = smax(g, h, 0.12); } else { const h = (fi - d) * 0.5 + gap; if (h > g - k) g = smax(g, h, k); } }   // под апоневроз мышца подходит вплотную
    for (let i = 0; i < sol.length; i++) { const h = 0.06 - sol[i].f(x, y, z); if (h > g - 0.2) g = smax(g, h, 0.2); }
    return g;
  };
  let cmax = 0, gr = grow, mm = m;
  for (let j = 0; j < J; j++) {
    const t0 = j / (J - 1), t = mix(t0, 0.5 - 0.5 * Math.cos(t0 * Math.PI), 0.35), y = yb - t * L; Y[j] = y; const [cx, cz, a, bb, ns, nc, kap] = b.at(y);
    gr = grow * smooth(0.14, 0.8, bb) + 0.03; mm = marg(m, bb); const R = kap > 0.01 ? 1 / kap : 0, e = 0.92 * Math.max(0, 1 - bb / a) * a, end = Math.min(t, 1 - t) * L, tz = t < 0.5 ? b.tz ?? 1.1 : 0.8, sh = end < tz ? Math.sqrt(1 - (1 - end / tz) ** 2) * 0.82 + 0.18 : 1;
    for (let k = 0; k < K; k++) {
      const th = -Math.PI / 2 + k / K * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), u0 = e * c, ru = a * c - u0, rv = bb * s, l = Math.hypot(ru, rv), du = ru / l, dv = rv / l, hi0 = l + gr + 0.3;
      const pt = r => { let u = u0 + du * r, v = dv * r; if (R) { const w = R + v, p = u / R; u = w * Math.sin(p); v = w * Math.cos(p) - R; } return [cx + u * nc + v * ns, cz - u * ns + v * nc]; };
      let lo = 0, hi = hi0, r = j ? clamp(S[(j - 1) * K + k], 0.02, hi0) : l, glo = -0.3, ghi = 0.3, ok = false;
      for (let it = 0; it < 7; it++) { const p = pt(r), g = G(p[0], y, p[1]); if (Math.abs(g) < 0.006) { ok = true; break; } if (g > 0) { hi = r; ghi = g; } else { lo = r; glo = g; } const step = r - g * (it < 2 ? 1.15 : 1.4); r = it > 2 ? lo + (hi - lo) * clamp(glo / (glo - ghi), 0.08, 0.92) : step > lo && step < hi ? step : (lo + hi) / 2; }
      if (!ok) r = Math.min(r, hi); S[j * K + k] = r * sh; O.set([u0, du, dv, 0], (j * K + k) * 4);
    }
    O[j * K * 4 + 3] = R;
  }
  // лёгкое сглаживание: убирает дрожание корней и придаёт форме мягкость
  for (let r = 0; r < (b.soft ?? 2); r++) { const A = S.slice(); for (let j = 1; j < J - 1; j++) for (let k = 0; k < K; k++) S[j * K + k] = Math.min(A[j * K + k] + 0.04, A[j * K + k] * 0.4 + 0.2 * (A[(j - 1) * K + k] + A[(j + 1) * K + k]) + 0.1 * (A[j * K + (k + 1) % K] + A[j * K + (k + K - 1) % K])); }
  const V = new Float32Array(J); let pc = null;
  for (let j = 0; j < J; j++) {
    const y = Y[j], [cx, cz, , , ns, nc] = b.at(y), R = O[j * K * 4 + 3]; let cir = 0, px, pz;
    for (let k = 0; k < K; k++) {
      const i = j * K + k, r = S[i]; let u = O[i * 4] + O[i * 4 + 1] * r, v = O[i * 4 + 2] * r; if (R) { const w = R + v, p = u / R; u = w * Math.sin(p); v = w * Math.cos(p) - R; }
      const x = cx + u * nc + v * ns, z = cz - u * ns + v * nc; P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; dep[i] = Math.max(0, -env(x, y, z) - m); if (k) cir += Math.hypot(x - px, z - pz); px = x; pz = z;
    }
    cmax = Math.max(cmax, cir); V[j] = j ? V[j - 1] + Math.hypot(cx - pc[0], y - pc[1], cz - pc[2]) : 0; pc = [cx, y, cz];
  }
  const Cr = cmax * 0.85, ca = Math.cos((b.pen || 0) * RAD), sa = Math.sin((b.pen || 0) * RAD), sl = b.sl ? [Math.cos(b.sl * RAD), Math.sin(b.sl * RAD)] : null, w = b.w ?? 0.62, amp = b.amp ?? 0.055, tn = b.ten || [yb + 9, yb + 9, ya - 9, ya - 9], tone = b.tone ?? 0;
  const fib = (j, k) => { const s = (k / K - 0.5) * Cr; return sl ? [s * sl[0] + V[j] * sl[1], V[j] * sl[0] - s * sl[1]] : b.pen ? [Math.abs(s) * ca + V[j] * sa, V[j] * ca - Math.abs(s) * sa] : [s, V[j]]; };
  const ten = (j, k) => {
    const [s] = fib(j, k), y = Y[j] + noise(s * 1.9 + seed, 1.2, seed) * (b.feather ?? 1.5) + noise(s * 5.3, seed, 7) * 0.9; let t = Math.max(tn[1] === tn[0] ? 0 : smooth(tn[1], tn[0], y), tn[2] === tn[3] ? 0 : smooth(tn[2], tn[3], y));
    if (b.apo) for (const a of b.apo) { const d = Math.abs(((k / K - 0.5) * 360 - (a.th || 0) + 540) % 360 - 180) / a.w; const n = noise(s * 3.1, V[j] * 0.08, seed + 5) * 0.55 + noise(s * 7.3, V[j] * 0.1, seed) * 0.35, c = (y + n * 2.2 - a.y1) / (a.y0 - a.y1); t = Math.max(t, a.k * smooth(0, 0.16, c) * smooth(1.02, 0.86, c * (a.top ? 1 : 0)) * smooth(1.15, 0.75, d + n * 0.5 + smooth(0.5, 0, c) * 0.55)); }
    return t;
  };
  const TT = new Float32Array(J * K), HH = new Float32Array(J * K); for (let j = 0; j < J; j++) for (let k = 0; k < K; k++) { const i = j * K + k, [s, v] = fib(j, k); TT[i] = ten(j, k); HH[i] = bundles(s, v, w, seed); }
  return ringMesh(P, J, K, {
    relief: (j, k) => { const i = j * K + k, e = Math.min(j, J - 1 - j) / 3, r = S[i]; return HH[i] * amp * Math.min(1, e, r * 1.4) * (1 - 0.85 * TT[i]) * (1 - 0.6 * smooth(0.3, 1.5, dep[i])); },
    uv: fib,
    color: (j, k) => { const i = j * K + k % K, [s, v] = fib(j, k), occ = 1 - 0.42 * smooth(0.05, 1.7, dep[i]) - 0.1 * smooth(0.02, 0.35, dep[i]); return fibreColor(tone, s, v, TT[i], occ, HH[i] * (1 - TT[i]), seed); },
  });
}

/**
 * Лента вдоль произвольного пути: сухожилие, удерживатель, веретено мелкой мышцы.
 * w, h — полуширина и полутолщина: число | массив по длине | t⇒число; o.n — нормаль (вектор | массив по длине); o.ten — t⇒0..1; o.clamp — держать внутри тела.
 */
function strap(pts, w, h, o = {}) {
  const L0 = pathLength(pts), J = o.J || clamp(Math.round(L0 / (o.step || 0.8)), 5, 60), K = o.K || 10, path = spline(pts, J - 1), Q = o.p || 2.4, F = v => { if (typeof v === 'function') return v; if (!Array.isArray(v)) return () => v; const k = v.length - 1; return t => { const f = t * k, i = Math.min(k - 1, f | 0), u = f - i, s = u * u * (3 - 2 * u); return Array.isArray(v[0]) ? lerp3(v[i], v[i + 1], u) : mix(v[i], v[i + 1], s); }; };
  const wf = F(w), hf = F(h), nf = o.n ? F(Array.isArray(o.n[0]) ? o.n : [o.n, o.n]) : null, P = new Float32Array(J * K * 3), seed = o.seed || 1, V = [0];
  if (o.clamp) { for (let j = 0; j < J; j++) { const lim = -(o.m ?? 0.35) - hf(j / (J - 1)) * 0.9; if (bodySDF(...path[j]) > lim) path[j] = project(bodySDF, path[j], lim, 8); } for (let r = 0; r < 2; r++) for (let j = 1; j < J - 1; j++) path[j] = lerp3(path[j], lerp3(path[j - 1], path[j + 1], 0.5), 0.5); }
  const fr0 = nf ? null : frames(path);
  for (let j = 0; j < J; j++) {
    const t = j / (J - 1), T = norm(sub(path[Math.min(J - 1, j + 1)], path[Math.max(0, j - 1)])); let n = nf ? nf(t) : fr0[j].n; n = norm(sub(n, mul(T, dot(n, T)))); const b = cross(T, n), a = wf(t), c = hf(t), e = o.flat ? 1 : Math.min(1, 0.35 + Math.min(t, 1 - t) * L0 / 0.5); if (j) V.push(V[j - 1] + dist(path[j - 1], path[j]));
    for (let k = 0; k < K; k++) {
      const th = -Math.PI / 2 + k / K * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th), r = (Math.abs(cs) ** Q + Math.abs(sn) ** Q) ** (-1 / Q); let p = add(path[j], add(mul(b, a * e * cs * r), mul(n, c * e * sn * r)));
      if (o.clamp && bodySDF(...p) > 0.02 - (o.m ?? 0.35)) p = project(bodySDF, p, -(o.m ?? 0.35), 4);
      P.set(p, (j * K + k) * 3);
    }
  }
  const W = 2 * Math.max(wf(0.5), wf(0.3), wf(0.7)) + 0.2, tf = o.ten || (() => 1), ww = o.w ?? 0.4;
  return ringMesh(P, J, K, {
    us: 1.4, fit: !o.clamp, relief: (j, k) => { const s = Math.abs(k / K - 0.5) * 2 * W, t = j / (J - 1); return bundles(s, V[j], ww, seed) * (o.amp ?? 0.012) * Math.min(1, Math.min(t, 1 - t) * 6); },
    uv: (j, k) => [Math.cos(-Math.PI / 2 + k / K * Math.PI * 2) * W * 0.5 + seed, V[j]],
    color: (j, k) => { const s = Math.cos(-Math.PI / 2 + k / K * Math.PI * 2) * W * 0.5, t = j / (J - 1), T = clamp(tf(t + noise(s * 3 + seed, 0.3, seed) * 0.07)); return fibreColor(o.tone || 0, s, V[j], T, (o.occ ?? 1) * (0.82 + 0.18 * smooth(0, 0.5, Math.abs(k / K - 0.5) < 0.25 ? 1 : 0)), bundles(s, V[j], ww, seed) * (1 - T), seed); },
  });
}

/**
 * Мышечный пласт: веер волокон между линией начала A(s) и прикрепления Z(s), промежуточные точки M (массивы контрольных точек по s).
 * Наружная поверхность — луч от направляющей точки по нормали до env = −m(s,t,p); внутренняя — на глубине T(s,t) либо до препятствий lim.
 */
function sheet(rows, o) {
  const J = o.J, Sx = o.S, K = Sx * 2, crv = rows.map(r => spline(r, 24)), P = new Float32Array(J * K * 3), out = [], Tm = o.T, lim = o.lim || [], m = o.m, seed = o.seed || 3;
  const at = (c, s) => { const f = clamp(s) * 24, i = Math.min(23, f | 0); return lerp3(c[i], c[i + 1], f - i); };
  const s0 = o.s0 ?? 0, s1 = o.s1 ?? 1, guess = (q, t) => { const s = mix(s0, s1, q), pts = o._c ||= new Map(), key = Math.round(s * 1e4); let c = pts.get(key); if (!c) { c = spline(crv.map(q => at(q, s)), 40); pts.set(key, c); } const f = clamp(t) * 40, i = Math.min(39, f | 0); return lerp3(c[i], c[i + 1], f - i); };
  const grad = p => { const e = 0.8, [x, y, z] = p; return norm([bodySDF(x + e, y, z) - bodySDF(x - e, y, z), bodySDF(x, y + e, z) - bodySDF(x, y - e, z), bodySDF(x, y, z + e) - bodySDF(x, y, z - e)]); };
  const ss = Array.from({ length: Sx + 1 }, (_, i) => mix(i / Sx, 0.5 - 0.5 * Math.cos(i / Sx * Math.PI), 0.45)), tt = Array.from({ length: J }, (_, j) => mix(j / (J - 1), 0.5 - 0.5 * Math.cos(j / (J - 1) * Math.PI), 0.25));
  const V = [], dirs = [], GP = [], RR = [];
  for (let j = 0; j < J; j++) { GP.push([]); RR.push([]); dirs.push([]); for (let i = 0; i <= Sx; i++) {
    const s = ss[i], t = tt[j], g = guess(s, t), n = o.dir ? norm(o.dir(s, t, g)) : grad(g), w = o.lift(s, t); let r = 0;
    for (let q = 0; q < 14; q++) { const p = add(g, mul(n, r)), d = bodySDF(...p) + m(s, t, p); if (Math.abs(d) < 0.01) break; r -= clamp(d * 0.9, -1.5, 1.5); }
    r *= w; for (const L of o.over || []) for (let q = 0; q < 6; q++) { const d = 0.05 - L(...add(g, mul(n, r))); if (d <= 0) break; r -= Math.max(0.05, d); }
    dirs[j].push(n); GP[j].push(g); RR[j].push(r);
  } }
  for (let q = 0; q < (o.relax || 0); q++) for (let j = 1; j < J - 1; j++) for (let i = 1; i < Sx; i++) RR[j][i] = Math.max(RR[j][i], 0.5 * RR[j][i] + 0.125 * (RR[j - 1][i] + RR[j + 1][i] + RR[j][i - 1] + RR[j][i + 1]));   // затянуть складки оболочки, которым мышца не следует
  for (let j = 0; j < J; j++) { out.push([]); V.push([]); for (let i = 0; i <= Sx; i++) { out[j].push(add(GP[j][i], mul(dirs[j][i], RR[j][i]))); V[j].push(j ? V[j - 1][i] + dist(out[j - 1][i], out[j][i]) : 0); } }
  const D = []; for (let j = 0; j < J; j++) { D.push([]); for (let i = 0; i <= Sx; i++) { const n = dirs[j][i], T = Tm(ss[i], tt[j]); let r = T * 0.25; for (let q = 0; q < 8 && r < T; q++) { const p = add(out[j][i], mul(n, -r)); let d = T - r; for (const L of lim) { const l = L(...p) - 0.06; if (l < d) d = l; } if (d < 0.02) break; r += d * 0.95; } D[j].push(Math.max(0.08, Math.min(r, T))); } }
  for (let q = 0; q < 2; q++) for (let j = 1; j < J - 1; j++) for (let i = 1; i < Sx; i++) D[j][i] = Math.min(D[j][i] + 0.05, (D[j][i] * 2 + D[j - 1][i] + D[j + 1][i] + D[j][i - 1] + D[j][i + 1]) / 6);
  const pw = o.edge ?? 3, H = ss.map(s => Math.max(0, 1 - Math.abs(2 * s - 1) ** pw) ** (1 / pw)), end = t => Math.min(1, 0.3 + Math.min(t, 1 - t) * 14), sag = o.sag ?? 0.12;
  const col = k => (k <= Sx ? k : K - k), outer = k => k <= Sx;
  for (let j = 0; j < J; j++) for (let k = 0; k < K; k++) { const i = col(k), n = dirs[j][i], T = D[j][i] * end(tt[j]), h = H[i], a = outer(k) ? T * (0.5 - 0.5 * h) + sag * (1 - h) : T * (0.5 + 0.5 * h); P.set(add(out[j][i], mul(n, -a)), (j * K + k) * 3); }
  const W = o.width, fib = (j, k) => o.fib ? o.fib(ss[col(k)], tt[j], V[j][col(k)], W) : [ss[col(k)] * W, V[j][col(k)]], hh = (j, k) => { const [u, v] = fib(j, k); return bundles(u, v, o.w || 0.8, seed); }, T0 = (j, k) => o.ten(ss[col(k)], tt[j], ...fib(j, k));
  return ringMesh(P, J, K, {
    relief: (j, k) => { const t = tt[j]; return hh(j, k) * (o.amp ?? 0.07) * Math.min(1, Math.min(t, 1 - t) * 12, H[col(k)] * 1.2) * (outer(k) ? 1 : 0.4) * (1 - 0.85 * T0(j, k)); },
    uv: fib,
    color: (j, k) => { const [u, v] = fib(j, k), T = T0(j, k); return fibreColor(o.tone || 0, u, v, T, (outer(k % K) || k === K ? 1 : 0.68) * (0.78 + 0.22 * H[col(k)]), hh(j, k) * (1 - T), seed); },
  });
}

// ───────────────────────── кости как препятствия (по BONY)
const legBones = () => [
  belly('femur', [[94, 13.4, -0.8, 2.0, 1.8, 0], [90, 14.0, -1.0, 1.9, 2.2], [86, 12.9, -0.45, 1.8, 1.55], [80, 12.45, 0.6, 1.45, 1.5], [75, 11.85, 1.05, 1.38, 1.52], [70, 11.15, 1.2, 1.36, 1.5], [65, 10.45, 1.15, 1.45, 1.45], [60, 9.65, 1.0, 1.75, 1.42], [57, 9.15, 0.8, 2.35, 1.6], [54, 8.8, 0.7, 3.8, 2.4], [52, 8.8, 0.3, 4.3, 3.3], [50, 8.85, 0.1, 4.0, 2.7]]),
  belly('tibia', [[49, 8.8, 0.15, 3.7, 2.5, 0], [47, 8.85, 0.35, 3.45, 2.6], [45, 8.8, 0.85, 2.7, 2.5], [42, 8.85, 1.05, 2.0, 2.1], [38, 8.85, 1.1, 1.6, 1.8], [33, 8.75, 1.1, 1.4, 1.55], [28, 8.6, 0.8, 1.28, 1.45], [22, 8.5, 0.2, 1.27, 1.33], [16, 8.45, -0.85, 1.33, 1.33], [12, 8.35, -1.7, 1.65, 1.5], [9, 8.2, -2.0, 2.2, 1.8], [7, 6.7, -1.7, 0.6, 1.0]]),
  belly('fibula', [[47.2, 12.85, -2.0, 0.45, 0.5, 0], [45, 12.7, -1.7, 0.8, 0.9], [42, 12.6, -1.75, 0.5, 0.56], [36, 12.45, -1.7, 0.55, 0.7], [30, 12.25, -1.7, 0.55, 0.7], [22, 11.95, -1.95, 0.55, 0.75], [15, 11.5, -2.35, 0.5, 0.65], [10, 11.1, -2.8, 0.6, 0.9], [6.6, 11.35, -2.9, 0.6, 1.0]]),
  belly('crest', [[44, 9.3, 2.8, 0.4, 0.75, 0], [38, 9.25, 2.4, 0.42, 0.75], [28, 9.0, 1.75, 0.42, 0.72], [20, 8.9, 0.6, 0.42, 0.6]]),
  belly('ilium', [[105, 12.6, -2.8, 3.6, 0.55, 124, 9], [104, 12.2, -3.1, 4.8, 0.55], [101, 11.0, -3.6, 7.2, 0.55], [98, 9.6, -4.2, 7.0, 0.8], [95, 8.8, -3.0, 5.0, 1.6], [92, 8.6, -0.5, 3.0, 2.6]]),
];
const armBones = () => [
  belly('humerus', [[142.4, 17.2, -2.2, 1.7, 1.7, 0], [140, 17.5, -2.15, 2.55, 2.3], [138, 18.5, -1.95, 1.8, 1.8], [136, 19.0, -2.05, 1.4, 1.42], [133, 19.9, -2.2, 1.2, 1.1], [128, 21.45, -2.3, 1.22, 1.0], [124, 22.45, -2.4, 1.05, 1.0], [120, 23.7, -2.4, 1.2, 1.0], [116, 25.05, -2.35, 1.65, 0.85], [114, 25.75, -2.4, 2.2, 0.8], [112, 25.8, -2.4, 2.9, 1.05], [110.2, 26.5, -2.3, 2.35, 1.25]]),
  belly('ulna', [[113.4, 25.8, -4.2, 0.8, 0.8, 0], [112, 25.75, -4.0, 1.0, 1.0], [110, 26.05, -3.9, 1.1, 0.92], [108, 26.5, -2.9, 1.05, 1.3], [105, 27.15, -2.75, 0.82, 0.82], [100, 28.25, -2.25, 0.7, 0.62], [95, 29.35, -1.6, 0.62, 0.5], [90, 30.4, -1.15, 0.5, 0.45], [87.3, 31.0, -1.1, 0.65, 0.6], [85.6, 31.1, -0.9, 0.4, 0.4]]),
  belly('radius', [[110, 28.5, -2.1, 0.8, 0.9, 0], [108, 28.55, -2.05, 0.65, 0.65], [106, 28.95, -1.9, 0.82, 0.6], [103, 30.05, -1.65, 0.72, 0.64], [99, 31.2, -1.4, 0.78, 0.6], [95, 32.2, -1.1, 0.78, 0.6], [91, 32.95, -0.65, 0.92, 0.64], [88, 33.5, -0.35, 1.38, 0.82], [85.4, 33.6, -0.2, 1.35, 0.8]]),
];
/** Капсула-препятствие между точками a и b (участки таза, которые не описать сечениями по y). */
const bar = (a, b, r) => ({ f: capsule(a, b, r, r), ya: Math.min(a[1], b[1]) - r, yb: Math.max(a[1], b[1]) + r });
const pelvisBars = () => [bar([1.3, 89.4, 4.4], [3.0, 91.6, 5.0], 0.85), bar([3.4, 92.3, 4.7], [6.6, 94.2, 2.6], 0.75), bar([1.7, 88.0, 3.8], [3.3, 85.6, 1.4], 0.62), bar([3.3, 85.6, 1.4], [5.5, 84.4, -1.6], 0.68), bar([6.6, 89.0, -2.8], [5.9, 84.7, -3.4], 1.3)];
const vesselSolid = (path, r) => { const p = spline(path, 24).sort((a, b) => b[1] - a[1]), rows = []; let ly = 1e9; for (const q of p) if (ly - q[1] > 0.6) { rows.push([q[1], q[0], q[2], r, r, 0]); ly = q[1]; } return belly('vessel', rows); };

// ───────────────────────── НОГА: таблицы сечений
function legMuscles() {
  const B = (id, part, lat, rows, o) => belly(part || id, rows, { id, part, lat, ...o }), L = [];
  L.push(
    B('m-rectus-fem', null, null, [[95.8, 10.5, 3.8, 0.5, 0.35, 8], [91, 11.0, 5.0, 1.1, 0.8], [86, 11.2, 6.1, 1.85, 1.25], [80, 11.1, 6.6, 2.35, 1.6], [74, 10.8, 6.5, 2.5, 1.65], [68, 10.4, 6.1, 2.35, 1.5], [62, 9.9, 5.6, 1.85, 1.1], [58.5, 9.5, 5.3, 1.35, 0.6], [56, 9.2, 5.2, 1.25, 0.35], [53.6, 9.0, 5.3, 1.35, 0.34]], { J: 54, K: 46, press: y => 0.75 * smooth(94, 86, y) * smooth(54, 60, y), ten: [95.4, 90.5, 61.5, 57.6], pen: 15, tone: 0.25, apo: [{ th: 0, w: 17, y0: 95, y1: 76, k: 0.7 }], w: 0.6 }),
    B('m-vastus-lat', null, null, [[90.5, 14.9, 1.6, 0.9, 0.4, 50, 4], [87, 15.3, 1.9, 2.2, 1.0, 62, 5], [82, 15.9, 1.5, 4.0, 1.75, 74, 5.4], [76, 15.4, 1.6, 4.4, 2.05, 72, 5.6], [70, 14.6, 2.0, 4.5, 2.05, 68, 5.4], [64, 13.6, 2.2, 4.0, 1.9, 64, 5], [59, 12.6, 2.6, 3.0, 1.5, 56, 5], [55.5, 12.1, 3.7, 1.9, 0.9, 46, 5], [53, 11.3, 4.5, 1.1, 0.45, 38], [51.2, 10.7, 4.9, 0.6, 0.25, 34]], { J: 54, K: 64, m: 0.6, grow: 1.6, press: y => 0.7 * smooth(52, 60, y), ten: [91, 88, 55.6, 52.6], tone: -0.1, sl: -15, apo: [{ th: -2, w: 24, y0: 91, y1: 79, k: 0.95 }], w: 0.8, amp: 0.085 }),
    B('m-vastus-lat', 'Промежуточная широкая мышца', 'Musculus vastus intermedius', [[85, 12.0, 2.2, 1.0, 0.4, 5, 2.4], [79, 11.6, 2.8, 2.3, 0.75, 5, 2.6], [71, 11.1, 3.3, 2.7, 0.85, 3, 2.8], [63, 10.2, 3.4, 2.4, 0.85, 0, 3], [58, 9.6, 3.6, 1.8, 0.6], [55, 9.2, 4.2, 1.2, 0.3], [53.6, 9.0, 4.6, 1.0, 0.18]], { J: 30, K: 36, ten: [90, 90, 58, 55], tone: -0.35 }),
    B('m-vastus-med', null, null, [[84, 10.0, 2.8, 0.7, 0.4, -35], [79, 9.0, 3.5, 1.6, 0.9, -34], [73, 8.0, 3.8, 2.3, 1.3, -38], [67, 7.0, 3.4, 2.7, 1.65, -44], [62, 6.1, 2.9, 2.9, 1.9, -47], [58, 5.7, 2.6, 2.75, 1.85, -46], [55, 5.8, 2.8, 2.2, 1.5, -42], [52.8, 6.3, 3.8, 1.4, 0.95, -40], [51, 7.0, 4.5, 0.7, 0.4, -38]], { J: 46, K: 54, m: 0.55, press: y => 0.8 * smooth(76, 66, y) * smooth(51, 55, y), ten: [86, 82, 53.4, 51.2], sl: 22, tone: 0.12, feather: 0.8, w: 0.8, amp: 0.085 }),
    B('m-sartorius', null, null, [[99.8, 12.65, 4.6, 0.45, 0.3, 25], [96, 12.6, 5.9, 0.95, 0.5, 18], [92, 11.7, 7.0, 1.3, 0.6, 6], [88, 10.1, 7.5, 1.5, 0.65, -6], [84, 8.5, 7.3, 1.6, 0.68, -20], [80, 6.9, 6.5, 1.65, 0.7, -34], [76, 5.5, 5.3, 1.65, 0.7, -47], [72, 4.5, 3.9, 1.65, 0.7, -59], [68, 3.9, 2.5, 1.65, 0.7, -70], [64, 3.75, 1.1, 1.6, 0.7, -79], [60, 3.8, -0.3, 1.5, 0.68, -88], [56, 4.0, -1.4, 1.35, 0.6, -95], [52, 4.05, -2.0, 1.15, 0.46, -97], [49, 4.4, -1.6, 0.95, 0.3, -94], [46.5, 5.0, -0.2, 0.95, 0.18, -78], [44.4, 6.2, 1.15, 0.9, 0.13, -62], [42.8, 7.35, 1.9, 0.75, 0.1, -59], [41.4, 7.85, 2.05, 0.4, 0.07, -59]], { J: 66, K: 24, press: y => 0.8 * smooth(50, 57, y), grow: 0.12, ten: [100, 97.6, 51, 47.4], tone: 0.35, kg: 0.5, w: 0.5 }),
    B('m-tfl', null, null, [[101.4, 13.5, 2.9, 0.7, 0.35, 58], [97.5, 14.2, 3.4, 1.35, 0.75, 56], [93.5, 15.0, 3.8, 1.75, 1.05, 56], [89.5, 15.6, 3.7, 1.7, 1.05, 60], [86, 16.0, 3.1, 1.3, 0.7, 66], [83, 16.5, 2.4, 0.95, 0.25, 72], [80.5, 16.8, 1.9, 0.4, 0.1, 76]], { J: 26, K: 34, press: 0.8, grow: 0.15, ten: [102, 99.6, 86.6, 83.6], tone: 0.2 }),
    B('m-tfl', 'Подвздошно-большеберцовый тракт', 'Tractus iliotibialis', [[98.5, 15.7, 0.4, 0.9, 0.04, 82, 7], [96, 16.1, 0.5, 2.0, 0.07, 82, 7], [91.5, 16.6, 0.7, 2.5, 0.1, 83, 7], [86, 16.95, 0.6, 2.55, 0.12, 84], [78, 17.2, 0.2, 2.1, 0.11, 88], [70, 16.4, 0.1, 1.85, 0.12, 90], [62, 15.0, 0.2, 1.45, 0.14, 90, 6], [55, 13.9, 0.4, 1.15, 0.17, 88, 5], [50, 13.35, 0.8, 1.0, 0.18, 84, 5], [47.6, 12.95, 1.4, 0.95, 0.16, 72, 5], [46, 12.3, 2.1, 0.75, 0.12, 60], [44.6, 11.7, 2.4, 0.35, 0.07, 52]], { J: 46, K: 26, m: 0.44, press: y => smooth(52, 62, y) * smooth(90, 82, y), grow: 0.02, ten: [200, 199, 98.5, 90], feather: 3.5, mat: 'tendon', kg: 0.12, amp: 0.02 }),
    B('m-gracilis', null, null, [[89, 1.45, 3.4, 0.6, 0.2, -82], [86.4, 2.0, 3.0, 1.15, 0.38, -85], [83.5, 2.5, 2.7, 1.45, 0.5, -88], [78, 2.9, 1.1, 1.55, 0.7, -92], [70, 3.3, -0.7, 1.35, 0.7, -98], [63, 3.9, -2.2, 1.05, 0.65, -106], [57.5, 4.45, -3.2, 0.6, 0.45, -110], [52, 4.75, -3.25, 0.32, 0.28, -108], [48, 4.8, -2.5, 0.3, 0.24, -95], [45, 5.5, -0.45, 0.34, 0.16, -76], [42.8, 6.8, 0.9, 0.45, 0.11, -60], [41.2, 7.35, 1.15, 0.3, 0.07, -59]], { J: 46, K: 26, press: y => 0.7 * smooth(56, 64, y), grow: 0.2, ten: [90, 87, 59, 55], tone: 0.1 }),
    B('m-adductors', 'Длинная приводящая мышца', 'Musculus adductor longus', [[91.8, 2.7, 4.9, 0.45, 0.3, -20], [88, 4.0, 4.7, 1.15, 0.7, -25], [84, 5.4, 4.0, 1.8, 1.0, -30], [79, 6.8, 2.5, 2.1, 1.1, -35], [74, 7.9, 0.9, 1.9, 0.9, -40], [69, 9.0, -0.1, 1.4, 0.55, -45], [64, 9.8, -0.6, 0.8, 0.25, -50]], { J: 34, K: 34, ten: [92, 89.4, 68, 64.6], tone: 0.15 }),
    B('m-adductors', 'Короткая приводящая мышца', 'Musculus adductor brevis', [[90, 3.0, 3.2, 0.6, 0.4, -30], [86, 5.0, 2.2, 1.4, 0.85], [81, 7.4, 0.9, 1.7, 0.85], [76.5, 9.2, 0, 1.1, 0.5], [73.5, 10.0, -0.4, 0.6, 0.25]], { J: 20, K: 26, tone: -0.3 }),
    B('m-adductors', 'Гребенчатая мышца', 'Musculus pectineus', [[93.4, 5.2, 3.7, 1.1, 0.3, -12], [90, 6.6, 3.6, 1.7, 0.65, -16], [86, 8.5, 2.5, 1.6, 0.75, -22], [82.5, 10.1, 1.1, 0.9, 0.45, -28], [80.5, 10.8, 0.4, 0.5, 0.25]], { J: 20, K: 28, ten: [94, 92.6, 83, 80.8], tone: 0 }),
    B('m-adductors', 'Большая приводящая мышца', 'Musculus adductor magnus', [[86.4, 4.6, -2.6, 1.2, 0.6, 200], [82, 7.4, -2.5, 3.5, 1.5, 192], [76, 8.0, -2.0, 3.6, 1.65, 198], [70, 7.3, -1.9, 3.0, 1.6, 208], [64, 6.7, -1.6, 2.4, 1.4, 216], [59.5, 5.8, -1.3, 1.4, 0.9, 226], [56.5, 5.2, -0.9, 0.55, 0.45, 236], [53.4, 4.9, -0.4, 0.3, 0.22, 250]], { J: 44, K: 42, ten: [90, 89, 59.4, 56.4], tone: -0.2 }),
    B('m-biceps-fem', 'Длинная головка', 'Caput longum', [[84, 6.7, -4.6, 0.5, 0.4, 180], [80, 8.2, -5.9, 1.75, 1.45, 176], [75, 9.8, -6.4, 2.05, 1.5, 172], [70, 11.2, -5.8, 2.25, 1.65, 162], [65, 12.2, -4.7, 2.1, 1.55, 148], [60, 12.9, -3.6, 1.7, 1.25, 134], [56, 13.3, -2.8, 1.15, 0.85, 124], [52, 13.4, -2.3, 0.6, 0.5, 114], [49, 13.3, -2.0, 0.45, 0.36, 108], [46.6, 13.0, -1.8, 0.45, 0.3, 102]], { J: 50, K: 42, grow: 1.2, press: y => 0.7 * smooth(80, 74, y) * smooth(50, 58, y), ten: [85, 81.6, 57.5, 52.5], tone: 0.1, pen: 12 }),
    B('m-biceps-fem', 'Короткая головка', 'Caput breve', [[70.5, 11.9, -0.9, 0.45, 0.25, 140], [65, 12.4, -1.8, 1.1, 0.7, 135], [60, 12.6, -1.8, 1.35, 0.9, 128], [56, 13.0, -1.5, 1.15, 0.75, 118], [52, 13.4, -1.5, 0.6, 0.4, 108], [49.5, 13.5, -1.6, 0.35, 0.25, 104]], { J: 24, K: 28, grow: 1.2, ten: [90, 89, 53, 50], tone: -0.25 }),
    B('m-semitend', 'Полусухожильная мышца', 'Musculus semitendinosus', [[83.8, 6.1, -5.0, 0.5, 0.4, 180], [80, 6.6, -6.4, 1.6, 1.3, 183], [75, 7.0, -6.9, 1.95, 1.4, 186], [70, 7.2, -6.2, 2.0, 1.45, 190], [65, 6.7, -5.3, 1.65, 1.2, 196], [60.5, 6.1, -4.6, 0.95, 0.8, 200], [57, 5.7, -4.4, 0.4, 0.34, 204], [52, 5.25, -4.2, 0.32, 0.28, 214], [48, 4.85, -3.35, 0.3, 0.26, 236], [45, 5.4, -1.6, 0.36, 0.16, 262], [42.6, 6.5, 0.05, 0.5, 0.11, 296], [40.8, 7.05, 0.5, 0.35, 0.07, 301]], { J: 54, K: 36, press: y => 0.7 * smooth(80, 74, y) * smooth(56, 64, y), ten: [85, 81.8, 62, 57], tone: 0.28 }),
    B('m-semitend', 'Полуперепончатая мышца', 'Musculus semimembranosus', [[83.6, 5.6, -4.3, 0.4, 0.3, 195], [79, 5.2, -4.5, 1.1, 0.5, 205], [74, 4.9, -4.3, 2.0, 1.1, 216], [69, 5.0, -3.9, 2.4, 1.45, 222], [64, 5.2, -3.5, 2.4, 1.6, 218], [59, 5.9, -3.2, 2.0, 1.5, 206], [55, 6.5, -3.2, 1.45, 1.1, 198], [51.5, 6.4, -3.3, 0.9, 0.62, 194], [48.5, 5.9, -2.95, 0.55, 0.4, 194], [46.8, 5.4, -2.6, 0.45, 0.25, 192]], { J: 44, K: 38, press: y => 0.35 * smooth(76, 70, y) * smooth(54, 60, y), ten: [85, 77, 54, 49.4], tone: -0.12, apo: [{ th: 0, w: 60, y0: 84, y1: 68, k: 0.85 }] }),
  );
  // голень
  L.push(
    B('m-gastrocnemius', 'Медиальная головка', 'Caput mediale', [[53, 6.0, -3.1, 0.5, 0.3, 185], [50, 6.75, -4.0, 1.1, 0.7, 188], [46, 6.45, -4.7, 1.65, 1.05, 197], [41, 6.1, -5.1, 2.4, 1.4, 206], [36, 6.2, -5.5, 2.65, 1.5, 206], [32, 6.6, -5.9, 2.45, 1.2, 201], [29.6, 7.1, -6.2, 1.9, 0.62, 196], [28, 7.5, -6.45, 1.35, 0.24, 192], [26.6, 7.9, -6.62, 0.7, 0.06, 188]], { J: 42, K: 46, press: y => 0.85 * smooth(28, 34, y), ten: [53.4, 51.6, 29.9, 28.3], feather: 1.1, tone: 0.15, pen: 10, apo: [{ th: 10, w: 34, y0: 53, y1: 45, k: 0.6 }], w: 0.7, amp: 0.065 }),
    B('m-gastrocnemius', 'Латеральная головка', 'Caput laterale', [[52.6, 11.7, -3.0, 0.5, 0.3, 172], [49.5, 11.6, -3.9, 1.1, 0.7, 168], [45.5, 11.6, -4.6, 1.65, 1.0, 160], [41, 11.7, -5.0, 2.1, 1.25, 156], [37, 11.6, -5.4, 2.15, 1.2, 156], [33.8, 11.3, -5.7, 1.8, 0.72, 160], [32, 10.9, -5.95, 1.25, 0.24, 164], [30.6, 10.5, -6.12, 0.65, 0.06, 170]], { J: 36, K: 42, press: y => 0.85 * smooth(31.5, 37, y), ten: [53, 51.2, 33.9, 32.2], feather: 1.1, tone: 0.15, pen: 10, apo: [{ th: -10, w: 34, y0: 52.6, y1: 44.5, k: 0.6 }], w: 0.7, amp: 0.065 }),
    B('m-soleus', null, null, [[44.4, 12.0, -2.6, 0.9, 0.35, 175, 6], [41, 10.9, -3.0, 2.6, 0.8, 178, 6], [36, 9.9, -3.7, 4.2, 1.3, 180, 6], [31, 9.4, -4.2, 4.6, 1.65, 181, 6], [26, 9.2, -4.6, 4.0, 1.7, 181, 6], [21, 9.0, -4.7, 2.8, 1.25, 181, 6], [17, 8.9, -4.9, 1.7, 0.75, 180], [13.6, 8.8, -5.0, 0.85, 0.35]], { J: 44, K: 58, m: 0.7, ten: [48, 47, 16.6, 13.8], tone: -0.22, apo: [{ th: 0, w: 24, y0: 26, y1: 14, k: 0.6 }], pen: -18, press: y => 0.6 * smooth(34, 28, y) }),
    B('achilles', null, null, [[33.6, 9.3, -5.75, 1.2, 0.05, 180, 8], [32.2, 9.25, -5.95, 2.6, 0.08, 180, 8], [30.6, 9.2, -6.12, 3.3, 0.12, 180, 8], [28.2, 9.1, -6.4, 2.9, 0.14, 180, 8], [25.6, 9.1, -6.3, 2.0, 0.15, 180, 8], [23, 9.0, -6.1, 1.5, 0.2], [19, 8.9, -5.7, 0.95, 0.34], [14, 8.8, -5.6, 0.7, 0.42], [10, 8.75, -5.8, 0.68, 0.42], [7, 8.7, -5.95, 0.85, 0.4], [5, 8.6, -6.8, 1.05, 0.36], [3.2, 8.6, -7.25, 1.0, 0.25]], { J: 36, K: 26, m: 0.55, press: y => 0.95 * smooth(7, 12, y) * smooth(30, 27, y), grow: 0.04, ten: [200, 199, 198, 197], mat: 'tendon', kg: 0.15, amp: 0.03 }),
    B('m-tib-ant', null, null, [[47.8, 11.7, 2.3, 0.45, 0.25, 50], [46.6, 11.5, 2.55, 0.8, 0.5, 48], [43, 11.3, 2.6, 1.25, 1.0, 44], [38, 11.1, 2.5, 1.6, 1.4, 40], [33, 10.9, 2.1, 1.6, 1.4, 38], [28, 10.6, 1.7, 1.35, 1.15, 35], [23.5, 10.1, 1.2, 0.95, 0.8, 28], [20, 9.7, 0.9, 0.55, 0.42, 18], [16, 9.1, 0.6, 0.42, 0.26, 6], [12, 8.5, 0.3, 0.42, 0.2, -4], [9.4, 7.9, 0.5, 0.42, 0.18, -12]], { J: 42, K: 34, press: y => 0.8 * smooth(20, 27, y), ten: [47.4, 46, 24, 19.6], pen: 14, tone: 0.2 }),
    B('m-tib-ant', 'Длинный разгибатель пальцев', 'Musculus extensor digitorum longus', [[47.2, 12.6, 1.3, 0.45, 0.3, 64], [41, 12.7, 1.1, 0.95, 0.75, 62], [34, 12.5, 0.6, 1.1, 0.85, 58], [27, 11.9, 0.3, 1.05, 0.8, 50], [21, 11.1, 0.1, 0.85, 0.6, 40], [16, 10.5, 0.1, 0.62, 0.34, 26], [12, 10.2, 0.1, 0.55, 0.2, 14], [9.4, 10.2, 0.7, 0.55, 0.18, 8]], { J: 36, K: 28, press: y => 0.6 * smooth(18, 26, y), ten: [47, 45, 21, 15], tone: -0.02, pen: 14 }),
    B('m-tib-ant', 'Длинный разгибатель большого пальца', 'Musculus extensor hallucis longus', [[33, 11.3, 0.3, 0.35, 0.35, 45], [27, 11.0, 0.2, 0.65, 0.7, 42], [21, 10.3, 0.2, 0.68, 0.6, 32], [16, 9.8, 0.2, 0.46, 0.34, 20], [12, 9.35, 0.2, 0.3, 0.2, 8], [9.4, 9.0, 0.7, 0.28, 0.18, 0]], { J: 24, K: 18, ten: [40, 39, 18, 13], tone: -0.25 }),
    B('m-fibularis', 'Длинная малоберцовая мышца', 'Musculus fibularis longus', [[47, 13.3, -0.8, 0.5, 0.3, 88], [41, 13.6, -0.8, 1.2, 0.75, 90], [34, 13.5, -1.2, 1.35, 0.9, 94], [28, 13.2, -1.8, 1.1, 0.65, 98], [23, 13.0, -2.35, 0.95, 0.28, 102], [18, 12.65, -3.0, 0.62, 0.24, 112], [13, 11.9, -4.2, 0.36, 0.27, 130], [8.4, 11.6, -4.55, 0.34, 0.24, 140]], { J: 38, K: 30, m: 0.42, press: y => 0.8 * smooth(16, 24, y), ten: [46.6, 45, 25, 19], tone: 0.1, pen: 12 }),
    B('m-fibularis', 'Короткая малоберцовая мышца', 'Musculus fibularis brevis', [[30, 13.0, -0.9, 0.4, 0.3, 80], [25, 12.8, -1.0, 0.85, 0.55, 78], [20, 12.75, -1.55, 1.15, 0.3, 88], [15.5, 12.4, -2.3, 1.0, 0.3, 98], [11.5, 11.95, -3.6, 0.42, 0.3, 122], [8.4, 11.8, -3.95, 0.34, 0.24, 130]], { J: 26, K: 24, m: 0.4, press: y => 0.9 * smooth(12, 17, y), ten: [40, 39, 14, 10.4], tone: -0.15 }),
    B('m-soleus', 'Задняя большеберцовая мышца', 'Musculus tibialis posterior', [[42, 10.7, -1.3, 0.9, 0.6, 180], [35, 10.7, -1.6, 1.4, 1.0], [28, 10.2, -1.8, 1.35, 0.95], [21, 9.4, -2.3, 1.05, 0.75, 190], [15, 7.7, -2.9, 0.5, 0.34, 205], [10.5, 6.4, -3.0, 0.36, 0.22, 230], [8.6, 6.1, -2.8, 0.34, 0.2, 240]], { J: 24, K: 24, ten: [60, 59, 18, 13], tone: -0.35 }),
    B('m-soleus', 'Длинный сгибатель пальцев', 'Musculus flexor digitorum longus', [[39, 7.6, -1.5, 0.6, 0.4, 200], [32, 7.3, -1.7, 1.15, 0.8], [25, 7.2, -2.2, 1.15, 0.8], [18, 7.1, -2.9, 0.8, 0.6], [12.5, 6.7, -3.5, 0.35, 0.25, 220], [8.6, 6.4, -3.5, 0.3, 0.2, 235]], { J: 22, K: 24, ten: [60, 59, 17, 12], tone: -0.1 }),
    B('m-soleus', 'Длинный сгибатель большого пальца', 'Musculus flexor hallucis longus', [[34, 12.0, -3.0, 0.45, 0.35, 175], [28, 11.8, -3.2, 1.35, 0.85], [21, 11.3, -3.5, 1.7, 0.95, 172], [15, 10.2, -4.0, 1.4, 0.75, 180], [10.5, 8.4, -4.1, 0.6, 0.4, 195], [8.4, 7.6, -4.0, 0.32, 0.24, 205]], { J: 22, K: 24, ten: [60, 59, 13, 9.4], tone: -0.18 }),
    B('m-soleus', 'Подколенная мышца', 'Musculus popliteus', [[49, 12.2, -2.4, 0.35, 0.22, 180], [46, 10.2, -2.5, 1.6, 0.35], [42.6, 8.4, -1.6, 1.4, 0.4, 190], [39.6, 7.5, -1.1, 0.7, 0.22, 198]], { J: 14, K: 22, ten: [49.4, 47.6, 20, 19], tone: 0 }),
  );
  return L;
}

// ───────────────────────── РУКА
function armMuscles() {
  const B = (id, part, lat, rows, o) => belly(part || id, rows, { id, part, lat, ...o }), L = [], F = 'm-forearm-flex', E = 'm-forearm-ext';
  L.push(
    B('m-biceps', 'Короткая головка', 'Caput breve', [[141, 14.6, 1.2, 0.35, 0.25, 0], [137, 16.5, 0.8, 0.6, 0.45, -10], [133, 18.4, 0.6, 1.0, 0.85, -20], [128, 20.2, 0.8, 1.45, 1.3, -20], [124, 21.4, 0.7, 1.6, 1.5, -18], [120, 22.7, 0.5, 1.55, 1.5, -15], [116.5, 24.0, 0.2, 1.4, 1.25, -10], [113.6, 25.2, -0.2, 0.9, 0.8, -5], [112, 25.9, -0.3, 0.5, 0.42, 0]], { J: 42, K: 36, press: y => 0.85 * smooth(136, 130, y) * smooth(112, 116, y), ten: [142, 135.4, 114.8, 112.4], tone: 0.3 }),
    B('m-biceps', 'Длинная головка', 'Caput longum', [[139.6, 18.4, 0.5, 0.24, 0.2, 10], [135.4, 19.6, 0.5, 0.5, 0.4, 14], [131, 21.2, 0.9, 1.2, 1.0, 18], [126.5, 22.8, 0.9, 1.6, 1.4, 20], [122, 24.0, 0.6, 1.7, 1.5, 20], [118, 25.0, 0.3, 1.6, 1.4, 18], [114.8, 25.9, -0.1, 1.2, 1.0, 14], [112, 26.5, -0.4, 0.6, 0.5, 8]], { J: 42, K: 36, soft: 4, press: y => 0.85 * smooth(134, 127, y) * smooth(112, 116, y), ten: [142, 134, 114.4, 112.2], tone: 0.3 }),
    B('m-biceps', 'Клювовидно-плечевая мышца', 'Musculus coracobrachialis', [[140.6, 14.7, 0.5, 0.3, 0.25, -30], [136, 16.8, -0.4, 0.85, 0.65, -40], [131, 18.8, -0.8, 1.0, 0.8, -50], [126.5, 20.4, -1.2, 0.65, 0.5, -60], [124, 21.2, -1.5, 0.3, 0.25]], { J: 22, K: 24, ten: [142, 138.6, 126, 124], tone: -0.1 }),
    B('m-brachialis', null, null, [[126, 22.6, -0.8, 0.7, 0.4, 20, 2.6], [121.5, 23.7, -0.9, 2.2, 0.95, 14, 2.8], [117, 24.9, -1.1, 2.6, 1.15, 8, 3.2], [113.4, 26.0, -1.1, 2.4, 1.05, 4, 4], [110.8, 26.5, -0.9, 1.7, 0.85, 0], [108.6, 26.6, -0.9, 0.95, 0.5], [106.8, 26.7, -1.2, 0.5, 0.3]], { J: 30, K: 44, ten: [130, 129, 110, 107.4], tone: -0.22, press: 0 }),
    B('m-triceps', 'Длинная головка', 'Caput longum', [[138.4, 15.8, -3.9, 0.5, 0.35, 205], [134, 18.0, -4.3, 1.1, 0.85, 212], [131.5, 18.9, -4.8, 1.55, 1.2, 210], [128.5, 19.8, -5.2, 2.0, 1.5, 208], [124, 21.4, -5.2, 2.1, 1.5, 203], [120, 22.8, -5.1, 1.75, 1.3, 198], [116.5, 24.2, -5.1, 1.1, 0.75, 192], [114, 25.2, -5.1, 0.6, 0.35, 186]], { J: 38, K: 38, press: y => 0.8 * smooth(137, 131, y) * smooth(113, 118, y), ten: [139.4, 136.6, 118.4, 115], tone: 0.05 }),
    B('m-triceps', 'Латеральная головка', 'Caput laterale', [[136, 20.4, -3.9, 0.55, 0.4, 150], [132, 21.9, -4.3, 1.5, 1.0, 145], [127.5, 23.5, -4.4, 1.9, 1.15, 140], [123, 24.9, -4.2, 2.0, 1.3, 138], [119, 25.9, -4.2, 1.6, 1.0, 144], [116, 26.4, -4.5, 1.0, 0.55, 154], [113.8, 26.5, -4.9, 0.55, 0.3, 164]], { J: 36, K: 38, soft: 7, press: y => 0.8 * smooth(130, 123, y) * smooth(113, 118, y), ten: [150, 149, 118, 114.4], tone: 0.05, sl: 14 }),
    B('m-triceps', 'Медиальная головка', 'Caput mediale', [[130, 21.4, -3.5, 0.5, 0.3, 185], [124.5, 22.6, -3.7, 1.4, 0.7, 185], [119, 24.1, -3.9, 2.4, 0.9, 184, 4], [115, 25.4, -4.0, 2.6, 0.85, 182, 4], [112.8, 26.0, -4.5, 1.5, 0.45, 180]], { J: 24, K: 36, ten: [150, 149, 114.6, 112.8], tone: -0.25 }),
    B('m-triceps', 'Сухожилие трёхглавой мышцы', 'Tendo musculi tricipitis', [[126.5, 22.2, -6.4, 0.12, 0.05, 182, 6], [123.5, 22.9, -6.4, 0.75, 0.08, 181, 6], [119.5, 23.9, -6.3, 1.3, 0.1, 180, 6], [116, 25.0, -6.0, 1.45, 0.13, 180, 6], [113.6, 25.65, -5.45, 1.2, 0.15, 180, 6], [112.3, 25.85, -5.12, 0.95, 0.12, 180, 6], [111, 26.0, -4.98, 0.62, 0.08, 180], [109.6, 26.15, -4.7, 0.25, 0.05, 180]], { J: 22, K: 20, press: y => 0.95 * smooth(113, 116, y), grow: 0.03, ten: [200, 199, 198, 197], mat: 'tendon', kg: 0.15, amp: 0.02 }),
    B('m-brachiorad', null, null, [[119, 26.3, -1.6, 0.45, 0.3, 60], [115, 28.0, -1.2, 1.05, 0.65, 56], [111, 29.4, -0.6, 1.4, 0.95, 46], [107, 30.4, 0.1, 1.5, 1.05, 40], [103, 31.4, 0.6, 1.4, 0.98, 38], [99.4, 32.4, 0.7, 1.05, 0.7, 40], [96.4, 33.1, 0.7, 0.6, 0.35, 44], [92, 34.0, 0.6, 0.42, 0.18, 50], [88, 34.9, 0.4, 0.36, 0.16, 56], [85.8, 35.3, 0.2, 0.42, 0.18, 60]], { J: 44, K: 34, press: 0.8, ten: [130, 129, 98.6, 95], tone: 0.32 }),
    // сгибатели
    B(F, 'Круглый пронатор', 'Musculus pronator teres', [[113.4, 24.2, -2.0, 0.5, 0.35, -20], [110, 25.8, -0.6, 0.9, 0.7, -14], [107, 27.0, 0.2, 1.1, 0.82, -2], [104, 28.7, 0.3, 1.15, 0.75, 8], [101, 30.6, 0.1, 0.8, 0.5, 20], [98.6, 31.8, -0.3, 0.45, 0.25, 30]], { J: 24, K: 28, press: y => 0.6 * smooth(102, 107, y), ten: [114, 112, 102, 98.8], tone: 0.2 }),
    B(F, 'Лучевой сгибатель запястья', 'Musculus flexor carpi radialis', [[112.6, 23.9, -1.9, 0.38, 0.3, -40], [109, 24.75, -0.2, 0.7, 0.62, -30], [105, 26.9, 1.0, 1.05, 0.9, -10], [101, 28.9, 1.4, 1.05, 0.9, 2], [97.4, 30.4, 1.4, 0.9, 0.62, 5], [94, 31.6, 1.3, 0.42, 0.28, 8], [90, 32.8, 1.1, 0.3, 0.18, 10], [86, 34.0, 1.0, 0.3, 0.16, 8]], { J: 38, K: 28, press: 0.8, ten: [113.4, 111.6, 97.8, 94], tone: 0.12, pen: 10 }),
    B(F, 'Длинная ладонная мышца', 'Musculus palmaris longus', [[112.2, 23.6, -1.8, 0.32, 0.26, -55], [108, 24.05, -0.3, 0.62, 0.5, -48], [104, 26.0, 1.1, 0.85, 0.65, -20], [100.4, 27.7, 1.5, 0.62, 0.46, -8], [97.4, 29.0, 1.6, 0.3, 0.18, 0], [92, 31.1, 1.5, 0.28, 0.13, 3], [86.6, 33.2, 1.3, 0.4, 0.1, 3]], { J: 36, K: 22, press: 0.8, ten: [113, 111.4, 101, 97.6], tone: 0.25 }),
    B(F, 'Локтевой сгибатель запястья', 'Musculus flexor carpi ulnaris', [[112.4, 23.5, -3.1, 0.38, 0.3, -90], [108, 24.2, -2.3, 0.95, 0.7, -82], [104, 25.5, -1.2, 1.2, 0.85, -70], [100, 26.8, -0.7, 1.2, 0.85, -65], [96, 28.2, -0.4, 0.95, 0.68, -58], [92, 29.5, 0, 0.62, 0.42, -50], [88, 30.8, 0.3, 0.32, 0.24, -42], [85, 31.7, 0.6, 0.32, 0.26, -30]], { J: 38, K: 28, press: 0.8, ten: [113, 111.4, 93, 88.4], tone: 0, pen: 14 }),
    B(F, 'Поверхностный сгибатель пальцев', 'Musculus flexor digitorum superficialis', [[111, 25.0, -1.0, 0.6, 0.4, -20], [107, 26.4, -0.6, 1.5, 0.75, -15], [102, 28.1, 0, 2.0, 0.85, -5], [97, 29.9, 0.4, 1.9, 0.8, 0], [93, 31.2, 0.6, 1.4, 0.55, 2], [89, 32.4, 0.6, 1.0, 0.36, 4], [86, 33.3, 0.5, 0.88, 0.3, 4], [83.2, 34.1, 0.7, 0.75, 0.2, 4]], { J: 30, K: 34, ten: [114, 112.6, 94, 89], tone: -0.12 }),
    B(F, 'Глубокий сгибатель пальцев', 'Musculus flexor digitorum profundus', [[109.6, 25.3, -2.2, 0.6, 0.45, -60], [105, 26.3, -1.8, 1.4, 0.9, -40], [100, 28.0, -1.2, 1.7, 0.9, -24], [95, 29.7, -0.5, 1.55, 0.75, -10], [90, 31.5, -0.1, 1.2, 0.5, 0], [86.4, 32.9, 0, 0.9, 0.3, 4], [83.6, 33.9, 0.3, 0.7, 0.18, 4]], { J: 26, K: 30, ten: [130, 129, 93, 88], tone: -0.3 }),
    B(F, 'Длинный сгибатель большого пальца', 'Musculus flexor pollicis longus', [[104, 29.8, -0.7, 0.4, 0.3, 10], [100, 31.0, -0.1, 0.85, 0.62, 12], [95, 32.4, 0.2, 0.85, 0.55, 12], [90, 33.5, 0.4, 0.45, 0.3, 14], [86, 34.4, 0.5, 0.28, 0.22, 14]], { J: 20, K: 20, ten: [120, 119, 93, 88], tone: -0.18 }),
    B(F, 'Квадратный пронатор', 'Musculus pronator quadratus', [[93, 31.4, -0.7, 1.6, 0.22, 4], [90.5, 32.0, -0.5, 2.0, 0.3, 4], [87.4, 32.7, -0.2, 1.9, 0.22, 4]], { J: 10, K: 26, tone: -0.1 }),
    // разгибатели
    B(E, 'Длинный лучевой разгибатель запястья', 'Musculus extensor carpi radialis longus', [[115.6, 28.2, -2.0, 0.45, 0.3, 88], [111.4, 30.0, -1.9, 0.95, 0.65, 84], [107, 31.3, -1.4, 1.15, 0.8, 76], [103, 32.5, -0.9, 1.05, 0.72, 76], [99, 33.4, -0.8, 0.6, 0.4, 82], [95, 34.3, -0.8, 0.32, 0.18, 94], [90, 35.0, -1.1, 0.28, 0.15, 118], [86, 35.2, -1.5, 0.28, 0.15, 138]], { J: 38, K: 26, press: 0.8, ten: [130, 129, 100, 96], tone: 0.18 }),
    B(E, 'Короткий лучевой разгибатель запястья', 'Musculus extensor carpi radialis brevis', [[112.9, 28.9, -2.7, 0.38, 0.3, 112], [108, 30.7, -2.8, 0.95, 0.72, 116], [103, 32.1, -2.4, 1.2, 0.85, 112], [98, 33.4, -1.9, 0.95, 0.6, 112], [94, 34.1, -1.8, 0.42, 0.24, 124], [90, 34.6, -1.8, 0.28, 0.15, 142], [86, 34.6, -1.9, 0.28, 0.15, 158]], { J: 36, K: 26, press: 0.8, ten: [114, 111.4, 98.4, 94.4], tone: -0.05 }),
    B(E, 'Разгибатель пальцев', 'Musculus extensor digitorum', [[112.7, 28.8, -3.3, 0.38, 0.3, 150], [108, 30.1, -4.0, 0.95, 0.78, 153], [103, 31.2, -3.8, 1.25, 0.95, 153], [98, 32.0, -3.3, 1.3, 0.82, 155], [94, 32.7, -2.7, 0.95, 0.48, 160], [90, 33.2, -2.2, 0.72, 0.2, 168], [86.4, 33.6, -2.0, 0.7, 0.15, 174]], { J: 38, K: 34, press: 0.8, ten: [113.4, 110.6, 96.4, 92], tone: 0.15, pen: 12 }),
    B(E, 'Разгибатель мизинца', 'Musculus extensor digiti minimi', [[108, 28.9, -4.5, 0.3, 0.25, 175], [103, 29.5, -4.3, 0.55, 0.55, 176], [98, 30.4, -3.6, 0.5, 0.45, 178], [93, 31.4, -2.7, 0.26, 0.2, 180], [86.4, 32.3, -1.9, 0.22, 0.13, 184]], { J: 26, K: 18, press: 0.7, ten: [120, 108, 97, 93], tone: -0.12 }),
    B(E, 'Локтевой разгибатель запястья', 'Musculus extensor carpi ulnaris', [[112.4, 28.4, -3.75, 0.35, 0.28, 180], [110, 28.6, -4.4, 0.6, 0.48, 184], [107, 28.2, -4.6, 0.8, 0.68, 192], [103, 28.2, -4.2, 0.95, 0.82, 202], [98, 29.2, -3.6, 1.1, 0.75, 204], [94, 29.9, -2.8, 0.65, 0.42, 208], [90, 30.6, -2.1, 0.32, 0.18, 210], [86.2, 31.4, -1.8, 0.3, 0.17, 202]], { J: 36, K: 28, press: 0.8, ten: [113, 111, 95, 91], tone: 0.05, pen: 12 }),
    B(E, 'Длинная мышца, отводящая большой палец', 'Musculus abductor pollicis longus', [[101.4, 30.4, -2.6, 0.35, 0.25, 180], [97, 32.1, -2.4, 0.9, 0.5, 158], [93, 33.8, -1.8, 0.85, 0.42, 128], [90, 34.8, -1.1, 0.6, 0.26, 108], [87, 35.5, -0.4, 0.38, 0.18, 92]], { J: 22, K: 24, press: y => 0.6 * smooth(98, 94, y), ten: [120, 119, 93, 89], tone: 0.05 }),
    B(E, 'Длинный разгибатель большого пальца', 'Musculus extensor pollicis longus', [[99, 30.0, -2.7, 0.35, 0.25, 180], [95, 31.4, -2.3, 0.65, 0.42, 176], [91, 32.8, -1.8, 0.34, 0.24, 168], [86.6, 34.1, -1.8, 0.2, 0.13, 165]], { J: 16, K: 18, ten: [120, 119, 94, 90], tone: -0.2 }),
    B(E, 'Локтевая мышца', 'Musculus anconeus', [[112.4, 28.0, -3.7, 0.4, 0.25, 175], [109.4, 27.2, -4.6, 0.9, 0.42, 187], [105.6, 27.4, -4.1, 0.55, 0.28, 195], [103.4, 27.4, -3.7, 0.3, 0.16, 200]], { J: 14, K: 22, press: 0.5, ten: [112.6, 111.2, 90, 89], tone: 0 }),
    B(E, 'Супинатор', 'Musculus supinator', [[110.4, 29.2, -2.7, 0.7, 0.25, 110, 1.4], [107, 29.6, -1.9, 1.7, 0.4, 95, 1.4], [103.6, 30.6, -1.4, 1.2, 0.3, 85, 1.4], [101.4, 31.2, -1.0, 0.5, 0.2, 70]], { J: 14, K: 24, tone: -0.3 }),
  );
  return L;
}

// ───────────────────────── ягодичная область и дельта
const GMX = x => 104.2 - (x - 8.2) * 1.36;                                  // верхний край большой ягодичной (сзади)
function glutes(by, legB) {
  const f = n => by[n].f, bulk = (t, a, b) => smooth(0, a, t) * smooth(1, 1 - b, t);
  const med = sheet([
    [[12.7, 100.6, 4.2], [14.2, 104.0, 1.2], [14.4, 105.4, -2.0], [12.6, 105.2, -5.0], [9.4, 103.6, -7.2]],
    [[14.9, 97.4, 3.0], [16.0, 98.8, 0.8], [16.2, 99.2, -1.8], [15.0, 98.8, -4.6], [12.4, 97.8, -6.8]],
    [[15.7, 93.4, 1.2], [16.2, 92.6, 0.3], [16.4, 92.0, -0.9], [16.1, 92.2, -2.0], [15.3, 93.0, -2.9]],
  ], { J: 34, S: 40, lift: (s, t) => Math.sqrt(smooth(0, 0.3, t)) * mix(1, 0.35, smooth(0.8, 1, t)), m: (s, t, p) => 0.62 + 2.5 * smooth(-0.8, 2.6, GMX(p[0]) - p[1]) * smooth(-1.5, -4, p[2]), T: (s, t) => 0.35 + 2.7 * Math.sqrt(bulk(t, 0.5, 0.5)), over: [f('m-tfl')], lim: [legB[0].f, legB[4].f], width: 13, ten: (s, t, u) => smooth(0.8, 0.97, t + noise(u * 2.4, 1, 2) * 0.12), tone: -0.05, w: 0.75, amp: 0.06, sag: 0.1, seed: 5 });
  const max = sheet([
    [[8.2, 104.2, -7.4], [5.0, 99.6, -9.4], [3.7, 95.6, -10.1], [2.5, 91.2, -10.0], [1.1, 86.2, -8.5]],
    [[13.0, 98.4, -7.0], [11.2, 94.6, -9.0], [9.6, 91.0, -9.8], [8.1, 86.9, -9.4], [6.8, 82.4, -8.2]],
    [[17.0, 93.4, -0.3], [17.2, 89.8, -0.5], [16.9, 86.3, -1.0], [15.2, 82.8, -2.0], [13.2, 80.2, -2.0]],
  ], { J: 44, S: 60, lift: (s, t) => Math.sqrt(smooth(0, 0.3, t)) * mix(1, 0.55 - 0.5 * smooth(0.55, 0.95, s), smooth(0.8 - 0.12 * smooth(0.6, 1, s), 1, t)), m: (s, t) => 0.55 + 0.35 * Math.sin(Math.PI * t) * smooth(0.1, 0.5, s), T: (s, t) => (0.4 + 3.4 * Math.sqrt(bulk(t, 0.45, 0.42))) * mix(0.55, 1, smooth(0, 0.35, s)) * mix(1, 0.85, smooth(0.8, 1, s)), lim: [legB[0].f, legB[4].f, (x, y, z) => by['m-vastus-lat'].f(x, y, z) - 0.6, f('Длинная головка'), f('Полусухожильная мышца'), f('Полуперепончатая мышца')], width: 19, ten: (s, t, u) => Math.max(smooth(0.86, 0.99, t + noise(u * 2.2, 3, 2) * 0.1), smooth(0.07, 0, t + noise(u * 2.2, 8, 2) * 0.05)), tone: 0.12, w: 1.05, amp: 0.13, sag: 0.25, edge: 3.4, relax: 40, seed: 9 });
  return { med, max };
}
function deltoid(armB) {
  const rows = [
    [[10.8, 144.7, 0.25], [13.6, 144.75, -1.5], [16.9, 144.15, -1.3], [18.6, 144.05, -3.0], [17.4, 143.8, -5.45], [14.2, 142.85, -6.8], [9.8, 141.35, -10.7]],
    [[13.8, 139.4, 2.2], [17.2, 139.8, 2.0], [20.4, 139.8, 0.8], [21.8, 139.6, -2.2], [20.6, 139.2, -4.9], [17.4, 138.2, -6.6], [14.2, 137.4, -7.4]],
    [[19.6, 135.2, 1.9], [21.1, 134.9, 1.5], [22.6, 134.5, 0.3], [23.3, 134.3, -2.1], [22.7, 134.4, -4.4], [21.3, 134.7, -5.5], [19.8, 135.0, -6.1]],
    [[22.1, 130.9, 0.3], [22.7, 130.5, -0.2], [23.3, 130.1, -1.1], [23.5, 130.0, -2.1], [23.3, 130.1, -3.1], [22.8, 130.4, -3.9], [22.2, 130.8, -4.4]],
    [[22.5, 127.2, -1.4], [22.8, 126.6, -1.5], [23.0, 126.1, -1.8], [23.1, 125.9, -2.15], [23.0, 126.1, -2.5], [22.8, 126.6, -2.8], [22.5, 127.2, -2.9]],
  ], hum = armB[0].f, lim = [(x, y, z) => hum(x, y, z) - 0.2 - 0.9 * smooth(136, 139, y)];
  const mk = (s0, s1, S, tone, seed, pen) => sheet(rows, { s0, s1, J: 40, S, lift: (s, t) => Math.sqrt(smooth(0, 0.26, t)) * mix(1, 0.4, smooth(0.8, 1, t)), m: (s, t) => 0.58 + 0.38 * smooth(0.5, 0.82, t), T: (s, t) => mix(0.18, 0.45, smooth(0, 0.12, t)) + (3.1 - 1.3 * Math.abs(2 * mix(s0, s1, s) - 1) - 0.9 * smooth(0.66, 0.9, mix(s0, s1, s)) * smooth(0.75, 0.45, t)) * Math.sqrt(smooth(0, 0.42, t)) * smooth(1.08, 0.34, t), lim, width: (s1 - s0) * 17, w: 0.8, amp: 0.085, sag: 0.2, edge: 3.6, tone, seed,
    fib: pen ? (s, t, v, W) => { const q = s * pen + noise(t * 2.2, s * 2, 5) * 0.3, d = Math.abs(q - Math.floor(q) - 0.5) * W / pen; return [d * 0.97 + v * 0.24, v * 0.97 - d * 0.24]; } : undefined,
    ten: (s, t, u, v) => { let k = Math.max(smooth(0.84, 0.98, t + noise(u * 2.3, seed, 2) * 0.12), smooth(0.05, 0, t + noise(u * 2.3, seed, 4) * 0.05)); if (pen) { const q = s * pen + noise(t * 2.2, s * 2, 5) * 0.3, d = Math.abs(q - Math.floor(q) - 0.5) / pen * 5; k = Math.max(k, 0.75 * smooth(0.13, 0.02, d) * smooth(0.02, 0.08, t) * smooth(0.7, 0.15, t)); } return k; } });
  return [['Ключичная часть', 'Pars clavicularis', mk(0, 0.34, 22, 0.12, 3)], ['Акромиальная часть', 'Pars acromialis', mk(0.337, 0.665, 24, 0.2, 5, 3)], ['Остистая часть', 'Pars spinalis', mk(0.662, 1, 22, 0.05, 8)]];
}

/** Оболочка руки за вычетом дельтовидной мышцы: полярная таблица внутреннего радиуса её сетки. */
function carveEnv(env, axis, geoms, y0, y1) {
  const dy = 0.4, nt = 120, ny = Math.ceil((y1 - y0) / dy) + 1; let R = new Float32Array(ny * nt).fill(99);
  const put = (x, y, z) => { const j = Math.round((y - y0) / dy); if (j < 0 || j >= ny) return; const [cx, cz] = axis(y); let a = Math.atan2(z - cz, x - cx) / (Math.PI * 2); if (a < 0) a += 1; const i = Math.round(a * nt) % nt, r = Math.hypot(x - cx, z - cz); R[j * nt + i] = Math.min(R[j * nt + i], r); };
  for (const g of geoms) { const p = g.attributes.position.array, I = g.index.array; for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3; for (let u = 0; u <= 4; u++) for (let v = 0; v <= 4 - u; v++) { const w = 4 - u - v, m = i => (p[a + i] * u + p[b + i] * v + p[c + i] * w) / 4; put(m(0), m(1), m(2)); } } }
  const R0 = R.slice(); for (let j = 0; j < ny; j++) { const y = y0 + j * dy, [cx, cz] = axis(y); for (let i = 0; i < nt; i++) if (R[j * nt + i] > 50) { const a = i / nt * Math.PI * 2; R[j * nt + i] = 4 - env(cx + 4 * Math.cos(a), y, cz + 4 * Math.sin(a)) / 0.96 - 0.42; } }
  for (let r = 0; r < 6; r++) { const A = R.slice(); for (let j = 0; j < ny; j++) for (let i = 0; i < nt; i++) { const q = j * nt, v = (A[q + i] * 2 + A[q + (i + 1) % nt] + A[q + (i + nt - 1) % nt] + A[Math.min(ny - 1, j + 1) * nt + i] + A[Math.max(0, j - 1) * nt + i]) / 6; R[q + i] = Math.min(v, R0[q + i] + 0.05); } }
  return (x, y, z) => {
    const d = env(x, y, z); if (y < y0 || y > y1) return d; const [cx, cz] = axis(y), f = (y - y0) / dy, j = Math.min(ny - 2, f | 0), u = f - j; let a = Math.atan2(z - cz, x - cx) / (Math.PI * 2); if (a < 0) a += 1; a *= nt; const i = Math.min(nt - 1, a | 0), v = a - i, i1 = (i + 1) % nt, q = j * nt;
    const r = mix(mix(R[q + i], R[q + i1], v), mix(R[q + nt + i], R[q + nt + i1], v), u); return Math.max(d, Math.hypot(x - cx, z - cz) - r - 0.42);
  };
}

// ───────────────────────── кисть и стопа
/** Полоса по дуге оболочки: удерживатели. pts: [y, азимут°(0 — вперёд, 90 — латерально)] */
const band = (env, axis, list, m, w, h, o = {}) => { const pts = spline(list.map(([y, a]) => [a, y, 0]), 16).map(([a, y], i) => { const [cx, cz] = axis(y), s = Math.sin(a * RAD), c = Math.cos(a * RAD); let r = 1; for (let i = 0; i < 12; i++) r -= clamp(env(cx + s * r, y, cz + c * r) + m + 0.75 * Math.abs(i / 8 - 1) ** 3, -1.5, 1.5); return [cx + s * r, y, cz + c * r, s, c]; }); return strap(pts.map(p => p.slice(0, 3)), w, h, { n: pts.map(p => [p[3], 0, p[4]]), flat: true, K: 14, p: 5, J: 18, amp: 0.02, ...o }); };
const spindle = t => Math.max(smooth(0.14, 0.02, t), smooth(0.8, 0.96, t));

const RW = t => 0.35 + 0.7 * Math.sin(Math.PI * t) ** 0.6;
function handParts() {
  const M = BONY.mcp, T = BONY.tips, out = { palm: [], flex: [], ext: [], mus: [] }, S = (pts, w, h, o) => strap(pts, w, h, { clamp: true, m: 0.3, ...o }), z = (p, dz, dy = 0, dx = 0) => [p[0] + dx, p[1] + dy, p[2] + dz];
  for (let i = 1; i < 5; i++) {
    const m = M[i], t = T[i], pip = lerp3(m, t, 0.45), dip = lerp3(m, t, 0.75), k = i - 2.5;
    out.flex.push(S([[33.3 + 0.28 * -k, 86.2, 0.55], [33.9 - 0.36 * k, 84.0, 0.75], [mix(34.4, m[0], 0.55), mix(83, m[1], 0.5), 1.05], z(m, 0.78, 0.2), z(pip, 0.66), z(dip, 0.56), z(t, 0.48, 1.0)], [0.2, 0.2, 0.22, 0.24, 0.22, 0.18, 0.12], [0.14, 0.14, 0.13, 0.11, 0.09, 0.07, 0.05], { n: [0, 0, 1], step: 0.75, K: 8 }));
    out.ext.push(S([[33.6 - 0.18 * k, 86.8, -1.95], [34.0 - 0.3 * k, 84.4, -1.5], [mix(34.4, m[0], 0.5), mix(83.4, m[1], 0.5), -0.95], z(m, -0.62, 0.1), z(pip, -0.55), z(dip, -0.5), z(t, -0.4, 0.9)], [0.2, 0.19, 0.2, 0.3, 0.27, 0.2, 0.14], [0.08, 0.08, 0.07, 0.07, 0.055, 0.05, 0.04], { n: [0, 0, -1], step: 0.75, K: 8 }));
    out.palm.push(S([[33.35, 86.0, 1.28], [33.9 - 0.12 * k, 84.2, 1.5], [mix(34.3, m[0], 0.45), mix(83, m[1], 0.45), 1.75], z(m, 1.15, 0.9), z(m, 0.95, 0.1)], [0.26, 0.42, 0.42, 0.36, 0.4], [0.05, 0.055, 0.05, 0.045, 0.04], { n: [0, 0, 1], K: 10, step: 0.6, m: 0.31, amp: 0.02 }));
    // червеобразные и межкостные
    out.mus.push(['Червеобразные мышцы', 'Musculi lumbricales', S([z([mix(34.2, m[0], 0.35), mix(83.4, m[1], 0.3), 0], 0.95, 0, 0.18), z([mix(34.4, m[0], 0.7), mix(83, m[1], 0.65), m[2]], 0.75, 0, 0.36), z(m, 0.35, -0.3, 0.62), z(pip, 0, 0.9, 0.42)], [0.12, 0.27, 0.16, 0.07], [0.12, 0.23, 0.13, 0.05], { n: [0, 0, 1], ten: t => smooth(0.55, 0.78, t), K: 8, step: 0.5, amp: 0.02, w: 0.2, tone: 0.1 })]);
    const b0 = [mix(35.6, 32.4, (i - 1) / 3), 83.0, -0.2], nx = i < 4 ? M[i + 1] : null, side = i === 1 ? 0.62 : 0, a = i === 1 ? add(b0, [0.55, 0, 0]) : lerp3(b0, [mix(35.6, 32.4, (i - 2) / 3), 83.0, -0.2], 0.5), e = i === 1 ? z(m, -0.15, 0.2, 0.62) : lerp3(m, M[i - 1], 0.5);
    out.mus.push(['Межкостные мышцы', 'Musculi interossei', S([a, lerp3(a, e, 0.45), add(lerp3(a, e, 0.85), [0, 0, 0.05]), add(e, [0, -0.7, 0.05])], [0.18, i === 1 ? 0.58 : 0.32, 0.22, 0.1], [0.25, 0.46, 0.34, 0.1], { n: [0, 0, 1], ten: t => smooth(0.72, 0.95, t), K: 10, step: 0.55, amp: 0.03, w: 0.3, tone: -0.15 })]);
  }
  const Th = 'Мышцы тенара', ThL = 'Musculi thenaris', Hy = 'Мышцы гипотенара', HyL = 'Musculi hypothenaris', o = { n: [0.25, 0, 1], ten: spindle, K: 18, step: 0.42, amp: 0.035, w: 0.38 };
  out.mus.push([Th, ThL, S([[34.9, 84.9, 0.75], [36.0, 83.6, 1.5], [37.2, 81.9, 2.0], [38.3, 80.4, 1.9], [38.8, 79.6, 2.0]], [0.4, 0.95, 0.9, 0.42, 0.2], [0.2, 0.52, 0.5, 0.24, 0.1], { ...o, n: [0.45, 0, 1], tone: 0.2 })], // короткая отводящая
    [Th, ThL, S([[34.4, 84.3, 1.0], [35.2, 82.9, 1.55], [36.3, 81.4, 1.9], [37.4, 80.2, 1.95], [38.1, 79.6, 1.9]], [0.35, 0.72, 0.7, 0.36, 0.18], [0.2, 0.42, 0.42, 0.22, 0.1], { ...o, n: [-0.1, 0, 1], tone: 0.05 })], // короткий сгибатель
    [Th, ThL, S([[35.2, 84.4, 0.5], [36.6, 82.9, 0.95], [37.8, 81.4, 1.25]], [0.3, 0.75, 0.35], [0.3, 0.55, 0.3], { ...o, n: [0.6, 0, 1], tone: -0.2 })],
    ['Мышца, приводящая большой палец', 'Musculus adductor pollicis', S([[34.9, 80.6, 0.75], [35.9, 80.3, 1.0], [36.9, 80.1, 1.4], [37.7, 79.9, 1.65]], [1.5, 1.25, 0.75, 0.25], [0.16, 0.36, 0.34, 0.16], { ...o, n: [-0.15, 0, 1], ten: t => smooth(0.78, 1, t), tone: -0.05 })],
    [Hy, HyL, S([[31.8, 84.3, 0.5], [31.55, 82.6, 0.75], [31.8, 80.4, 0.75], [32.4, 78.2, 0.5], [32.55, 77.3, 0.4]], [0.35, 0.62, 0.6, 0.3, 0.14], [0.3, 0.55, 0.5, 0.26, 0.1], { ...o, n: [-0.7, 0, 0.7], tone: 0.18 })],
    [Hy, HyL, S([[32.6, 83.7, 1.1], [32.4, 82.2, 1.35], [32.7, 80.3, 1.3], [33.1, 78.4, 1.1], [33.2, 77.6, 1.0]], [0.3, 0.58, 0.55, 0.28, 0.14], [0.2, 0.4, 0.4, 0.22, 0.1], { ...o, n: [0, 0, 1], tone: 0 })]);
  // сухожилия большого пальца
  out.flex.push(S([[34.5, 86.4, 0.5], [35.4, 84.0, 1.0], [37.2, 81.6, 1.6], [38.6, 79.8, 2.25], [40.4, 77.8, 2.95], [41.4, 76.7, 3.35]], [0.18, 0.18, 0.2, 0.2, 0.17, 0.1], 0.1, { n: [0, 0, 1], K: 8, step: 0.7 }));
  out.ext.push(S([[34.1, 87.0, -1.75], [35.4, 85.2, -1.2], [37.0, 82.6, 0.2], [38.5, 80.2, 0.85], [40.3, 77.9, 1.8], [41.6, 76.4, 2.6]], [0.15, 0.15, 0.17, 0.2, 0.18, 0.1], 0.08, { n: [0.5, 0, -1], K: 8, step: 0.7 }),
    S([[35.4, 87.2, -0.35], [36.0, 85.4, 0.0], [37.0, 83.2, 0.7], [38.4, 80.6, 1.3]], [0.24, 0.24, 0.2, 0.14], 0.09, { n: [1, 0, -0.4], K: 8, step: 0.6 }));
  return out;
}

function footParts() {
  const S = (pts, w, h, o) => strap(pts, w, h, { clamp: true, m: 0.3, n: [0, 1, 0], K: 8, step: 0.8, ...o }), D = { n: [0, -1, 0], ten: spindle, K: 18, step: 0.6, amp: 0.04, w: 0.45 }, out = { mus: [], ten: [] };
  const Pl = 'Подошвенные мышцы', PlL = 'Musculi plantares pedis';
  out.mus.push(
    ['Мышца, отводящая большой палец', 'Musculus abductor hallucis', S([[7.3, 2.0, -4.6], [6.7, 2.5, -2.2], [6.5, 2.7, 1.0], [6.7, 2.4, 4.2], [7.3, 1.9, 8.0], [8.0, 1.7, 11.6], [8.4, 1.7, 13.0]], [0.4, 0.95, 1.05, 0.85, 0.4, 0.22, 0.14], [0.3, 0.6, 0.62, 0.5, 0.24, 0.14, 0.08], { ...D, n: [-0.85, -0.5, 0], tone: 0.18, ten: t => Math.max(smooth(0.1, 0, t), smooth(0.55, 0.72, t)) })],
    ['Короткий сгибатель пальцев', 'Musculus flexor digitorum brevis', S([[8.6, 1.15, -5.6], [9.0, 1.2, -3.0], [9.7, 1.35, 0.4], [10.5, 1.4, 4.0], [11.2, 1.2, 7.2]], [0.5, 1.2, 1.5, 1.35, 1.1], [0.14, 0.36, 0.52, 0.42, 0.16], { ...D, K: 22, m: 0.46, tone: 0.1, ten: t => Math.max(smooth(0.12, 0, t), smooth(0.72, 0.95, t)) })],
    ['Мышца, отводящая мизинец', 'Musculus abductor digiti minimi pedis', S([[10.1, 1.5, -5.2], [11.7, 1.55, -2.8], [13.1, 1.5, 0.4], [14.3, 1.3, 4.0], [15.1, 1.25, 7.4], [15.45, 1.3, 9.4]], [0.35, 0.75, 0.85, 0.65, 0.35, 0.16], [0.2, 0.46, 0.55, 0.4, 0.24, 0.12], { ...D, n: [0.75, -0.65, 0], tone: 0.12, ten: t => Math.max(smooth(0.1, 0, t), smooth(0.66, 0.86, t)) })],
    ['Короткий сгибатель большого пальца', 'Musculus flexor hallucis brevis', merge([S([[9.6, 2.0, 3.4], [8.8, 1.6, 6.2], [8.0, 1.3, 9.4], [7.9, 1.1, 11.2]], [0.35, 0.62, 0.5, 0.2], [0.22, 0.36, 0.26, 0.1], { ...D, K: 14, m: 0.5 }), S([[9.9, 2.0, 3.6], [9.7, 1.6, 6.4], [9.2, 1.3, 9.4], [9.0, 1.1, 11.2]], [0.35, 0.6, 0.5, 0.2], [0.22, 0.36, 0.26, 0.1], { ...D, K: 14, m: 0.5 })])],
    ['Короткий разгибатель пальцев', 'Musculus extensor digitorum brevis', S([[11.8, 4.5, -0.6], [11.8, 4.75, 1.2], [11.7, 4.85, 3.2], [11.6, 4.35, 5.6], [11.6, 3.75, 7.6]], [0.45, 1.05, 1.15, 0.85, 0.5], [0.16, 0.34, 0.34, 0.24, 0.1], { ...D, n: [0.2, 1, 0.3], tone: 0.05, ten: t => Math.max(smooth(0.1, 0, t), smooth(0.66, 0.92, t)) })]);
  const heads = [[8.5, 2.2, 11.4], [10.3, 2.2, 11.8], [12.1, 2.0, 11.0], [13.7, 1.9, 9.8], [14.9, 1.8, 8.4]], base = [[8.3, 4.0, 5.8], [9.6, 4.1, 5.4], [10.9, 3.8, 5.2], [12.2, 3.2, 4.8], [13.1, 2.5, 3.4]];
  for (let i = 0; i < 4; i++) { const a = lerp3(base[i], base[i + 1], 0.5), b = lerp3(heads[i], heads[i + 1], 0.5); out.mus.push(['Межкостные мышцы стопы', 'Musculi interossei pedis', S([a, lerp3(a, b, 0.4), lerp3(a, b, 0.75), add(b, [0, -0.1, 0.4])], [0.22, 0.36, 0.3, 0.12], [0.35, 0.58, 0.46, 0.18], { ...D, n: [0, 1, 0], K: 12, tone: -0.15 })]); }
  // сухожилия тыла лежат на костях предплюсны, а не под кожей
  out.ta = S([[7.95, 9.8, 0.4], [7.6, 8.3, 0.75], [7.15, 6.9, 2.0], [6.75, 5.5, 3.5], [6.8, 4.0, 4.7]], [0.4, 0.4, 0.4, 0.42, 0.5], [0.18, 0.17, 0.16, 0.14, 0.1], { n: [-0.35, 0.5, 1], K: 10 });
  out.ehl = S([[9.0, 9.8, 0.55], [8.85, 8.1, 1.05], [8.7, 6.85, 2.8], [8.6, 5.9, 4.6], [8.5, 4.7, 7.0], [8.4, 3.5, 10.0], [8.7, 2.95, 12.4], [9.5, 2.3, 15.4]], [0.26, 0.25, 0.24, 0.24, 0.24, 0.26, 0.2], [0.17, 0.15, 0.12, 0.11, 0.1, 0.08, 0.05], { n: [0, 1, 0.6] });
  out.edl = merge([[[10.0, 9.8, 0.5], [10.0, 7.7, 1.35], [10.1, 6.2, 3.5], [10.3, 5.05, 6.0], [10.4, 3.85, 9.0], [10.6, 2.95, 11.8], [10.8, 2.5, 13.6], [11.2, 1.9, 15.6]], [[10.2, 9.8, 0.47], [10.3, 7.6, 1.35], [10.7, 6.05, 3.4], [11.2, 5.0, 5.7], [11.8, 3.7, 8.7], [12.1, 2.85, 11.0], [12.4, 2.4, 12.8], [12.7, 1.8, 14.4]], [[10.4, 9.8, 0.4], [10.6, 7.45, 1.3], [11.4, 5.75, 3.3], [12.2, 4.6, 5.4], [12.9, 3.4, 8.0], [13.5, 2.65, 10.1], [13.8, 2.2, 11.4], [14.1, 1.7, 12.9]], [[10.6, 9.8, 0.3], [10.9, 7.25, 1.2], [12.1, 5.3, 3.0], [13.2, 3.75, 5.2], [14.2, 2.8, 7.4], [14.75, 2.3, 9.0], [15.0, 2.0, 10.0], [15.3, 1.6, 11.2]]].map((p, i) => S(p, [0.17, 0.17, 0.18, 0.19, 0.24, 0.2, 0.14], [0.13, 0.12, 0.1, 0.09, 0.07, 0.06, 0.04], { n: [0.1, 1, 0.5], seed: i + 2 })));
  out.fl = S([[11.6, 9.2, -4.5], [11.8, 6.6, -4.7], [12.6, 4.5, -2.8], [13.3, 2.9, 0.2], [12.8, 1.75, 1.7], [11.2, 1.6, 2.9], [9.0, 2.0, 4.6]], [0.3, 0.3, 0.3, 0.3, 0.28, 0.28, 0.24], 0.17, { n: [1, 0, -0.3], step: 0.7 });
  out.fb = S([[11.8, 9.2, -3.9], [12.15, 6.7, -4.2], [12.8, 5.3, -2.3], [13.5, 3.7, 0.8], [13.5, 2.9, 2.8]], [0.3, 0.28, 0.28, 0.3, 0.36], 0.16, { n: [1, 0, -0.2], step: 0.7 });
  out.tp = S([[6.15, 9.2, -2.85], [5.95, 7.2, -2.3], [6.2, 5.6, -0.6], [6.6, 4.9, 1.4], [7.0, 4.3, 2.8]], [0.32, 0.32, 0.34, 0.4, 0.42], 0.17, { n: [-1, 0, -0.2], step: 0.7 });
  out.fdl = S([[6.45, 9.2, -3.55], [6.3, 6.8, -3.1], [6.9, 4.4, -1.4], [8.2, 2.8, 1.4], [9.6, 2.1, 4.4]], [0.26, 0.26, 0.26, 0.3, 0.5], 0.15, { n: [-1, 0, -0.3] });
  out.fhl = S([[7.7, 9.0, -4.05], [7.5, 6.2, -3.7], [7.6, 3.6, -1.6], [8.2, 2.3, 2.2], [8.5, 1.3, 8.0], [8.6, 0.95, 11.6], [9.4, 1.0, 15.0]], [0.26, 0.26, 0.26, 0.26, 0.24, 0.24, 0.16], 0.14, { n: [0, -1, -0.3] });
  // подошвенный апоневроз
  out.apo = merge([0, 1, 2, 3, 4].map(i => S([[8.6, 0.85, -6.0], [8.9 + 0.12 * i, 0.72, -2.6], [mix(9.2, 11.0, i / 4), 0.72, 1.6], lerp3([mix(9.2, 11.0, i / 4), 0.7, 1.6], [heads[i][0], 0.62, heads[i][2] - 0.6], 0.6), [heads[i][0], 0.62, heads[i][2] - 0.4]], [0.35, 0.42, 0.46, 0.46, 0.5], [0.09, 0.11, 0.08, 0.05, 0.035], { n: [0, -1, 0], K: 10, step: 0.9, amp: 0.02, m: 0.31, seed: i + 1 })));
  return out;
}

/** Точка для подписи: самая поверхностная вершина вблизи середины структуры. */
function pinOf(g) {
  const p = g.attributes.position.array, n = p.length / 3, c = [0, 0, 0]; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[k] += p[i * 3 + k] / n;
  let best = -1e9, r = c; const st = Math.max(1, Math.floor(n / 160)); for (let i = 0; i < n; i += st) { const v = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], q = bodySDF(...v) - 0.16 * dist(v, c); if (q > best) { best = q; r = v; } } return r;
}

// ───────────────────────── сборка
export async function build(ctx) {
  const q = 1.2, anchored = new Set(), put = (id, part, lat, g, mat = 'muscle', o = {}) => { const key = id + part, pin = anchored.has(key) ? null : pinOf(g); anchored.add(key); for (const side of ['L', 'R']) ctx.add(id, side === 'L' ? g : mirrorGeom(g), { side, mat, color: '#ffffff', ...(mat === 'muscle' ? { ts: TS, ta: 0.64, tb: 0.52 } : { ts: TS, ta: 0.4, tb: 0.55 }), ...(part ? { part, partLat: lat } : {}), ...(pin ? { pin: side === 'L' ? pin : [-pin[0], pin[1], pin[2]] } : {}), ...o }); };
  await ctx.step('Мышцы бедра и голени');
  const legAxis = table([[1, [9.0, -2.2]], [9.6, [9.0, -2.2]], [20, [9.1, -2]], [34, [9.2, -1.8]], [41, [9.2, -1.2]], [49.6, [8.8, 0.2]], [55.5, [9, 0.4]], [68, [9.8, 0.2]], [82, [10, -0.4]], [90, [10, -0.8]], [104, [10, -0.8]]]);
  const legB0 = legBones(), tib = legB0.find(b => b.name === 'tibia'), tf = tib.f, tm = table([[48, [6.6, 0.9]], [45, [7.15, 1.45]], [42, [7.75, 1.65]], [33, [8.0, 1.3]], [28, [8.15, 1.0]], [20, [8.0, 0.1]], [12, [7.4, -1.2]], [6, [6.6, -1.6]]]); tib.f = (x, y, z) => { const d = tf(x, y, z); if (y > 47.5) return d; const p = tm(y); return Math.max(d, (p[0] - x) * 0.86 + (z - p[1]) * 0.51); };
  const legEnv = polarEnv(legAxis, 2, 104, 1, 56), legB = legB0, legM = legMuscles(), P = PATHS;
  const legS = [...legB, ...pelvisBars(), vesselSolid(P.femoral, 0.5), vesselSolid(P.popliteal, 0.45), vesselSolid(P.sciatic.slice(1), 0.5), vesselSolid(P.tibPost.slice(0, 4), 0.42),
    vesselSolid([[6.35, 93.6, 4.75], [6.75, 88.6, 3.85], [6.85, 84, 3], [6.75, 74, 1.35], [7.1, 63.5, -0.85], [8.1, 57.4, -3], [8.95, 51.4, -4.4], [9.2, 48, -4.4], [9.5, 43.4, -3.75]], 0.48),   // бедренная и подколенная вены
    vesselSolid([[9.6, 62, -3.2], [9.2, 49, -4.5], [9.55, 40, -3.5], [9.4, 30, -3.1], [8.25, 18, -3.9], [7.2, 11.6, -4.35]], 0.36)];                                                         // большеберцовый нерв
  pack(legM, legEnv); for (const b of legM) put(b.id, b.part, b.lat, meshBelly(b, legS, q), b.mat);
  await ctx.step('Ягодичные мышцы');
  const byL = Object.fromEntries(legM.map(b => [b.part || b.id, b])), gl = glutes(byL, legB);
  put('m-glut-med', null, null, gl.med); put('m-glut-max', null, null, gl.max);
  const qt = 'Поддерживающие связки надколенника', qtL = 'Retinacula patellae';
  const PO = { K: 16, step: 0.5, p: 3, amp: 0.022 }, ret = (pts, w, n) => strap(pts, w, [0.09, 0.08, 0.07, 0.06, 0.04], { ...PO, n, clamp: true, m: 0.42, flat: true });
  put('m-rectus-fem', qt, qtL, merge([ret([[6.1, 53.2, 4.1], [6.5, 52.2, 4.3], [6.9, 49.9, 4.1], [7.2, 47.6, 3.4], [7.7, 44.8, 2.7]], [0.5, 1.1, 1.2, 0.95, 0.2], [-0.5, 0, 1]), ret([[11.9, 53.4, 4.0], [11.5, 52.3, 4.4], [11.1, 50.1, 4.2], [11.0, 47.8, 3.4], [10.8, 45.2, 2.8]], [0.5, 1.1, 1.2, 0.95, 0.2], [0.5, 0, 1])]), 'tendon');
  await ctx.step('Мышцы плеча и предплечья');
  const armAxis = table([[82, [34.2, -0.2]], [86.3, [33.2, -0.3]], [96, [30.8, -0.9]], [104, [28.9, -1.6]], [110.9, [26.6, -2.4]], [122.6, [23.1, -2.2]], [130, [21.4, -2.1]], [137.4, [19.6, -2]], [142, [16.4, -2]]]);
  const armEnv = polarEnv(armAxis, 83, 143, 1, 48), armB = armBones(), armM = armMuscles(), armS = [...armB, vesselSolid([[17.3, 134.9, -0.95], [18.5, 131, -1.1], [20, 126.2, -1.05], [23, 117.2, -0.55], [25.2, 111.9, -0.05], [25.95, 109.6, -0.05]], 0.46), vesselSolid(P.radialA, 0.3), vesselSolid(P.ulnarA, 0.3)];
  const dl = deltoid(armB); for (const [part, lat, g] of dl) put('m-deltoid', part, lat, g);
  const armIn = carveEnv(armEnv, armAxis, dl.map(d => d[2]), 124.5, 142); pack(armM, armIn); for (const b of armM) put(b.id, b.part, b.lat, meshBelly(b, armS, q), b.mat);
  put('m-biceps', 'Сухожилие и апоневроз', 'Tendo et aponeurosis bicipitis', merge([
    strap([[26.3, 114.0, 0.1], [26.8, 111.6, 0.25], [27.5, 109.2, 0.1], [28.1, 107.4, -0.55], [28.4, 105.8, -1.3]], [0.62, 0.42, 0.34, 0.32, 0.26], [0.24, 0.22, 0.18, 0.16, 0.1], { n: [0, 0, 1], K: 12, step: 0.6, clamp: true, m: 0.4 }),
    strap([[26.4, 113.4, 0.45], [25.7, 111.7, 0.95], [24.95, 109.6, 1.0], [24.45, 107.7, 0.2], [24.6, 106.0, -1.0]], [0.18, 0.5, 0.85, 1.1, 1.15], [0.03, 0.05, 0.04, 0.03, 0.02], { ten: t => 1 - 0.92 * smooth(0.22, 0.8, t), n: [[0, 0, 1], [-0.1, 0, 1], [-0.35, 0, 1], [-0.7, 0, 0.7], [-1, 0, 0.1]], K: 14, step: 0.55, p: 4, clamp: true, m: 0.36, flat: true, amp: 0.02 })]), 'tendon');
  await ctx.step('Мышцы кисти и стопы');
  const h = handParts(), T = 'tendon';
  for (const [part, lat, g] of h.mus) put('m-hand', part, lat, g);
  put('m-hand', 'Ладонный апоневроз', 'Aponeurosis palmaris', merge(h.palm), T);
  put('m-forearm-flex', 'Сухожилия сгибателей пальцев', 'Tendines musculorum flexorum digitorum', merge(h.flex), T);
  put('m-forearm-ext', 'Сухожилия разгибателей пальцев', 'Tendines musculorum extensorum digitorum', merge(h.ext), T);
  put('m-forearm-flex', 'Удерживатель сгибателей', 'Retinaculum flexorum manus', band(armEnv, armAxis, [[85.0, -66], [84.9, -28], [84.9, 25], [85.2, 64]], 0.62, RW, 0.05), T);
  put('m-forearm-ext', 'Удерживатель разгибателей', 'Retinaculum extensorum manus', band(armEnv, armAxis, [[88.4, 104], [87.9, 140], [87.3, 185], [86.9, 230], [86.6, 258]], 0.6, RW, 0.05), T);
  const f = footParts(); for (const [part, lat, g] of f.mus) put('m-foot', part, lat, g);
  put('m-foot', 'Подошвенный апоневроз', 'Aponeurosis plantaris', f.apo, T);
  put('m-tib-ant', null, null, f.ta, T); put('m-tib-ant', 'Длинный разгибатель пальцев', 'Musculus extensor digitorum longus', f.edl, T); put('m-tib-ant', 'Длинный разгибатель большого пальца', 'Musculus extensor hallucis longus', f.ehl, T);
  put('m-tib-ant', 'Удерживатели разгибателей', 'Retinacula musculorum extensorum pedis', merge([
    strap([[6.95, 13.9, -1.05], [7.5, 13.75, 0.1], [8.6, 13.6, 0.72], [9.9, 13.6, 0.82], [11.1, 13.7, 0.38], [11.8, 14.0, -1.4]], t => 0.4 + 0.45 * Math.sin(Math.PI * t) ** 0.6, 0.045, { n: [[-0.95, 0, 0.3], [-0.6, 0, 0.8], [0, 0, 1], [0.15, 0, 1], [0.75, 0, 0.65], [1, 0, 0.1]], flat: true, K: 14, p: 5, J: 20, amp: 0.02 }),   // верхний
    strap([[6.2, 7.8, -0.9], [6.7, 7.75, 0.6], [7.6, 7.6, 1.7], [8.9, 7.45, 2.4], [10.2, 7.1, 2.55], [11.4, 6.1, 2.0], [12.0, 4.8, 0.4]], t => 0.3 + 0.22 * Math.sin(Math.PI * t), 0.045, { n: [[-1, 0, 0.2], [-0.8, 0.3, 0.6], [-0.4, 0.5, 0.8], [0, 0.6, 0.8], [0.25, 0.7, 0.7], [0.7, 0.6, 0.45], [1, 0.3, 0.2]], flat: true, K: 14, p: 5, J: 24, amp: 0.02 })]), T);   // нижний
  put('m-fibularis', 'Длинная малоберцовая мышца', 'Musculus fibularis longus', f.fl, T); put('m-fibularis', 'Короткая малоберцовая мышца', 'Musculus fibularis brevis', f.fb, T);
  put('m-soleus', 'Задняя большеберцовая мышца', 'Musculus tibialis posterior', f.tp, T); put('m-soleus', 'Длинный сгибатель пальцев', 'Musculus flexor digitorum longus', f.fdl, T); put('m-soleus', 'Длинный сгибатель большого пальца', 'Musculus flexor hallucis longus', f.fhl, T);
}
