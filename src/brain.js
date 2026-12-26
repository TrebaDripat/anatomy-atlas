// Головной мозг: кора с извилинами (Swift–Hohenberg по сетке), мозжечок с листками, ствол, гипофиз, эпифиз.
// Общая геометрия задана в координатах тела (см, +X — левое полушарие).
import { THREE, clamp, mix, smooth, add, sub, mul, dot, cross, len, norm, lerp3, dist, rng, table, noise, fbm, spline, at, smin, smax, sphere, ellipsoid, capsule, sweep, union, subtract, offset, project, gradient, hex, mixC, sculpt, tube, tubes, merge, mirrorGeom, split, prep, pathLength } from './kernel.js';
import { cranialCavity, HEAD, bodySDF } from './landmarks.js';

// ───────────────────────── палитра (линейные цвета) ─────────────────────────
const PIA = '#E2BBAA', PIA_DEEP = '#742C2E', WHITE = '#EFE4D2', GREY = '#C39A90';

// ───────────────────────── срединный план: [z, y] в координатах тела ─────────────────────────
/** Ось мозолистого тела от клюва через колено и ствол к валику и полутолщина. */
const CC = [[1.35, 166.15], [2.35, 166.3], [3.05, 166.95], [3.0, 167.85], [2.2, 168.6], [0.8, 169.05], [-0.9, 169.1], [-2.5, 168.65], [-3.55, 167.95], [-3.8, 167.35]];
const CC_R = [0.1, 0.24, 0.46, 0.44, 0.33, 0.29, 0.27, 0.3, 0.46, 0.5];
const midSweep = (pts, r, x = 0, seg = 28) => sweep(pts.map(p => [x, p[1], p[0]]), r, { seg, far: 1 });

// ───────────────────────── гладкая оболочка полушария (+X) ─────────────────────────
/** Ложе мозжечка: высота намёта над точкой (x,z). */
const tentY = (x, z) => { const q = 1 - (x / 6.1) ** 2 - ((z + 5.0) / 4.7) ** 2; return q > 0 ? 162.6 + 3.45 * q ** 0.62 : 162.6; };
/** Щель сильвиевой борозды (пластина, уходящая внутрь к островку). */
const sylvSlit = () => sweep([[3.9, 164.85, 3.7], [4.9, 165.1, 2.6], [5.7, 165.55, 0.9], [6.05, 166.2, -1.0], [6.05, 166.95, -2.7]], [[1.2, 0.08], [0.95, 0.11], [0.8, 0.12], [0.7, 0.1], [0.45, 0.06]], { n: [0, 1, -0.1], seg: 16, far: 0.6 });
function hemiHull() {
  const cav = offset(cranialCavity, -0.2), main = ellipsoid([0, 168.0, -0.8], [6.5, 5.95, 8.1]), sylv = sylvSlit(), operc = ellipsoid([3.7, 165.9, 2.3], [2.1, 1.5, 2.3]), cist = ellipsoid([0, 165.45, -2.9], [0.5, 0.62, 0.8]);
  const temporal = sweep([[3.3, 164.0, 3.3], [3.95, 163.95, 2.3], [4.6, 164.2, 0.7], [4.8, 164.75, -1.2], [4.6, 165.5, -3.6], [4.1, 166.6, -5.4]], [[1.05, 1.0], [1.7, 1.55], [2.0, 1.85], [2.05, 1.95], [1.9, 1.8], [1.7, 1.6]], { n: [0, 1, 0], seg: 18, far: 0.8 });
  const limbic = sweep([[2.35, 164.7, 1.6], [2.2, 164.6, 0.6], [2.15, 164.85, -1.0], [2.0, 165.5, -2.6], [1.45, 166.4, -4.0]], [0.62, 0.86, 0.84, 0.8, 0.7], { n: [0, 1, 0], seg: 12, far: 0.8 });
  return (x, y, z) => {
    const egg = 1 - 0.07 * smooth(-1.5, 6, z) - 0.03 * smooth(-4, -8, z);
    let d = smin(main(x / egg, y, z), operc(x, y, z), 0.8);
    // основание: вогнутая глазничная поверхность, срединное основание, наклонный намёт мозжечка
    const orb = 165.05 + 0.62 * Math.exp(-(((x - 2.7) / 1.5) ** 2)) * smooth(1.5, 4.5, z) - 0.75 * smooth(3.2, 4.4, x), tent = tentY(x, z), base = smax(mix(165.2, orb, smooth(0, 2, z)), tent, 0.5);
    d = smax(d, base - y, mix(0.8, 0.4, smooth(3, 4.5, x)));
    d = smin(d, temporal(x, y, z), 0.5);
    d = smin(d, limbic(x, y, z), 0.45);
    d = smax(d, tent - y, 0.6);
    d = smax(d, -sylv(x, y, z), 0.35);
    d = smax(d, cav(x, y, z), 0.3);
    d = smax(d, -cist(x, y, z), 0.3);
    return smax(d, 0.125 - x, 0.55);
  };
}
/** Срединная стенка: зона мозолистого тела и промежуточного мозга, где извилин нет. → {free: 0..1 доля извилин, dep: углубление, col} */
function medialPlan() {
  const cc = midSweep(CC, CC_R), fx = midSweep([[-3.3, 167.05], [-2.4, 167.75], [-1.0, 168.05], [0.2, 167.75], [0.85, 166.95], [0.75, 165.9]], [0.16, 0.15, 0.15, 0.15, 0.14, 0.12]), th = ellipsoid([0, 166.35, -1.35], [3, 1.0, 1.7], [8, 0, 0]);
  const hole = midSweep([[-3.1, 166.95], [-1.6, 167.1], [0.4, 167.05], [2.1, 167.2]], [0.9, 1.8, 1.85, 1.1]), W = hex(WHITE), P = hex('#D2A596'), D = hex('#8E5F5A');
  return (x, y, z) => {
    const c = cc(0, y, z), h = smin(hole(0, y, z), c, 0.3), near = 1 - smooth(0.35, 0.8, x), free = 1 - (1 - smooth(0.02, 0.16, h)) * near; if (free > 0.999) return null;
    const f = fx(0, y, z), t = th(0, y, z), cl = c < f ? c : f, bump = Math.min(0, Math.max(-0.35, Math.min(cl * 1.4, t * 0.9))), dep = (0.4 + bump) * near;
    let col = mixC(D, P, smooth(0.15, -0.35, t)); col = mixC(col, W, smooth(0.05, -0.06, cl)); return { free, dep: dep * (1 - free), col, k: 1 - free };
  };
}

// ───────────────────────── главные борозды: 3D-точки (сторона +X), вес ─────────────────────────
const SULCI = {
  central:   [[0.35, 173.5, -2.05], [1.6, 173.2, -1.75], [3.0, 172.2, -1.1], [4.0, 171.2, -0.95], [4.9, 170.2, -0.35], [5.6, 169.0, 0.0], [6.0, 167.8, 0.55], [6.1, 166.9, 0.75]],
  precSup:   [[1.2, 173.4, 0.0], [2.6, 172.5, 0.35], [3.8, 171.3, 0.45]], precInf: [[4.6, 170.3, 1.1], [5.3, 169.0, 1.5], [5.8, 167.7, 2.0], [5.6, 166.7, 2.1]],
  postc:     [[1.5, 172.9, -3.3], [3.0, 172.0, -2.6], [4.4, 170.8, -2.15], [5.4, 169.4, -1.45], [6.0, 168.1, -0.85]],
  frontSup:  [[2.3, 172.7, 0.8], [2.45, 172.2, 2.2], [2.3, 171.2, 3.9], [1.9, 169.8, 5.5], [1.6, 168.4, 6.5]],
  frontInf:  [[4.9, 169.7, 1.9], [4.7, 169.5, 3.0], [4.0, 168.7, 4.4], [3.2, 167.6, 5.8]],
  sylvian:   [[3.9, 164.85, 3.8], [4.9, 165.1, 2.7], [5.9, 165.55, 0.9], [6.3, 166.2, -1.0], [6.2, 166.95, -2.7], [6.0, 167.75, -3.7], [5.8, 168.6, -4.2]],
  sylvAsc:   [[5.4, 165.8, 2.5], [5.4, 166.8, 3.0]],
  tempSup:   [[4.3, 164.1, 3.9], [5.5, 164.1, 2.5], [6.4, 164.55, 0.8], [6.5, 165.2, -1.0], [6.3, 165.9, -2.8], [6.0, 166.8, -4.4], [5.6, 168.0, -5.2]],
  tempInf:   [[4.6, 162.9, 3.0], [5.9, 163.1, 1.4], [6.4, 163.6, -0.6], [6.2, 164.2, -2.6], [5.7, 165.0, -4.6]],
  intrapar:  [[4.7, 170.5, -2.3], [4.3, 171.0, -3.6], [3.7, 171.0, -5.0], [3.2, 170.3, -6.4], [2.8, 169.3, -7.4]],
  occLat:    [[5.0, 168.4, -5.9], [3.9, 168.0, -7.2], [2.6, 167.8, -8.2]],
  poLat:     [[0.3, 172.1, -6.0], [1.5, 171.8, -6.0]],
  cingulate: [[0.13, 165.9, 3.2], [0.13, 166.5, 4.3], [0.13, 167.7, 4.55], [0.13, 169.1, 4.0], [0.13, 170.1, 2.7], [0.13, 170.45, 0.8], [0.13, 170.5, -1.0], [0.13, 170.5, -2.5], [0.13, 171.4, -3.2], [0.13, 172.9, -3.5]],
  callosal:  [[0.13, 166.35, 3.35], [0.13, 167.1, 3.75], [0.13, 168.15, 3.6], [0.13, 169.05, 2.5], [0.13, 169.5, 0.9], [0.13, 169.55, -0.9], [0.13, 169.1, -2.7], [0.13, 168.2, -4.0], [0.13, 167.2, -4.45]],
  subpar:    [[0.13, 170.3, -3.4], [0.13, 169.6, -4.5]],
  paracent:  [[0.13, 173.0, 0.4], [0.13, 171.4, 0.6]],
  medFrontA: [[0.13, 167.0, 6.1], [0.13, 168.3, 6.0], [0.13, 169.6, 5.5], [0.13, 170.5, 4.6]], medFrontB: [[0.13, 171.5, 3.9], [0.13, 172.1, 2.6], [0.13, 171.9, 1.4]], medFrontC: [[0.13, 170.9, 3.6], [0.13, 171.3, 2.2]], suprarost: [[0.13, 165.8, 3.9], [0.13, 166.2, 5.1], [0.13, 167.0, 5.7]],
  precun:    [[0.13, 172.3, -4.5], [0.13, 171.3, -4.35], [0.13, 170.6, -4.9]], precunB: [[0.13, 171.9, -5.3], [0.13, 170.9, -5.1]],
  cuneal:    [[0.13, 170.9, -6.6], [0.13, 169.8, -6.3], [0.13, 168.9, -6.9], [0.13, 168.6, -7.8]], lingual: [[0.13, 166.5, -5.5], [0.13, 166.1, -6.5], [0.13, 166.4, -7.7]],
  parocc:    [[0.13, 172.2, -6.0], [0.13, 170.6, -5.7], [0.13, 169.0, -5.3], [0.13, 167.6, -5.05]],
  calcarine: [[0.6, 166.7, -4.7], [0.13, 167.5, -5.3], [0.13, 167.75, -6.4], [0.13, 167.35, -7.4], [0.2, 167.5, -8.4]],
  collateral:[[3.1, 163.2, 1.8], [3.1, 163.2, 0.4], [3.15, 163.6, -1.4], [3.0, 164.9, -3.4], [2.6, 165.9, -5.0], [2.0, 165.9, -6.8]],
  olfactory: [[0.85, 165.2, 2.6], [0.8, 165.3, 4.2], [0.8, 165.8, 6.0]],
  orbital:   [[2.5, 165.8, 2.6], [2.4, 166.0, 4.2], [2.3, 166.3, 5.6]], orbTrans: [[1.8, 165.7, 4.0], [3.6, 166.1, 3.9]],
};
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], x = p[0] - a[0], y = p[1] - a[1], z = p[2] - a[2], h = clamp((x * dx + y * dy + z * dz) / (dx * dx + dy * dy + dz * dz)); return Math.hypot(x - dx * h, y - dy * h, z - dz * h); };
const polyDist = (p, L) => { let d = 1e9; for (let i = 1; i < L.length; i++) d = Math.min(d, segDist(p, L[i - 1], L[i])); return d; };

// ───────────────────────── сетка: смежность, котангенсный лапласиан, подразбиение ─────────────────────────
/** CSR-лапласиан замкнутой треугольной сетки. */
function laplacian(P, I, n) {
  const A = new Float64Array(n), E = new Map(), cot = (a, b, c) => { const ux = P[a * 3] - P[c * 3], uy = P[a * 3 + 1] - P[c * 3 + 1], uz = P[a * 3 + 2] - P[c * 3 + 2], vx = P[b * 3] - P[c * 3], vy = P[b * 3 + 1] - P[c * 3 + 1], vz = P[b * 3 + 2] - P[c * 3 + 2], cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, s = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1e-9; return [clamp((ux * vx + uy * vy + uz * vz) / s, 0.05, 4), s / 2]; };
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3], c = I[t + (e + 2) % 3], [w, s] = cot(a, b, c), k = a < b ? a * n + b : b * n + a; E.set(k, (E.get(k) || 0) + w / 2); if (!e) { A[a] += s / 3; A[b] += s / 3; A[c] += s / 3; } }
  const st = new Uint32Array(n + 1); for (const k of E.keys()) { st[Math.floor(k / n) + 1]++; st[k % n + 1]++; } for (let i = 0; i < n; i++) st[i + 1] += st[i];
  const J = new Uint32Array(st[n]), W = new Float32Array(st[n]), q = st.slice(); for (const [k, w] of E) { const a = Math.floor(k / n), b = k % n; J[q[a]] = b; W[q[a]++] = w / A[a]; J[q[b]] = a; W[q[b]++] = w / A[b]; }
  return { st, J, W, A };
}
/** Градиент поля U в касательной плоскости (метод наименьших квадратов по соседям). */
function surfGrad(M, L) {
  const { P, N, U, n } = M, G = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2], t = norm(Math.abs(nx) < 0.8 ? [0, nz, -ny] : [-nz, 0, nx]), b = cross([nx, ny, nz], t); let a = 0, c = 0, d = 0, p = 0, q = 0;
    for (let k = L.st[i]; k < L.st[i + 1]; k++) { const j = L.J[k], dx = P[j * 3] - P[i * 3], dy = P[j * 3 + 1] - P[i * 3 + 1], dz = P[j * 3 + 2] - P[i * 3 + 2], u = dx * t[0] + dy * t[1] + dz * t[2], v = dx * b[0] + dy * b[1] + dz * b[2], f = U[j] - U[i]; a += u * u; c += u * v; d += v * v; p += u * f; q += v * f; }
    const D = a * d - c * c || 1e-9, gu = (p * d - q * c) / D, gv = (q * a - p * c) / D; for (let e = 0; e < 3; e++) G[i * 3 + e] = gu * t[e] + gv * b[e];
  }
  return G;
}
/** Подразбиение 1→4 (или адаптивное по mark(a,b)) с эрмитовой интерполяцией положения и поля. */
function subdivide(M, mark) {
  const { P, N, U, G, S, I, n } = M, E = new Map(), pa = [], tri = [];
  const mid = (a, b) => { if (mark && !mark(a, b)) return -1; const k = a < b ? a * n + b : b * n + a; let v = E.get(k); if (v === undefined) { v = n + pa.length / 2; E.set(k, v); pa.push(a, b); } return v; };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2], x = mid(a, b), y = mid(b, c), z = mid(c, a), m = (x >= 0) + (y >= 0) + (z >= 0);
    if (m === 3) tri.push(a, x, z, x, b, y, z, y, c, x, y, z); else if (!m) tri.push(a, b, c);
    else { let [A, B, C, X, Y, Z] = [a, b, c, x, y, z]; if (m === 1) { while (X < 0) [A, B, C, X, Y, Z] = [B, C, A, Y, Z, X]; tri.push(A, X, C, X, B, C); } else { while (Z >= 0) [A, B, C, X, Y, Z] = [B, C, A, Y, Z, X]; tri.push(X, B, Y, A, X, Y, A, Y, C); } }
  }
  const m = n + pa.length / 2, g = (a, k) => { const r = new Float32Array(m * k); r.set(a); return r; }, R = { n: m, P: g(P, 3), N: g(N, 3), U: g(U, 1), G: g(G, 3), S: g(S, 1), I: new Uint32Array(tri) };
  for (let i = 0; i < pa.length; i += 2) {
    const a = pa[i], b = pa[i + 1], v = n + i / 2, e = [0, 1, 2].map(c => P[b * 3 + c] - P[a * 3 + c]), D = (X, j) => X[j * 3] * e[0] + X[j * 3 + 1] * e[1] + X[j * 3 + 2] * e[2], bu = (D(N, b) - D(N, a)) / 8, nn = norm([0, 1, 2].map(c => N[a * 3 + c] + N[b * 3 + c])), l2 = dot(e, e) || 1e-9, ga = D(G, a), gb = D(G, b), al = (1.5 * (U[b] - U[a]) - 0.25 * (ga + gb) - 0.5 * (ga + gb)) / l2;
    for (let c = 0; c < 3; c++) { R.P[v * 3 + c] = (P[a * 3 + c] + P[b * 3 + c]) / 2 + nn[c] * bu; R.N[v * 3 + c] = nn[c]; R.G[v * 3 + c] = (G[a * 3 + c] + G[b * 3 + c]) / 2 + e[c] * al; }
    R.U[v] = (U[a] + U[b]) / 2 + (ga - gb) / 8; R.S[v] = (S[a] + S[b]) / 2;
  }
  return R;
}
/** Нормали вершин по площади граней. */
function meshNormals(P, I, n) {
  const N = new Float32Array(n * 3); for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const q of [a, b, c]) { N[q] += x; N[q + 1] += y; N[q + 2] += z; } }
  for (let i = 0; i < n * 3; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } return N;
}

/**
 * Лабиринт извилин на оболочке hull: Swift–Hohenberg с затравкой главных борозд. Сначала растут широкие складки (λ·1.4),
 * затем длина волны уменьшается, и складки теряют устойчивость, изгибаясь в меандры, как при росте настоящей коры.
 * → сетка {n,P,N,I,U (−1 дно борозды … +1 гребень), G=∇U, S (близость главной борозды 0..1)}
 */
const hullMesh = (hull, cell) => sculpt(hull, { bounds: [0, 161, -9.6, 7, 174.6, 7.8], cell, ao: false, smooth: 3, lip: 1.6 });
function gyrify(hull, g, o) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, I = new Uint32Array(g.index.array), n = P.length / 3;
  const L = laplacian(P, I, n), R = rng(o.seed), F = new Float32Array(n), S = new Float32Array(n), K = new Float32Array(n), V = new Float32Array(n), jig = o.seed * 7.13; let U = new Float32Array(n), T = new Float32Array(n);
  const lines = {}; Object.entries(SULCI).forEach(([key, L], l) => { lines[key] = spline(L, L.length * 3).map((p, i) => { const f = p[0] < 0.2 ? 0.3 : 0.4; return project(hull, [p[0] < 0.2 ? p[0] : p[0] + f * noise(i * 0.55, jig + l, 3), p[1] + f * noise(jig + l, i * 0.55, 7), p[2] + f * noise(5, jig + l, i * 0.55)]); }); }); const LL = Object.values(lines);
  for (let i = 0; i < n; i++) {
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; let d = 1e9; for (const L of LL) d = Math.min(d, polyDist(p, L));
    S[i] = Math.exp(-((d / 0.3) ** 2)); F[i] = -0.8 * Math.exp(-((d / 0.17) ** 2)) + 0.12 * Math.exp(-(((d - 0.5) / 0.2) ** 2));
    U[i] = 0.5 * noise(p[0] * 0.9 + jig, p[1] * 0.9, p[2] * 0.9) + 0.12 * (R() - 0.5) + F[i] * 0.8; K[i] = (o.lam * (1 + 0.3 * noise(p[0] * 0.5 + jig, p[1] * 0.5, p[2] * 0.5)) / 6.2832) ** 2;
  }
  const lim = 6.2 / (o.cell * o.cell), { st, J, W: C } = L; let mx = 0;
  for (let i = 0; i < n; i++) { let s = 0; for (let k = st[i]; k < st[i + 1]; k++) s += C[k]; const f = s * 2 > lim ? lim / (2 * s) : 1; if (f < 1) for (let k = st[i]; k < st[i + 1]; k++) C[k] *= f; mx = Math.max(mx, Math.min(s * 2, lim) * K[i]); }
  const r = 0.45; let t = 0, its = 0;
  while (t < o.time) {
    const a = t / o.time, z = 1 + 0.55 * (1 - smooth(0.3, 0.75, a)), z2 = z * z, dt = 1.7 / ((mx * z2 - 1) ** 2 + 1), f = 1 - 0.8 * smooth(0.4, 1, a); t += dt; its++;
    for (let i = 0; i < n; i++) { let s = 0; const u = U[i]; for (let k = st[i], e = st[i + 1]; k < e; k++) s += C[k] * (U[J[k]] - u); V[i] = u + s * K[i] * z2; }
    for (let i = 0; i < n; i++) { let s = 0; const v = V[i], u = U[i]; for (let k = st[i], e = st[i + 1]; k < e; k++) s += C[k] * (V[J[k]] - v); T[i] = u + dt * (r * u - (v + s * K[i] * z2) + 0.25 * u * u - u * u * u + f * F[i]); }
    [U, T] = [T, U];
  }
  const A = Math.sqrt(4 * r / 3) * 0.94; for (let i = 0; i < n; i++) U[i] /= A;
  const M = { n, P, N, I, U, S, L }; M.G = surfGrad(M, L); M.its = its; M.lines = lines; return M;
}
/** Фаза складки: 0 — дно борозды, 1 — гребень извилины. */
const phase = u => Math.acos(clamp(-u, -1, 1)) / Math.PI;
/** Глубина (см) точки поверхности по фазе: округлый гребень, узкая борозда. */
const foldDepth = (q, D) => { const w = clamp((q - 0.05) / 0.95); return D * (1 - Math.sqrt(1 - (1 - w) ** 4.2)); };
/** Поверхность мягкой оболочки: вершины стягиваются к дну борозд (плотнее сетка в складках) и смещаются внутрь. */
function pial(M, o) {
  const { n, P, N, U, G, S, I } = M, Q = new Float32Array(n * 3), H = new Float32Array(n), C = new Float32Array(n * 3), c0 = hex(PIA), c1 = hex(PIA_DEEP), c2 = hex('#C98F80');
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], q = phase(U[i]), q1 = q ** 1.55, gl = Math.hypot(G[i * 3], G[i * 3 + 1], G[i * 3 + 2]), mv = o.mask ? o.mask(x, y, z, i) : 1, m = o.med?.(x, y, z), fr = (m ? m.free : 1) * mv, sh = gl > 0.6 ? (q - q1) * o.lam * 0.5 * fr * smooth(0.6, 1.6, gl) : 0;
    const D = o.D * (0.72 + 0.6 * S[i] + 0.35 * noise(x * 0.8, y * 0.8, z * 0.8)) * fr, rn = noise(x * 0.95 + 31, y * 0.95, z * 0.95), nt = smooth(0.075, 0.0, Math.abs(rn)) * smooth(0.35, 0.8, q1) * fr * (0.35 + 0.65 * smooth(-0.1, 0.3, noise(x * 0.6, y * 0.6 + 9, z * 0.6))), h = H[i] = foldDepth(q1, D) + 0.13 * nt - 0.05 * noise(x * 1.9, y * 1.9, z * 1.9) - 0.025 * noise(x * 4.3, y * 4.3, z * 4.3) + (m ? m.dep : 0);
    for (let c = 0; c < 3; c++) Q[i * 3 + c] = P[i * 3 + c] - N[i * 3 + c] * h - (gl ? G[i * 3 + c] / gl * sh : 0);
    let col = mixC(mixC(c2, c0, smooth(0.25, 0.75, q1)), c1, Math.max(smooth(0.3, 0.03, q1) * fr, 0.34 * nt, 0.85 * smooth(0.95, 0.3, mv))); if (m) col = mixC(col, m.col, m.k); for (let e = 0; e < 3; e++) C[i * 3 + e] = col[e];
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Q, 3)); g.setAttribute('normal', new THREE.BufferAttribute(meshNormals(Q, I, n), 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
}

// ───────────────────────── сосуды мягкой мозговой оболочки ─────────────────────────
/** Дерево кратчайших путей по сетке (дёшево вдоль борозд): естественное ветвление артерий и вен. → список [точки, радиусы] */
function vesselTree(M, block, roots, targets, r0, lift) {
  const { P, N, U, n } = M, { st, J } = M.L, near = p => { let b = 1e9, k = 0; for (let i = 0; i < n; i++) { const d = (P[i * 3] - p[0]) ** 2 + (P[i * 3 + 1] - p[1]) ** 2 + (P[i * 3 + 2] - p[2]) ** 2; if (d < b) { b = d; k = i; } } return k; };
  const D = new Float32Array(n).fill(1e9), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n), heap = [], push = (d, i) => { heap.push([d, i]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } }, pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[k][0] <= heap[c][0]) break; [heap[c], heap[k]] = [heap[k], heap[c]]; k = c; } } return t; };
  for (const p of roots) { const i = near(p); D[i] = 0; push(0, i); }
  while (heap.length) { const [, i] = pop(); if (done[i]) continue; done[i] = 1; for (let k = st[i]; k < st[i + 1]; k++) { const j = J[k]; if (done[j] || block?.(P[j * 3], P[j * 3 + 1], P[j * 3 + 2])) continue; const q = phase(U[j]), l = Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 1] - P[j * 3 + 1], P[i * 3 + 2] - P[j * 3 + 2]) * (0.55 + 1.6 * q * q) * (1 + 0.9 * noise(P[j * 3] * 2, P[j * 3 + 1] * 2, P[j * 3 + 2] * 2)), d = D[i] + l; if (d < D[j]) { D[j] = d; prev[j] = i; push(d, j); } } }
  const cnt = new Uint16Array(n), tips = targets.map(near); for (const t of tips) for (let i = t; i >= 0; i = prev[i]) cnt[i]++;
  const pos = i => { const q = phase(U[i]), h = 0.16 * smooth(0.5, 0.05, q) - lift; return [P[i * 3] - N[i * 3] * h, P[i * 3 + 1] - N[i * 3 + 1] * h, P[i * 3 + 2] - N[i * 3 + 2] * h]; }, used = new Uint8Array(n), out = [];
  for (const t of tips) { const c = []; let i = t; for (; i >= 0; i = prev[i]) { c.push(i); if (used[i]) break; used[i] = 1; } if (c.length < 4) continue; let p = c.map(pos); for (let s = 0; s < 5; s++) p = p.map((q, k) => (k && k < p.length - 1 ? mul(add(add(p[k - 1], p[k + 1]), mul(q, 2)), 0.25) : q)); out.push([p.filter((_, k) => k % 2 === 0 || k === p.length - 1), c.filter((_, k) => k % 2 === 0 || k === c.length - 1).map((i, k) => r0 * (0.42 + 0.58 * Math.min(1, cnt[i] / 6) ** 0.6) * Math.min(1, 0.35 + 0.22 * k + (cnt[i] > 1 ? 1 : 0)))]); }
  return out;
}
const ART_T = [[4.2, 170.6, 3.2], [2.6, 171.3, 4.4], [2.6, 169.0, 5.9], [3.2, 172.4, 0.8], [2.6, 173.0, -1.2], [4.8, 170.6, -1.4], [3.0, 172.3, -3.2], [4.4, 170.6, -4.4], [3.0, 170.6, -6.2], [4.6, 168.6, -6.2], [2.4, 168.4, -8.0], [5.6, 166.2, -5.0], [6.2, 164.0, -1.6], [5.4, 163.0, 1.6], [4.3, 163.6, 3.8], [5.0, 168.4, 3.4], [3.2, 166.4, 5.8], [5.6, 169.4, 0.6]];
const VEN_T = [[4.6, 169.6, 3.6], [3.4, 169.4, 5.0], [5.6, 168.4, 1.2], [5.9, 167.6, -0.6], [5.6, 168.8, -2.6], [5.2, 169.0, -4.2], [4.6, 168.0, -6.6], [3.2, 168.2, -7.6], [4.4, 171.2, 0.2], [3.8, 171.6, 2.2]];
const VEN_R = [[0.35, 172.6, 4.0], [0.35, 173.6, 1.4], [0.35, 173.8, -1.0], [0.35, 173.3, -3.4], [0.35, 171.9, -5.8]];
const vesselGeom = (list, col, step = 0.3) => tubes(list.map(([p, r]) => [p, r, { radial: 5, step, color: () => col }]));

// ───────────────────────── мозжечок ─────────────────────────
const FOL = { mat: 'brain', color: '#ffffff', tex: 'fiber', uv: true, ts: 0.8, ta: 0.3, tb: 0.36, rough: 0.5, cc: 0.2, cap: '#C08C7C' };
/** Щели между дольками: [φ, глубина в черве, глубина в полушарии]. φ: 0 — вперёд, π/2 — вверх, π — назад, 3π/2 — вниз. 2.12 — первичная, 3.04 — горизонтальная, 4.84 — заднебоковая. */
const FISS = [[0.98, 0.3, 0.2], [1.38, 0.34, 0.16], [1.76, 0.24, 0.12], [2.12, 0.46, 0.42], [2.58, 0.3, 0.3], [3.04, 0.18, 0.5], [3.42, 0.36, 0.2], [3.76, 0.22, 0.26], [4.1, 0.42, 0.3], [4.46, 0.2, 0.14], [4.84, 0.34, 0.2]];
/**
 * Листковая кора: звёздная форма вокруг O. Ряды сетки идут вдоль листков от полюса к полюсу (полюса — у средних ножек), листки сливаются и прерываются, дольки разделены щелями.
 * o: {O, half — только x>0 с плоским срединным торцом, cols, w — угловая ширина листка, fiss, a0, a1, bias — сдвиг полюсов вперёд, amp, tree — белое вещество: широкие щели и ветви}
 */
function foliated(f, o) {
  const { O, half, cols: NT, w: W0, fiss = [], a0 = 0.3, a1 = 5.75, seed = 5, bias = 1, amp = 0.08, tree } = o, R = rng(seed), rows = [], TH = half ? Math.PI / 2 : Math.PI;
  let a = a0, k = 0, fi = 0;
  if (tree) { for (const [i, F] of fiss.entries()) { const n = fiss[i + 1]?.[0] ?? F[0] + 0.42, D = [0.6, 1.0, 1.0, 1.75, 1.15, 0.8, 1.75, 1.0, 1.65, 0.8, 1.2][i], E = [1.0, 1.0, 1.75, 1.15, 0.8, 1.75, 1.0, 1.65, 0.8, 1.2, 0.5][i], big = n - F[0] > 0.36; for (const [u, h, d] of big ? [[0, 1, D], [0.14, 0.88, D], [0.25, 0.3, D], [0.32, 0, D], [0.4, 0.3, D], [0.5, 0.62, Math.min(D, E)], [0.6, 0.3, E], [0.68, 0, E], [0.75, 0.3, E], [0.86, 0.88, E]] : [[0, 1, D], [0.22, 0.85, D], [0.4, 0.25, D], [0.5, 0, D], [0.6, 0.25, E], [0.78, 0.85, E]]) rows.push([F[0] + u * (n - F[0]), h, [0, d, d], k, 0]); k++; } a = a1; }
  while (a < a1) {
    const w = W0 * (0.7 + 0.6 * R()), F = fi < fiss.length && a + w / 2 > fiss[fi][0] ? fiss[fi++] : null;
    for (const [u, h] of F ? [[0, 1], [0.1, 0.5], [0.28, 0.14], [0.55, 0], [0.8, 0.16]] : [[0, 1], [0.34, 0.06], [0.67, 0.1]]) { const p = a + u * w; let g = 9; for (const q of fiss) if (q[2] > 0.18) g = Math.min(g, Math.abs(p - q[0])); rows.push([p, h, F, k, 0.7 - 0.7 * smooth(0, 0.11, g)]); }
    a += w; k++;
  }
  for (let i = 1; i < 8; i++) rows.push([a + (a0 + 6.2832 - a) * i / 8, tree ? 1 : 0, tree ? [0, 0.55, 0.3] : null, k, 0]);
  const dir = (ph, th) => { const s = Math.sin(th), c = Math.cos(th), c2 = c * c, l = [c * (1 + 0.15 * bias), s * Math.sin(ph) - 0.1 * c2 * bias, s * Math.cos(ph) + bias * (c2 * c2 + 0.25 * c2)]; return l; };
  const NA = 96, NB = half ? 24 : 40, rad = new Float32Array((NA + 1) * (NB + 1));
  for (let i = 0; i <= NA; i++) for (let j = 0; j <= NB; j++) { const d = dir(i / NA * 6.2832, TH * j / NB); let lo = 0, hi = 7; for (let t = 0; t < 13; t++) { const m = (lo + hi) / 2; if (f(O[0] + d[0] * m, O[1] + d[1] * m, O[2] + d[2] * m) < 0) lo = m; else hi = m; } rad[i * (NB + 1) + j] = lo; }
  const rr = (ph, v) => { const x = (((ph / 6.2832) % 1) + 1) % 1 * NA, y = clamp(v) * NB, i = Math.min(NA - 1, x | 0), j = Math.min(NB - 1, y | 0), u = x - i, w = y - j, g = (p, q) => rad[p * (NB + 1) + (q < 0 ? -q : q > NB ? 2 * NB - q : q)], c = q => mix(g(i, q), g(i + 1, q), u), A = c(j - 1), B = c(j), C = c(j + 1), D = c(j + 2); return B + 0.5 * w * (C - A + w * (2 * A - 5 * B + 4 * C - D + w * (3 * (B - C) + D - A))); };
  // полушария расходятся от червя: доли около горизонтальной щели в них шире, листки выгнуты дугой
  const warp = (p, X) => { const x = Math.abs(X), lat = smooth(0.08, 0.42, x) * bias; return p + lat * (0.24 * (p - 3.0) * Math.exp(-(((p - 3.0) / 0.75) ** 2)) + 0.09 * noise(x * 2.6 + 9, p * 1.4, X > 0 ? 1 : 5) + 0.022 * noise(x * 8, p * 3, X > 0 ? 3 : 7) - 0.15 * Math.sin(p - 0.35) * Math.sin(Math.PI * x)) + (1 - lat) * 0.03 * Math.sin(p * 7) * bias; };
  const M = rows.length, n = M * (NT + 1), P = new Float32Array(n * 3), C = new Float32Array(n * 3), UV = new Float32Array(n * 2), I = [], c0 = hex(o.c0 ?? '#CE9F8E'), c1 = hex('#4E2221'), c2 = hex(o.c2 ?? '#B88474'), W = hex('#EFE4D2');
  for (let i = 0; i < M; i++) for (let j = 0; j <= NT; j++) {
    const [p0, h, F, id, dip] = rows[i], v = j / NT, th = TH * v, X = Math.cos(th), x = Math.abs(X), lat = smooth(0.1, 0.42, x), ph = warp(p0, X), d = dir(ph, th), e = 1 - x, pole = smooth(0, 0.05, e), am = 0.25 + 1.0 * smooth(-0.35, 0.3, noise(X * 4.3 + seed, id * 3.7, 2));
    const D = F ? mix(F[1], F[2] * (0.75 + 0.5 * noise(X * 3, F[0] * 5, 6)), lat) * smooth(0, 0.03, e) : amp * am * pole, t = i * (NT + 1) + j, r = Math.max(tree ? 0.35 : 0.3, rr(ph, v) - h * D - 0.1 * dip * pole);
    P.set([half && j === NT ? 0 : O[0] + d[0] * r, O[1] + d[1] * r, O[2] + d[2] * r], t * 3); UV.set([p0 * 2.7, th * 2.7 + 0.2 * p0], t * 2);
    C.set(tree ? W : mixC(mixC(c0, c2, clamp(0.5 + 0.5 * noise(id * 1.7, X * 2.4, 4) + 0.3 * noise(id * 0.21, X * 1.1, 9))), c1, clamp(h * (F ? 1.1 * smooth(0, 0.12, D) : 0.8 * am) + 0.3 * dip) * (0.4 + 0.6 * pole)), t * 3);
    if (j) { const A = t - 1, E = ((i + 1) % M) * (NT + 1) + j - 1; I.push(A, E + 1, t, A, E, E + 1); }
  }
  let ix = new Uint32Array(I), nn = meshNormals(P, ix, n); { let s = 0; for (let i = 0; i < n; i += 7) s += nn[i * 3] * (P[i * 3] - O[0] - (half ? 1 : 0)) + nn[i * 3 + 1] * (P[i * 3 + 1] - O[1]) + nn[i * 3 + 2] * (P[i * 3 + 2] - O[2]); if (s < 0) { for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } for (let i = 0; i < nn.length; i++) nn[i] = -nn[i]; } }
  const mk = (P, N, C, UV, I) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g; }, g = mk(P, nn, C, UV, ix); if (!half) return { g, rr };
  // срединный торец по контуру последнего столбца
  const ring = rows.map((_, i) => { const t = (i * (NT + 1) + NT) * 3; return [P[t + 2], P[t + 1]]; }), T = THREE.ShapeUtils.triangulateShape(ring.map(q => new THREE.Vector2(...q)), []), cx = [], face = hex('#CD9F90');
  for (const [a, b, c] of T) { const A = ring[a], B = ring[b], D = ring[c]; cx.push(...((B[1] - A[1]) * (D[0] - A[0]) - (B[0] - A[0]) * (D[1] - A[1]) < 0 ? [a, b, c] : [a, c, b])); }
  const fp = new Float32Array(M * 3), fn = new Float32Array(M * 3), fc = new Float32Array(M * 3); ring.forEach((q, i) => { fp.set([0, q[1], q[0]], i * 3); fn.set([-1, 0, 0], i * 3); fc.set(rows[i][1] ? mixC(face, c1, 0.25) : face, i * 3); });
  return { g: merge([g, mk(fp, fn, fc, new Float32Array(M * 2), new Uint32Array(cx))]), rr, ring };
}
/** Мозжечок общего тела: заполняет заднюю черепную ямку; полушария, червь в долинке, задняя вырезка, миндалины, клочки; внутри — древо жизни, видимое на сечениях. */
function cerebellum() {
  const cav = offset(cranialCavity, -0.24), h = ellipsoid([2.45, 162.75, -5.05], [2.65, 2.3, 3.35], [-8, 0, -12]), v = ellipsoid([0, 163.0, -4.75], [1.25, 2.45, 2.55], [-8, 0, 0]), notch = ellipsoid([0, 162.3, -8.5], [0.75, 2.1, 1.25]), val = ellipsoid([0, 160.0, -5.3], [1.0, 1.1, 2.4]), pyr = ellipsoid([0, 161.6, -5.4], [0.6, 1.0, 1.6]), stem = ellipsoid([0, 162.0, -0.9], [1.7, 3.6, 1.35]);
  const hull = (x, y, z) => { const a = Math.abs(x); let d = smin(h(a, y, z), v(a, y, z), 0.7); d = smax(d, -notch(a, y, z), 0.5); d = smax(d, -val(a, y, z), 0.5); d = smin(d, pyr(a, y, z), 0.15); d = smax(d, y - tentY(a, z) + 0.25, 0.4); d = smax(d, cav(a, y, z), 0.3); return smax(d, -stem(a, y, z), 0.3); }, O = [0, 162.7, -4.1];
  const ton = lobuleOf([1.0, 160.95, -3.75], [0.72, 0.85, 1.05], 22, 0.13, cav), floc = lobuleOf([2.75, 162.25, -2.0], [0.55, 0.34, 0.42], 12, 0.24, cav);
  return { main: foliated(hull, { O, cols: 52, w: 0.058, fiss: FISS }).g, tree: foliated((x, y, z) => hull(x, y, z) + 0.19, { O, cols: 22, fiss: FISS, tree: 1 }).g, small: [ton, floc, mirrorGeom(ton.clone()), mirrorGeom(floc.clone())] };
}
/** Миндалина или клочок: отдельная долька с параллельными листками поперёк почти вертикальной оси. */
function lobuleOf(c, r, cols, w, cav) {
  const e = ellipsoid(c, r, [20, 0, 12]), f = cav ? (x, y, z) => smax(e(x, y, z), cav(x, y, z), 0.2) : e, ax = norm([0.3, 1, 0.35]), ay = norm(cross(ax, [0, 0, 1])), az = cross(ax, ay), rows = [[0, 0]], R = rng(3); for (let a = w; a < 3.05;) { const q = w * (0.75 + 0.5 * R()); rows.push([a, 1], [a + q * 0.34, 0.06], [a + q * 0.67, 0.1]); a += q; } rows.push([3.1416, 0]);
  const M = rows.length, W = cols + 1, n = M * W, P = new Float32Array(n * 3), C = new Float32Array(n * 3), UV = new Float32Array(n * 2), I = [], c0 = hex('#C99988'), c1 = hex('#5A2927'), L = (r[0] + r[1] + r[2]) / 3;
  for (let i = 0; i < M; i++) for (let j = 0; j < W; j++) {
    const ph = (j % cols) / cols * 6.2832, t0 = rows[i][0], s0 = Math.sin(t0), th = t0 + s0 * (0.12 * noise(Math.cos(ph) * 1.4 + 3, Math.sin(ph) * 1.4, t0 * 1.5) + 0.1 * Math.cos(ph + 1)), h = rows[i][1] * smooth(0, 0.3, s0) * (0.5 + 0.7 * smooth(-0.4, 0.3, noise(Math.cos(ph) * 2.2, Math.sin(ph) * 2.2, i * 0.7))), d = add(mul(ax, Math.cos(th)), add(mul(ay, Math.sin(th) * Math.cos(ph)), mul(az, Math.sin(th) * Math.sin(ph))));
    let lo = 0, hi = 2; for (let k = 0; k < 11; k++) { const m = (lo + hi) / 2; if (f(c[0] + d[0] * m, c[1] + d[1] * m, c[2] + d[2] * m) < 0) lo = m; else hi = m; }
    const q = (i * W + j) * 3, l = lo - 0.045 * h; P.set([c[0] + d[0] * l, c[1] + d[1] * l, c[2] + d[2] * l], q); C.set(mixC(c0, c1, 0.75 * h), q); UV.set([t0 * L, j / cols * 6.2832 * L * s0], (i * W + j) * 2);
    if (i && j) { const D = i * W + j, B = D - 1, A = D - W, E = A - 1; I.push(E, A, D, E, D, B); }
  }
  const g = new THREE.BufferGeometry(), ix = new Uint32Array(I), N = meshNormals(P, ix, n); for (let i = 0; i < M; i++) { const a = i * W * 3, b = (i * W + cols) * 3, v = norm([0, 1, 2].map(k => N[a + k] + N[b + k])); N.set(v, a); N.set(v, b); }
  let q = 0; for (let i = 0; i < n; i += 5) q += dot([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], sub([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], c)); if (q < 0) { for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } for (let i = 0; i < N.length; i++) N[i] = -N[i]; }
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); g.setIndex(new THREE.BufferAttribute(ix, 1)); return g;
}

// ───────────────────────── ствол мозга, гипофиз, эпифиз ─────────────────────────
// Срединные контуры [z, y] даны в «натуральном» масштабе разреза; в общем теле ствол сжат в 1.18 раза к точке STEM_C.
const STEM_C = [165.3, -2.0], STEM_K = 1.18;
const STEM_PL = [[-0.55, 165.02], [-0.72, 164.65], [-0.74, 164.25], [-0.5, 163.93], [0.05, 163.82], [0.6, 163.45], [0.94, 162.85], [0.94, 162.2], [0.62, 161.6], [0.1, 161.28], [-0.12, 161.05], [-0.3, 160.65], [-0.62, 160.0], [-1.0, 159.2], [-1.3, 158.5], [-1.42, 158.1], [-2.3, 158.05], [-2.38, 158.7], [-2.42, 159.3], [-2.3, 159.82], [-2.0, 160.25], [-1.72, 160.85], [-1.57, 161.5], [-1.52, 162.2], [-1.57, 162.9], [-1.72, 163.45], [-1.86, 163.8], [-2.06, 163.86], [-2.3, 163.8], [-2.62, 164.05], [-2.74, 164.4], [-2.54, 164.72], [-2.64, 165.05], [-2.62, 165.4], [-2.4, 165.74], [-2.1, 165.93], [-1.85, 165.72], [-1.4, 165.68], [-0.95, 165.45]];
const V4_PL = [[-1.95, 163.78], [-1.75, 163.45], [-1.6, 162.9], [-1.55, 162.2], [-1.6, 161.5], [-1.75, 160.85], [-2.03, 160.27], [-2.3, 159.86], [-2.37, 159.92], [-2.33, 160.5], [-2.4, 161.2], [-2.56, 161.7], [-2.86, 162.02], [-2.6, 162.45], [-2.3, 163.0], [-2.1, 163.45]];
const V4_W = table([[159.8, 0.05], [160.4, 0.35], [161.2, 0.9], [161.7, 1.15], [162.2, 1.0], [163.0, 0.5], [163.75, 0.08]]);
/** Расстояние до замкнутого гладкого контура [z,y] (внутри < 0) — заранее посчитано на сетке. */
function outline(pts, h = 0.045, pad = 0.8) {
  const S = spline(pts.map(p => [p[0], p[1], 0]), pts.length * 5, true), n = S.length, zs = S.map(p => p[0]), ys = S.map(p => p[1]), z0 = Math.min(...zs) - pad, y0 = Math.min(...ys) - pad, nx = Math.ceil((Math.max(...zs) + pad - z0) / h) + 1, ny = Math.ceil((Math.max(...ys) + pad - y0) / h) + 1, F = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const z = z0 + i * h, y = y0 + j * h; let d = 1e9, s = 1; for (let k = 0, q = n - 1; k < n; q = k++) { const ax = zs[q], ay = ys[q], ex = zs[k] - ax, ey = ys[k] - ay, t = clamp(((z - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1e-9)), u = z - ax - ex * t, v = y - ay - ey * t; d = Math.min(d, u * u + v * v); if ((ys[k] > y) !== (ay > y) && z < ex * (y - ay) / ey + ax) s = -s; } F[j * nx + i] = s * Math.sqrt(d); }
  return (z, y) => { let a = (z - z0) / h, b = (y - y0) / h, o = 0; const A = clamp(a, 0, nx - 1.001), B = clamp(b, 0, ny - 1.001); if (A !== a || B !== b) o = Math.hypot(a - A, b - B) * h; const i = A | 0, j = B | 0, u = A - i, v = B - j, q = j * nx + i; return mix(mix(F[q], F[q + 1], u), mix(F[q + nx], F[q + nx + 1], u), v) + o; };
}
/** Объём со срединным контуром d2(z,y), полушириной W вокруг x = c и скруглением R. */
const prism = (d2, W, R, c = 0) => (x, y, z) => { const a = d2(z, y) + R, b = Math.abs(x - c) - (typeof W === 'function' ? W(y) : W) + R; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - R; };
/** Средний мозг, мост и продолговатый мозг: общий срединный контур, разделённый двумя плоскостями, плюс боковые образования. */
function stemForms() {
  const pl = outline(STEM_PL), A = (y, z) => 163.93 + 0.1 * (z + 0.5) - y, B = (y, z) => 161.3 - 0.12 * (z - 0.1) - y, aq = sweep([[0, 165.85, -2.06], [0, 165.3, -2.0], [0, 164.6, -1.93], [0, 163.95, -1.93], [0, 163.55, -1.86]], [[0.09, 0.075], [0.06, 0.055], [0.055, 0.05], [0.07, 0.055], [0.12, 0.09]], { n: [0, 0, 1], seg: 12, far: 0.5 });
  const pm = prism(pl, 0.8, 0.5), pp = prism(pl, 1.35, 0.8), pd = prism(pl, table([[158, 0.5], [160, 0.66], [161.3, 0.82]]), 0.45), v4 = prism(outline(V4_PL), V4_W, 0.08);
  const crus = sweep([[1.5, 165.85, -0.35], [1.1, 165.05, -0.2], [0.72, 164.25, 0.02], [0.5, 163.4, 0.12]], [[0.72, 0.42], [0.62, 0.44], [0.54, 0.45], [0.45, 0.4]], { n: [0.35, 0, 0.94], seg: 10, far: 0.6 }), sup = ellipsoid([0.42, 165.18, -2.42], [0.4, 0.4, 0.36], [12, 0, 0]), inf = ellipsoid([0.4, 164.38, -2.5], [0.33, 0.27, 0.31]), br = capsule([0.6, 164.45, -2.35], [0.98, 164.85, -1.75], 0.14, 0.12);
  const mcp = sweep([[0.95, 162.55, -0.1], [1.6, 162.45, -0.85], [2.2, 162.35, -1.8], [2.65, 162.3, -2.8]], [[0.85, 0.47], [0.76, 0.5], [0.66, 0.46], [0.46, 0.38]], { n: [0.8, 0, 0.6], seg: 10, far: 0.8 }), tri = capsule([1.4, 162.7, 0.25], [1.78, 162.92, 0.72], 0.17, 0.13), basil = sweep([[0, 163.75, 0.36], [0, 163.2, 0.88], [0, 162.5, 1.04], [0, 161.8, 0.82], [0, 161.4, 0.4]], 0.1, { seg: 10 }), scp = sweep([[0.42, 163.95, -2.12], [0.72, 163.3, -2.5], [1.05, 162.5, -3.2]], [[0.3, 0.16], [0.34, 0.17], [0.4, 0.2]], { n: [0, 0.5, 1], seg: 8 }), icp = sweep([[0.45, 160.1, -2.1], [0.85, 160.9, -1.85], [1.2, 161.7, -1.95], [1.5, 162.3, -2.5]], [[0.2, 0.18], [0.3, 0.26], [0.36, 0.3], [0.3, 0.26]], { n: [0, 0, 1], seg: 10 });
  const pyr = sweep([[0.3, 161.6, -0.16], [0.3, 160.8, -0.4], [0.23, 160.0, -0.78], [0.13, 159.2, -1.12]], [[0.27, 0.2], [0.28, 0.25], [0.21, 0.21], [0.12, 0.12]], { n: [0, 0, 1], seg: 10, far: 0.6 }), oliv = ellipsoid([0.8, 160.82, -0.78], [0.23, 0.56, 0.3], [-24, 0, 0]), grac = ellipsoid([0.2, 159.55, -2.28], [0.17, 0.5, 0.18], [-8, 0, 0]);
  const mid = (X, y, z) => { const x = Math.abs(X); let d = smin(pm(x, y, z), crus(x, y, z), 0.12); d = smin(d, smin(smin(sup(x, y, z), inf(x, y, z), 0.05), br(x, y, z), 0.1), 0.1); return smax(smax(smax(d, A(y, z), 0.05), -aq(x, y, z), 0.02), y - 166.0, 0.2); };
  const pons = (X, y, z) => { const x = Math.abs(X); let d = smin(smin(pp(x, y, z), crus(x, y, z), 0.25), mcp(x, y, z), 0.4); d = smin(smin(d, tri(x, y, z), 0.1), scp(x, y, z), 0.1); d = smax(d, -basil(x, y, z), 0.12); return smax(smax(smax(d, -A(y, z), 0.05), B(y, z) - 0.25 * smooth(0.3, 1.2, x), 0.05), -v4(x, y, z), 0.05); };
  const med = (X, y, z) => { const x = Math.abs(X); let d = smin(pd(x, y, z), pyr(x, y, z), 0.05); d = smin(smin(smin(d, icp(x, y, z), 0.12), oliv(x, y, z), 0.04), grac(x, y, z), 0.12); return smax(smax(d, -B(y, z) - 1.2 * smooth(0.7, 1.1, x), 0.05), -v4(x, y, z), 0.04); };
  return { mid, pons, med, v4, aq };
}
/** Ствол общего тела: те же формы, сжатые к масштабу задней черепной ямки. */
function brainstem(cell) {
  const { mid, pons, med } = stemForms(), K = STEM_K, to = f => (x, y, z) => f(x * K, STEM_C[0] + (y - STEM_C[0]) * K, STEM_C[1] + (z - STEM_C[1]) * K) / K, m = to(mid), p = to(pons), d0 = to(med), d = (x, y, z) => smax(d0(x, y, z), 160.35 - y, 0.1), c0 = hex('#EAD9C4'), c1 = hex('#D5AE98'), c2 = hex('#E6CBB2'), all = (x, y, z) => Math.min(m(x, y, z), p(x, y, z), d(x, y, z));
  const st = (x, y) => Math.sin((y - 163) * (1 - 0.06 * x * x) * 20 + noise(x * 1.2, y * 2, 5) * 2.4), S = (f, b, o) => sculpt(f, { bounds: b, cell, lip: 2, cavity: 0.3, ao: { r: 0.7, k: 0.8 }, aoSdf: all, color: (x, y, z) => mixC(c0, c1, 0.25 + 0.2 * noise(x * 4, y, z * 4)), ...o });
  return [S(m, [-1.95, 163.9, -2.9, 1.95, 165.95, 0.45]), S(p, [-2.8, 161.7, -3.2, 2.8, 164.2, 0.75], { bump: (x, y, z) => 0.016 * st(Math.abs(x), y), color: (x, y, z) => mixC(c2, c1, 0.3 - 0.28 * st(Math.abs(x), y)) }), S(d, [-1.1, 160.3, -2.4, 1.1, 162.1, -0.2])];
}
const smin2 = (f, g) => (x, y, z) => Math.min(f(x, y, z), g(x, y, z));
function pituitary(cell, c = HEAD.sella) {
  const [, y, z] = c, a = ellipsoid([0, y - 0.05, z + 0.14], [0.66, 0.36, 0.38]), p = ellipsoid([0, y - 0.03, z - 0.3], [0.36, 0.33, 0.27]), st = sweep([[0, y + 0.95, z - 0.32], [0, y + 0.6, z - 0.24], [0, y + 0.2, z - 0.08]], [0.24, 0.1, 0.14], { seg: 10 }), f = (x, Y, Z) => smin(smin(a(x, Y, Z), p(x, Y, Z), 0.05), st(x, Y, Z), 0.14), A = hex('#BE7C64'), N = hex('#DDB295'), S = hex('#D9A58C');
  return sculpt(f, { bounds: [-0.7, y - 0.45, z - 0.65, 0.7, y + 1.2, z + 0.6], cell, lip: 2, cavity: 0.4, ao: { r: 0.4, k: 0.6 }, bump: (x, y, z) => 0.012 * noise(x * 9, y * 9, z * 9), color: (x, Y, Z) => mixC(mixC(A, N, smooth(-0.04, 0.06, a(x, Y, Z) - p(x, Y, Z))), S, smooth(0.3, 0.5, Y - y)) });
}
function pineal(cell, c = [0, 165.55, -2.95]) {
  const [, y, z] = c, b = ellipsoid([0, y, z], [0.26, 0.24, 0.4], [-18, 0, 0]), st = capsule([0.1, y + 0.12, z + 0.32], [0.16, y + 0.2, z + 0.62], 0.075, 0.05), f = (x, Y, Z) => smin(b(x, Y, Z), st(Math.abs(x), Y, Z), 0.1), g = displaceBumps(f), A = hex('#C98F72'), B = hex('#8C4B3E');
  return sculpt(g, { bounds: [-0.4, y - 0.4, z - 0.5, 0.4, y + 0.4, z + 0.75], cell, lip: 2, ao: { r: 0.3, k: 0.6 }, cavity: 0.5, color: (x, Y, Z) => mixC(A, B, smooth(0.0, -0.4, noise(x * 9, Y * 9, Z * 9))) });
}
const displaceBumps = f => (x, y, z) => { const d = f(x, y, z); return d > 0.3 ? d : d - 0.03 * noise(x * 8, y * 8, z * 6); };

export async function build(ctx) {
  await ctx.step('Кора полушарий');
  const hull = hemiHull(), med = medialPlan(), slit = sylvSlit(), mask = (x, y, z) => mix(0.1, 1, smooth(0.0, 0.32, slit(x, y, z))), hm = hullMesh(hull, 0.236), red = hex('#9E2028'), blue = hex('#4F5284');
  // вложенные закрытые сетки: снаружи не видны, на сечении тела дают желудочки, таламус и базальные ядра
  const caud = caudateSDF(), vent = ventSDF(caud), lent = lentiSDF(), thal = ellipsoid([0.9, 166.4, -1.4], [0.8, 0.85, 1.7], [6, -10, 0]), in6 = f => (x, y, z) => { const d = Math.max(f(x, y, z), 0.6 - x); return d > 0.5 ? d : Math.max(d, hull(x, y, z) + 0.5); }, nest = (f, b) => sculpt(in6(f), { bounds: b, cell: 0.23, lip: 2, ao: false, smooth: 0 });
  const vg = nest(vent, [0.5, 163.8, -6.9, 3.8, 169, 3.5]), gg = merge([nest(smin2(caud, (x, y, z) => thal(x, y, z)), [0.5, 164.2, -4.4, 3.8, 168.7, 3]), nest(lent, [1.4, 164.8, -1.8, 3.6, 167.9, 3.3])]);
  for (const [side, seed] of [['L', 11], ['R', 29]]) {
    const M0 = gyrify(hull, hm, { cell: 0.236, seed, lam: 1.05, time: 21 }), M = subdivide(M0), g = pial(M, { D: 0.5, lam: 1.05, med, mask }), flip = side === 'L' ? q => q : mirrorGeom;
    ctx.add('cerebrum', flip(g), { side, mat: 'brain', color: '#ffffff', ta: 0.2, tb: 0.1, rough: 0.46, cc: 0.22, cap: '#EFE4D2' });
    ctx.add('cerebrum', flip(vg.clone()), { side, mat: 'brain', color: '#2F4A5C', tex: null, cap: '#2F4A5C' }); ctx.add('cerebrum', flip(gg.clone()), { side, mat: 'brain', color: '#A9827E', tex: null, cap: '#A9827E' });
    const ves = merge([vesselGeom(vesselTree(M0, null, [[4.6, 165.0, 2.9]], ART_T, 0.062, 0.05), red), vesselGeom(vesselTree(M0, null, VEN_R, VEN_T, 0.075, 0.055), blue)]);
    ctx.add('cerebrum', flip(ves), { side, mat: 'artery', color: '#ffffff' });
    await ctx.step('Кора полушарий');
  }
  await ctx.step('Мозжечок и ствол мозга');
  { const C = cerebellum(); ctx.add('cerebellum', C.main, FOL); for (const g of C.small) ctx.add('cerebellum', g, FOL); ctx.add('cerebellum', C.tree, { mat: 'whiteMatter', color: '#ffffff', tex: null }); }
  for (const g of brainstem(0.088)) ctx.add('brainstem', g, { mat: 'whiteMatter', color: '#ffffff', tex: 'organ', ta: 0.12, tb: 0.08 });
  ctx.add('pituitary', pituitary(0.07), { mat: 'gland', color: '#ffffff', tex: 'organ', ta: 0.3, tb: 0.2 });
  ctx.add('pineal', pineal(0.06), { mat: 'gland', color: '#ffffff', tex: 'organ', ta: 0.3, tb: 0.2 });
}

// ═════════════════════════ РАЗРЕЗ ═════════════════════════
// Всё строится в координатах тела (+X — от срединной плоскости вбок), затем переводится в сцену:
// лоб слева (−X сцены), дальнее (правое) полушарие за плоскостью среза, ближние глубокие структуры — к зрителю (+Z).
const S = 1.18, Z0 = -0.8, Y0 = 166.9;
/** Точка тела → точка сцены. far: сторона +X уходит вглубь (правое полушарие). */
const toScene = ([x, y, z], far) => [-(z - Z0) * S, (y - Y0) * S, (far ? -x : x) * S];
function place3(g, far, door) {
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { let q = toScene([p.getX(i), p.getY(i), p.getZ(i)], far), m = [-n.getZ(i), n.getY(i), far ? -n.getX(i) : n.getX(i)]; if (door) { q = door(q); m = door(m, true); } p.setXYZ(i, q[0], q[1], q[2]); n.setXYZ(i, m[0], m[1], m[2]); }
  if (far) { const I = g.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } } return g;
}
/** Чёткая плоская грань среза: marching squares по f(u,v)<0. o: {b:[u0,v0,u1,v1], h, pos(u,v)⇒xyz, n, col(u,v,d)⇒rgb} */
function section(f, o) {
  const [u0, v0, u1, v1] = o.b, h = o.h, nx = Math.ceil((u1 - u0) / h) + 1, ny = Math.ceil((v1 - v0) / h) + 1, F = new Float32Array(nx * ny), P = [], C = [], I = [], cv = new Int32Array(nx * ny).fill(-1), eh = new Int32Array(nx * ny).fill(-1), ev = new Int32Array(nx * ny).fill(-1);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[j * nx + i] = f(u0 + i * h, v0 + j * h) || 1e-6;
  const vert = (u, v, d) => { P.push(...o.pos(u, v)); C.push(...o.col(u, v, d)); return P.length / 3 - 1; };
  const corner = (i, j) => { const q = j * nx + i; return cv[q] >= 0 ? cv[q] : (cv[q] = vert(u0 + i * h, v0 + j * h, F[q])); };
  const eH = (i, j) => { const q = j * nx + i; if (eh[q] >= 0) return eh[q]; const t = F[q] / (F[q] - F[q + 1]); return (eh[q] = vert(u0 + (i + t) * h, v0 + j * h, 0)); }, eV = (i, j) => { const q = j * nx + i; if (ev[q] >= 0) return ev[q]; const t = F[q] / (F[q] - F[q + nx]); return (ev[q] = vert(u0 + i * h, v0 + (j + t) * h, 0)); };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const q = j * nx + i, a = F[q] < 0, b = F[q + 1] < 0, c = F[q + nx + 1] < 0, d = F[q + nx] < 0; if (!(a || b || c || d)) continue; const L = [];
    if (a) L.push(corner(i, j)); if (a !== b) L.push(eH(i, j)); if (b) L.push(corner(i + 1, j)); if (b !== c) L.push(eV(i + 1, j)); if (c) L.push(corner(i + 1, j + 1)); if (c !== d) L.push(eH(i, j + 1)); if (d) L.push(corner(i, j + 1)); if (d !== a) L.push(eV(i, j));
    for (let k = 2; k < L.length; k++) I.push(L[0], L[k - 1], L[k]);
  }
  const n = P.length / 3; if (!n) return null; const p3 = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], t0 = cross(sub(p3(I[1]), p3(I[0])), sub(p3(I[2]), p3(I[0]))); if (dot(t0, o.n) < 0) for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
  const g = new THREE.BufferGeometry(), N = new Float32Array(n * 3); for (let i = 0; i < n; i++) N.set(o.n, i * 3); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(C), 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1)); return prep(g);
}
/** Срединный срез структуры: [замкнутое тело x>0.012, чёткая грань на x=0]. b: [z0,y0,z1,y1] */
function halved(f, o) {
  const body = sculpt((x, y, z) => smax(f(x, y, z), 0.012 - x, 0.012), { lip: 2, ao: { r: 0.6, k: 0.7 }, cavity: 0.25, ...o, bounds: [0, o.b[1], o.b[0], o.x, o.b[3], o.b[2]], color: o.color });
  return [body, section((z, y) => f(0.0, y, z), { b: [o.b[0] - 0.1, o.b[1] - 0.1, o.b[2] + 0.1, o.b[3] + 0.1], h: o.h ?? 0.04, pos: (z, y) => [0, y, z], n: [-1, 0, 0], col: o.cut })];
}

// ───────── доли
const LOBE = { frontal: '#EAC9AC', parietal: '#CBC79F', temporal: '#DBA6A6', occipital: '#BBB1C8', pre: '#DE9C7E', post: '#A9C2AE', cingulate: '#C9AAC4', core: '#C9B4B6' };
function lobeMap(lines) {
  const byY = L => table(L.map(p => [p[1], p[2]]).sort((a, b) => a[0] - b[0]).filter((p, i, a) => !i || p[0] - a[i - 1][0] > 0.02)), byZ = L => table(L.map(p => [p[2], p[1]]).sort((a, b) => a[0] - b[0]).filter((p, i, a) => !i || p[0] - a[i - 1][0] > 0.02));
  const cen = byY(lines.central), pre = byY([...lines.precInf, ...lines.precSup]), post = byY(lines.postc), syl = byZ(lines.sylvian.slice(0, -4)), po = byY(lines.parocc);
  const ring = [...SULCI.cingulate.slice(0, 8), ...SULCI.subpar, [0.13, 168.1, -4.85], [0.13, 166.9, -4.75], ...SULCI.callosal.slice().reverse()].map(p => [p[2], p[1]]);
  const inRing = (u, v) => { let s = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > v) !== (ring[j][1] > v) && u < (ring[j][0] - ring[i][0]) * (v - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) s = !s; return s; };
  return (x, y, z) => {
    const m = 1 - smooth(0.35, 1.5, x);
    if (x < 1.0 && inRing(z, y)) return 'cingulate';
    const oc = mix(-6.05 + (172 - y) * 0.13, po(Math.max(166.4, y)), m); if (z < oc) return 'occipital';
    const sy = z > -3.7 ? syl(z) : 167.6; if (x > 1.2 && y < (x < 3.6 && z > 1.2 ? 165.0 : x < 3.6 ? 166.2 : sy) && z < 4.4) return 'temporal';
    if (x < 1.3 && y < 166 && z < 1.3) return 'temporal';
    const c = mix(cen(y), -2.05, m), a = mix(pre(clamp(y, 166.8, 173.4)), 0.35, m), b = mix(post(clamp(y, 168, 173)), -3.45, m), med = x < 0.5 && y < 170.4;
    if (!med && z > c && z < a) return 'pre'; if (!med && z <= c && z > b && y > 167.3) return 'post';
    return z > c ? 'frontal' : 'parietal';
  };
}

// ───────── глубокие структуры (сторона +X)
const caudateSDF = () => { const c = sweep([[1.3, 166.75, 2.35], [1.35, 167.05, 1.6], [1.4, 167.65, 0.5], [1.5, 168.0, -0.6], [1.75, 167.98, -1.9], [2.3, 167.45, -3.4], [3.0, 166.4, -4.05], [3.45, 165.35, -3.05], [3.5, 165.0, -1.2], [3.3, 164.9, 0.2], [2.8, 164.85, 1.3]], [[0.32, 0.46], [0.56, 0.8], [0.48, 0.6], [0.36, 0.4], [0.3, 0.32], [0.24, 0.25], [0.2, 0.2], [0.16, 0.15], [0.12, 0.12], [0.1, 0.1], [0.08, 0.08]], { n: [0, 1, 0.01], seg: 30, far: 0.8 }); return c; };
const lentiSDF = () => { const p = ellipsoid([2.75, 166.35, 0.75], [0.62, 1.2, 2.25], [0, -8, 10]), cut = ellipsoid([1.1, 166.4, 0.4], [1.35, 1.9, 2.6], [0, -14, 0]); return (x, y, z) => smax(p(x, y, z), -cut(x, y, z), 0.15); };
const ventSDF = caud => {
  const main = sweep([[0.62, 167.15, 3.15], [0.62, 167.6, 2.3], [0.62, 168.05, 1.0], [0.75, 168.3, -0.5], [1.0, 168.18, -1.9], [1.7, 167.5, -3.6], [2.5, 166.35, -4.15], [3.0, 165.2, -3.2], [3.05, 164.6, -1.3], [2.95, 164.4, 0.2], [2.75, 164.32, 1.05]], [[0.14, 0.42], [0.36, 0.66], [0.4, 0.46], [0.55, 0.3], [0.6, 0.34], [0.55, 0.62], [0.48, 0.62], [0.42, 0.36], [0.4, 0.26], [0.36, 0.22], [0.2, 0.16]], { n: [0, 1, 0.01], seg: 28, far: 0.8 });
  const occ = sweep([[1.95, 166.95, -4.0], [1.95, 166.95, -5.0], [1.7, 167.05, -5.9], [1.5, 167.1, -6.6]], [[0.45, 0.55], [0.3, 0.42], [0.18, 0.27], [0.06, 0.1]], { n: [0, 1, 0], seg: 14 });
  return (x, y, z) => smax(smin(main(x, y, z), occ(x, y, z), 0.35), -(caud(x, y, z) - 0.05), 0.06);
};
const hippoSDF = () => {
  const b = sweep([[2.55, 163.8, 0.95], [2.75, 163.8, 0.3], [2.9, 163.95, -0.7], [2.85, 164.4, -1.95], [2.55, 165.15, -3.2], [1.85, 166.15, -3.95], [1.2, 166.85, -3.85]], [[0.5, 0.36], [0.6, 0.42], [0.46, 0.38], [0.4, 0.34], [0.35, 0.3], [0.24, 0.2], [0.12, 0.1]], { n: [0, 1, 0], seg: 22, far: 0.7 }), toes = [0, 1, 2, 3, 4].map(i => ellipsoid([2.3 + 0.24 * i - 0.02 * i * i, 163.9 + 0.03 * Math.sin(i * 2), 1.2 - 0.05 * i * i * 0.9], [0.17, 0.33, 0.27], [0, 14 * i, 0]));
  const den = sweep([[2.4, 163.75, 0.5], [2.45, 163.85, -0.7], [2.42, 164.3, -1.9], [2.1, 165.1, -2.9]], 0.13, { seg: 12, far: 0.5 });
  return (x, y, z) => { let d = b(x, y, z); if (d > 0.8) return d; for (const t of toes) d = smin(d, t(x, y, z), 0.05); d -= 0.016 * Math.sin(z * 11 + x * 3) * smooth(0.3, -0.4, z); const q = den(x, y, z) - 0.022 * Math.sin(z * 26); return smin(d, q, 0.05); };
};

/** Полукруг мозжечка для разреза (масштаб ствола разреза): листковая кора, миндалина, клочок и древо жизни на срединном срезе. */
function cerebellumHalf(v4) {
  const h = ellipsoid([2.85, 162.35, -5.35], [2.95, 2.55, 3.4], [-8, 0, -12]), v = ellipsoid([0, 162.75, -4.8], [1.4, 2.7, 2.65], [-6, 0, 0]), notch = ellipsoid([0, 162.0, -9.0], [0.75, 2.4, 1.35]), val = ellipsoid([0, 159.4, -5.9], [1.1, 1.1, 2.6]), pyr = ellipsoid([0, 161.2, -5.6], [0.62, 1.1, 1.7]), O = [0, 162.35, -3.85], back = ellipsoid([0, 161.4, -1.0], [1.5, 4.2, 1.15]);
  const hull = (x, y, z) => { let d = smin(h(x, y, z), v(x, y, z), 0.8); d = smax(d, -notch(x, y, z), 0.5); d = smax(d, -val(x, y, z), 0.5); d = smin(d, pyr(x, y, z), 0.15); d = smax(d, -back(x, y, z), 0.25); return smax(d, -(v4(x, y, z) - 0.05), 0.08); };
  const F = foliated(hull, { O, half: true, cols: 44, w: 0.042, fiss: FISS, amp: 0.075, seed: 8 });
  return { main: F.g, small: [lobuleOf([1.12, 160.35, -3.75], [0.8, 0.98, 1.2], 30, 0.085), lobuleOf([2.95, 161.75, -2.05], [0.62, 0.4, 0.5], 16, 0.17)], tree: arborVitae(O, F.rr) };
}
/**
 * Древо жизни: на срединном торце из общего ствола белого вещества выходят ветви к долькам, от них — веточки к листкам.
 * Каждая веточка одета зернистым слоем, между листками — тонкие щели. Плоские ленты лежат слоями в сотых долях миллиметра перед торцом.
 */
function arborVitae(O, rr) {
  const R = rng(21), P = [], C = [], I = [], W = hex('#F5ECDC'), G = hex('#A5685C'), DK = hex('#5B2C2C'), S = f => rr(f, 1), E = [0.55, ...FISS.map(q => q[0]), 5.6], bend = f => f + 0.03 * Math.sin(f * 7);
  const v = (z, y, c, l) => { P.push(-0.003 * l, y, z); C.push(...c); return P.length / 3 - 1; };
  /** Сужающаяся лента по ломаной [[z,y,полуширина]…] со скруглёнными концами. */
  const strip = (p, c, l, grow = 0) => {
    let L0, R0; const m = p.length - 1, nrm = i => { const a = p[Math.max(0, i - 1)], b = p[Math.min(m, i + 1)], z = b[0] - a[0], y = b[1] - a[1], q = Math.hypot(z, y) || 1; return [z / q, y / q]; };
    for (let i = 0; i <= m; i++) {
      const [tz, ty] = nrm(i), w = p[i][2] + grow, L = v(p[i][0] - ty * w, p[i][1] + tz * w, c, l), Q = v(p[i][0] + ty * w, p[i][1] - tz * w, c, l);
      if (i) I.push(R0, Q, L, R0, L, L0); else { const a = v(p[0][0] - (tz * 0.8 + ty * 0.5) * w, p[0][1] - (ty * 0.8 - tz * 0.5) * w, c, l), b = v(p[0][0] - (tz * 0.8 - ty * 0.5) * w, p[0][1] - (ty * 0.8 + tz * 0.5) * w, c, l); I.push(L, a, b, L, b, Q); }
      if (i === m) { const a = v(p[i][0] + (tz * 0.8 + ty * 0.5) * w, p[i][1] + (ty * 0.8 - tz * 0.5) * w, c, l), b = v(p[i][0] + (tz * 0.8 - ty * 0.5) * w, p[i][1] + (ty * 0.8 + tz * 0.5) * w, c, l); I.push(Q, a, b, Q, b, L); }
      L0 = L; R0 = Q;
    }
  };
  const white = p => { strip(p, G, 3, 0.026); strip(p, W, 5); };
  // ветви первого порядка и их узлы: верхняя (доли I–V), задняя (VI–VII), нижняя (VIII–IX), узелок
  const GR = [[0, 4, 1.42, 0.4], [4, 7, 2.74, 0.44], [7, 11, 3.98, 0.38], [11, 12, 5.15, 0.3]], grp = GR.flatMap(([a, b], g) => Array(b - a).fill(g));
  const main = i => i === 0 || i === 12 || (grp[i] !== grp[i - 1]), cen = i => GR[Math.min(3, grp[Math.min(11, i)])][2];
  /** Угол щели i на относительном радиусе q: к глубине щель отклоняется к своей ветви. */
  const fis = E.map((e, i) => { const tg = main(i) ? e : cen(i), k = (tg - e) * 0.34, a = 0.05 * (R() - 0.5), ph = R() * 6; return q => bend(e) + k * Math.max(0, 1 - q) ** 1.5 + a * Math.sin(q * 7 + ph) * (1 - q) * 2; });
  const deep = E.map((_, i) => (main(i) ? 0.3 + 0.05 * R() : 0.52 + 0.12 * R())), pt = (f, q) => { const r = q * S(f); return [O[2] + Math.cos(f) * r, O[1] + Math.sin(f) * r]; };
  const pol = p => { const dz = p[0] - O[2], dy = p[1] - O[1], f = (Math.atan2(dy, dz) + 6.2832) % 6.2832; return [f, Math.hypot(dz, dy) / S(f), Math.hypot(dz, dy)]; };
  E.forEach((_, i) => { if (i === 0 || i === 12) return; const n = 12, p = []; for (let k = 0; k <= n; k++) { const q = mix(1 - 0.85 * FISS[i - 1][1] / S(fis[i](1)), deep[i], k / n); p.push([...pt(fis[i](q), q), mix(main(i) ? 0.022 : 0.016, 0.007, k / n)]); } strip(p, DK, 1); });
  /** Веточки вдоль ствола tr ([z,y,w]…) внутри сектора между щелями a и b. */
  const twigs = (tr, a, b, s0) => {
    const inside = (p, pad) => { const [f, q, r] = pol(p), g = pad / Math.max(0.2, r); return q * S(f) < S(f) - pad * 1.25 && f > fis[a](Math.min(1, q)) + g && f < fis[b](Math.min(1, q)) - g; };
    let L = 0; const cum = [0]; for (let i = 1; i < tr.length; i++) cum.push((L += Math.hypot(tr[i][0] - tr[i - 1][0], tr[i][1] - tr[i - 1][1]))); const at2 = s => { let i = 1; while (i < cum.length - 1 && cum[i] < s) i++; const t = clamp((s - cum[i - 1]) / (cum[i] - cum[i - 1])); return [mix(tr[i - 1][0], tr[i][0], t), mix(tr[i - 1][1], tr[i][1], t), mix(tr[i - 1][2], tr[i][2], t), Math.atan2(tr[i][1] - tr[i - 1][1], tr[i][0] - tr[i - 1][0])]; };
    for (const sd of [1, -1]) { let prev = null; for (let s = s0 + (sd > 0 ? 0 : 0.064); s < L - 0.02; s += 0.128 * (0.85 + 0.3 * R())) {
      const B = at2(s), an = B[3] + sd * (mix(1.15, 0.6, clamp((s - s0) / (L - s0)) ** 2) + 0.16 * (R() - 0.5)), d = [Math.cos(an), Math.sin(an)], cv = sd * (R() - 0.65) * 0.9; let l = 0, p = B, q; for (;;) { q = [p[0] + 0.03 * Math.cos(an + cv * l), p[1] + 0.03 * Math.sin(an + cv * l)]; if (l > 0.95 || !inside(q, 0.07)) break; p = q; l += 0.03; }
      if (l < 0.09) { prev = null; continue; }
      const tip = p, md = [B[0] + d[0] * l * 0.5, B[1] + d[1] * l * 0.5], fork = l > 0.2, e = fork ? lerp2(B, tip, 1 - 0.09 / l) : tip, w = 0.009 + 0.01 * clamp(l / 0.6);
      white([[B[0], B[1], w * 1.25], [mix(md[0], (B[0] + tip[0]) / 2, 0.5), mix(md[1], (B[1] + tip[1]) / 2, 0.5), w], [e[0], e[1], w * 0.7]]); const te = Math.atan2(tip[1] - B[1], tip[0] - B[0]);
      if (fork) for (const u of [1, -1]) white([[e[0], e[1], w * 0.7], [e[0] + 0.075 * Math.cos(te + u * 0.7), e[1] + 0.075 * Math.sin(te + u * 0.7), 0.006]]);
      for (let q = l - 0.19, u = 1; q > 0.12; q -= 0.075, u = -u) { const m = lerp2(B, tip, q / l); white([[m[0], m[1], w * 0.6], [m[0] + 0.06 * Math.cos(te + u * 1.0), m[1] + 0.06 * Math.sin(te + u * 1.0), 0.006]]); }
      if (prev) { // щель между соседними листками
        const a0 = lerp2(prev.B, B, 0.5), a1 = lerp2(prev.tip, tip, 0.5), n = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) || 1, u = [(a1[0] - a0[0]) / n, (a1[1] - a0[1]) / n]; let x = a1; for (let k = 0; k < 8 && inside(x, 0.035); k++) x = [x[0] + u[0] * 0.02, x[1] + u[1] * 0.02]; strip([[...x, 0.01], [...lerp2(a0, a1, 0.35), 0.004]], DK, 2);
      }
      prev = { B, tip };
    } }
  };
  const lerp2 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
  for (const [a, b, f0, q0] of GR) {
    const solo = b - a === 1, f = q => mix(f0, solo ? (fis[a](q) + fis[b](q)) / 2 : f0, smooth(0.2, 0.6, q)), stem = [0.05, 0.16, 0.27, q0].map((q, i) => [...pt(f(q), q), [0.2, 0.16, 0.12, 0.085][i]]); strip(stem, G, 3, 0.03); strip(stem, W, 5); twigs(stem, a, b, 0.55);
    for (let i = a; i < b; i++) { const ph = R() * 6, n = 7, tr = [], big = E[i + 1] - E[i] > 0.4; for (let k = 0; k <= n; k++) { const q = mix(q0 * 0.86, 0.925, k / n), c = (fis[i](q) + fis[i + 1](q)) / 2 + 0.035 * Math.sin(q * 9 + ph) * (1 - q); tr.push([...pt(mix(f(q0), c, smooth(q0 * 0.8, q0 * 1.55, q)), q), mix(big ? 0.056 : 0.044, 0.011, (k / n) ** 0.8)]); } white(tr); twigs(tr, i, i + 1, 0.12); }
  }
  // мозговое тело мозжечка, ядро шатра и верхний мозговой парус
  { const n = 22, c = v(O[2] + 0.05, O[1] + 0.02, W, 5); for (let i = 0; i < n; i++) { const w = k => { const f = k / n * 6.2832; const r = 0.58 + 0.12 * Math.sin(f * 3 + 1) + 0.05 * Math.sin(f * 5); return v(O[2] + 0.05 + Math.cos(f) * r * 1.15, O[1] + 0.02 + Math.sin(f) * r, W, 5); }, A = w(i), B = w((i + 1) % n); I.push(c, A, B); } }
  strip([[O[2] + 0.2, O[1] - 0.02, 0.26], [-3.15, 162.22, 0.17], [-2.98, 162.12, 0.1]], W, 5); strip([[-3.42, 162.3, 0.075], [-3.22, 162.24, 0.06]], hex('#C79A86'), 7); strip([[-2.98, 162.12, 0.1], [-2.72, 162.6, 0.05], [-2.42, 163.15, 0.04], [-2.2, 163.7, 0.045]], W, 5);
  const g = new THREE.BufferGeometry(), n = P.length / 3, N = new Float32Array(n * 3); for (let i = 0; i < n; i++) N[i * 3] = -1; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(C), 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1)); return prep(g);
}

export async function buildDetail(ctx, name) {
  if (name !== 'brain') return;
  const W0 = hex('#F0E6D3'), WH = '#ffffff', brainM = { mat: 'brain', color: WH, ta: 0.1, tb: 0.06, rough: 0.47, cc: 0.2 }, FARW = { part: 'Правое полушарие', partLat: 'Hemispherium dextrum', pin: [-1.04, 0.05, -1.59] }, P = (x, y, z, far = true) => toScene([x, y, z], far), WM = { mat: 'whiteMatter', color: WH, tex: null };
  const half = (id, f, o, m) => { const [body, face] = halved(f, o); ctx.add(id, place3(body, true), m); ctx.add(id, place3(face, true), { ...m, tex: null, double: true }); };
  // ───── дальнее полушарие: кора с долями
  await ctx.step('Кора: рост извилин');
  const base = hemiHull(), cc2 = midSweep(CC, CC_R), hole = midSweep([[-3.1, 166.9], [-1.6, 167.05], [0.4, 167.0], [2.1, 167.2]], [0.95, 1.85, 1.9, 1.15]);
  const rec2 = (y, z) => Math.min(smin(cc2(0, y, z) - 0.09, hole(0, y, z), 0.3), Math.max(y - 166.5, Math.abs(z + 0.9) - 2.1));
  const slit = sylvSlit(), mask = (x, y, z) => mix(0.1, 1, smooth(0.0, 0.32, slit(x, y, z)));
  const M0 = gyrify(base, hullMesh(base, 0.22), { cell: 0.22, seed: 29, lam: 1.05, time: 21 }), M1 = subdivide(M0), M2 = subdivide(M1, (a, b) => Math.min(phase(M1.U[a]), phase(M1.U[b])) < 0.3), lobe = lobeMap(M0.lines);
  const dent = (M, to) => { const P = M.P.slice(), rr = new Float32Array(M.n).fill(9); for (let i = 0; i < M.n; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; if (x > to + 0.4 || y < 164) continue; const r = rr[i] = rec2(y, z); if (x < to && r < 0.03) P[i * 3] = mix(x, to, smooth(0.04, -0.3, r)); } return { ...M, P, rr }; };
  const D2 = dent(M2, 1.35), far = pial(D2, { D: 0.6, lam: 1.05, mask: (x, y, z, i) => mask(x, y, z) * (D2.rr[i] > 5 ? 1 : smooth(0.02, 0.3, D2.rr[i])) });
  await ctx.step('Доли полушария');
  { // нежные тона долей: цвет класса сглажен по сетке, борозды остаются тёмными
    const { n, P: HP, I, U } = M2, T = Object.fromEntries(Object.entries(LOBE).map(([k, v]) => [k, hex(v)])), keys = new Array(n); let A = new Float32Array(n * 3); const C = far.attributes.color, b0 = hex(PIA);
    for (let i = 0; i < n; i++) { const x = HP[i * 3], y = HP[i * 3 + 1], z = HP[i * 3 + 2]; keys[i] = D2.rr[i] < 0.05 ? 'core' : lobe(x, y, z); A.set(T[keys[i]], i * 3); }
    for (let s = 0; s < 3; s++) { const B = A.slice(), K = new Float32Array(n).fill(1); for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e] * 3, b = I[t + (e + 1) % 3] * 3; for (let c = 0; c < 3; c++) B[a + c] += A[b + c]; K[a / 3]++; } for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) B[i * 3 + c] /= K[i]; A = B; }
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const k = keys[i] === 'core' ? 1 : 0.6, tone = mix(1, A[i * 3 + c] / b0[c], k); C.array[i * 3 + c] = Math.min(1, C.array[i * 3 + c] * tone); }
    { const core = hex('#CDB3B0'), dk = hex('#6B2F33'); for (let i = 0; i < n; i++) { const r = D2.rr[i]; if (r > 0.3) continue; const c = r < 0.03 ? mixC(core, dk, smooth(-0.55, -0.02, r)) : mixC(dk, [C.array[i * 3], C.array[i * 3 + 1], C.array[i * 3 + 2]], smooth(0.1, 0.3, r)); for (let e = 0; e < 3; e++) C.array[i * 3 + e] = c[e]; } }
    const by = {}; for (let t = 0; t < I.length; t += 3) { const k = keys[I[t]] === keys[I[t + 1]] ? keys[I[t]] : keys[I[t + 2]]; (by[k] ||= []).push(I[t], I[t + 1], I[t + 2]); }
    const sub3 = ix => { const re = new Int32Array(n).fill(-1), v = []; const out = new Uint32Array(ix.length); ix.forEach((q, i) => { if (re[q] < 0) { re[q] = v.length; v.push(q); } out[i] = re[q]; }); const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) { const s = far.attributes[k].array, r = new Float32Array(v.length * 3); v.forEach((q, i) => { r[i * 3] = s[q * 3]; r[i * 3 + 1] = s[q * 3 + 1]; r[i * 3 + 2] = s[q * 3 + 2]; }); g.setAttribute(k, new THREE.BufferAttribute(r, 3)); } g.setIndex(new THREE.BufferAttribute(out, 1)); return prep(g); };
    const ID = { frontal: ['brain.lobe-frontal', P(0, 169.6, 5.9)], parietal: ['brain.lobe-parietal', P(0, 171.4, -4.6)], temporal: ['brain.lobe-temporal', [-2.87, -4.06, -6.53]], occipital: ['brain.lobe-occipital', P(0, 168.6, -7.2)], pre: ['brain.gyrus-pre', P(0.2, 172.6, -0.6)], post: ['brain.gyrus-post', P(0.2, 172.6, -2.8)], cingulate: ['brain.cingulate', P(0, 170.0, 0.0)] };
    for (const k in ID) if (by[k]) ctx.add(ID[k][0], place3(sub3(by[k]), true), { ...brainM, pin: ID[k][1] });
    if (by.core) ctx.add('brain.white', place3(sub3(by.core), true), { mat: 'whiteMatter', color: WH, tex: null, ...FARW });
    // белая сердцевина под корой: видна, если скрыть доли
    const MW = subdivide(M0, (a, b) => Math.min(phase(M0.U[a]), phase(M0.U[b])) < 0.4), DW = dent(MW, 1.75), Q = new Float32Array(MW.n * 3), CW = new Float32Array(MW.n * 3), w0 = hex('#EFE4D0'), w1 = hex('#C9A896');
    for (let i = 0; i < MW.n; i++) { let h = (0.42 + 0.9 * (0.8 + 0.6 * MW.S[i]) * (1 - Math.sqrt(1 - (1 - phase(MW.U[i])) ** 1.6))) * smooth(-0.12, 0.02, DW.rr[i]); const sy = smooth(0.55, 0.2, slit(MW.P[i * 3], MW.P[i * 3 + 1], MW.P[i * 3 + 2])); for (let t = 0; t < 7; t++) { const e = [0, 1, 2].map(c => MW.P[i * 3 + c] - mix(MW.N[i * 3 + c], c ? 0 : 1.6, sy) * h); if (base(...e) < -0.55 * h) break; h *= 0.72; } for (let c = 0; c < 3; c++) { Q[i * 3 + c] = DW.P[i * 3 + c] - mix(MW.N[i * 3 + c], c ? 0 : 1.6, sy) * h; CW[i * 3 + c] = mix(w0[c], w1[c], smooth(0.35, 0.95, h)); } }
    const gw = new THREE.BufferGeometry(); gw.setAttribute('position', new THREE.BufferAttribute(Q, 3)); gw.setAttribute('normal', new THREE.BufferAttribute(meshNormals(Q, MW.I, MW.n), 3)); gw.setAttribute('color', new THREE.BufferAttribute(CW, 3)); gw.setIndex(new THREE.BufferAttribute(MW.I.slice(), 1)); ctx.add('brain.white', place3(prep(gw), true), { mat: 'whiteMatter', color: WH, tex: null, ...FARW });
  }
  { const red = hex('#A3222A'), med = vesselTree(M0, (x, y, z) => x < 1 && y > 164 && rec2(y, z) < 0.06, [[0.13, 165.9, 2.9]], [[0.13, 168.4, 5.6], [0.13, 170.6, 4.6], [0.13, 172.0, 2.6], [0.13, 172.6, 0.3], [0.13, 172.4, -2.2], [0.13, 171.2, -4.6], [0.13, 169.6, -4.2], [0.13, 170.6, 0.4], [0.13, 166.9, 5.2]], 0.06, 0.05), lat = vesselTree(M0, null, [[4.6, 165.0, 2.9]], ART_T, 0.062, 0.05);
    ctx.add('brain.cingulate', place3(vesselGeom(med, red, 0.2), true), { mat: 'artery', color: WH, pickable: false }); ctx.add('brain.lobe-parietal', place3(vesselGeom(lat, red, 0.3), true), { mat: 'artery', color: WH, pickable: false }); }

  // ───── срединные структуры
  await ctx.step('Мозолистое тело и промежуточный мозг');
  const ccSDF = (x, y, z) => smax(cc2(0, y - 0.1 * x * x, z), x - 1.25, 0.12), ccStr = (y, z) => 0.5 + 0.5 * noise(z * 14 - (y - 168) * 3, y * 3, 2);
  half('brain.callosum', ccSDF, { b: [-4.5, 165.8, 3.7, 169.6], x: 1.35, cell: 0.08, h: 0.035, color: () => W0, cut: (z, y, d) => mixC(mixC(hex('#F7EFE0'), hex('#E2D0B8'), 0.55 * ccStr(y, z)), hex('#CBAE98'), smooth(-0.05, 0, d)) }, { ...WM, pin: P(0, 169.05, 0.6) });
  // стенка III желудочка: таламус, под гипоталамической бороздой — гипоталамус, сзади — покрышка среднего мозга
  const thP = outline([[0.62, 166.42], [0.36, 166.88], [-0.4, 167.2], [-1.5, 167.32], [-2.5, 167.16], [-3.1, 166.78], [-3.22, 166.3], [-2.8, 165.95], [-2.2, 165.8], [-1.3, 165.7], [-0.45, 165.88], [0.22, 166.13]]), adh = ellipsoid([0, 166.62, -0.95], [0.6, 0.17, 0.24]), pulv = ellipsoid([1.35, 166.35, -2.65], [0.8, 0.62, 0.78]), thB = prism(thP, 0.9, 0.42, 1.06), thal = (x, y, z) => smin(smin(thB(x, y, z), pulv(x, y, z), 0.3), adh(x, y, z), 0.08);
  const TH = hex('#CB9088'), TH2 = hex('#E3BCAE');
  half('brain.thalamus', thal, { b: [-3.6, 165.4, 0.8, 167.5], x: 2.2, cell: 0.08, color: (x, y, z) => mixC(mixC(TH, TH2, 0.5 + 0.5 * fbm(x * 2, y * 2, z * 2, 3)), W0, 0.7 * smooth(0.09, 0.0, Math.abs(y - (167.2 - 0.06 * (z + 1.3) ** 2))) * smooth(0.6, 0.25, x)), cut: () => TH2 }, { mat: 'organ', color: WH, tex: 'organ', ta: 0.2, tb: 0.1, cap: '#D9A99C', pin: P(0.17, 166.55, -1.9) });
  const hyP = outline([[0.62, 166.4], [0.22, 166.14], [-0.45, 165.9], [-1.3, 165.76], [-1.2, 165.5], [-0.62, 165.2], [-0.1, 164.98], [0.6, 164.98], [1.0, 165.05], [1.2, 165.4], [1.16, 165.95], [0.92, 166.3]]), hyB = prism(hyP, 0.45, 0.16, 0.56), floor = sweep([[0, 166.0, 1.06], [0, 165.65, 1.2], [0, 165.32, 1.24], [0, 165.08, 1.02], [0, 164.92, 0.82], [0, 165.0, 0.55], [0, 164.98, 0.1], [0, 164.98, -0.35], [0, 165.1, -0.62]], [[0.3, 0.045], [0.4, 0.045], [0.4, 0.05], [0.4, 0.06], [0.3, 0.07], [0.4, 0.07], [0.45, 0.07], [0.45, 0.08], [0.4, 0.09]], { n: [[0, 0, 1], [0, 0.2, 1], [0, 1, 0.5], [0, 1, 0.3], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0.2]], seg: 26 }), mam = ellipsoid([0.17, 164.83, -0.3], [0.21, 0.2, 0.2]);
  const hypo = (x, y, z) => smin(smin(hyB(x, y, z), floor(x, y, z), 0.05), mam(x, y, z), 0.06), HY = hex('#D2A591');
  half('brain.hypothalamus', hypo, { b: [-1.4, 164.55, 1.4, 166.5], x: 1.1, cell: 0.06, h: 0.03, color: (x, y, z) => mixC(HY, W0, smooth(0.06, 0, mam(x, y, z))), cut: (z, y) => mixC(hex('#E0B79D'), W0, smooth(0.03, -0.03, mam(0, y, z))) }, { mat: 'organ', color: WH, tex: 'organ', ta: 0.2, tb: 0.08, cap: '#DBA68E', pin: P(0.13, 165.5, 0.4) });
  // свод: спайка под валиком, тело, столб к сосцевидному телу; передняя спайка
  const fxB = sweep([[0.08, 167.72, -3.0], [0.1, 168.12, -2.2], [0.12, 168.1, -1.3], [0.12, 167.8, -0.25], [0.12, 167.2, 0.56], [0.13, 166.5, 0.86], [0.17, 165.95, 0.72], [0.2, 165.4, 0.2], [0.2, 164.98, -0.2]], [[0.22, 0.13], [0.22, 0.16], [0.2, 0.16], [0.17, 0.16], [0.14, 0.14], [0.12, 0.12], [0.1, 0.1], [0.08, 0.08], [0.07, 0.07]], { n: [0, 1, 0.2], seg: 28, far: 0.6 }), ac = ellipsoid([0, 166.1, 1.06], [0.5, 0.15, 0.11]), FX = (z, y, d) => mixC(hex('#F4EAD8'), hex('#CDB199'), smooth(-0.04, 0, d));
  half('brain.fornix', (x, y, z) => Math.min(fxB(x, y, z), ac(x, y, z)), { b: [-3.4, 164.7, 1.3, 168.5], x: 0.7, cell: 0.055, h: 0.03, color: () => W0, cut: FX }, { ...WM, pin: P(0.1, 166.5, 0.86) });
  const crusF = sweep([[0.12, 167.75, -2.95], [0.6, 167.45, -3.5], [1.35, 166.85, -3.9], [2.0, 165.98, -3.72], [2.36, 165.12, -2.85], [2.42, 164.5, -1.6], [2.38, 164.28, -0.4], [2.35, 164.3, 0.45]], [[0.2, 0.08], [0.2, 0.08], [0.19, 0.08], [0.17, 0.07], [0.16, 0.07], [0.15, 0.06], [0.12, 0.05], [0.05, 0.03]], { n: [0.3, 1, 0], seg: 26, far: 0.6 });
  ctx.add('brain.fornix', place3(sculpt(crusF, { bounds: [-0.1, 164.1, -4.2, 2.75, 168, 0.65], cell: 0.055, lip: 2, ao: { r: 0.4, k: 0.4 }, color: () => W0 }), false), WM);
  { const sh = new THREE.Shape(), Q = [[1.5, 166.35], [2.25, 166.48], [2.68, 167.0], [2.62, 167.62], [2.05, 168.3], [0.8, 168.74], [-0.8, 168.84], [-2.05, 168.45], [-1.7, 168.2], [-0.9, 168.05], [-0.1, 167.75], [0.52, 167.25], [0.8, 166.6], [1.05, 166.25]]; sh.moveTo(...Q[0]); sh.splineThru(Q.slice(1).map(q => new THREE.Vector2(...q))); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false, curveSegments: 40 }); g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i)); g.deleteAttribute('uv'); const q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setXYZ(i, 0.09 - q.getZ(i), q.getY(i), q.getX(i)); g.computeVertexNormals(); prep(g); ctx.add('brain.fornix', place3(g, true), { mat: 'membrane', color: '#E3C3B6', opacity: 0.85, part: 'Прозрачная перегородка', partLat: 'Septum pellucidum', pin: P(0.03, 167.6, 1.6) }); }
  // III желудочек: щель между таламусами с зрительным, воронковым и шишковидным карманами; в крыше — сосудистое сплетение
  { const v3P = outline([[0.72, 166.55], [0.4, 167.0], [-0.4, 167.32], [-1.5, 167.44], [-2.5, 167.28], [-3.12, 166.75], [-2.78, 166.38], [-2.72, 166.1], [-2.36, 166.02], [-2.02, 165.78], [-1.3, 165.62], [-0.65, 165.28], [-0.1, 165.08], [0.55, 165.08], [0.8, 165.0], [1.0, 165.15], [1.16, 165.4], [1.1, 165.9], [0.95, 166.2]]), v3 = prism(v3P, 0.062, 0.03, 0.075); ctx.add('brain.ventricle-3', place3(sculpt((x, y, z) => smax(v3(x, y, z), -(adh(0, y, z) - 0.03), 0.03), { bounds: [0, 164.9, -3.3, 0.16, 167.6, 1.3], cell: 0.045, lip: 2, ao: false }), true), { mat: 'fluid', color: '#B4E3FA', opacity: 0.15, pin: P(0, 166.1, -0.2), order: 5 });
    const path = [[0.06, 166.75, 0.62], [0.06, 167.18, 0.1], [0.06, 167.42, -0.9], [0.06, 167.48, -1.9], [0.06, 167.2, -2.75], [0.06, 166.6, -3.2]]; ctx.add('brain.ventricle-3', place3(merge([0, 1].map(k => tube(path.map(([x, y, z], i) => [x + 0.03 * k, y - 0.05 * k + 0.02 * Math.sin(i * 5), z + 0.08 * k]), t => 0.035 + 0.05 * Math.abs(noise(t * 34, k * 5.3, 0.7)) + 0.02 * Math.sin(t * 90), { radial: 7, step: 0.045 }))), true), { mat: 'mucosa', color: '#A8544E', tex: null, part: 'Сосудистое сплетение', partLat: 'Plexus choroideus ventriculi tertii', pin: P(0.02, 167.45, -1.4) }); }
  // зрительный перекрёст, гипофиз, эпифиз
  { const N0 = hex('#EAD7A6'), N1 = hex('#D0B27A'), sweepC = sweep([[0.2, 165.12, 1.65], [0.6, 165.05, 2.3], [1.15, 164.95, 3.3], [1.55, 164.9, 4.3]], [0.17, 0.17, 0.18, 0.18], { seg: 14 }), sweepT = sweep([[0.2, 165.12, 1.45], [0.65, 165.25, 0.8], [1.15, 165.4, 0.0], [1.5, 165.55, -0.9]], [[0.16, 0.12], [0.17, 0.11], [0.16, 0.1], [0.13, 0.08]], { n: [0, 1, 0], seg: 14 }), body = ellipsoid([0, 165.12, 1.52], [0.36, 0.13, 0.24]), X = (x, y, z) => { const a = Math.abs(x); return smin(smin(body(a, y, z), sweepC(a, y, z), 0.1), sweepT(a, y, z), 0.1); };
    half('brain.chiasm', X, { b: [-1.1, 164.6, 4.5, 165.8], x: 1.8, cell: 0.06, h: 0.03, color: (x, y, z) => mixC(N0, N1, 0.5 + 0.5 * noise(x * 6 + z * 2, y * 9, z * 1.5)), cut: () => hex('#F1E2B8') }, { mat: 'nerve', color: WH, uv: false, ta: 0.15, pin: P(0, 165.12, 1.55) });
    const c = [0, 164.02, 1.5], aL = ellipsoid([0, c[1] - 0.05, c[2] + 0.16], [0.66, 0.38, 0.4]), pL = ellipsoid([0, c[1] - 0.02, c[2] - 0.32], [0.4, 0.34, 0.28]), st = sweep([[0, 164.95, 0.82], [0, 164.72, 0.96], [0, 164.35, 1.2]], [0.13, 0.075, 0.11], { seg: 10 }), pit = (x, y, z) => smin(smin(aL(x, y, z), pL(x, y, z), 0.05), st(x, y, z), 0.12), A = hex('#C97A5E'), B = hex('#E3B99A'), pc = (x, y, z) => mixC(mixC(A, B, smooth(-0.05, 0.05, aL(x, y, z) - pL(x, y, z))), B, smooth(0.32, 0.45, y - c[1]));
    half('brain.pituitary', pit, { b: [0.55, 163.5, 2.15, 165.1], x: 0.7, cell: 0.055, h: 0.025, color: pc, cut: (z, y, d) => mixC(mixC(pc(0, y, z), hex('#8E4A3C'), 0.35 * smooth(0, 0.6, noise(z * 9, y * 9, 1))), hex('#7A3A30'), smooth(-0.03, 0, d)) }, { mat: 'gland', color: WH, tex: 'organ', ta: 0.2, tb: 0.15, cap: '#C98A6C', pin: P(0, 164.0, 1.55) });
    const pn = ellipsoid([0, 165.93, -3.17], [0.27, 0.25, 0.42], [-16, 0, 0]), hab = capsule([0.05, 166.12, -2.84], [0.2, 166.22, -2.3], 0.07, 0.05), pf = displaceBumps((x, y, z) => smin(pn(x, y, z), hab(x, y, z), 0.1));
    half('brain.pineal', pf, { b: [-3.75, 165.5, -2.15, 166.45], x: 0.4, cell: 0.05, h: 0.025, color: () => hex('#C98663'), cut: (z, y, d) => mixC(hex('#D9A07E'), hex('#8E4C3A'), Math.max(0.6 * smooth(0.1, 0.5, noise(z * 11, y * 11, 4)), smooth(-0.03, 0, d))) }, { mat: 'gland', color: WH, tex: 'organ', ta: 0.2, cap: '#D9A07E', pin: P(0, 165.93, -3.2) }); }

  // ───── ствол и мозжечок
  await ctx.step('Ствол и мозжечок');
  { const { mid, pons, med, v4, aq } = stemForms(), base1 = hex('#E9D6BE'), pinkG = hex('#C6988A'), tegm = hex('#DDBDA6'), wht = hex('#F3E8D5'), edge = (c, d) => mixC(c, hex('#B98C7B'), smooth(-0.045, 0, d)), stripes = (x, y) => Math.sin((y - 162.6) * (1 - 0.05 * x * x) * 18 + noise(x * 1.2, y * 2, 5) * 3), dot2 = (z, y, a, b, r) => smooth(r, r * 0.45, Math.hypot(z - a, (y - b) * 0.8));
    half('brain.midbrain', mid, { b: [-2.95, 163.7, 0.6, 166.1], x: 2.3, cell: 0.07, h: 0.03, color: (x, y, z) => mixC(base1, tegm, 0.45 * smooth(-1.4, -2.2, z)), cut: (z, y, d) => { let c = mixC(tegm, base1, 0.5 + 0.5 * noise(z * 4, y * 4, 3)); c = mixC(c, pinkG, 0.75 * smooth(0.26, 0.14, aq(0, y, z))); c = mixC(c, wht, 0.8 * Math.max(dot2(z, y, -1.3, 164.25, 0.42), dot2(z, y, -2.14, 165.86, 0.16))); return edge(c, d); } }, { ...WM, pin: P(0, 164.75, -1.3) });
    half('brain.pons', pons, { b: [-3.4, 161.1, 1.0, 164.1], x: 3.1, cell: 0.08, h: 0.03, bump: (x, y, z) => 0.014 * stripes(x, y) * smooth(-1.2, -0.6, z + x * 0.3), color: (x, y, z) => mixC(base1, tegm, 0.35 - 0.3 * stripes(x, y)), cut: (z, y, d) => { const arc = z + 0.62 + 0.1 * (y - 162.6), bas = smooth(-0.06, 0.1, arc), fib = smooth(0.0, 0.6, noise(z * 7 + 0.5 * y, y * 1.1, 8)), nucl = smooth(0.05, 0.5, noise(z * 13, y * 9, 3)); let c = mixC(tegm, pinkG, 0.4 + 0.3 * noise(z * 4, y * 3, 6)); c = mixC(c, wht, 0.55 * smooth(0.14, 0.05, Math.abs(z - (-1.38 - 0.02 * (y - 162) ** 2)))); c = mixC(c, mixC(mixC(hex('#E6CDB4'), wht, 0.75 * fib), hex('#C9A08C'), 0.55 * nucl * (1 - fib)), bas); return edge(c, d); } }, { ...WM, pin: P(0, 162.6, 0.3) });
    half('brain.medulla', med, { b: [-3.0, 157.9, 0.3, 162.8], x: 1.9, cell: 0.065, h: 0.03, color: (x, y, z) => mixC(base1, tegm, 0.25 + 0.2 * noise(x * 7, y * 1.5, z * 7)), cut: (z, y, d) => { const ax = at([[-0.72, 161.4], [-1.05, 160.6], [-1.5, 159.6], [-1.84, 158.6], [-1.92, 158]].map(p => [p[0], p[1], 0]), clamp((161.4 - y) / 3.4))[0], o = z - ax, X = Math.sin((y - z * 1.5) * 16) * smooth(159.9, 159.6, y) * smooth(158.6, 158.9, y); let c = mixC(tegm, pinkG, 0.6 * smooth(0.05, -0.3, o)); c = mixC(c, wht, smooth(0.16, 0.4, o) * (0.85 - 0.35 * smooth(0, 0.6, X))); c = mixC(c, hex('#8C5A50'), 0.8 * smooth(0.028, 0.0, Math.abs(o + 0.2)) * smooth(159.75, 159.5, y)); return edge(c, d); } }, { ...WM, pin: P(0, 160.0, -1.2) });
    ctx.add('brain.ventricle-4', place3(sculpt((x, y, z) => smax(smin(v4(x, y, z) + 0.02, aq(x, y, z) + 0.012, 0.05), 0.012 - x, 0.02), { bounds: [0, 159.7, -3.0, 1.2, 166, -1.4], cell: 0.05, lip: 2, ao: false }), true), { mat: 'fluid', color: '#58B9EA', opacity: 0.42, pin: P(0, 162.0, -2.0), order: 5 });
    const cb = cerebellumHalf(v4), cp = { pin: P(0, 163.4, -5.4) }; ctx.add('brain.cerebellum', place3(cb.main, true), { ...FOL, ...cp }); for (const g of cb.small) ctx.add('brain.cerebellum', place3(g, true), { ...FOL, ...cp }); ctx.add('brain.cerebellum', place3(cb.tree, true), { mat: 'whiteMatter', color: WH, tex: null, double: true, ...cp }); }

  // ───── глубокие структуры ближнего полушария
  await ctx.step('Базальные ядра, гиппокамп, желудочки');
  const caud = caudateSDF(), lent = lentiSDF(), vent = ventSDF(caud), BG = hex('#9C86AC'), BG2 = hex('#C2AEC4'), near = (g, id, o) => ctx.add(id, place3(g, false), o);
  near(sculpt(vent, { bounds: [0, 163.8, -6.9, 3.8, 169.0, 3.5], cell: 0.085, lip: 2, ao: false }), 'brain.ventricle-lat', { mat: 'fluid', color: '#4FB2F0', opacity: 0.5, pin: P(1.0, 168.45, -1.2, false), order: 6 });
  near(sculpt(caud, { bounds: [0.6, 164.2, -4.4, 3.8, 168.7, 3.0], cell: 0.085, lip: 2, ao: { r: 0.7, k: 0.6 }, color: (x, y, z) => mixC(BG, BG2, 0.5 + 0.5 * fbm(x * 2, y * 2, z * 2, 3)) }), 'brain.basal', { mat: 'organ', color: WH, tex: 'organ', ta: 0.25, tb: 0.05, cc: 0.15, rough: 0.42, part: 'Хвостатое ядро', partLat: 'Nucleus caudatus', pin: P(1.9, 167.2, 1.7, false) });
  near(sculpt(hippoSDF(), { bounds: [1.0, 163.3, -4.3, 3.6, 167.1, 1.5], cell: 0.065, lip: 2, cavity: 0.15, ao: { r: 0.6, k: 0.6 }, color: (x, y, z, a, b) => mixC(mixC(hex('#D9A055'), hex('#E9C185'), 0.5 + 0.5 * fbm(x * 2, y * 2, z * 2, 3)), hex('#F3E3C4'), 0.75 * smooth(0.35, 0.85, b)) }), 'brain.hippocampus', { mat: 'organ', color: WH, tex: 'organ', ta: 0.25, tb: 0.05, cc: 0.2, rough: 0.4, pin: P(3.3, 164.1, -0.6, false) });
  { const am = union(0.25, ellipsoid([2.42, 164.8, 2.1], [0.42, 0.4, 0.58], [24, 20, 0]), ellipsoid([2.66, 164.7, 1.72], [0.3, 0.33, 0.36]), ellipsoid([2.24, 165.02, 1.8], [0.25, 0.22, 0.32])); near(sculpt(displaceN(am, 0.03, 3.2), { bounds: [1.7, 164.1, 1.1, 3.2, 165.7, 2.9], cell: 0.06, lip: 2, cavity: 0.4, ao: { r: 0.4, k: 0.6 }, color: (x, y, z) => mixC(hex('#C9705F'), hex('#DE9C88'), 0.5 + 0.5 * fbm(x * 3, y * 3, z * 3, 3)) }), 'brain.amygdala', { mat: 'organ', color: WH, tex: 'organ', ta: 0.25, tb: 0.06, cc: 0.2, rough: 0.42, pin: P(2.9, 164.8, 1.8, false) }); }

  // ───── отвёрнутый передний блок ближнего полушария с корональным срезом
  await ctx.step('Корональный срез');
  frontBlock(ctx, base, M1, caud, lent, vent);
  flows(ctx);
  ctx.set({ view: { az: 10, el: 8, dist: 57, target: [-4.2, -0.9, 0] } });
}
const displaceN = (f, a, k) => (x, y, z) => { const d = f(x, y, z); return d > 0.4 ? d : d - a * noise(x * k, y * k, z * k); };

/** Потоки: ликвор по желудочкам, импульсы в мозолистом теле, лучистом венце и пирамидном пути. */
function flows(ctx) {
  const F = (id, pts, o, far = false) => ctx.flow({ id, pts: pts.map(p => toScene(p, far)), shape: 'dot', ...o }), csf = { color: '#9FE4FF', glow: 0.9, speed: 0.55, size: 0.075, opacity: 0.9 };
  F('brain.ventricle-lat', [[2.85, 164.25, 1.0], [3.1, 164.4, -0.6], [3.05, 165.15, -2.8], [2.5, 166.3, -3.65], [1.7, 167.4, -3.2], [0.95, 168.2, -1.8], [0.6, 168.2, -0.2], [0.35, 167.6, 0.7]], { ...csf, n: 46, spread: 0.24 });
  F('brain.ventricle-lat', [[0.6, 167.2, 3.0], [0.55, 167.8, 2.2], [0.45, 167.9, 1.2], [0.3, 167.4, 0.75]], { ...csf, n: 16, spread: 0.2 });
  F('brain.ventricle-3', [[0.06, 166.9, 0.6], [0.07, 166.0, 0.2], [0.07, 165.75, -0.8], [0.06, 165.7, -2.0]], { ...csf, n: 14, spread: 0.1 }, true);
  F('brain.ventricle-4', [[0.0, 165.85, -2.05], [0.0, 164.6, -1.93], [0.02, 163.7, -1.9], [0.1, 162.8, -1.95], [0.1, 161.8, -2.05], [0.05, 160.8, -2.05], [0.02, 160.0, -2.3]], { ...csf, n: 26, spread: 0.09 }, true);
  const imp = { color: '#FFE08A', glow: 1.6, speed: 5, size: 0.055, spread: 0.05, opacity: 0.95 };
  // комиссуральные волокна: от медиальной коры к поперечному сечению мозолистого тела
  const fan = [[[166.9, 5.6], [167.0, 4.4], [167.1, 3.3]], [[169.5, 5.5], [168.7, 4.0], [168.0, 3.0]], [[171.6, 3.6], [170.0, 2.7], [168.7, 2.0]], [[172.9, 1.2], [170.9, 0.8], [169.1, 0.6]], [[173.3, -1.2], [171.2, -1.1], [169.1, -0.9]], [[172.8, -3.0], [170.6, -2.5], [168.7, -2.3]], [[171.4, -5.0], [169.7, -4.0], [168.0, -3.45]], [[169.2, -7.6], [168.2, -5.6], [167.5, -3.9]]];
  for (const p of fan) F('brain.callosum', p.map(([y, z], i) => [i === 2 ? -0.05 : -0.16, y, z]), { ...imp, n: 8, size: 0.05 }, true);
  // пирамидный путь: ножка мозга → основание моста → пирамида
  F('brain.pons', [[-0.06, 163.9, 0.0], [-0.06, 162.9, 0.25], [-0.06, 161.9, 0.0], [-0.06, 160.9, -0.4], [-0.06, 159.8, -0.9], [-0.06, 158.4, -1.5]], { ...imp, n: 9, spread: 0.12 }, true);
}

/** Передний блок ближнего полушария: объёмное поле коры (борозды — щели вдоль нормали к оболочке), плоскость z = ZC. */
const ZC = 1.6;
function frontBlock(ctx, base, M, caud, lent, vent) {
  const lam = 1.05, { P: V, N, U, G, S: Pr, n } = M, g = 0.1, x0 = -0.15, y0 = 161.7, z0 = ZC - 0.25, nx = 71, ny = 126, nz = 62, SL = nx * ny, near = new Int32Array(nx * ny * nz).fill(-1), D2 = new Float32Array(near.length).fill(1e9), med = medialPlan();
  const fr = new Float32Array(n), DD = new Float32Array(n);
  for (let i = 0; i < n; i++) { const X = V[i * 3], Y = V[i * 3 + 1], Z = V[i * 3 + 2]; if (Z < z0 - 0.6) continue; fr[i] = med(X, Y, Z)?.free ?? 1; DD[i] = (0.95 + 0.75 * Pr[i] + 0.5 * noise(X * 0.8, Y * 0.8, Z * 0.8)) * fr[i]; const a = Math.round((X - x0) / g), b = Math.round((Y - y0) / g), c = Math.max(0, Math.round((Z - z0) / g)); if (a < 0 || b < 0 || a >= nx || b >= ny || c >= nz) continue; const q = a + b * nx + c * SL, d = (x0 + a * g - X) ** 2 + (y0 + b * g - Y) ** 2 + (z0 + c * g - Z) ** 2; if (d < D2[q]) { D2[q] = d; near[q] = i; } }
  const nb = [[-1, 0, 0], [0, -1, 0], [0, 0, -1], [-1, -1, 0], [1, -1, 0], [-1, 0, -1], [1, 0, -1], [0, -1, -1], [0, 1, -1]];
  for (const s of [1, -1, 1, -1]) for (let kk = 0; kk < nz; kk++) for (let jj = 0; jj < ny; jj++) for (let ii = 0; ii < nx; ii++) {
    const i = s > 0 ? ii : nx - 1 - ii, j = s > 0 ? jj : ny - 1 - jj, k = s > 0 ? kk : nz - 1 - kk, q = i + j * nx + k * SL, x = x0 + i * g, y = y0 + j * g, z = z0 + k * g; let d = D2[q], v = near[q];
    for (const o of nb) { const a = i + o[0] * s, b = j + o[1] * s, c = k + o[2] * s; if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) continue; const w = near[a + b * nx + c * SL]; if (w < 0 || w === v) continue; const X = x - V[w * 3], Y = y - V[w * 3 + 1], Z = z - V[w * 3 + 2], e = X * X + Y * Y + Z * Z; if (e < d) { d = e; v = w; } }
    D2[q] = d; near[q] = v;
  }
  const F = new Float32Array(near.length), HD = new Float32Array(near.length), PH = new Float32Array(near.length).fill(1), TC = new Float32Array(near.length).fill(0.25), sg = (x, y, p, r) => { const ex = r[0] - p[0], ey = r[1] - p[1], h = clamp(((x - p[0]) * ex + (y - p[1]) * ey) / (ex * ex + ey * ey)); return Math.hypot(x - p[0] - ex * h, y - p[1] - ey * h); };
  for (let k = 0; k < nz; k++) {
    // сильвиева щель с островком; вокруг неё полушарие сомкнуто (filler)
    const z = z0 + k * g, t = 1 - smooth(2.2, 4.0, z), ys = 165.4 - (z - 1.6) * 0.1, A = [[6.7, ys - 0.25], [5.4, ys - 0.05], [4.4, ys + 0.12], [3.72, ys + 0.3]], up = [3.66, ys + 0.35 + 1.55 * t], dn = [3.15, ys + 0.3 - 0.8 * t], open = 0.5 * smooth(3.2, 4.4, z);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = i + j * nx + k * SL, v = near[q], x = x0 + i * g, y = y0 + j * g, dx = x - V[v * 3], dy = y - V[v * 3 + 1], dz = z - V[v * 3 + 2], dn_ = -(dx * N[v * 3] + dy * N[v * 3 + 1] + dz * N[v * 3 + 2]), l = Math.sqrt(D2[q]), dl = HD[q] = l < 0.2 ? dn_ : dn_ > 0 ? l : -l; let r = dl;
      if (dl > -0.4) { const a = phase(U[v] + G[v * 3] * dx + G[v * 3 + 1] * dy + G[v * 3 + 2] * dz) * lam * 0.5, D = DD[v], sd = dl < D ? a - 0.032 - 0.05 * smooth(0.5, 0, dl) : Math.hypot(a, dl - D) - 0.032; PH[q] = 1 - (1 - smooth(0.02, 0.2, a)) * fr[v]; r = D < 0.05 ? dl : smin(dl - (dl < 0.7 ? foldDepth(clamp(a / (lam * 0.5)) ** 1.45, 0.6) * fr[v] * smooth(0.7, 0.3, dl) : 0), sd, 0.1); TC[q] = 0.25 * smooth(0.1, 0.7, fr[v]); }
      if (x > 1.6 && y > 163.6 && y < 168) { const sy = Math.min(sg(x, y, A[0], A[1]), sg(x, y, A[1], A[2]), sg(x, y, A[2], A[3]), sg(x, y, A[3], up), sg(x, y, A[3], dn)) - 0.045 + open, e = Math.sqrt(((x - 3.9) / 2.15) ** 2 + ((y - 165.25) / 1.15) ** 2 + ((z - 1.4) / 2.1) ** 2), fil = (1 - e) * 1.2; if (fil > r) r = fil; if (dl > 0 || fil > 0) r = Math.min(r, sy); }
      F[q] = r;
    }
  }
  const tri = A => (x, y, z) => { let a = (x - x0) / g, b = (y - y0) / g, c = (z - z0) / g; a = a < 0 ? 0 : a > nx - 1.001 ? nx - 1.001 : a; b = b < 0 ? 0 : b > ny - 1.001 ? ny - 1.001 : b; c = c < 0 ? 0 : c > nz - 1.001 ? nz - 1.001 : c; const i = a | 0, j = b | 0, k = c | 0, u = a - i, v = b - j, w = c - k, q = i + j * nx + k * SL, p = q + SL; return ((A[q] * (1 - u) + A[q + 1] * u) * (1 - v) + (A[q + nx] * (1 - u) + A[q + nx + 1] * u) * v) * (1 - w) + ((A[p] * (1 - u) + A[p + 1] * u) * (1 - v) + (A[p + nx] * (1 - u) + A[p + nx + 1] * u) * v) * w; }, f = tri(F), hd = tri(HD), pha = tri(PH), tcf = tri(TC);
  const tc = 0.25, H = toScene([0, 0, ZC], false), door = (p, dir) => (dir ? [-p[2], p[1], p[0]] : [-10.1 - p[2], p[1], p[0] - H[0]]);
  const put = (geo, id, o) => ctx.add(id, place3(geo, false, door), { explode: [-4, 0, 0], ...o }), pin = (x, y, z) => door(toScene([x, y, z], false)), B = [-0.1, 161.9, ZC, 6.8, 174.1, 7.5], bb = [-0.12, 161.9, 6.9, 174.1];
  const FR = hex(LOBE.frontal), TE = hex(LOBE.temporal), b0 = hex(PIA), dk = hex(PIA_DEEP), tone = t => [0, 1, 2].map(c => b0[c] * mix(1, t[c] / b0[c], 0.6)), tF = tone(FR), tT = tone(TE);
  const cav = (x, y, z) => Math.min(vent(x, y, z), caud(x, y, z) - 0.02, lent(x, y, z) - 0.02), CL = (x, y) => Math.abs(x - 3.3 - 0.03 * Math.sin(y * 4)) - 0.04 + 3 * Math.max(0, Math.abs(y - 166.5) - 0.7);
  const cort = (x, y, z) => { const p = f(x, y, z); return Math.max(-p, p - (x < 1 ? tcf(x, y, z) : tc)); }, wh = (x, y, z) => { const p = (x < 1 ? tcf(x, y, z) : tc) + 0.02 - f(x, y, z); return p > 0.3 ? p : Math.max(p, x < 3.8 && z < 4 ? -cav(x, y, z) : -9); }, cutS = (h, k, z1 = ZC) => (x, y, z) => smax(h(x, y, z), z1 + 0.012 - z, k);
  const cg = sculpt(cutS(cort, 0.012), { bounds: B, cell: 0.1, lip: 2, smooth: 1, ao: { r: 0.8, k: 0.9 }, aoSdf: (x, y, z) => -f(x, y, z), color: (x, y, z) => mixC(y < 165.4 && x > 1.5 ? tT : tF, dk, Math.max(smooth(0.05, 0.3, hd(x, y, z)), 0.8 * (1 - pha(x, y, z)))) });
  const G1 = hex('#CBA196'), G2 = hex('#A97B72'), PL = hex('#6E2B2C'), cf = section((x, y) => cort(x, y, ZC), { b: bb, h: 0.045, pos: (x, y) => [x, y, ZC], n: [0, 0, -1], col: (x, y) => { const p = f(x, y, ZC); return mixC(mixC(G2, G1, smooth(tc, 0.07, p)), PL, smooth(0.045, 0.0, p)); } });
  put(merge([cg, cf]), 'brain.cortex', { mat: 'brain', color: '#ffffff', ta: 0.08, tb: 0.05, rough: 0.47, cc: 0.2, pin: [-12.19, 3.12, 0] });
  const wg = sculpt(cutS(wh, 0.012), { bounds: B, cell: 0.13, lip: 2, ao: { r: 0.6, k: 0.5 }, color: () => hex('#F0E6D3') }), c1 = hex('#F3EADA'), c2 = hex('#DFCDB4'), c3 = hex('#FBF6EC'), c4 = hex('#A98FA6');
  // на срезе: лучистость белого вещества от внутренней капсулы, ограда, мозолистое тело
  const wf = section((x, y) => wh(x, y, ZC), { b: bb, h: 0.05, pos: (x, y) => [x, y, ZC], n: [0, 0, -1], col: (x, y) => { const an = Math.atan2(y - 167.4, x - 1.9), r = Math.hypot(y - 167.4, x - 1.9), st = 0.5 + 0.5 * noise(an * 9, r * 0.5, 5), ic = smooth(0.32, 0.12, Math.max(caud(x, y, ZC), lent(x, y, ZC) * 0.8)), cc = smooth(0.25, 0, Math.abs(y - 168.95 - 0.12 * x * x) - 0.12) * smooth(1.7, 1.1, x); return mixC(mixC(mixC(c1, c2, 0.75 * st * smooth(0.4, 1.4, r)), c3, Math.max(ic, cc)), c4, 0.9 * smooth(0.03, -0.01, CL(x, y))); } });
  put(merge([wg, wf]), 'brain.white', { mat: 'whiteMatter', color: '#ffffff', tex: null, part: 'Корональный срез', partLat: 'Sectio coronalis', pin: pin(3.2, 169.6, ZC) });
  put(sculpt((x, y, z) => Math.max(vent(x, y, z) + 0.03, ZC + 0.03 - z), { bounds: [0, 166.2, ZC, 1.3, 168.7, 3.4], cell: 0.07, lip: 2, ao: false }), 'brain.ventricle-lat', { mat: 'fluid', color: '#4FB2F0', opacity: 0.6, part: 'Передний рог (срез)', partLat: 'Cornu frontale', order: 6, pin: pin(0.6, 167.6, ZC) });
  // хвостатое ядро — вровень со срезом; чечевицеобразное — выступает из среза, на его торце видны скорлупа и бледный шар
  const P1 = hex('#9C86AC'), P2 = hex('#C2AEC4'), GP = hex('#D9C08F'), DK = hex('#6E5880'), nuc = (fn, bnd, z1, col, part, partLat, p) => { const b = sculpt(cutS(fn, 0.012, z1), { bounds: bnd, cell: 0.085, lip: 2, ao: { r: 0.5, k: 0.5 }, color: (x, y, z) => mixC(P1, P2, 0.5 + 0.5 * fbm(x * 2, y * 2, z * 2, 3)) }), s = section((x, y) => fn(x, y, z1), { b: [bnd[0], bnd[1], bnd[3], bnd[4]], h: 0.035, pos: (x, y) => [x, y, z1], n: [0, 0, -1], col: (x, y, d) => mixC(col(x, y), DK, smooth(-0.045, 0, d)) }); put(merge([b, s]), 'brain.basal', { mat: 'organ', color: '#ffffff', tex: 'organ', ta: 0.15, tb: 0.08, part, partLat, pin: p }); };
  nuc(caud, [0.5, 165.6, ZC, 2.3, 168.4, 3.0], ZC, (x, y) => mixC(P1, P2, 0.5 + 0.5 * noise(x * 5, y * 5, 2)), 'Хвостатое ядро (срез)', 'Nucleus caudatus', pin(1.35, 167.1, ZC));
  const zl = 0.35; nuc(lent, [1.4, 164.8, zl, 3.6, 167.9, 3.3], zl, (x, y) => { const m = 2.62 - 0.12 * (y - 166.4) ** 2, l1 = Math.abs(x - m) - 0.02, l2 = Math.abs(x - m + 0.36) - 0.016, c = x > m ? mixC(P1, P2, 0.5 + 0.5 * noise(x * 5, y * 5, 2)) : mixC(GP, P2, 0.25 + 0.25 * noise(x * 6, y * 6, 4)); return mixC(c, hex('#F6EEDF'), smooth(0.02, -0.005, Math.min(l1, l2))); }, 'Скорлупа и бледный шар', 'Nucleus lentiformis', pin(2.9, 166.5, zl));
}
