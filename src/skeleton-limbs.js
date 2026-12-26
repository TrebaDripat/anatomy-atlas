// Скелет поясов и конечностей: кости, суставные хрящи, мениски, связки. Моделируется левая сторона, правая — зеркально.
import { THREE, sculpt, sweep, ellipsoid, capsule, sphere, spline, table, smin, smax, clamp, mix, smooth, noise, add, sub, mul, dot, cross, len, norm, lerp3, dist, gradient, mirrorGeom, mixC } from './kernel.js';
import { BONY, VERT } from './landmarks.js';

const R1 = Math.PI / 180, G2 = (x, z, a, b) => Math.exp(-(x * x) / (a * a) - (z * z) / (b * b));

// ───────────────────────── SDF с ограничивающими сферами и объединение с точным отсечением ─────────────────────────
const bnd = (f, c, r, k) => { f.c = c; f.r = r; if (k != null) f.k = k; return f; };
const E = (c, r, rot, k) => bnd(ellipsoid(c, r, rot), c, Math.max(r[0], r[1], r[2]), k);
const C = (a, b, ra, rb = ra, k) => bnd(capsule(a, b, ra, rb), lerp3(a, b, 0.5), dist(a, b) / 2 + Math.max(ra, rb), k);
const Q = (c, r, k) => bnd(sphere(c, r), c, r, k);
const S = (pts, radii, o = {}, k) => { const f = sweep(pts, radii, { seg: 10, far: 0.75, ...o }), b = f.bounds, c = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2]; return bnd(f, c, dist(c, [b[3], b[4], b[5]]), k); };
/** Гладкое объединение: элемент пропускается, если его сфера заведомо дальше текущего расстояния. */
function U(k, ...fs) {
  fs = fs.flat(); const n = fs.length, X = fs.map(f => (f.c ? f.c[0] : 0)), Y = fs.map(f => (f.c ? f.c[1] : 0)), Z = fs.map(f => (f.c ? f.c[2] : 0)), R = fs.map(f => (f.c ? f.r : 1e6)), K = fs.map(f => f.k ?? k);
  return (x, y, z) => { let d = fs[0](x, y, z); for (let i = 1; i < n; i++) { const m = d + K[i] + R[i]; if (m < 0) continue; const q = (x - X[i]) ** 2 + (y - Y[i]) ** 2 + (z - Z[i]) ** 2; if (q > m * m) continue; d = smin(d, fs[i](x, y, z), K[i]); } return d; };
}
/** Вычитание с отсечением: элемент с полем k — собственный радиус сглаживания. */
function cut(k, a, ...bs) {
  bs = bs.flat(); const n = bs.length;
  return (x, y, z) => { let d = a(x, y, z); for (let i = 0; i < n; i++) { const b = bs[i], kk = b.k ?? k; if (b.c) { const m = kk + b.r - d; if (m < 0) continue; const q = (x - b.c[0]) ** 2 + (y - b.c[1]) ** 2 + (z - b.c[2]) ** 2; if (q > m * m) continue; } d = smax(d, -b(x, y, z), kk); } return d; };
}
const grow = (f, r) => bnd((x, y, z) => f(x, y, z) - r, f.c, f.c ? f.r + r : 1e6, f.k);

/** Локальная система кости: A — вдоль кости (дистально), U — латерально, V = A×U. l: мир→(u,v,t), w: обратно. */
function frame(o, end, uh) {
  const A = norm(sub(end, o)), Uu = norm(sub(uh, mul(A, dot(uh, A)))), V = cross(A, Uu);
  const l = (x, y, z) => { x -= o[0]; y -= o[1]; z -= o[2]; return [x * Uu[0] + y * Uu[1] + z * Uu[2], x * V[0] + y * V[1] + z * V[2], x * A[0] + y * A[1] + z * A[2]]; };
  return { o, A, U: Uu, V, L: dist(o, end), l, lp: p => l(p[0], p[1], p[2]), w: (u, v, t) => [o[0] + Uu[0] * u + V[0] * v + A[0] * t, o[1] + Uu[1] * u + V[1] * v + A[1] * t, o[2] + Uu[2] * u + V[2] * v + A[2] * t], world: f => { const g = (x, y, z) => { x -= o[0]; y -= o[1]; z -= o[2]; return f(x * Uu[0] + y * Uu[1] + z * Uu[2], x * V[0] + y * V[1] + z * V[2], x * A[0] + y * A[1] + z * A[2]); }; return g; } };
}
/** Форма, заданная в мировых координатах, — в локальную систему fr. */
const intoLocal = (f, fr) => { const [a, b, c] = [fr.U, fr.V, fr.A], o = fr.o, g = (u, v, t) => f(o[0] + a[0] * u + b[0] * v + c[0] * t, o[1] + a[1] * u + b[1] * v + c[1] * t, o[2] + a[2] * u + b[2] * v + c[2] * t); return f.c ? bnd(g, fr.lp(f.c), f.r, f.k) : g; };

/**
 * Лофт диафиза вдоль оси ax: rows [t, cu, cv, +u, −u, +v, −v, n?] (t по возрастанию) — центр и полуразмеры сечения с каждой стороны, n — «квадратность».
 * ridges: [[t, угол°, высота, ширина°], …] — гребни и борозды вдоль кости (угол 0 = +u, 90 = +v).
 */
function loft(ax, rows, ridges = [], k = 0.8) {
  const iu = ax === 0 ? 2 : 0, iv = ax === 1 ? 2 : 1, tab = table(rows.map(r => [r[0], r.length < 8 ? [...r.slice(1), 2] : r.slice(1)])), t0 = rows[0][0], t1 = rows[rows.length - 1][0];
  const NT = clamp(Math.ceil((t1 - t0) / 0.15), 24, 300) + 1, NA = 80, dt = (t1 - t0) / (NT - 1), R = new Float32Array(NT * (NA + 1)), K = new Float32Array(R.length), CU = new Float32Array(NT), CV = new Float32Array(NT);
  const rt = ridges.map(r => table(r.map(q => [q[0], [q[1], q[2], q[3]]])));
  for (let i = 0; i < NT; i++) {
    const t = t0 + i * dt, [cu, cv, ap, am, bp, bm, n] = tab(t), rg = rt.map(f => f(t)).filter(q => Math.abs(q[1]) > 1e-3); CU[i] = cu; CV[i] = cv;
    for (let j = 0; j <= NA; j++) { const th = j / NA * 2 * Math.PI, c = Math.cos(th), s = Math.sin(th), a = Math.abs(c) / (c > 0 ? ap : am), b = Math.abs(s) / (s > 0 ? bp : bm); let r = n === 2 ? 1 / Math.sqrt(a * a + b * b) : (a ** n + b ** n) ** (-1 / n); const dg = j / NA * 360; for (const q of rg) { let e = (((dg - q[0]) % 360) + 540) % 360 - 180; e /= q[2]; if (e * e < 9) r += q[1] * Math.exp(-e * e); } R[i * (NA + 1) + j] = r; }
  }
  for (let i = 0; i < NT; i++) for (let j = 0; j <= NA; j++) { const q = i * (NA + 1), i0 = Math.max(0, i - 1), i1 = Math.min(NT - 1, i + 1), th = j / NA * 2 * Math.PI, r = R[q + j], rj = (R[q + (j + 1) % NA] - R[q + (j + NA - 1) % NA]) / (4 * Math.PI / NA) / r, ri = (R[i1 * (NA + 1) + j] - R[i0 * (NA + 1) + j] + (CU[i1] - CU[i0]) * Math.cos(th) + (CV[i1] - CV[i0]) * Math.sin(th)) / ((i1 - i0) * dt); K[q + j] = 1 / Math.sqrt(1 + rj * rj + ri * ri); }
  const W = NA / (2 * Math.PI);
  return (x, y, z) => {
    const t = ax === 1 ? y : ax === 2 ? z : x, u0 = iu === 0 ? x : z, v0 = iv === 1 ? y : z;
    let f = (t - t0) / dt; f = f < 0 ? 0 : f > NT - 1.0001 ? NT - 1.0001 : f; const i = f | 0, g = f - i, u = u0 - CU[i] - (CU[i + 1] - CU[i]) * g, v = v0 - CV[i] - (CV[i + 1] - CV[i]) * g;
    const r = Math.sqrt(u * u + v * v); let a = Math.atan2(v, u) * W; if (a < 0) a += NA; const j = Math.min(NA - 1, a | 0), h = a - j, q = i * (NA + 1) + j, p = q + NA + 1;
    const rr = (R[q] * (1 - h) + R[q + 1] * h) * (1 - g) + (R[p] * (1 - h) + R[p + 1] * h) * g, kk = (K[q] * (1 - h) + K[q + 1] * h) * (1 - g) + (K[p] * (1 - h) + K[p + 1] * h) * g;
    let d = (r - rr) * kk; const e = t < (t0 + t1) / 2 ? t0 - t : t - t1; if (e > -k * 1.5) d = smax(d, e, k); return d;
  };
}

/** 2D-сетка с гладкой (квадратичный B-сплайн) выборкой. fill(u,v) ⇒ массив каналов. */
function grid2(b, g, ch, fill) {
  const nu = Math.ceil((b[2] - b[0]) / g) + 1, nv = Math.ceil((b[3] - b[1]) / g) + 1, D = new Float32Array(nu * nv * ch), out = new Float64Array(ch + 1);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = fill(b[0] + i * g, b[1] + j * g, i, j); for (let c = 0; c < ch; c++) D[(j * nu + i) * ch + c] = q[c]; }
  const f = (u, v) => {
    let a = (u - b[0]) / g, e = (v - b[1]) / g; const a0 = a, e0 = e; a = a < 0.5 ? 0.5 : a > nu - 1.501 ? nu - 1.501 : a; e = e < 0.5 ? 0.5 : e > nv - 1.501 ? nv - 1.501 : e;
    const i = Math.floor(a + 0.5), j = Math.floor(e + 0.5), x = a - i, y = e - j, w0 = 0.5 * (0.5 - x) ** 2, w1 = 0.75 - x * x, w2 = 0.5 * (0.5 + x) ** 2, v0 = 0.5 * (0.5 - y) ** 2, v1 = 0.75 - y * y, v2 = 0.5 * (0.5 + y) ** 2;
    const q = ((j - 1) * nu + i - 1) * ch, p = q + nu * ch, r = p + nu * ch, c1 = ch, c2 = ch * 2;
    for (let c = 0; c < ch; c++) out[c] = v0 * (w0 * D[q + c] + w1 * D[q + c1 + c] + w2 * D[q + c2 + c]) + v1 * (w0 * D[p + c] + w1 * D[p + c1 + c] + w2 * D[p + c2 + c]) + v2 * (w0 * D[r + c] + w1 * D[r + c1 + c] + w2 * D[r + c2 + c]);
    out[ch] = Math.hypot(a - a0, e - e0) * g; return out;
  };
  f.D = D; f.nu = nu; f.nv = nv; return f;
}
/** Знаковое расстояние до замкнутого 2D-контура. */
function polyDist(P) {
  const N = P.length;
  return (u, v) => { let d = 1e18, s = 1; for (let i = 0, j = N - 1; i < N; j = i++) { const a = P[i], b = P[j], ex = b[0] - a[0], ey = b[1] - a[1], wx = u - a[0], wy = v - a[1], h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-9)), bx = wx - ex * h, by = wy - ey * h; d = Math.min(d, bx * bx + by * by); const c1 = v >= a[1], c2 = v < b[1], c3 = ex * wy > ey * wx; if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s; } return s * Math.sqrt(d); };
}
/** Тонкопластинчатый сплайн по точкам [[u,v,…значения]]. */
function tps(P, nv, lam = 0.02) {
  const N = P.length, M = N + 3, ker = q => (q < 1e-9 ? 0 : q * Math.log(q) * 0.5), A = Array.from({ length: M }, () => new Float64Array(M + nv));
  for (let i = 0; i < N; i++) { for (let j = 0; j < N; j++) A[i][j] = ker((P[i][0] - P[j][0]) ** 2 + (P[i][1] - P[j][1]) ** 2); A[i][i] += lam; A[i][N] = A[N][i] = 1; A[i][N + 1] = A[N + 1][i] = P[i][0]; A[i][N + 2] = A[N + 2][i] = P[i][1]; for (let c = 0; c < nv; c++) A[i][M + c] = P[i][2 + c]; }
  for (let i = 0; i < M; i++) { let p = i; for (let r = i + 1; r < M; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; const q = A[i][i]; for (let c = i; c < M + nv; c++) A[i][c] /= q; for (let r = 0; r < M; r++) if (r !== i) { const m = A[r][i]; if (m) for (let c = i; c < M + nv; c++) A[r][c] -= m * A[i][c]; } }
  return (u, v) => { const o = []; for (let c = 0; c < nv; c++) o.push(A[N][M + c] + A[N + 1][M + c] * u + A[N + 2][M + c] * v); for (let i = 0; i < N; i++) { const k = ker((u - P[i][0]) ** 2 + (v - P[i][1]) ** 2); for (let c = 0; c < nv; c++) o[c] += A[i][M + c] * k; } return o; };
}
/**
 * Изогнутый лист (лопатка, крыло подвздошной кости): срединная поверхность проходит через точки rim (замкнутый край) и mid в мировых координатах,
 * четвёртое число — толщина. Край скруглён по полутолщине.
 */
function sheet(o, uDir, vDir, rim, mid, g = 0.3) {
  const Uu = norm(uDir), V = norm(sub(vDir, mul(Uu, dot(vDir, Uu)))), N = cross(Uu, V), loc = p => { const d = sub(p, o); return [dot(d, Uu), dot(d, V), dot(d, N), p[3]]; };
  const L = [...rim, ...mid].map(loc), T = tps(L, 2), out = spline(rim.map(p => { const q = loc(p); return [q[0], q[1], 0]; }), 150, true), pd = polyDist(out.slice(0, -1));
  let b = [1e9, 1e9, -1e9, -1e9]; for (const p of out) b = [Math.min(b[0], p[0] - 1.6), Math.min(b[1], p[1] - 1.6), Math.max(b[2], p[0] + 1.6), Math.max(b[3], p[1] + 1.6)];
  const e = 0.1, G = grid2(b, g, 4, (u, v) => { const q = T(u, v), a = T(u + e, v), c = T(u, v + e); return [q[0], Math.max(0.34, q[1]), pd(u, v), 1 / Math.sqrt(1 + ((a[0] - q[0]) / e) ** 2 + ((c[0] - q[0]) / e) ** 2)]; });
  const c0 = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], ws = L.map(p => p[2]), wm = (Math.min(...ws) + Math.max(...ws)) / 2;
  const f = (x, y, z) => {
    x -= o[0]; y -= o[1]; z -= o[2]; const u = x * Uu[0] + y * Uu[1] + z * Uu[2], v = x * V[0] + y * V[1] + z * V[2], w = x * N[0] + y * N[1] + z * N[2], q = G(u, v);
    const h = q[1] * 0.5, ed = q[2] + h + q[4], s = (w - q[0]) * q[3]; return (ed > 0 ? Math.sqrt(ed * ed + s * s) : Math.abs(s)) - h;
  };
  f.uvw = (x, y, z) => { const p = loc([x, y, z]); const q = G(p[0], p[1]); return { u: p[0], v: p[1], s: p[2] - q[0], th: q[1], ed: q[2] }; };
  return bnd(f, add(o, add(add(mul(Uu, c0[0]), mul(V, c0[1])), mul(N, wm))), Math.hypot(b[2] - b[0], b[3] - b[1], Math.max(...ws) - Math.min(...ws) + 2) / 2);
}
/** Суперэллипсоид с поворотом вокруг Y (yaw°) и клиновидностью по высоте: wedge>0 — шире сверху. */
function brick(c, r, n = 3, yaw = 0, wedge = 0, k) {
  const cs = Math.cos(yaw * R1), sn = Math.sin(yaw * R1), m = Math.min(...r);
  return bnd((x, y, z) => { x -= c[0]; y -= c[1]; z -= c[2]; const X = x * cs - z * sn, Z = x * sn + z * cs, a = r[0] * (1 + wedge * clamp(y / r[1], -1.2, 1.2)), e = (Math.abs(X / a) ** n + Math.abs(y / r[1]) ** n + Math.abs(Z / r[2]) ** n) ** (1 / n); if (e < 1e-6) return -m; const l = Math.sqrt(x * x + y * y + z * z); return (e - 1) * l / e * (e > 1 ? 0.92 : 1); }, c, Math.hypot(...r) * 0.9 + Math.abs(wedge) * r[0], k);
}
/** Конгруэнтная упаковка: каждая кость уступает соседям половину перекрытия и зазор gap — получаются ответные суставные фасетки. */
const pack = (list, gap, k = 0.12) => list.map((f, i) => bnd((x, y, z) => { let d = f(x, y, z); if (d > 0.6) return d; const s = d; for (let j = 0; j < list.length; j++) { if (j === i) continue; const g = list[j], q = (x - g.c[0]) ** 2 + (y - g.c[1]) ** 2 + (z - g.c[2]) ** 2, m = g.r + 0.8; if (q > m * m) continue; d = smax(d, (s - g(x, y, z)) * 0.55 + gap / 2, k); } return d; }, f.c, f.r));

// ───────────────────────── построение и окраска костной сетки ─────────────────────────
/** Разворот диагоналей вдоль направления наименьшей кривизны: гребни и края читаются гладкими линиями, а не «пилой». */
function flipEdges(I, P, N, n, passes = 2) {
  const T = I.length / 3, head = new Int32Array(n), next = new Int32Array(I.length), used = new Uint8Array(T);
  const ok = (a, b, c) => { const A = a * 3, B = b * 3, C = c * 3, ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2], fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx, l = Math.sqrt(fx * fx + fy * fy + fz * fz), e = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz); return l > 0.12 * e && fx * (N[A] + N[B] + N[C]) + fy * (N[A + 1] + N[B + 1] + N[C + 1]) + fz * (N[A + 2] + N[B + 2] + N[C + 2]) > 2.4 * l; };
  for (let p = 0; p < passes; p++) {
    head.fill(-1); used.fill(0); for (let h = 0; h < I.length; h++) { next[h] = head[I[h]]; head[I[h]] = h; }
    for (let h = 0; h < I.length; h++) {
      const t = (h / 3) | 0; if (used[t]) continue; const a = I[h], b = I[t * 3 + (h + 1) % 3], c = I[t * 3 + (h + 2) % 3]; if (a > b) continue; const na = N[a * 3] * N[b * 3] + N[a * 3 + 1] * N[b * 3 + 1] + N[a * 3 + 2] * N[b * 3 + 2]; if (na > 0.997) continue;
      let q = -1; for (let g = head[b]; g >= 0; g = next[g]) { const s = (g / 3) | 0; if (I[s * 3 + (g + 1) % 3] === a) { q = q < 0 ? g : -2; } } if (q < 0) continue; const s = (q / 3) | 0; if (used[s] || s === t) continue; const d = I[s * 3 + (q + 2) % 3]; if (d === c) continue;
      if (N[c * 3] * N[d * 3] + N[c * 3 + 1] * N[d * 3 + 1] + N[c * 3 + 2] * N[d * 3 + 2] < na + 0.004) continue;
      let dup = false; for (let g = head[c]; g >= 0 && !dup; g = next[g]) { const r = (g / 3) | 0; if (I[r * 3] === d || I[r * 3 + 1] === d || I[r * 3 + 2] === d) dup = true; } if (dup || !ok(c, d, b) || !ok(d, c, a)) continue;
      I[t * 3] = c; I[t * 3 + 1] = d; I[t * 3 + 2] = b; I[s * 3] = d; I[s * 3 + 1] = c; I[s * 3 + 2] = a; used[t] = used[s] = 1;
    }
  }
}
/** Прореживание сетки: на пологих участках вершины блока 2h (и 4h) сливаются в одну реальную вершину; детали и тонкие края не трогаются. */
function thin(g, h, deg = 12, keep) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, I = g.index.array, n = P.length / 3; let rep = new Int32Array(n); for (let i = 0; i < n; i++) rep[i] = i;
  let alive = new Uint8Array(n).fill(1); const lock = new Uint8Array(n); if (keep) for (let i = 0; i < n; i++) if (keep(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) > 0.35) lock[i] = 1;
  const pass = (m, c0) => {
    const s = 1 / (h * m), hash = new Map(), nx = [], ny = [], nz = [], px = [], py = [], pz = [], cnt = [], mem = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) if (alive[i] && !lock[i]) { const k = (Math.floor(P[i * 3] * s) + 512) * 1048576 + (Math.floor(P[i * 3 + 1] * s) + 512) * 1024 + Math.floor(P[i * 3 + 2] * s) + 512; let q = hash.get(k); if (q === undefined) { q = cnt.length; hash.set(k, q); nx.push(0); ny.push(0); nz.push(0); px.push(0); py.push(0); pz.push(0); cnt.push(0); } mem[i] = q; nx[q] += N[i * 3]; ny[q] += N[i * 3 + 1]; nz[q] += N[i * 3 + 2]; px[q] += P[i * 3]; py[q] += P[i * 3 + 1]; pz[q] += P[i * 3 + 2]; cnt[q]++; }
    const ok = new Uint8Array(cnt.length), best = new Float64Array(cnt.length).fill(1e9), bi = new Int32Array(cnt.length).fill(-1); for (let q = 0; q < cnt.length; q++) { const l = Math.hypot(nx[q], ny[q], nz[q]) || 1; nx[q] /= l; ny[q] /= l; nz[q] /= l; px[q] /= cnt[q]; py[q] /= cnt[q]; pz[q] /= cnt[q]; ok[q] = 1; }
    for (let i = 0; i < n; i++) { const q = mem[i]; if (q < 0) continue; const o = i * 3; if (N[o] * nx[q] + N[o + 1] * ny[q] + N[o + 2] * nz[q] < c0 || Math.abs((P[o] - px[q]) * nx[q] + (P[o + 1] - py[q]) * ny[q] + (P[o + 2] - pz[q]) * nz[q]) > 0.2 * h * m) ok[q] = 0; const d = (P[o] - px[q]) ** 2 + (P[o + 1] - py[q]) ** 2 + (P[o + 2] - pz[q]) ** 2; if (d < best[q]) { best[q] = d; bi[q] = i; } }
    const to = new Int32Array(n); for (let i = 0; i < n; i++) { const q = mem[i]; to[i] = q >= 0 && ok[q] ? bi[q] : i; } const prev = rep.slice(), live = alive.slice(); for (let i = 0; i < n; i++) { rep[i] = to[prev[i]]; if (to[i] !== i) alive[i] = 0; }
    // складки: треугольники, вывернувшиеся после слияния, возвращают свои кластеры
    for (let it = 0; it < 4; it++) { let bad = 0; const un = new Set(); for (let t = 0; t < I.length; t += 3) { const a = rep[I[t]], b = rep[I[t + 1]], c = rep[I[t + 2]]; if (a === b || b === c || a === c) continue; const A = a * 3, B = b * 3, C = c * 3, ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2], fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx, l = Math.hypot(fx, fy, fz) || 1e-12; if ((fx * (N[A] + N[B] + N[C]) + fy * (N[A + 1] + N[B + 1] + N[C + 1]) + fz * (N[A + 2] + N[B + 2] + N[C + 2])) / l < 0.9) { bad++; for (const v of [I[t], I[t + 1], I[t + 2]]) { const q = mem[prev[v]]; if (q >= 0 && ok[q]) un.add(q); } } }
      if (!un.size) break; for (let i = 0; i < n; i++) { const q = mem[i]; if (q >= 0 && un.has(q)) { to[i] = i; alive[i] = live[i]; } } for (const q of un) ok[q] = 0; for (let i = 0; i < n; i++) rep[i] = to[prev[i]]; }
    for (let i = 0; i < n; i++) { const q = mem[i]; if (q >= 0 && !ok[q]) lock[i] = 1; }
  };
  pass(2, Math.cos(deg * R1)); pass(4, Math.cos(deg * 0.42 * R1));
  const id = new Int32Array(n).fill(-1), src = [], out = []; for (let t = 0; t < I.length; t += 3) { const a = rep[I[t]], b = rep[I[t + 1]], c = rep[I[t + 2]]; if (a === b || b === c || a === c) continue; for (const v of [a, b, c]) { if (id[v] < 0) { id[v] = src.length; src.push(v); } out.push(id[v]); } }
  const take = a => { const r = new Float32Array(src.length * 3); for (let i = 0; i < src.length; i++) { const s = src[i] * 3; r[i * 3] = a[s]; r[i * 3 + 1] = a[s + 1]; r[i * 3 + 2] = a[s + 2]; } return new THREE.BufferAttribute(r, 3); }, o = new THREE.BufferGeometry(); o.setAttribute('position', take(P)); o.setAttribute('normal', take(N)); o.setAttribute('color', take(g.attributes.color.array)); flipEdges(out, o.attributes.position.array, o.attributes.normal.array, src.length); o.setIndex(src.length > 65535 ? new THREE.BufferAttribute(new Uint32Array(out), 1) : new THREE.BufferAttribute(new Uint16Array(out), 1)); return o;
}
const WARM = [1.0, 0.93, 0.80], PALE = [1.09, 1.09, 1.08], ROSY = [0.99, 0.88, 0.78];
/**
 * carve(f, {box, cell, ax, str:[[t,растяжение]…], fr, art:(x,y,z)⇒0..1 суставные площадки, rough:(x,y,z)⇒0..1 шероховатости, ao, q})
 * str растягивает ячейки вдоль оси ax на диафизе: детали эпифизов плотные, тело кости — экономное.
 */
function carve(f, o) {
  const ax = o.ax ?? 1, pad = o.cell, fine = (x, y, z, a, b, c) => { if (o.art) { const q = o.art(x, y, z, a, b, c); if (q > 0.04 && q < 0.96) return 1; } return o.rough ? o.rough(x, y, z, a, b, c) : 0; }; let g;
  if (o.str) {
    const sc = table(o.str), t0 = o.box[ax] - 3 * pad, t1 = o.box[ax + 3] + 3 * pad, N = 600, dt = (t1 - t0) / N, SS = new Float64Array(N + 1); for (let i = 0; i < N; i++) SS[i + 1] = SS[i] + dt / sc(t0 + (i + 0.5) * dt);
    const s1 = SS[N], M = 800, T = new Float64Array(M + 2), K = new Float64Array(M + 2); for (let i = 0, j = 0; i <= M; i++) { const s = i / M * s1; while (j < N - 1 && SS[j + 1] < s) j++; T[i] = t0 + (j + (s - SS[j]) / (SS[j + 1] - SS[j])) * dt; K[i] = sc(T[i]); } T[M + 1] = T[M]; K[M + 1] = K[M];
    const m = M / s1, look = (A, s) => { let q = s * m; q = q < 0 ? 0 : q > M ? M : q; const i = q | 0; return A[i] + (A[i + 1] - A[i]) * (q - i); }, box = o.box.slice(), toS = t => { const q = clamp((t - t0) / dt, 0, N - 1e-6), i = q | 0; return SS[i] + (SS[i + 1] - SS[i]) * (q - i); }; box[ax] = toS(o.box[ax]); box[ax + 3] = toS(o.box[ax + 3]);
    const fl = ax === 1 ? (x, y, z) => f(x, look(T, y), z) / look(K, y) : ax === 2 ? (x, y, z) => f(x, y, look(T, z)) / look(K, z) : (x, y, z) => f(look(T, x), y, z) / look(K, x);
    g = sculpt(fl, { bounds: box, cell: o.cell, ao: false, lip: o.lip ?? 0.86, smooth: o.smooth ?? 1 }); if (o.thin !== 0) g = thin(g, o.cell, o.thin, ax === 1 ? (x, y, z, a, b, c) => fine(x, look(T, y), z, a, b, c) : ax === 2 ? (x, y, z, a, b, c) => fine(x, y, look(T, z), a, b, c) : (x, y, z, a, b, c) => fine(look(T, x), y, z, a, b, c));
    const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { const s = p.array[i * 3 + ax], k = look(K, s); p.array[i * 3 + ax] = look(T, s); n.array[i * 3 + ax] /= k; const a = n.array, l = Math.hypot(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]) || 1; a[i * 3] /= l; a[i * 3 + 1] /= l; a[i * 3 + 2] /= l; }
  } else g = sculpt(f, { bounds: o.box, cell: o.cell, ao: false, lip: o.lip ?? 0.86, smooth: o.smooth ?? 1 }), g = o.thin === 0 ? g : thin(g, o.cell, o.thin, fine);
  shade(g, f, o); if (o.fr) toWorld(g, o.fr); return g;
}
function shade(g, f, o = {}) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, Cc = g.attributes.color.array, q = o.q ?? 0.3, ar = o.ao ?? 1.6, sd = o.seed ?? 0;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2]; let nx = N[i], ny = N[i + 1], nz = N[i + 2], s = 0;
    for (let j = 1; j <= 4; j++) { const t = ar * j * j / 16; s += (1 - j * 0.12) * clamp((t - f(x + nx * t, y + ny * t, z + nz * t)) / t); } const occ = 1 - 0.72 * clamp(s / 2.8 * 1.1);
    const cv = (f(x + q, y - q, z - q) + f(x - q, y - q, z + q) + f(x - q, y + q, z - q) + f(x + q, y + q, z + q)) / q;   // >0 выпуклость, <0 вогнутость
    const edge = clamp(cv * 0.16, -0.32, 0.13) * (o.cav ?? 1), art = o.art ? clamp(o.art(x, y, z, nx, ny, nz)) : 0, ro = o.rough ? clamp(o.rough(x, y, z, nx, ny, nz)) : 0, m = noise(x * 0.45 + sd, y * 0.45, z * 0.45), m2 = noise(x * 1.7, y * 1.7 + sd, z * 1.7);
    if (ro > 0.02 || !art) { const a = 0.018 * ro + 0.004 * (1 - art), w = 6.5, wy = w * 0.55, e = 0.03, h0 = noise(x * w, y * wy, z * w), hx = (noise((x + e) * w, y * wy, z * w) - h0) / e, hy = (noise(x * w, (y + e) * wy, z * w) - h0) / e, hz = (noise(x * w, y * wy, (z + e) * w) - h0) / e, dn = hx * nx + hy * ny + hz * nz; nx -= a * (hx - dn * nx); ny -= a * (hy - dn * ny); nz -= a * (hz - dn * nz); const l = Math.hypot(nx, ny, nz); N[i] = nx / l; N[i + 1] = ny / l; N[i + 2] = nz / l; }
    let c = mixC([1, 1, 1], WARM, clamp(0.28 + 0.5 * m + 0.22 * m2 - 1.4 * edge)); c = mixC(c, ROSY, 0.55 * ro); c = mixC(c, PALE, 0.75 * art); const k = (1 + edge * (1 - 0.5 * art)) * (1 - 0.10 * ro) * (1 + 0.035 * m2);
    Cc[i] = c[0] * k * occ; Cc[i + 1] = c[1] * k * occ ** 1.15; Cc[i + 2] = c[2] * k * occ ** 1.3;
  }
}
function toWorld(g, fr) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, { o, U: a, V: b, A: c } = fr;
  for (let i = 0; i < P.length; i += 3) { const u = P[i], v = P[i + 1], t = P[i + 2], x = N[i], y = N[i + 1], z = N[i + 2]; for (let k = 0; k < 3; k++) { P[i + k] = o[k] + a[k] * u + b[k] * v + c[k] * t; N[i + k] = a[k] * x + b[k] * y + c[k] * z; } }
  return g;
}

// ───────────────────────── хрящи и связки ─────────────────────────
/** Суставной хрящ: слой, снятый с самой костной сетки по полю w(x,y,z,nx,ny,nz) ⇒ 0..1; граница режется точно по изолинии w = 0.5, край плавно уходит в кость. */
function capOf(g, w, th = 0.16, tint) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, I = g.index.array, n = P.length / 3, W = new Float32Array(n), id = new Int32Array(n).fill(-1), cutId = new Map(), S6 = [], T = [], tri = [];
  for (let i = 0; i < n; i++) { const o = i * 3; W[i] = w(P[o], P[o + 1], P[o + 2], N[o], N[o + 1], N[o + 2]) - 0.5; }
  const own = i => { if (id[i] < 0) { const o = i * 3; id[i] = S6.length; S6.push([P[o], P[o + 1], P[o + 2], N[o], N[o + 1], N[o + 2], W[i]]); } return id[i]; };
  const edge = (a, b) => { const k = a < b ? a * 1e6 + b : b * 1e6 + a; let r = cutId.get(k); if (r !== undefined) return r; const at = t => [0, 1, 2, 3, 4, 5].map(c => { const A = c < 3 ? P : N, q = c % 3; return mix(A[a * 3 + q], A[b * 3 + q], t); }); let lo = 0, hi = 1; const sa = W[a] > 0; for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2, q = at(m); if (w(...q) - 0.5 > 0 === sa) lo = m; else hi = m; } const q = at((lo + hi) / 2), l = Math.hypot(q[3], q[4], q[5]) || 1; r = S6.length; S6.push([q[0], q[1], q[2], q[3] / l, q[4] / l, q[5] / l, 0]); cutId.set(k, r); return r; };
  for (let t = 0; t < I.length; t += 3) { const v = [I[t], I[t + 1], I[t + 2]], p = v.map(i => W[i] > 0), c = p[0] + p[1] + p[2]; if (!c) continue; if (c === 3) { tri.push(v.map(own)); continue; } const poly = []; for (let e = 0; e < 3; e++) { const a = v[e], b = v[(e + 1) % 3]; if (p[e]) poly.push(own(a)); if (p[e] !== p[(e + 1) % 3]) poly.push(edge(a, b)); } for (let k = 2; k < poly.length; k++) tri.push([poly[0], poly[k - 1], poly[k]]); }
  const m = S6.length; if (!m) return null; const half = new Map(), pos = [], nor = [], col = []; for (const q of tri) for (let e = 0; e < 3; e++) { const a = q[e], b = q[(e + 1) % 3], k = a < b ? a * 1e6 + b : b * 1e6 + a; if (half.has(k)) half.set(k, null); else half.set(k, [a, b]); }
  const rim = new Uint8Array(m); for (const e of half.values()) if (e) rim[e[0]] = rim[e[1]] = 1;
  for (const s of [1, -1]) for (let i = 0; i < m; i++) { const q = S6[i], v = rim[i] ? 0 : smooth(-0.05, 0.3, q[6]), d = s > 0 ? mix(-0.012, th, v) : -0.05; for (let c = 0; c < 3; c++) { pos.push(q[c] + q[c + 3] * d); nor.push(q[c + 3] * s); } const k = 0.88 + 0.12 * v, c = tint || [1, 1, 1]; col.push(c[0] * k, c[1] * k, c[2] * k); }
  for (const [a, b, c] of tri) T.push(a, b, c, a + m, c + m, b + m); for (const e of half.values()) if (e) { const [a, b] = e; T.push(a, a + m, b + m, a, b + m, b); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); o.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3)); o.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3)); o.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m * 4), 2)); o.setIndex(T); return o;
}
/**
 * Связка-лента: pts — ось, W — полуширина, T — полутолщина (число | массив по длине), n — нормаль ленты (вектор | массив).
 * o.on — SDF костей: ось натягивается как резинка поверх костей, лента ложится на поверхность, концы врастают в кость; o.fan — веерное расширение концов.
 */
function strap(pts, W, T, n, o = {}) {
  const Lc = pts.reduce((s, p, i) => (i ? s + dist(p, pts[i - 1]) : 0), 0), M = o.seg ?? clamp(Math.round(Lc / 0.3), 9, 40), R = o.radial ?? 14, on = o.on, arr = v => (Array.isArray(v) ? t => { const f = t * (v.length - 1), i = Math.min(v.length - 2, f | 0); return mix(v[i], v[i + 1], smooth(0, 1, f - i)); } : () => v), wf = arr(W), tf = arr(T);
  const S0 = spline(pts, M * 4), ez = i => { const t = i / M; return mix(t, t * t * (3 - 2 * t), 0.62); }; let path = Array.from({ length: M + 1 }, (_, i) => { const f = ez(i) * M * 4, k = Math.min(M * 4 - 1, f | 0); return lerp3(S0[k], S0[k + 1], f - k); }); const nf = Array.isArray(n[0]) ? t => { const f = t * (n.length - 1), i = Math.min(n.length - 2, f | 0); return norm(lerp3(n[i], n[i + 1], f - i)); } : () => norm(n), nrm = path.map((p, i) => (o.radialFrom ? norm(sub(p, o.radialFrom)) : nf(i / M)));
  const push = (p, need, dir) => { for (let k = 0; k < 3; k++) { const d = on(p[0], p[1], p[2]); if (d >= need - 0.005) break; const g = dir || gradient(on, p[0], p[1], p[2], 0.1); p = [p[0] + g[0] * (need - d), p[1] + g[1] * (need - d), p[2] + g[2] * (need - d)]; } return p; };
  if (on) {
    for (const e of [0, M]) { let p = path[e]; if (Math.abs(on(p[0], p[1], p[2])) > 0.75) continue; for (let k = 0; k < 5; k++) { const d = on(p[0], p[1], p[2]) + 0.02; if (Math.abs(d) < 0.01) break; const g = gradient(on, p[0], p[1], p[2], 0.1), q = clamp(d, -0.8, 0.8); p = [p[0] - g[0] * q, p[1] - g[1] * q, p[2] - g[2] * q]; } path[e] = p; }
    for (let it = 0; it < 14; it++) path = path.map((p, i) => (i === 0 || i === M ? p : push(lerp3(p, lerp3(path[i - 1], path[i + 1], 0.5), 0.5), (tf(i / M) * 0.9 + 0.01) * smooth(-0.03, 0.22, Math.min(i, M - i) / M))));
    for (let i = 0; i <= M; i++) { const p = path[i], d = on(p[0], p[1], p[2]); if (d < 0.7) { const g = gradient(on, p[0], p[1], p[2], 0.15); nrm[i] = norm(lerp3(nrm[i], [g[0], g[1], g[2]], smooth(0.7, 0.3, d) * 0.85)); } }
    for (let k = 0; k < 3; k++) { const q = nrm.map(v => v.slice()); for (let i = 0; i <= M; i++) nrm[i] = norm(add(q[i], mul(add(q[Math.max(0, i - 1)], q[Math.min(M, i + 1)]), 0.7))); }
  }
  const pos = [], uv = [], col = [], idx = [], sd = o.seed ?? 1; let acc = 0, Ls = 0; for (let i = 1; i <= M; i++) Ls += dist(path[i], path[i - 1]);
  for (let i = 0; i <= M; i++) {
    const t = i / M, p = path[i]; if (i) acc += dist(path[i - 1], p); const tg = norm(sub(path[Math.min(M, i + 1)], path[Math.max(0, i - 1)])), nn = norm(sub(nrm[i], mul(tg, dot(nrm[i], tg)))), b = cross(tg, nn), ed = Math.min(acc, Ls - acc), w = wf(t) * (1 + (o.fan ?? 0.35) * Math.exp(-ed / 0.45)) * (0.12 + 0.88 * Math.sqrt(1 - (1 - clamp(ed / 0.42)) ** 2)), th = tf(t) * mix(0.18, 1, smooth(0, 0.85, ed)), sk = o.skew ? o.skew * t * t : 0;
    for (let j = 0; j <= R; j++) {
      const a = j / R * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), sc = Math.sign(c) * Math.abs(c) ** 0.9, up = s > 0, fb = up ? 1 + (o.rib ?? 0.5) * noise(sc * w * 5 + sd * 7, acc * 0.22, sd) : 1; let q = add(add(p, mul(b, sc * w)), mul(nn, s * th * fb * (o.twin ? 0.4 + 0.95 * smooth(0.2, 0.62, Math.abs(c)) : 1))); if (sk) q = add(q, mul(tg, sc * w * sk));
      if (on) { const e2 = Math.max(0, ed - 0.34 * c * c * Math.min(1, w) - 0.14 * (0.5 + noise(sc * w * 5, sd * 3.3, i > M / 2 ? 5 : 1))), sink = smooth(0, 0.7, e2), need = mix(-0.05, 0.012 + (s * 0.5 + 0.5) * th * 1.7 * fb, sink), d = on(q[0], q[1], q[2]), over = 1 - smooth(0.1, 1.5, e2); if (d < need) q = add(q, mul(nn, Math.min(0.55, need - d))); else if (over > 0.01) q = add(q, mul(nn, -Math.min(0.5, (d - need)) * over)); }
      pos.push(...q); uv.push(sc * w * (up ? 1.7 : -1.7) + sd * 0.37, acc * 0.5); const e = smooth(0.1, 1.1, ed + 0.3 * noise(sc * w * 5, sd * 3.3, i > M / 2 ? 5 : 1)), k = 1 + 0.1 * (fb - 1) - 0.08 * e * Math.abs(c) ** 6; col.push(k * mix(0.93, 1, e), k * mix(0.9, 1, e), k * mix(0.8, 1, e));
      if (i && j) { const A = i * (R + 1) + j, B = A - 1, Cc = A - R - 1, D = Cc - 1; idx.push(D, A, Cc, D, B, A); }
    }
  }
  for (const [r, s] of [[0, 1], [M, -1]]) { const c = pos.length / 3, q = [0, 0, 0]; for (let j = 0; j < R; j++) for (let k = 0; k < 3; k++) q[k] += pos[(r * (R + 1) + j) * 3 + k] / R; pos.push(...q); uv.push(0, r ? acc : 0); col.push(0.86, 0.83, 0.74); for (let j = 0; j < R; j++) { const a = r * (R + 1) + j; if (s > 0) idx.push(c, a, a + 1); else idx.push(c, a + 1, a); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3)); g.setIndex(idx); g.computeVertexNormals();
  const N = g.attributes.normal.array, av = (a, b) => { const v = norm([N[a * 3] + N[b * 3], N[a * 3 + 1] + N[b * 3 + 1], N[a * 3 + 2] + N[b * 3 + 2]]); N.set(v, a * 3); N.set(v, b * 3); }; for (let i = 0; i <= M; i++) av(i * (R + 1), i * (R + 1) + R);
  let vol = 0; const Pp = g.attributes.position.array, I = g.index.array, c0 = path[M >> 1]; for (let t = 0; t < I.length; t += 3) { const v = [0, 1, 2].map(k => sub([Pp[I[t + k] * 3], Pp[I[t + k] * 3 + 1], Pp[I[t + k] * 3 + 2]], c0)); vol += dot(v[0], cross(v[1], v[2])); }
  if (vol < 0) { for (let t = 0; t < I.length; t += 3) { const q = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = q; } for (let i = 0; i < N.length; i++) N[i] = -N[i]; } return g;
}

// ───────────────────────── бедренная кость ─────────────────────────
function femurSDF() {
  const H = BONY.hip, r = BONY.femHeadR;
  const shaft = loft(1, [
    [53.2, 8.8, 0.45, 3.5, 3.5, 2.3, 1.45], [55.0, 8.95, 0.55, 2.95, 3.05, 1.95, 1.5], [57.5, 9.25, 0.75, 2.15, 2.3, 1.62, 1.45], [61, 9.85, 1.05, 1.6, 1.65, 1.42, 1.36], [66, 10.6, 1.3, 1.38, 1.4, 1.36, 1.32], [72, 11.45, 1.35, 1.34, 1.36, 1.36, 1.32],
    [78, 12.2, 1.0, 1.4, 1.4, 1.36, 1.32], [83, 12.8, 0.2, 1.52, 1.52, 1.4, 1.38], [86.5, 13.1, -0.5, 1.72, 1.95, 1.5, 1.5], [89.5, 13.4, -0.85, 1.85, 1.5, 1.45, 1.45]], [
    [[57, 318, 0, 13], [59, 314, 0.22, 13], [63, 290, 0.3, 11], [68, 277, 0.36, 8.5], [75, 277, 0.36, 8.5], [80, 287, 0.42, 11], [84.5, 302, 0.4, 13], [88, 312, 0, 14]],
    [[56, 218, 0, 13], [58, 224, 0.22, 13], [63, 248, 0.26, 11], [68, 263, 0.34, 8.5], [75, 263, 0.34, 8.5], [80, 250, 0.24, 11], [84, 236, 0.18, 13], [86.5, 228, 0, 13]]], 1);
  const pr = spline([[3.62, 53.4, 0], [3.7, 52.4, 0], [3.4, 51.2, 0], [2.55, 50.3, 0], [1.3, 49.85, 0], [-0.2, 49.72, 0], [-1.3, 49.88, 0], [-2.35, 50.45, 0], [-3.0, 51.4, 0], [-3.08, 52.3, 0], [-2.65, 53.2, 0], [-1.8, 53.9, 0], [0.3, 54.9, 0], [2.7, 54.5, 0]], 90, true).slice(0, -1), pd = polyDist(pr), PR = grid2([-4.8, 48.2, 5.2, 56.6], 0.2, 1, (u, v) => [pd(u, v)]);
  const tr = table([[2.4, 8], [4.4, 2.6], [5.0, 1.75], [6.0, 0.95], [7.1, 0.3], [7.9, 0.4], [8.8, 0.72], [9.7, 0.3], [10.9, -0.08], [11.9, 0.5], [12.7, 1.6], [13.3, 2.6], [15.3, 8]]);
  const cn = table([[2.4, 8], [4.5, 2.2], [4.75, 1.25], [5.1, 0.62], [5.6, 0.22], [6.3, 0], [7.1, 0.28], [7.55, 0.8], [7.95, 1.8], [8.75, 2.7], [9.5, 1.8], [9.85, 0.85], [10.4, 0.25], [11.2, 0], [12.0, 0.2], [12.5, 0.6], [12.82, 1.25], [13.05, 2.2], [15.1, 8]]);
  const cond = bnd((x, y, z) => (PR(z, y)[0] + mix(tr(x), cn(x), smooth(1.3, 0, z))) * 0.72, [8.8, 52.2, 0.2], 6);
  const fd = norm([-0.93, -0.2, -0.3]);
  const f = U(0.7, shaft, cond, Q(H, r, 0.18),
    S([[9.9, 91.05, -0.3], [11.2, 89.95, -0.62], [13.0, 88.5, -1.0]], [[1.95, 1.75], [1.72, 1.32], [2.4, 1.5]], { n: [0.05, 0.05, 1] }, 0.45),
    E([14.2, 90.2, -0.85], [1.45, 2.35, 2.0], [0, 0, 10], 0.8), E([14.45, 91.55, -1.55], [0.98, 1.05, 1.4], [0, 0, 14], 0.6), E([14.95, 90.4, 0.05], [0.62, 1.3, 0.95], [20, 0, 0], 0.5),
    C([12.7, 87.2, -0.8], [11.15, 86.8, -1.95], 1.5, 0.52, 0.8),
    S([[14.5, 91.4, -2.35], [13.5, 89.5, -2.5], [12.4, 88.1, -2.35], [11.5, 87.2, -2.1]], [0.6, 0.62, 0.56, 0.5], {}, 0.9), E([13.6, 89.6, -2.65], [0.45, 0.7, 0.3], null, 0.6),
    S([[14.3, 90.7, 0.5], [13.1, 88.9, 0.46], [11.9, 87.0, 0.3], [11.6, 85.6, -0.2]], [0.34, 0.3, 0.27, 0.16], {}, 0.6),
    E([5.35, 52.2, -0.35], [0.75, 0.95, 0.95], null, 0.5), C([5.8, 53.4, -0.8], [5.45, 53.8, -0.9], 0.55, 0.36, 0.7), E([12.25, 52.2, -0.5], [0.72, 0.9, 0.9], null, 0.5));
  const body = cut(0.35, f, E([13.0, 90.95, -2.15], [0.72, 1.0, 0.8], [0, 0, 20], 0.7), Q(add(H, mul(fd, 2.82)), 0.6, 0.16), S([[12.95, 51.35, -0.6], [12.85, 50.9, -1.5], [12.3, 50.9, -2.7]], 0.26, {}, 0.22), E([8.8, 55.2, -2.6], [1.7, 2.2, 0.85], null, 0.5), E([8.75, 51.5, -2.1], [0.92, 1.75, 2.3], null, 0.3));
  return { f: body, fd, cond, pr: PR };
}

// ───────────────────────── голень ─────────────────────────
function tibiaTop(x, z) {                                              // рельеф плато: вогнутая медиальная площадка, выпуклая латеральная, межмыщелковое возвышение
  return 49.3 - 0.3 * G2(x - 6.6, z + 0.1, 1.15, 1.7) - 0.02 * G2(x - 11.1, z, 1.2, 1.6) + 0.95 * G2(x - 8.3, z + 0.35, 0.34, 0.75) + 0.78 * G2(x - 9.3, z + 0.1, 0.32, 0.6) - 0.35 * G2(x - 8.8, z - 1.9, 0.75, 0.8) - 0.55 * G2(x - 8.8, z + 2.3, 0.7, 0.8) + 0.03 * z;
}
function tibiaSDF(talW, fibW) {
  const shaft = loft(1, [
    [8.35, 8.55, -2.1, 1.95, 2.05, 1.85, 1.7, 2.6], [9.6, 8.45, -2.05, 1.95, 2.05, 1.85, 1.7, 2.6], [11.6, 8.4, -1.85, 1.6, 1.7, 1.55, 1.42, 2.3], [15, 8.45, -1.3, 1.22, 1.3, 1.22, 1.15, 2], [20, 8.52, -0.35, 1.06, 1.15, 1.12, 1.05, 2], [27, 8.65, 0.5, 1.1, 1.2, 1.2, 1.12, 2],
    [34, 8.8, 0.9, 1.25, 1.35, 1.3, 1.3, 2], [39, 8.92, 0.95, 1.5, 1.65, 1.5, 1.55, 2], [42.5, 8.95, 0.7, 1.95, 2.15, 1.75, 1.8, 2], [44.6, 8.9, 0.45, 2.45, 2.65, 2.0, 2.05, 2.05], [46.4, 8.85, 0.2, 3.1, 3.2, 2.35, 2.4, 2.2], [47.9, 8.82, 0.08, 3.68, 3.66, 2.68, 2.62, 2.35], [49.6, 8.8, 0.05, 3.8, 3.75, 2.75, 2.65, 2.4]], [
    [[10, 100, 0, 20], [14, 95, 0.25, 20], [18, 86, 0.52, 19], [28, 76, 0.66, 18], [36, 74, 0.74, 19], [41, 76, 0.86, 19], [43.6, 79, 1.12, 19], [45, 80, 1.05, 20], [46.6, 80, 0.45, 25], [48.6, 80, 0, 28]],
    [[11, 205, 0, 28], [16, 205, 0.2, 28], [28, 208, 0.26, 28], [38, 205, 0.22, 28], [44, 200, 0, 28]],
    [[10, 340, 0, 20], [15, 338, 0.2, 18], [28, 336, 0.3, 17], [38, 340, 0.26, 18], [44, 345, 0, 20]],
    [[31, 212, 0, 11], [33, 222, 0.14, 11], [38, 258, 0.17, 10], [42.5, 296, 0.17, 10], [44.5, 306, 0, 10]],
    [[17, 25, 0, 30], [22, 22, -0.1, 30], [36, 22, -0.14, 30], [43, 22, 0, 30]]], 0.5);
  const f = U(0.6, shaft,
    E([9.3, 44.6, 2.7], [0.78, 1.25, 0.9], [-14, 0, 0], 0.6), E([11.2, 46.9, 1.35], [0.9, 0.85, 0.85], null, 0.9),
    E([6.95, 8.75, -1.8], [0.98, 1.7, 1.42], [8, 0, 4], 0.6), E([6.72, 7.75, -1.35], [0.62, 0.75, 0.75], null, 0.4));
  const pits = [E([8.8, 47.6, -3.0], [0.75, 1.3, 0.65], null, 0.4), grow(bnd(fibW, [12.2, 30, -2], 26), 0.16), grow(talW, 0.3), S([[7.1, 10.2, -3.75], [6.85, 8.6, -3.5], [6.95, 7.2, -3.1]], 0.2, {}, 0.35)];
  return { f: cut(0.12, (x, y, z) => (y > 46 ? smax(f(x, y, z), (y - tibiaTop(x, z)) * 0.8, 0.42) : f(x, y, z)), ...pits) };
}
function fibulaSDF(talW) {
  const shaft = loft(1, [
    [7.6, 11.28, -2.95, 0.6, 0.65, 1.02, 1.02, 2.2], [9.4, 11.12, -2.85, 0.6, 0.62, 0.95, 0.95, 2], [11.5, 11.2, -2.7, 0.55, 0.55, 0.68, 0.7, 2], [15, 11.5, -2.4, 0.5, 0.5, 0.52, 0.54, 2], [22, 12.0, -1.95, 0.5, 0.5, 0.52, 0.52, 2], [31, 12.35, -1.7, 0.52, 0.5, 0.54, 0.52, 2], [39, 12.55, -1.75, 0.48, 0.46, 0.5, 0.48, 2], [43.5, 12.65, -1.72, 0.52, 0.5, 0.55, 0.55, 2], [45.4, 12.72, -1.68, 0.9, 0.9, 0.95, 0.95, 2], [46.6, 12.75, -1.65, 0.95, 0.95, 1.0, 1.0, 2]], [
    [[11, 70, 0, 16], [15, 78, 0.2, 15], [28, 98, 0.24, 14], [39, 108, 0.2, 14], [43, 110, 0, 16]], [[11, 300, 0, 18], [16, 290, 0.18, 16], [28, 262, 0.22, 15], [39, 245, 0.18, 15], [43.5, 240, 0, 16]], [[13, 160, 0, 14], [18, 165, 0.14, 13], [32, 172, 0.18, 13], [41, 180, 0, 14]]], 0.5);
  const f = U(0.4, shaft, E([11.3, 8.0, -2.9], [0.68, 1.65, 1.12], [-6, 0, 2], 0.4), E([11.2, 7.0, -3.0], [0.46, 0.72, 0.7], null, 0.35), E([12.72, 45.95, -1.68], [1.0, 1.15, 1.08], null, 0.6), C([12.8, 46.4, -1.9], [12.9, 46.95, -2.2], 0.62, 0.34, 0.5));
  return { f: cut(0.12, f, grow(talW, 0.28), E([10.65, 7.2, -4.05], [0.35, 0.6, 0.4], null, 0.2)) };
}
function patellaSDF() {
  const pl = spline([[6.9, 52.9, 0], [7.7, 53.75, 0], [8.9, 53.95, 0], [10.2, 53.75, 0], [11.05, 52.8, 0], [10.7, 51.5, 0], [9.75, 50.3, 0], [8.95, 49.75, 0], [8.1, 50.3, 0], [7.2, 51.5, 0]], 70, true).slice(0, -1), pd = polyDist(pl), G = grid2([5.4, 48.2, 12.6, 55.4], 0.2, 1, (u, v) => [pd(u, v)]);
  const rear = (x, y) => { const dx = x - 8.8; return mix(4.75, 3.68 + 0.36 * Math.sqrt(dx * dx + 0.06) - 0.02 * dx + 0.03 * (y - 52.2) ** 2, smooth(50.4, 51.1, y)); };
  const f = (x, y, z) => { const e = G(x, y)[0], dx = x - 8.8, front = 6.02 - 0.09 * dx * dx - 0.07 * (y - 52.1) ** 2, back = rear(x, y); return smax(smax(e * 0.95, (z - front) * 0.93, 0.95), (back - z) * 0.92, 0.35); };
  f.art = (x, y, z) => smooth(0.36, 0.06, z - rear(x, y)) * smooth(50.65, 51.15, y); return f;
}

// ───────────────────────── стопа (в системе стопы: x — латерально, y — вверх, z — вперёд; начало под голеностопом) ─────────────────────────
const FF = () => { const a = [0.139, 0, 0.9903], u = [0.9903, 0, -0.139]; return frame([9.0, 0, -2.2], [9.0 + a[0], 0, -2.2 + a[2]], u); };
function hindfoot() {
  const calc0 = loft(2, [
    [-5.4, 0.35, 3.1, 1.1, 1.12, 1.35, 1.45, 2.2], [-4.9, 0.3, 3.05, 1.36, 1.42, 1.7, 1.85, 2.3], [-3.9, 0.3, 3.15, 1.4, 1.46, 1.5, 1.75, 2.3], [-2.6, 0.4, 3.45, 1.12, 1.18, 1.12, 1.5, 2.2], [-1.2, 0.6, 3.75, 1.1, 1.16, 1.2, 1.35, 2.2], [0.2, 0.9, 3.9, 1.2, 1.25, 1.1, 1.35, 2.3], [1.6, 1.3, 3.75, 1.2, 1.2, 0.8, 1.2, 2.4], [2.9, 1.65, 3.6, 1.2, 1.2, 1.0, 1.0, 2.5], [3.9, 1.8, 3.55, 1.18, 1.2, 1.0, 0.95, 2.6]], [], 0.95);
  const calc1 = U(0.5, calc0, E([0.65, 4.4, 0.05], [1.3, 0.85, 1.5], [22, -20, 0], 0.5), E([-0.95, 4.2, 1.35], [1.05, 0.42, 1.15], [8, 0, -8], 0.4), E([-0.2, 4.35, 2.55], [0.7, 0.4, 0.8], null, 0.4), E([-0.55, 1.5, -4.2], [0.72, 0.45, 0.85], [-10, 0, 0], 0.4), E([1.15, 1.65, -4.2], [0.48, 0.4, 0.6], [-10, 0, 0], 0.35), E([2.0, 3.25, 1.2], [0.22, 0.2, 0.42], null, 0.35), E([1.2, 2.65, 2.3], [0.6, 0.3, 0.7], null, 0.4), E([0.35, 3.3, -5.25], [1.1, 0.75, 0.3], null, 0.35));
  const calc = bnd(cut(0.35, calc1, S([[-1.35, 3.2, -1.4], [-1.2, 3.2, 1.0], [-0.7, 2.9, 2.9]], [0.6, 0.62, 0.7], {}, 0.5), S([[2.42, 3.75, 0.3], [2.4, 3.0, 1.9]], 0.16, {}, 0.3)), [0.7, 3.3, -0.9], 5.2);
  // таранная: блок, шейка, головка, латеральный и задний отростки
  const dome = bnd((x, y, z) => { const rho = Math.hypot(y - 6.45, z - 0.1) - 1.98 + 0.12 * Math.exp(-((x + 0.02) ** 2) / 0.2) + 0.035 * x; return smax(smax(rho, Math.abs(x) - 1.4 - 0.11 * z, 0.22), 5.2 - y, 0.4); }, [0, 6.6, 0], 2.6);
  const tal0 = U(0.45, dome, E([0.1, 5.95, 0.0], [1.35, 0.8, 1.75], null, 0.4), S([[-0.15, 6.45, 1.4], [-0.75, 6.0, 2.7]], [[1.15, 0.9], [1.05, 0.95], [1.1, 0.95]], { n: [0, 1, 0] }, 0.45), E([-0.98, 5.55, 3.2], [1.42, 1.05, 0.98], [0, -14, -28], 0.35), C([1.0, 6.3, 0.05], [1.72, 5.85, 0.0], 0.95, 0.55, 0.45), E([-0.25, 5.8, -1.85], [0.75, 0.45, 0.55], null, 0.35), E([0.45, 5.65, -2.05], [0.32, 0.3, 0.38], null, 0.25), E([-1.15, 5.85, -0.6], [0.5, 0.6, 0.9], null, 0.35));
  const tal = bnd(cut(0.12, tal0, grow(calc, 0.26), S([[-1.1, 4.95, 0.5], [0.2, 5.15, 1.55], [1.4, 5.35, 2.3]], [0.32, 0.42, 0.55], {}, 0.35), S([[-0.1, 5.9, -2.42], [-0.12, 5.35, -2.2]], 0.14, {}, 0.2)), [-0.1, 6.4, 0.7], 4.2);
  return { calc, tal, dome };
}
const MT = [[[-1.95, 3.5, 7.95], [-2.35, 1.95, 13.35]], [[-0.62, 4.45, 7.15], [-0.4, 1.85, 14.0]], [[0.58, 4.05, 7.5], [1.3, 1.75, 13.55]], [[1.72, 3.5, 7.05], [2.85, 1.68, 12.55]], [[2.95, 2.65, 6.4], [4.3, 1.6, 11.4]]];
const TOES = [[-2.24, 1.35, 18.7], [-0.35, 1.1, 18.5], [1.3, 1.05, 17.5], [2.85, 1.05, 16.2], [4.3, 1.02, 14.6]];
function midfoot(hf) {
  const head = E([-0.98, 5.55, 3.2], [1.42, 1.05, 0.98], [0, -14, -28]);
  const nav0 = U(0.4, brick([-1.2, 5.0, 4.45], [1.7, 1.3, 0.95], 2.8, -10, 0.08), E([-2.55, 4.55, 4.05], [0.62, 0.68, 0.75], null, 0.45)), nav = bnd(cut(0.15, nav0, grow(head, 0.28)), [-1.4, 5.0, 4.4], 2.3);
  const list = [nav, bnd(brick([-1.9, 3.95, 6.45], [0.86, 1.55, 1.5], 4, -2, -0.2), [-1.9, 3.95, 6.45], 2.2), bnd(brick([-0.62, 4.65, 6.1], [0.76, 1.05, 1.1], 4, 0, 0.26), [-0.62, 4.65, 6.1], 1.7), bnd(brick([0.6, 4.35, 6.2], [0.82, 1.1, 1.35], 4, 4, 0.26), [0.6, 4.35, 6.2], 1.9), bnd(U(0.3, brick([2.05, 3.35, 5.4], [1.25, 1.18, 2.0], 4, 12, 0.12), E([2.2, 2.35, 5.1], [0.95, 0.4, 0.6], [0, 0, -14])), [2.05, 3.3, 5.4], 2.6)].map((f, i) => (i < 4 ? f : bnd(cut(0.15, f, bnd((x, y, z) => 0.78 - (x - 2.0) * 0.42 - (z - 6.0) * 0.907, null, 0)), f.c, f.r)));
  const bases = MT.map(([b, h]) => bnd(brick(add(b, mul(norm(sub(h, b)), 0.85)), [0.78, 0.9, 0.95], 3), b, 1.9));
  const P = pack([...list, ...bases], 0.17, 0.08).slice(0, 5), out = P.map(p => bnd(cut(0.1, p, grow(hf.calc, 0.16)), p.c, p.r));
  out[4] = bnd(cut(0.15, out[4], S([[3.4, 2.4, 6.1], [2.4, 1.95, 6.45], [1.2, 2.1, 6.9]], 0.3, {}, 0.25)), out[4].c, out[4].r); return { bones: out, raw: list };
}

// ───────────────────────── короткие трубчатые кости (пясть, плюсна, фаланги) ─────────────────────────
/**
 * Локально: t — от основания к головке (центр головки в t=L), v·p — ладонная/подошвенная сторона.
 * s: {b:[полуширина, полувысота], w:[ширина, высота] талии, h:[полуширина, полувысота, длина] головки, bow — прогиб к тылу, two — блок с двумя мыщелками, tuft — ногтевая бугристость, cup:[[c,r]…] ямка основания}
 */
function ray(L, s, p) {
  const [bw, bh] = s.b, [sw, sh] = s.w, [hw, hh, hl] = s.h, bow = -(s.bow ?? 0.1) * p, vp = (a, b) => (p > 0 ? [a, b] : [b, a]), q = s.n ?? 2.6;
  const row = (t, v, w, pal, dor, n = 2) => [t, 0, v, w, w, ...vp(pal, dor), n];
  const top = s.tuft ? L - 0.1 : L, rows = [row(s.t0 ?? 0, 0, bw * 0.96, bh * 0.95, bh * 0.95, q), row(Math.min(0.32, L * 0.14), 0, bw, bh, bh, q), row(L * 0.24, bow * 0.5, mix(bw, sw, 0.62), mix(bh, sh, 0.7), mix(bh, sh, 0.6), 2.2), row(L * 0.5, bow, sw, sh * 0.8, sh * 1.05, 2), row(L * 0.72, bow * 0.7, sw * 1.05, sh * 0.8, sh, 2), row(L * 0.88, bow * 0.2, mix(sw, hw, 0.65), mix(sh, hh, 0.55), mix(sh, hh, 0.55), 2.2), row(top, 0, hw * 0.8, hh * 0.75, hh * 0.7, 2.2)];
  const parts = [loft(2, rows, s.tuft ? [] : [[[L * 0.2, 90 - 50 * p, 0, 16], [L * 0.45, 90 - 55 * p, 0.05, 16], [L * 0.8, 90 - 50 * p, 0, 16]]], 0.22)], neg = [];
  if (s.tuft) { parts.push(E([0, 0.02 * p, L - hl * 0.6], [hw, hh * 0.55, hl * 0.8], null, 0.16)); for (const k of [-1, 1]) parts.push(C([k * hw * 0.5, 0, L - hl * 0.7], [k * hw * 0.72, 0, L - hl * 1.3], hh * 0.42, hh * 0.3, 0.2)); neg.push(E([0, 0.5 * p + 0.02, L - hl * 1.1], [hw * 0.6, 0.36, hl * 0.6], null, 0.15)); }
  else if (s.two) { const o = hw * 0.42; for (const k of [-1, 1]) parts.push(E([k * o, 0.03 * p, L], [hw * 0.62, hh, hl], null, 0.16)); }
  else { parts.push(E([0, 0.04 * p, L], [hw, hh, hl], null, 0.2)); for (const k of [-1, 1]) parts.push(E([k * hw * 0.55, hh * 0.52 * p, L - hl * 0.25], [hw * 0.42, hh * 0.5, hl * 0.62], null, 0.16)); }
  if (!s.tuft) for (const k of [-1, 1]) { neg.push(Q([k * (hw + 0.2), 0, L - 0.02], 0.3, 0.12)); }
  for (const c of s.cup || []) neg.push(Q(c[0], c[1], 0.06)); for (const c of s.neg || []) neg.push(c);
  const f = cut(0.12, U(0.22, ...parts, ...(s.add || [])), ...neg), m = Math.max(bw, bh, hw) + 0.25;
  return { f: bnd(f, [0, 0, L / 2], L / 2 + m), box: [-m, -m, (s.t0 ?? 0) - 0.15, m, m, L + hl + 0.05], str: [[0, 1], [L * 0.2, 1.15], [L * 0.38, 1.9], [L * 0.62, 1.9], [L * 0.82, 1.1], [L + 1, 1]] };
}
const compose = (A, B) => { const r = v => [0, 1, 2].map(k => A.U[k] * v[0] + A.V[k] * v[1] + A.A[k] * v[2]); return { o: A.w(...B.o), U: r(B.U), V: r(B.V), A: r(B.A), L: B.L }; };

// ───────────────────────── тазовая кость ─────────────────────────
const ACN = norm([0.80, -0.48, 0.36]);                                   // ось раскрытия вертлужной впадины: латерально, вниз и вперёд
function hipSDF() {
  const H = BONY.hip, uD = [0.504, 0.0995, 0.858], vD = [0.062, 0.987, -0.151];
  const rim = [[12.3, 99.0, 4.75, 1.3], [12.95, 100.3, 4.75, 1.35], [13.85, 102.3, 3.4, 1.25], [14.5, 103.9, 1.3, 1.75], [14.3, 105.1, -1.0, 1.3], [13.2, 105.5, -3.1, 1.05], [11.0, 105.1, -4.7, 1.05], [8.5, 104.0, -6.2, 1.25], [6.6, 102.2, -7.7, 1.5], [5.4, 100.3, -8.9, 1.65], [4.7, 98.7, -9.4, 1.5], [4.35, 97.4, -9.4, 1.35], [4.9, 96.3, -8.75, 1.2], [5.4, 95.2, -8.3, 1.15], [5.9, 94.45, -7.5, 1.15], [6.25, 94.15, -6.2, 1.25], [6.5, 93.5, -5.0, 1.5], [6.75, 92.0, -4.2, 1.7], [6.7, 90.0, -4.0, 1.7], [7.6, 88.8, -2.6, 1.6], [8.4, 89.2, -0.4, 1.2], [8.4, 90.8, 1.6, 1.2], [8.7, 92.7, 2.9, 1.5], [9.6, 93.9, 3.4, 1.4], [10.2, 95.1, 3.85, 1.15], [10.65, 96.3, 3.55, 1.0], [11.2, 97.6, 3.6, 0.95], [11.9, 98.4, 4.3, 1.15]];
  const mid = [[11.05, 99.9, -1.7, 0.56], [8.75, 99.6, -4.5, 0.75], [12.3, 102.2, -1.6, 0.6], [11.4, 98.0, 1.4, 0.75], [9.1, 96.3, -0.9, 1.35], [6.75, 97.4, -5.6, 1.9], [5.9, 98.6, -7.5, 2.1], [7.7, 94.6, -2.6, 1.8], [9.75, 102.4, -4.0, 0.6], [13.0, 101.4, 1.0, 0.75], [7.7, 91.6, -1.4, 1.3], [7.6, 100.9, -6.1, 0.95]];
  const slab = ellipsoid([7.9, 92.0, -1.0], [2.3, 3.7, 3.5], [0, 0, -6]), wing = sheet([9.2, 97.5, -1.2], uD, vD, rim, mid, 0.3);
  const quad = bnd((x, y, z) => smax(slab(x, y, z), 5.5 + (y - 92.1) * 0.12 - x, 0.45), [7.4, 92.1, -1.1], 3.7, 0.7);
  const cup = bnd((x, y, z) => { const dx = x - H[0], dy = y - H[1], dz = z - H[2]; return smax(Math.hypot(dx, dy, dz) - 3.42, smax(dx * ACN[0] + dy * ACN[1] + dz * ACN[2] - 0.42, 5.5 + (y - 92.1) * 0.12 - x, 0.4), 0.35); }, H, 3.6, 0.8);
  const ax1 = norm(cross(ACN, [0, 1, 0])), ax2 = cross(ACN, ax1), rimPt = (a, r, h) => add(H, add(mul(ACN, h), add(mul(ax1, r * Math.cos(a)), mul(ax2, r * Math.sin(a)))));
  // край впадины: незамкнутое кольцо с вырезкой внизу
  let aN = 0, best = 9; for (let i = 0; i < 72; i++) { const p = rimPt(i * 5 * R1, 3, 0), q = dist(p, [7.0, 88.9, 1.5]); if (q < best) { best = q; aN = i * 5 * R1; } }
  const ring = Array.from({ length: 13 }, (_, i) => rimPt(aN + (28 + i * 304 / 12) * R1, 2.98, 0.42 + 0.12 * Math.sin(i * 1.05)));
  const f = U(0.7, wing, cup, quad, S(ring, [0.36, 0.42], { seg: 26 }, 0.4),
    // дугообразная линия → подвздошно-лобковое возвышение → гребень лобковой кости
    S([[6.75, 95.6, -4.4], [7.1, 95.0, -2.6], [7.25, 94.65, -0.4], [7.2, 94.5, 1.7], [6.6, 94.0, 3.2]], [0.55, 0.62, 0.6, 0.6, 0.5], { seg: 14 }, 1.0), E([7.6, 94.3, 2.6], [0.9, 0.65, 0.85], null, 0.9),
    E([9.9, 94.9, 2.8], [0.58, 1.35, 0.66], [-30, 0, 18], 1.0),
    // верхняя ветвь и тело лобковой кости
    S([[8.0, 92.9, 1.7], [6.4, 93.1, 3.35], [4.5, 92.35, 4.55], [2.8, 91.3, 5.05], [1.7, 90.5, 5.0]], [[1.25, 1.0], [0.98, 0.78], [0.82, 0.66], [0.95, 0.62], [1.3, 0.62]], { n: [[-0.4, -0.2, 0.9], [-0.35, -0.3, 0.9], [0, -0.35, 0.93]], seg: 14 }, 0.6),
    E([1.5, 89.9, 4.7], [1.6, 2.15, 0.66], [22, -14, 0], 0.5), E([2.55, 91.85, 5.35], [0.5, 0.36, 0.42], null, 0.4), S([[2.5, 92.05, 5.15], [4.4, 93.15, 4.45], [6.2, 94.1, 3.4]], [0.26, 0.24, 0.32], {}, 0.4),
    // седалищная кость
    S([[8.2, 89.6, -1.9], [7.7, 87.9, -2.9], [6.9, 86.2, -3.6], [6.35, 84.9, -3.7]], [[1.45, 1.7], [1.2, 1.55], [1.2, 1.5], [1.15, 1.35]], { n: [0.35, 0, 1], seg: 12 }, 0.8), E([6.1, 84.95, -3.95], [1.25, 1.7, 1.3], [-18, 0, 12], 0.7), E([5.55, 84.1, -2.8], [0.9, 0.85, 1.35], [-20, 0, 0], 0.7),
    C([6.8, 89.8, -3.9], [5.5, 88.8, -5.3], 1.0, 0.3, 0.8), C([6.5, 91.0, -4.1], [5.7, 89.1, -5.0], 0.5, 0.35, 0.7),
    // нижняя ветвь лобковой и ветвь седалищной
    S([[1.25, 89.0, 4.35], [1.6, 87.35, 3.7], [2.45, 85.8, 2.35], [3.6, 84.55, 0.4], [4.95, 84.0, -1.8]], [[1.05, 0.6], [0.95, 0.47], [0.88, 0.42], [0.95, 0.47], [1.15, 0.75]], { n: [[0.45, 0.35, 0.8], [0.75, 0.35, 0.55], [0.85, 0.42, 0.3]], seg: 14 }, 0.5));
  const nd = norm(sub([6.9, 88.7, 1.7], H)), fl = add(H, mul(ACN, -0.55)), notch = add(H, mul(nd, 2.6));
  const sac = U(0.6, S([[2.0, 98.0, -5.0], [3.6, 98.1, -5.0], [4.9, 97.3, -5.6]], [[1.35, 0.95], [1.4, 1.1], [1.3, 0.85]], { n: [0, 0.8, 0.6] }), S([[4.3, 97.2, -5.9], [4.2, 95.2, -7.0], [3.3, 93.0, -8.3], [2.3, 91.0, -8.9]], [[1.0, 1.05], [0.95, 1.0], [0.75, 0.75], [0.62, 0.55]], { n: [0.25, -0.35, 1] }));
  const body = cut(0.14, f, bnd((x, y, z) => sac(x, y, z) - 0.24, [3.8, 95.5, -6.5], 6.2, 0.12), bnd(Q(H, 2.66), H, 2.66, 0.2), bnd(Q(add(fl, mul(nd, 0.55)), 2.42), add(fl, mul(nd, 0.55)), 2.42, 0.12), S([add(H, mul(nd, 0.9)), add(notch, mul(ACN, 0.2)), add(notch, add(mul(ACN, 0.4), mul(nd, 1.3)))], [0.85, 0.85, 0.95], {}, 0.4),
    S([[6.9, 91.6, 3.4], [5.9, 91.6, 2.9], [4.9, 91.5, 2.9]], 0.34, {}, 0.45),                 // запирательная борозда
    S([[4.8, 86.6, -5.2], [6.0, 87.2, -5.05], [7.3, 87.5, -5.0]], 0.5, {}, 0.8));              // малая седалищная вырезка
  return { f: (x, y, z) => smax(body(x, y, z), 0.27 - x, 0.12), wing, sac };
}
/** Ушковидная поверхность: место контакта с крестцом (внутренняя сторона, над большой седалищной вырезкой). */
const auricular = (x, y, z) => { const a = smooth(1.35, 0.95, Math.hypot((y - 96.9) / 1.35, (z + 4.7 + (y - 96.9) * 0.15) / 1.15)), b = smooth(1.35, 0.95, Math.hypot((y - 95.6) / 0.95, (z + 6.3) / 1.6)); return Math.max(a, b); };
function buildHip(put, B) {
  const h = hipSDF(), H = BONY.hip; B.hip = h; const lun = (x, y, z) => { const d = [x - H[0], y - H[1], z - H[2]]; return smooth(2.85, 2.72, len(d)) * smooth(0.5, 0.3, dot(d, ACN)); };
  put('hip-bone', B.gHip = carve(h.f, { box: [0.2, 82.4, -10.6, 15.4, 106.2, 6.4], cell: 0.235, lip: 0.92, ao: 2.0, art: lun, rough: (x, y, z, nx, ny, nz) => Math.max(0.9 * smooth(1.9, 1.0, dist([x, y, z], [6.3, 84.3, -4.4])), nx < -0.2 ? 0.8 * auricular(x, y, z) : 0, nx < 0 ? 0.6 * smooth(2.2, 1.2, dist([x, y, z], [5.2, 98.8, -7.6])) : 0) }));
}

// ───────────────────────── плечевой пояс ─────────────────────────
const GLN = norm([-0.92, -0.03, -0.38]);                                  // от центра головки плеча к суставной впадине
function clavicleSDF() {
  const f = loft(0, [
    [1.75, 4.0, 142.85, 0.95, 0.95, 0.92, 1.02, 2.5], [2.3, 4.2, 142.9, 1.0, 1.0, 0.9, 1.02, 2.5], [3.4, 4.62, 143.05, 0.78, 0.76, 0.72, 0.78, 2.3], [5.2, 4.72, 143.4, 0.62, 0.6, 0.6, 0.62, 2], [7.4, 3.6, 143.88, 0.59, 0.57, 0.54, 0.56, 2], [9.6, 1.35, 144.45, 0.59, 0.59, 0.52, 0.54, 2],
    [11.6, -0.9, 145.0, 0.7, 0.7, 0.5, 0.55, 2], [13.4, -2.4, 145.1, 0.92, 0.95, 0.45, 0.54, 2.2], [15.0, -2.7, 144.95, 1.08, 1.12, 0.42, 0.5, 2.4], [16.0, -2.5, 144.75, 1.0, 1.05, 0.42, 0.46, 2.2], [16.6, -2.35, 144.6, 0.7, 0.78, 0.36, 0.38, 2.1]], [
    [[6, 270, 0, 26], [8, 268, -0.09, 26], [10.5, 266, -0.09, 26], [12, 265, 0, 26]], [[12.2, 30, 0, 18], [13.8, 25, 0.12, 18], [15.4, 20, 0.05, 18], [16.4, 20, 0, 18]]], 0.42);
  return cut(0.2, U(0.35, f, E([12.9, 144.6, -2.75], [0.55, 0.42, 0.42], [0, 25, 0], 0.4), S([[13.2, 144.55, -2.5], [14.4, 144.5, -2.2], [15.3, 144.4, -1.9]], [0.3, 0.26, 0.2], {}, 0.35), E([3.35, 142.5, 4.3], [0.75, 0.25, 0.42], [0, 20, 12], 0.4)), E([1.55, 142.8, 4.1], [0.32, 1.0, 0.75], null, 0.3));
}
function scapulaSDF() {
  const H = BONY.humHead, gc = add(H, mul(GLN, 3.35));
  const rim = [[7.55, 143.3, -9.6, 0.68], [8.6, 143.55, -8.85, 0.52], [10.0, 143.3, -7.75, 0.46], [11.3, 142.7, -6.7, 0.44], [12.2, 142.0, -5.85, 0.48], [12.9, 142.35, -4.95, 0.8], [13.8, 142.2, -4.1, 1.0], [14.2, 140.6, -3.9, 1.1], [14.15, 138.9, -4.3, 1.1], [13.75, 137.3, -5.1, 1.0], [12.85, 135.0, -6.8, 0.92], [11.6, 132.3, -8.9, 0.86], [10.4, 129.9, -10.7, 0.9], [9.5, 128.55, -11.75, 0.85], [8.6, 128.7, -12.05, 0.75], [7.75, 130.6, -12.15, 0.6], [7.25, 133.6, -12.15, 0.54], [7.0, 137.0, -12.0, 0.54], [6.95, 140.2, -11.5, 0.58], [7.1, 142.0, -10.6, 0.6]];
  const mid = [[10.9, 137.2, -9.45, 0.34], [9.7, 133.3, -11.2, 0.36], [12.3, 138.6, -7.0, 0.44], [10.3, 141.7, -8.2, 0.36], [9.0, 138.0, -11.0, 0.34], [11.4, 134.9, -8.9, 0.38], [12.6, 140.6, -5.9, 0.6], [9.4, 140.7, -9.9, 0.4]];
  const N = [0.68, 0.18, -0.71], vD = [-0.1, 0.98, 0.15], uD = cross(vD, N), blade = sheet([10.6, 137, -8.6], uD, vD, rim, mid, 0.28);
  // ость лопатки: свободный плавник от позвоночного края к акромиону
  const n2 = [-0.59, 0.585, 0.555], su = norm([6.5, 0.9, 6.0]), spine = sheet([11, 141.4, -8.2], su, cross(n2, su), [[7.0, 140.25, -11.6, 0.5], [9.2, 140.4, -10.0, 0.45], [11.3, 140.6, -7.9, 0.5], [13.0, 140.95, -5.9, 0.7], [13.7, 141.5, -5.6, 0.75], [14.3, 142.2, -5.7, 0.7], [14.9, 142.75, -5.3, 0.75], [15.7, 143.2, -5.0, 0.75], [15.9, 143.52, -5.3, 0.8], [14.6, 143.25, -6.05, 0.92], [13.0, 142.7, -7.5, 0.95], [11.3, 142.15, -9.7, 0.95], [9.4, 141.25, -11.0, 0.85], [7.7, 140.7, -11.75, 0.6]], [[12.4, 141.8, -7.3, 0.38], [10.2, 141.05, -9.7, 0.4]], 0.25);
  const acr = S([[15.3, 143.42, -5.6], [16.8, 143.85, -4.95], [17.7, 144.02, -3.95], [17.85, 144.05, -2.5], [17.4, 144.05, -1.2]], [[0.75, 0.46], [1.0, 0.42], [1.15, 0.38], [1.0, 0.35], [0.7, 0.32]], { n: [[-0.35, 0.93, 0], [-0.1, 1, 0], [0.12, 1, 0.1]], seg: 16, sq: 2.4 }, 0.8);
  const cor = S([[13.6, 141.8, -4.1], [13.3, 142.75, -3.0], [13.25, 143.05, -1.7], [13.55, 142.75, -0.4], [14.2, 141.95, 0.75]], [[1.0, 0.8], [0.8, 0.6], [0.72, 0.5], [0.66, 0.48], [0.5, 0.42]], { n: [[0.2, 0.5, 0.8], [0.1, 1, 0.3], [0.3, 0.8, 0.5]], seg: 16 }, 0.6);
  const t1 = norm(cross(GLN, [0, 1, 0])), up = cross(t1, GLN), oe = (c, r) => { const f = ellipsoid([0, 0, 0], r); return bnd((x, y, z) => { x -= c[0]; y -= c[1]; z -= c[2]; return f(x * t1[0] + y * t1[1] + z * t1[2], x * up[0] + y * up[1] + z * up[2], x * GLN[0] + y * GLN[1] + z * GLN[2]); }, c, Math.max(...r)); };
  const f = U(0.55, blade, spine, acr, cor, oe(add(gc, mul(up, -0.35)), [1.42, 1.65, 1.15]), oe(add(gc, mul(up, 0.95)), [1.02, 1.15, 1.1]), S([[13.9, 138.9, -4.5], [13.2, 136.8, -5.8], [12.2, 134.3, -7.6], [11.0, 131.6, -9.7]], [0.52, 0.46, 0.42, 0.36], {}, 0.5), E([14.0, 138.6, -4.4], [0.5, 0.8, 0.5], null, 0.7), E([17.4, 144.05, -1.25], [0.76, 0.31, 0.72], null, 0.25), E([15.4, 143.38, -5.45], [1.05, 0.44, 0.62], [0, 35, 18], 0.8), E([13.9, 142.35, -3.6], [0.4, 0.35, 0.4], null, 0.35));
  return { f: cut(0.12, f, bnd(Q(H, 2.74), H, 2.74, 0.12), E([11.95, 143.05, -5.6], [0.42, 0.6, 0.6], null, 0.3)), gc, t1, up, blade };
}

// ───────────────────────── плечевая кость (система кости: u — латерально, v — вперёд, t — дистально) ─────────────────────────
const HF = () => frame([17.3, 140.6, -2.1], BONY.elbow, [1, 0, 0]);
const TRO = table([[-3.2, 2.2], [-2.35, 0.95], [-2.05, 1.18], [-1.75, 1.34], [-1.3, 1.12], [-0.72, 0.86], [-0.15, 0.96], [0.22, 1.06], [0.52, 0.94], [0.85, 1.04], [1.5, 1.14], [2.05, 1.0], [2.4, 0.72], [2.8, 0.2]]);
/** Дистальный суставной вал плечевой кости: блок (катушка) и головка мыщелка. grow — отступ для ответных поверхностей. */
const spool = (u, v, t, g = 0) => { const tc = 31.05 + 0.08 * u, vc = 0.3 + 0.16 * smooth(0.4, 1.2, u); return smax((Math.hypot(v - vc, t - tc) - TRO(u) - g) * 0.8, Math.abs(u + 0.02) - 2.32 - g, 0.2); };
function humerusSDF(fr) {
  const h = fr.lp(BONY.humHead);
  const shaft = loft(2, [
    [0.6, 0.55, 0.05, 1.85, 1.95, 1.85, 1.85, 2], [1.8, 0.6, 0.05, 1.85, 2.0, 1.85, 1.85, 2], [3.2, 0.55, 0, 1.6, 1.8, 1.6, 1.6, 2], [4.6, 0.4, 0, 1.36, 1.46, 1.34, 1.34, 2], [7, 0.25, 0, 1.18, 1.2, 1.16, 1.14, 2], [11, 0.1, 0, 1.12, 1.08, 1.08, 1.06, 2], [15, 0.05, 0, 1.08, 1.05, 1.02, 1.0, 2], [19, 0, 0, 1.0, 1.0, 0.95, 0.98, 2],
    [23, 0, 0.05, 1.1, 1.1, 0.88, 0.9, 2], [26, 0, 0.12, 1.45, 1.5, 0.8, 0.82, 2], [28, -0.05, 0.18, 1.95, 2.05, 0.78, 0.8, 2.1], [29.4, -0.1, 0.2, 2.35, 2.55, 0.8, 0.8, 2.2], [30.4, -0.05, 0.25, 2.3, 2.5, 0.8, 0.78, 2.3]], [
    [[9, 60, 0, 20], [11.5, 48, 0.16, 20], [14.2, 28, 0.36, 24], [16, 22, 0.2, 20], [18, 18, 0, 18]], [[10.5, -8, 0, 16], [13, 6, 0.14, 16], [15.5, 14, 0.12, 16], [17, 16, 0, 16]],
    [[4, 62, 0, 13], [6, 60, 0.12, 13], [10, 58, 0.05, 14], [12, 56, 0, 14]], [[3.5, 98, 0, 12], [5.5, 98, 0.1, 12], [8, 98, 0, 12]],
    [[17, 2, 0, 14], [22, 0, 0.14, 13], [28, -2, 0.24, 11], [30, -2, 0.1, 11]], [[19, 180, 0, 14], [24, 181, 0.12, 13], [28.5, 182, 0.16, 12], [30, 182, 0.05, 12]], [[17, 90, 0, 22], [22, 90, 0.12, 22], [27, 90, 0.05, 25], [29, 90, 0, 25]], [[12, 250, 0, 24], [15, 285, -0.08, 22], [18, 330, -0.08, 22], [21, 355, 0, 20]]], 0.6);
  const f = U(0.45, shaft, Q(h, 2.4, 0.2), E([1.62, 0.05, 0.75], [0.98, 1.35, 1.35], null, 0.6), E([1.55, 0.25, 0.1], [0.75, 1.0, 0.55], null, 0.4), E([1.6, -0.75, 0.75], [0.85, 0.75, 1.0], null, 0.45), E([0.4, 1.68, 1.45], [0.68, 0.72, 0.95], null, 0.45),
    S([[1.45, 1.45, 2.0], [1.05, 1.42, 4.0], [0.8, 1.1, 6.0]], [0.42, 0.32, 0.16], {}, 0.45), S([[0.25, 1.75, 2.0], [0.0, 1.45, 3.8], [-0.1, 1.15, 5.6]], [0.42, 0.3, 0.14], {}, 0.45),
    bnd((u, v, t) => spool(u, v, t), [0, 0.3, 31.05], 2.75, 0.22), S([[-1.7, -0.2, 28.7], [-2.75, -0.42, 29.35]], [[0.7, 0.42], [0.6, 0.42], [0.42, 0.34]], { n: [0, 1, 0] }, 0.55), E([-2.6, -0.42, 29.3], [0.6, 0.45, 0.72], [0, 18, 0], 0.5), E([2.05, 0.0, 29.75], [0.75, 0.58, 0.95], [0, -14, 0], 0.7));
  const g = cut(0.3, f, S([[1.2, 2.05, 0.7], [0.95, 1.9, 2.3], [0.55, 1.55, 4.6], [0.35, 1.45, 7.0]], [0.18, 0.34, 0.26, 0.14], {}, 0.5), E([-0.55, -1.02, 29.75], [1.12, 0.92, 0.98], null, 0.3), E([-0.72, 1.22, 29.55], [0.85, 0.66, 0.66], null, 0.3), E([1.45, 1.3, 29.5], [0.62, 0.45, 0.45], null, 0.3), S([[-2.3, -1.05, 28.9], [-2.15, -1.0, 30.2]], 0.28, {}, 0.25));
  return { f: g, h };
}

// ───────────────────────── предплечье ─────────────────────────
const RF = () => frame([28.2, 109.45, -2.2], [33.9, 86.0, -0.25], [1, 0, 0]), UF = () => frame([25.9, 110.85, -2.45], BONY.ulnHead, [1, 0, 0]);
function radiusSDF() {
  const f = loft(2, [
    [-0.52, 0, 0, 1.08, 1.08, 1.08, 1.08, 2], [-0.1, 0, 0, 1.14, 1.14, 1.14, 1.14, 2], [0.38, 0, 0, 1.1, 1.1, 1.1, 1.1, 2], [0.85, 0, 0, 0.78, 0.8, 0.78, 0.78, 2], [1.5, 0, 0, 0.64, 0.66, 0.64, 0.64, 2], [2.8, 0.02, 0, 0.64, 0.7, 0.66, 0.64, 2], [5, 0.18, 0, 0.62, 0.64, 0.6, 0.62, 2], [9, 0.55, -0.05, 0.62, 0.66, 0.55, 0.62, 2], [13, 0.68, -0.05, 0.64, 0.68, 0.55, 0.64, 2], [17, 0.52, 0, 0.7, 0.74, 0.58, 0.64, 2.1],
    [19.5, 0.3, 0.04, 0.88, 0.92, 0.63, 0.7, 2.2], [21.6, 0.1, 0.08, 1.24, 1.32, 0.78, 0.82, 2.4], [23.3, -0.05, 0.1, 1.68, 1.95, 1.0, 0.98, 2.6], [24.6, -0.05, 0.1, 1.8, 2.0, 1.02, 0.98, 2.6]], [
    [[3.5, 178, 0, 16], [6, 178, 0.2, 14], [12, 178, 0.26, 12], [18, 180, 0.2, 13], [21.5, 182, 0, 16]], [[3, 120, 0, 18], [5, 100, 0.1, 16], [9, 62, 0.12, 16], [13, 50, 0, 16]], [[19, 20, 0, 18], [21.5, 28, 0.14, 16], [23.6, 30, 0.05, 16]]], 0.3);
  return U(0.3, (u, v, t) => (t > 22 ? smax(f(u, v, t), (t - 24.3 - 0.3 * u) * 0.95, 0.2) : f(u, v, t)), E([-0.55, 0.32, 2.75], [0.42, 0.42, 0.95], null, 0.4), C([1.05, 0.1, 23.4], [1.7, 0.14, 24.95], 0.72, 0.32, 0.6), E([0.45, -0.78, 22.7], [0.3, 0.34, 1.0], null, 0.5));
}
function ulnaSDF(spoolW, radW, uf) {
  const f = loft(2, [
    [1.4, 0, -0.6, 0.95, 0.95, 0.95, 1.0, 2.2], [3, 0, -0.62, 0.82, 0.82, 0.8, 0.88, 2.2], [5, 0, -0.6, 0.7, 0.68, 0.7, 0.78, 2.1], [9, -0.05, -0.45, 0.6, 0.6, 0.58, 0.64, 2], [14, -0.1, -0.2, 0.55, 0.55, 0.52, 0.55, 2], [19, 0, 0, 0.47, 0.47, 0.46, 0.46, 2], [22, 0, 0, 0.5, 0.5, 0.48, 0.48, 2], [23.4, 0.05, 0, 0.68, 0.6, 0.62, 0.6, 2], [24.2, 0.06, 0, 0.82, 0.68, 0.76, 0.72, 2], [24.85, 0.06, 0, 0.8, 0.66, 0.74, 0.7, 2]], [
    [[3, 0, 0, 14], [6, 0, 0.18, 13], [12, 0, 0.26, 12], [18, 0, 0.16, 13], [22, 0, 0, 14]], [[2, 270, 0, 18], [5, 268, 0.2, 16], [12, 262, 0.2, 15], [19, 255, 0, 16]], [[2, 170, 0, 20], [5, 165, 0.12, 18], [14, 160, 0.08, 18], [18, 160, 0, 18]]], 0.5);
  const g = U(0.4, f, S([[0, -0.6, 5.6], [0, -0.78, 3.6], [0.0, -1.2, 1.5], [0.0, -1.75, -0.1], [0.02, -1.62, -1.0]], [[0.6, 0.66], [0.82, 0.88], [1.02, 0.95], [1.12, 0.82], [1.0, 0.66]], { n: [0, 1, 0], seg: 18 }, 0.5), E([0.02, -1.45, -1.1], [1.02, 1.0, 0.62], [14, 0, 0], 0.45), E([0, -0.75, -1.35], [0.7, 0.55, 0.34], [18, 0, 0], 0.35), S([[0, -0.3, 2.6], [0.0, 0.55, 1.95], [0.0, 1.25, 1.42]], [[1.0, 1.0], [1.0, 0.78], [0.72, 0.36]], { n: [0, 0.35, 1], seg: 8 }, 0.55), E([0.85, -0.35, 1.7], [0.5, 0.75, 0.6], null, 0.4), E([0.0, 0.35, 2.95], [0.42, 0.34, 0.75], [10, 0, 0], 0.35), C([-0.26, -0.28, 24.0], [-0.38, -0.36, 25.4], 0.42, 0.2, 0.35));
  return cut(0.1, g, bnd(spoolW, uf.lp(HF().w(0, 0.3, 31.05)), 3.2, 0.1), radW);
}

// ───────────────────────── кисть (система кисти: u — лучевая сторона, v — ладонная, t — дистально) ─────────────────────────
const WF = () => frame(BONY.wrist, BONY.mcp[2], [1, 0, 0]);
/** Наклонный суперэллипсоид с осями frame-подобного поворота (градусы XYZ). */
const pebble = (c, r, n, rot = [0, 0, 0]) => { const m = Math.min(...r), [ax, ay, az] = rot.map(q => q * R1), ca = Math.cos(ax), sa = Math.sin(ax), cb = Math.cos(ay), sb = Math.sin(ay), cc = Math.cos(az), sc = Math.sin(az); return bnd((x, y, z) => { x -= c[0]; y -= c[1]; z -= c[2]; let X = x * cc + y * sc, Y = -x * sc + y * cc, Z = z, q = X * cb - Z * sb; Z = X * sb + Z * cb; X = q; q = Y * ca + Z * sa; Z = -Y * sa + Z * ca; Y = q; const e = (Math.abs(X / r[0]) ** n + Math.abs(Y / r[1]) ** n + Math.abs(Z / r[2]) ** n) ** (1 / n); if (e < 1e-6) return -m; return (e - 1) * Math.sqrt(x * x + y * y + z * z) / e * (e > 1 ? 0.9 : 1); }, c, Math.hypot(...r) * 0.92); };
const MCB = [[2.72, 0.75, 3.24], [1.42, 0.0, 3.28], [0.22, -0.02, 3.36], [-0.78, 0.0, 3.28], [-1.72, 0.12, 3.14]];
const CARP = [['Ладьевидная кость кисти', 'Os scaphoideum'], ['Полулунная кость', 'Os lunatum'], ['Трёхгранная кость', 'Os triquetrum'], ['Гороховидная кость', 'Os pisiforme'], ['Кость-трапеция', 'Os trapezium'], ['Трапециевидная кость', 'Os trapezoideum'], ['Головчатая кость', 'Os capitatum'], ['Крючковидная кость', 'Os hamatum']];
function carpalsSDF(mcF) {
  const m = (f, c, r) => bnd(f, c, r);
  const raw = [m(U(0.3, pebble([1.08, 0.0, 1.3], [0.78, 0.78, 1.05], 2.6, [0, 36, 0]), E([1.72, 0.42, 2.0], [0.46, 0.5, 0.48])), [1.25, 0.15, 1.5], 1.6), pebble([-0.2, 0.02, 1.08], [0.82, 0.96, 0.86], 2.5, [0, -10, 0]), pebble([-1.5, -0.12, 1.62], [0.84, 0.78, 0.72], 2.6, [0, -32, 0]), pebble([-1.85, 0.98, 1.68], [0.44, 0.44, 0.6], 2.1),
    m(U(0.25, pebble([2.36, 0.42, 2.62], [0.86, 0.72, 0.8], 3, [0, 24, 0]), E([2.0, 1.0, 2.55], [0.2, 0.28, 0.55])), [2.35, 0.55, 2.55], 1.35), pebble([1.45, -0.12, 2.72], [0.68, 0.82, 0.8], 3.2, [0, 8, 0]), m(U(0.35, pebble([0.25, -0.02, 2.75], [0.72, 0.88, 0.95], 3.2), E([0.18, 0.05, 1.85], [0.66, 0.74, 0.68])), [0.25, 0, 2.4], 1.75), m(U(0.25, pebble([-1.02, -0.05, 2.62], [1.02, 0.78, 0.98], 2.8, [0, 14, 0]), S([[-1.15, 0.4, 2.8], [-1.2, 1.15, 2.85]], [[0.42, 0.26], [0.36, 0.22], [0.32, 0.22]], { n: [1, 0, 0] })), [-1.05, 0.25, 2.65], 1.6)];
  const P = pack(raw, 0.11, 0.07); return P.map(p => bnd(cut(0.08, p, ...mcF.filter(q => dist(q.c, p.c) < q.r + p.r)), p.c, p.r));
}
function buildArm(put, B) {
  const H = BONY.humHead, hf = HF(), rf = RF(), uf = UF(), wf = WF(), sc = scapulaSDF(), hu = humerusSDF(hf), clav = clavicleSDF(); Object.assign(B, { hf, rf, uf, wf, sc, hu, clav });
  put('clavicle', B.gClav = carve(clav, { box: [1.2, 141.5, -4.0, 17, 145.8, 5.8], cell: 0.185, ax: 0, str: [[1, 1], [3.5, 1], [6, 1.6], [10.5, 1.6], [13, 1.05], [18, 1]], rough: (x, y, z, nx, ny) => 0.7 * smooth(-0.3, -0.8, ny) * Math.max(smooth(12.2, 13.2, x), smooth(4.6, 3.6, x)) }));
  put('scapula', B.gScap = carve(sc.f, { box: [6.4, 128.0, -13.0, 19.9, 144.9, 1.5], cell: 0.2, lip: 0.92, ao: 2.0, art: (x, y, z) => smooth(2.95, 2.8, dist([x, y, z], H)), rough: (x, y, z) => 0.5 * smooth(2.0, 1.0, dist([x, y, z], [9.3, 129.3, -11.7])) }));
  const hd = hu.h; put('humerus', B.gHum = carve(hu.f, { box: [-3.5, -2.9, -2.8, 3.2, 2.9, 32.7], cell: 0.21, ax: 2, str: [[-3, 1], [3.5, 1], [7, 2], [23, 2], [27, 1.05], [33, 0.85]], fr: hf, art: (u, v, t) => Math.max(smooth(2.5, 2.42, dist([u, v, t], hd)) * smooth(0.35, 0.75, -((u - hd[0]) * 0.72 + (v - hd[1]) * 0.35 + (t - hd[2]) * 0.6)), t > 29.6 ? smooth(0.1, 0.03, Math.abs(spool(u, v, t))) * (u > 0.45 ? smooth(-0.4, 0.2, v) : 1) : 0), rough: (u, v, t) => 0.8 * smooth(2.2, 1.0, Math.hypot(t - 14, (u - 1.2) * 1.4, v - 0.6)) }));
  // лучевая и локтевая
  const spW = (x, y, z) => { const q = hf.l(x, y, z); return spool(q[0], q[1], q[2], 0.26); }, radHeadL = (() => { const c = uf.lp(rf.o), a = uf.lp(rf.w(0, 0, 1)), d = sub(a, c); return bnd((x, y, z) => { const p = [x - c[0], y - c[1], z - c[2]], t = dot(p, d), r = Math.hypot(p[0] - d[0] * t, p[1] - d[1] * t, p[2] - d[2] * t); return smax(r - 1.32, Math.abs(t) - 0.85, 0.2); }, c, 1.7, 0.12); })();
  const ulF = ulnaSDF((u, v, t) => { const p = uf.w(u, v, t); return spW(p[0], p[1], p[2]); }, radHeadL, uf); B.ulF = ulF;
  const mcFr = MCB.map((b, i) => { const o = wf.w(...b); return frame(o, BONY.mcp[i], i ? [1, 0, 0] : [0.62, 0.1, 0.75]); });
  const mcS = [{ b: [0.82, 0.78], w: [0.5, 0.42], h: [0.82, 0.66, 0.62], bow: 0.08 }, { b: [0.85, 0.82], w: [0.42, 0.45], h: [0.76, 0.74, 0.7], bow: 0.14 }, { b: [0.76, 0.85], w: [0.42, 0.46], h: [0.76, 0.75, 0.7], bow: 0.14 }, { b: [0.62, 0.7], w: [0.35, 0.4], h: [0.68, 0.7, 0.66], bow: 0.13 }, { b: [0.68, 0.62], w: [0.35, 0.38], h: [0.64, 0.64, 0.6], bow: 0.13 }];
  const mcBase = MCB.map((b, i) => { const fr = mcFr[i], d = norm(sub(wf.lp(fr.w(0, 0, 1)), b)); return pebble(add(b, mul(d, 0.6)), [mcS[i].b[0] * 1.02, mcS[i].b[1] * 1.02, 0.66], 3, [0, i ? Math.atan2(d[0], d[2]) / R1 : 20, 0]); });
  const radDist0 = radiusSDF(), carpRow = U(0.35, pebble([1.08, 0.0, 1.3], [0.78, 0.78, 1.05], 2.6, [0, 36, 0]), pebble([-0.2, 0.02, 1.08], [0.82, 0.96, 0.86], 2.5, [0, -10, 0])), rc = rf.lp(wf.w(0.5, 0, 1.2));
  const radF = cut(0.12, radDist0, bnd((u, v, t) => { const p = rf.w(u, v, t), q = wf.l(p[0], p[1], p[2]); return carpRow(q[0], q[1], q[2]) - 0.24; }, rc, 2.4, 0.12), bnd(Q([0, 0, -2.35], 2.0), [0, 0, -2.35], 2.0, 0.08), bnd(intoLocal((x, y, z) => { const q = uf.l(x, y, z); return smax(Math.hypot(q[0] - 0.05, q[1]) - 1.0, Math.abs(q[2] - 24.1) - 1.1, 0.15); }, rf), rf.lp(uf.w(0, 0, 24.1)), 1.6, 0.12)); B.radF = radF; B.wfRow = carpRow;
  put('radius', B.gRad = carve(radF, { box: [-2.0, -1.5, -0.8, 2.2, 1.5, 25.7], cell: 0.155, ax: 2, str: [[-1, 0.9], [2, 0.9], [5, 2], [18.5, 2], [21, 1], [26, 0.9]], fr: rf, q: 0.18, art: (u, v, t, nu, nv, nt) => (t < 1 ? smooth(0.6, 0.35, t) : smooth(0.55, 0.8, nt) * smooth(23.4, 23.8, t)) }));
  put('ulna', B.gUln = carve(ulF, { box: [-1.6, -2.9, -2.2, 1.7, 2.0, 26.0], cell: 0.155, ax: 2, str: [[-2.5, 0.95], [3, 0.95], [6, 2], [20, 2], [22.5, 0.95], [26, 0.9]], fr: uf, q: 0.18, art: (u, v, t) => (t < 3 ? smooth(0.12, 0.05, Math.abs((() => { const p = uf.w(u, v, t); return spW(p[0], p[1], p[2]); })())) : 0), rough: (u, v, t) => 0.6 * smooth(1.2, 0.6, dist([u, v, t], [0, -2.5, -0.8])) }));
  // запястье, пясть, фаланги
  const ROM = ['I', 'II', 'III', 'IV', 'V'], car = carpalsSDF(mcBase.map(f => grow(f, 0.05)));
  B.gCar = []; car.forEach((f, i) => { const c = f.c, R = f.r; put('carpals', B.gCar[i] = carve(f, { box: [c[0] - R, c[1] - R, c[2] - R, c[0] + R, c[1] + R, c[2] + R], cell: 0.127, fr: wf, ao: 0.8, q: 0.12, seed: i * 2 }), { part: CARP[i][0], partLat: CARP[i][1] }); });
  B.carp = car;
  BONY.mcp.forEach((mc, i) => {
    const fr = mcFr[i], L = fr.L - 0.1, s = { ...mcS[i], t0: -0.1, neg: car.filter(f => dist(wf.w(...f.c), fr.o) < f.r + 1.6).map(f => intoLocal(bnd((x, y, z) => { const q = wf.l(x, y, z); return f(q[0], q[1], q[2]) - 0.1; }, wf.w(...f.c), f.r + 0.1, 0.08), fr)) };
    const q = ray(L, s, 1); put('metacarpals', carve(q.f, { box: q.box, cell: 0.137, ax: 2, thin: 13, str: q.str, fr, ao: 0.8, q: 0.13, seed: i, art: (u, v, t) => smooth(L - 0.15, L + 0.15, t) }), { part: ROM[i] + ' пястная кость', partLat: 'Os metacarpale ' + ROM[i] });
    const T = BONY.tips[i], D = sub(T, mc), e = add(T, mul(norm(D), 0.3)), big = i === 0, up = [0, 0, big ? -0.1 : -0.24], frc = big ? [0, 0.54, 1] : [0, 0.475, 0.77, 1], J = frc.map((q2, k) => add(lerp3(mc, e, q2), k && k < frc.length - 1 ? mul(up, k === 1 ? 1 : 0.6) : [0, 0, 0])), k5 = i === 4 ? 0.84 : i === 1 || i === 3 ? 0.96 : 1;
    const sp = (big ? [{ b: [0.8, 0.62], w: [0.46, 0.36], h: [0.6, 0.42, 0.4], two: 1 }, { b: [0.72, 0.46], w: [0.42, 0.28], h: [0.52, 0.28, 0.52], tuft: 1 }] : [{ b: [0.76, 0.62], w: [0.46, 0.38], h: [0.56, 0.43, 0.4], two: 1 }, { b: [0.64, 0.5], w: [0.36, 0.3], h: [0.48, 0.34, 0.32], two: 1 }, { b: [0.5, 0.36], w: [0.3, 0.21], h: [0.4, 0.22, 0.42], tuft: 1 }]).map(o => ({ ...o, b: o.b.map(q2 => q2 * k5), w: o.w.map(q2 => q2 * k5), h: o.h.map(q2 => q2 * k5) }));
    const NM = big ? [['Проксимальная фаланга', 'Phalanx proximalis'], ['Дистальная фаланга', 'Phalanx distalis']] : [['Проксимальная фаланга', 'Phalanx proximalis'], ['Средняя фаланга', 'Phalanx media'], ['Дистальная фаланга', 'Phalanx distalis']], uh2 = big ? fr.U : [1, 0, 0];
    for (let k = 0; k < sp.length; k++) { const a = J[k], b2 = J[k + 1], f3 = frame(a, b2, uh2), r0 = k ? sp[k - 1].h[2] : mcS[i].h[2], off = k ? 0.08 : 0.1, st = r0 * 0.9 - off, Lk = dist(a, b2) - st - (k === sp.length - 1 ? 0 : 0.08), fz = frame(add(a, mul(f3.A, st)), b2, uh2), hw = k ? sp[k - 1].h[0] * 0.5 : 0, cup = k ? [-1, 1].map(m => [[m * hw, 0, -st - off], r0 + 0.1]) : [[[0, 0, -st - off], r0 + 0.12]];
      const q3 = ray(Lk, { ...sp[k], cup, bow: 0.1 }, 1); put('phalanges-hand', carve(q3.f, { box: q3.box, cell: k === 2 ? 0.1 : 0.12, ax: 2, thin: 13, str: q3.str, fr: fz, ao: 0.6, q: 0.11, cav: 0.7, seed: i + k * 5 }), { part: `${NM[k][0]}, ${ROM[i]} палец`, partLat: `${NM[k][1]} digiti ${ROM[i]}` }); }
  });
}

// ───────────────────────── суставы: хрящи, губы, мениски, связки ─────────────────────────
/** Губа сустава: замкнутая (или открытая) трубка эллиптического сечения; o.n(p) — направление первой полуоси. */
function tubeLite(pts, r, o = {}) {
  const cl = o.closed, M = o.seg ?? 56, P = spline(pts, M, cl), R = o.radial ?? 10, n = cl ? M : M + 1, pos = [], idx = [], uv = [], col = []; let L = 0;
  for (let i = 0; i < n; i++) { const a = P[cl ? (i + M - 1) % M : Math.max(0, i - 1)], b = P[cl ? (i + 1) % M : Math.min(M, i + 1)], t = norm(sub(b, a)), N = norm(sub(o.n(P[i]), mul(t, dot(o.n(P[i]), t)))), B = cross(t, N), k = cl ? 1 : Math.sqrt(clamp(Math.min(i, M - i) / 3)) * 0.92 + 0.08, w = (typeof r === 'function' ? r(i / M) : r); if (i) L += dist(P[i], P[i - 1]); for (let j = 0; j < R; j++) { const h = j / R * 2 * Math.PI, c = Math.cos(h), s = Math.sin(h); pos.push(...add(P[i], add(mul(N, c * w[0] * k), mul(B, s * w[1] * k)))); uv.push(j / R * 2, L); const q = 0.93 + 0.07 * c; col.push(q, q, q); } }
  const m = cl ? n : n - 1; for (let i = 0; i < m; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = i * R + (j + 1) % R, c = ((i + 1) % n) * R + j, d = ((i + 1) % n) * R + (j + 1) % R; idx.push(a, b, d, a, d, c); }
  if (!cl) for (const [r0, s] of [[0, 1], [n - 1, -1]]) { const c = pos.length / 3; pos.push(...P[r0 ? M : 0]); uv.push(0, 0); col.push(0.9, 0.9, 0.9); for (let j = 0; j < R; j++) { const a = r0 * R + j, b = r0 * R + (j + 1) % R; if (s > 0) idx.push(c, b, a); else idx.push(c, a, b); } }
  return closedGeo(pos, idx, uv, col);
}
/** Геометрия с нормалями и гарантированно наружной ориентацией. */
function closedGeo(pos, idx, uv, col) {
  let v = 0; for (let t = 0; t < idx.length; t += 3) { const [a, b, c] = [0, 1, 2].map(k => [pos[idx[t + k] * 3], pos[idx[t + k] * 3 + 1], pos[idx[t + k] * 3 + 2]]), o = [pos[0], pos[1], pos[2]]; v += dot(sub(a, o), cross(sub(b, o), sub(c, o))); }
  if (v < 0) for (let t = 0; t < idx.length; t += 3) { const q = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = q; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Мениск: полулуние c клиновидным сечением на плато. c — центр, rx/rz — наружные полуоси, a0→a1 — угол от переднего рога к заднему, w — ширина. */
function meniscus(c, rx, rz, a0, a1, w, h) {
  const M = 44, pos = [], idx = [], uv = [], col = [], prof = [[0, 0.02], [0.35, 0.16], [0.7, 0.52], [0.92, 0.9], [1.0, 0.72], [1.0, 0.28], [0.9, 0], [0.5, 0], [0.12, 0]], R = prof.length;
  for (let i = 0; i <= M; i++) { const t = i / M, a = mix(a0, a1, t) * R1, e = Math.min(t, 1 - t), k = smooth(0, 0.16, e) * 0.72 + 0.28, ww = w * (0.55 + 0.45 * smooth(0, 0.2, e)) * (1 + 0.18 * t), ox = c[0] + rx * Math.cos(a), oz = c[1] + rz * Math.sin(a), l = Math.hypot(Math.cos(a) / rx, Math.sin(a) / rz), nx = Math.cos(a) / rx / l, nz = Math.sin(a) / rz / l;
    prof.forEach(([r, y], j) => { const x = ox - nx * ww * (1 - r), z = oz - nz * ww * (1 - r); pos.push(x, Math.max(48.7, tibiaTop(x, z)) + 0.1 + y * h * k, z); uv.push(j * 0.12, t * 7); const s = mix(1.02, 0.86, y * r) * (0.96 + 0.05 * noise(t * 26, j * 0.4, 1)); col.push(s, s * 0.98, s * 0.93); }); }
  for (let i = 0; i < M; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = i * R + (j + 1) % R, p = a + R, q = b + R; idx.push(a, b, q, a, q, p); }
  for (const r0 of [0, M]) { const b = r0 * R; for (let j = 1; j < R - 1; j++) if (r0) idx.push(b, b + j, b + j + 1); else idx.push(b, b + j + 1, b + j); }
  return closedGeo(pos, idx, uv, col);
}
const LAB = { mat: 'cartilage', add: { color: '#D3D4C8' } };
function jointsLeg(put, B) {
  const { ff, foot: hf, fem, tib, fib, hip } = B, H = BONY.hip, W = ff.w, hipB = bnd(hip.f, [7, 95, -2], 15), femB = bnd(fem.f, [11, 72, 0], 24), onHip = U(0.05, hipB, femB), onKnee = U(0.05, femB, bnd(tib.f, [9, 28, 0], 23), bnd(fib.f, [12, 27, -2], 22)), lig = (id, ...a) => put(id, strap(...a), { mat: 'ligament' });
  // тазобедренный
  const nk = [0.742, -0.67, -0.05], fos = add(H, mul(fem.fd, 2.45));
  put('joint-hip', capOf(B.gFem, (x, y, z) => { const d = [x - H[0], y - H[1], z - H[2]], r = len(d); return r > 2.75 ? 0 : smooth(1.45, 1.0, dot(d, nk) + 0.12 * Math.sin(z * 2)) * smooth(0.55, 0.85, dist([x, y, z], fos)); }, 0.13), { mat: 'cartilage' });
  const nd = norm(sub([6.9, 88.7, 1.7], H)), fc = add(H, add(mul(ACN, -1.9), mul(nd, 1.35))), nc = add(H, mul(nd, 2.7));
  put('joint-hip', capOf(B.gHip, (x, y, z) => { const d = [x - H[0], y - H[1], z - H[2]], r = len(d); if (r > 3.0) return 0; return smooth(3.0, 2.78, r) * smooth(0.62, 0.3, dot(d, ACN)) * smooth(1.45, 1.8, dist([x, y, z], fc)) * smooth(1.3, 1.7, dist([x, y, z], nc)); }, 0.12), { mat: 'cartilage' });
  const a1 = norm(cross(ACN, [0, 1, 0])), a2 = cross(ACN, a1), rp = (a, r, h) => add(H, add(mul(ACN, h), add(mul(a1, r * Math.cos(a)), mul(a2, r * Math.sin(a))))), ring = Array.from({ length: 24 }, (_, i) => rp(i * 15 * R1, 2.86, 0.72 + 0.06 * Math.sin(i * 0.52)));
  put('joint-hip', tubeLite(ring, [0.17, 0.3], { closed: true, seg: 72, n: p => { const d = sub(p, H); return sub(d, mul(ACN, dot(d, ACN))); } }), LAB);
  const Lh = [[[[9.95, 94.7, 3.4], [10.9, 92.9, 2.9], [12.0, 90.6, 1.9], [13.0, 88.3, 0.9]], [0.55, 0.85, 1.4, 1.95], 0.15, { twin: 1, skew: 0.6, radial: 30, fan: 0.02 }], [[[6.7, 93.1, 3.2], [8.6, 90.4, 2.6], [11.3, 87.9, 0.6]], [0.85, 0.62, 0.6], 0.1, {}]];
  Lh.forEach(([p, w, t, q], i) => lig('joint-hip', p, w, t, [0.15, 0.1, 1], { on: onHip, seed: i + 1, radial: 18, ...q }));
  lig('joint-hip', [[7.4, 89.6, -4.3], [9.2, 90.4, -4.5], [11.0, 91.1, -3.6], [12.9, 91.8, -2.2]], [1.05, 0.9, 0.65, 0.45], 0.12, [0, 0.1, -1], { on: onHip, seed: 5, radial: 20 });
  lig('joint-hip', [add(H, mul(fem.fd, 2.4)), add(H, mul(norm(add(mul(fem.fd, 1), mul(nd, 0.8))), 2.62)), add(H, mul(nd, 2.72))], [0.18, 0.26, 0.42], 0.06, [-1, 0, 0], { seed: 6, radialFrom: H });
  // колено
  put('joint-knee', capOf(B.gFem, (x, y, z, nx) => (y < 55.2 ? condArt(x, y, z, nx) : 0), 0.15), { mat: 'cartilage' });
  put('joint-knee', capOf(B.gTib, (x, y, z, nx, ny) => (y < 48 ? 0 : smooth(0.4, 0.7, ny) * Math.max(smooth(1.05, 0.88, Math.hypot((x - 6.62) / 1.62, (z + 0.05) / 2.25)), smooth(1.05, 0.88, Math.hypot((x - 11.05) / 1.52, (z - 0.05) / 2.0)))), 0.13), { mat: 'cartilage' });
  put('joint-knee', capOf(B.gPat, B.pat.art, 0.15), { mat: 'cartilage' });
  const men = { mat: 'cartilage', add: { color: '#C9CFC6' } };
  put('joint-knee', meniscus([6.72, -0.05], 1.66, 2.36, 52, 308, 0.95, 0.62), { ...men, part: 'Медиальный мениск', partLat: 'Meniscus medialis' });
  put('joint-knee', meniscus([10.98, 0.02], 1.6, 1.9, 142, -142, 1.05, 0.6), { ...men, part: 'Латеральный мениск', partLat: 'Meniscus lateralis' });
  const kn = (part, partLat, ...a) => put('joint-knee', strap(...a), { mat: 'ligament', part, partLat });
  kn('Передняя крестообразная связка', 'Lig. cruciatum anterius', [[8.75, 49.15, 1.15], [9.15, 50.3, 0.2], [9.72, 51.9, -1.35]], [0.52, 0.36, 0.46], [0.24, 0.24, 0.18], [0.5, 0.3, 0.8], { seed: 11, radial: 16, on: onKnee });
  kn('Задняя крестообразная связка', 'Lig. cruciatum posterius', [[8.95, 48.05, -2.45], [8.75, 49.5, -1.9], [8.15, 51.2, -0.5], [7.95, 51.7, 0.1]], [0.52, 0.42, 0.42, 0.5], [0.2, 0.27, 0.24, 0.16], [-0.3, 0.4, -0.85], { seed: 12, radial: 16, on: onKnee });
  kn('Большеберцовая коллатеральная связка', 'Lig. collaterale tibiale', [[4.75, 52.6, -0.2], [4.85, 50.6, -0.05], [5.0, 48.4, 0.15], [6.0, 45.2, 0.7], [6.9, 42.2, 1.0]], [0.55, 0.72, 0.78, 0.62, 0.45], 0.1, [-1, 0, 0.1], { on: onKnee, seed: 13, radial: 18 });
  kn('Малоберцовая коллатеральная связка', 'Lig. collaterale fibulare', [[12.95, 52.4, -0.6], [13.4, 50.4, -0.85], [13.55, 48.4, -1.35], [13.35, 46.6, -1.75]], [0.3, 0.24, 0.24, 0.3], 0.17, [1, 0, 0], { on: onKnee, seed: 14 });
  kn('Связка надколенника', 'Lig. patellae', [[8.95, 51.4, 6.05], [8.97, 50.2, 5.8], [9.0, 49.2, 5.3], [9.15, 47.2, 4.75], [9.3, 45.0, 4.15], [9.32, 43.9, 3.8]], [1.3, 1.35, 1.2, 1.1, 1.05, 0.8], [0.05, 0.1, 0.2, 0.22, 0.18, 0.1], [0, 0.25, 1], { seed: 15, radial: 26, fan: 0.1, on: U(0.05, onKnee, bnd(B.pat, [8.9, 52, 5], 3)) });
  kn('Поперечная связка колена', 'Lig. transversum genus', [[7.7, 49.5, 2.35], [8.9, 49.45, 2.6], [10.0, 49.55, 1.75]], 0.14, 0.1, [0, 1, 0], { seed: 16, radial: 10, seg: 14 });
  // голеностоп
  const tw = p => W(...p), ftW = ff.world(U(0.05, hf.tal, hf.calc, ...B.mf.bones.slice(0, 1))), onAnk = U(0.05, bnd(tib.f, [8.6, 11, -2], 7), bnd(fib.f, [11.4, 9.5, -2.8], 6), bnd(ftW, W(0, 4.8, 0.5), 8));
  put('joint-ankle', capOf(B.gTal, (x, y, z) => { const q = ff.l(x, y, z); return smooth(0.14, 0.05, Math.abs(hf.dome(...q))) * smooth(6.0, 6.5, q[1]); }, 0.12), { mat: 'cartilage' });
  const talB = ff.world(hf.tal); put('joint-ankle', capOf(B.gTib, (x, y, z) => (y > 10.5 ? 0 : smooth(0.48, 0.38, talB(x, y, z))), 0.1), { mat: 'cartilage' }); put('joint-ankle', capOf(B.gFib, (x, y, z) => (y > 10 ? 0 : smooth(0.46, 0.36, talB(x, y, z))), 0.1), { mat: 'cartilage' });
  const an = (part, partLat, ...a) => put('joint-ankle', strap(...a), { mat: 'ligament', part, partLat }), oa = (s, r = 14) => ({ on: onAnk, seed: s, radial: r }), dl = ['Дельтовидная связка', 'Lig. collaterale mediale'];
  an(...dl, [[6.35, 7.7, -0.95], tw([-2.15, 6.2, 2.9]), tw([-2.25, 5.45, 4.1])], [0.34, 0.42, 0.5], 0.09, [-1, 0.2, 0.1], oa(21)); an(...dl, [[6.3, 7.3, -1.45], tw([-2.15, 5.6, 1.1]), tw([-1.85, 4.5, 1.35])], [0.4, 0.45, 0.5], 0.1, [-1, 0, 0], oa(22)); an(...dl, [[6.35, 7.4, -2.2], tw([-1.75, 6.2, -0.7]), tw([-1.35, 5.75, -1.2])], [0.35, 0.42, 0.45], 0.1, [-1, 0, -0.3], oa(23));
  an('Передняя таранно-малоберцовая связка', 'Lig. talofibulare anterius', [[11.75, 7.3, -2.05], tw([1.95, 6.75, 1.05]), tw([1.05, 6.55, 1.75])], [0.26, 0.3, 0.32], 0.08, [0.7, 0, 0.7], oa(24)); an('Пяточно-малоберцовая связка', 'Lig. calcaneofibulare', [[11.35, 6.75, -3.1], tw([2.1, 5.3, -1.3]), tw([1.85, 3.9, -1.9])], [0.24, 0.24, 0.32], 0.1, [1, 0, 0], oa(25)); an('Задняя таранно-малоберцовая связка', 'Lig. talofibulare posterius', [[11.1, 7.3, -3.9], tw([1.2, 6.5, -2.2]), tw([0.45, 5.95, -2.3])], [0.24, 0.26, 0.28], 0.09, [0, 0, -1], oa(26));
  an('Передняя межберцовая связка', 'Lig. tibiofibulare anterius', [[9.7, 10.2, -0.15], [10.6, 9.5, -0.9], [11.3, 8.8, -1.75]], [0.55, 0.48, 0.4], 0.09, [0.45, 0, 0.9], oa(27)); an('Задняя межберцовая связка', 'Lig. tibiofibulare posterius', [[9.6, 10.0, -3.75], [10.4, 9.4, -4.0], [11.2, 8.6, -4.0]], [0.55, 0.48, 0.4], 0.09, [0.1, 0, -1], oa(28));
  // крестцово-подвздошный
  const sacB = bnd(hip.sac, [3.8, 95.5, -6.5], 6.2), onSI = U(0.1, hipB, sacB, bnd(sweep([[0.6, 98, -7.7], [0.8, 95, -9.0], [0.7, 92, -9.8], [0.4, 90, -9.7]], [[2.2, 0.75], [2.3, 0.8], [1.7, 0.7], [1.0, 0.5]], { n: [0, 0.4, -1] }), [0.7, 94, -9], 6));
  put('joint-si', capOf(B.gHip, (x, y, z, nx) => (nx < -0.3 ? smooth(0.5, 0.33, hip.sac(x, y, z)) : 0), 0.13), { mat: 'cartilage' });
  const si = (...a) => put('joint-si', strap(...a), { mat: 'ligament' });
  [[[5.3, 99.9, -9.4], [3.9, 98.7, -9.3], [2.9, 97.6, -8.9]], [[4.8, 98.7, -10.0], [3.7, 97.3, -9.9], [2.6, 96.2, -9.7]], [[4.4, 97.7, -10.1], [3.5, 96.0, -10.2], [2.4, 94.7, -10.2]], [[4.5, 96.8, -9.6], [3.7, 94.8, -10.0], [2.3, 92.8, -10.4]]].forEach((p, i) => si(p, [0.5, 0.52, 0.55], 0.14, [0.1, 0.35, -1], { on: onSI, seed: 31 + i, radial: 16 }));
  put('joint-si', strap([[3.4, 93.8, -10.0], [4.2, 90.6, -8.9], [5.1, 87.2, -7.0], [6.1, 84.6, -5.3]], [1.5, 0.95, 0.62, 0.95], [0.12, 0.16, 0.2, 0.16], [0.25, 0.25, -0.93], { seed: 36, radial: 24, fan: 0.1 }), { mat: 'ligament', part: 'Крестцово-бугорная связка', partLat: 'Lig. sacrotuberale' });
  put('joint-si', strap([[1.7, 89.9, -8.7], [3.5, 89.2, -7.3], [5.45, 88.75, -5.55]], [1.15, 0.7, 0.3], [0.1, 0.13, 0.12], [0.45, 0.35, -0.8], { seed: 37, radial: 20, fan: 0.05 }), { mat: 'ligament', part: 'Крестцово-остистая связка', partLat: 'Lig. sacrospinale' });
  const L5 = VERT.L5; put('joint-si', strap([[L5.tw - 0.05, L5.c[1] + 1.2, -5.5], [6.4, 102.6, -5.6], [8.35, 103.3, -5.85]], [0.24, 0.4, 0.62], 0.12, [0, 0.3, 0.95], { seed: 38, on: hipB }), { mat: 'ligament', part: 'Подвздошно-поясничная связка', partLat: 'Lig. iliolumbale' });
}
function symphysisGeom(hip) {
  const d0 = E([0, 89.92, 4.72], [1.4, 1.98, 0.78], [22, 0, 0]), g = carve((x, y, z) => smax(d0(x, y, z) + 0.06 * Math.exp(-x * x * 40), Math.abs(x) - 0.33, 0.06), { box: [-0.5, 87.7, 3.4, 0.5, 92.2, 6.2], cell: 0.115, ao: 0.6, q: 0.1 });
  return [g, strap([[-2.3, 92.15, 5.35], [-1.1, 92.0, 5.6], [0, 92.0, 5.62], [1.1, 92.0, 5.6], [2.3, 92.15, 5.35]], [0.3, 0.36, 0.38, 0.36, 0.3], 0.13, [0, 0.75, 0.6], { seed: 41, on: (x, y, z) => hip.f(Math.abs(x), y, z), fan: 0 }), strap([[-1.6, 87.0, 3.65], [-0.8, 87.7, 4.0], [0, 87.95, 4.15], [0.8, 87.7, 4.0], [1.6, 87.0, 3.65]], [0.3, 0.36, 0.4, 0.36, 0.3], 0.16, [0, -1, 0.35], { seed: 42, fan: 0 })];
}
function jointsArm(put, B) {
  const { hf, rf, uf, wf, sc, hu, ulF, radF } = B, H = BONY.humHead, hd = hu.h, humW = bnd(hf.world(hu.f), hf.w(0, 0, 15), 19), scB = bnd(sc.f, [13, 137, -5], 13), onSh = U(0.05, scB, humW), P = (id, part, partLat, ...a) => put(id, strap(...a), { mat: 'ligament', part, partLat });
  put('joint-shoulder', capOf(B.gHum, (x, y, z) => { const [u, v, t] = hf.l(x, y, z); if (t > 4) return 0; return smooth(2.55, 2.45, dist([u, v, t], hd)) * smooth(0.0, 0.5, -((u - hd[0]) * 0.72 + (v - hd[1]) * 0.35 + (t - hd[2]) * 0.6)); }, 0.12), { mat: 'cartilage' });
  put('joint-shoulder', capOf(B.gScap, (x, y, z) => smooth(2.92, 2.8, dist([x, y, z], H)), 0.1), { mat: 'cartilage' });
  const ring = Array.from({ length: 20 }, (_, i) => { const a = i * 18 * R1, s = Math.sin(a), d = add(mul(GLN, 2.5), add(mul(sc.t1, Math.cos(a) * (1.22 - 0.24 * s - 0.1 * s * s)), mul(sc.up, s * 1.72 + 0.08))); return add(H, mul(norm(d), 2.66)); }), gd = add(H, mul(GLN, 2.6));
  put('joint-shoulder', tubeLite(ring, [0.2, 0.13], { closed: true, seg: 60, n: p => sub(p, gd) }), LAB);
  P('joint-shoulder', 'Клювовидно-акромиальная связка', 'Lig. coracoacromiale', [[13.75, 142.95, -0.25], [15.4, 143.75, -0.55], [17.2, 144.0, -1.0]], [0.75, 0.55, 0.42], 0.1, [-0.2, 1, 0.35], { on: onSh, seed: 51, radial: 18 });
  P('joint-shoulder', 'Клювовидно-ключичная связка', 'Lig. coracoclaviculare', [[13.15, 143.2, -2.5], [13.0, 143.9, -2.6], [12.92, 144.6, -2.7]], [0.3, 0.38, 0.5], 0.17, [0, 0, 1], { seed: 52 }); P('joint-shoulder', 'Клювовидно-ключичная связка', 'Lig. coracoclaviculare', [[13.35, 143.2, -1.3], [13.95, 143.9, -1.75], [14.5, 144.6, -2.15]], [0.42, 0.45, 0.5], 0.13, [0.7, -0.6, 0.2], { seed: 53 });
  P('joint-shoulder', 'Акромиально-ключичная связка', 'Lig. acromioclaviculare', [[15.7, 145.0, -2.25], [16.6, 144.95, -2.3], [17.5, 144.6, -2.4]], [0.75, 0.8, 0.75], 0.08, [0, 1, 0], { seed: 54, radial: 18, on: U(0.05, scB, bnd(B.clav, [9, 143.5, 1], 9)) });
  P('joint-shoulder', 'Клювовидно-плечевая связка', 'Lig. coracohumerale', [[14.0, 142.7, -0.3], [16.3, 142.75, -0.4], [18.5, 142.1, -0.6], [19.4, 141.3, -0.7]], [0.4, 0.5, 0.55, 0.45], 0.1, [0, 0.8, 0.6], { on: onSh, seed: 55, radial: 16 });
  P('joint-shoulder', 'Поперечная связка плеча', 'Lig. transversum humeri', [hf.w(0.15, 2.4, 1.7), hf.w(0.95, 2.35, 1.75), hf.w(1.75, 1.85, 1.7)], 0.36, 0.06, [0.3, 0, 1], { on: humW, seed: 56, seg: 12 });
  // локоть
  const hw = hf.w, onEl = U(0.05, humW, bnd(uf.world(ulF), uf.w(0, 0, 11), 15), bnd(rf.world(radF), rf.w(0, 0, 12), 15));
  put('joint-elbow', capOf(B.gHum, (x, y, z) => { const [u, v, t] = hf.l(x, y, z); return t < 29.5 ? 0 : smooth(0.1, 0.03, Math.abs(spool(u, v, t))) * (u > 0.45 ? smooth(-0.35, 0.15, v) : 1); }, 0.11), { mat: 'cartilage' });
  put('joint-elbow', capOf(B.gUln, (x, y, z) => { const [u, v, t] = hf.l(x, y, z); return t < 28.6 || t > 33.5 ? 0 : smooth(0.14, 0.06, Math.abs(spool(u, v, t, 0.26))); }, 0.1), { mat: 'cartilage' });
  put('joint-elbow', capOf(B.gRad, (x, y, z) => { const [u, v, t] = rf.l(x, y, z); return smooth(0.55, 0.3, t); }, 0.09), { mat: 'cartilage' });
  P('joint-elbow', 'Кольцевая связка лучевой кости', 'Lig. anulare radii', Array.from({ length: 13 }, (_, i) => { const a = (-148 + i * 296 / 12) * R1; return rf.w(1.2 * Math.cos(a), 1.2 * Math.sin(a), 0.3); }), 0.34, 0.09, [1, 0, 0], { seed: 61, seg: 40, fan: 0, ann: 1, radialFrom: rf.w(0, 0, 0.3) });
  P('joint-elbow', 'Локтевая коллатеральная связка', 'Lig. collaterale ulnare', [hw(-2.55, -0.1, 29.7), hw(-2.35, 0.35, 31.2), uf.w(-0.95, 0.85, 1.7)], [0.28, 0.32, 0.36], 0.09, [-1, 0, 0], { on: onEl, seed: 62 }); P('joint-elbow', 'Локтевая коллатеральная связка', 'Lig. collaterale ulnare', [hw(-2.6, -0.5, 29.6), hw(-2.3, -0.9, 30.6), uf.w(-1.0, -1.1, 0.4)], [0.3, 0.42, 0.5], 0.08, [-1, 0, -0.3], { on: onEl, seed: 63 });
  P('joint-elbow', 'Лучевая коллатеральная связка', 'Lig. collaterale radiale', [hw(2.55, 0.05, 29.9), hw(2.5, 0.25, 31.3), rf.w(1.25, 0.05, 0.45)], [0.3, 0.42, 0.5], 0.1, [1, 0, 0], { on: onEl, seed: 64 });
  // запястье
  const row = [0, 1, 2], cb = B.carp, onW = U(0.05, bnd(rf.world(radF), rf.w(0, 0, 22), 6), bnd(uf.world(ulF), uf.w(0, 0, 22), 6), bnd(wf.world(U(0.05, ...cb)), wf.w(0, 0, 2), 3.6));
  put('joint-wrist', capOf(B.gRad, (x, y, z, nx, ny, nz) => { const [, , t] = rf.l(x, y, z), a = nx * rf.A[0] + ny * rf.A[1] + nz * rf.A[2]; return t < 22.8 ? 0 : smooth(0.5, 0.78, a); }, 0.09), { mat: 'cartilage' });
  for (const i of row) { const c = wf.w(...cb[i].c); put('joint-wrist', capOf(B.gCar[i], (x, y, z, nx, ny, nz) => smooth(-0.2, -0.55, nx * wf.A[0] + ny * wf.A[1] + nz * wf.A[2]) * smooth(0.45, 0.2, dot(sub([x, y, z], c), wf.A) + 0.25 * Math.abs(dot(sub([x, y, z], c), wf.V))), 0.07), { mat: 'cartilage' }); }
  P('joint-wrist', 'Суставной диск', 'Discus articularis', [rf.w(-1.6, 0.1, 23.75), uf.w(0.45, 0.05, 25.02), uf.w(-0.45, -0.4, 25.12)], [0.7, 0.55, 0.25], 0.08, uf.A, { seed: 71, seg: 14, fan: 0.1 });
  const wl = (i, a, w, n) => P('joint-wrist', n > 0 ? 'Ладонная лучезапястная связка' : 'Тыльная лучезапястная связка', n > 0 ? 'Lig. radiocarpeum palmare' : 'Lig. radiocarpeum dorsale', a, w, 0.07, [0, 0, n], { on: onW, seed: 72 + i, radial: 14 });
  wl(0, [rf.w(1.2, 0.95, 23.9), wf.w(0.75, 0.95, 1.7), wf.w(0.25, 0.95, 2.6)], [0.38, 0.32, 0.34], 1); wl(1, [rf.w(0.35, 1.1, 23.7), wf.w(0.1, 1.05, 0.7), wf.w(-0.6, 1.0, 1.4)], [0.5, 0.42, 0.4], 1); wl(2, [uf.w(0.2, 0.75, 24.6), wf.w(-1.0, 0.95, 1.0), wf.w(-0.3, 1.0, 1.9)], [0.35, 0.34, 0.3], 1);
  wl(3, [rf.w(0.4, -0.95, 23.8), wf.w(-0.4, -1.0, 1.0), wf.w(-1.35, -0.95, 1.6)], [0.55, 0.42, 0.42], -1); wl(4, [rf.w(1.2, -0.85, 23.9), wf.w(1.0, -0.85, 1.5), wf.w(1.5, -0.85, 2.3)], [0.34, 0.3, 0.32], -1);
  P('joint-wrist', 'Лучевая коллатеральная связка запястья', 'Lig. collaterale carpi radiale', [rf.w(1.8, 0.15, 24.8), wf.w(2.1, 0.35, 1.75), wf.w(2.9, 0.45, 2.45)], 0.26, 0.08, [1, 0, 0.1], { on: onW, seed: 78 }); P('joint-wrist', 'Локтевая коллатеральная связка запястья', 'Lig. collaterale carpi ulnare', [uf.w(-0.42, -0.36, 25.2), wf.w(-2.25, 0.0, 1.5), wf.w(-2.0, 0.0, 2.6)], 0.24, 0.08, [-1, 0, 0], { on: onW, seed: 79 });
}

// ───────────────────────── сборка: нога ─────────────────────────
function buildLeg(put, B) {
  const ff = FF(), hf = hindfoot(), talW = bnd(ff.world(hf.tal), ff.w(...hf.tal.c), hf.tal.r), fem = femurSDF(), fib = fibulaSDF(talW), tib = tibiaSDF(talW, fib.f), H = BONY.hip;
  B.fem = fem; B.tib = tib; B.fib = fib; B.foot = hf; B.ff = ff; B.pat = patellaSDF();
  const headArt = (x, y, z) => smooth(2.75, 2.5, dist([x, y, z], H)) * smooth(1.5, 1.0, ((x - H[0]) * 0.742 - (y - H[1]) * 0.67)), fossa = add(H, mul(fem.fd, 2.4));
  put('femur', B.gFem = carve(fem.f, { box: [4.3, 49.4, -4.2, 16.1, 94.6, 4.2], cell: 0.25, lip: 1.05, str: [[48, 1], [55.5, 1], [60, 2.6], [81, 2.6], [86, 1.05], [95, 1]],
    art: (x, y, z, nx) => Math.max(headArt(x, y, z) * smooth(0.5, 0.8, dist([x, y, z], fossa)), y < 55.2 ? condArt(x, y, z, nx) : 0), rough: (x, y, z) => 0.9 * smooth(1.9, 0.9, dist([x, y, z], [15.0, 90.6, -0.9])) + (y > 60 && y < 86 ? 0.8 * smooth(0.1, -0.35, z - table2(y)) : 0) + 0.6 * smooth(1.0, 0.4, dist([x, y, z], fossa)) }));
  put('patella', B.gPat = carve(B.pat, { box: [6.4, 49.4, 3.2, 11.6, 54.3, 6.4], cell: 0.17, lip: 1.1, rough: (x, y, z, nx, ny, nz) => 0.7 * smooth(0.3, 0.8, nz), art: B.pat.art }));
  put('tibia', B.gTib = carve(tib.f, { box: [4.6, 6.6, -4.6, 13.0, 50.6, 4.4], cell: 0.225, str: [[6, 0.9], [11, 1], [15, 2.5], [36, 2.5], [42, 1.05], [51, 0.95]], art: (x, y, z, nx, ny) => (y > 47 ? smooth(0.55, 0.85, ny) * (1 - 0.8 * G2(x - 8.8, z, 0.95, 5)) : y < 10 ? tibLow(x, y, z, talW) : 0), rough: (x, y, z) => smooth(1.5, 0.7, dist([x, y, z], [9.3, 44.6, 3.6])) }));
  put('fibula', B.gFib = carve(fib.f, { box: [10.7, 6.0, -4.3, 13.9, 47.6, -0.5], cell: 0.17, str: [[6, 1], [11, 1.1], [15, 2.4], [40, 2.4], [44, 1.1], [48, 1]], art: (x, y, z) => (y < 10 ? tibLow(x, y, z, talW) : 0) }));
  // стопа
  const footPut = (id, f, box, cell, o = {}) => { const g = carve(f, { box, cell, fr: ff, ao: 1.1, ...o }); put(id, g, o); return g; };
  B.gTal = footPut('talus', hf.tal, [-2.7, 4.6, -2.6, 2.4, 8.7, 4.4], 0.15, { q: 0.16, art: (x, y, z) => Math.max(smooth(0.12, 0.02, Math.abs(hf.dome(x, y, z))) * smooth(6.0, 6.5, y), smooth(3.3, 3.7, z)) });
  B.gCalc = footPut('calcaneus', hf.calc, [-2.3, 0.9, -5.8, 3.4, 5.6, 3.7], 0.18, { q: 0.18, rough: (x, y, z) => smooth(-4.5, -5.1, z) });
  const mf = midfoot(hf), nm = [['Ладьевидная кость стопы', 'Os naviculare'], ['Медиальная клиновидная кость', 'Os cuneiforme mediale'], ['Промежуточная клиновидная кость', 'Os cuneiforme intermedium'], ['Латеральная клиновидная кость', 'Os cuneiforme laterale'], ['Кубовидная кость', 'Os cuboideum']], ROM = ['I', 'II', 'III', 'IV', 'V'];
  mf.bones.forEach((f, i) => { const R = f.r, c = f.c; footPut('tarsals', f, [c[0] - R, Math.max(1, c[1] - R), c[2] - R, c[0] + R, c[1] + R, c[2] + R], 0.155, { q: 0.15, part: nm[i][0], partLat: nm[i][1], seed: i * 3 }); });
  // плюсневые и пальцы: V = A×U смотрит к тылу, подошвенная сторона p = −1
  const mtS = [{ b: [0.78, 1.18], w: [0.52, 0.66], h: [0.92, 0.82, 0.8] }, { b: [0.66, 0.85], w: [0.33, 0.44], h: [0.46, 0.62, 0.62] }, { b: [0.64, 0.85], w: [0.32, 0.43], h: [0.46, 0.6, 0.6] }, { b: [0.64, 0.75], w: [0.32, 0.42], h: [0.46, 0.58, 0.58] }, { b: [0.75, 0.62], w: [0.38, 0.4], h: [0.48, 0.58, 0.58] }];
  const tarsalNear = mf.bones;
  MT.forEach(([b, h], i) => {
    const A = norm(sub(h, b)), L = dist(b, h) - 0.12, fr = frame(b, h, [1, 0, 0]), s = { ...mtS[i], bow: i ? 0.22 : 0.1, neg: tarsalNear.filter(t => dist(t.c, b) < 3.6).map(t => intoLocal(grow(bnd(t, t.c, t.r), 0.12), fr)) };
    s.t0 = -0.08; if (i === 4) { s.add = [C([0.3, -0.15, 0.6], [0.92, -0.42, -0.62], 0.66, 0.36, 0.4)]; }
    if (i === 0) s.neg.push(S([[0.0, -1.0, L - 0.55], [0.0, -1.0, L + 0.5]], 0.2, {}, 0.15), Q([0.42, -0.98, L + 0.05], 0.3, 0.15), Q([-0.42, -0.98, L + 0.05], 0.3, 0.15));
    const q = ray(L, s, -1); if (i === 4) { q.box[2] = -1.7; q.box[3] = 1.5; }
    const g = carve(q.f, { box: q.box, cell: i ? 0.145 : 0.16, ax: 2, thin: 13, str: q.str, fr: compose(ff, fr), ao: 0.8, q: 0.13, seed: i, art: (x, y, z) => smooth(L - 0.2, L + 0.15, z) }); put('metatarsals', g, { part: ROM[i] + ' плюсневая кость', partLat: 'Os metatarsale ' + ROM[i] });
    if (i === 0) for (const k of [-1, 1]) { const c = [k * 0.44, -1.12, L + 0.05], g2 = carve(E(c, [0.3, 0.24, 0.45]), { box: [c[0] - 0.4, c[1] - 0.35, c[2] - 0.55, c[0] + 0.4, c[1] + 0.35, c[2] + 0.55], cell: 0.13, fr: compose(ff, fr), ao: 0.6, q: 0.12 }); put('metatarsals', g2, { part: 'Сесамовидные кости', partLat: 'Ossa sesamoidea' }); }
    // фаланги
    const T = TOES[i], big = i === 0, D = sub(T, h), Lt = len(D), up = big ? [0, 0.1, 0] : [0, 0.13, 0], fr2 = big ? [0, 0.56, 1] : [0, 0.58, 0.8, 1], J = fr2.map((q2, k) => add(lerp3(h, T, q2), k && k < fr2.length - 1 ? mul(up, k === 1 ? 1 : 0.45) : [0, 0, 0]));
    const hr = mtS[i].h, sp = big ? [{ b: [0.82, 0.62], w: [0.48, 0.42], h: [0.66, 0.42, 0.42], two: 1 }, { b: [0.78, 0.46], w: [0.42, 0.3], h: [0.62, 0.36, 0.5], tuft: 1 }] : [{ b: [0.5, 0.48], w: [0.25, 0.27], h: [0.38, 0.32, 0.3], two: 1 }, { b: [0.42, 0.34], w: [0.3, 0.25], h: [0.37, 0.27, 0.26] }, { b: [0.38, 0.28], w: [0.24, 0.18], h: [0.32, 0.22, 0.32], tuft: 1 }];
    const NM = big ? [['Проксимальная фаланга', 'Phalanx proximalis'], ['Дистальная фаланга', 'Phalanx distalis']] : [['Проксимальная фаланга', 'Phalanx proximalis'], ['Средняя фаланга', 'Phalanx media'], ['Дистальная фаланга', 'Phalanx distalis']];
    for (let k = 0; k < sp.length; k++) { const a = J[k], e = J[k + 1], f3 = frame(a, e, [1, 0, 0]), r0 = k ? sp[k - 1].h[2] : hr[2], off = k ? 0.08 : 0.12, st = r0 * 0.9 - off, Lk = dist(a, e) - st - (k === sp.length - 1 ? 0 : 0.08), f4 = { ...f3, o: add(a, mul(f3.A, st)) }, fz = frame(f4.o, add(f4.o, f3.A), [1, 0, 0]), hw = k ? sp[k - 1].h[0] * 0.5 : 0, cup = k ? [-1, 1].map(m => [[m * hw, 0, -st - off], r0 + 0.1]) : [[[0, 0, -st - off], r0 + 0.12]];
      const q3 = ray(Lk, { ...sp[k], cup, bow: 0.05 }, -1); const g3 = carve(q3.f, { box: q3.box, cell: big ? 0.135 : 0.105, ax: 2, thin: 13, str: q3.str, fr: compose(ff, fz), ao: 0.6, q: 0.1, cav: 0.5, seed: i + k * 5 }); put('phalanges-foot', g3, { part: `${NM[k][0]}, ${ROM[i]} палец`, partLat: `${NM[k][1]} digiti ${ROM[i]}` }); }
  });
  B.mf = mf;
}
const table2 = table([[60, -0.05], [66, 0.0], [72, 0.05], [78, -0.3], [83, -1.1], [87, -1.9]]);   // передняя граница шероховатой линии по z
const condArt = (x, y, z, nx = 0) => { const a = Math.atan2(z - 0.3, 52.2 - y) / R1; return smooth(114, 96, a) * smooth(-135, -115, a) * (a < 28 ? smooth(0.95, 1.35, Math.abs(x - 8.75)) : 1) * smooth(4.7, 5.1, x) * smooth(13.05, 12.7, x) * smooth(0.86, 0.62, Math.abs(nx)) * smooth(54.4, 53.6, y); };
const tibLow = (x, y, z, talW) => smooth(0.5, 0.36, talW(x, y, z));

// Чуть более мелкая и спокойная фактура, чем пресет: рельеф костей уже вылеплен геометрией
const LOOK = { bone: { ts: 0.33, ta: 0.4, tb: 0.24, cap: '#C08C74' }, cartilage: { color: '#CFDADC', tb: 0.07 }, ligament: { color: '#E6DECB', ta: 0.42, tb: 0.42 } };
/** Костномозговой канал: замкнутая внутренняя поверхность (нормали внутрь канала) — на срезе видны компактное вещество и полость. */
function hollow(g, pts, r) {
  const M = 14, R = 8, P = spline(pts, M), rf = table(r.map((v, i) => [i / (r.length - 1), v])), pos = [], nor = [], col = [], idx = [], n0 = g.attributes.position.count;
  for (let i = 0; i <= M; i++) { const t = norm(sub(P[Math.min(M, i + 1)], P[Math.max(0, i - 1)])), a = norm(cross(t, [0.2, 0.1, 1])), b = cross(t, a), k = rf(i / M); for (let j = 0; j < R; j++) { const h = j / R * 2 * Math.PI, d = add(mul(a, Math.cos(h)), mul(b, Math.sin(h))); pos.push(...add(P[i], mul(d, k * (1 + 0.08 * noise(d[0] * 2, d[1] * 2 + i * 0.6, d[2] * 2))))); nor.push(-d[0], -d[1], -d[2]); col.push(0.74, 0.62, 0.48); } }
  for (let i = 0; i < M; i++) for (let j = 0; j < R; j++) { const a = n0 + i * R + j, b = n0 + i * R + (j + 1) % R; idx.push(a, a + R, b, b, a + R, b + R); }
  for (const [i, s] of [[0, 1], [M, -1]]) { const t = norm(sub(P[i ? M : 0], P[i ? M - 1 : 1])), c = n0 + pos.length / 3; pos.push(...add(P[i], mul(t, rf(i / M) * 0.6))); nor.push(-t[0], -t[1], -t[2]); col.push(0.74, 0.62, 0.48); for (let j = 0; j < R; j++) { const a = n0 + i * R + j, b = n0 + i * R + (j + 1) % R; if (s > 0) idx.push(c, a, b); else idx.push(c, b, a); } }
  const o = new THREE.BufferGeometry(), cat = (a, q) => { const v = new Float32Array(a.array.length + q.length); v.set(a.array); v.set(q, a.array.length); return new THREE.BufferAttribute(v, 3); }; o.setAttribute('position', cat(g.attributes.position, pos)); o.setAttribute('normal', cat(g.attributes.normal, nor)); o.setAttribute('color', cat(g.attributes.color, col)); o.setIndex([...g.index.array, ...idx]); return o;
}
/** Якорь подписи: точка передней поверхности, ближайшая к центру габаритов. */
function anchor(g) {
  if (!g) return null; const P = g.attributes.position.array, N = g.attributes.normal.array, b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i++) { const c = i % 3; if (P[i] < b[c]) b[c] = P[i]; if (P[i] > b[c + 3]) b[c + 3] = P[i]; }
  let best = 1e9, q = 0; for (let i = 0; i < P.length; i += 3) { const d = (P[i] - (b[0] + b[3]) / 2) ** 2 + (P[i + 1] - (b[1] + b[4]) / 2) ** 2 + 0.2 * (P[i + 2] - b[5]) ** 2 + (N[i + 2] < 0.25 ? 50 : 0); if (d < best) { best = d; q = i; } } return [P[q], P[q + 1], P[q + 2]];
}
export async function build(ctx) {
  const items = [], B = {};
  const put = (id, g, o = {}) => { items.push([id, g, { pin: anchor(g),  mat: o.mat || 'bone', part: o.part, partLat: o.partLat, ...(LOOK[o.mat || 'bone']), ...o.add }]); };
  await ctx.step('Кости руки'); buildArm(put, B);
  await ctx.step('Тазовая кость'); buildHip(put, B);
  await ctx.step('Кости ноги'); buildLeg(put, B);
  await ctx.step('Суставы и связки'); jointsArm(put, B); jointsLeg(put, B); symphysisGeom(B.hip).forEach((g, i) => ctx.add('symphysis', g, i ? { mat: 'ligament', ...LOOK.ligament } : { mat: 'cartilage', color: '#C9D3CE', pin: [0, 90.2, 5.6] }));
  const { hf, rf, uf } = B, canal = { femur: [[[12.9, 84, 0.0], [12.2, 78, 1.0], [11.45, 72, 1.35], [10.6, 66, 1.3], [9.85, 61, 1.05], [9.35, 58, 0.8]], [0.3, 0.66, 0.68, 0.72, 0.9, 0.45]], tibia: [[[8.45, 15, -1.3], [8.52, 20, -0.35], [8.65, 27, 0.5], [8.8, 34, 0.9], [8.92, 39, 0.95], [8.95, 42, 0.75]], [0.3, 0.55, 0.6, 0.7, 0.95, 0.5]],
    humerus: [[hf.w(0.4, 0, 4.4), hf.w(0.25, 0, 7), hf.w(0.1, 0, 11), hf.w(0.05, 0, 15), hf.w(0, 0, 19), hf.w(0, 0.05, 23)], [0.4, 0.62, 0.55, 0.5, 0.44, 0.25]], radius: [[rf.w(0.15, 0, 5), rf.w(0.55, -0.05, 9), rf.w(0.68, -0.05, 13), rf.w(0.52, 0, 17), rf.w(0.25, 0.05, 20)], [0.2, 0.28, 0.3, 0.32, 0.25]], ulna: [[uf.w(0, -0.6, 4), uf.w(-0.05, -0.45, 9), uf.w(-0.1, -0.2, 14), uf.w(0, 0, 19)], [0.25, 0.28, 0.25, 0.18]] };
  for (const q of items) if (canal[q[0]]) q[1] = hollow(q[1], ...canal[q[0]]);
  for (const [id, g, o] of items) if (g) { ctx.add(id, g, { side: 'L', ...o }); ctx.add(id, mirrorGeom(g), { side: 'R', ...o, pin: [-o.pin[0], o.pin[1], o.pin[2]] }); }
}
