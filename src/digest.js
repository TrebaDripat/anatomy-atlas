// Пищеварительная система: общий организм (build) и разрез желудка (buildDetail).
import { THREE, clamp, mix, smooth, add, sub, mul, dot, cross, len, norm, lerp3, dist, flipX, rng, table, noise, fbm, worley, spline, pathLength, at, frames, smin, smax, ellipsoid, capsule, sweep, union, subtract, offset, gradient, project, hex, mixC, sculpt, tube, tubes, merge, split, mirrorGeom, morph } from './kernel.js';
import { PATHS, ORGANS, abdomenSDF, abdomenTab, bodySDF, diaphragmY, breathe } from './landmarks.js';

// ═════════════════════════ общие помощники ═════════════════════════
const BREATH = { wave: 'breath', morph: true };
const V3 = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
const hash1 = (i, k = 0) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
const pal = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, hex(v)]));

/** Готовит равномерный путь с кривизной и базисом. hint(t) — направление «вперёд» сечения; без него — параллельный перенос. */
function pathFrames(pts, step, hint, raw) {
  const path = raw ? pts : spline(pts, Math.max(4, Math.round(pathLength(spline(pts, 200)) / step))), M = path.length, ds = pathLength(path) / (M - 1);
  let fr;
  if (typeof hint === 'function') fr = path.map((p, i) => { const t = norm(sub(path[Math.min(M - 1, i + 1)], path[Math.max(0, i - 1)])); let n = hint(i / (M - 1), p); n = norm(sub(n, mul(t, dot(n, t)))); return { t, n, b: cross(t, n) }; });
  else fr = frames(path, hint);
  let K = path.map((_, i) => { const a = fr[Math.max(0, i - 1)].t, b = fr[Math.min(M - 1, i + 1)].t; return mul(sub(b, a), 1 / (2 * ds)); });
  for (let q = 0; q < 2; q++) K = K.map((k, i) => mul(add(add(K[Math.max(0, i - 1)], k), K[Math.min(M - 1, i + 1)]), 1 / 3));
  return { path, fr, K, ds, M, L: ds * (M - 1) };
}
/**
 * Кишечная трубка: сетка колец с произвольным радиусом r(i, θ, s) и цветом. P — результат pathFrames; диапазон колец i0..i1.
 * Возвращает замкнутую геометрию (торцы закрыты: 'round' — купол, 'flat' — диск). grid — готовая таблица радиусов.
 */
function gutMesh(P, R, grid, color, o = {}) {
  const i0 = o.i0 ?? 0, i1 = o.i1 ?? P.M - 1, n = i1 - i0 + 1, pos = [], col = [], idx = [], mor = o.shift ? [] : null, th = Array.from({ length: R }, (_, j) => [Math.cos(j / R * 2 * Math.PI), Math.sin(j / R * 2 * Math.PI)]);
  const ring = (i, along, k, mix2) => { const { path, fr } = P, p = path[i], f = fr[i]; for (let j = 0; j < R; j++) { const r = grid[i * R + j] * k, [c, s] = th[j]; pos.push(p[0] + (f.n[0] * c + f.b[0] * s) * r + f.t[0] * along, p[1] + (f.n[1] * c + f.b[1] * s) * r + f.t[1] * along, p[2] + (f.n[2] * c + f.b[2] * s) * r + f.t[2] * along); if (mor) { const q = o.shift[i * R + j] * k; mor.push((f.n[0] * c + f.b[0] * s) * q, (f.n[1] * c + f.b[1] * s) * q, (f.n[2] * c + f.b[2] * s) * q); } } };
  const rows = []; const caps = [o.cap0 || 'flat', o.cap1 || 'flat'], mean = i => { let s = 0; for (let j = 0; j < R; j++) s += grid[i * R + j]; return s / R; };
  if (caps[0] === 'round') for (const a of [0.96, 0.8, 0.55, 0.28]) { rows.push([i0, -mean(i0) * a * (o.capK || 0.9), Math.sqrt(1 - a * a)]); }
  for (let i = i0; i <= i1; i++) rows.push([i, 0, 1]);
  if (caps[1] === 'round') for (const a of [0.28, 0.55, 0.8, 0.96]) rows.push([i1, mean(i1) * a * (o.capK || 0.9), Math.sqrt(1 - a * a)]);
  for (const [i, a, k] of rows) ring(i, a, k);
  const N = rows.length;
  for (let q = 1; q < N; q++) for (let j = 0; j < R; j++) { const a = q * R + j, b = q * R + (j + 1) % R, c = a - R, d = b - R; idx.push(c, d, b, c, b, a); }
  const pole = (q, sgn) => { const m = [0, 0, 0]; for (let j = 0; j < R; j++) for (let c = 0; c < 3; c++) m[c] += pos[(q * R + j) * 3 + c] / R; const f = P.fr[rows[q][0]], rr = rows[q][2] < 0.9 ? mean(rows[q][0]) * 0.03 * sgn : 0; const v = pos.length / 3; pos.push(m[0] + f.t[0] * rr, m[1] + f.t[1] * rr, m[2] + f.t[2] * rr); if (mor) mor.push(0, 0, 0); for (let j = 0; j < R; j++) sgn < 0 ? idx.push(v, q * R + (j + 1) % R, q * R + j) : idx.push(v, q * R + j, q * R + (j + 1) % R); };
  pole(0, -1); pole(N - 1, 1);
  const g = new THREE.BufferGeometry(), nv = pos.length / 3; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setIndex(new THREE.BufferAttribute(nv > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1)); g.computeVertexNormals();
  const N3 = g.attributes.normal.array, gp = (i, j) => { const f = P.fr[i], r = grid[i * R + j], [c, s] = th[j], p = P.path[i]; return [p[0] + (f.n[0] * c + f.b[0] * s) * r, p[1] + (f.n[1] * c + f.b[1] * s) * r, p[2] + (f.n[2] * c + f.b[2] * s) * r]; };
  for (const [i, k] of [[i0, 0], [i1, 1]]) if (caps[k] === 'flat' && i > 0 && i < P.M - 1) { const q = k ? N - 1 : 0; for (let j = 0; j < R; j++) { const a = sub(gp(i + 1, j), gp(i - 1, j)), b = sub(gp(i, (j + 1) % R), gp(i, (j + R - 1) % R)), m = norm(cross(b, a)); N3.set(m, (q * R + j) * 3); } }
  for (let q = 0; q < N; q++) for (let j = 0; j < R; j++) { const v = q * R + j, [i] = rows[q], c = color(i, j, V3(pos, v), V3(N3, v)); col.push(c[0], c[1], c[2]); }
  for (const q of [0, N - 1]) col.push(col[q * R * 3], col[q * R * 3 + 1], col[q * R * 3 + 2]);
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nv * 2), 2));
  if (mor) { g.morphAttributes.position = [new THREE.BufferAttribute(new Float32Array(mor), 3)]; g.morphTargetsRelative = true; }
  return g;
}
/** Не даёт кольцам пересекаться на внутренней стороне изгиба: радиус ограничен центром кривизны. */
function bendLimit(P, R, grid, k = 0.8) {
  for (let i = 0; i < P.M; i++) { const K = P.K[i], f = P.fr[i], kn = dot(K, f.n), kb = dot(K, f.b); for (let j = 0; j < R; j++) { const a = j / R * 2 * Math.PI, c = kn * Math.cos(a) + kb * Math.sin(a); if (c > 0.02) grid[i * R + j] = smin(grid[i * R + j], k / c, 0.25); } }
}
/** Сглаживание таблицы радиусов (кольцевое × продольное). */
function blurGrid(grid, M, R, n = 1) { for (let q = 0; q < n; q++) { const s = grid.slice(); for (let i = 0; i < M; i++) for (let j = 0; j < R; j++) { const a = Math.max(0, i - 1) * R, b = Math.min(M - 1, i + 1) * R, c = i * R, l = (j + R - 1) % R, r = (j + 1) % R; grid[c + j] = (s[c + j] * 4 + (s[a + j] + s[b + j] + s[c + l] + s[c + r]) * 2 + s[a + l] + s[a + r] + s[b + l] + s[b + r]) / 16; } } }
/** Простое AO: выборки поля вдоль нормали. */
const aoAt = (f, p, n, r, k) => { let s = 0; for (let i = 1; i <= 3; i++) { const t = r * i / 3; s += clamp((t - f(p[0] + n[0] * t, p[1] + n[1] * t, p[2] + n[2] * t)) / t) / 3; } return 1 - k * clamp(s); };
const shade = (c, o) => [c[0] * o, c[1] * o ** 1.25, c[2] * o ** 1.25];
/** Сальниковый отросток / жировая долька: уплощённый лепесток с 2–4 округлыми дольками. p — основание, d — направление, o — наружная нормаль, L — длина, r — полуширина. */
function fatLobe(p, d, L, r, seed, o) {
  const n0 = o ? norm(sub(o, mul(d, dot(o, d)))) : norm(cross(d, [0.3, 0.2, 1])), sd = cross(d, n0), bend = (hash1(seed, 4) - 0.5) * 0.5, P = pathFrames([p, add(add(p, mul(d, L * 0.5)), mul(sd, bend * L * 0.35)), add(add(add(p, mul(d, L)), mul(n0, -L * 0.18)), mul(sd, bend * L))], L / 7, n0), R = 12, g = new Float32Array(P.M * R), k0 = 1.5 + 2 * hash1(seed, 1);
  for (let i = 0; i < P.M; i++) { const t = i / (P.M - 1), q = P.path[i], pr = 0.3 + 0.85 * Math.sin(Math.PI * clamp(0.02 + t * 0.66)) ** 0.9; for (let j = 0; j < R; j++) { const a = j / R * 2 * Math.PI, w = Math.abs(Math.sin(a)), lob = 0.62 + 0.46 * Math.abs(Math.sin(Math.PI * (t * k0 + (Math.sin(a) > 0 ? 0.25 : 0) + hash1(seed, 2)))) ** 0.6; g[i * R + j] = r * pr * mix(0.4, lob * 1.12, w ** 1.6) * (1 + 0.16 * noise(q[0] * 1.6 + Math.cos(a), q[1] * 1.6 + Math.sin(a), q[2] * 1.6 + seed)); } }
  blurGrid(g, P.M, R, 1);
  const a = hex('#F0D9A8'), b = hex('#D8A766'), c = hex('#D99A7C'); return gutMesh(P, R, g, (i, j, q, n) => mixC(mixC(b, a, clamp(0.3 + 0.55 * i / P.M + 0.4 * noise(q[0] * 2.2, q[1] * 2.2, q[2] * 2.2 + seed))), c, 0.35 * smooth(0.35, 0, i / P.M)), { cap0: 'round', cap1: 'round' });
}
/**
 * Поле вокруг оси: как sweep, но за один проход даёт расстояние и координаты (t вдоль оси, u — вдоль b, v — вдоль n).
 * f(x,y,z) ⇒ d; после вызова действительны f.t, f.u, f.v.
 */
function axisField(path, rad, nrm) {
  const M = path.length, A = new Float64Array(M), B = new Float64Array(M), Q = new Float64Array(M * 13);
  for (let i = 0; i < M; i++) { const r = rad(i / (M - 1)); A[i] = r[0]; B[i] = r[1]; const t = norm(sub(path[Math.min(M - 1, i + 1)], path[Math.max(0, i - 1)])), n0 = nrm(i / (M - 1)), n = norm(sub(n0, mul(t, dot(n0, t)))), b = cross(t, n), e = i < M - 1 ? sub(path[i + 1], path[i]) : [0, 0, 0]; Q.set([...path[i], ...e, dot(e, e) || 1e-9, ...n, ...b], i * 13); }
  // группы по 6 звеньев с охватывающими шарами + старт с последнего найденного звена: в 3–4 раза меньше проверок
  const GR = []; for (let i = 0; i < M - 1; i += 6) { const e = Math.min(M - 1, i + 6), c = lerp3(path[i], path[e], 0.5); let r = 0; for (let k = i; k <= e; k++) r = Math.max(r, dist(c, path[k])); GR.push([i, e, c[0], c[1], c[2], r + 1e-6]); }
  let last = 0; const f = (x, y, z) => {
    let best = 1e18, bi = 0, bh = 0, rb = 1e9;
    for (let g = -1; g < GR.length; g++) { let i = last, e = last + 1; if (g >= 0) { const G = GR[g], X = x - G[2], Y = y - G[3], Z = z - G[4], R = rb + G[5]; if (X * X + Y * Y + Z * Z > R * R) continue; i = G[0]; e = G[1]; } for (let q = i * 13; i < e; i++, q += 13) { const px = x - Q[q], py = y - Q[q + 1], pz = z - Q[q + 2], dx = Q[q + 3], dy = Q[q + 4], dz = Q[q + 5]; let h = (px * dx + py * dy + pz * dz) / Q[q + 6]; h = h < 0 ? 0 : h > 1 ? 1 : h; const ex = px - dx * h, ey = py - dy * h, ez = pz - dz * h, d = ex * ex + ey * ey + ez * ez; if (d < best) { best = d; bi = i; bh = h; } } rb = Math.sqrt(best); } last = bi;
    const q = bi * 13, w = q + 13, a = A[bi] + (A[bi + 1] - A[bi]) * bh, b = B[bi] + (B[bi + 1] - B[bi]) * bh, ex = x - Q[q] - Q[q + 3] * bh, ey = y - Q[q + 1] - Q[q + 4] * bh, ez = z - Q[q + 2] - Q[q + 5] * bh, g = 1 - bh;
    const v = ex * (Q[q + 7] * g + Q[w + 7] * bh) + ey * (Q[q + 8] * g + Q[w + 8] * bh) + ez * (Q[q + 9] * g + Q[w + 9] * bh), u = ex * (Q[q + 10] * g + Q[w + 10] * bh) + ey * (Q[q + 11] * g + Q[w + 11] * bh) + ez * (Q[q + 12] * g + Q[w + 12] * bh);
    f.t = (bi + bh) / (M - 1); f.u = u; f.v = v; f.a = a; f.b = b;
    const w2 = Math.max(0, best - u * u - v * v), m = Math.min(a, b), a2 = a * a, b2 = b * b, m2 = m * m, k0 = Math.sqrt(u * u / a2 + v * v / b2 + w2 / m2), k1 = Math.sqrt(u * u / (a2 * a2) + v * v / (b2 * b2) + w2 / (m2 * m2));
    return k1 < 1e-9 ? -m : k0 * (k0 - 1) / k1;
  };
  f.path = path; f.frame = t => { const F = clamp(t) * (M - 1), i = Math.min(M - 2, Math.floor(F)), h = F - i, q = i * 13, w = q + 13, L = o => [0, 1, 2].map(c => mix(Q[q + o + c], Q[w + o + c], h)); return { p: L(0), n: norm(L(7)), b: norm(L(10)), t: norm([Q[q + 3], Q[q + 4], Q[q + 5]]), a: mix(A[i], A[i + 1], h), c: mix(B[i], B[i + 1], h) }; };
  return f;
}
const radTab = rows => t => { const F = t * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(F)), u = F - i, s = u * u * (3 - 2 * u); return [mix(rows[i][0], rows[i + 1][0], s), mix(rows[i][1], rows[i + 1][1], s)]; };

// ═════════════════════════ форма органов брюшной полости ═════════════════════════
const COLON_PTS = [[-7.6, 99.6, 3.1], [-8.3, 101.3, 2.0], [-9.2, 104.0, 0.7], [-9.7, 108.4, -0.5], [-9.5, 111.4, 0.8], [-7.4, 110.6, 3.8], [-3.2, 108.6, 5.2], [2.0, 108.5, 5.4], [6.8, 111.0, 4.6], [9.9, 115.6, 0.9], [10.4, 116.6, -2.0], [10.4, 112.0, -2.4], [9.8, 106.2, -1.4], [9.0, 102.6, 0.8], [7.7, 100.2, 2.7], [6.1, 98.6, 3.7], [4.3, 97.7, 3.6], [2.7, 98.3, 2.4], [1.2, 99.2, 0.9], [-0.7, 98.5, -0.3], [-1.1, 96.7, -1.9], [-0.5, 94.9, -4.2], [0, 92.6, -5.6], [0, 90.2, -5.7], [0, 87.9, -4.8], [0, 86.7, -4.1], [0, 85.6, -3.95], [0, 84.75, -4.25]];
/** Все SDF и осевые поля органов живота (дешёвые, для примыкания соседей). */
export function bellyShapes() {
  const O = ORGANS, cp = spline(COLON_PTS, 220), cum = [0]; for (let i = 1; i < cp.length; i++) cum.push(cum[i - 1] + dist(cp[i - 1], cp[i]));
  const near = q => { let b = 1e9, r = 0; cp.forEach((p, i) => { const d = dist(p, q); if (d < b) { b = d; r = i; } }); return r / (cp.length - 1); };
  const mark = { asc: near([-8.7, 102.6, 1.3]), hep: near([-9.45, 111.6, 1.2]), spl: near([10.4, 116.8, -1.4]), sig: near([8.6, 101.6, 1.5]), rec: near([-0.3, 94.0, -4.9]), anal: near([0, 87.0, -4.3]), mid: near([0, 108.4, 5.4]), amp: near([0, 89.6, -5.7]), end: 1, val: near([-8.8, 100.0, 2.0]) };
  const colonR = table([[0, 2.0], [mark.asc * 0.45, 2.5], [mark.asc, 2.5], [mix(mark.asc, mark.hep, 0.35), 2.2], [mark.hep, 2.05], [mix(mark.hep, mark.mid, 0.4), 2.1], [mark.mid, 2.05], [mark.spl - 0.05, 1.85], [mark.spl + 0.02, 1.7], [mark.sig - 0.03, 1.6], [mark.sig + 0.08, 1.6], [mark.rec - 0.02, 1.5], [mix(mark.rec, mark.amp, 0.6), 1.95], [mark.amp, 2.0], [mix(mark.amp, mark.anal, 0.6), 1.62], [mark.anal, 1.2], [mix(mark.anal, 1, 0.5), 0.98], [1, 0.92]]);
  const colon = sweep(cp, t => colonR(t), { raw: true, seg: 220 });
  // желудок: ось, полуширина (во фронтальной плоскости) и полутолщина
  const sp = [[6.7, 123.95, -2.7], [6.9, 121.2, -0.7], [6.6, 117.8, 2.3], [5.4, 114.9, 4.0], [3.0, 113.1, 4.4], [0.7, 113.2, 3.9], [-0.8, 113.8, 3.4], [-1.9, 114.2, 3.0]], sr = [[2.95, 2.45], [3.5, 2.8], [3.4, 2.5], [2.9, 2.15], [2.3, 1.9], [1.75, 1.6], [1.18, 1.1], [0.86, 0.84]];
  const stBody = axisField(spline(sp, 26), radTab(sr), () => [0, 0.35, 1]), stCard = sweep([[2.62, 121.8, -1.52], [3.3, 121.1, -1.2], [4.9, 120.1, -0.8]], [[0.8, 0.72], [1.0, 0.9], [1.5, 1.3]], { seg: 8 });
  const stomach0 = (x, y, z) => { const b = stBody(x, y, z); return b > 4 ? b : smin(b, stCard(x, y, z), 0.7); };
  const duodPts = O.duodenum.path.slice(); duodPts[7] = [3.3, 110.6, 2.0];
  const duod = sweep(duodPts, [1.0, 1.3, 1.25, 1.25, 1.22, 1.2, 1.15, 1.1], { seg: 48 });
  const panc = sweep(O.pancreas.path.map((p, i) => i === 2 ? [0.6, 113.2, 1.7] : p), [[2.15, 1.0], [2.1, 1.05], [1.15, 0.85], [1.3, 0.85], [0.95, 0.75]], { n: [0.15, 0.1, 1], seg: 26 });
  const kidL = ellipsoid(O.kidneyL.c, O.kidneyL.r), kidR = ellipsoid(O.kidneyR.c, O.kidneyR.r);
  const piece = (a, b, st = 4) => { const i0 = Math.max(0, Math.round(a * 220)), i1 = Math.min(220, Math.round(b * 220)), q = []; for (let i = i0; i < i1; i += st) q.push(cp[i]); q.push(cp[i1]); return sweep(q, t => colonR(mix(i0, i1, t) / 220), { raw: true }); };
  const colAsc = piece(0, mark.hep - 0.03), colHep = piece(mark.hep - 0.06, mark.hep + 0.07, 3), colTr = piece(mark.hep + 0.02, mark.spl - 0.01), colSpl = piece(mark.spl - 0.09, mark.spl + 0.06, 3), colDesc = piece(mark.spl, mark.sig + 0.02), colSig = piece(mark.sig, mark.rec + 0.02, 3), colRec = piece(mark.rec, 1, 3);
  // подвздошно-поясничная мышца в подвздошной ямке (зеркально с двух сторон): кишка лежит на ней, а не в ней
  const psoas = sweep([[2.9, 113.6, -3.9], [3.3, 109.4, -2.9], [3.8, 104.8, -2.6], [4.9, 100.6, -1.8], [6.7, 97.4, 1.2], [8.5, 95.0, 4.0], [9.6, 92.8, 4.0]], [[1.25, 1.1], [1.65, 1.5], [1.7, 1.6], [1.55, 1.42], [1.3, 1.1], [1.15, 0.9], [1.1, 0.85]], { n: t => norm([0.25, 0.15 + 0.3 * smooth(0.35, 0.6, t), 1]), seg: 18 }), iliacus = sweep([[10.7, 103.6, -2.4], [9.5, 100.6, -2.0], [8.9, 98.4, -0.4], [9.1, 96.6, 2.2], [9.7, 95.0, 4.3], [10.5, 91.9, 3.3]], [[2.8, 0.35], [2.8, 0.5], [2.4, 0.6], [1.9, 0.6], [1.2, 0.55], [0.7, 0.45]], { n: [-0.6, 0.3, 0.8], seg: 15 });
  const iliac = (x, y, z) => { if (y > 115) return 9; x = Math.abs(x); return Math.min(psoas(x, y, z), y < 107 ? iliacus(x, y, z) : 9); };
  return { iliac, piece, colAsc, colHep, colTr, colSpl, colDesc, colSig, colRec, cp, mark, colonR, colon, stBody, stCard, stomach0, duodPts, duod, panc, kidL, kidR };
}

// ───────── толстая кишка
function buildColon(ctx, S) {
  const C = pal({ base: '#C79C88', deep: '#9E5F50', hi: '#DDB9A4', ten: '#EAD7C2', caec: '#BF917E', rect: '#B87B6C', anal: '#A8584E' }), { mark: m } = S;
  const P = pathFrames(COLON_PTS, 0.19, (t, p) => t < m.hep ? [0.25, 0, 1] : t < m.spl ? norm([0, mix(0.25, -0.75, smooth(m.hep, m.hep + 0.12, t) * (1 - smooth(m.spl - 0.1, m.spl, t))), 1]) : t < m.sig ? [-0.3, 0, 1] : norm([-0.3 * (1 - smooth(m.sig, m.rec, t)), mix(0, 0.9, smooth(m.sig, m.sig + 0.06, t)) * (1 - smooth(m.rec - 0.06, m.rec, t)), 1])), R = 48, M = P.M;
  const grid = new Float32Array(M * R), ten = new Float32Array(M * R), cre = new Float32Array(M * R);
  let wS = 0; for (let i = 0; i < M; i++) {
    const t = i / (M - 1), s = i * P.ds, R0 = S.colonR(t), ha = 1 - smooth(m.rec - 0.035, m.rec + 0.01, t), sg = smooth(m.sig - 0.05, m.sig + 0.05, t), Lh = mix(2.7, 2.1, sg); wS += P.ds / Lh;
    for (let j = 0; j < R; j++) {
      const a = j / R * 3, k = Math.floor(a + 1e-6), f = a - k, dT = Math.min(f, 1 - f) * R0 * 2.094, arch = Math.pow(Math.sin(Math.PI * clamp(f, 0.001, 0.999)), 0.5);
      const w = wS + 0.45 * noise(s * 0.23, k * 7.3 + 0.5, 1.7) + k * 0.37, wi = Math.floor(w), x = w - wi, bul = Math.pow(clamp(4 * x * (1 - x)), 0.42), dep = mix(0.6, 1, hash1(x < 0.5 ? wi : wi + 1, k));
      const sub2 = 0.1 * Math.pow(Math.abs(Math.sin(Math.PI * w * 2.0 + k)), 0.5) * (hash1(wi, k + 9) > 0.45 ? 1 : 0);   // вторичные неполные складки
      const amp = mix(0.40, 0.27, sg), bump = 0.04 * noise(P.path[i][0] * 0.9 + Math.cos(a * 2.09) * 2, s * 0.8, Math.sin(a * 2.09) * 2 + 5);
      const h = R0 * (0.81 + amp * arch * (1 - dep * (1 - bul) - sub2 * 0.5) + bump), smoothTube = R0 * (0.985 + 0.02 * noise(s * 0.7, a, 3)) + (t > m.anal ? 0.05 * Math.cos(j / R * Math.PI * 16) : 0);
      const band = smooth(0.38, 0.22, dT) * ha; ten[i * R + j] = band; cre[i * R + j] = ha * arch * dep * (1 - bul);
      const pinchT = 0.03 * Math.sin(s * 5.2 + k) * band;
      grid[i * R + j] = mix(smoothTube, Math.max(h, R0 * mix(0.81, 0.885, smooth(0.62, 0.2, dT))) + 0.025 * band * R0 + pinchT, ha);
      // поперечные складки прямой кишки (plicae transversales) — мягкие перехваты
      if (t > m.rec && t < m.anal) for (const [q, th, d] of [[mix(m.rec, m.anal, 0.2), 0.6, 0.2], [mix(m.rec, m.anal, 0.48), 3.7, 0.26], [mix(m.rec, m.anal, 0.74), 0.4, 0.16]]) grid[i * R + j] -= d * Math.exp(-(((t - q) * P.L / 0.75) ** 2)) * (0.5 + 0.5 * Math.cos(j / R * 2 * Math.PI - th));
    }
  }
  bendLimit(P, R, grid, 0.86);
  // уступить желудку, стенке живота
  for (let i = 0; i < M; i++) { const t = i / (M - 1), f = P.fr[i], p = P.path[i]; for (let j = 0; j < R; j++) { const c = Math.cos(j / R * 2 * Math.PI), s = Math.sin(j / R * 2 * Math.PI), d = add(mul(f.n, c), mul(f.b, s)); let r = grid[i * R + j]; for (let q = 0; q < 2; q++) { const x = p[0] + d[0] * r, y = p[1] + d[1] * r, z = p[2] + d[2] * r; let v = t < m.rec ? Math.max(abdomenSDF(x, y, z) + 0.12 - 1.2 * smooth(m.rec - 0.06, m.rec, t), y < 107 ? 0.06 - S.iliac(x, y, z) : -1) : -1; if (v > 0) r = Math.max(0.6, r - v); } grid[i * R + j] = r; } }
  const ao = (i, j) => { const lim = 1 - 0.42 * cre[i * R + j]; return lim; };
  const col = (i, j, p) => { const t = i / (M - 1), q = i * R + j, n1 = 0.5 + 0.5 * fbm(p[0] * 0.5, p[1] * 0.5, p[2] * 0.5, 2); let c = mixC(C.base, C.hi, n1 * 0.55); c = mixC(c, C.caec, (1 - smooth(m.asc - 0.02, m.asc + 0.03, t)) * 0.5); c = mixC(c, C.rect, smooth(m.rec - 0.05, m.rec + 0.03, t)); c = mixC(c, C.anal, smooth(m.anal - 0.02, m.anal + 0.01, t)); c = mixC(c, C.deep, clamp(cre[q] * 0.75)); c = mixC(c, C.ten, ten[q] * 0.85); return shade(c, ao(i, j)); };
  const I = t => Math.round(t * (M - 1)), parts = [['caecum', 0, m.asc, 'round', 'flat'], ['colon-asc', m.asc, m.hep], ['colon-trans', m.hep, m.spl], ['colon-desc', m.spl, m.sig], ['colon-sigm', m.sig, m.rec], ['rectum', m.rec, 1, 'flat', 'round']];
  const geo = {}; for (const [id, a, b, c0, c1] of parts) geo[id] = [gutMesh(P, R, grid, col, { i0: I(a), i1: I(b), cap0: c0, cap1: c1, capK: 0.95 })];
  // сальниковые отростки вдоль свободной и сальниковой лент
  const rr = rng(77), fat = { 'colon-asc': [], 'colon-trans': [], 'colon-desc': [], 'colon-sigm': [] };
  for (const [id, a, b] of parts) { if (!fat[id]) continue; for (const k of [0, 1, 2]) { if (id === 'colon-trans' && k === 1) continue; let s = I(a) + 6 + rr() * 8; while (s < I(b) - 6) { const i = Math.round(s), f = P.fr[i], sd = rr() > 0.5 ? 1 : -1, j = (Math.round(k / 3 * R) + sd * 3 + R) % R, th = j / R * 2 * Math.PI, d = norm(add(mul(f.n, Math.cos(th)), mul(f.b, Math.sin(th)))), r = grid[i * R + j], base = add(P.path[i], mul(d, r - 0.12)), side = add(mul(f.n, -Math.sin(th) * sd), mul(f.b, Math.cos(th) * sd)), dir = norm(add(add(mul(d, 0.3), mul(side, 0.7)), [0, -0.6, 0])), L = 0.8 + rr() * rr() * 1.5, tip = add(base, mul(dir, L)); if (abdomenSDF(...tip) < -0.25 && S.stomach0(...tip) > 0.25 && S.duod(...tip) > 0.2) fat[id].push(fatLobe(base, dir, L, 0.3 + L * 0.17, i, d)); s += (rr() > 0.6 ? 0.55 : 1.3 + rr() * 1.9) / P.ds; } } }
  S.colonP = P; S.colonGrid = grid; S.colonRn = R;
  const pinOf = t => { const i = I(t); let best = null, bz = -1e9; for (let j = 0; j < R; j++) { const f = P.fr[i], th = j / R * 2 * Math.PI, q = add(P.path[i], mul(add(mul(f.n, Math.cos(th)), mul(f.b, Math.sin(th))), grid[i * R + j])); if (q[2] > bz) { bz = q[2]; best = q; } } return best; };
  const pins = { caecum: m.asc * 0.5, 'colon-asc': mix(m.asc, m.hep, 0.45), 'colon-trans': m.mid, 'colon-desc': mix(m.spl, m.sig, 0.5), 'colon-sigm': mix(m.sig, m.rec, 0.3), rectum: m.amp };
  for (const [id] of parts) { ctx.add(id, morph(geo[id][0], breathe), { mat: 'colon', color: '#ffffff', ta: 0.55, tb: 0.16, anim: BREATH, pin: pinOf(pins[id]) }); if (fat[id]?.length) ctx.add(id, morph(merge(fat[id]), breathe), { mat: 'fat', color: '#ffffff', tex: null, cc: 0.4, anim: BREATH }); }
  // червеобразный отросток: от задневнутренней стенки слепой кишки, где сходятся ленты
  const ap = [[-6.9, 98.9, 2.0], [-6.0, 98.0, 2.1], [-5.3, 97.9, 2.7], [-4.8, 96.9, 3.0], [-5.0, 95.7, 2.6], [-4.4, 94.6, 2.5], [-3.6, 94.3, 3.1]], AP = pathFrames(ap, 0.13, [0, 0, 1]), AR = 16, ag = new Float32Array(AP.M * AR);
  for (let i = 0; i < AP.M; i++) for (let j = 0; j < AR; j++) { const t = i / (AP.M - 1), s = i * AP.ds; ag[i * AR + j] = mix(0.44, 0.33, smooth(0, 0.25, t)) * (1 + 0.07 * Math.sin(s * 3.1 + 1) + 0.05 * noise(s * 2, j / AR * 6.28, 4)) + 0.05 * smooth(0.8, 1, t); }
  const ca = hex('#CF8F7E'), cb = hex('#E2B4A2'); const ag0 = gutMesh(AP, AR, ag, (i, j, p) => mixC(ca, cb, 0.5 + 0.5 * noise(p[0] * 2, p[1] * 2, p[2] * 2)), { cap0: 'flat', cap1: 'round' });
  const meso = []; for (let i = 4; i < AP.M - 8; i += 4) { const p = AP.path[i], q = lerp3(p, [-5.4, 99.4, 1.2], 0.18 + 0.1 * hash1(i, 3)), d = norm(sub(q, p)); meso.push(fatLobe(add(p, mul(d, 0.25)), d, 0.5 + 0.3 * hash1(i, 5), 0.2, i)); }
  ctx.add('appendix', ag0, { mat: 'gut', color: '#ffffff', pin: add(at(AP.path, 0.55), [0, 0, 0.33]) }); ctx.add('appendix', merge(meso), { mat: 'fat', color: '#ffffff' });
}

// ───────── тонкая кишка
// ось петель (0.01 см): «дифференциальный рост» кишки на брыжейке (удлинение + отталкивание + изгибная жёсткость) в свободном объёме между ободочной кишкой, мышцами, сосудами и пузырём; тощая — вверху слева, подвздошная — в тазу и справа
const GUT_PATH = [320,11030,192,348,11098,199,401,11115,158,438,11100,98,463,11076,34,504,11071,-25,553,11066,-79,605,11054,-130,672,11047,-141,735,11046,-103,790,11045,-56,820,11036,9,835,11018,78,842,10981,140,844,10924,186,842,10854,203,836,10781,203,834,10709,189,837,10637,181,846,10565,185,847,10500,215,847,10449,267,858,10425,332,844,10460,394,818,10506,444,787,10559,483,742,10612,505,684,10647,529,622,10658,565,554,10660,593,487,10647,618,421,10621,635,356,10588,639,292,10553,637,231,10517,623,211,10470,578,239,10436,520,287,10427,466,349,10442,431,413,10458,399,472,10469,359,529,10477,313,578,10474,260,600,10453,194,609,10426,127,613,10402,58,619,10395,-14,633,10410,-84,648,10455,-139,655,10520,-171,663,10592,-170,664,10665,-167,654,10736,-159,644,10789,-111,639,10821,-45,633,10839,25,608,10839,93,569,10820,152,523,10784,195,471,10744,226,417,10699,246,354,10665,258,295,10629,281,232,10596,294,167,10564,297,110,10518,299,66,10462,287,52,10392,273,57,10321,256,92,10259,255,137,10204,272,184,10151,289,235,10106,317,284,10068,354,335,10038,396,394,10030,439,423,10033,505,439,10058,571,427,10114,613,399,10179,631,386,10251,634,405,10319,640,459,10366,630,521,10398,608,592,10396,595,646,10354,576,680,10302,537,697,10242,502,699,10184,459,661,10159,404,606,10160,357,545,10174,319,490,10214,296,443,10259,263,391,10306,242,351,10355,207,323,10391,150,295,10401,85,286,10358,31,304,10292,5,337,10229,-5,371,10168,16,404,10107,38,420,10039,61,426,9969,77,427,9898,93,416,9828,78,404,9757,67,380,9688,64,343,9627,53,288,9584,72,237,9547,108,198,9513,159,168,9489,221,147,9477,290,132,9481,361,121,9503,430,112,9543,490,95,9598,535,71,9659,565,43,9724,582,7,9787,589,-31,9850,591,-69,9912,590,-92,9981,594,-83,10052,601,-39,10109,608,29,10128,619,96,10102,623,152,10055,623,193,9995,622,218,9927,618,248,9861,605,277,9795,593,297,9727,579,314,9659,557,331,9595,527,349,9541,482,370,9494,429,386,9453,371,402,9417,309,411,9387,244,412,9368,174,398,9357,103,363,9356,39,315,9359,-15,255,9363,-56,188,9373,-85,120,9382,-110,49,9383,-126,-23,9380,-128,-96,9376,-119,-164,9372,-94,-227,9366,-59,-283,9362,-12,-326,9365,47,-354,9372,114,-372,9384,183,-385,9406,252,-399,9440,315,-418,9485,369,-446,9539,409,-473,9600,438,-491,9665,465,-487,9732,493,-456,9790,524,-401,9817,560,-331,9810,577,-269,9772,576,-227,9713,575,-193,9651,561,-186,9579,548,-157,9521,518,-144,9479,461,-141,9438,401,-133,9433,329,-127,9449,258,-130,9473,190,-154,9509,131,-192,9556,90,-244,9602,72,-302,9646,79,-357,9691,95,-403,9744,113,-433,9807,134,-449,9878,134,-468,9946,117,-464,10013,92,-429,10077,92,-389,10131,120,-339,10136,168,-297,10091,206,-285,10028,241,-277,9963,272,-272,9892,286,-260,9822,302,-235,9754,310,-183,9703,312,-115,9680,319,-43,9686,325,8,9734,341,34,9800,355,33,9873,359,10,9942,359,-26,10004,345,-56,10069,331,-92,10128,312,-123,10186,279,-152,10248,257,-196,10305,242,-246,10356,226,-308,10393,219,-372,10427,214,-439,10457,217,-506,10483,227,-570,10510,248,-615,10542,295,-639,10569,359,-635,10587,429,-609,10594,496,-566,10592,555,-509,10586,600,-444,10570,629,-376,10554,649,-305,10538,656,-238,10509,653,-181,10467,636,-148,10411,605,-156,10355,559,-195,10316,514,-259,10305,481,-321,10305,441,-387,10304,413,-459,10313,402,-530,10324,393,-593,10342,424,-637,10361,478,-636,10367,550,-585,10367,599,-517,10356,623,-456,10321,640,-401,10274,645,-367,10209,640,-361,10140,623,-389,10092,576,-431,10068,522,-459,10073,455,-484,10086,388,-518,10105,327,-562,10134,278,-620,10170,250];
function buildSmallBowel(ctx, S) {
  const pts = []; for (let i = 0; i < GUT_PATH.length; i += 3) pts.push([GUT_PATH[i] / 100, GUT_PATH[i + 1] / 100, GUT_PATH[i + 2] / 100]);
  const P = pathFrames(pts, 0.29, [0, 0, 1]), M = P.M, R = 20, g = new Float32Array(M * R), sh = new Float32Array(M * R), occ = new Float32Array(M * R), tj = 0.42, skip = Math.ceil(2.9 / P.ds);
  const con = u => Math.pow(0.5 + 0.5 * Math.cos(u), 5), free = i => { const t = i / (M - 1); return mix(1.36, 1.19, smooth(tj - 0.12, tj + 0.2, t)) * mix(0.86, 1, smooth(0, 0.014, t)); }, blad = ellipsoid([0, 91.4, 2.0], [3.3, 2.7, 2.8]);
  const wall = (x, y, z) => Math.max(abdomenSDF(x, y, z) + 0.1, 0.05 - Math.min(y > 104 ? S.colTr(x, y, z) : 9, x < -3 ? S.colAsc(x, y, z) : x > 5 ? S.colDesc(x, y, z) : 9, y < 103 ? S.colSig(x, y, z) : 9, y > 103 ? S.duod(x, y, z) : 9, y < 95 ? Math.min(S.colRec(x, y, z), blad(x, y, z)) : 9, y < 107 && z < 5 ? S.iliac(x, y, z) : 9));
  let ph = 0; for (let i = 0; i < M; i++) {
    const p = P.path[i], f = P.fr[i], r0 = free(i), near = [], s = i * P.ds; ph += P.ds * 2 * Math.PI / (2.9 + 1.0 * noise(s * 0.13, 4.2, 1)); const c0 = con(ph), c1 = con(ph + Math.PI);
    for (let k = 0; k < M; k += 2) if (Math.abs(k - i) > skip) { const e = sub(P.path[k], p), D2 = dot(e, e); if (D2 < 9.6) near.push([e, D2]); }
    for (let j = 0; j < R; j++) {
      const a = j / R * 2 * Math.PI, c = Math.cos(a), sn = Math.sin(a), d = [f.n[0] * c + f.b[0] * sn, f.n[1] * c + f.b[1] * sn, f.n[2] * c + f.b[2] * sn]; let r = r0 * (1 - 0.17 * c0) + 0.012 * Math.sin(s * 8.5 + 1.5 * noise(s, c, sn)) + 0.045 * noise(s * 0.55, c * 1.3, sn * 1.3);
      for (const [e, D2] of near) { const h = d[0] * e[0] + d[1] * e[1] + d[2] * e[2] + 0.045; if (h > 0.2) { const lim = (D2 - 0.002) / (2 * h); if (lim < r + 0.2) r = smin(r, lim, 0.16); } }
      for (let q = 0; q < 2; q++) { const v = wall(p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r); if (v > 0) r -= v * 0.9; else break; }
      r = Math.max(0.55, r); let m = 9; for (const [e] of near) { const x = d[0] * r - e[0], y = d[1] * r - e[1], z = d[2] * r - e[2]; m = Math.min(m, x * x + y * y + z * z); } g[i * R + j] = r; sh[i * R + j] = r0 * 0.13 * (c0 - c1) * smooth(0.8, 0.98, r / r0); occ[i * R + j] = Math.sqrt(m) - r0;
    }
  }
  bendLimit(P, R, g, 0.9); blurGrid(g, M, R, 1);
  const C = pal({ j: '#D88D7F', j2: '#C6705F', i: '#DDA494', i2: '#C98776', mes: '#E6C693', v: '#A8443C' }), rootA = [2.6, 109, -0.4], rootD = [-8.2, -8.4, 0.4], rL = dot(rootD, rootD);
  const mes = P.path.map((p, i) => { const t = clamp(dot(sub(p, rootA), rootD) / rL), q = sub(add(rootA, mul(rootD, t)), p), f = P.fr[i]; return [dot(q, f.n), dot(q, f.b)]; }); for (let q = 0; q < 6; q++) for (let i = 1; i < M - 1; i++) mes[i] = [0, 1].map(c => (mes[i - 1][c] + mes[i][c] * 2 + mes[i + 1][c]) / 4);
  const col = (i, j, p) => { const t = i / (M - 1), s = i * P.ds, u = smooth(tj - 0.06, tj + 0.06, t), n1 = clamp(0.5 + 0.6 * fbm(p[0] * 0.55, p[1] * 0.55, p[2] * 0.55, 2)), a = j / R * 2 * Math.PI, am = Math.atan2(mes[i][1], mes[i][0]); let da = Math.abs(a - am) % (2 * Math.PI); if (da > Math.PI) da = 2 * Math.PI - da; const rec = Math.pow(0.5 + 0.5 * Math.cos(s * 5.2 + 2.2 * noise(s * 0.6, 1, 1) + da * 1.4 * Math.sin(s * 3)), 5) * smooth(1.9, 0.5, da) * 0.45; let c = mixC(mixC(C.j, C.i, u), mixC(C.j2, C.i2, u), n1 * 0.6); c = mixC(c, C.v, rec); c = mixC(c, C.mes, smooth(0.34, 0.16, da) * 0.75); return shade(c, 1 - 0.6 * Math.exp(-Math.max(0, occ[i * R + j]) / 0.42)); };
  const cut = Math.round(tj * (M - 1)), an = [{ wave: 'peristalsis', morph: true }, { wave: 'breath', move: [0, -0.12, 0.08] }], front = (a, b, tx, ty) => { let q = null, bz = -1e9; for (let i = a; i < b; i++) { const p = P.path[i], v = p[2] - 0.35 * Math.hypot(p[0] - tx, p[1] - ty); if (v > bz) { bz = v; q = add(p, [0, 0, 1.2]); } } return q; };
  ctx.add('jejunum', gutMesh(P, R, g, col, { i0: 0, i1: cut, shift: sh }), { mat: 'gut', color: '#ffffff', ts: 0.16, ta: 0.6, tb: 0.14, anim: an, pin: front(0, cut, 4.5, 105) });
  ctx.add('ileum', gutMesh(P, R, g, col, { i0: cut, i1: M - 1, shift: sh }), { mat: 'gut', color: '#ffffff', ts: 0.16, ta: 0.6, tb: 0.14, anim: [an[0]], pin: front(cut, M, -2, 98) });
}

// ───────── двенадцатиперстная кишка
function buildDuodenum(ctx, S) {
  const P = pathFrames(S.duodPts, 0.17, [0, 0, 1]), R = 36, M = P.M, g = new Float32Array(M * R), C = pal({ a: '#D79A86', b: '#C07A6A', c: '#E3B29C' });
  for (let i = 0; i < M; i++) { const t = i / (M - 1), s = i * P.ds, r0 = 1.24 * mix(0.72, 1, smooth(0, 0.05, t)) * (1 + 0.1 * Math.exp(-(((t - 0.09) / 0.06) ** 2))) * mix(1, 0.92, smooth(0.8, 1, t)), con = Math.pow(0.5 + 0.5 * Math.cos(s * 2 * Math.PI / 2.6 + 1.4 * noise(s * 0.3, 2, 2)), 5) * smooth(0.1, 0.25, t); for (let j = 0; j < R; j++) { const a = j / R * 2 * Math.PI; g[i * R + j] = r0 * (1 - 0.085 * con) + 0.022 * Math.sin(s * 9.5 + 1.2 * noise(s, Math.cos(a) * 1.5, Math.sin(a) * 1.5)) * smooth(0.12, 0.25, t) + 0.03 * noise(s * 0.8, Math.cos(a) * 2, Math.sin(a) * 2); } }
  bendLimit(P, R, g, 0.88);
  const panc = S.panc; for (let i = 0; i < M; i++) for (let j = 0; j < R; j++) { const f = P.fr[i], a = j / R * 2 * Math.PI, d = add(mul(f.n, Math.cos(a)), mul(f.b, Math.sin(a))); let r = g[i * R + j]; for (let q = 0; q < 2; q++) { const p = add(P.path[i], mul(d, r)), v = 0.05 - S.stomach0(...p); if (v > 0 && i > 12) r = Math.max(0.6, r - v); } g[i * R + j] = r; }
  ctx.add('duodenum', morph(gutMesh(P, R, g, (i, j, p, n) => { const s = i * P.ds; return shade(mixC(mixC(C.a, C.c, 0.5 + 0.5 * noise(p[0] * 0.7, p[1] * 0.7, p[2] * 0.7)), C.b, 0.35 * Math.pow(0.5 + 0.5 * Math.cos(s * 2 * Math.PI / 2.6 + 1.4 * noise(s * 0.3, 2, 2)), 5)), aoAt((x, y, z) => Math.min(panc(x, y, z), S.colTr(x, y, z), S.colHep(x, y, z)), p, n, 1.2, 0.4)); }, { cap0: 'flat', cap1: 'flat' }), breathe), { mat: 'gut', color: '#ffffff', anim: BREATH, pin: [-6.4, 110.6, 1.0] });
}

// ───────── желудок (общий вид)
function buildStomach(ctx, S) {
  const { stBody } = S, C = pal({ a: '#D29384', b: '#E0AE9E', c: '#B26558' });
  const f = (x, y, z) => {
    let d = S.stomach0(x, y, z); if (d > 1.1 || d < -1.6) return d; const t = stBody.t, a = Math.atan2(stBody.v / stBody.b, stBody.u / stBody.a), k = smooth(0.06, 0.3, t);
    if (x > 0) d = smax(d, 0.06 - (x > 6.5 ? Math.min(S.colSpl(x, y, z), y < 115 ? S.colTr(x, y, z) : 9) : S.colTr(x, y, z)), 0.35); if (z < 3.4 && y < 118) d = smax(d, 0.04 - S.panc(x, y, z), 0.3);
    if (d > 0.5 || d < -0.5) return d; const w = a * 5.5 + 1.8 * noise(x * 0.28, y * 0.28, z * 0.28) + t * 1.5, s = Math.abs(Math.sin(w)), pm = Math.exp(-(((t - 0.955) / 0.022) ** 2));
    return d + 0.085 * k * (1 - smooth(0.0, 0.55, s)) * (0.35 + 0.65 * smooth(-0.3, 0.4, noise(x * 0.35 + 9, y * 0.35, z * 0.35))) - 0.05 * noise(x * 0.5, y * 0.5, z * 0.5) + 0.12 * pm;
  };
  const env = (x, y, z) => Math.min(S.stomach0(x, y, z), S.colTr(x, y, z), S.colSpl(x, y, z));
  const g = sculpt(f, { bounds: [-2.8, 110.2, -6, 10.8, 127, 6.8], cell: 0.21, lip: 2, ao: { r: 2.2, k: 0.5 }, aoSdf: env, morph: breathe, color: (x, y, z) => { const n = 0.5 + 0.5 * noise(x * 0.45, y * 0.45, z * 0.45); stBody(x, y, z); return mixC(mixC(C.a, C.b, n), C.c, 0.35 * smooth(0.7, 1, stBody.t)); } });
  ctx.add('stomach', g, { mat: 'gut', color: '#ffffff', ts: 0.12, ta: 0.6, tb: 0.15, anim: BREATH, pin: project(f, [7.4, 117.4, 6]) });
  // сосудистые аркады кривизн: малая (желудочные) и большая (желудочно-сальниковые) с веточками на стенках
  const surf = (t, a, off = 0.05) => { const F = stBody.frame(t), p = F.p, d = add(mul(F.b, Math.cos(a)), mul(F.n, Math.sin(a))); let r = 1 / Math.hypot(Math.cos(a) / F.a, Math.sin(a) / F.c); for (let q = 0; q < 6; q++) { const v = f(p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r) - off; if (Math.abs(v) < 0.01) break; r -= v * 0.9; } return add(p, mul(d, r)); };
  const sgn = stBody.frame(0.35).b[0] > 0 ? 0 : Math.PI, A = [], Vn = [], Lx = pathLength(stBody.path), H = 0.3;                       // sgn — угол большой кривизны
  /** Веточка растёт по стенке желудка: (t, a) — вдоль оси и вокруг, h — курс от поперечного (0) к продольному; вена повторяет ход артерии рядом. */
  const grow = (list, R, t, a, sd, h, r, L, lv, up) => { const pts = [], n = Math.round(L / H), kids = []; for (let i = 0; i <= n; i++) { if (t < 0.012 || t > 0.965) break; pts.push(surf(t, a, up)); const F = stBody.frame(t), rr = Math.hypot(Math.sin(a) * F.a, Math.cos(a) * F.c); h += (R() - 0.5) * 0.75 - h * 0.06; a += sd * Math.cos(h) * H / rr; t += Math.sin(h) * H / Lx; if (lv < 2 && i > 2 && i < n - 1 && i % (lv ? 3 : 4) === (lv + (n & 1))) kids.push([t, a, h + (R() > 0.5 ? 1 : -1) * (0.6 + 0.4 * R()), r * (0.62 - 0.1 * lv) * (1 - 0.5 * i / n), L * (0.3 + 0.22 * R())]); }
    if (pts.length < 3) return; list.push([pts, u => r * (1 - 0.72 * u), { raw: true, radial: lv ? 4 : 6 }]); for (const [t1, a1, h1, r1, L1] of kids) grow(list, R, t1, a1, sd, h1, r1, L1, lv + 1, up); };
  for (const [list, da, r0, wv] of [[A, 0.0, 0.1, 0.05], [Vn, 0.17, 0.125, 0.06]]) for (const [t0, t1, base, q] of [[0.04, 0.93, sgn, 0], [0.3, 0.9, sgn + Math.PI, 1]]) {
    const nn = 96, main = u => wv * (Math.sin(u * 46 + da * 9) + 0.5 * Math.sin(u * 87)); list.push([Array.from({ length: nn + 1 }, (_, i) => surf(mix(t0, t1, i / nn), base + da + main(i / nn), 0.07)), u => r0 * (0.75 + 0.25 * Math.sin(Math.PI * u)), { raw: true, radial: 7 }]);
    const K = rng(5 + q), R = rng(31 + q); for (let u = 0.05; u < 0.97; u += (0.075 + 0.05 * K()) * (q ? 1.35 : 1)) for (const sd of [1, -1]) { const L = (q ? 1.5 : 1.9) + 2.4 * K() * K() + 0.4 * K(); if (K() < 0.12) { K(); continue; } grow(list, R, mix(t0, t1, u) + da * 0.07 + 0.012 * sd, base + da + main(u), sd, (K() - 0.5) * 0.7 - (q ? 0 : 0.25), r0 * 0.6, L, 0, 0.025); } }
  ctx.add('stomach', morph(tubes(A), breathe), { mat: 'artery', anim: BREATH }); ctx.add('stomach', morph(tubes(Vn), breathe), { mat: 'vein', anim: BREATH });
}

// ───────── печень, жёлчный пузырь, протоки
/** Расстояние по нормали до купола диафрагмы (<0 — ниже): высота и наклон купола сняты в сетку 0.125 см и сглаживаются квадратичным B-сплайном. */
function domeField() {
  const h = 0.125, X = -14, Z = -10.5, nx = 170, nz = 160, Y = new Float32Array(nx * nz), K = new Float32Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) Y[j * nx + i] = diaphragmY(X + i * h, Z + j * h);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * nx, gx = (Y[a + Math.min(nx - 1, i + 1)] - Y[a + Math.max(0, i - 1)]) / (2 * h), gz = (Y[Math.min(nz - 1, j + 1) * nx + i] - Y[Math.max(0, j - 1) * nx + i]) / (2 * h); K[a + i] = 1 / Math.sqrt(1 + gx * gx + gz * gz); }
  const w = f => [0.5 * (0.5 - f) ** 2, 0.75 - f * f, 0.5 * (0.5 + f) ** 2];
  return (x, y, z) => { const a = clamp((x - X) / h, 1, nx - 2), b = clamp((z - Z) / h, 1, nz - 2), i = Math.round(a), j = Math.round(b), u = w(a - i), v = w(b - j); let q = 0, k = 0; for (let m = 0; m < 3; m++) for (let n = 0; n < 3; n++) { const c = u[n] * v[m], p = clamp(j + m - 1, 0, nz - 1) * nx + clamp(i + n - 1, 0, nx - 1); q += Y[p] * c; k += K[p] * c; } return (y - q) * k; };
}
function buildLiver(ctx, S) {
  const mar = table([[-12.6, 114.0], [-11.7, 112.7], [-10.2, 112.1], [-8, 112.6], [-5.6, 113.9], [-3, 115.7], [0, 118.2], [3, 120.9], [6, 123.4]]), rise = table([[-12, 1.2], [-8, 2.3], [-5, 2.8], [-3, 2.6], [0, 3.1], [3, 2.8], [6, 2.0]]), rear = table([[-9, -14], [-7, -9.2], [-5.4, -6.0], [-4, -3.2], [-2.8, -1.2], [-1.2, -0.95], [0.4, -0.9], [2.2, -0.2], [4, 0.6], [7, 2.2]]), dome = domeField(), wall = Array.from({ length: 220 }, (_, i) => abdomenTab(110 + i * 0.1));
  const gb = S.gb = sweep([[-5.65, 113.0, 6.2], [-5.0, 114.0, 5.0], [-4.3, 115.3, 3.5], [-3.7, 116.4, 2.2], [-3.3, 117.0, 1.5]], [1.32, 1.38, 1.15, 0.72, 0.42], { seg: 22 });
  const ivc = capsule([-2.4, 110, 0.3], [-2.4, 131, 0.7], 1.22), slit = (x, y, z) => x - (0.55 - 0.05 * (z - 4) + 0.12 * Math.sin(y * 0.5));
  const porta = capsule([-4.3, 117.0, 1.1], [-0.4, 118.3, 1.0], 0.62), teres = capsule([0.5, 118.5, 8.4], [-0.2, 119.3, 1.2], 0.62, 0.5), venos = capsule([-0.3, 118.6, 0.9], [0.3, 121.6, -1.6], 0.34);
  const quad = ellipsoid([-1.9, 118.1, 4.4], [1.7, 1.2, 2.7]), caud = ellipsoid([-0.75, 120.9, -0.2], [1.15, 2.2, 1.15]);
  const kid = offset(S.kidR, 0.1), col = offset(S.colHep, 0.08), sto = offset(S.stomach0, 0.08), duo = offset(S.duod, 0.08), gbo = offset(gb, 0.05);
  const eso = capsule([1.4, 126, -2.8], [3.0, 121.2, -1.2], 0.95);
  const liver = (x, y, z) => {
    const iy = clamp((y - 110) * 10, 0, 218.99), i0 = iy | 0, fy = iy - i0, A0 = wall[i0], A1 = wall[i0 + 1], W = [A0[0] + (A1[0] - A0[0]) * fy, A0[1] + (A1[1] - A0[1]) * fy, A0[2] + (A1[2] - A0[2]) * fy], zz = z - (W[1] + W[2]) / 2, hb = (W[1] - W[2]) / 2, e = Math.pow(Math.pow(Math.abs(x) / W[0], 2.4) + Math.pow(Math.abs(zz) / hb, 2.4), 0.41667), wl = e < 1e-4 ? -9 : (e - 1) * Math.hypot(x, zz) / e; if (wl > 2) return wl;
    let d = smax(wl + 0.36, dome(x, y, z) + 0.52, 1.8); if (d > 2) return d; if (z < 2.5) d = smax(d, abdomenSDF(x, y, z) + 0.2 - 1.4 * smooth(-0.5, 2.5, z), 0.5); if (d > 2) return d;
    const m = mar(clamp(x, -12.6, 6)), fz = Math.max(0, (W[1] + W[2]) / 2 + (W[1] - W[2]) / 2 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / W[0], 2.4)), 0.4167) - 0.35 - z), v = m + rise(x) * (1 - Math.exp(-fz / 2.6)) - 1.2 * smooth(-6.5, -11, x) * smooth(3, 13, fz);
    let u = (v - y) * 0.86; if (z < 8) { u = smin(u, quad(x, y, z), 1.0); if (z < 2) u = smin(u, caud(x, y, z), 0.8); }
    d = smax(d, u, 0.95); d = smax(d, (rear(x) - z + 0.25 * noise(x * 0.5, y * 0.35, 3)) * (x < -2.8 ? mix(0.75, 0.55, smooth(-2.8, -4.5, x)) : 0.75), 2.2); d = smax(d, (x - 6.3 + 0.12 * (z - 3) ** 2 * 0.4) * 0.8, 1.6);
    if (d > 1.5) return d;
    d = smax(d, -ivc(x, y, Math.max(z, 0.55)), 0.4); d = smax(d, -porta(x, y, z), 0.45); d = smax(d, -venos(x, y, z), 0.25); d = smax(d, -teres(x, y, z), 0.35); if (y < 119 && x > -8 && x < 0) d = smax(d, -gbo(x, y, z), 0.25);
    if (x > 0) { d = smax(d, -sto(x, y, z), 0.3); d = smax(d, -eso(x, y, z), 0.3); } else { if (z < 0 && y < 120) d = smax(d, -kid(x, y, Math.max(z, -4.9)), 0.7); if (y < 116 && x < -5) d = smax(d, -col(x, y, z), 0.5); if (y < 118 && x > -8.5) d = smax(d, -duo(x, y, z), 0.4); }
    return d;
  };
  const C = pal({ a: '#78312A', b: '#5B2420', c: '#8A483A' }), colF = (x, y, z, a, b, c) => { const n = 0.5 + 0.5 * fbm(x * 0.35, y * 0.35, z * 0.35, 3); return mixC(mixC(C.a, C.b, n), C.c, 0.35 * clamp(0.4 + 0.8 * noise(x * 2.1, y * 2.1, z * 2.1))); };
  const rough = (x, y, z) => 0.035 * fbm(x * 0.9, y * 0.9, z * 0.9, 2);
  const part = (s, b) => sculpt((x, y, z) => { const d = liver(x, y, z); return d > 1.2 ? d : smax(d, s * slit(x, y, z) + 0.045, 0.22); }, { bounds: b, cell: 0.27, lip: 3.8, ao: { r: 2.6, k: 0.55 }, bump: rough, color: colF, morph: breathe });
  const front = (x, y) => project(liver, [x, y, 8.6]);
  ctx.add('liver-r', part(1, [-13, 110.8, -9, 1.2, 130, 9]), { mat: 'liver', color: '#ffffff', ts: 0.75, ta: 0.4, tb: 0.12, anim: BREATH, pin: front(-6.5, 119) });
  ctx.add('liver-l', part(-1, [-0.4, 117, -3, 7.2, 128.2, 9]), { mat: 'liver', color: '#ffffff', ts: 0.75, ta: 0.4, tb: 0.12, anim: BREATH, pin: front(2.8, 123.6) });
  // серповидная связка — невысокий листок вдоль щели и круглая связка в вырезке
  const fl = [], top = p => { for (let q = 0; q < 10; q++) { const d = liver(...p); if (Math.abs(d) < 0.02) break; const g = gradient(liver, ...p, 0.1); p = add(p, mul([0, g[1], g[2]], -clamp(d, -0.6, 0.6))); } p[0] = 0.55 - 0.05 * (p[2] - 4) + 0.12 * Math.sin(p[1] * 0.5); return p; };
  for (let i = 0; i <= 20; i++) { const a = mix(-0.2, 1.42, i / 20); fl.push(top([0.5, 120.6 + 7 * Math.sin(a), 1.2 + 7.2 * Math.cos(a)])); }
  const FP = pathFrames(fl, 0.25, (t, p) => norm([0, p[1] - 119, p[2] - 1])), FR = 10, fgr = new Float32Array(FP.M * FR); for (let i = 0; i < FP.M; i++) for (let j = 0; j < FR; j++) { const c = Math.abs(Math.cos(j / FR * 2 * Math.PI)); const e = i / (FP.M - 1); fgr[i * FR + j] = mix(0.075, 0.27 + 0.05 * noise(e * 7, 1, 2), c ** 2) * mix(0.3, 1, smooth(1, 0.45, e)) * mix(0.75, 1, smooth(0, 0.1, e)); }
  const lc = pal({ a: '#D9B9A0', b: '#A9705C' }); ctx.add('liver-l', morph(gutMesh(FP, FR, fgr, (i, j) => mixC(lc.b, lc.a, Math.abs(Math.cos(j / FR * 2 * Math.PI)))), breathe), { mat: 'ligament', color: '#ffffff', uv: false, tex: 'organ', anim: BREATH });
  const up = (x, y, z) => { while (y < 123 && liver(x, y, z) > -0.08) y += 0.05; return [x, y, z]; }, te = spline([up(0.4, 118, 4.8), up(0.45, 118, 6.2), [0.52, 118.7, 7.45], [0.5, 118.0, 7.8], [0.47, 117.3, 7.75]], 40); ctx.add('liver-l', morph(tube(te, t => (0.19 + 0.012 * Math.sin(t * 30)) * (1 - 0.82 * smooth(0.72, 1, t)), { raw: true, radial: 10 }), breathe), { mat: 'ligament', color: '#D6B294', tex: 'organ', uv: false, anim: BREATH });
  // венечная и треугольные связки: линия перехода брюшины на диафрагму у голого поля
  const cor = pts => tube(spline(pts, 26).map(([x, z]) => project(liver, [x, diaphragmY(x, z) - 0.6, z])), t => 0.07 * (1 - 0.5 * t), { raw: true, radial: 6 });
  ctx.add('liver-l', morph(merge([cor([[0.45, 1.4, 0], [-1.2, 2.3, 0], [-2.6, 2.6, 0], [-4.6, 1.2, 0], [-7.2, -1.8, 0], [-9.4, -4.0, 0]]), cor([[0.55, 1.5, 0], [1.6, 0.9, 0], [3.2, 0.9, 0], [4.8, 1.5, 0]])]), breathe), { mat: 'ligament', color: '#C49C84', tex: null, uv: false, anim: BREATH });
  // жёлчный пузырь: груша, карман Гартмана, спиральные складки шейки
  const gbF = (x, y, z) => { const d = gb(x, y, z); if (Math.abs(d) > 0.6) return d; const q = gb.param(x, y, z), a = Math.atan2(q.v, q.u); return d + 0.09 * smooth(0.72, 0.86, q.t) * Math.sin(a + q.t * 52) - 0.16 * Math.exp(-(((q.t - 0.66) / 0.07) ** 2)) * Math.max(0, Math.cos(a - 2.2)) - 0.03 * fbm(x, y, z, 2); };
  const G = pal({ a: '#6F8C42', b: '#3F6440', c: '#A7A768', d: '#B98F6A' });
  ctx.add('gallbladder', sculpt(gbF, { bounds: [-7.2, 111.4, 0.8, -2.6, 117.8, 7.8], cell: 0.14, ao: { r: 1.2, k: 0.45 }, aoSdf: (x, y, z) => Math.min(gb(x, y, z), (mar(x) + 1.2 - y) * 0.8),  morph: breathe, color: (x, y, z, nx, ny, nz) => { const t = gb.param(x, y, z).t; return mixC(mixC(mixC(G.a, G.b, 0.5 + 0.5 * fbm(x * 0.8, y * 0.8, z * 0.8, 2)), G.c, 0.35 * clamp(nz)), G.d, 0.55 * smooth(0.6, 1, t)); } }), { mat: 'gut', color: '#ffffff', tex: 'organ', ts: 0.35, ta: 0.35, tb: 0.15, rough: 0.22, cc: 0.6, anim: BREATH, pin: project(gbF, [-5.7, 112.9, 8]) });
  // протоки: правый и левый печёночные, общий печёночный, пузырный (спиральный), общий жёлчный → большой сосочек
  const J = [-3.35, 115.7, 1.05], conf = [-2.75, 117.1, 1.45];
  const cys = []; { const base = spline([[-3.3, 117.0, 1.45], [-2.95, 117.25, 1.75], [-2.75, 116.7, 1.95], [-3.0, 116.1, 1.6], J], 60); for (let i = 0; i <= 60; i++) { const a = i / 60 * 26, k = 0.05 * Math.sin(Math.PI * i / 60); cys.push(add(base[i], [k * Math.cos(a), 0, k * Math.sin(a)])); } }
  const wob = (r, f) => t => r * (1 + 0.06 * Math.sin(t * f)); const D = [[[[-4.9, 118.1, 1.3], [-3.9, 117.6, 1.35], conf], wob(0.2, 20)], [[[-0.2, 118.9, 1.5], [-1.4, 118.0, 1.55], conf], wob(0.19, 20)], [[[-5.7, 118.9, 0.9], [-5.2, 118.4, 1.1], [-4.7, 118.0, 1.3]], 0.13], [[[-5.8, 117.6, 1.8], [-5.2, 117.8, 1.6], [-4.7, 118.0, 1.3]], 0.13], [[conf, [-3.05, 116.4, 1.15], J], wob(0.27, 14)], [cys, t => 0.17 + 0.03 * Math.sin(t * 60), { raw: true }], [[J, [-3.6, 114.3, 0.55], [-3.95, 112.4, 0.25], [-4.2, 110.8, 0.15], [-4.55, 109.8, 0.2]], t => 0.32 - 0.08 * t]];
  ctx.add('bile-ducts', morph(merge(D.map(([p, r, o]) => tube(p, r, { radial: 12, step: 0.18, ...o }))), breathe), { mat: 'gut', color: '#7E9A4C', ts: 0.3, anim: BREATH, pin: [-2.9, 116.7, 1.6] });
}

// ───────── поджелудочная железа, селезёнка
function lobular(f, amp, fr, o = {}) { return (x, y, z) => { const d = f(x, y, z); if (d > amp * 2.5 || d < -amp * 4) return d; const w = 0.35 * noise(x * 0.8, y * 0.8, z * 0.8), [a, b] = worley(x * fr + w, y * fr * (o.sy || 1) + w, z * fr - w), e = Math.min(1, (b - a) * 2.2); return d - amp * (Math.sqrt(e) - 0.55); }; }
const lobColor = (hi, lo, fr, sy = 1) => (x, y, z) => { const w = 0.35 * noise(x * 0.8, y * 0.8, z * 0.8), [a, b] = worley(x * fr + w, y * fr * sy + w, z * fr - w); return mixC(lo, hi, clamp(0.25 + 1.6 * (b - a) + 0.25 * noise(x * 1.7, y * 1.7, z * 1.7))); };
function buildPancreasSpleen(ctx, S) {
  const unc = capsule([-2.8, 109.2, 1.1], [-0.9, 108.7, 0.7], 0.85, 0.55), hd = ellipsoid([-3.1, 110.6, 1.3], [1.75, 2.35, 1.0], [0, 0, -12]);
  const vc = capsule([-2.4, 105, 0.0], [-2.4, 118, 0.0], 1.18), ao = capsule([0.15, 105, 0.1], [0.15, 118, -0.6], 1.1);
  const cut = (x, y, z) => { let d = S.panc(x, y, z); if (x < 0.5) d = smin(smin(d, hd(x, y, z), 0.6), unc(x, y, z), 0.5); if (d > 0.7) return d; if (x < 4) d = smax(d, 0.03 - S.duod(x, y, z), 0.18); if (y < 112.5) d = smax(d, 0.05 - S.colTr(x, y, z), 0.18); return x < 1.6 ? smax(smax(d, -vc(x, y, z), 0.18), -ao(x, y, z), 0.18) : d; };
  const f = lobular(cut, 0.11, 1.7), hi = hex('#EBCDAA'), lo = hex('#D3A07E');
  ctx.add('pancreas', sculpt(f, { bounds: [-5.2, 106.8, -5, 9.8, 118.8, 3.6], cell: 0.165, lip: 2, ao: { r: 1.4, k: 0.5 }, aoSdf: cut, color: lobColor(hi, lo, 1.7), morph: breathe }), { mat: 'gland', color: '#ffffff', tex: 'organ', ts: 0.4, tb: 0.3, anim: BREATH, pin: project(f, [2.6, 114.4, 4]) });
  // селезёнка: выпуклая диафрагмальная поверхность, вогнутая висцеральная, вырезки верхнего (переднего) края
  const O = ORGANS.spleen, rot = [-24, 0, 6], sph = ellipsoid(O.c, [2.0, 5.3, 3.35], rot), hil = ellipsoid([7.6, 119.7, -3.6], [1.9, 4.2, 1.7], [-24, 0, 6]), sep = offset(S.stomach0, 0.12), kid = offset(S.kidL, 0.12), col = offset(S.colSpl, 0.1);
  const notch = [[11.0, 124.0, -4.2, 0.34, 0.95], [11.3, 122.0, -3.0, 0.3, 0.8], [11.2, 119.8, -2.2, 0.26, 0.7]].map(([x, y, z, r, L]) => capsule([x - 1.6, y - 0.1, z + 0.9], [x + 0.9, y - 0.25, z + 0.9 - L], r, r * 0.55));
  const sf = (x, y, z) => { let d = smax(sph(x, y, z), abdomenSDF(x, y, z) + 0.2, 1.6); if (d > 1.5) return d; d = smax(d, -sep(x, y, z), 0.6); d = smax(d, -kid(x, y, z), 0.6); d = smax(d, -col(x, y, z), 0.5); d = smax(d, -hil(x, y, z), 0.7); for (const n of notch) d = smax(d, -n(x, y, z), 0.22); return d - 0.035 * fbm(x * 0.8, y * 0.8, z * 0.8, 2); };
  const s1 = hex('#7A2F45'), s2 = hex('#551E30'), s3 = hex('#9A5566');
  ctx.add('spleen', sculpt(sf, { bounds: [7.2, 113.5, -10, 13, 127.6, -0.4], cell: 0.22, lip: 4.5, ao: { r: 2, k: 0.5 }, morph: breathe, color: (x, y, z) => mixC(mixC(s1, s2, 0.5 + 0.5 * fbm(x * 0.5, y * 0.5, z * 0.5, 3)), s3, 0.3 * smooth(0.45, 0.8, noise(x, y, z))) }), { mat: 'spleen', color: '#ffffff', anim: BREATH, pin: project(sf, [13, 120.6, -4.4]) });
  // ворота селезёнки: пучок сосудов в жировой клетчатке
  const hf = lobular(union(0.4, capsule([8.7, 121.4, -4.4], [8.6, 119.4, -3.9], 0.42), capsule([8.6, 119.4, -3.9], [8.6, 118.2, -3.7], 0.5, 0.3)), 0.08, 2.2);
  ctx.add('spleen', sculpt(subtract(0.08, hf, offset(sf, 0.02), offset(S.stomach0, 0.05)), { bounds: [7.4, 117, -5.4, 9.8, 122.4, -2.8], cell: 0.13, morph: breathe }), { mat: 'fat', color: '#EACF98', tex: 'organ', anim: BREATH });
}

// ───────── пищевод, глотка, язык, слюнные железы
function buildUpper(ctx, S) {
  const E = PATHS.esophagus, eP = spline([...E.slice(0, 7), [2.95, 121.3, -1.35]], 130), P = pathFrames(eP, 0.2, [0, 0, 1]), R = 30, M = P.M, g = new Float32Array(M * R), C = pal({ a: '#C27E70', b: '#A85A50', c: '#D9A592' });
  const nar = [[0.0, 0.18], [0.42, 0.1], [0.5, 0.08], [0.93, 0.2]];                                                               // физиологические сужения: глоточное, аортальное, бронхиальное, диафрагмальное
  for (let i = 0; i < M; i++) { const t = i / (M - 1), s = i * P.ds; let k = 1; for (const [q, a] of nar) k -= a * Math.exp(-(((t - q) * P.L / 1.1) ** 2)); k += 0.1 * smooth(0.93, 1, t); for (let j = 0; j < R; j++) { const a = j / R * 2 * Math.PI, w = a + 0.35 * noise(s * 0.16, 3, 1); g[i * R + j] = 0.78 * k * (1 + 0.16 * Math.sin(a) ** 2 - 0.1 * Math.cos(a) ** 2) + 0.028 * Math.cos(w * 9) + 0.02 * noise(s * 0.6, Math.cos(a) * 3, Math.sin(a) * 3); } }
  const eg = gutMesh(P, R, g, (i, j, p) => { const a = j / R * 2 * Math.PI, s = i * P.ds, w = a + 0.35 * noise(s * 0.16, 3, 1); return mixC(mixC(C.a, C.c, 0.5 + 0.5 * Math.cos(w * 9)), C.b, 0.35 + 0.35 * noise(s * 0.4, Math.cos(a), Math.sin(a))); }, { cap0: 'flat', cap1: 'round' });
  { const uv = eg.attributes.uv, rows = (uv.count - 2) / R; for (let q = 0; q < rows; q++) for (let j = 0; j < R; j++) uv.setXY(q * R + j, Math.abs(j / R * 2 - 1) * 2.4, Math.abs((q * P.ds * 0.35 + 1) % 2 - 1) / 0.35); }
  ctx.add('esophagus', morph(eg, breathe), { mat: 'gut', color: '#ffffff', tex: 'fiber', uv: true, ts: 0.35, ta: 0.6, tb: 0.5, anim: BREATH, pin: add(at(eP, 0.35), [0, 0, 0.75]) });
}
function buildPharynx(ctx) {
  const pts = spline([[0, 160.4, 2.35], [0, 158.6, 1.85], [0, 156.4, 1.72], [0, 154.0, 1.78], [0, 151.8, 1.6], [0, 149.7, 1.02]], 24), ax = axisField(pts, radTab([[2.0, 0.95], [2.15, 1.0], [2.05, 0.96], [2.2, 0.95], [1.75, 0.85], [0.95, 0.68]]), () => [0, 0.15, 1]);
  // три сжимателя заходят друг за друга, как стаканы: верхний < средний < нижний
  const e1 = x => 157.5 - 0.55 * Math.abs(x) ** 1.2, e2 = x => 155.1 - 0.5 * Math.abs(x) ** 1.2, step = (y, e) => smooth(e + 0.05, e - 0.12, y) * (1 - 0.75 * smooth(e - 0.3, e - 2.2, y));
  const f = (x, y, z) => { let o = ax(x, y, z); if (o > 1.2) return o; const u = ax.u, v = ax.v, t = ax.t, back = smooth(0.2, -0.3, v); o -= back * (0.09 * step(y, e1(x)) + 0.1 * step(y, e2(x))) - 0.05 * back * Math.exp(-((x / 0.07) ** 2)); const inn = o + 0.3; let d = smax(o, -inn, 0.08); const open = smooth(0.86, 0.8, t); d = smax(d, (v - mix(1.6, 0.18 + 0.12 * Math.sin(y * 1.9), open)) * 0.9, 0.12); return smax(d, y - 160.3 - 0.12 * Math.abs(u), 0.1); };
  const C = pal({ m: '#A9504C', p: '#C9877C', in: '#D28A84', r: '#E4C9B4' });
  const g = sculpt(f, { bounds: [-2.6, 148.8, -0.2, 2.6, 160.8, 3.6], cell: 0.145, lip: 1.8, ao: { r: 1.2, k: 0.45 }, color: (x, y, z) => { const d = ax(x, y, z), v = ax.v; if (d < -0.17) return mixC(C.in, C.m, 0.2 * noise(x * 2, y * 2, z * 2) + 0.15); return mixC(mixC(C.m, C.p, 0.3 + 0.3 * noise(x, y * 1.4, z)), C.r, 0.6 * Math.exp(-((x / 0.075) ** 2)) * smooth(0, -0.4, v)); }, uv: (x, y, z) => { if (ax(x, y, z) < -0.2) return [0.3, 0.3]; const a = Math.hypot(Math.atan2(ax.u, -ax.v), 0.09) * 1.6; return [(y + a * 0.6 + 0.12 * a * Math.sin(y * 0.9)) * 1.5, 0.3 + a * 0.55]; } });
  ctx.add('pharynx', g, { mat: 'muscle', color: '#ffffff', pin: project(f, [0, 155.4, 0.2]) });
}
function buildTongue(ctx) {
  const ax = axisField(spline([[0, 154.3, 3.5], [0, 156.0, 3.45], [0, 156.95, 4.35], [0, 156.95, 5.4], [0, 156.6, 6.2]], 22), radTab([[1.4, 0.8], [1.95, 1.25], [2.1, 1.3], [1.8, 0.86], [0.95, 0.36]]), t => [0, 1, mix(-1.6, 0.1, smooth(0.05, 0.5, t))]);
  const root = ellipsoid([0, 155.3, 4.6], [1.3, 1.4, 1.65]), gen = ellipsoid([0, 154.9, 5.2], [0.75, 0.8, 1.05], [18, 0, 0]), arch = table([[1, 2.6], [2, 2.42], [3, 2.2], [4, 1.95], [5, 1.68], [5.5, 1.38], [6, 0.98], [6.5, 0.3]]), hyo = capsule([0, 155.2, 4.2], [0, 154.2, 3.95], 1.15, 0.85);
  const vz = x => 3.3 + 0.55 * Math.abs(x), vall = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map(i => { const x = i * 0.4, z = vz(x) + (i ? 0 : -0.08); return [x, z, i ? 0.15 : 0.19]; });
  const body = (x, y, z) => { const d = smin(smin(ax(x, y, z), root(x, y, z), 0.7), Math.min(gen(x, y, z), hyo(x, y, z)), 0.6); return d > 1 ? d : smax(smax(d, (Math.abs(x) - arch(z)) * 0.85, 0.45), z - 6.42, 0.25); };
  const f = (x, y, z) => {
    let d = body(x, y, z); if (Math.abs(d) > 0.5) return d;
    d += 0.12 * Math.exp(-((x / 0.14) ** 2)) * smooth(3.4, 4.1, z) * smooth(6.4, 5.6, z) * smooth(156.7, 157.3, y);
    if (z < 5.2 && z > 1.2 && y > 155.6) for (const [a, b, r] of vall) { const q = Math.hypot(x - a, z - b); d -= (0.07 * smooth(r + 0.02, r - 0.05, q) - 0.07 * Math.exp(-(((q - r - 0.07) / 0.045) ** 2))) * smooth(155.8, 156.4, y); }
    const bk = smooth(0.1, -0.3, z - vz(x)) * smooth(3.2, 2.7, z - 0.3 * (y - 156)); if (bk > 0.01) { const [a] = worley(x * 2.2, y * 2.2, z * 2.2); d -= bk * 0.11 * smooth(0.6, 0.1, a); }
    if (Math.abs(x) > 1.3 && z < 5 && z > 3.5) d += 0.035 * Math.sin(z * 14) * smooth(1.4, 1.8, Math.abs(x)) * smooth(157.5, 156.8, y);
    return d;
  };
  const C = pal({ d: '#D58C86', w: '#E8B9B0', r: '#C2453F', m: '#A6443F', v: '#D97B74' });
  const g = sculpt(f, { bounds: [-2.5, 153, 1.8, 2.5, 158.8, 6.8], cell: 0.112, ao: { r: 1, k: 0.4 }, cavity: 0.35, bump: (x, y, z) => { const w = smooth(156.2, 157.1, y) * smooth(3.6, 4.3, z); return w > 0.01 ? 0.03 * w * smooth(0.5, 0.05, worley(x * 7, y * 7, z * 7)[0]) : 0; }, color: (x, y, z, a, b) => { const top = smooth(155.9, 156.8, y) * smooth(-0.2, 0.35, b), [p] = worley(x * 2.6 + 3, y * 2.6, z * 2.6), fu = smooth(0.17, 0.1, p) * smooth(0.5, 1.5, Math.abs(x) + smooth(5.2, 6.3, z) * 1.2) * top * smooth(3.8, 4.4, z); let c = mixC(C.m, mixC(C.d, C.w, 0.45 + 0.4 * noise(x * 5, y * 5, z * 5)), Math.max(top, 0.25 * smooth(155, 156.6, y))); c = mixC(c, C.v, smooth(0.2, -0.4, z - vz(x)) * 0.8 * smooth(155, 156, y)); return mixC(c, C.r, fu * 0.75); } });
  ctx.add('tongue', g, { mat: 'mucosa', color: '#ffffff', ts: 0.9, ta: 0.3, tb: 0.35, pin: project(f, [0.5, 159, 5.0]) });
}
function buildSalivary(ctx) {
  const hi = hex('#E6BC90'), lo = hex('#BE7F58'), skin = (x, y, z) => bodySDF(x, y, z) + 0.36;
  const par = union(0.5, ellipsoid([5.6, 159.0, -0.1], [0.85, 2.0, 1.5], [0, 0, -4]), ellipsoid([5.1, 156.9, -0.7], [0.65, 1.15, 0.85]), ellipsoid([4.85, 158.6, -1.5], [0.75, 1.5, 0.65])), ram = ellipsoid([4.75, 158.4, 0.9], [0.42, 3.4, 1.5]);
  const parts = [['Околоушная железа', 'Glandula parotidea', (x, y, z) => { let d = par(x, y, z); return d > 0.8 ? d : smax(smax(d, skin(x, y, z), 0.15), -ram(x, y, z), 0.2); }, [3.8, 155, -2.6, 6.8, 161.4, 1.9], [7, 158.9, 0.1], [[[5.75, 159.5, 1.1], [5.45, 159.35, 2.5], [4.75, 159.0, 3.7], [4.0, 158.6, 4.1], [3.55, 158.3, 4.0]], 0.13]],
    ['Поднижнечелюстная железа', 'Glandula submandibularis', (() => { const a = union(0.4, ellipsoid([2.7, 154.3, 2.4], [0.66, 0.95, 1.35], [12, -24, -14]), ellipsoid([1.95, 154.95, 3.6], [0.34, 0.36, 0.85], [0, -34, 0])); return (x, y, z) => { const d = a(x, y, z); return d > 0.8 ? d : smax(d, skin(x, y, z), 0.15); }; })(), [1.1, 153.0, 0.6, 4.0, 155.8, 4.8], [4.5, 154.2, 2.6], [[[1.8, 155.0, 3.9], [1.45, 155.3, 4.7], [0.8, 155.5, 5.6], [0.35, 155.65, 6.0]], 0.085]],
    ['Подъязычная железа', 'Glandula sublingualis', ellipsoid([1.22, 155.0, 4.95], [0.34, 0.46, 1.0], [0, -36, 0]), [0.1, 154.2, 3.6, 2.4, 155.8, 6.3], [2.4, 155.2, 5.4], null]];
  for (const [part, partLat, f0, b, pin, duct] of parts) {
    const f = lobular(f0, 0.07, 2.6), g = sculpt(f, { bounds: b, cell: 0.12, lip: 2, ao: { r: 0.7, k: 0.45 }, aoSdf: f0, color: lobColor(hi, lo, 2.6) }), p = project(f, pin), o = { mat: 'gland', color: '#ffffff', tex: 'organ', ts: 0.6, tb: 0.3, part, partLat };
    ctx.add('salivary', g, { ...o, side: 'L', pin: p }); ctx.add('salivary', mirrorGeom(g), { ...o, side: 'R', pin: flipX(p) });
    if (duct) { const t = tube(duct[0], duct[1], { radial: 8, step: 0.2 }), q = { mat: 'gland', color: '#E9D3B0', tex: null, part, partLat }; ctx.add('salivary', t, { ...q, side: 'L' }); ctx.add('salivary', mirrorGeom(t), { ...q, side: 'R' }); }
  }
}

export async function build(ctx) {
  const S = bellyShapes();
  await ctx.step('Толстая кишка'); buildColon(ctx, S);
  await ctx.step('Двенадцатиперстная кишка'); buildDuodenum(ctx, S);
  await ctx.step('Тонкая кишка'); buildSmallBowel(ctx, S);
  await ctx.step('Желудок'); buildStomach(ctx, S);
  await ctx.step('Печень'); buildLiver(ctx, S);
  await ctx.step('Поджелудочная железа и селезёнка'); buildPancreasSpleen(ctx, S);
  await ctx.step('Пищевод и глотка'); buildUpper(ctx, S); buildPharynx(ctx);
  await ctx.step('Язык и слюнные железы'); buildTongue(ctx); buildSalivary(ctx);
}

// ═════════════════════════ РАЗРЕЗ ЖЕЛУДКА ═════════════════════════
const Z0 = 0.35, NF = 26, YTOP = 8.55;                                    // плоскость фронтального разреза, число складок по окружности, верхний срез пищевода
const biasK = (c, k) => c / (c * (1 - k) + k);
/** Поля желудка: наружная поверхность S, толщина стенки, рельеф складок; координаты (t — вдоль оси, a — вокруг, 0 = малая кривизна). */
function gastricField() {
  const nz = () => [0, 0, 1];
  const ax = axisField(spline([[0.95, 5.2, 0], [0.95, 2.4, 0], [0.5, -0.8, 0], [-0.9, -3.6, 0], [-3.5, -5.4, 0], [-6.1, -5.2, 0], [-8.0, -4.0, 0], [-9.0, -3.0, 0]], 42), radTab([[3.15, 2.75], [3.65, 3.05], [3.65, 3.05], [3.35, 2.9], [2.75, 2.5], [2.35, 2.2], [1.75, 1.7], [1.42, 1.42]]), nz);
  const es = axisField(spline([[-5.5, 9.2, -0.1], [-4.75, 6.9, 0], [-3.75, 5.0, 0], [-2.2, 3.6, 0], [-0.9, 2.7, 0]], 18), radTab([[1.2, 1.15], [1.2, 1.15], [1.24, 1.18], [1.45, 1.35], [1.7, 1.6]]), nz);
  const du = axisField(spline([[-8.55, -3.6, 0], [-9.5, -2.4, 0], [-10.3, -1.0, 0], [-10.75, 0.5, 0], [-10.8, 2.2, 0]], 18), radTab([[1.25, 1.25], [1.68, 1.68], [1.95, 1.85], [1.7, 1.62], [1.55, 1.5]]), nz);
  const wT = table([[0, 0.76], [0.15, 0.8], [0.5, 0.84], [0.7, 0.88], [0.84, 0.95], [0.92, 1.05], [0.965, 1.1], [1, 1.06]]), G = { t: 0, a: 0, we: 0, wd: 0, et: 0, dt: 0 };
  const S = (x, y, z) => { const s1 = ax(x, y, z), s2 = x < 1.4 && y > 0.8 ? es(x, y, z) : 9, s3 = x < -6.5 && y > -6 ? du(x, y, z) : 9; G.t = ax.t; G.we = s2 > 8 ? 0 : clamp(0.5 + (s1 - s2) / 1.1); G.wd = s3 > 8 ? 0 : clamp(0.5 + (s1 - s3) / 0.7); G.et = es.t; G.dt = du.t; return smin(smin(s1, s2, 0.55), s3, 0.3); };
  const W = () => mix(mix(wT(G.t), 0.52, smooth(0.35, 0.9, G.we)), mix(1.0, 0.5, smooth(0.06, 0.2, G.dt)), G.wd);
  const dis = [[0.2, 0.9, 1], [0.24, 2.3, -1], [0.33, 1.5, -1], [0.38, 2.7, 1], [0.46, 1.1, 1], [0.5, 2.1, -1], [0.56, 1.6, 1], [0.6, 2.6, -1]], OR = [-2.35, 3.7, 0];
  /** Высота складки (см) в точке; требует свежих ax/es/du (вызов S перед этим). */
  const fold = (x, y, z) => {
    const t = G.t, a = Math.abs(Math.atan2(ax.v / ax.b, ax.u / ax.a)), n1 = noise(x * 0.5, y * 0.5, z * 0.5 + 3), n2 = noise(x * 1.15 + 7, y * 1.15, z * 1.15), les = smooth(0.95, 0.45, a), ant = smooth(0.5, 0.63, t);
    let ps = NF * a; const wf = smooth(0.2, 0.02, t); if (wf > 0) ps = mix(ps, NF * Math.PI / 2 + 8.2 * (x - 0.9), wf);
    const A = mix(mix(4.8, 1.4, les), 1.5, ant); ps += A * (1.25 * n1 + 0.66 * n2); const p0 = ps;
    if (t < 0.65) for (const [ti, ai, q] of dis) ps += q * Math.atan2((a - ai) * 3.2, (t - ti) * 19);
    const hA = biasK(0.5 + 0.5 * Math.cos(ps), 0.4), hB = ant > 0 ? biasK(0.5 + 0.5 * Math.cos(p0 * 0.5), 0.5) : 0, md = 0.82 + 0.4 * noise(x * 0.8, y * 0.8 + 5, z * 0.8);
    let h = mix(hA * mix(0.47, 0.34, les) * mix(1, 0.8, wf), hB * mix(0.33, 0.07, smooth(0.68, 0.93, t)), ant) * md;
    const rc = Math.hypot(x - OR[0], y - OR[1], z - OR[2]), wc = smooth(2.7, 1.5, rc) * (1 - G.we), an = Math.abs(Math.atan2(es.v, es.u));
    if (wc > 0 || G.we > 0) { const hc = biasK(0.5 + 0.5 * Math.cos(an * 10 + 1.2 * n2), 0.4) * mix(0.2, 0.1, G.we) * smooth(0.2, 0.9, rc + G.we); h = mix(h, hc, Math.max(wc, smooth(0.2, 0.8, G.we))); }
    if (G.wd > 0) { const c = biasK(0.5 + 0.5 * Math.cos(G.dt * 7.2 * 2 * Math.PI / 0.62 + 0.8 * n1), 0.45); h = mix(h, 0.03 + 0.17 * c * smooth(0.5, 0.68, G.dt), G.wd); }
    return h;
  };
  const lumen = (x, y, z) => { const d = S(x, y, z); if (d > -0.42) return d + 0.9; return d + W() + fold(x, y, z); };     // <0 — просвет
  /** Глубины границ слоёв: [серозная, продольный, круговой, косой, подслизистая, слизистая, просвет] при толщине w. */
  const depths = w => { const e = Math.max(G.we, G.wd), ob = 0.12 * (1 - smooth(0.5, 0.68, G.t)) * (1 - smooth(0.1, 0.5, e)), sr = mix(0.07, 0.05, e), lo = mix(0.16, 0.13, e), sb = mix(0.17, 0.11, e), mu = mix(0.17, 0.13, e), ci = Math.max(0.05, w - sr - lo - ob - sb - mu); const d = [0, sr]; for (const q of [lo, ci, ob, sb, mu]) d.push(d[d.length - 1] + q); return d; };
  return { ax, es, du, S, W, G, fold, lumen, depths, OR, wT };
}
/** Лофт замкнутых колец точек → замкнутая сетка; ориентация исправляется по знаку объёма. */
function loft(rings, color, uv, open = false) {
  const N = rings.length, R = rings[0].length, pos = new Float32Array((N * R + 2) * 3), idx = [], col = new Float32Array(pos.length), uvA = new Float32Array((N * R + 2) * 2);
  rings.forEach((r, i) => r.forEach((p, j) => { pos.set(p, (i * R + j) * 3); col.set(color(i, j, p), (i * R + j) * 3); if (uv) uvA.set(uv(i, j, p), (i * R + j) * 2); }));
  for (let i = 1; i < N; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = i * R + (j + 1) % R, c = a - R, d = b - R; idx.push(c, d, b, c, b, a); }
  for (const [q, v, f] of [[0, N * R, 1], [N - 1, N * R + 1, 0]]) { const m = [0, 0, 0]; for (const p of rings[q]) for (let c = 0; c < 3; c++) m[c] += p[c] / R; pos.set(m, v * 3); col.set(col.slice(q * R * 3, q * R * 3 + 3), v * 3); for (let j = 0; j < R; j++) { const a = q * R + j, b = q * R + (j + 1) % R; if (f) idx.push(v, b, a); else if (!open) idx.push(v, a, b); } }
  let vol = 0; for (let t = 0; t < idx.length; t += 3) { const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3; vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]); }
  if (vol < 0) for (let t = 0; t < idx.length; t += 3) { const q = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = q; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvA, 2)); g.setIndex(new THREE.BufferAttribute(N * R > 65000 ? new Uint32Array(idx) : new Uint16Array(idx), 1)); g.computeVertexNormals(); return g;
}
const TONE = { card: '#E3A394', fund: '#F2BEB0', body: '#E2958B', ant: '#EDB59D', pyl: '#F2CBB0', eso: '#FAEFE8', duo: '#F0CDA6', ser: '#D9A79A' };
const LAY = [ // слои стенки: id, пресет, цвета, подъём на срезе
  ['stomach.serosa', { mat: 'gut', tex: 'organ', ts: 0.3, ta: 0.25, tb: 0.1 }, '#F7CDBD', '#EDB6A5', 0.02], ['stomach.muscle-long', { mat: 'muscle', ts: 0.5, ta: 0.6, tb: 0.7 }, '#CC6A5C', '#A9483F', 0.05], ['stomach.muscle-circ', { mat: 'muscle', ts: 0.5, ta: 0.6, tb: 0.7 }, '#A03A3E', '#BE5A54', 0.02],
  ['stomach.muscle-obl', { mat: 'muscle', ts: 0.5, ta: 0.6, tb: 0.7 }, '#E09A7C', '#C06F58', 0.05], ['stomach.submucosa', { mat: 'ligament', tex: 'organ', uv: false, ts: 0.6, ta: 0.4, tb: 0.25 }, '#F0DDBE', '#DDBF98', -0.01], ['stomach.mucosa', { mat: 'mucosa', ts: 1.5, ta: 0.25, tb: 0.16 }, '#E39A8E', '#D07A70', 0.05]];

export async function buildDetail(ctx, name) {
  if (name !== 'stomach') return;
  const F = gastricField(), { S, W, G, ax, es, du, lumen, depths, OR, wT } = F, T = pal(TONE);
  // перистальтическая волна: кольцевая перетяжка в антральном отделе, общая для всех слоёв
  const wave = (x, y, z) => { if (x > 1 && y > -2.5) return [0, 0, 0]; const d = ax(x, y, z), w = Math.exp(-(((ax.t - 0.765) / 0.045) ** 2)) * smooth(2.2, 0.3, d); if (w < 1e-3) return [0, 0, 0]; const c = ax.frame(ax.t).p; return [(c[0] - x) * 0.24 * w, (c[1] - y) * 0.24 * w, (c[2] - z) * 0.24 * w]; };
  const AN = { wave: 'peristalsis', morph: true }, put = (id, g, o) => ctx.add(id, morph(g, wave), { anim: AN, ...o });
  ctx.set({ view: { az: 9, el: 5 } });

  // ───────── задняя половина: слизистая со складками изнутри, серозная снаружи
  await ctx.step('Слизистая и складки');
  const zl = Z0 - 0.05, ends = (x, y, r) => { if (y > 7.3) r = Math.max(r, (y - YTOP) * 0.95 - (x + 5.3) * 0.33); if (x < -8.5 && y > 1) r = Math.max(r, y - 1.75); return r; };
  // полость: сплошная среда вокруг просвета, строится только поверхность слизистой (открыта в плоскости среза, край закрыт лентами слоёв)
  const cav = (x, y, z) => { const d = S(x, y, z); if (d > 0.35) return -5; const q = d + W(); return ends(x, y, q > 0.1 ? -q : q < -0.66 ? -q - 0.5 : -(q + F.fold(x, y, z))); };
  const zz = (x, y, z) => 0.13 * Math.sin(Math.atan2(es.v, es.u) * 9) + 0.12 * noise(x * 2.2, y * 2.2, z * 2.2);
  const inner = (x, y, z) => { // цвет слизистой по отделам; вызывать после S
    const t = G.t, rc = Math.hypot(x - OR[0], y - OR[1], z - OR[2]), n = noise(x * 0.9, y * 0.9, z * 0.9); let c = mixC(T.fund, T.body, smooth(4.9, 3.5, y + 0.15 * (x - 1) + 0.3 * n)); c = mixC(c, T.ant, smooth(0.63, 0.71, t + 0.012 * n)); c = mixC(c, T.pyl, smooth(0.87, 0.93, t)); c = mixC(c, T.card, smooth(2.35, 1.7, rc + 0.2 * n) * 0.9);
    if (G.we > 0) c = mixC(c, T.eso, smooth(0.012, -0.012, G.et - 0.67 + 0.4 * zz(x, y, z)) * smooth(0.3, 0.6, G.we)); if (G.wd > 0) c = mixC(c, T.duo, smooth(0.1, 0.17, G.dt) * G.wd); return c; };
  const bowl = sculpt(cav, { bounds: [-12.8, -8.4, -3.3, 4.8, 8.9, zl], cell: 0.094, pad: 0, lip: 1.22, ao: false, color: (x, y, z) => { const d = S(x, y, z); const h = F.fold(x, y, z), H = 0.42 * (1 - smooth(0.6, 0.75, G.t) * 0.55), k = clamp(h / H), c = inner(x, y, z); return shade(mixC(c, [1, 0.72, 0.66], 0.16 * smooth(0.75, 1, k)), mix(0.64 + 0.36 * smooth(-0.05, 0.7, k), 0.88 + 0.12 * k, Math.max(G.we, G.wd)) * (0.88 + 0.12 * smooth(-2.6, 0.1, z))); } });
  const zone = (x, y, z) => { const d = S(x, y, z); if (d > -0.25 || (z > zl - 0.14 && Math.abs(d + W() + F.fold(x, y, z)) > (z > zl - 0.03 ? 0.025 : 0.1)) || ends(x, y, -9) > -0.03) return null; if (G.wd > 0.5) return G.dt > 0.12 ? 'duodenum' : 'pylorus'; if (G.we > 0.4 && G.et < 0.67 - 0.4 * zz(x, y, z)) return 'esophagus'; if (Math.hypot(x - OR[0], y - OR[1], z - OR[2]) < 2.0) return 'cardia'; if (G.t > 0.9) return 'pylorus'; if (G.t > 0.67) return 'antrum'; if (y + 0.15 * (x - 1) > 4.2) return 'fundus'; const a = Math.abs(Math.atan2(ax.v / ax.b, ax.u / ax.a)); return a > 1.0 && F.fold(x, y, z) > 0.2 ? 'rugae' : 'body'; };
  const parts = split(bowl, zone), on = (x, y) => { let z = -3.4; for (let q = Z0; q > -3.4; q -= 0.02) if (lumen(x, y, q) > 0) { z = q; break; } return [x, y, z + 0.03]; };
  const pins = { fundus: on(1.4, 6.3), body: on(-1.9, -0.6), rugae: on(1.7, 1.6), cardia: on(-1.6, 3.4), antrum: on(-5.4, -5.3), pylorus: on(-8.75, -3.35), esophagus: on(-4.3, 6.2), duodenum: on(-10.4, -0.9) };
  for (const k of ['fundus', 'body', 'rugae', 'cardia', 'antrum', 'pylorus', 'esophagus', 'duodenum']) if (parts[k]) put('stomach.' + k, parts[k], { mat: 'mucosa', color: '#ffffff', ts: 1.5, ta: 0.25, tb: 0.16, pin: pins[k] });
  const back = sculpt((x, y, z) => { const d = S(x, y, z); return ends(x, y, Math.max(d + 0.006 * noise(x * 2, y * 2, z * 2), -d - 0.3, z - zl)); }, { bounds: [-12.8, -8.4, -3.3, 4.8, 8.9, zl], cell: 0.16, lip: 2, ao: { r: 2, k: 0.35 }, color: (x, y, z) => mixC(T.ser, hex('#C58C80'), 0.5 + 0.5 * noise(x * 0.6, y * 0.6, z * 0.6)) });
  put('stomach.serosa', back, { mat: 'gut', color: '#ffffff', ts: 0.16 });

  // ───────── контур фронтального среза и ленты слоёв
  await ctx.step('Слои стенки на срезе');
  const g2 = (x, y) => { const e = 0.02, gx = S(x + e, y, Z0) - S(x - e, y, Z0), gy = S(x, y + e, Z0) - S(x, y - e, Z0), l = Math.hypot(gx, gy) || 1; return [gx / l, gy / l, l / (2 * e)]; };
  const snap = (x, y) => { let g; for (let q = 0; q < 4; q++) { g = g2(x, y); const d = S(x, y, Z0) / Math.max(0.4, g[2]); x -= g[0] * d; y -= g[1] * d; } return [x, y, g[0], g[1]]; };
  const trace = (x, y, dir) => { // обход внешнего контура от пищевода к луковице; шаг мельче во входящих углах
    const out = []; let p = snap(x, y); for (let q = 0; q < 1500; q++) { out.push(p); let h = 0.075; let n = snap(p[0] - p[3] * dir * h, p[1] + p[2] * dir * h); const turn = Math.abs(p[2] * n[3] - p[3] * n[2]); if (turn > 0.06) n = snap(p[0] - p[3] * dir * h * 0.35, p[1] + p[2] * dir * h * 0.35); p = n; if (p[0] < -8.5 && p[1] > 1.72 && q > 40) break; } return out; };
  const e0 = es.frame(0.06), sideR = add(e0.p, mul(e0.b, -1.1)), sideL = add(e0.p, mul(e0.b, 1.1)), tr = [trace(sideR[0], sideR[1], -1), trace(sideL[0], sideL[1], 1)];
  // для каждой точки контура: внутренняя нормаль, границы слоёв, глубина просвета с учётом складок, отдел
  const edge = tr.map(c0 => { let c = c0; for (let q = 0; q < 14; q++) c = c.map((p, i) => i && i < c.length - 1 ? [(c[i - 1][0] + 2 * p[0] + c[i + 1][0]) / 4, (c[i - 1][1] + 2 * p[1] + c[i + 1][1]) / 4, p[2], p[3]] : p);
    let nn = c.map((p, i) => { const a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, sg = ((b[1] - a[1]) * p[2] - (b[0] - a[0]) * p[3]) > 0 ? 1 : -1; return [sg * (b[1] - a[1]) / l, -sg * (b[0] - a[0]) / l]; }); for (let q = 0; q < 10; q++) nn = nn.map((n, i) => { const a = nn[Math.max(0, i - 1)], b = nn[Math.min(nn.length - 1, i + 1)]; const x = a[0] + 2 * n[0] + b[0], y = a[1] + 2 * n[1] + b[1], l = Math.hypot(x, y); return [x / l, y / l]; }); c = c.map((p, i) => [p[0], p[1], nn[i][0], nn[i][1]]);
    let s = 0; const E = c.map((p, i) => { if (i) s += Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1]); S(p[0], p[1], Z0); const w = W(), D = depths(w), info = { t: G.t, we: G.we, wd: G.wd, et: G.et, dt: G.dt }; let l = w * 0.8; while (l < w + 0.75 && lumen(p[0] - p[2] * l, p[1] - p[3] * l, Z0) > 0) l += 0.03; return { p, s, w, D, l, ...info }; }); for (let q = 0; q < 2; q++) { const l = E.map(e => e.l); E.forEach((e, i) => { e.l = (l[Math.max(0, i - 1)] + 2 * l[i] + l[Math.min(l.length - 1, i + 1)]) / 4; }); } return E; });
  const region = e => e.wd > 0.5 && e.dt > 0.12 ? 'duodenum' : e.we > 0.4 && e.et < 0.67 ? 'esophagus' : e.t > 0.9 || e.wd > 0.5 ? 'pylorus' : 'gaster';
  const ribbon = (E, k) => { // k — слой; кольцо профиля: (глубина, z)
    const lift = LAY[k][4], rings = E.map((e, i) => { const x = Math.max(0, e.l - e.w), dA = e.D[k] + (k === 5 ? x * 0.62 : 0), dB = k === 5 ? e.l + 0.06 : e.D[k + 1] + (k === 4 ? x * 0.62 : 0), a = dA + 0.012, b = Math.max(a + 0.004, dB - 0.012), m = (a + b) / 2, r = (b - a) * 0.22, bu = k === 2 ? 0.045 * Math.abs(Math.sin(e.s * 11 + 1.5 * noise(e.s, 1, 2))) : k === 1 || k === 3 ? 0.012 * noise(e.s * 2, k, 1) : 0.02 * noise(e.s * 1.6, k * 3, 1), z = Z0 + lift, P = (d, zz) => [e.p[0] - e.p[2] * d, e.p[1] - e.p[3] * d, zz]; return [P(a, Z0 - 0.16), P(a, z - 0.03), P(a + r, z + 0.012 + bu * 0.7), P(m, z + 0.03 + bu), P(b - r, z + 0.012 + bu * 0.7), P(b, z - 0.03), P(b, Z0 - (k === 5 ? 0.3 : 0.16))]; });
    const A = hex(LAY[k][2]), B = hex(LAY[k][3]), u7 = [0, 0.05, 0.25, 0.5, 0.75, 0.95, 1]; return loft(rings, (i, j, p) => { const e = E[i]; if (k === 5) { S(p[0], p[1], Math.min(p[2], Z0)); const c = inner(p[0], p[1], Z0); return shade(mixC(c, A, 0.35), 0.86 + 0.14 * u7[j]); } const v = k === 2 ? 0.5 + 0.5 * Math.cos(e.s * 22 + 3 * noise(e.s, 1, 2)) : 0.5 + 0.8 * noise(p[0] * 1.8, p[1] * 1.8, k); return mixC(A, B, clamp(v)); }, (i, j) => [u7[j] * (E[i].D[k + 1] - E[i].D[k]) + k * 0.37, k === 2 ? 0.4 : Math.abs((E[i].s * 0.42 + 1) % 2 - 1) / 0.42]);
  };
  const slice = (g, R, key) => { const I = g.index.array, by = {}, nr = g.attributes.position.count - 2; for (let t = 0; t < I.length; t += 3) { const v = Math.min(I[t], I[t + 1], I[t + 2]), q = Math.floor(Math.min(v, nr - 1) / R), k = key(q); (by[k] ||= []).push(I[t], I[t + 1], I[t + 2]); } return Object.entries(by).map(([k, ix]) => { const o = g.clone(); o.setIndex(ix); return [k, split(o, () => 'a').a]; }); };
  const rib = {}; for (const E of edge) for (let k = 0; k < 6; k++) for (const [rg, g] of slice(ribbon(E, k), 7, q => region(E[q]))) { const id = rg === 'gaster' || (rg === 'pylorus' && k !== 2) ? LAY[k][0] : 'stomach.' + rg; (rib[id + '|' + k] ||= []).push(g); }
  for (const q in rib) { const [id, k] = q.split('|'); put(id, merge(rib[q]), { ...LAY[k][1], color: '#ffffff', ...(id === 'stomach.muscle-circ' || id === 'stomach.pylorus' ? { tex: 'fat', uv: false, ts: 1.6, ta: 0.35, tb: 0.35 } : {}) }); }

  // ───────── сохранённый лоскут передней стенки: ступенчатое послойное препарирование
  await ctx.step('Послойное окно');
  const t0 = 0.2, t1 = 0.665, NT = 92, NA = 60, Amax = 2.3, base = t => 0.98 * smooth(t0, 0.4, t) * smooth(t1, 0.5, t), env = t => Math.sqrt(smooth(t0, 0.36, t) * smooth(t1, 0.54, t)), stp = [0, 0.24, 0.47, 0.7, 0.9, 1.06];
  const Pg = [], Ng = []; for (let i = 0; i <= NT; i++) { const t = mix(t0, t1, i / NT), f = ax.frame(t), st = Math.asin(clamp(Z0 / f.c)); for (let j = 0; j <= NA; j++) { const a = Math.PI - st - Amax * j / NA, d = add(mul(f.b, Math.cos(a) * f.a), mul(f.n, Math.sin(a) * f.c)); let p = add(f.p, d); if (j) p = project(S, p, 0, 2); const n = gradient(S, p[0], p[1], Math.max(p[2], Z0 - 0.1), 0.06); if (j === 0) { const l = Math.hypot(n[0], n[1]); n[0] /= l; n[1] /= l; n[2] = 0; p[2] = Z0; } Pg.push(p); Ng.push([n[0], n[1], n[2]]); } }
  const flapP = (i, w, d) => { const f = clamp(w / Amax) * NA, j = Math.min(NA - 1, Math.floor(f)), h = f - j, q = i * (NA + 1) + j, p = lerp3(Pg[q], Pg[q + 1], h), n = norm(lerp3(Ng[q], Ng[q + 1], h)); return [p[0] - n[0] * d, p[1] - n[1] * d, p[2] - n[2] * d]; };
  const Ak = (k, t) => { const e = env(t); return Math.max(0.012 + k * 0.004, base(t) + stp[k] * e + 0.03 * e * (noise(t * 26, k * 5.1, 2) + 0.6 * noise(t * 60, k * 3.3, 7))); }, LEN = 19.4;
  const flap = k => {
    const J = [30, 40, 48, 54, 58, 60][k], In = k === 5 ? J : 10, rings = [], uv = [], cols = [], A = hex(LAY[k][2]), B = hex(LAY[k][3]);
    for (let i = 0; i <= NT; i++) { const t = mix(t0, t1, i / NT), s = (t - t0) * LEN, aM = Ak(k, t), f = ax.frame(t), R = (f.a + f.c) / 2; S(...f.p); const wg = wT(t), D = depths(wg), ring = [], ru = [], rc = [], d0 = D[k], d1 = k === 5 ? 0 : D[k + 1];
      const rel = w => { const arc = w * R; if (k === 1) return 0.022 * Math.sin(arc * 13 + 2.2 * noise(s * 0.5, arc * 0.7, 3)) * smooth(0, 0.2, w); if (k === 2) return 0.03 * Math.sin(s * 15 + 2 * noise(s * 0.6, arc * 0.4, 9)); if (k === 3) return 0.026 * Math.sin((arc * 0.75 - s * 0.66) * 13 + 2 * noise(s * 0.5, arc * 0.5, 5)); return 0.006 * noise(s * 1.4, arc * 1.4, k); };
      const curl = w => 0.05 * Math.exp(-(aM - w) * R / 0.16) * env(t);
      const uvf = w => { const arc = w * R; return k === 2 ? [s + 0.1 * noise(arc, s, 1), arc * 0.33] : k === 3 ? [arc * 0.75 - s * 0.66, 0.2 + (arc * 0.66 + s * 0.75) * 0.17] : [arc, 0.2 + s * 0.2]; };
      const cl = (w, e) => { const arc = w * R, v = k === 1 ? 0.5 + 0.5 * Math.sin(arc * 13 + 2.2 * noise(s * 0.5, arc * 0.7, 3)) : k === 2 ? 0.5 + 0.5 * Math.sin(s * 15 + 2 * noise(s * 0.6, arc * 0.4, 9)) : k === 3 ? 0.5 + 0.5 * Math.sin((arc * 0.75 - s * 0.66) * 13 + 2 * noise(s * 0.5, arc * 0.5, 5)) : 0.5 + 0.7 * noise(s * 0.8, arc * 0.8, k); const lim = k ? Ak(k - 1, t) : 0, sh = k ? 0.55 + 0.45 * smooth(0, 0.35, (w - lim) * R) : 1; return shade(mixC(A, B, clamp(v) * 0.75), e * sh); };
      const push = (p, w, e) => { ring.push(p); ru.push(uvf(w)); rc.push(cl(w, e)); };
      for (let j = 0; j <= J; j++) { const w = aM * j / J; push(flapP(i, w, d0 + 0.012 - rel(w) - curl(w)), w, 1); }
      const inn = w => { if (k < 5) return d1 - 0.012 - curl(w) * 0.6; const q = flapP(i, w, wg); S(...q); return wg + F.fold(...q); }, dE = inn(aM); push(flapP(i, aM + 0.012, mix(d0 - 0.03, dE, 0.3)), aM, 0.92); push(flapP(i, aM + 0.012, mix(d0 - 0.03, dE, 0.7)), aM, 0.85);
      for (let j = In; j >= 0; j--) { const w = aM * j / In, q = flapP(i, w, inn(w)); push(q, w, 0.8); if (k === 5) { S(...q); rc[rc.length - 1] = shade(inner(...q), 0.62 + 0.38 * smooth(0, 0.35, F.fold(...q))); } }
      rings.push(ring); uv.push(ru); cols.push(rc); }
    return loft(rings, (i, j) => cols[i][j], (i, j) => uv[i][j]);
  };
  for (let k = 0; k < 6; k++) { const t = 0.45, wm = k ? (Ak(k - 1, t) + Ak(k, t)) / 2 : base(t) * 0.75; put(LAY[k][0], flap(k), { ...LAY[k][1], color: '#ffffff', pin: flapP(Math.round((t - t0) / (t1 - t0) * NT), wm, depths(wT(t))[k] - 0.02) }); }

  // ───────── кривизны: край малого и большого сальника, аркады артерий и вен
  await ctx.step('Сосудистые аркады');
  const run = (E, t0, t1, off, wob, seed, z = 0) => { // путь вдоль контура на расстоянии off снаружи
    const a = E.filter(e => e.we < 0.6 && e.wd < 0.5 && e.t >= t0 && e.t <= t1), n = Math.round((a[a.length - 1].s - a[0].s) / 0.16), out = []; let q = 0; for (let i = 0; i <= n; i++) { const s = mix(a[0].s, a[a.length - 1].s, i / n); while (q < a.length - 2 && a[q + 1].s < s) q++; const e = a[q], w = off + wob * (Math.sin(s * 1.9 + seed) + 0.6 * Math.sin(s * 3.7 + seed * 2)); out.push([e.p[0] + e.p[2] * w, e.p[1] + e.p[3] * w, z + 0.05 * Math.sin(s * 2.3 + seed)]); } for (let k = 0; k < 40; k++) for (let i = 1; i < out.length - 1; i++) out[i] = lerp3(out[i], lerp3(out[i - 1], out[i + 1], 0.5), 0.5); return spline(out, out.length - 1); };
  const [EA, EB] = edge, omentum = (E, a, b, w0, seed) => { // уплощённая дольчатая жировая полоса с фестончатым краем, растёт прямо от стенки
    const A = E.filter(e => e.we < 0.6 && e.wd < 0.5 && e.t >= a && e.t <= b), st = 2, B = A.filter((_, i) => i % st === 0), M = B.length, R = 44, s0 = B[0].s, s1 = B[M - 1].s, lb = [];
    const rings = B.map((e, i) => { const u = (e.s - s0) / (s1 - s0), en = Math.min(smooth(0, 0.06, u), smooth(1, 0.94, u)) ** 0.6, w = w0 * (0.55 + 0.45 * en) * (1 + 0.13 * noise(e.s * 1.15, 1, seed) + 0.07 * noise(e.s * 2.9, 5, seed)); return Array.from({ length: R }, (_, j) => { const th = j / R * 2 * Math.PI, c = Math.cos(th), sn = Math.sin(th), r = 1 / Math.pow(Math.pow(Math.abs(c), 2.8) + Math.pow(Math.abs(sn), 2.8), 1 / 2.8), o = -0.06 + w * (0.5 + 0.5 * sn * r), th0 = (0.2 + 0.05 * en) * (1 - 0.35 * (o / w)); const x = e.p[0] + e.p[2] * o, y = e.p[1] + e.p[3] * o, q = 0.3 * noise(x, y, seed), [d1, d2] = worley(x * 1.7 + q, y * 1.7 - q, c * 0.6 + seed), l = Math.sqrt(clamp((d2 - d1) * 1.6)); lb.push(l); return [x + e.p[2] * 0.05 * (l - 0.5) * sn, y + e.p[3] * 0.05 * (l - 0.5) * sn, -0.27 + c * r * th0 + Math.sign(c) * 0.1 * (l - 0.6) * Math.min(1, Math.abs(c) * 3)]; }); });
    const a1 = hex('#FAEBC4'), a2 = hex('#E0B672'); return loft(rings, (i, j, q) => mixC(a2, a1, clamp(0.1 + 0.95 * lb[i * R + j] + 0.2 * noise(q[0], q[1], q[2])))); };
  const pinU = (E, t, off) => { const e = E.find(e => e.we < 0.4 && e.t >= t); return [e.p[0] + e.p[2] * off, e.p[1] + e.p[3] * off, -0.02]; };
  put('stomach.curv-minor', omentum(EB, 0.22, 0.93, 1.25, 3), { mat: 'fat', color: '#ffffff', tex: 'organ', ts: 0.5, ta: 0.3, tb: 0.15, pin: pinU(EB, 0.62, 0.9) }); put('stomach.curv-major', omentum(EA, 0.13, 0.93, 1.4, 8), { mat: 'fat', color: '#ffffff', tex: 'organ', ts: 0.5, ta: 0.3, tb: 0.15, pin: pinU(EA, 0.7, 1.0) });
  const Ar = [], Ve = [], rr = rng(21), brs = (E, path, list, r0) => { // веточки от аркады к стенке: раздваиваются и уходят под серозную оболочку
    for (let i = 4; i < path.length - 3; i += 4 + Math.floor(rr() * 6)) { const p = path[i], one = rr() < 0.45 ? (rr() < 0.5 ? 1 : -1) : 0; let b = null, bd = 9; for (const e of E) { const d = Math.hypot(e.p[0] - p[0], e.p[1] - p[1]); if (d < bd) { bd = d; b = e; } } const tg = [-b.p[3], b.p[2]], k = (rr() - 0.5) * 0.9, sp = 0.14 + 0.16 * rr(), m = [p[0] - b.p[2] * bd * 0.5 + tg[0] * k * 0.5, p[1] - b.p[3] * bd * 0.5 + tg[1] * k * 0.5, 0.1]; for (const s of [1, -1]) { if (one === s) continue; const e = [b.p[0] - b.p[2] * 0.03 + tg[0] * (k + s * sp), b.p[1] - b.p[3] * 0.03 + tg[1] * (k + s * sp), 0.02 + 0.16 * rr()]; list.push([[p, m, lerp3(m, e, 0.6), e], u => r0 * (1 - 0.45 * u), { radial: 7, step: 0.12 }]); } } };
  const main = (E, a, b, off, list, r, seed) => { const q = run(E, a, b, off, 0.16, seed, 0.12); list.push([q, u => r * (0.85 + 0.15 * Math.cos(u * 6.28)), { raw: true, radial: 12 }]); return q; };
  const aB = main(EB, 0.2, 0.92, 0.5, Ar, 0.12, 1), vB = main(EB, 0.22, 0.9, 0.82, Ve, 0.15, 4), aA = main(EA, 0.12, 0.92, 0.52, Ar, 0.13, 2), vA = main(EA, 0.14, 0.9, 0.88, Ve, 0.165, 5); brs(EB, aB, Ar, 0.06); brs(EB, vB, Ve, 0.065); brs(EA, aA, Ar, 0.065); brs(EA, vA, Ve, 0.07);
  // продолжение веточек по серозной оболочке лоскута и сосуды подслизистой в «окне»
  const onFlap = (k, t, w, up) => { const i = clamp((t - t0) / (t1 - t0)) * NT, i0 = Math.min(NT - 1, Math.floor(i)), d = depths(wT(t))[k] - up; return lerp3(flapP(i0, w, d), flapP(i0 + 1, w, d), i - i0); };
  const tree = (list, k, ta, wa, wb, r, seed, up) => { const q = rng(seed), go = (t, w, dt, r, lv) => { const n = 9, L = (wb - wa) * (lv ? 0.36 : 0.5), pts = [], ph = q() * 6; for (let i = 0; i <= n; i++) { const u = i / n, T = clamp(t + dt * u + 0.004 * Math.sin(u * 7 + ph), t0 + 0.02, t1 - 0.02), w1 = w + L * u; if (w1 > (k ? Ak(k, T) - 0.02 : base(T) - 0.04)) break; pts.push([T, w1]); } if (pts.length < 4) return; list.push([pts.map(p => onFlap(k, p[0], p[1], up)), u => r * (1 - 0.4 * u), { raw: true, radial: 7 }]); if (lv < 2 && r > 0.012 && pts.length > n) { const e = pts[n], m = pts[4]; go(e[0], e[1], dt + 0.018 + 0.014 * q(), r * 0.62, lv + 1); go(e[0], e[1], dt - 0.016 - 0.014 * q(), r * 0.58, lv + 1); if (lv < 2) go(m[0], m[1], dt + (q() > 0.5 ? 0.034 : -0.034), r * 0.45, lv + 2); } }; go(ta, wa, (q() - 0.5) * 0.02, r, 0); };
  G.t = 0.4; G.we = G.wd = 0; for (const [t, sd] of [[0.33, 3], [0.405, 5], [0.48, 7], [0.55, 11]]) { const lim = base(t) - 0.1; if (lim < 0.25) continue; tree(Ar, 0, t, 0.02, lim, 0.05, sd, 0.03); tree(Ve, 0, t + 0.014, 0.02, lim, 0.055, sd + 50, 0.03); }
  for (const [t, sd] of [[0.36, 4], [0.45, 6], [0.53, 9]]) { const a = Ak(3, t) + 0.02, b = Ak(4, t) - 0.02; tree(Ar, 4, t, a, b, 0.032, sd, 0.02); tree(Ve, 4, t + 0.02, a, b, 0.038, sd + 9, 0.02); }
  const fl = { len: 5, speed: 0.55, width: 0.4 }; put('stomach.vessels', tubes(Ar), { mat: 'artery', flow: { ...fl, color: '#FF9A7A' }, pin: add(aA[Math.floor(aA.length * 0.3)], [0, 0, 0.13]) }); put('stomach.vessels', tubes(Ve), { mat: 'vein', flow: { ...fl, color: '#8FC2FF', dir: -1, speed: 0.35 } });

  await ctx.step('Блок стенки: слои'); wallBlock(ctx);
  await ctx.step('Блок стенки: железы'); wallGlands(ctx);
  // лупа: кольцо на стенке большой кривизны и лучи к углам блока
  const le = EA.find(e => e.t > 0.13 && e.p[1] < 3.2), lc = [le.p[0] - le.p[2] * 0.42, le.p[1] - le.p[3] * 0.42, Z0 + 0.12], ring = Array.from({ length: 49 }, (_, i) => { const a = i / 48 * 2 * Math.PI; return [lc[0] + 0.78 * Math.cos(a), lc[1] + 0.78 * Math.sin(a), lc[2]]; }), deco = { mat: 'glow', color: '#8FD8FF', opacity: 0.75, pickable: false };
  ctx.add('stomach.mucosa', merge([tube(ring, 0.045, { raw: true, closed: true, radial: 8 }), ...[[BX0, BT - 0.05], [BX0, BB + 0.05]].map(([x, y]) => { const a = Math.atan2(y - lc[1], x - lc[0]); return tube([[lc[0] + 0.78 * Math.cos(a), lc[1] + 0.78 * Math.sin(a), lc[2]], lerp3([lc[0], lc[1], lc[2]], [x, y, BZ1], 0.6), [x - 0.03, y, BZ1 + 0.02]], 0.02, { radial: 6, seg: 24 }); })]), deco);
  // пищевые частицы вдоль желудочной дорожки; моторика
  const lane = [[-5.3, 8.4, -0.35], [-4.6, 6.8, -0.4], [-3.6, 5.1, -0.45], [-2.3, 3.7, -0.5], [-1.5, 1.6, -0.9], [-1.7, -0.8, -1.0], [-2.7, -2.9, -0.8], [-4.4, -4.6, -0.5], [-6.3, -4.9, -0.35], [-8.0, -4.0, -0.15], [-9.0, -3.0, -0.1], [-10.0, -1.7, -0.5], [-10.6, 0.2, -0.6], [-10.7, 1.6, -0.6]];
  ctx.flow({ id: 'stomach.body', pts: lane, n: 46, speed: 1.1, size: 0.1, color: '#E9C27A', spread: 0.34, shape: 'dot', glow: 0.25 });
  ctx.flow({ id: 'stomach.antrum', pts: lane.slice(0, 11), n: 26, speed: 0.8, size: 0.06, color: '#C9E6A0', spread: 0.55, shape: 'dot', glow: 0.3 });
}

// ───────── увеличенный блок стенки
const BX0 = 6.2, BX1 = 12.9, BT = 4.75, BB = -4.3, BZ0 = -2.0, BZ1 = 1.55, GS = 0.84;              // габариты блока, шаг желёз
const BY = [4.75, 0.55, 0.18, -1.3, -1.92, -2.98, -3.86, -4.3];                                        // границы: верх слизистой, мышечная пластинка, подслизистая, косой, круговой, продольный, серозная, низ
const pitAt = (i, j) => [BX0 + 0.41 + i * GS + 0.06 * (hash1(i, j) - 0.5) * (j ? 2 : 1), BZ1 - j * GS + (j ? 0.1 * (hash1(i, j + 7) - 0.5) : 0)];
const pitR = y => 0.17 + 0.13 * smooth(BT - 0.75, BT + 0.02, y) - 0.05 * smooth(BT - 0.95, BT - 1.35, y);
const gAxis = (i, y) => 0.055 * Math.sin(y * 2.3 + i * 1.9) + 0.03 * Math.sin(y * 5.1 + i);
/** Слой блока: боковая поверхность — стопка горизонтальных колец по периметру; relief(x,y,z,nx,nz) — рельеф наружу. */
function plateMesh(y1, y0, o) {
  const st = o.step || 0.062, gx = o.grow || 0, X0 = BX0 - gx, X1 = BX1 + gx, Z1 = BZ1 + gx, r = 0.06, per = []; // обход: перёд → правый бок → зад → левый бок
  const line = (ax, az, bx, bz, nx, nz) => { const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / st)); for (let i = 0; i < n; i++) per.push([mix(ax, bx, i / n), mix(az, bz, i / n), nx, nz]); }, k = 0.707, q = r * 0.3;
  line(X0 + r, Z1, X1 - r, Z1, 0, 1); per.push([X1 - r, Z1, 0.3, 0.95], [X1 - q, Z1 - q, k, k]); line(X1, Z1 - r, X1, BZ0 + r, 1, 0); per.push([X1 - q, BZ0 + q, k, -k]); { const n = 24; for (let i = 0; i <= n; i++) per.push([mix(X1 - r, X0 + r, i / n), BZ0, 0, -1]); } per.push([X0 + q, BZ0 + q, -k, -k]); line(X0, BZ0 + r, X0, Z1 - r, -1, 0); per.push([X0 + q, Z1 - q, -k, k]);
  const rows = Math.max(3, Math.round((y1 - y0) / st)), rings = []; for (let i = 0; i <= rows; i++) { const u = i / rows, ed = 0.05 * Math.pow(Math.abs(u * 2 - 1), o.flatTop && u > 0.5 ? 40 : 10); rings.push(per.map(([x, z, nx, nz]) => { const yt = o.top ? o.top(x, z) : y1, yb = o.bot ? o.bot(x, z) : y0, y = mix(yb + 0.01, yt - 0.01, u), d = o.relief(x, y, z, nx, nz) - ed; return [x + nx * d, y, z + nz * d]; })); }
  return loft(rings, (i, j, p) => o.color(p[0], p[1], p[2], per[j][2], per[j][3]), o.uv ? (i, j, p) => o.uv(p[0], p[1], p[2], per[j][2], per[j][3]) : null, o.flatTop);
}
function wallBlock(ctx) {
  const wavy = (a, y) => (x, z) => y + a * Math.sin(x * 1.6) + a * 0.8 * noise(x * 0.9, 1, z), w1 = wavy(0.05, BY[1]), w2 = wavy(0.05, BY[2]), C = pal({ lp: '#F3CCBE', lp2: '#E5AB9D', ep: '#F6D8CA', ep2: '#E3A39A', pit: '#C9736C' });
  const near = (x, z) => { const i = Math.round((x - BX0 - 0.41) / GS), j = Math.round((BZ1 - z) / GS); let b = 9; near.i = i; near.j = j; for (let a = i - 1; a <= i + 1; a++) for (let c = Math.max(0, j - 1); c <= j + 1; c++) { const [px, pz] = pitAt(a, c), d = Math.hypot(x - px, z - pz); if (d < b) { b = d; near.i = a; near.j = c; } } return b; };
  // верх слизистой: поле высот с ямочками; боковины — с ложами желёз
  const topY = (x, z) => { const r = near(x, z); return BT + 0.05 * noise(x * 1.3, 2, z * 1.3) + 0.035 * Math.cos(Math.min(1, r / 0.55) * Math.PI) * -1 - 1.05 * (1 - smooth(0.1, 0.33, r)) ** 0.8 * smooth(BZ0 + 0.1, BZ0 + 0.6, z); };
  const lpRel = (x, y, z, nx, nz) => { let d = 0.012 * noise(x * 5, y * 1.7, z * 5); if (nz > 0.9 || Math.abs(nx) > 0.9) { let b = 9; if (nz > 0.9) for (let i = 0; i < 8; i++) { const [px] = pitAt(i, 0), a = Math.abs(x - px - gAxis(i, y) * smooth(BT - 1.0, BT - 1.5, y)); b = Math.min(b, a); } else for (let j = 1; j < 4; j++) { const a = Math.abs(z - (BZ1 - j * GS - 0.02 + gAxis((nx > 0 ? 40 : 60) + j, y))); b = Math.min(b, a); } const R = 0.34 * smooth(BY[1] + 0.12, BY[1] + 0.3, y); if (b < R) d -= Math.sqrt(R * R - b * b) * 0.95; } return d; };
  const lpc = (x, y, z) => { const c = mixC(C.lp, C.lp2, 0.5 + 0.6 * noise(x * 2.4, y * 0.9, z * 2.4)); return shade(c, 0.92); };
  const side = plateMesh(BY[0], BY[1], { top: topY, bot: w1, relief: lpRel, color: lpc, flatTop: true, step: 0.07 });
  const nx = 118, nz = 62, pos = [], nor = [], col = [], idx = []; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = mix(BX0, BX1, i / nx), z = mix(BZ0, BZ1, j / nz), y = topY(x, z), e = 0.03, r = near(x, z), cb = 0.6 * smooth(0.55, 0.1, worley(x * 9, 1, z * 9)[0]), n = norm([-(topY(x + e, z) - topY(x - e, z)) / (2 * e) + 0.3 * noise(x * 14, 1, z * 14), 1, -(topY(x, z + e) - topY(x, z - e)) / (2 * e) + 0.3 * noise(x * 14, 7, z * 14)]); pos.push(x, y - 0.012, z); nor.push(...n); const c = mixC(mixC(C.ep2, C.ep, 0.25 + cb + 0.3 * noise(x * 2, 1, z * 2)), C.pit, 0.85 * smooth(0.34, 0.16, r)); col.push(...shade(c, 0.55 + 0.45 * smooth(0.12, 0.36, r))); if (i && j) { const a = j * (nx + 1) + i, b = a - 1, c2 = a - nx - 1, d = c2 - 1; idx.push(d, b, a, d, a, c2); } }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); tg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3)); tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3)); tg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); tg.setIndex(idx);
  ctx.add('stomach.mucosa', merge([side, tg]), { mat: 'mucosa', color: '#ffffff', ts: 1.8, ta: 0.25, tb: 0.15, part: 'Собственная пластинка и ямочки', partLat: 'Lamina propria mucosae', pin: [BX0 + 3.8, BT, BZ1 - 0.9] });
  const tri = v => Math.abs((v * 0.17 + 1) % 2 - 1) / 0.17, mc = pal({ a: '#B9554F', b: '#E09480' });
  ctx.add('stomach.mucosa', plateMesh(BY[1], BY[2], { top: w1, bot: w2, grow: 0.03, step: 0.045, relief: (x, y, z) => 0.014 * Math.sin((y - w2(x, z)) * 52), color: (x, y, z) => mixC(mc.a, mc.b, smooth(0.17, 0.2, y - w2(x, z))), uv: (x, y, z, a, b) => [y * 1.5, tri(Math.abs(a) > 0.7 ? z : x)] }), { mat: 'muscle', color: '#ffffff', ts: 0.9, ta: 0.5, tb: 0.5, part: 'Мышечная пластинка', partLat: 'Lamina muscularis mucosae', pin: [BX0 + 5.9, 0.36, BZ1 + 0.03] });
  const fib = (x, y, z) => Math.sin(y * 15 + 2.6 * noise(x * 0.9, y * 1.1, z * 0.9) + 1.3 * Math.sin(x * 2.1 + z)), sc = pal({ a: '#F8EAD0', b: '#E0C39C', c: '#EFD6B0' });
  ctx.add('stomach.submucosa', plateMesh(BY[2], BY[3], { top: w2, grow: -0.02, relief: (x, y, z) => 0.026 * fib(x, y, z) + 0.04 * noise(x * 1.6, y * 1.6, z * 1.6), color: (x, y, z) => mixC(mixC(sc.b, sc.a, 0.5 + 0.5 * fib(x, y, z)), sc.c, 0.5 + 0.5 * noise(x, y, z)) }), { mat: 'ligament', color: '#ffffff', tex: 'organ', uv: false, ts: 0.9, ta: 0.25, tb: 0.2 });
  // мышечные слои: пучки с перегородками; ход волокон у каждого слоя свой
  const mus = (id, y1, y0, grow, dir, cA, cB, cx) => { const A = hex(cA), B = hex(cB), E = hex('#F0D2BE');
    const cell = (x, y, z) => { const p = dir === 'x' ? z : dir === 'z' ? x : (x - z) * 0.707, q = dir === 'x' ? x : dir === 'z' ? z : (x + z) * 0.707, w = 0.22 * noise(p, y, q * 0.35), [a, b] = worley(p * cx + w, y * cx * 1.05 + w * 0.6, q * 0.16); return b - a; };
    ctx.add(id, plateMesh(y1, y0, { grow, relief: (x, y, z) => 0.045 - 0.08 * smooth(0.24, 0.0, cell(x, y, z)), color: (x, y, z) => { const e = cell(x, y, z); return mixC(mixC(A, B, 0.5 + 0.6 * noise(x * 1.3, y * 2, z * 1.3)), E, 0.7 * smooth(0.09, 0.0, e)); }, uv: (x, y, z, a, c) => { const al = dir === 'x' ? x : dir === 'z' ? z : Math.abs(a) > 0.7 ? z : x, end = dir === 'x' ? Math.abs(a) : dir === 'z' ? Math.abs(c) : 0; return end > 0.75 ? [0.31, 0.31] : [y + (dir === 'd' ? 0.18 * al : 0), tri(al)]; } }), { mat: 'muscle', color: '#ffffff', ts: 0.8, ta: 0.55, tb: 0.55 }); };
  mus('stomach.muscle-obl', BY[3], BY[4], 0.02, 'd', '#E3A083', '#C97C63', 2.6); mus('stomach.muscle-circ', BY[4], BY[5], 0.0, 'z', '#A8403F', '#C4635A', 2.9); mus('stomach.muscle-long', BY[5], BY[6], 0.03, 'x', '#D07364', '#AE5046', 2.4);
  const c1 = hex('#F6DACD'), c2 = hex('#EED49F'); ctx.add('stomach.serosa', plateMesh(BY[6], BY[7], { grow: 0.02, step: 0.05, bot: (x, z) => BY[7] + 0.03 * noise(x, 0, z), relief: (x, y, z) => { if (y < BY[7] + 0.15) return 0.02; const [a, b] = worley(x * 3, y * 3, z * 3); return 0.07 * Math.sqrt(clamp((b - a) * 2)) - 0.03; }, color: (x, y, z) => mixC(c1, c2, smooth(BY[7] + 0.12, BY[7] + 0.18, y) * 0.9) }), { mat: 'gut', color: '#ffffff', tex: 'organ', ts: 0.4, ta: 0.25, tb: 0.1 });
  // сосуды блока: сплетение подслизистой, перфорирующие веточки, капилляры между железами
  const A = [], Ve = [], rr = rng(9), zf = BZ1 - 0.02, art = [], ven = []; for (let i = 0; i <= 30; i++) { const x = mix(BX0 - 0.02, BX1 + 0.02, i / 30); art.push([x, -0.42 + 0.13 * Math.sin(x * 1.5 + 1), zf + 0.04 * Math.sin(x * 2.2)]); ven.push([x, -0.86 + 0.12 * Math.sin(x * 1.3 + 2.4), zf + 0.03 * Math.sin(x * 1.7 + 1)]); }
  A.push([art, 0.125, { raw: true, radial: 14 }]); Ve.push([ven, 0.165, { raw: true, radial: 14 }]);
  for (let i = 0; i <= 8; i++) { const x = BX0 + 0.41 + (i - 0.5) * GS; if (x < BX0 + 0.05 || x > BX1 - 0.05) continue; const o = i & 1, L = o ? Ve : A, y0 = o ? ven : art, k = Math.round((x - BX0) / (BX1 - BX0) * 30), top = BT - 0.32, w = u => [x + 0.03 * Math.sin(u * 13 + i), 0, zf + 0.012]; const pts = [y0[k]]; if (o) pts.push(add(y0[k], [0.03, 0.14, 0.15]), add(y0[k], [0.02, 0.5, 0.17])); for (let u = 0; u <= 14; u++) { const q = w(u / 14); const yy = mix(0.05, top, u / 14); pts.push([q[0], yy, q[2] + 0.06 * smooth(-0.1, 0.1, yy) * smooth(1.1, 0.7, yy)]); } L.push([pts, t => mix(0.05, 0.026, t), { radial: 8, step: 0.14 }]); for (let u = 1; u < 7; u++) { const y = mix(0.6, top - 0.3, u / 7) + 0.2 * rr(), sd = u & 1 ? 1 : -1, q = w((y - 0.05) / (top - 0.05)); L.push([[[q[0], y, q[2]], [q[0] + sd * 0.09, y + 0.12, q[2] + 0.02], [q[0] + sd * 0.1, y + 0.38, q[2] + 0.01], [q[0] + sd * 0.02, y + 0.52, q[2]]], 0.021, { radial: 6, step: 0.1 }]); } }
  ctx.add('stomach.vessels', tubes(A), { mat: 'artery', part: 'Сосуды стенки', partLat: 'Plexus submucosus vasorum', flow: { len: 2.4, speed: 0.5, width: 0.4, color: '#FF9A7A' }, pin: add(art[20], [0, 0, 0.12]) }); ctx.add('stomach.vessels', tubes(Ve), { mat: 'vein', part: 'Сосуды стенки', partLat: 'Plexus submucosus vasorum', flow: { len: 2.4, speed: 0.4, width: 0.4, color: '#8FC2FF', dir: -1 } });
  // нервные сплетения: подслизистое и межмышечное (узелки с тяжами)
  const N = []; for (const [y, z0, k] of [[-1.17, 0.03, 3], [BY[5], 0.09, 5]]) { const p = []; for (let i = 0; i <= 26; i++) { const x = mix(BX0, BX1, i / 26); p.push([x, y + 0.045 * Math.sin(x * 2.7 + k), BZ1 + z0]); } N.push([p, t => 0.032 + 0.055 * Math.pow(0.5 + 0.5 * Math.cos(t * 2 * Math.PI * k), 7), { raw: true, radial: 9 }]); }
  ctx.add('stomach.submucosa', tubes(N), { mat: 'nerve', part: 'Нервные сплетения стенки', partLat: 'Plexus nervosus entericus', pin: [BX0 + 2.2, BY[5], BZ1 + 0.14] });
}
/** Железы в срезе: клетки пяти типов уложены вокруг просвета; ядра выступают на плоскости среза. */
function wallGlands(ctx) {
  const ico = d => { const g = new THREE.IcosahedronGeometry(1, d), p = g.attributes.position, m = new Map(), P = [], I = []; for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map(v => Math.round(v * 1e4)).join(); if (!m.has(k)) { m.set(k, P.length); P.push([p.getX(i), p.getY(i), p.getZ(i)]); } I.push(m.get(k)); } return { P, I }; }, B1 = ico(1), N1 = ico(1);
  const TY = { sup: ['Покровные мукоциты', 'Mucocyti superficiales', '#F7E2CF', '#E9C3AE'], neck: ['Шеечные мукоциты', 'Mucocyti cervicales', '#A9D8CF', '#74B5AE'], par: ['Париетальные клетки', 'Exocrinocyti parietales', '#F08F86', '#D9635E'], chief: ['Главные клетки', 'Exocrinocyti principales', '#A79BDC', '#7566B8'], endo: ['Эндокринные клетки', 'Endocrinocyti gastrici', '#F6D25E', '#DDA22E'] }, out = {}; for (const k in TY) out[k] = { pos: [], nor: [], col: [], idx: [], A: hex(TY[k][2]), B: hex(TY[k][3]) };
  const nuc = hex('#4B2E6E'), nuc2 = hex('#6E4A94');
  // клетка: центр c, базис (e — от просвета наружу, u — вдоль железы, f — к зрителю), полуоси; «квадратность» sq; передняя сторона срезана плоскостью cut
  const cell = (o, c, e, u, f, r, cut, seed, M = B1, two = null, dk = 1) => { const v0 = o.pos.length / 3, sh = 0.75 + 0.25 * hash1(seed, 3), j = 0.9 + 0.2 * hash1(seed, 5); for (const p of M.P) { const q = Math.pow(Math.abs(p[0]) ** 3 + Math.abs(p[1]) ** 3 + Math.abs(p[2]) ** 3, -1 / 3); let a = p[0] * mix(1, q, 0.75) * r[0] * j, b = p[1] * mix(1, q, 0.75) * r[1], d = p[2] * mix(1, q, 0.55) * r[2]; let na = p[0], nb = p[1], nd = p[2]; if (d > cut) { const k = clamp((d - cut) / 0.03); d = cut + (d - cut) * 0.12; na *= 1 - 0.8 * k; nb *= 1 - 0.8 * k; nd = mix(nd, 1, 0.8 * k); } const l = Math.hypot(na, nb, nd); for (let k = 0; k < 3; k++) o.pos.push(c[k] + e[k] * a + u[k] * b + f[k] * d); for (let k = 0; k < 3; k++) o.nor.push((e[k] * na + u[k] * nb + f[k] * nd) / l); const cc = two || mixC(o.A, o.B, clamp(0.5 - 0.55 * p[2] + 0.25 * p[0])); const s2 = two ? 1 : dk * sh * (0.72 + 0.28 * smooth(-0.6, 0.5, p[2])); o.col.push(cc[0] * s2, cc[1] * s2, cc[2] * s2); } const hd = dot(cross(e, u), f) > 0; for (let i = 0; i < M.I.length; i += 3) hd ? o.idx.push(v0 + M.I[i], v0 + M.I[i + 1], v0 + M.I[i + 2]) : o.idx.push(v0 + M.I[i], v0 + M.I[i + 2], v0 + M.I[i + 1]); };
  const gland = (gi, P0, f, l, seed) => { // P0(y) — ось железы на грани блока; f — нормаль грани; l — вдоль грани
    const R = rng(seed * 31 + 7), up = [0, 1, 0]; let q = 0; const yN = BT - 1.12, yB = BY[1] + 0.42, rows = 15;
    const put = (type, y, phi, rad, r, cut, tilt = 0) => { const p = P0(y), cs = Math.cos(phi), sn = Math.sin(phi), e = add(mul(l, cs), mul(f, sn)), t = norm(cross(up, e)), front = Math.abs(sn) < 0.35; const jr = (hash1(q, seed) - 0.5), c = add(add(p, mul(e, rad + 0.022 * jr)), [0, 0.024 * (hash1(q, seed + 5) - 0.5), 0]); r = [r[0] * (1 + 0.18 * jr), r[1] * (0.94 + 0.16 * hash1(q, seed + 9)), r[2]]; if (front) { cell(out[type], c, e, up, f, r, cut, seed * 91 + q++); cell(out[type], add(add(c, mul(e, r[0] * (type === 'par' ? 0.05 + 0.2 * jr : 0.38 + 0.2 * jr))), mul(f, Math.min(cut, r[2]) + 0.0)), e, up, f, type === 'sup' ? [0.05, 0.036, 0.026] : [0.043, 0.043, 0.028], 9, seed, N1, hash1(seed, q) > 0.5 ? nuc : nuc2); } else cell(out[type], add(c, mul(f, -0.05)), e, up, t, r, 9, seed * 91 + q++, B1, null, Math.abs(cs) < 0.3 ? 0.36 : 0.62); };
    // ямочка: высокие покровные мукоциты
    for (let i = 0; i < 10; i++) { const y = BT - 0.1 - i * 0.108, rp = pitR(y) + 0.02; for (const ph of [0, Math.PI]) put('sup', y, ph, rp, [0.095, 0.056, 0.09], 0.035); if (i > 1) for (const ph of [-0.8, -1.57, -2.34]) put('sup', y, ph, rp + 0.02, [0.07, 0.056, 0.1], 9); }
    for (let i = 0; i < rows; i++) { const u = i / (rows - 1), y = mix(yN, yB, u); for (const ph of [0, Math.PI, -0.75, -1.57, -2.4]) { const x = R(), pp = 0.1 + 0.42 * Math.exp(-(((u - 0.38) / 0.22) ** 2)) , pc = smooth(0.42, 0.78, u), pn = 1 - smooth(0.12, 0.34, u); const type = x < pp ? 'par' : u > 0.55 && x > 0.955 ? 'endo' : R() < pn ? 'neck' : R() < pc ? 'chief' : R() < 0.5 ? 'par' : 'neck'; const big = type === 'par'; put(type, y + 0.02 * (R() - 0.5), ph, big ? 0.225 : 0.2, big ? [0.128, 0.105, 0.115] : type === 'endo' ? [0.095, 0.08, 0.09] : [0.112, 0.092, 0.1], big ? 0.05 : 0.03); } }
    for (const a of [-0.55, -1.2, -1.95, -2.6]) { const e = add(mul(l, Math.cos(a)), mul(up, Math.sin(a))), u = add(mul(l, -Math.sin(a)), mul(up, Math.cos(a))), c = add(P0(yB - 0.06), mul(e, 0.2)); cell(out.chief, c, e, u, f, [0.11, 0.095, 0.1], 0.03, seed + a * 50); cell(out.chief, add(add(c, mul(e, 0.04)), mul(f, 0.03)), e, u, f, [0.043, 0.043, 0.028], 9, seed, N1, nuc); }
  };
  const ups = [0, 1, 0], nF = Math.round((BX1 - BX0) / GS); for (let i = 0; i < nF; i++) { const [x] = pitAt(i, 0); gland(i, y => [x + gAxis(i, y) * smooth(BT - 1.0, BT - 1.5, y), y, BZ1 + 0.01], [0, 0, 1], [1, 0, 0], i + 1); }
  for (const [sx, f, i0] of [[BX1 + 0.01, [1, 0, 0], 40], [BX0 - 0.01, [-1, 0, 0], 60]]) for (let j = 1; j < 4; j++) gland(i0 + j, y => [sx, y, BZ1 - j * GS - 0.02 + gAxis(i0 + j, y)], f, [0, 0, -f[0]], i0 + j);
  // покровный эпителий по верхнему краю среза между ямочками
  for (let i = -1; i < nF; i++) { const a = i < 0 ? BX0 + 0.02 : pitAt(i, 0)[0] + 0.42, b = i < nF - 1 ? pitAt(i + 1, 0)[0] - 0.42 : BX1 - 0.03, n = Math.max(1, Math.round((b - a) / 0.11)); if (b - a < 0.05) continue; for (let k = 0; k <= n; k++) { const x = mix(a, b, k / n), y = BT - 0.03 + 0.05 * Math.sin(Math.PI * k / n); cell(out.sup, [x, y, BZ1 - 0.02], ups, [1, 0, 0], [0, 0, 1], [0.1, 0.057, 0.09], 0.05, i * 40 + k + 500); cell(out.sup, [x, y - 0.04, BZ1 + 0.035], ups, [1, 0, 0], [0, 0, 1], [0.05, 0.036, 0.026], 9, 1, N1, nuc); } }
  const yp = { sup: BT - 0.5, neck: 3.25, par: 2.5, chief: 1.3, endo: 1.6 }; for (const k in out) { const o = out[k]; if (!o.pos.length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(o.pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(o.nor), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(o.col), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(o.pos.length / 3 * 2), 2)); g.setIndex(o.idx);
    let pin = null, bd = 9; for (let i = 0; i < o.pos.length; i += 39) { const d = Math.abs(o.pos[i + 1] - yp[k]) + Math.abs(o.pos[i] - 9.2) * 0.35 + (o.pos[i + 2] < BZ1 ? 5 : 0); if (d < bd) { bd = d; pin = [o.pos[i], o.pos[i + 1], o.pos[i + 2]]; } }
    ctx.add('stomach.glands', g, { mat: 'gland', color: '#ffffff', tex: null, rough: 0.36, cc: 0.35, cap: TY[k][3], part: TY[k][0], partLat: TY[k][1], ...(pin ? { pin } : {}) }); }
  // секрет: ионы и ферменты поднимаются из просвета желёз к ямочкам
  for (const [i, color] of [[1, '#FFE38A'], [3, '#FFB4A2'], [5, '#FFE38A'], [6, '#FFB4A2']]) { const [x] = pitAt(i, 0), pts = []; for (let k = 0; k <= 12; k++) { const y = mix(1.0, BT + 0.75, k / 12); pts.push([x + gAxis(i, y) * smooth(BT - 1.0, BT - 1.5, y), y, BZ1 + 0.03]); } ctx.flow({ id: 'stomach.glands', pts, n: 16, speed: 0.55, size: 0.032, color, spread: 0.045, shape: 'dot', glow: 0.8 }); }
}
