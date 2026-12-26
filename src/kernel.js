// Ядро процедурной анатомии: векторы, шум, SDF, surface nets, трубки, запекание AO.
// Единицы: сантиметры. +X = левая сторона тела, +Y = вверх, +Z = вперёд (к зрителю).
import * as THREE from 'three';

// ───────────────────────── векторы и скаляры ─────────────────────────
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Зеркально отражает точку/массив точек относительно срединной плоскости. */
export const flipX = p => (Array.isArray(p[0]) ? p.map(flipX) : [-p[0], ...p.slice(1)]);

export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Табличная кусочно-гладкая функция: table([[x0,v0],[x1,v1],…]) → x ⇒ v (монотонный кубический сплайн). v может быть массивом. */
export function table(rows) {
  const xs = rows.map(r => r[0]);
  const asc = xs[xs.length - 1] > xs[0];
  const R = asc ? rows : rows.slice().reverse();
  const X = R.map(r => r[0]);
  const vec = Array.isArray(R[0][1]);
  const chans = vec ? R[0][1].length : 1;
  const Y = [], M = [];
  for (let c = 0; c < chans; c++) {
    const y = R.map(r => (vec ? r[1][c] : r[1])), n = y.length, d = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (X[i + 1] - X[i]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
    Y.push(y); M.push(m);
  }
  const N = X.length;
  const ev = (x, c, i) => {
    const h = X[i + 1] - X[i], t = (x - X[i]) / h, t2 = t * t, t3 = t2 * t, y = Y[c], m = M[c];
    return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * h * m[i + 1];
  };
  return x => {
    let i = 0;
    if (x <= X[0]) return vec ? Y.map(y => y[0]) : Y[0][0];
    if (x >= X[N - 1]) return vec ? Y.map(y => y[N - 1]) : Y[0][N - 1];
    while (i < N - 2 && x > X[i + 1]) i++;
    if (!vec) return ev(x, 0, i);
    const o = new Array(chans); for (let c = 0; c < chans; c++) o[c] = ev(x, c, i); return o;
  };
}

// ───────────────────────── шум ─────────────────────────
const P = new Uint8Array(512);
{ const r = rng(1337), p = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
const gr = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); };
const fd = t => t * t * t * (t * (t * 6 - 15) + 10);
/** Градиентный 3D-шум ≈[-1,1]. per, perY — необязательные целые периоды по x/z и по y (для тайлинга). */
export function noise(x, y, z, per = 256, perY = per) {
  const X0 = Math.floor(x), Y0 = Math.floor(y), Z0 = Math.floor(z);
  x -= X0; y -= Y0; z -= Z0;
  const w = (v, p = per) => ((v % p) + p) % p & 255;
  const X = w(X0), X1 = w(X0 + 1), Y = w(Y0, perY), Y1 = w(Y0 + 1, perY), Z = w(Z0), Z1 = w(Z0 + 1);
  const u = fd(x), v = fd(y), t = fd(z);
  const g = (a, b, c, dx, dy, dz) => gr(P[P[P[a] + b] + c], dx, dy, dz);
  const l = (a, b, k) => a + (b - a) * k;
  return l(l(l(g(X, Y, Z, x, y, z), g(X1, Y, Z, x - 1, y, z), u), l(g(X, Y1, Z, x, y - 1, z), g(X1, Y1, Z, x - 1, y - 1, z), u), v),
           l(l(g(X, Y, Z1, x, y, z - 1), g(X1, Y, Z1, x - 1, y, z - 1), u), l(g(X, Y1, Z1, x, y - 1, z - 1), g(X1, Y1, Z1, x - 1, y - 1, z - 1), u), v), t);
}
export function fbm(x, y, z, oct = 4, gain = 0.5, lac = 2) { let s = 0, a = 1, n = 0; for (let i = 0; i < oct; i++) { s += a * noise(x, y, z); n += a; a *= gain; x = x * lac + 17.1; y = y * lac + 5.7; z = z * lac + 9.3; } return s / n; }
/** Гребневой шум 0..1: 1 на тонких извилистых линиях. */
export const ridge = (x, y, z) => 1 - Math.abs(noise(x, y, z)) * 2;
/** Ячеистый шум: [F1, F2] — расстояния до двух ближайших центров ячеек. F2-F1 ≈ 0 на границах ячеек. */
export function worley(x, y, z, per = 0) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let a = 9, b = 9;
  const w = per ? v => ((v % per) + per) % per : v => v & 255;
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) {
    const h = P[P[P[w(X + i) & 255] + (w(Y + j) & 255)] + (w(Z + k) & 255)];
    const dx = X + i + P[h] / 255 - x, dy = Y + j + P[h + 91] / 255 - y, dz = Z + k + P[h + 173] / 255 - z, d = dx * dx + dy * dy + dz * dz;
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return [Math.sqrt(a), Math.sqrt(b)];
}

// ───────────────────────── кривые ─────────────────────────
/** Catmull-Rom (центростремительный): точки → n+1 равномерно распределённых по длине точек [x,y,z]. */
export function spline(pts, n = 32, closed = false) {
  if (pts.length === 2 && !closed) return Array.from({ length: n + 1 }, (_, i) => lerp3(pts[0], pts[1], i / n));
  const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])), closed, 'centripetal');
  c.arcLengthDivisions = Math.max(64, n * 4);
  return c.getSpacedPoints(n).map(v => [v.x, v.y, v.z]);
}
export const pathLength = p => { let s = 0; for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]); return s; };
/** Точка на ломаной по нормированному параметру t. */
export function at(path, t) { const f = clamp(t) * (path.length - 1), i = Math.min(path.length - 2, Math.floor(f)); return lerp3(path[i], path[i + 1], f - i); }
/** Параллельный перенос базиса вдоль пути. hint — желаемое направление нормали в начале. → [{t,n,b}] */
export function frames(path, hint) {
  const N = path.length, T = path.map((_, i) => norm(sub(path[Math.min(N - 1, i + 1)], path[Math.max(0, i - 1)])));
  let n = hint ? hint.slice() : Math.abs(T[0][1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  const out = [];
  for (let i = 0; i < N; i++) { const d = dot(n, T[i]); n = sub(n, mul(T[i], d)); if (len(n) < 1e-5) n = cross(T[i], [T[i][1], T[i][2], T[i][0]]); n = norm(n); out.push({ t: T[i], n, b: cross(T[i], n) }); }
  return out;
}

// ───────────────────────── SDF: примитивы (x,y,z) ⇒ расстояние, <0 внутри ─────────────────────────
export const smin = (a, b, k) => { if (k <= 0) return a < b ? a : b; const h = Math.max(k - Math.abs(a - b), 0) / k; return (a < b ? a : b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);

/** Матрица поворота из углов Эйлера в градусах (порядок XYZ). */
export function rotM(deg) { const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...deg.map(d => d * Math.PI / 180))).elements; return [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]; }
const toLocal = (c, rot) => { if (!rot) return null; const m = rotM(rot); return m; };

export const sphere = (c, r) => (x, y, z) => Math.sqrt((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) - r;
/** Эллипсоид: центр, полуоси, поворот [°,°,°]. */
export function ellipsoid(c, r, rot) {
  const m = toLocal(c, rot), [a, b, d] = r, a2 = a * a, b2 = b * b, d2 = d * d, mn = Math.min(a, b, d);
  return (x, y, z) => {
    x -= c[0]; y -= c[1]; z -= c[2];
    if (m) { const X = m[0] * x + m[3] * y + m[6] * z, Y = m[1] * x + m[4] * y + m[7] * z; z = m[2] * x + m[5] * y + m[8] * z; x = X; y = Y; }
    const k0 = Math.sqrt(x * x / a2 + y * y / b2 + z * z / d2), k1 = Math.sqrt(x * x / (a2 * a2) + y * y / (b2 * b2) + z * z / (d2 * d2));
    return k1 < 1e-9 ? -mn : k0 * (k0 - 1) / k1;
  };
}
/** Скруглённый параллелепипед: центр, полуразмеры, радиус скругления, поворот. */
export function box(c, h, r = 0.2, rot) {
  const m = toLocal(c, rot), hx = h[0] - r, hy = h[1] - r, hz = h[2] - r;
  return (x, y, z) => {
    x -= c[0]; y -= c[1]; z -= c[2];
    if (m) { const X = m[0] * x + m[3] * y + m[6] * z, Y = m[1] * x + m[4] * y + m[7] * z; z = m[2] * x + m[5] * y + m[8] * z; x = X; y = Y; }
    const qx = Math.abs(x) - hx, qy = Math.abs(y) - hy, qz = Math.abs(z) - hz;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
  };
}
/** Капсула/усечённый конус со скруглёнными концами. */
export function capsule(a, b, ra, rb = ra) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], L = bx * bx + by * by + bz * bz || 1e-9;
  return (x, y, z) => { x -= a[0]; y -= a[1]; z -= a[2]; const h = clamp((x * bx + y * by + z * bz) / L); return Math.hypot(x - bx * h, y - by * h, z - bz * h) - (ra + (rb - ra) * h); };
}
/** Тор: центр, нормаль, большой и малый радиусы. */
export function torus(c, axis, R, r) { const n = norm(axis); return (x, y, z) => { x -= c[0]; y -= c[1]; z -= c[2]; const h = x * n[0] + y * n[1] + z * n[2], q = Math.sqrt(Math.max(0, x * x + y * y + z * z - h * h)) - R; return Math.hypot(q, h) - r; }; }
/** Полупространство: внутри там, где dot(p,n) < d. */
export const halfspace = (n, d) => { const l = len(n); return (x, y, z) => (x * n[0] + y * n[1] + z * n[2]) / l - d; };
/** Полупространство через точку p, «внутри» — против направления n. */
export const below = (p, n) => { const m = norm(n), d = dot(m, p); return (x, y, z) => x * m[0] + y * m[1] + z * m[2] - d; };

/**
 * Протяжка эллиптического сечения вдоль гладкого пути — основной инструмент для мышц, рёбер, костей, сосудов.
 * pts: контрольные точки; radii: число | [side,normal] | массив таких значений по точкам пути (интерполируется) | t⇒значение.
 * o.n: направление нормали («толщины») сечения: вектор | массив векторов по контрольным точкам | t⇒вектор. o.seg: число сегментов. o.sq: показатель «квадратности» сечения (2 = эллипс).
 */
export function sweep(pts, radii, o = {}) {
  const N = o.seg ?? Math.max(8, Math.min(48, pts.length * 6)), path = o.raw ? pts : spline(pts, N), M = path.length;
  const ctl = v => { if (typeof v === 'function') return v; if (Array.isArray(v) && v.some(Array.isArray)) v = v.map(q => (Array.isArray(q) ? q : [q, q])); if (!Array.isArray(v) || (v.length === 2 && !Array.isArray(v[0]) && !o.list)) return () => v; if (v.length === 1) return () => v[0]; const k = v.length - 1; const vec = Array.isArray(v[0]); return t => { const f = t * k, i = Math.min(k - 1, Math.floor(f)), u = f - i, s = u * u * (3 - 2 * u); return vec ? v[i].map((q, c) => mix(q, v[i + 1][c], s)) : mix(v[i], v[i + 1], s); }; };
  const rf = ctl(radii), A = new Float64Array(M), B = new Float64Array(M);
  for (let i = 0; i < M; i++) { const r = rf(i / (M - 1)); A[i] = Array.isArray(r) ? r[0] : r; B[i] = Array.isArray(r) ? r[1] : r; }
  let fr;
  if (o.n) {
    const nf = typeof o.n === 'function' ? o.n : Array.isArray(o.n[0]) ? (() => { const k = o.n.length - 1; return t => { const f = t * k, i = Math.min(k - 1, Math.floor(f)); return lerp3(o.n[i], o.n[i + 1], f - i); }; })() : () => o.n;
    fr = path.map((_, i) => { const t = norm(sub(path[Math.min(M - 1, i + 1)], path[Math.max(0, i - 1)])); let n = nf(i / (M - 1)); n = norm(sub(n, mul(t, dot(n, t)))); return { t, n, b: cross(t, n) }; });
  } else fr = frames(path);
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; let R = 0;
  for (let i = 0; i < M; i++) { R = Math.max(R, A[i], B[i]); for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], path[i][c]); mx[c] = Math.max(mx[c], path[i][c]); } }
  const D = new Float64Array(M * 3), E = new Float64Array(M);
  for (let i = 0; i < M - 1; i++) { const d = sub(path[i + 1], path[i]); D.set(d, i * 3); E[i] = dot(d, d) || 1e-9; }
  const round = !o.sq && A.every((v, i) => Math.abs(v - B[i]) < 1e-6), sq = o.sq || 2, far = (o.far ?? 3) + R;
  const f = (x, y, z) => {
    // быстрая отсечка по габаритам
    const qx = Math.max(mn[0] - x, x - mx[0], 0), qy = Math.max(mn[1] - y, y - mx[1], 0), qz = Math.max(mn[2] - z, z - mx[2], 0), q = Math.sqrt(qx * qx + qy * qy + qz * qz);
    if (q > far) return q - R;
    let best = 1e18, bi = 0, bh = 0;
    for (let i = 0; i < M - 1; i++) {
      const p = path[i], px = x - p[0], py = y - p[1], pz = z - p[2], dx = D[i * 3], dy = D[i * 3 + 1], dz = D[i * 3 + 2];
      let h = (px * dx + py * dy + pz * dz) / E[i]; h = h < 0 ? 0 : h > 1 ? 1 : h;
      const ex = px - dx * h, ey = py - dy * h, ez = pz - dz * h, d = ex * ex + ey * ey + ez * ez;
      if (d < best) { best = d; bi = i; bh = h; }
    }
    const a = A[bi] + (A[bi + 1] - A[bi]) * bh, b = B[bi] + (B[bi + 1] - B[bi]) * bh;
    if (round) return Math.sqrt(best) - a;
    const p = path[bi], ex = x - p[0] - D[bi * 3] * bh, ey = y - p[1] - D[bi * 3 + 1] * bh, ez = z - p[2] - D[bi * 3 + 2] * bh;
    const f0 = fr[bi], f1 = fr[bi + 1], nx = f0.n[0] + (f1.n[0] - f0.n[0]) * bh, ny = f0.n[1] + (f1.n[1] - f0.n[1]) * bh, nz = f0.n[2] + (f1.n[2] - f0.n[2]) * bh;
    const sx = f0.b[0] + (f1.b[0] - f0.b[0]) * bh, sy = f0.b[1] + (f1.b[1] - f0.b[1]) * bh, sz = f0.b[2] + (f1.b[2] - f0.b[2]) * bh;
    const v = ex * nx + ey * ny + ez * nz, u = ex * sx + ey * sy + ez * sz, w2 = Math.max(0, best - u * u - v * v), m = Math.min(a, b);
    if (sq !== 2) { const e = (Math.abs(u / a) ** sq + Math.abs(v / b) ** sq) ** (1 / sq); const l = Math.sqrt(best) || 1e-9; const d = e < 1e-6 ? -m : (e - 1) * Math.min(l / e, 1e9); return Math.max(d, w2 > 0 ? Math.sqrt(w2) - m : -1e9); }
    const k0 = Math.sqrt(u * u / (a * a) + v * v / (b * b) + w2 / (m * m)), k1 = Math.sqrt(u * u / (a ** 4) + v * v / (b ** 4) + w2 / (m ** 4));
    return k1 < 1e-9 ? -m : k0 * (k0 - 1) / k1;
  };
  f.path = path; f.bounds = [mn[0] - R, mn[1] - R, mn[2] - R, mx[0] + R, mx[1] + R, mx[2] + R];
  /** Координаты точки относительно пути: {t 0..1, u, v} — удобно для ориентации волокон. */
  f.param = (x, y, z) => { let best = 1e18, r = 0; for (let i = 0; i < M - 1; i++) { const p = path[i], px = x - p[0], py = y - p[1], pz = z - p[2]; const h = clamp((px * D[i * 3] + py * D[i * 3 + 1] + pz * D[i * 3 + 2]) / E[i]); const d = (px - D[i * 3] * h) ** 2 + (py - D[i * 3 + 1] * h) ** 2 + (pz - D[i * 3 + 2] * h) ** 2; if (d < best) { best = d; r = i + h; } } const i = Math.min(M - 2, Math.floor(r)), g = fr[i], e = sub([x, y, z], lerp3(path[i], path[i + 1], r - i)); return { t: r / (M - 1), u: dot(e, g.b), v: dot(e, g.n) }; };
  return f;
}

/**
 * Пластина по 2D-контуру: лопатка, крыло подвздошной кости, грудина, створки клапанов.
 * poly: [[u,v]…]; fr: {o:[x,y,z], u:[…], v:[…]} (n = u×v); thick: число | (u,v)⇒толщина; o.bend: (u,v)⇒смещение вдоль n; o.round — скругление края.
 */
export function plate(poly, fr, thick, o = {}) {
  const U = norm(fr.u), V = norm(sub(fr.v, mul(U, dot(fr.v, U)))), W = cross(U, V), O = fr.o, N = poly.length, k = o.round ?? 0.25, tf = typeof thick === 'function' ? thick : () => thick, bend = o.bend;
  return (x, y, z) => {
    x -= O[0]; y -= O[1]; z -= O[2];
    const u = x * U[0] + y * U[1] + z * U[2], v = x * V[0] + y * V[1] + z * V[2]; let w = x * W[0] + y * W[1] + z * W[2];
    let d = 1e18, s = 1;
    for (let i = 0, j = N - 1; i < N; j = i++) {
      const a = poly[i], b = poly[j], ex = b[0] - a[0], ey = b[1] - a[1], wx = u - a[0], wy = v - a[1], h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey)), bx = wx - ex * h, by = wy - ey * h;
      d = Math.min(d, bx * bx + by * by);
      const c1 = v >= a[1], c2 = v < b[1], c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    const d2 = s * Math.sqrt(d); if (bend) w -= bend(u, v);
    return smax(d2, Math.abs(w) - tf(u, v) * 0.5, k);
  };
}

// ───────────────────────── SDF: операции ─────────────────────────
/** Гладкое объединение: union(k, f1, f2, …). */
export function union(k, ...fs) { fs = fs.flat(); return (x, y, z) => { let d = fs[0](x, y, z); for (let i = 1; i < fs.length; i++) d = smin(d, fs[i](x, y, z), k); return d; }; }
/** Гладкое вычитание: subtract(k, база, вычитаемое…). */
export function subtract(k, a, ...bs) { bs = bs.flat(); return (x, y, z) => { let d = a(x, y, z); for (const b of bs) d = smax(d, -b(x, y, z), k); return d; }; }
export function intersect(k, ...fs) { fs = fs.flat(); return (x, y, z) => { let d = fs[0](x, y, z); for (let i = 1; i < fs.length; i++) d = smax(d, fs[i](x, y, z), k); return d; }; }
export const offset = (f, r) => (x, y, z) => f(x, y, z) - r;
/** Оболочка толщиной t внутрь от поверхности f. */
export const shell = (f, t) => (x, y, z) => { const d = f(x, y, z); return Math.max(d, -d - t); };
/** Добавить рельеф: g(x,y,z) > 0 — наружу (см). */
export const displace = (f, g, range = 1) => (x, y, z) => { const d = f(x, y, z); return Math.abs(d) > range ? d : d - g(x, y, z); };
export const mirror = f => (x, y, z) => f(Math.abs(x), y, z);
export const mirrored = f => (x, y, z) => f(-x, y, z);
/** Деформация пространства: w(x,y,z) ⇒ [x,y,z] в координатах исходной формы. */
export const warp = (f, w) => (x, y, z) => { const p = w(x, y, z); return f(p[0], p[1], p[2]); };
/** Перенос/поворот/масштаб формы: o = {pos, rot:[°], scale}. */
export function place(f, o) {
  const p = o.pos || [0, 0, 0], s = o.scale || 1, m = o.rot ? rotM(o.rot) : null;
  return (x, y, z) => { x = (x - p[0]) / s; y = (y - p[1]) / s; z = (z - p[2]) / s; if (m) { const X = m[0] * x + m[3] * y + m[6] * z, Y = m[1] * x + m[4] * y + m[7] * z; z = m[2] * x + m[5] * y + m[8] * z; x = X; y = Y; } return f(x, y, z) * s; };
}
/** Консервативная отсечка дорогой формы f вне шара (c, R). Применять к каждому элементу больших объединений. */
export const bounded = (f, c, R, margin = 2) => (x, y, z) => { const d = Math.sqrt((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) - R; return d > margin ? d : f(x, y, z); };

export function gradient(f, x, y, z, e = 0.05) {
  const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
  const gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d, l = Math.hypot(gx, gy, gz) || 1; return [gx / l, gy / l, gz / l, l / (4 * e)];
}
/** Проекция точки на изоповерхность f = off. */
export function project(f, p, off = 0, it = 6) { let [x, y, z] = p; for (let i = 0; i < it; i++) { const d = f(x, y, z) - off; const g = gradient(f, x, y, z); const s = clamp(d / Math.max(0.3, g[3]), -2, 2); x -= g[0] * s; y -= g[1] * s; z -= g[2] * s; if (Math.abs(d) < 1e-3) break; } return [x, y, z]; }
/** Проецирует путь на поверхность f (коронарные сосуды, борозды, поверхностные вены). */
export const drape = (f, pts, off = 0, n = 48) => spline(pts, n).map(p => project(f, p, off));

// ───────────────────────── цвет ─────────────────────────
const _c = new THREE.Color();
/** '#rrggbb' → линейный [r,g,b]. */
export const hex = h => { _c.set(h); return [_c.r, _c.g, _c.b]; };
export const mixC = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

// ───────────────────────── скульптинг SDF → BufferGeometry ─────────────────────────
/**
 * sculpt(f, {bounds:[x0,y0,z0,x1,y1,z1], cell, …}) → BufferGeometry {position, normal, color, uv?}
 *  cell    — размер ячейки, см (детализация). Держите ≤ ~60k вершин на структуру тела, ≤ ~150k на крупную деталь разреза.
 *  color   — (x,y,z,nx,ny,nz) ⇒ [r,g,b] линейный множитель/цвет вершины (по умолчанию белый)
 *  bump    — (x,y,z) ⇒ высота рельефа (см), влияет только на нормали
 *  ao      — {r: радиус см, k: сила 0..1} | false; запекается в цвет вершин
 *  aoSdf   — SDF окружения для AO (по умолчанию сама форма f)
 *  aoTint  — [r,g,b] показатели степени AO по каналам (мясо: [1,1.35,1.35], кость: [1,1.1,1.3])
 *  cavity  — 0..1 затемнение вогнутостей/осветление гребней (для костей 0.3–0.6)
 *  uv      — (x,y,z,nx,ny,nz) ⇒ [u,v] в см: v вдоль волокна, u поперёк (для мышц)
 *  morph   — (x,y,z,nx,ny,nz) ⇒ [dx,dy,dz] смещение вершины для анимации (morph target)
 *  lip     — оценка константы Липшица (увеличьте до 2–3, если появляются дыры)
 *  smooth  — число проходов сглаживания сетки (0–3)
 */
export function sculpt(f, o) {
  const h = o.cell, pad = o.pad ?? 2, B = 6, lip = o.lip ?? 1.7;
  const x0 = o.bounds[0] - pad * h, y0 = o.bounds[1] - pad * h, z0 = o.bounds[2] - pad * h;
  const nx = Math.ceil((o.bounds[3] + pad * h - x0) / h) + 1, ny = Math.ceil((o.bounds[4] + pad * h - y0) / h) + 1, nz = Math.ceil((o.bounds[5] + pad * h - z0) / h) + 1;
  const total = nx * ny * nz; if (total > 4.5e7) throw new Error(`sculpt: слишком плотная сетка ${nx}×${ny}×${nz}; увеличьте cell`);
  const V = new Float32Array(total).fill(1e3), S = nx * ny, active = [], rad = h * (B * 0.5 + 1) * 1.7321;
  const at3 = (i, j, k) => i + j * nx + k * S;
  for (let kb = 0; kb < nz; kb += B) for (let jb = 0; jb < ny; jb += B) for (let ib = 0; ib < nx; ib += B) {
    const d = f(x0 + (ib + B / 2) * h, y0 + (jb + B / 2) * h, z0 + (kb + B / 2) * h);
    const ie = Math.min(nx, ib + B), je = Math.min(ny, jb + B), ke = Math.min(nz, kb + B);
    if (Math.abs(d) > rad * lip) { if (d < 0) for (let k = kb; k < ke; k++) for (let j = jb; j < je; j++) V.fill(-1e3, at3(ib, j, k), at3(ie, j, k)); continue; }
    active.push(ib, jb, kb);
    for (let k = kb; k < ke; k++) for (let j = jb; j < je; j++) { let q = at3(ib, j, k); for (let i = ib; i < ie; i++, q++) { const v = f(x0 + i * h, y0 + j * h, z0 + k * h); V[q] = v === 0 ? 1e-6 : v; } }
  }
  // граница сетки — снаружи, чтобы поверхность была замкнутой
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { if (k === 0 || k === nz - 1 || j === 0 || j === ny - 1) { for (let i = 0; i < nx; i++) { const q = at3(i, j, k); if (V[q] < 0) V[q] = 1e-3; } } else { let q = at3(0, j, k); if (V[q] < 0) V[q] = 1e-3; q = at3(nx - 1, j, k); if (V[q] < 0) V[q] = 1e-3; } }
  const map = new Map(), pos = [], cells = [];
  const co = [0, 1, nx, nx + 1, S, S + 1, S + nx, S + nx + 1];
  const eA = [0, 0, 0, 1, 1, 2, 2, 3, 4, 4, 5, 6], eB = [1, 2, 4, 3, 5, 3, 6, 7, 5, 6, 7, 7];
  const cx = [0, 1, 0, 1, 0, 1, 0, 1], cy = [0, 0, 1, 1, 0, 0, 1, 1], cz = [0, 0, 0, 0, 1, 1, 1, 1];
  for (let a = 0; a < active.length; a += 3) {
    const ib = active[a], jb = active[a + 1], kb = active[a + 2];
    for (let k = kb; k < Math.min(nz - 1, kb + B); k++) for (let j = jb; j < Math.min(ny - 1, jb + B); j++) for (let i = ib; i < Math.min(nx - 1, ib + B); i++) {
      const q = at3(i, j, k); let m = 0; for (let c = 0; c < 8; c++) if (V[q + co[c]] < 0) m |= 1 << c;
      if (m === 0 || m === 255) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (let e = 0; e < 12; e++) { const A = eA[e], C = eB[e]; if (((m >> A) & 1) === ((m >> C) & 1)) continue; const va = V[q + co[A]], vb = V[q + co[C]]; let t = va / (va - vb); if (!(t > 0.02)) t = 0.02; else if (t > 0.98) t = 0.98; sx += cx[A] + (cx[C] - cx[A]) * t; sy += cy[A] + (cy[C] - cy[A]) * t; sz += cz[A] + (cz[C] - cz[A]) * t; n++; }
      map.set(q, pos.length / 3); cells.push(i, j, k, q);
      pos.push(x0 + (i + sx / n) * h, y0 + (j + sy / n) * h, z0 + (k + sz / n) * h);
    }
  }
  const idx = [];
  const quad = (a, b, c, d, flip) => { if (a === undefined || b === undefined || c === undefined || d === undefined) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let c = 0; c < cells.length; c += 4) {
    const i = cells[c], j = cells[c + 1], k = cells[c + 2], q = cells[c + 3], v0 = V[q] < 0;
    if (j > 0 && k > 0 && v0 !== V[q + 1] < 0) quad(map.get(q), map.get(q - nx), map.get(q - nx - S), map.get(q - S), !v0);
    if (i > 0 && k > 0 && v0 !== V[q + nx] < 0) quad(map.get(q), map.get(q - S), map.get(q - S - 1), map.get(q - 1), !v0);
    if (i > 0 && j > 0 && v0 !== V[q + S] < 0) quad(map.get(q), map.get(q - 1), map.get(q - 1 - nx), map.get(q - nx), !v0);
  }
  const n = pos.length / 3; if (!n) { console.warn('sculpt: пустая поверхность', o.name || ''); }
  let Pp = new Float32Array(pos); const I = n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
  for (let s = 0; s < (o.smooth ?? 1); s++) { const A = new Float32Array(n * 3), C = new Float32Array(n); for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3]; for (let c = 0; c < 3; c++) { A[a * 3 + c] += Pp[b * 3 + c]; A[b * 3 + c] += Pp[a * 3 + c]; } C[a]++; C[b]++; } for (let v = 0; v < n; v++) for (let c = 0; c < 3; c++) Pp[v * 3 + c] = mix(Pp[v * 3 + c], A[v * 3 + c] / C[v], 0.6); }
  const g = new THREE.BufferGeometry(), Nn = new Float32Array(n * 3), Cc = new Float32Array(n * 3), Uv = o.uv ? new Float32Array(n * 2) : null, Mo = o.morph ? new Float32Array(n * 3) : null;
  const e = h * 0.5, ao = o.ao === false ? null : { r: 3, k: 0.7, ...(o.ao || {}) }, fa = o.aoSdf || f, tint = o.aoTint || [1, 1.2, 1.25];
  for (let v = 0; v < n; v++) {
    let x = Pp[v * 3], y = Pp[v * 3 + 1], z = Pp[v * 3 + 2], gr;
    for (let it = 0; it < 2; it++) { const d = f(x, y, z); gr = gradient(f, x, y, z, e); const s = clamp(d / Math.max(0.35, gr[3]), -h * 0.6, h * 0.6); x -= gr[0] * s; y -= gr[1] * s; z -= gr[2] * s; }
    gr = gradient(f, x, y, z, e); let a = gr[0], b = gr[1], c = gr[2];
    if (o.bump) { const q = h * 0.35, b0 = o.bump(x, y, z), bx = (o.bump(x + q, y, z) - b0) / q, by = (o.bump(x, y + q, z) - b0) / q, bz = (o.bump(x, y, z + q) - b0) / q, dn = bx * a + by * b + bz * c; a -= bx - dn * a; b -= by - dn * b; c -= bz - dn * c; const l = Math.hypot(a, b, c) || 1; a /= l; b /= l; c /= l; }
    Pp[v * 3] = x; Pp[v * 3 + 1] = y; Pp[v * 3 + 2] = z; Nn[v * 3] = a; Nn[v * 3 + 1] = b; Nn[v * 3 + 2] = c;
    let occ = 1; if (ao) { let s = 0, w = 1, W = 0; for (let i = 1; i <= 5; i++) { const t = ao.r * i / 5; s += w * clamp((t - fa(x + gr[0] * t, y + gr[1] * t, z + gr[2] * t)) / t); W += w; w *= 0.8; } occ = 1 - ao.k * clamp(s / W * 1.15); }
    if (o.cavity) { const q = h * 1.5, l = (f(x + q, y, z) + f(x - q, y, z) + f(x, y + q, z) + f(x, y - q, z) + f(x, y, z + q) + f(x, y, z - q) - 6 * f(x, y, z)) / q; occ *= clamp(1 + l * o.cavity * 0.6, 0.45, 1.18); }
    const col = o.color ? o.color(x, y, z, a, b, c) : [1, 1, 1];
    Cc[v * 3] = col[0] * Math.pow(occ, tint[0]); Cc[v * 3 + 1] = col[1] * Math.pow(occ, tint[1]); Cc[v * 3 + 2] = col[2] * Math.pow(occ, tint[2]);
    if (Uv) { const q = o.uv(x, y, z, a, b, c); Uv[v * 2] = q[0]; Uv[v * 2 + 1] = q[1]; }
    if (Mo) { const q = o.morph(x, y, z, a, b, c); Mo[v * 3] = q[0]; Mo[v * 3 + 1] = q[1]; Mo[v * 3 + 2] = q[2]; }
  }
  g.setAttribute('position', new THREE.BufferAttribute(Pp, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); g.setAttribute('color', new THREE.BufferAttribute(Cc, 3));
  if (Uv) g.setAttribute('uv', new THREE.BufferAttribute(Uv, 2));
  if (Mo) { g.morphAttributes.position = [new THREE.BufferAttribute(Mo, 3)]; g.morphTargetsRelative = true; }
  g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
}

// ───────────────────────── трубки и меши ─────────────────────────
/**
 * Трубка вдоль пути с переменным радиусом и скруглёнными торцами. uv: u — по окружности (см), v — вдоль (см от начала).
 * r: число | массив по контрольным точкам | t⇒радиус. o: {seg, radial, raw, open (без торцов), wobble (0..1 неровность), color:(t,p)⇒rgb}
 */
export function tube(pts, r, o = {}) {
  const L = pathLength(pts), seg = o.seg ?? clamp(Math.round(L / (o.step ?? 0.6)), 6, 240), path = o.raw ? pts : spline(pts, seg, o.closed), M = path.length, R = o.radial ?? 10, fr = frames(path);
  const rf = typeof r === 'function' ? r : Array.isArray(r) ? t => { const k = r.length - 1, f = t * k, i = Math.min(k - 1, Math.floor(f)), u = f - i; return mix(r[i], r[i + 1], u * u * (3 - 2 * u)); } : () => r;
  const rings = []; let acc = 0;
  for (let i = 0; i < M; i++) { if (i) acc += dist(path[i - 1], path[i]); rings.push({ p: path[i], f: fr[i], r: rf(i / (M - 1)), v: acc, t: i / (M - 1), k: 0 }); }
  if (!o.open && !o.closed) { const cap = (g, s) => [0.5, 0.866, 1].map(k => { const c = Math.sqrt(1 - k * k); return { ...g, p: add(g.p, mul(g.f.t, s * g.r * k * 0.8)), r: g.r * c, v: g.v + s * g.r * k, k: s * k }; }); rings.unshift(...cap(rings[0], -1).reverse()); rings.push(...cap(rings[rings.length - 1], 1)); }
  const N = rings.length, pos = new Float32Array(N * (R + 1) * 3), nor = new Float32Array(pos.length), uv = new Float32Array(N * (R + 1) * 2), col = new Float32Array(pos.length), idx = [];
  for (let i = 0; i < N; i++) {
    const g = rings[i], prev = rings[Math.max(0, i - 1)], next = rings[Math.min(N - 1, i + 1)], sl = g.k ? 0 : (next.r - prev.r) / (dist(prev.p, next.p) || 1), c0 = o.color ? o.color(g.t, g.p) : [1, 1, 1];
    for (let j = 0; j <= R; j++) {
      const a = j / R * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), q = (i * (R + 1) + j) * 3; let d = [0, 1, 2].map(c => g.f.n[c] * ca + g.f.b[c] * sa);
      let rr = g.r; if (o.wobble) rr *= 1 + o.wobble * noise(g.p[0] * 0.8 + d[0], g.p[1] * 0.8 + d[1], g.p[2] * 0.8 + d[2]);
      const n = norm(add(mul(d, Math.sqrt(1 - g.k * g.k)), mul(g.f.t, g.k - sl)));
      for (let c = 0; c < 3; c++) { pos[q + c] = g.p[c] + d[c] * rr; nor[q + c] = n[c]; col[q + c] = c0[c]; }
      uv[(i * (R + 1) + j) * 2] = j / R * Math.PI * 2 * Math.max(0.05, rf(0.5)); uv[(i * (R + 1) + j) * 2 + 1] = g.v;
      if (i && j) { const A = i * (R + 1) + j, Bq = A - 1, C = A - R - 1, D = C - 1; idx.push(D, C, A, D, A, Bq); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.userData.path = path; return g;
}
/** Дерево трубок: [[pts, r, opts?], …] → одна геометрия. */
export const tubes = (list, o = {}) => merge(list.map(([p, r, q]) => tube(p, r, { ...o, ...q })));

/** Дополняет геометрию three.js (LatheGeometry, ExtrudeGeometry, …) атрибутами color/normal/uv. */
export function prep(g, color) { if (!g.attributes.normal) g.computeVertexNormals(); const n = g.attributes.position.count; if (!g.attributes.color) { const c = new Float32Array(n * 3).fill(1); if (color) for (let i = 0; i < n; i++) c.set(color, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); } if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); return g; }
/** Склейка геометрий (position/normal/color/uv + morph, если есть у всех). */
export function merge(list) {
  list = list.filter(Boolean).map(g => prep(g)); if (list.length === 1) return list[0];
  let n = 0, m = 0; for (const g of list) { n += g.attributes.position.count; m += g.index ? g.index.count : g.attributes.position.count; }
  const out = new THREE.BufferGeometry(), A = { position: 3, normal: 3, color: 3, uv: 2 }, I = n > 65535 ? new Uint32Array(m) : new Uint16Array(m);
  for (const k in A) { const a = new Float32Array(n * A[k]); let q = 0; for (const g of list) { const s = g.attributes[k]; if (s.array.length === s.count * A[k]) a.set(s.array, q); else for (let i = 0; i < s.count; i++) for (let c = 0; c < A[k]; c++) a[q + i * A[k] + c] = s.getComponent(i, c); q += s.count * A[k]; } out.setAttribute(k, new THREE.BufferAttribute(a, A[k])); }
  const nm = Math.max(...list.map(g => g.morphAttributes.position?.length || 0));
  if (nm) { out.morphAttributes.position = []; out.morphTargetsRelative = true; for (let m = 0; m < nm; m++) { const a = new Float32Array(n * 3); let q = 0; for (const g of list) { const s = g.morphAttributes.position?.[m]; if (s) a.set(s.array, q); q += g.attributes.position.count * 3; } out.morphAttributes.position.push(new THREE.BufferAttribute(a, 3)); } }
  let q = 0, b = 0; for (const g of list) { const c = g.attributes.position.count; if (g.index) for (let i = 0; i < g.index.count; i++) I[q++] = g.index.array[i] + b; else for (let i = 0; i < c; i++) I[q++] = i + b; b += c; }
  out.setIndex(new THREE.BufferAttribute(I, 1)); return out;
}
/** Зеркальная копия геометрии (вторая сторона тела) с исправленным порядком вершин. */
export function mirrorGeom(g) {
  const o = g.clone(); for (const a of [o.attributes.position, o.attributes.normal, ...(o.morphAttributes.position || [])]) for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
  if (!o.index) o.setIndex(Array.from({ length: o.attributes.position.count }, (_, i) => i)); const I = o.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } return o;
}
/** Разрезает геометрию на части по классификатору (x,y,z)⇒ключ центра треугольника: доли мозга, кости черепа. → {ключ: геометрия} */
export function split(g, classify) {
  const p = g.attributes.position, I = g.index.array, by = {};
  for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2]; const k = classify((p.getX(a) + p.getX(b) + p.getX(c)) / 3, (p.getY(a) + p.getY(b) + p.getY(c)) / 3, (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3); if (k == null) continue; (by[k] ||= []).push(a, b, c); }
  const out = {};
  for (const k in by) { const re = new Map(), ix = by[k].map(v => { if (!re.has(v)) re.set(v, re.size); return re.get(v); }); const o = new THREE.BufferGeometry(); const take = a => { const s = a.itemSize, r = new Float32Array(re.size * s); for (const [v, i] of re) for (let c = 0; c < s; c++) r[i * s + c] = a.array[v * s + c]; return new THREE.BufferAttribute(r, s); }; for (const n in g.attributes) o.setAttribute(n, take(g.attributes[n])); if (g.morphAttributes.position) { o.morphAttributes.position = [take(g.morphAttributes.position[0])]; o.morphTargetsRelative = true; } o.setIndex(ix); out[k] = o; }
  return out;
}
/** Деформация вершин: fn(x,y,z)⇒[x,y,z]; нормали пересчитываются. */
export function deform(g, fn) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const q = fn(p.getX(i), p.getY(i), p.getZ(i)); p.setXYZ(i, q[0], q[1], q[2]); } g.computeVertexNormals(); return g; }
/** Morph target для готовой геометрии: fn(x,y,z)⇒[dx,dy,dz]. */
export function morph(g, fn) { const p = g.attributes.position, a = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) a.set(fn(p.getX(i), p.getY(i), p.getZ(i)), i * 3); g.morphAttributes.position = [new THREE.BufferAttribute(a, 3)]; g.morphTargetsRelative = true; return g; }
/** Запекает AO от внешнего SDF в цвет вершин любой геометрии. */
export function bakeAO(g, f, r = 2, k = 0.7, tint = [1, 1.25, 1.25]) { prep(g); const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color; for (let i = 0; i < p.count; i++) { let s = 0; for (let j = 1; j <= 4; j++) { const t = r * j / 4; s += clamp((t - f(p.getX(i) + n.getX(i) * t, p.getY(i) + n.getY(i) * t, p.getZ(i) + n.getZ(i) * t)) / t) / 4; } const o = 1 - k * clamp(s); c.setXYZ(i, c.getX(i) * o ** tint[0], c.getY(i) * o ** tint[1], c.getZ(i) * o ** tint[2]); } return g; }
/** Габариты геометрии [x0,y0,z0,x1,y1,z1]. */
export const boundsOf = g => { g.computeBoundingBox(); const b = g.boundingBox; return [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]; };
export { THREE };
