// Осевой скелет: череп (кости, разделённые швами), нижняя челюсть, зубы, подъязычная кость, позвоночник, диски, крестец, копчик, рёбра, рёберные хрящи, грудина.
import { THREE, clamp, mix, smooth, add, sub, mul, dot, cross, len, norm, lerp3, dist, table, noise, spline, smax, ellipsoid, capsule, plate, box, merge, mirrorGeom, pathLength } from './kernel.js';
import { VERT, VNAMES, ribPath, cartPath, sternumZ, RIBS, thoraxTab, cranialCavity, breathe } from './landmarks.js';

// ═════════ быстрый скульптор: список операций с габаритами, отсечка по блокам сетки, неравномерный шаг, зеркальная симметрия, конусное AO
// операция: {f, k, s:+1 добавить | −1 вычесть, b:[x0,y0,z0,x1,y1,z1]}
const INF = [-1e3, -1e3, -1e3, 1e3, 1e3, 1e3];
const bb = (c, r) => [c[0] - r[0], c[1] - r[1], c[2] - r[2], c[0] + r[0], c[1] + r[1], c[2] + r[2]];
const withB = (f, b) => { f.bounds = b; return f; };
const ell = (c, r, rot) => { const m = Math.max(...r); return withB(ellipsoid(c, r, rot), bb(c, rot ? [m, m, m] : r)); };
const cap = (a, b, ra, rb = ra) => { const r = Math.max(ra, rb); return withB(capsule(a, b, ra, rb), [0, 1, 2].map(i => Math.min(a[i], b[i]) - r).concat([0, 1, 2].map(i => Math.max(a[i], b[i]) + r))); };
const bx = (c, h, r, rot) => { const m = Math.hypot(...h); return withB(box(c, h, r, rot), bb(c, rot ? [m, m, m] : h)); };
/** Протяжка эллиптического сечения (как sweep ядра), но с выбором ближних сегментов для блока сетки: f.sub(b) ⇒ ускоренная функция. */
function sw(pts, radii, o = {}) {
  const N = o.seg ?? Math.max(6, pts.length * 3), path = o.raw ? pts : spline(pts, N), M = path.length, sq = o.sq || 2;
  const ctl = v => { if (!Array.isArray(v) || (v.length === 2 && !Array.isArray(v[0]))) return () => v; const k = v.length - 1, w = v.map(q => (Array.isArray(q) ? q : [q, q])); return t => { const f = t * k, i = Math.min(k - 1, Math.floor(f)), u = f - i, s = u * u * (3 - 2 * u); return w[i].map((q, c) => mix(q, w[i + 1][c], s)); }; };
  const rf = ctl(radii), nf = o.n ? (Array.isArray(o.n[0]) ? t => { const k = o.n.length - 1, f = t * k, i = Math.min(k - 1, Math.floor(f)); return lerp3(o.n[i], o.n[i + 1], f - i); } : () => o.n) : null, D = new Float64Array(M * 16), mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; let R = 0, round = sq === 2, hint = nf ? null : [0.31, 0.5, 0.8];
  for (let i = 0; i < M; i++) { const p = path[i], t = norm(sub(path[Math.min(M - 1, i + 1)], path[Math.max(0, i - 1)])), r = rf(i / (M - 1)), a = Array.isArray(r) ? r[0] : r, b = Array.isArray(r) ? r[1] : r; let n = nf ? nf(i / (M - 1)) : hint; n = norm(sub(n, mul(t, dot(t, n)))); if (!nf) hint = n; const s = cross(t, n), q = path[Math.min(M - 1, i + 1)], d = sub(q, p); if (Math.abs(a - b) > 1e-6) round = false; R = Math.max(R, a, b); D.set([p[0], p[1], p[2], d[0], d[1], d[2], dot(d, d) || 1e-9, a, b, n[0], n[1], n[2], s[0], s[1], s[2], 0], i * 16); for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p[c]); mx[c] = Math.max(mx[c], p[c]); } }
  if (o.rd) { const S0 = [0]; for (let i = 1; i < M; i++) S0.push(S0[i - 1] + dist(path[i - 1], path[i])); for (let i = 0; i < M; i++) { const q = i * 16, a = D[q + 7], b = D[q + 8], m = Math.min(a, b), W = Math.max(a, b), e = Math.min(o.rd < 3 ? S0[M - 1] - S0[i] : 1e9, o.rd > 1 ? S0[i] : 1e9), l = W * 0.95; if (e < l) { const v = m * 0.8 + (W - m * 0.8) * Math.sqrt(1 - (1 - e / l) ** 2); D[q + 7] = a > b ? v : Math.min(a, v); D[q + 8] = a > b ? Math.min(b, v) : v; } } }
  const make = (lo, hi) => (x, y, z) => {
    let best = 1e18, bi = lo * 16, bh = 0; for (let i = lo * 16; i < hi * 16; i += 16) { const px = x - D[i], py = y - D[i + 1], pz = z - D[i + 2], dx = D[i + 3], dy = D[i + 4], dz = D[i + 5]; let h = (px * dx + py * dy + pz * dz) / D[i + 6]; h = h < 0 ? 0 : h > 1 ? 1 : h; const ex = px - dx * h, ey = py - dy * h, ez = pz - dz * h, d = ex * ex + ey * ey + ez * ez; if (d < best) { best = d; bi = i; bh = h; } }
    const j = bi + 16, a = D[bi + 7] + (D[j + 7] - D[bi + 7]) * bh, b = D[bi + 8] + (D[j + 8] - D[bi + 8]) * bh; if (round) return Math.sqrt(best) - a;
    const ex = x - D[bi] - D[bi + 3] * bh, ey = y - D[bi + 1] - D[bi + 4] * bh, ez = z - D[bi + 2] - D[bi + 5] * bh, L = (k => D[bi + k] + (D[j + k] - D[bi + k]) * bh), v = ex * L(9) + ey * L(10) + ez * L(11), u = ex * L(12) + ey * L(13) + ez * L(14), w2 = Math.max(0, best - u * u - v * v), m = a < b ? a : b;
    if (sq !== 2) { const e = (Math.abs(u / a) ** sq + Math.abs(v / b) ** sq) ** (1 / sq), l = Math.sqrt(best) || 1e-9, d = e < 1e-6 ? -m : (e - 1) * Math.min(l / e, 1e9); return Math.max(d, w2 > 0 ? Math.sqrt(w2) - m : -1e9); }
    const a2 = a * a, b2 = b * b, m2 = m * m, k0 = Math.sqrt(u * u / a2 + v * v / b2 + w2 / m2), k1 = Math.sqrt(u * u / (a2 * a2) + v * v / (b2 * b2) + w2 / (m2 * m2)); return k1 < 1e-9 ? -m : k0 * (k0 - 1) / k1;
  };
  const f = make(0, M - 1); f.path = path; f.bounds = [mn[0] - R, mn[1] - R, mn[2] - R, mx[0] + R, mx[1] + R, mx[2] + R];
  f.sub = (b, lim = 1e9) => { const cx = (b[0] + b[3]) / 2, cy = (b[1] + b[4]) / 2, cz = (b[2] + b[5]) / 2, rr = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]), ds = new Float64Array(M - 1); let m = 1e9; for (let s = 0; s < M - 1; s++) { const i = s * 16, px = cx - D[i], py = cy - D[i + 1], pz = cz - D[i + 2], h = clamp((px * D[i + 3] + py * D[i + 4] + pz * D[i + 5]) / D[i + 6]); ds[s] = Math.hypot(px - D[i + 3] * h, py - D[i + 4] * h, pz - D[i + 5] * h); if (ds[s] < m) m = ds[s]; } if (m - rr * 0.5 - R > lim) return null; let lo = 0, hi = M - 1; while (ds[lo] > m + rr) lo++; while (ds[hi - 1] > m + rr) hi--; return make(lo, hi); };
  return f;
}
/** Надстройка над sw: g(d,x,y,z) ⇒ расстояние; сохраняет ускорение по блокам. */
const over = (s, g, bnd) => { const mk = q => (x, y, z) => g(q(x, y, z), x, y, z), f = mk(s); f.bounds = bnd || s.bounds; f.sub = (b, lim) => { const q = s.sub(b, lim + 0.3); return q && mk(q); }; return f; };
const A = (k, f, b) => ({ f, k, s: 1, b: b || f.bounds || INF });
const S = (k, f, b) => ({ f, k, s: -1, b: b || f.bounds || INF });
const run = (L, x, y, z) => { let d = 1e3; for (let i = 0; i < L.length; i++) { const o = L[i], v = o.f(x, y, z), k = o.k; if (o.s > 0) { const h = k - Math.abs(d - v); d = (d < v ? d : v) - (h > 0 ? h * h / k * 0.25 : 0); } else { const w = -v, h = k - Math.abs(d - w); d = (d > w ? d : w) + (h > 0 ? h * h / k * 0.25 : 0); } } return d; };
const near = (ops, b, m) => ops.filter(o => { const q = o.b; if (q === INF) return true; const dx = Math.max(q[0] - b[3], b[0] - q[3], 0), dy = Math.max(q[1] - b[4], b[1] - q[4], 0), dz = Math.max(q[2] - b[5], b[2] - q[5], 0); return dx * dx + dy * dy + dz * dz < (o.k + m) ** 2; }).map(o => { if (!o.f.sub) return o; const f = o.f.sub(b, o.k + m); return f && { f, k: o.k, s: o.s }; }).filter(Boolean);
const axis = (lo, hi, h) => { const f = typeof h === 'function' ? h : () => h, o = [lo]; let p = lo; while (p < hi) { p += f(p); o.push(p); } return o; };
/** Конусная окклюзия по грубой сетке расстояний. */
function aoField(ops, b, h, sym, reach) {
  const x0 = sym ? 0 : b[0] - reach, y0 = b[1] - reach, z0 = b[2] - reach, nx = Math.ceil((b[3] + reach - x0) / h) + 2, ny = Math.ceil((b[4] + reach - y0) / h) + 2, nz = Math.ceil((b[5] + reach - z0) / h) + 2, G = new Float32Array(nx * ny * nz), B = 4;
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
    const L = near(ops, [x0 + i0 * h, y0 + j0 * h, z0 + k0 * h, x0 + (i0 + B) * h, y0 + (j0 + B) * h, z0 + (k0 + B) * h], reach * 0.8);
    for (let k = k0; k < Math.min(nz, k0 + B); k++) for (let j = j0; j < Math.min(ny, j0 + B); j++) for (let i = i0; i < Math.min(nx, i0 + B); i++) G[i + j * nx + k * nx * ny] = L.length ? run(L, x0 + i * h, y0 + j * h, z0 + k * h) : reach;
  }
  const S2 = nx * ny, at = (x, y, z) => {
    if (sym && x < 0) x = -x; x = (x - x0) / h; y = (y - y0) / h; z = (z - z0) / h; if (x < 0 || y < 0 || z < 0 || x >= nx - 1 || y >= ny - 1 || z >= nz - 1) return reach;
    const i = x | 0, j = y | 0, k = z | 0, u = x - i, v = y - j, w = z - k, q = i + j * nx + k * S2, a = G[q] + (G[q + 1] - G[q]) * u, c = G[q + nx] + (G[q + nx + 1] - G[q + nx]) * u, d = G[q + S2] + (G[q + S2 + 1] - G[q + S2]) * u, e = G[q + S2 + nx] + (G[q + S2 + nx + 1] - G[q + S2 + nx]) * u, f = a + (c - a) * v; return f + (d + (e - d) * v - f) * w;
  };
  const C6 = [0, 60, 120, 180, 240, 300].map(a => [Math.cos(a * Math.PI / 180) * 0.8, Math.sin(a * Math.PI / 180) * 0.8]), T = [0.14, 0.3, 0.57, 1].map(t => t * reach);
  return (x, y, z, n) => {
    const ax = Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], u = norm(cross(n, ax)), v = cross(n, u); let s = 0; x += n[0] * 0.06; y += n[1] * 0.06; z += n[2] * 0.06;
    for (let c = -1; c < 6; c++) { const p = c < 0 ? 0 : C6[c][0], q = c < 0 ? 0 : C6[c][1], w = c < 0 ? 1 : 0.6, dx = n[0] * w + u[0] * p + v[0] * q, dy = n[1] * w + u[1] * p + v[1] * q, dz = n[2] * w + u[2] * p + v[2] * q; let m = 1; for (const t of T) { const d = at(x + dx * t, y + dy * t, z + dz * t) / (t * 0.62); if (d < m) { m = d; if (m <= 0) { m = 0; break; } } } s += m * (c < 0 ? 1.4 : 0.93); }
    return s / 6.98;
  };
}
/**
 * carve(ops, o): o.b — габариты; o.h — шаг | o.axes [X,Y,Z] (при sym X — только положительная половина от 0); o.sym — зеркально (ops видят x≥0);
 * o.ao {reach,h,k}; o.cav — сила затемнения вогнутостей; o.bump(x,y,z); o.color(x,y,z,n,ao,curv)⇒rgb; o.xf {p,n} — перенос в мир; o.morph
 */
function carve(ops, o) {
  const sym = o.sym !== false, h0 = typeof o.h === 'number' ? o.h : 0.18, b = o.b, pd = 2.2 * h0;
  let X, Y, Z;
  if (o.axes) [X, Y, Z] = o.axes; else { X = sym ? axis(0, b[3] + pd, h0) : axis(b[0] - pd, b[3] + pd, h0); Y = axis(b[1] - pd, b[4] + pd, h0); Z = axis(b[2] - pd, b[5] + pd, h0); }
  const half = X.length - 1; if (sym) X = [...X.slice(1).reverse().map(v => -v), ...X];
  const nx = X.length, ny = Y.length, nz = Z.length, S1 = nx * ny, mid = sym ? half : 0, V = new Float32Array(nx * ny * nz).fill(1e3), BL = 6, lip = o.lip ?? 1.35, act = [];
  for (let k0 = 0; k0 < nz; k0 += BL) for (let j0 = 0; j0 < ny; j0 += BL) for (let i0 = mid; i0 < nx; i0 += BL) {
    const i1 = Math.min(nx, i0 + BL), j1 = Math.min(ny, j0 + BL), k1 = Math.min(nz, k0 + BL), B = [X[i0], Y[j0], Z[k0], X[Math.min(nx - 1, i1)], Y[Math.min(ny - 1, j1)], Z[Math.min(nz - 1, k1)]], L = near(ops, B, 0.42); if (!L.length) continue;
    const d = run(L, (B[0] + B[3]) / 2, (B[1] + B[4]) / 2, (B[2] + B[5]) / 2), R = Math.hypot(B[3] - B[0], B[4] - B[1], B[5] - B[2]) / 2;
    if (Math.abs(d) > R * lip + 0.05) { if (d < 0) for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) V.fill(-1e3, i0 + j * nx + k * S1, i1 + j * nx + k * S1); continue; }
    act.push([i0, j0, k0, L]);
    for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) V[i + j * nx + k * S1] = run(L, X[i], Y[j], Z[k]) || 1e-6;
  }
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { const r = j * nx + k * S1, e = k === 0 || k === nz - 1 || j === 0 || j === ny - 1; for (let i = mid; i < nx; i++) if ((e || i === nx - 1 || (!sym && i === 0)) && V[r + i] < 0) V[r + i] = 1e-3; if (sym) for (let i = 0; i < mid; i++) V[r + i] = V[r + nx - 1 - i]; }
  const id = new Int32Array(nx * ny * nz).fill(-1), pos = [], own = [], cells = [], co = [0, 1, nx, nx + 1, S1, S1 + 1, S1 + nx, S1 + nx + 1], eA = [0, 0, 0, 1, 1, 2, 2, 3, 4, 4, 5, 6], eB = [1, 2, 4, 3, 5, 3, 6, 7, 5, 6, 7, 7];
  for (let a = 0; a < act.length; a++) {
    const [i0, j0, k0] = act[a];
    for (let k = k0; k < Math.min(nz - 1, k0 + BL); k++) for (let j = j0; j < Math.min(ny - 1, j0 + BL); j++) for (let i = i0; i < Math.min(nx - 1, i0 + BL); i++) {
      const q = i + j * nx + k * S1; let m = 0; for (let c = 0; c < 8; c++) if (V[q + co[c]] < 0) m |= 1 << c; if (m === 0 || m === 255) continue;
      let sx = 0, sy = 0, sz = 0, n = 0; for (let e = 0; e < 12; e++) { const P = eA[e], Q = eB[e]; if (((m >> P) & 1) === ((m >> Q) & 1)) continue; const va = V[q + co[P]], vb = V[q + co[Q]], t = clamp(va / (va - vb), 0.03, 0.97), px = P & 1, py = (P >> 1) & 1, pz = P >> 2; sx += px + ((Q & 1) - px) * t; sy += py + (((Q >> 1) & 1) - py) * t; sz += pz + ((Q >> 2) - pz) * t; n++; }
      id[q] = own.length; own.push(a); cells.push(i, j, k); pos.push(X[i] + (X[i + 1] - X[i]) * sx / n, Y[j] + (Y[j + 1] - Y[j]) * sy / n, Z[k] + (Z[k + 1] - Z[k]) * sz / n);
    }
  }
  const N = own.length, M = sym ? 2 * N : N, idx = [], get = (i, j, k) => { if (sym && i < mid) { const v = id[nx - 2 - i + j * nx + k * S1]; return v < 0 ? -1 : v + N; } return id[i + j * nx + k * S1]; };
  const quad = (a, c, d, e, fl, mir) => { if (a < 0 || c < 0 || d < 0 || e < 0) return; if (fl) idx.push(a, d, c, a, e, d); else idx.push(a, c, d, a, d, e); if (mir) { const m = v => (v < N ? v + N : v - N); if (fl) idx.push(m(a), m(c), m(d), m(a), m(d), m(e)); else idx.push(m(a), m(d), m(c), m(a), m(e), m(d)); } };
  for (let c = 0; c < cells.length; c += 3) {
    const i = cells[c], j = cells[c + 1], k = cells[c + 2], q = i + j * nx + k * S1, v0 = V[q] < 0;
    if (j > 0 && k > 0 && v0 !== V[q + 1] < 0) quad(get(i, j, k), get(i, j - 1, k), get(i, j - 1, k - 1), get(i, j, k - 1), !v0, sym);
    if (i > 0 && k > 0 && v0 !== V[q + nx] < 0) quad(get(i, j, k), get(i, j, k - 1), get(i - 1, j, k - 1), get(i - 1, j, k), !v0, sym && i > mid);
    if (i > 0 && j > 0 && v0 !== V[q + S1] < 0) quad(get(i, j, k), get(i - 1, j, k), get(i - 1, j - 1, k), get(i, j - 1, k), !v0, sym && i > mid);
  }
  let P = new Float32Array(M * 3); P.set(pos); if (sym) for (let v = 0; v < N; v++) { P[(v + N) * 3] = -P[v * 3]; P[(v + N) * 3 + 1] = P[v * 3 + 1]; P[(v + N) * 3 + 2] = P[v * 3 + 2]; }
  let I = new Uint32Array(idx);
  for (let s = 0; s < (o.smooth ?? 1); s++) { const U = new Float32Array(M * 3), C = new Float32Array(M); for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], c = I[t + (e + 1) % 3]; for (let q = 0; q < 3; q++) { U[a * 3 + q] += P[c * 3 + q]; U[c * 3 + q] += P[a * 3 + q]; } C[a]++; C[c]++; } for (let v = 0; v < M; v++) for (let q = 0; q < 3; q++) P[v * 3 + q] = mix(P[v * 3 + q], U[v * 3 + q] / C[v], 0.55); }
  // прореживание плоских участков: склейка вершин в ячейках 2×2×2 (и 4×4×4 там, где разрешает o.l2) до точной проекции
  let used = null; const lev = new Uint8Array(N);
  if (o.dec !== 0) {
    const thr = o.dec ?? 0.982, gn = new Float32Array(N * 3), rep = new Int32Array(M), cl = 2.5 * h0, cv = q => clamp(V[q], -cl, cl); for (let v = 0; v < M; v++) rep[v] = v;
    for (let v = 0; v < N; v++) { const i = cells[v * 3], j = cells[v * 3 + 1], k = cells[v * 3 + 2], q = i + j * nx + k * S1, a = co.map(c => cv(q + c)), n = norm([(a[1] + a[3] + a[5] + a[7] - a[0] - a[2] - a[4] - a[6]) / (X[i + 1] - X[i]), (a[2] + a[3] + a[6] + a[7] - a[0] - a[1] - a[4] - a[5]) / (Y[j + 1] - Y[j]), (a[4] + a[5] + a[6] + a[7] - a[0] - a[1] - a[2] - a[3]) / (Z[k + 1] - Z[k])]); gn.set(n, v * 3); }
    let alive = Array.from({ length: N }, (_, v) => v); const cnt = new Uint16Array(N).fill(1);
    for (let L = 1; L <= (o.l2 ? 2 : 1); L++) {
      const mp = new Map(); for (const v of alive) { const k = ((cells[v * 3] - mid) >> L) + ((cells[v * 3 + 1] >> L) + (cells[v * 3 + 2] >> L) * 2048) * 2048, g = mp.get(k); if (g) g.push(v); else mp.set(k, [v]); }
      const next = []; for (const g of mp.values()) {
        if (g.length < 2) { next.push(...g); continue; } let ax = 0, ay = 0, az = 0, x = 0, y = 0, z = 0; for (const v of g) { ax += gn[v * 3]; ay += gn[v * 3 + 1]; az += gn[v * 3 + 2]; x += P[v * 3]; y += P[v * 3 + 1]; z += P[v * 3 + 2]; } const l = Math.hypot(ax, ay, az) || 1, c = g.length; ax /= l; ay /= l; az /= l; x /= c; y /= c; z /= c;
        let ok = L === 1 || o.l2(x, y, z), tol = h0 * (L === 1 ? 0.22 : 0.4); if (ok) for (const v of g) if (gn[v * 3] * ax + gn[v * 3 + 1] * ay + gn[v * 3 + 2] * az < thr || Math.abs((P[v * 3] - x) * ax + (P[v * 3 + 1] - y) * ay + (P[v * 3 + 2] - z) * az) > tol) { ok = false; break; }
        if (!ok) { next.push(...g); continue; } const r = g[0]; next.push(r); lev[r] = L; P[r * 3] = x; P[r * 3 + 1] = y; P[r * 3 + 2] = z; gn[r * 3] = ax; gn[r * 3 + 1] = ay; gn[r * 3 + 2] = az; for (let q = 1; q < c; q++) { rep[g[q]] = r; if (sym) rep[g[q] + N] = r + N; }
      } alive = next;
    }
    for (let v = 0; v < M; v++) { let r = rep[v]; while (rep[r] !== r) r = rep[r]; rep[v] = r; }
    const J = []; for (let t = 0; t < I.length; t += 3) { const a = rep[I[t]], b2 = rep[I[t + 1]], c = rep[I[t + 2]]; if (a !== b2 && b2 !== c && a !== c) J.push(a, b2, c); } I = new Uint32Array(J); used = new Uint8Array(N); for (const v of alive) used[v] = 1;
  }
  const Nn = new Float32Array(M * 3), Cc = new Float32Array(M * 3), ao = o.ao === false ? null : { reach: 2.4, h: 0.45, k: 0.85, ...o.ao }, fa = ao && aoField(o.aoOps || ops, b, ao.h, sym, ao.reach), e = o.e ?? h0 * 0.55, cav = o.cav ?? 0.5, tint = o.tint || [1, 1.13, 1.42];
  const sharp = [], ev = (L, x, y, z) => run(L, sym && x < 0 ? -x : x, y, z);
  for (let v = 0; v < N; v++) {
    if (used && !used[v]) continue;
    const L = act[own[v]][3]; let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], g, d0, sum;
    for (let it = 0; it < 2; it++) {
      const a = ev(L, x + e, y - e, z - e), c = ev(L, x - e, y - e, z + e), d = ev(L, x - e, y + e, z - e), f = ev(L, x + e, y + e, z + e); let gx = a - c - d + f, gy = -a - c + d + f, gz = -a + c - d + f; const l = Math.hypot(gx, gy, gz) || 1; g = [gx / l, gy / l, gz / l]; d0 = ev(L, x, y, z); sum = (a + c + d + f - 4 * d0) / (2 * e * e); if (it === 1) break;
      const st = clamp(d0 / Math.max(0.35, l / (4 * e)), -0.12, 0.12); x -= g[0] * st; y -= g[1] * st; z -= g[2] * st;
    }
    if (Math.abs(sum) > (o.sh ?? 0.5) / h0) sharp.push(v); let n = g; const wide = cav ? (() => { const E = 0.42; return (ev(L, x + E, y - E, z - E) + ev(L, x - E, y - E, z + E) + ev(L, x - E, y + E, z - E) + ev(L, x + E, y + E, z + E) - 4 * d0) / (2 * E * E); })() : 0;
    if (o.bump && lev[v] < 2) { const q = h0 * 0.35, lv = lev[v], b0 = o.bump(x, y, z, lv), px = (o.bump(x + q, y, z, lv) - b0) / q, py = (o.bump(x, y + q, z, lv) - b0) / q, pz = (o.bump(x, y, z + q, lv) - b0) / q, dn = px * n[0] + py * n[1] + pz * n[2]; n = norm([n[0] - px + dn * n[0], n[1] - py + dn * n[1], n[2] - pz + dn * n[2]]); }
    if (sym && x < 1e-4 && x > -1e-4) n = norm([0, n[1], n[2]]);
    const oc = ao ? 1 - ao.k * (1 - fa(x, y, z, g)) : 1, cu = clamp(1 + (sum * 0.028 + wide * 0.075) * cav, 0.45, 1.16), k = oc * cu, col = o.color ? o.color(x, y, z, g, oc, wide) : [1, 1, 1], w = o.xf ? o.xf.p([x, y, z]) : [x, y, z], wn = o.xf ? o.xf.n(n) : n, c = [col[0] * Math.pow(k, tint[0]), col[1] * Math.pow(k, tint[1]), col[2] * Math.pow(k, tint[2])];
    for (let q = 0; q < 3; q++) { P[v * 3 + q] = w[q]; Nn[v * 3 + q] = wn[q]; Cc[v * 3 + q] = c[q]; if (sym) { const r = (v + N) * 3 + q, sg = q ? 1 : -1; P[r] = w[q] * sg; Nn[r] = wn[q] * sg; Cc[r] = c[q]; } }
  }
  // острые кромки: лёгкая релаксация положения, чтобы сетка не давала «пилы»
  if (sharp.length && o.relax !== 0) { const fl = new Uint8Array(M); for (const v of sharp) { fl[v] = 1; if (sym) fl[v + N] = 1; } for (let s = 0; s < (o.relax ?? 2); s++) { const U = new Float32Array(M * 3), C = new Uint16Array(M); for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], c = I[t + (e + 1) % 3]; if (fl[a]) { U[a * 3] += P[c * 3]; U[a * 3 + 1] += P[c * 3 + 1]; U[a * 3 + 2] += P[c * 3 + 2]; C[a]++; } } for (let v = 0; v < M; v++) if (fl[v] && C[v]) for (let q = 0; q < 3; q++) P[v * 3 + q] = mix(P[v * 3 + q], U[v * 3 + q] / C[v], 0.5); } }
  const re = new Int32Array(M).fill(-1); let m = 0; for (let t = 0; t < I.length; t++) { if (re[I[t]] < 0) re[I[t]] = m++; I[t] = re[I[t]]; }
  const G = new THREE.BufferGeometry(), take = a => { const r = new Float32Array(m * 3); for (let v = 0; v < M; v++) if (re[v] >= 0) { r[re[v] * 3] = a[v * 3]; r[re[v] * 3 + 1] = a[v * 3 + 1]; r[re[v] * 3 + 2] = a[v * 3 + 2]; } return new THREE.BufferAttribute(r, 3); };
  G.setAttribute('position', take(P)); G.setAttribute('normal', take(Nn)); G.setAttribute('color', take(Cc)); G.setIndex(new THREE.BufferAttribute(m > 65535 ? I : new Uint16Array(I), 1));
  if (o.keep) { // выборка поля по сетке: >0 — точка в воздухе (нужно стенкам швов)
    const cell = (A, p) => { let lo = 0, hi = A.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (A[m] <= p) lo = m; else hi = m; } return [lo, clamp((p - A[lo]) / (A[hi] - A[lo]))]; };
    G.userData.field = (x, y, z) => { const [i, u] = cell(X, x), [j, v] = cell(Y, y), [k, w] = cell(Z, z), q = i + j * nx + k * S1, c = n => clamp(V[q + co[n]], -1, 1); return mix(mix(mix(c(0), c(1), u), mix(c(2), c(3), u), v), mix(mix(c(4), c(5), u), mix(c(6), c(7), u), v), w); };
  }
  if (o.morph) addMorph(G, o.morph); return G;
}
function addMorph(G, fn) { const P = G.attributes.position.array, m = new Float32Array(P.length); for (let v = 0; v < P.length; v += 3) m.set(fn(P[v], P[v + 1], P[v + 2]), v); G.morphAttributes.position = [new THREE.BufferAttribute(m, 3)]; G.morphTargetsRelative = true; return G; }

/** Лофт: rings — массив колец [[x,y,z]…] одинаковой длины; торцы закрываются веером. */
function loft(rings, o = {}) {
  const M = rings.length, R = rings[0].length, n = M * R + 2, P = new Float32Array(n * 3), Nn = new Float32Array(n * 3), C = new Float32Array(n * 3).fill(1), I = [];
  for (let i = 0; i < M; i++) for (let j = 0; j < R; j++) P.set(rings[i][j], (i * R + j) * 3);
  const cen = r => { const c = [0, 0, 0]; for (const p of r) for (let q = 0; q < 3; q++) c[q] += p[q] / R; return c; }; P.set(o.c0 || cen(rings[0]), M * R * 3); P.set(o.c1 || cen(rings[M - 1]), (M * R + 1) * 3);
  for (let i = 0; i < M - 1; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = i * R + (j + 1) % R, c = a + R, d = b + R; I.push(a, b, d, a, d, c); }
  for (let j = 0; j < R; j++) { I.push(M * R, (j + 1) % R, j); I.push(M * R + 1, (M - 1) * R + j, (M - 1) * R + (j + 1) % R); }
  if (o.flip) for (let t = 0; t < I.length; t += 3) { const q = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = q; }
  for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; for (const q of [a, b, c]) { Nn[q] += nx; Nn[q + 1] += ny; Nn[q + 2] += nz; } }
  for (let v = 0; v < n * 3; v += 3) { const l = Math.hypot(Nn[v], Nn[v + 1], Nn[v + 2]) || 1; Nn[v] /= l; Nn[v + 1] /= l; Nn[v + 2] /= l; }
  if (o.color) for (let i = 0; i < M; i++) for (let j = 0; j < R; j++) C.set(o.color(i, j), (i * R + j) * 3); if (o.color) { C.set(o.color(0, 0), M * R * 3); C.set(o.color(M - 1, 0), (M * R + 1) * 3); }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); G.setAttribute('color', new THREE.BufferAttribute(C, 3)); G.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1));
  if (o.morph) addMorph(G, o.morph); return G;
}
const gs = (d, s) => Math.exp(-d * d / (s * s)), G3 = (x, y, z, c, s) => Math.exp(-((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) / (s * s));

// ═════════ ЗУБНЫЕ ДУГИ
const ARCH_U = [[0, 7.42], [0.9, 7.24], [1.62, 6.74], [2.12, 6.06], [2.44, 5.32], [2.66, 4.55], [2.86, 3.6], [2.95, 2.65], [2.9, 1.9]], ARCH_L = [[0, 7.12], [0.72, 6.98], [1.4, 6.55], [1.94, 5.9], [2.3, 5.12], [2.56, 4.28], [2.76, 3.25], [2.9, 2.2], [2.95, 1.3]];
const TW_U = [0.86, 0.66, 0.77, 0.70, 0.68, 1.03, 0.97, 0.80], TW_L = [0.53, 0.58, 0.68, 0.70, 0.71, 1.11, 1.05, 0.96];
/** Расстановка зубов на дуге: центр, касательная (дистально), нормаль (вестибулярно). */
function dentalArch(pts, widths) {
  const p = spline(pts.map(q => [q[0], 0, q[1]]), 120), L = [0]; for (let i = 1; i < p.length; i++) L.push(L[i - 1] + dist(p[i - 1], p[i]));
  const at = s => { let i = 0; while (i < p.length - 2 && L[i + 1] < s) i++; const a = p[i], b = p[i + 1]; return [lerp3(a, b, (s - L[i]) / (L[i + 1] - L[i])), norm(sub(b, a))]; }; let s = 0;
  return widths.map((w, i) => { const [c, t] = at(s + w / 2); s += w; return { i, w, c, t, n: norm([-t[2], 0, t[0]]) }; });
}
/** Рельеф альвеолярных возвышений: угол вокруг (0, zc) ⇒ высота валика (и фестонов края). */
function rootRidges(teeth, zc, amp) {
  const T = teeth.map(t => ({ a: Math.atan2(t.c[0], t.c[2] - zc), w: t.w * 0.33 / Math.hypot(t.c[0], t.c[2] - zc), k: amp[t.i] })), N = 180, tab = new Float32Array(N + 1); for (let i = 0; i <= N; i++) { const a = i / N * 2.2; let s = 0; for (const t of T) s += t.k * (gs(a - t.a, t.w) + (a < 0.3 ? gs(a + t.a, t.w) : 0)); tab[i] = s; }
  return (x, z) => { const a = clamp(Math.atan2(x, z - zc) / 2.2) * N, i = Math.min(N - 1, a | 0); return tab[i] + (tab[i + 1] - tab[i]) * (a - i); };
}

// ═════════ ЧЕРЕП
const ORB = (() => { const a0 = [1.2, 164.85, 1.9], o = [3.04, 164.2, 7.0], a = norm(sub(o, a0)), L = dist(o, a0); let b = norm([a[2], 0, -a[0]]), c = cross(a, b); if (c[1] < 0) c = mul(c, -1); const r = -0.2, b2 = add(mul(b, Math.cos(r)), mul(c, Math.sin(r))), c2 = sub(mul(c, Math.cos(r)), mul(b, Math.sin(r))); return { a0, a, L, b: b2, c: c2 }; })();
const orbW = table([[0, [0.26, 0.24]], [0.2, [0.68, 0.56]], [0.45, [1.24, 1.06]], [0.7, [1.68, 1.46]], [0.86, [1.82, 1.6]], [1.0, [1.79, 1.52]], [1.25, [1.86, 1.55]]]);
/** Полость глазницы: четырёхгранная скруглённая пирамида от зрительного канала к входу. */
function orbit(x, y, z) {
  x -= ORB.a0[0]; y -= ORB.a0[1]; z -= ORB.a0[2]; const { a, b, c, L } = ORB, t = (x * a[0] + y * a[1] + z * a[2]), [W, H] = orbW(t / L), u = Math.abs(x * b[0] + y * b[1] + z * b[2]) / W, v = Math.abs(x * c[0] + y * c[1] + z * c[2]) / H, e = Math.cbrt(u * u * u + v * v * v); return smax((e - 1) * Math.min(W, H), -t - 0.1, 0.25);
}
const ORB_B = [0.6, 162, 1.4, 5.6, 166.6, 9.5];
const noseW = table([[159.62, 0.3], [159.75, 0.82], [160.1, 1.14], [160.6, 1.2], [161.2, 1.06], [161.8, 0.84], [162.4, 0.64], [163.2, 0.48], [164.3, 0.3]]), noseRoof = table([[2, 161.5], [2.9, 162.1], [4, 164.1], [6.6, 164.3], [7.15, 164.1], [7.45, 163.25], [7.8, 162.68], [8.3, 162.2], [9.2, 161.6]]);
/** Полость носа с грушевидным отверстием. */
const nasalCav = (x, y, z) => { const w = noseW(y) + 0.14 * smooth(6.9, 6.0, z); return smax(smax((x - w) * 0.86, (y - noseRoof(z)) * 0.8, 0.12), 159.62 - y, 0.25); };

function skullOps(uT) {
  const rU = rootRidges(uT, 2.2, [0.07, 0.05, 0.15, 0.08, 0.06, 0.05, 0.04, 0.03]), ops = [];
  // толщина свода и наружный рельеф
  const T = (x, y, z) => {
    const e = Math.hypot((z + 0.7) / 6.35, (y - 165.4) / 5.7), lat = smooth(3.0, 4.6, x), ins = smooth(1.02, 0.5, e) * lat; let t = 0.62 - 0.24 * ins - 0.03 * smooth(1.03, 0.92, e) * lat - lat * smooth(167.4, 165.6, y) * smooth(-2.6, -0.6, z) * (0.13 + 0.05 * smooth(1.8, 3.8, z));
    t += lat * smooth(163.4, 165.4, y) * (0.035 * gs(e - 1.0, 0.06) + 0.016 * gs(e - 0.87, 0.04));
    t += 0.2 * G3(x, y, z, [2.9, 170.3, 5.6], 2.0) + 0.22 * G3(x, y, z, [6.0, 171.0, -3.6], 2.4) + (0.42 * gs(y - 165.2, 1.45) + 0.12 * gs(y - 167.4, 1.6)) * smooth(-2.6, -5.5, z);
    if (z < -3) { const yl = 163.45 + 0.35 * gs(x - 1.8, 1.2) - 0.045 * x * x * smooth(2.5, 5.5, x), m = smooth(-3, -5, z) * smooth(6.4, 5.4, x); t += m * (0.065 * gs(y - yl, 0.42) - 0.03 * smooth(yl, yl - 1.4, y) + 0.04 * gs(y - yl + 1.75, 0.26) + 0.06 * gs(x, 0.24) * smooth(yl + 0.2, yl - 0.3, y)); }
    return y < 162 ? t - 0.12 * smooth(162, 161, y) : t;
  };
  ops.push(A(0.1, (x, y, z) => cranialCavity(x, y, z) - T(x, y, z), INF));
  const inset = (x, y, z) => 0.26 * smooth(3.4, 4.8, x) * smooth(168.6, 166.5, y) * smooth(-3.5, -1, z);
  const inner = (x, y, z) => cranialCavity(x, y, z) + inset(x, y, z); ops.push(S(0.12, inner, INF));
  // ── основание: затылочный бугор, скат, тело клиновидной, пирамиды, сосцевидный отросток
  ops.push(A(0.45, ell([0, 163.3, -9.35], [0.75, 0.42, 0.5])));
  ops.push(A(0.6, sw([[0, 160.7, 0.0], [0, 161.4, 0.42], [0, 162.6, 1.1]], [[1.0, 0.46], [1.15, 0.62], [1.3, 0.8]], { n: [0, -0.45, 1] })));
  ops.push(A(0.45, bx([0, 162.85, 2.1], [1.15, 1.2, 1.6], 0.5)));
  ops.push(A(0.25, sw([[1.15, 165.0, 2.35], [2.6, 165.35, 2.9], [4.6, 165.9, 3.9]], [[0.5, 0.16], [0.4, 0.13], [0.2, 0.1]], { n: [0, 1, 0] })));
  ops.push(A(0.12, sw([[0, 164.2, -0.02], [0, 164.75, 0.02]], [[0.75, 0.13], [0.62, 0.1], [0.5, 0.1]], { n: [0, 0, 1] })), S(0.3, ell([0, 164.45, 0.85], [0.75, 0.42, 0.6])));
  ops.push(A(0.5, sw([[1.35, 162.1, 0.5], [3.3, 162.35, -0.9], [5.3, 162.8, -2.2]], [[0.62, 0.95], [0.72, 1.05], [0.9, 1.05]], { n: [0, 1, 0] })));
  ops.push(A(0.5, sw([[1.7, 161.5, 0.5], [3.5, 161.35, -0.7], [5.0, 161.5, -1.4]], [[0.55, 0.5], [0.8, 0.55], [0.9, 0.6]], { n: [0, 1, 0] })));
  ops.push(A(0.5, ell([5.0, 162.5, -1.0], [1.0, 1.0, 2.0])));
  ops.push(A(0.35, sw([[5.25, 163.0, -3.1], [5.3, 161.5, -2.85], [5.2, 160.2, -2.5], [5.05, 159.55, -2.2]], [[1.35, 0.72], [1.15, 0.72], [0.78, 0.55], [0.35, 0.3]], { n: [1, 0, 0.1] })));
  ops.push(S(0.25, cap([4.55, 160.0, -3.6], [4.35, 160.6, -1.8], 0.22, 0.3)));
  ops.push(A(0.16, sw([[4.55, 161.4, -1.05], [4.3, 160.1, -0.65], [3.95, 158.9, 0.0]], [0.24, 0.2, 0.13])));
  // мыщелки затылочной кости и большое отверстие
  ops.push(A(0.3, sw([[1.15, 160.05, 0.0], [1.5, 159.85, -0.8], [1.85, 160.05, -1.7]], [[0.42, 0.36], [0.5, 0.4], [0.4, 0.36]], { n: [0.25, 1, 0] })));
  ops.push(S(0.22, (x, y, z) => Math.max((Math.hypot(x / 1.42, (z + 1.95) / 1.72) - 1) * 1.45, Math.abs(y - 160) - 1.9), [0, 158, -3.8, 1.5, 162, 0]));
  // ── лицо: надбровье, скуловой отросток лобной кости
  ops.push(A(0.7, ell([0, 165.75, 6.55], [1.7, 1.1, 1.38])));
  ops.push(A(0.55, sw([[0.4, 165.75, 7.35], [1.6, 166.2, 7.28], [3.0, 166.35, 6.78], [4.1, 165.95, 6.05], [4.75, 165.2, 5.5]], [[0.55, 0.5], [0.52, 0.52], [0.42, 0.48], [0.42, 0.42], [0.5, 0.3]], { n: [0.2, 0, 1] })));
  ops.push(A(0.55, sw([[0.55, 165.75, 7.55], [1.5, 166.35, 7.45], [2.6, 166.8, 7.0]], [[0.3, 0.36], [0.28, 0.32], [0.16, 0.16]], { n: [0, 0.2, 1] })));
  // оболочка глазницы: тонкие стенки (решётчатая, клиновидная, скуловая, крыша)
  ops.push(A(0.18, (x, y, z) => smax(orbit(x, y, z) - 0.26, z - 6.5, 0.2), ORB_B));
  // решётчатый лабиринт между глазницами
  ops.push(A(0.3, bx([0, 163.6, 5.0], [1.02, 1.25, 2.4], 0.3)));
  ops.push(A(0.2, sw([[0, 164.7, 6.4], [0, 165.4, 5.9], [0, 164.9, 4.6]], [[0.4, 0.1], [0.45, 0.1], [0.2, 0.08]], { n: [1, 0, 0] })));
  // верхняя челюсть
  ops.push(A(0.5, ell([2.15, 160.75, 4.75], [2.0, 1.95, 2.35], [0, 14, 0])));
  ops.push(A(0.4, sw([[1.6, 160.4, 6.75], [1.42, 161.9, 7.12], [1.06, 163.1, 7.42], [0.82, 164.7, 7.42]], [[0.7, 0.42], [0.54, 0.36], [0.42, 0.3], [0.36, 0.3]], { n: [0.35, 0, 1] })));
  ops.push(A(0.5, sw([[1.75, 161.45, 6.62], [2.7, 161.35, 6.4], [3.75, 161.45, 5.9]], [[0.75, 0.42], [0.8, 0.45], [0.7, 0.4]], { n: [0.35, 0, 1] })));
  ops.push(A(0.55, sw([[1.45, 162.55, 7.05], [2.5, 162.2, 6.95], [3.6, 162.25, 6.6], [4.5, 162.75, 6.0]], [[0.36, 0.3], [0.4, 0.34], [0.42, 0.36], [0.45, 0.3]], { n: [0.35, 0, 1] })));
  const alv = sw(ARCH_U.slice(0, 8).map(p => [p[0] * 0.985, 159.0, p[1] - 0.14]), [[1.42, 0.46], [1.42, 0.46], [1.42, 0.48], [1.4, 0.5], [1.35, 0.52], [1.3, 0.6], [1.25, 0.62], [1.1, 0.5]], { n: ARCH_U.slice(0, 8).map((p, i, a) => { const q = a[Math.min(7, i + 1)], r = a[Math.max(0, i - 1)]; return norm([-(q[1] - r[1]), 0, q[0] - r[0]]); }), seg: 60, sq: 2.5 });
  ops.push(A(0.6, sw([[0.75, 160.1, 6.75], [1.75, 160.3, 6.35], [2.75, 160.5, 5.5], [3.3, 160.4, 4.4]], [[1.2, 0.5], [1.3, 0.55], [1.2, 0.6], [1.0, 0.6]], { n: [[0.1, 0, 1], [0.35, 0, 1], [0.7, 0, 0.7], [1, 0, 0.3]] })));
  ops.push(A(0.55, over(alv, (d, x, y, z) => { const r = rU(x, z); return smax(d - r * smooth(157.8, 158.2, y) * smooth(161, 159.2, y), 157.86 - 0.9 * r - y, 0.12); })));
  for (const t of uT) if (t.i < 7) { const a = [0.2, 0.16, 0.34, 0.2, 0.16, 0.14, 0.12][t.i], h = [1.5, 1.2, 2.1, 1.4, 1.2, 1.0, 0.9][t.i], q = (o, y) => [t.c[0] + t.n[0] * o, y, t.c[2] + t.n[2] * o]; ops.push(A(0.3, sw([q(0.3, 157.95), q(0.34 + a * 0.3, 158.5), q(0.12, 157.9 + h)], [[t.w * 0.27, 0.18], [t.w * 0.29, 0.18], [0.12, 0.1]], { n: t.n, seg: 6 }))); }
  // скуловая кость и скуловая дуга
  ops.push(A(0.45, sw([[3.15, 158.9, 4.2], [3.6, 160.0, 4.75], [4.2, 161.1, 5.35]], [[0.42, 0.34], [0.55, 0.4], [0.7, 0.42]], { n: [0.6, 0, 0.8] })));
  ops.push(A(0.45, ell([4.38, 161.65, 5.62], [1.15, 1.08, 0.4], [0, 40, 0])));
  ops.push(A(0.3, sw([[4.62, 162.2, 5.85], [4.95, 163.4, 5.5], [4.98, 164.5, 5.3], [4.75, 165.4, 5.45]], [[0.62, 0.3], [0.46, 0.24], [0.4, 0.23], [0.5, 0.28]], { n: [0.82, 0, 0.57] })));
  ops.push(A(0.32, sw([[4.6, 161.6, 5.45], [5.5, 161.6, 4.6], [6.04, 161.62, 3.35], [6.28, 161.72, 2.1], [6.3, 161.95, 0.9], [6.12, 162.4, -0.3], [5.72, 162.8, -1.5]], [[0.82, 0.3], [0.56, 0.22], [0.42, 0.17], [0.34, 0.16], [0.34, 0.18], [0.36, 0.26], [0.32, 0.3]], { n: [[0.6, 0, 0.8], [0.85, 0, 0.5], [0.97, 0, 0.2], [1, 0, 0.05], [1, 0, 0], [1, 0.1, 0], [1, 0.2, -0.1]], seg: 24 })));
  ops.push(A(0.3, sw([[4.2, 161.95, 1.1], [5.3, 161.85, 1.05], [6.18, 161.9, 0.9]], [0.36, 0.34, 0.2])));
  // височная ямка: вдавление за наружным краем глазницы
  const guard = f => withB((x, y, z) => smax(f(x, y, z), 0.36 - Math.min(inner(x, y, z), orbit(x, y, z)), 0.1), f.bounds);
  ops.push(A(0.5, sw([[4.9, 166.4, 4.2], [4.75, 164.9, 4.15], [4.6, 163.5, 4.0]], [[0.7, 0.42], [0.7, 0.42], [0.6, 0.4]], { n: [1, 0, 0.35] })), S(0.2, guard(ell([5.05, 161.2, 3.0], [0.62, 1.9, 1.35]))));
  ops.push(S(0.7, ell([2.75, 159.95, 7.55], [0.8, 0.85, 0.72])));
  // носовые кости
  ops.push(A(0.22, sw([[0, 164.95, 7.28], [0, 164.1, 7.36], [0, 163.3, 7.6], [0, 162.6, 7.94]], [[0.74, 0.42], [0.58, 0.4], [0.68, 0.42], [0.92, 0.42]], { n: [0, 0.45, 1] })));
  ops.push(A(0.22, sw([[0, 164.5, 7.62], [0, 163.7, 7.72], [0, 163.0, 7.98], [0, 162.6, 8.2]], [[0.16, 0.1], [0.12, 0.1], [0.14, 0.1], [0.2, 0.1]], { n: [0, 0.45, 1] })));
  ops.push(A(0.16, sw([[0, 159.7, 6.9], [0, 159.84, 7.6], [0, 160.04, 8.25]], [0.3, 0.2, 0.06])));
  // крыловидные отростки
  ops.push(A(0.18, sw([[1.8, 162.3, 2.0], [2.05, 160.7, 1.75], [2.3, 159.2, 1.5]], [[0.62, 0.2], [0.64, 0.19], [0.42, 0.17]], { n: [1, 0, 0.45] })));
  ops.push(A(0.18, sw([[1.15, 162.2, 2.1], [1.2, 160.4, 1.95], [1.22, 159.1, 1.75], [1.4, 158.7, 1.45]], [[0.5, 0.2], [0.42, 0.18], [0.24, 0.17], [0.14, 0.13]], { n: [1, 0, 0.1] })));
  // ── вычитания
  const sinus = ell([2.5, 160.95, 4.65], [1.08, 1.42, 1.4], [0, 14, 0]);
  ops.push(S(0.1, orbit, ORB_B));
  ops.push(S(0.1, nasalCav, [0, 159.5, 1.2, 1.5, 164.4, 10]));
  // околоносовые пазухи — видны на срезе
  ops.push(S(0.08, ell([0.72, 166.15, 7.42], [0.62, 0.72, 0.27], [-8, 10, 0])), S(0.08, ell([0.66, 162.9, 2.15], [0.56, 0.82, 1.1])), S(0.1, withB((x, y, z) => smax(sinus(x, y, z), 0.24 - orbit(x, y, z), 0.15), sinus.bounds)));
  // твёрдое нёбо
  ops.push(A(0.25, (x, y, z) => { const v = Math.abs(y - (159.42 - 0.075 * x * x)) - 0.14, e = (Math.hypot(x / 2.6, Math.max(0, z - 4.2) / 3.1) - 1) * 2.6; return smax(smax(v, e, 0.1), 2.75 - 0.25 * gs(x, 0.25) + 0.12 * smooth(0.3, 1.4, x) - z, 0.12); }, [0, 158.6, 2.4, 2.8, 159.8, 7.4]));
  // перегородка и раковины
  const zf = table([[159.6, 7.5], [160.4, 6.3], [161.4, 5.9], [162.4, 6.9], [163.4, 7.6]]);
  ops.push(A(0.12, (x, y, z) => smax(smax(x - 0.075, z - zf(y), 0.08), Math.max(2.9 - z, 159.4 - y, y - 164.2), 0.08), [0, 159.4, 2.9, 0.1, 164.2, 7.7]));
  ops.push(A(0.1, sw([[0.98, 161.12, 6.75], [0.8, 161.08, 5.9], [0.76, 161.08, 4.6], [0.86, 161.12, 3.1]], [[0.26, 0.1], [0.42, 0.12], [0.46, 0.12], [0.26, 0.09]], { n: [-0.62, 1, 0] })), A(0.12, sw([[0.72, 160.85, 6.55], [0.5, 160.72, 5.9], [0.44, 160.7, 4.6], [0.64, 160.86, 3.2]], [0.1, 0.17, 0.18, 0.1])));
  ops.push(A(0.1, sw([[0.56, 162.6, 6.5], [0.5, 162.42, 5.6], [0.52, 162.36, 4.4], [0.62, 162.4, 3.2]], [[0.28, 0.1], [0.5, 0.12], [0.5, 0.12], [0.3, 0.1]], { n: [1, 0.5, 0] })), A(0.12, sw([[0.4, 162.3, 6.3], [0.34, 161.98, 5.6], [0.36, 161.92, 4.4], [0.5, 162.1, 3.4]], [0.08, 0.14, 0.15, 0.09])));
  // суставная ямка, слуховой проход, отверстия
  ops.push(S(0.18, ell([5.1, 161.85, -0.05], [1.05, 0.62, 0.62])));
  ops.push(S(0.1, cap([6.6, 162.05, -1.32], [3.9, 162.15, -0.95], 0.36, 0.26)));
  ops.push(S(0.1, cap([2.25, 160.0, -1.35], [2.3, 162.0, -1.15], 0.32)), S(0.1, cap([2.75, 160.4, -0.35], [2.6, 161.7, -0.2], 0.26)));
  ops.push(S(0.08, cap([2.35, 160.8, 1.35], [2.45, 163.0, 1.55], 0.2)), S(0.08, cap([3.0, 160.8, 0.75], [3.0, 163.0, 0.95], 0.11)), S(0.08, cap([1.55, 160.9, 0.85], [1.45, 162.0, 0.6], 0.2)));
  ops.push(S(0.07, cap([2.55, 161.35, 7.6], [2.75, 161.95, 6.0], 0.15)));
  ops.push(S(0.1, cap([2.05, 165.58, 6.6], [2.1, 165.72, 7.9], 0.09)));
  ops.push(S(0.12, sw([[1.12, 163.9, 7.15], [1.3, 163.1, 7.0], [1.45, 162.3, 6.6]], [0.16, 0.2, 0.18])));
  ops.push(S(0.08, cap([1.5, 164.8, 2.6], [1.05, 165.0, 1.1], 0.22)));
  ops.push(S(0.08, sw([[1.55, 164.15, 2.4], [2.1, 164.75, 2.9], [2.95, 165.2, 3.5]], [0.17, 0.13, 0.06])), S(0.08, sw([[1.85, 163.55, 2.7], [2.75, 162.95, 3.7], [3.7, 162.6, 4.8]], [0.17, 0.14, 0.1])));
  return ops;
}
const BUMPB = (x, y, z, l) => 0.018 * noise(x * 1.7, y * 1.7, z * 1.7) + (l ? 0 : 0.009 * noise(x * 4.3, y * 4.3, z * 4.3));
const boneCol = (x, y, z, g, oc) => { const n = 0.5 + 0.5 * noise(x * 0.45 + 3, y * 0.45, z * 0.45), m = 0.5 + 0.5 * noise(x * 1.5, y * 1.5 + 7, z * 1.5); return [0.88 - 0.026 * m, 0.867 - 0.031 * n - 0.026 * m, 0.845 - 0.079 * n - 0.035 * m]; }; // запас 12 % до 1.0: при упаковке цвет вершин обрезается по единице, а светлые гребни должны остаться

/** Классификатор костей черепа по швам. */
function skullZones() {
  const zc = table([[164.5, 3.9], [166.6, 3.45], [168.5, 2.95], [171, 2.1], [173.5, 1.35], [175, 0.95]]), ysq = table([[-6.2, 163.9], [-5.4, 163.95], [-4.0, 164.75], [-2.8, 166.2], [-1.2, 167.35], [0.4, 167.75], [1.8, 167.1], [2.8, 165.9]]), nb = table([[162, 0.86], [163, 0.66], [164, 0.52], [164.8, 0.6]]);
  const w1 = (x, y, z) => 0.3 * noise(x * 1.9, y * 1.9, z * 1.9) + 0.17 * noise(x * 4.4 + 9, y * 4.4, z * 4.4), w0 = (x, y, z) => 0.09 * noise(x * 2.3, y * 2.3, z * 2.3);
  return (rx, y, z) => {
    const x = Math.abs(rx), s = w0(x, y, z); let L = rx >= 0;
    if (z > 6.9 && y > 161.8 && y < 164.72 + 0.6 * s && x < nb(y) + 0.3 * s) return rx > 0.02 * Math.sin(y * 9) ? 'nasalL' : 'nasalR';
    const up = y > 163, W = up ? w1(x, y, z) : s;
    const yFr = 164.72 + 0.32 * smooth(3.9, 4.5, x) + (1.45 + 0.35 * (z - 3.6)) * smooth(5.0, 4.3, z) * smooth(3.4, 4.4, x) + 0.15 * smooth(1.2, 2, x);
    if (z > zc(y) + W && y > yFr + s) return 'frontal';
    // скуловая
    const zx = 3.2 + 0.52 * (162.45 - y), zt = 2.75 + 0.55 * (y - 161.9);
    if (y < yFr + s && y > 159.6 && x > zx + s && z > (x > 5.35 ? zt + s : 4.55 + s) && !(y > 163.2 && z < 4.6 + 0.26 * (y - 164.4) + 1.6 * s) && !(y > 162.3 && z < 4.4 + s)) return 'zygomatic' + (L ? 'L' : 'R');
    // верхняя челюсть (с нёбом, раковинами и сошником)
    if (z > 2.42 + s - 0.7 * smooth(160.4, 159.6, y) * smooth(2.3, 2.6, x) && y < 162.75 + s + 1.9 * smooth(5.8, 6.8, z) * smooth(2.2, 1.6, x) && (x < 4.4)) return 'maxilla';
    if (z > zc(y) + W && y > 163) return 'sphenoid';
    // клиновидная
    const zs = 1.0 + 0.45 * (Math.min(x, 3.8) - 1.3) + s;
    if (y < 166.3 + 0.45 * (z - 3.2) + s && !(x > 5.3 && y < 162.3) && z > (x < 1.3 && y > 163.2 ? -0.5 : x < 3.6 && y > 163.3 ? 0.7 : y < 161.5 && x < 3.4 ? 0.75 + s : x < 1.35 ? 0.95 + s : y > 163.3 || x > 4.6 ? Math.max(zs, 2.75 - 0.5 * Math.sin((y - 163.3) * 1.05) + 1.5 * s) : zs)) return 'sphenoid';
    const zo = -1.15 - (x > 2.4 ? 1.36 : 1.86) * (x - 2.4) + s;
    if (y < 171.3 - 1.31 * x + 1.5 * W + 0.12 * Math.sin(x * 11 + 2 * noise(y * 1.3, x, 4.4)) && z < 1.5 && z < zo) return 'occipital';
    if (x > 1.2 && y < ysq(z) + 0.8 * s && z < 3.4) return 'temporal' + (L ? 'L' : 'R');
    if (Math.abs(rx) < 1.2) L = rx > 0.55 * w1(3.3, y * 1.25, z * 1.25) + 0.1 * Math.sin(z * 9);
    return 'parietal' + (L ? 'L' : 'R');
  };
}
/**
 * Стенка кости по шву (диплоэ): граничные рёбра E собираются в петли, наружная и внутренняя петли соединяются мостиком и сшиваются «молнией» —
 * сначала самые короткие диагонали поперёк толщины. Каждая кость становится замкнутым телом, поэтому срез плоскостью заливается без дыр.
 */
function seamWall(P, N, E, C, field) {
  const nx = new Map(), loops = [], at = a => [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], nd = (a, b) => N[a * 3] * N[b * 3] + N[a * 3 + 1] * N[b * 3 + 1] + N[a * 3 + 2] * N[b * 3 + 2], D = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
  const air = (a, b) => { let m = 0; for (const t of [0.25, 0.5, 0.75]) m = Math.max(m, field(mix(P[a * 3], P[b * 3], t), mix(P[a * 3 + 1], P[b * 3 + 1], t), mix(P[a * 3 + 2], P[b * 3 + 2], t))); return m; };
  const thru = (a, b) => { const x = P[b * 3] - P[a * 3], y = P[b * 3 + 1] - P[a * 3 + 1], z = P[b * 3 + 2] - P[a * 3 + 2]; return Math.min(-(x * N[a * 3] + y * N[a * 3 + 1] + z * N[a * 3 + 2]), x * N[b * 3] + y * N[b * 3 + 1] + z * N[b * 3 + 2]); }; // >0: отрезок a–b идёт сквозь кость, а не через воздух
  for (let i = 0; i < E.length; i += 2) (nx.get(E[i]) || nx.set(E[i], []).get(E[i])).push(E[i + 1]);
  for (const [s, q] of nx) while (q.length) { const L = [s]; let v = q.pop(); while (v !== s && v !== undefined) { L.push(v); v = nx.get(v)?.pop(); } loops.push(L); }
  // мостики между петлями: ближайшие пары точек на противоположных поверхностях
  const own = new Map(), grid = new Map(), key = (x, y, z) => x + ',' + y + ',' + z, cl = v => at(v).map(q => Math.round(q / 0.8)); loops.forEach((L, i) => { for (const v of L) { own.set(v, i); const q = key(...cl(v)); (grid.get(q) || grid.set(q, []).get(q)).push(v); } });
  const pairs = []; loops.forEach((L, i) => { for (const v of L) { const [a, b, c] = cl(v); let d = 1.6, w = -1; for (let p = -2; p < 3; p++) for (let q = -2; q < 3; q++) for (let r = -2; r < 3; r++) for (const u of grid.get(key(a + p, b + q, c + r)) || []) { if (own.get(u) === i || nd(u, v) > -0.2) continue; const e = D(u, v); if (e < d && thru(u, v) > 0.35 * e && air(u, v) < 0.06) { d = e; w = u; } } if (w >= 0) pairs.push([d, v, w]); } });
  const up = loops.map((_, i) => i), find = i => { while (up[i] !== i) i = up[i]; return i; }; for (const [, v, w] of pairs.sort((a, b) => a[0] - b[0])) { const a = find(own.get(v)), b = find(own.get(w)); if (a === b) continue; const A = loops[a], B = loops[b], i = A.indexOf(v), j = B.indexOf(w); loops[a] = [...A.slice(0, i + 1), ...B.slice(j), ...B.slice(0, j + 1), ...A.slice(i)]; loops[b] = null; up[b] = a; }
  const T = [], id = new Map(), wv = v => { let q = id.get(v); if (q === undefined) { q = P.length / 3; id.set(v, q); const s = 0.8 + 0.2 * noise(P[v * 3] * 5, P[v * 3 + 1] * 5, P[v * 3 + 2] * 5); P.push(...at(v)); N.push(0, 0, 0); C.push(0.72 * s, 0.5 * s, 0.4 * s); } return q; };
  for (const L of loops) {
    if (!L || L.length < 3) continue; const n = L.length, pv = L.map((_, i) => (i + n - 1) % n), nt = L.map((_, i) => (i + 1) % n), ver = new Uint32Array(n), H = [], cost = i => { const a = L[pv[i]], b = L[nt[i]]; return a === b ? 0 : D(a, b) + (nd(a, b) > 0.2 ? 1.2 : 0) + (thru(a, b) < 0 ? 0.6 : 0) + 12 * Math.max(0, air(a, b) - 0.05); };
    const push = i => { const e = [cost(i), i, ++ver[i]]; let c = H.length; H.push(e); while (c) { const p = (c - 1) >> 1; if (H[p][0] <= e[0]) break; H[c] = H[p]; c = p; } H[c] = e; }, pop = () => { const r = H[0], e = H.pop(); if (H.length) { let c = 0; for (;;) { let q = 2 * c + 1; if (q >= H.length) break; if (q + 1 < H.length && H[q + 1][0] < H[q][0]) q++; if (H[q][0] >= e[0]) break; H[c] = H[q]; c = q; } H[c] = e; } return r; };
    for (let i = 0; i < n; i++) push(i); let left = n; while (left > 2 && H.length) { const [, i, w] = pop(); if (w !== ver[i]) continue; const a = pv[i], b = nt[i]; if (L[a] !== L[b] && L[a] !== L[i] && L[b] !== L[i]) T.push(wv(L[a]), wv(L[b]), wv(L[i])); ver[i] = 1e9; nt[a] = b; pv[b] = a; left--; push(a); push(b); }
  }
  for (let t = 0; t < T.length; t += 3) { const [a, b, c] = [T[t], T[t + 1], T[t + 2]], f = cross(sub(at(b), at(a)), sub(at(c), at(a))); for (const v of [a, b, c]) for (let q = 0; q < 3; q++) N[v * 3 + q] += f[q]; } for (const v of id.values()) { const m = norm([N[v * 3], N[v * 3 + 1], N[v * 3 + 2]]); N[v * 3] = m[0]; N[v * 3 + 1] = m[1]; N[v * 3 + 2] = m[2]; }
  return T;
}
/** Разрезает сетку по границам классов: сгущение у швов, точный разрез рёбер, стенки (диплоэ) по толщине кости. → {класс: геометрия} */
function cutZones(g, zone, o = {}) {
  let P = Array.from(g.attributes.position.array), N = Array.from(g.attributes.normal.array), C = Array.from(g.attributes.color.array), I = Array.from(g.index.array);
  const get = (a, v) => [a[v * 3], a[v * 3 + 1], a[v * 3 + 2]], midV = (a, b, t) => { const v = P.length / 3; const n = norm(lerp3(get(N, a), get(N, b), t)); P.push(...lerp3(get(P, a), get(P, b), t)); N.push(...n); C.push(...lerp3(get(C, a), get(C, b), t)); return v; };
  let K = []; for (let v = 0; v < P.length / 3; v++) K.push(zone(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]));
  // сгущение: рёбра треугольников, чьи окрестности разных классов
  for (let pass = 0; pass < (o.refine ?? 1); pass++) {
    const nv = P.length / 3, hot = new Uint8Array(nv); for (let t = 0; t < I.length; t += 3) if (K[I[t]] !== K[I[t + 1]] || K[I[t]] !== K[I[t + 2]]) hot[I[t]] = hot[I[t + 1]] = hot[I[t + 2]] = 1; const h1 = hot.slice(); for (let t = 0; t < I.length; t += 3) if (h1[I[t]] || h1[I[t + 1]] || h1[I[t + 2]]) hot[I[t]] = hot[I[t + 1]] = hot[I[t + 2]] = 1;
    const em = new Map(), sp = (a, b) => { if (!hot[a] || !hot[b] || (o.skip && o.skip(P[a * 3], P[a * 3 + 1], P[a * 3 + 2]) && o.skip(P[b * 3], P[b * 3 + 1], P[b * 3 + 2])) || (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2 < (o.edge ?? 0.17) ** 2) return -1; const k = a < b ? a * 4194304 + b : b * 4194304 + a; let v = em.get(k); if (v === undefined) { v = midV(a, b, 0.5); K.push(zone(...get(P, v))); em.set(k, v); } return v; }, J = [];
    for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2], x = sp(a, b), y = sp(b, c), z = sp(c, a), n = (x >= 0) + (y >= 0) + (z >= 0); if (n === 0) J.push(a, b, c); else if (n === 3) J.push(a, x, z, x, b, y, z, y, c, x, y, z); else if (n === 1) { if (x >= 0) J.push(a, x, c, x, b, c); else if (y >= 0) J.push(a, b, y, a, y, c); else J.push(a, b, z, z, b, c); } else if (x < 0) J.push(a, b, y, a, y, z, z, y, c); else if (y < 0) J.push(a, x, z, x, b, c, x, c, z); else J.push(x, b, y, a, x, y, a, y, c); }
    I = J;
  }
  // мелкие островки классов отдаём соседу, чтобы у отдельной кости не было летающих осколков
  if (o.minArea) for (let pass = 0; pass < 2; pass++) {
    const nv = P.length / 3, up = new Int32Array(nv).map((_, i) => i), find = a => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; }, area = new Float64Array(nv), nei = new Map();
    for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3]; if (K[a] === K[b]) { const x = find(a), y = find(b); if (x !== y) up[x] = y; } }
    for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [I[t], I[t + 1], I[t + 2]], ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2], s = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 6; for (const v of [a, b, c]) area[find(v)] += s; }
    for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3]; if (K[a] !== K[b]) for (const [p, q] of [[a, b], [b, a]]) { const r = find(p); if (area[r] < o.minArea) { let m = nei.get(r); if (!m) nei.set(r, m = {}); m[K[q]] = (m[K[q]] || 0) + 1; } } }
    const to = new Map(); for (const [r, m] of nei) to.set(r, Object.entries(m).sort((x, y) => y[1] - x[1])[0][0]); if (!to.size) break; const K2 = K.slice(); for (let v = 0; v < nv; v++) { const k = to.get(find(v)); if (k) K2[v] = k; } K = K2;
  }
  // точный разрез
  const by = {}, cut = new Map(), seam = new Set(), out = (k, ...v) => { (by[k] ||= []).push(...v); };
  const cx = (a, b) => { const k = a < b ? a * 4194304 + b : b * 4194304 + a; let v = cut.get(k); if (v === undefined) { if (a > b) { const q = a; a = b; b = q; } let lo = 0, hi = 1; const pa = get(P, a), pb = get(P, b), ka = K[a]; for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (zone(...lerp3(pa, pb, m)) === ka) lo = m; else hi = m; } v = midV(a, b, clamp((lo + hi) / 2, 0.04, 0.96)); K.push(null); cut.set(k, v); seam.add(v); } return v; };
  const edges = {}; // граничные рёбра по классам
  const bd = (k, a, b) => { (edges[k] ||= []).push(a, b); };
  for (let t = 0; t < I.length; t += 3) {
    let a = I[t], b = I[t + 1], c = I[t + 2]; if (K[a] === K[b] && K[b] === K[c]) { out(K[a], a, b, c); continue; }
    if (K[a] !== K[b] && K[b] !== K[c] && K[a] !== K[c]) { const x = cx(a, b), y = cx(b, c), z = cx(c, a), m = midV(x, midV(y, z, 0.5), 0.5); K.push(null, null); seam.add(m); out(K[a], a, x, m, a, m, z); out(K[b], b, y, m, b, m, x); out(K[c], c, z, m, c, m, y); bd(K[a], x, m); bd(K[a], m, z); bd(K[b], y, m); bd(K[b], m, x); bd(K[c], z, m); bd(K[c], m, y); continue; }
    while (K[b] === K[a] || K[c] === K[a]) { const q = a; a = b; b = c; c = q; } // a — одиночка
    const x = cx(a, b), z = cx(c, a); out(K[a], a, x, z); out(K[b], x, b, c, x, c, z); bd(K[a], x, z); bd(K[b], z, x);
  }
  // тёмная линия шва
  const dk = o.dark ?? 0.42, touched = new Float32Array(P.length / 3).fill(1); for (const v of seam) touched[v] = dk;
  for (const v of seam) { const n = get(N, v); for (let q = 0; q < 3; q++) { P[v * 3 + q] -= n[q] * (o.groove ?? 0.02); C[v * 3 + q] *= dk * [1, 0.86, 0.7][q]; } }
  { const nb = new Set(), rg = o.halo ?? 0.8; for (const k in by) { const q = by[k]; for (let t = 0; t < q.length; t += 3) { const h = seam.has(q[t]) || seam.has(q[t + 1]) || seam.has(q[t + 2]); if (h) for (let e = 0; e < 3; e++) if (!seam.has(q[t + e])) nb.add(q[t + e]); } } for (const v of nb) { C[v * 3] *= rg; C[v * 3 + 1] *= rg * 0.96; C[v * 3 + 2] *= rg * 0.9; } }
  const res = {};
  for (const k in by) {
    const wall = seamWall(P, N, edges[k] || [], C, g.userData.field), all = by[k].concat(wall), re = new Map(), ix = all.map(v => { if (!re.has(v)) re.set(v, re.size); return re.get(v); }), take = a => { const r = new Float32Array(re.size * 3); for (const [v, i] of re) { r[i * 3] = a[v * 3]; r[i * 3 + 1] = a[v * 3 + 1]; r[i * 3 + 2] = a[v * 3 + 2]; } return new THREE.BufferAttribute(r, 3); };
    const G = new THREE.BufferGeometry(); G.setAttribute('position', take(P)); G.setAttribute('normal', take(N)); G.setAttribute('color', take(C)); G.setIndex(ix); res[k] = G;
  }
  return res;
}

// ═════════ НИЖНЯЯ ЧЕЛЮСТЬ
function mandibleOps(lT) {
  const rL = rootRidges(lT, 1.6, [0.05, 0.05, 0.12, 0.07, 0.05, 0.05, 0.03, 0.02]), ops = [];
  const lo = [[0, 152.75, 6.98], [1.05, 152.7, 6.75], [2.1, 153.05, 5.85], [2.95, 153.65, 4.55], [3.6, 154.25, 3.2], [4.1, 154.95, 1.95], [4.4, 155.6, 1.15]], up = [[0, 155.95, 6.98], [1.15, 155.98, 6.6], [2.05, 156.1, 5.6], [2.58, 156.25, 4.2], [2.95, 156.45, 2.7], [3.6, 156.75, 1.6], [4.4, 157.4, 0.8]];
  const mids = lo.map((p, i) => lerp3(p, up[i], 0.5)), hh = lo.map((p, i) => dist(p, up[i]) / 2), nr = mids.map((p, i) => { const t = sub(mids[Math.min(6, i + 1)], mids[Math.max(0, i - 1)]); let n = cross(sub(up[i], lo[i]), i ? t : [1, 0, 0]); return norm(n); });
  const body = sw(mids, hh.map((h, i) => [h, [0.5, 0.52, 0.52, 0.56, 0.58, 0.46, 0.3][i]]), { n: nr, seg: 72, sq: 3.4 });
  ops.push(A(0.3, over(body, (d, x, y, z) => { const r = rL(x, z); return smax(d - r * smooth(153.6, 154.8, y), y - (156.0 + 0.1 * (6.5 - z)) - 0.8 * r + 0.07, 0.12); })));
  for (const t of lT) if (t.i < 6) { const h = [1.0, 1.0, 1.6, 1.2, 1.0, 0.9][t.i], y1 = 155.85 + 0.1 * (6.5 - t.c[2]), q = (o, y) => [t.c[0] + t.n[0] * o, y, t.c[2] + t.n[2] * o]; ops.push(A(0.26, sw([q(0.28, y1), q(t.i === 2 ? 0.4 : 0.34, y1 - 0.5), q(0.16, y1 - h)], [[t.w * 0.26, 0.17], [t.w * 0.28, 0.17], [0.1, 0.08]], { n: t.n, seg: 6 }))); }
  // ветвь
  const poly = [[2.0, 154.95], [1.45, 155.0], [0.98, 155.3], [0.66, 155.9], [0.42, 156.7], [0.12, 158.0], [-0.18, 159.5], [-0.46, 161.2], [0.3, 161.3], [0.6, 160.5], [1.05, 159.95], [1.55, 160.0], [1.95, 160.7], [2.25, 161.45], [2.45, 161.6], [2.64, 161.15], [2.68, 159.8], [2.76, 158.4], [3.05, 157.2], [3.8, 156.1], [3.6, 154.25], [2.8, 154.6]];
  const ramX = (z, y) => 4.5 + 0.6 * smooth(155.2, 160.6, y) - smooth(0.6, 3.9, z) * mix(1.25, 0.42, smooth(155.5, 160.5, y));
  ops.push(A(0.4, withB(plate(poly, { o: [0, 0, 0], u: [0, 0, 1], v: [0, 1, 0] }, (u, v) => 0.62 - 0.26 * smooth(159.2, 160.6, v) * smooth(0.4, 1.2, u) + 0.1 * smooth(156.5, 155, v), { round: 0.26, bend: (u, v) => -ramX(u, v) }), [3.2, 153.6, -0.7, 5.8, 162, 4.2])));
  ops.push(A(0.3, sw([[4.87, 158.2, 0.26], [5.06, 160.2, 0.02], [5.1, 161.0, -0.06], [5.08, 161.6, -0.08]], [[0.36, 0.2], [0.42, 0.34], [0.52, 0.34], [0.72, 0.38]], { n: [0, 0, 1] })));
  ops.push(A(0.35, ell([5.08, 161.76, -0.05], [0.84, 0.44, 0.44], [0, 14, 4])));
  ops.push(S(0.25, ell([4.95, 161.3, 0.45], [0.5, 0.3, 0.22])));
  ops.push(A(0.55, sw([[4.52, 159.3, 2.5], [4.2, 157.7, 2.8], [3.72, 156.3, 3.55], [3.2, 155.2, 4.7]], [0.16, 0.2, 0.2, 0.05])));
  ops.push(A(0.45, ell([4.5, 155.75, 1.2], [0.34, 0.62, 0.66])));
  // подбородок
  ops.push(A(0.55, ell([0, 153.5, 7.05], [0.7, 0.7, 0.46])), A(0.45, ell([0.95, 153.0, 6.85], [0.42, 0.32, 0.38])));
  ops.push(S(0.6, ell([0, 154.35, 8.05], [1.8, 0.5, 0.6])));
  ops.push(A(0.2, sw([[0, 153.2, 6.45], [0, 153.7, 6.4]], [0.16, 0.12, 0.08])), S(0.4, ell([2.7, 153.9, 3.6], [0.42, 0.5, 1.5], [0, -32, 0])));
  ops.push(A(0.3, sw([[1.7, 153.6, 5.0], [2.55, 154.7, 3.6], [3.35, 156.0, 2.2]], [0.04, 0.12, 0.12])));
  ops.push(S(0.08, cap([3.6, 154.6, 6.0], [2.78, 154.32, 5.3], 0.16)), S(0.1, cap([3.7, 158.6, 1.3], [4.4, 157.7, 1.45], 0.2)));
  return ops;
}

// ═════════ ЗУБЫ — коронки разной формы. Локально: u — дистально, v — вестибулярно, w — к режущему краю (0 = шейка)
function toothSdf(i, w, up) {
  const hw = w / 2, kind = i < 2 ? 0 : i === 2 ? 1 : i < 5 ? 2 : 3, H = up ? [1.08, 0.95, 1.08, 0.86, 0.82, 0.74, 0.70, 0.62][i] : [0.92, 0.95, 1.1, 0.88, 0.82, 0.76, 0.72, 0.66][i];
  const bl = (up ? [0.36, 0.32, 0.42, 0.46, 0.46, 0.56, 0.55, 0.5] : [0.3, 0.31, 0.39, 0.39, 0.42, 0.52, 0.5, 0.46])[i], cv = [0.76, 0.78, 0.76, 0.78, 0.78, 0.84, 0.85, 0.86][i];
  const cusps = kind === 2 ? (up ? [[0, 0.24, 0.2, 0.05], [-0.02, -0.24, 0.15, 0.05]] : [[0, 0.17, 0.22, 0.05], [-0.04, -0.23, 0.06, 0.03]]) : kind === 3 ? (up ? [[-0.24, 0.27, 0.17, 0.035], [0.22, 0.27, 0.15, 0.03], [-0.2, -0.25, 0.18, 0.045], [0.27, -0.25, 0.1, 0.025]] : [[-0.3, 0.25, 0.15, 0.032], [0.03, 0.27, 0.15, 0.03], [0.34, 0.2, 0.1, 0.02], [-0.25, -0.25, 0.17, 0.034], [0.22, -0.25, 0.16, 0.034]]) : null;
  return { H, f: (u, v, h) => {
    const t = clamp(h / H), r = h < 0 ? Math.max(0.35, 1 + h * 0.55) : 1; let a, b, c = 0, top, n = 2.4;
    if (kind === 0) { a = hw * mix(cv, 0.985, smooth(0, 0.62, t)) * r; b = bl * (h < 0 ? r : Math.max(0.2, 1 + 0.12 * Math.sin(t * 5) * (1 - t) - 0.84 * smooth(0.08, 1.02, t))); c = 0.05 * Math.sin(t * 3) - 0.1 * t * t; top = H - 0.035 * smooth(0, hw, Math.abs(u)) - 0.06 * smooth(0.55 * hw, hw, u) - 0.012 * Math.cos(u * 2 * Math.PI / (hw * 0.72)) * (Math.abs(u) < hw * 0.8 ? 1 : 0); n = 2.6; }
    else if (kind === 1) { a = hw * mix(cv, 1, smooth(0, 0.5, t)) * r * (1 - 0.1 * smooth(0.6, 1, t)); b = bl * (h < 0 ? r : 1 + 0.1 * Math.sin(t * 4) * (1 - t) - 0.72 * smooth(0.15, 1.05, t)); c = 0.05 * Math.sin(t * 3) - 0.05 * t; top = H - 0.75 * Math.abs(u + 0.03); n = 2.2; }
    else { a = hw * mix(cv, 0.99, smooth(0, 0.5, t)) * r * (1 - 0.1 * smooth(0.7, 1.05, t)); b = bl * mix(0.88, 1, smooth(0, 0.35, t)) * r * (1 - 0.2 * smooth(0.45, 1.05, t)); n = kind === 3 ? 3.2 : 2.4; top = H - 0.2; const s = kind === 3 ? w / 1.05 : 1; for (const q of cusps) top += q[2] * Math.exp(-(((u / s - q[0]) ** 2 + (v - q[1]) ** 2)) / q[3]); if (kind === 3) { top -= 0.05 * gs(v, 0.05) + 0.045 * gs(u - 0.02, 0.05); } else top -= 0.05 * gs(v, 0.05); }
    const e = Math.pow(Math.pow(Math.abs(u) / a, n) + Math.pow(Math.abs(v - c) / b, n), 1 / n), d = (e - 1) * Math.min(a, b) * 0.95;
    return smax(smax(d, (h - top) * (kind > 1 ? 0.75 : 0.85), kind === 0 ? 0.06 : 0.1), -0.62 - h, 0.15);
  } };
}
function teethGeom(set, up) {
  const out = [], enamel = [0.854, 0.832, 0.774], neck = [0.818, 0.748, 0.598];
  for (const t of set) {
    const { H, f } = toothSdf(t.i, t.w * 0.985, up), a = t.w / 2 + 0.04, b = 0.62, yN = up ? 157.88 + (t.i > 4 ? 0.1 : 0) : 155.98 + 0.06 * Math.max(0, 6.5 - t.c[2]), occ = up ? [156.82, 156.9, 156.78, 157.0, 157.04, 157.12, 157.14, 157.2][t.i] : [157.02, 157.02, 157.12, 157.1, 157.12, 157.2, 157.22, 157.28][t.i], base = up ? occ + H : occ - H;
    const g = carve([A(0.02, (x, y, z) => f(x, z, y), [-a, -0.7, -b, a, H + 0.06, b])], { b: [-a, -0.64, -b, a, H + 0.04, b], h: 0.08, sym: false, ao: { reach: 0.6, h: 0.13, k: 0.6 }, cav: 0.35, smooth: 1, e: 0.03, lip: 1.8, tint: [1, 1.06, 1.18], color: (x, y, z) => { const s = smooth(-0.12, 0.2, y + 0.04 * Math.cos(x * 5)), q = smooth(H, H * 0.75, y) * 0.03; return [mix(neck[0], enamel[0], s), mix(neck[1], enamel[1], s) - q, mix(neck[2], enamel[2], s) - q * 2]; } });
    const tilt = up ? [0.2, 0.18, 0.08, 0, -0.02, -0.05, -0.07, -0.1][t.i] : [0.2, 0.16, 0.06, -0.04, -0.08, -0.14, -0.18, -0.2][t.i], sg = up ? -1 : 1, wA = norm([t.n[0] * tilt * 1, sg, t.n[2] * tilt * 1]), uA = t.t, vA = norm(sub(t.n, mul(wA, dot(t.n, wA)))), oc = [t.c[0], 0, t.c[2]];
    const O = sub([oc[0], occ, oc[2]], mul(wA, H)), P = g.attributes.position, Q = g.attributes.normal; for (let v = 0; v < P.count; v++) { const q = [P.getX(v), P.getY(v), P.getZ(v)], m = [Q.getX(v), Q.getY(v), Q.getZ(v)]; P.setXYZ(v, ...[0, 1, 2].map(c => O[c] + uA[c] * q[0] + wA[c] * q[1] + vA[c] * q[2])); Q.setXYZ(v, ...[0, 1, 2].map(c => uA[c] * m[0] + wA[c] * m[1] + vA[c] * m[2])); }
    if (dot(cross(uA, wA), vA) < 0) { const I = g.index.array; for (let q = 0; q < I.length; q += 3) { const z = I[q + 1]; I[q + 1] = I[q + 2]; I[q + 2] = z; } }
    out.push(g, mirrorGeom(g));
  }
  return merge(out);
}

// ═════════ ПОЗВОНКИ. Локально: x — вбок, y — вверх по оси тела, z — вперёд; начало — центр тела
const frameOf = n => { const v = VERT[n], u = v.axis, f = mul(v.back, -1); return { c: v.c, u, f, p: q => [q[0], v.c[1] + u[1] * q[1] + f[1] * q[2], v.c[2] + u[2] * q[1] + f[2] * q[2]], n: q => [q[0], u[1] * q[1] + f[1] * q[2], u[2] * q[1] + f[2] * q[2]], l: p => { const d = sub(p, v.c); return [p[0], dot(d, u), dot(d, f)]; } }; };
const plateDish = (n, e) => { const i = VERT[n].i; return (i < 7 ? 0.05 : i < 19 ? 0.07 : 0.1) * (1 - smooth(0.25, 0.92, e)); };
/** Очертание тела позвонка сверху (полуоси с учётом почкообразной формы): радиус по углу. */
function bodySdfV(n) {
  const v = VERT[n], i = v.i, h2 = v.h / 2, waist = i < 7 ? 0.1 : i < 19 ? 0.13 : 0.16, unc = i >= 2 && i <= 6 ? 0.26 : 0;
  return (x, y, z) => { const q = clamp(Math.abs(y) / h2), W = 1 - waist * (1 - q * q * q * q) * (z > 0 ? 1 : 0.75), a = v.w * W, b = v.d * W * (z < 0 ? 0.96 : 1), e = Math.pow(Math.pow(Math.abs(x) / a, 2.35) + Math.pow(Math.abs(z) / b, 2.35), 1 / 2.35), top = h2 - plateDish(n, e) + unc * smooth(0.62, 0.95, Math.abs(x) / v.w) * smooth(0.9, 0.2, z / v.d), bot = h2 - plateDish(n, e) - (unc ? 0.1 * smooth(0.6, 1, x / v.w) : 0); return smax((e - 1) * Math.min(a, b), Math.max(y - top, -bot - y), 0.44) - 0.04; };
}
function vertOps(name) {
  const v = VERT[name], i = v.i, F = frameOf(name), ops = [], { w, d, h } = v, cR = v.canalR, sp = F.l(v.sp), cz = -(d + (i < 19 ? 0.85 : 0.95));
  const reg = i < 7 ? 'C' : i < 19 ? 'T' : 'L', num = +name.slice(1); let bnd;
  if (name !== 'C1') ops.push(A(0.2, bodySdfV(name), [0, -h / 2 - 0.3, -d - 0.2, w + 0.2, h / 2 + 0.45, d + 0.2]));
  if (reg === 'C') {
    const px = 1.72, pz = cz + 0.12, big = name === 'C7';
    // ножки и суставные столбы с косыми фасетками
    ops.push(A(0.3, sw([[w * 0.7, 0.05, -d * 0.55], [1.25, 0.05, -d - 0.25], [px, 0, pz]], [[0.34, 0.24], [0.32, 0.24], [0.45, 0.4]], { n: [1, 0, 0.6] })));
    if (name !== 'C2') ops.push(A(0.24, sw([[px, 0.42, pz + 0.12], [px, -0.05, pz - 0.02], [px - 0.02, -0.55, pz - 0.2]], [[0.46, 0.3], [0.42, 0.36], [0.46, 0.3]], { n: [0, 0.5, 1] })), A(0.16, ell([px + 0.02, 0.5, pz + 0.08], [0.55, 0.2, 0.5], [-42, 0, 0])), A(0.16, ell([px - 0.02, -0.62, pz - 0.24], [0.53, 0.2, 0.48], [-42, 0, 0])));
    else ops.push(A(0.25, ell([1.42, 0.72, -0.3], [0.78, 0.3, 0.74], [0, 0, -24])), A(0.25, sw([[1.35, 0.3, -0.7], [px, -0.3, pz], [px, -0.72, pz - 0.25]], [[0.5, 0.45], [0.46, 0.42], [0.48, 0.34]], { n: [0, 0.5, 1] })), A(0.16, ell([px, -0.82, pz - 0.28], [0.53, 0.2, 0.48], [-42, 0, 0])));
    // пластинки
    ops.push(A(0.25, sw([[px - 0.1, -0.12, pz - 0.35], [1.0, -0.2, cz - 0.98], [0, -0.26, cz - 1.32]], [[0.46, 0.23], [0.48, 0.22], [0.46, 0.25]], { n: [0.55, 0.25, -1] })));
    // остистый отросток: раздвоенный у C2–C6
    const s0 = [0, -0.26, cz - 1.15], tip = sp;
    if (big) ops.push(A(0.3, sw([s0, lerp3(s0, tip, 0.5), tip], [[0.46, 0.26], [0.4, 0.2], [0.36, 0.3]], { n: [1, 0, 0] })), A(0.2, ell(tip, [0.32, 0.36, 0.28])));
    else { const c2 = name === 'C2', br = lerp3(s0, tip, 0.76); ops.push(A(0.25, sw([s0, br], c2 ? [[0.6, 0.26], [0.56, 0.26], [0.42, 0.3]] : [[0.5, 0.24], [0.42, 0.21], [0.3, 0.25]], { n: [1, 0, 0], rd: 3, seg: 14 })), A(0.16, sw([[0.08, br[1] + 0.04, br[2] + 0.12], [0.24, mix(br[1], tip[1], 0.5), mix(br[2], tip[2], 0.5)], [c2 ? 0.46 : 0.38, tip[1] - 0.05, tip[2] + 0.05]], c2 ? [0.32, 0.3, 0.24] : [0.24, 0.22, 0.16])), S(0.12, cap([0, tip[1] - 0.7, tip[2] - 0.1], [0, br[1] - 0.25, br[2] - 0.12], 0.16, 0.1))); }
    // поперечные отростки: желоб между передним и задним бугорками, отверстие позвоночной артерии
    const tx = v.tw, fx = w + 0.6, fz = -d * 0.45, at = [mix(fx, tx, 0.56), -0.02, 0.2], pt = [tx - 0.16, -0.22, fz - 0.42];
    ops.push(A(0.18, ell([(w + tx) / 2, -0.14, -0.2], [(tx - w) / 2 + 0.06, 0.17, 0.52], [0, 10, -7])), A(0.18, sw([[w * 0.88, 0.02, -0.08], [fx, 0, 0.18], at], [[0.24, 0.16], [0.2, 0.13], [0.28, 0.19]], { n: [0.1, 0, 1] })), A(0.2, sw([[px - 0.1, 0, pz + 0.35], [fx + 0.45, -0.1, fz - 0.45], pt], [[0.32, 0.22], [0.26, 0.18], [0.3, 0.27]], { n: [0.2, 0, 1] })));
    ops.push(S(0.2, cap([fx + 0.42, 0.24, -0.14], [tx + 0.3, 0.02, -0.12], 0.2, 0.25)), S(0.06, cap([fx, -1.1, fz + 0.03], [fx, name === 'C2' ? 0.25 : 1.1, fz + 0.03], big ? 0.18 : 0.27)));
    if (name === 'C2') { // зуб
      ops.push(A(0.35, sw([[0, 0.45, -0.1], [0, 1.2, -0.12], [0, 2.0, -0.05], [0, 2.5, -0.1]], [[0.62, 0.55], [0.46, 0.45], [0.5, 0.47], [0.22, 0.2]], { n: [0, 0, 1] })), S(0.12, ell([0, 1.85, 0.66], [0.42, 0.42, 0.24])), S(0.12, ell([0, 1.6, -0.75], [0.6, 0.12, 0.22])));
    }
    ops.push(S(0.14, (x, y, z) => Math.max((Math.hypot(x / (cR * 1.2), (z - cz) / (cR * 0.96)) - 1) * cR, Math.abs(y) - 2.6), [0, -2.6, cz - 1, 1.2, 2.6, cz + 1]));
    bnd = [0, Math.min(sp[1] - 0.45, -h / 2 - 0.95), sp[2] - 0.45, tx + 0.35, name === 'C2' ? 2.7 : h / 2 + 0.75, d + 0.12];
  } else if (reg === 'T') {
    const px = 1.12 + (num < 3 ? 0.25 : 0) + (num > 10 ? 0.12 : 0), pz = -d - 0.95, low = num > 10;
    ops.push(A(0.28, sw([[w * 0.62, h * 0.2, -d * 0.62], [px - 0.02, h * 0.17, -d - 0.25], [px + 0.02, h * 0.12, pz]], [[0.5, 0.3], [0.46, 0.25], [0.5, 0.34]], { n: [1, 0, 0.3] })));
    // верхние (фасетки назад) и нижние (фасетки вперёд) суставные отростки
    ops.push(A(0.2, sw([[px, 0.1, pz + 0.02], [px + 0.02, h * 0.5 + 0.1, pz - 0.1], [px, h * 0.5 + 0.48, pz - 0.02]], [[0.52, 0.28], [0.5, 0.21], [0.42, 0.17]], { n: [0, -0.15, 1], rd: 1, seg: 12 })));
    ops.push(A(0.2, sw([[px - 0.05, 0, pz - 0.45], [px - 0.12, -h * 0.5 - 0.1, pz - 0.5], [px - 0.14, -h * 0.5 - 0.55, pz - 0.42]], [[0.5, 0.28], [0.48, 0.21], [0.42, 0.18]], { n: [0, -0.1, 1], rd: 1, seg: 12 })));
    ops.push(A(0.25, sw([[px + 0.05, 0.0, pz - 0.35], [px * 0.55, -h * 0.16, cz - 1.0], [0, -h * 0.22, cz - 1.22]], [[h * 0.44, 0.22], [h * 0.46, 0.21], [h * 0.42, 0.26]], { n: [0.5, 0.25, -1] })));
    // остистый отросток — черепицей вниз
    const s0 = [0, -h * 0.16, cz - 1.05], mid1 = [0, mix(s0[1], sp[1], 0.42) + 0.12, mix(s0[2], sp[2], 0.5)]; ops.push(A(0.25, sw([s0, mid1, sp], low ? [[0.76, 0.27], [0.7, 0.21], [0.56, 0.24]] : [[0.82, 0.32], [0.52, 0.22], [0.3, 0.2]], { n: [1, 0, 0] })), A(0.2, ell(add(sp, [0, 0.04, 0.05]), low ? [0.26, 0.5, 0.26] : [0.25, 0.36, 0.28])));
    // поперечный отросток: за шейкой одноимённого ребра
    const nk = F.l([v.tw - 0.7, RIBS[num].yb - 0.25, v.c[2] - v.d - 1.35]); const tip = low ? F.l([v.tw - 0.35, v.c[1] + 0.35, v.c[2] - d - 2.0]) : [v.tw + 0.12, nk[1] - 0.22, nk[2] - 0.78];
    ops.push(A(0.25, sw([[px + 0.05, h * 0.1, pz - 0.2], lerp3([px, h * 0.12, pz - 0.25], tip, 0.55), tip], low ? [[0.46, 0.36], [0.4, 0.3], [0.3, 0.28]] : [[0.62, 0.38], [0.42, 0.25], [0.4, 0.28]], { n: [0, 0.25, 1] })));
    if (!low) ops.push(A(0.25, ell(add(tip, [-0.1, 0.02, -0.02]), [0.42, 0.52, 0.34], [0, 34, -8])));
    if (!low) ops.push(S(0.1, ell(add(tip, [-0.02, 0.06, 0.52]), [0.3, 0.3, 0.2]))); else ops.push(A(0.15, ell(add(tip, [-0.35, 0.5, -0.05]), [0.2, 0.32, 0.2])), A(0.15, ell(add(tip, [-0.25, -0.42, -0.05]), [0.18, 0.26, 0.18])));
    // рёберные ямки на теле
    ops.push(S(0.1, ell([w + 0.06, h * 0.42, -d * 0.62], [0.17, 0.34, 0.34]))); if (num < 10) ops.push(S(0.1, ell([w + 0.06, -h * 0.5, -d * 0.62], [0.16, 0.24, 0.3])));
    ops.push(S(0.14, (x, y, z) => Math.max(Math.hypot(x, z - cz) - cR - 0.04, Math.abs(y) - 2.6), [0, -2.6, cz - 1, 1, 2.6, cz + 1]));
    bnd = [0, Math.min(sp[1] - 0.45, -h / 2 - 0.8), Math.min(sp[2] - 0.4, tip[2] - 0.6), Math.max(v.tw + 0.65, w + 0.1), Math.max(h / 2 + 0.7, tip[1] + 0.7), d + 0.15];
  } else {
    const px = 1.42 + (num - 1) * 0.12, pz = -d - 0.95;
    ops.push(A(0.35, sw([[w * 0.6, h * 0.17, -d * 0.6], [px, h * 0.15, -d - 0.3], [px + 0.05, h * 0.08, pz - 0.1]], [[0.66, 0.42], [0.6, 0.38 + 0.05 * num], [0.62, 0.42]], { n: [1, 0, 0.2] })));
    // верхний суставной отросток с сосцевидным бугорком, фасетка медиально-назад
    ops.push(A(0.22, sw([[px + 0.08, 0.15, pz - 0.1], [px + 0.22, h * 0.5 + 0.1, pz - 0.42], [px + 0.2, h * 0.5 + 0.62, pz - 0.4]], [[0.52, 0.38], [0.56, 0.26], [0.48, 0.2]], { n: [1, 0, 0.55], rd: 1, seg: 12 })), A(0.2, ell([px + 0.34, h * 0.5 + 0.02, pz - 0.78], [0.26, 0.36, 0.26])));
    ops.push(A(0.22, sw([[px - 0.2, -0.1, pz - 0.75], [px - 0.42, -h * 0.5 - 0.3, pz - 0.95], [px - 0.42, -h * 0.5 - 0.95, pz - 0.88]], [[0.46, 0.38], [0.5, 0.3], [0.46, 0.2]], { n: [1, 0, 0.5], rd: 1, seg: 12 })));
    ops.push(A(0.25, sw([[px, -0.1, pz - 0.5], [px * 0.55, -h * 0.17, cz - 1.12], [0, -h * 0.2, cz - 1.4]], [[h * 0.34, 0.3], [h * 0.38, 0.27], [h * 0.36, 0.3]], { n: [0.55, 0.2, -1] })));
    const s0 = [0, -h * 0.16, cz - 1.2], sh = num === 5 ? 0.7 : 1; ops.push(A(0.3, sw([s0, lerp3(s0, sp, 0.5), lerp3(s0, sp, 0.97)], [[1.02 * sh, 0.28], [0.96 * sh, 0.21], [1.02 * sh, 0.31]], { n: [1, 0, 0], sq: 2.8 })));
    const tip = [v.tw, h * 0.2 + (num > 3 ? 0.25 : 0.1), pz - (num === 5 ? -0.1 : 0.42)]; ops.push(A(0.28, sw([[px + 0.15, h * 0.12, pz - 0.1], lerp3([px, h * 0.12, pz - 0.15], tip, 0.55), tip], num === 5 ? [[0.62, 0.42], [0.5, 0.38], [0.36, 0.3]] : [[0.52, 0.32], [0.44, 0.24], [0.33, 0.23]], { n: [0, 0.1, 1], seg: 14 })), A(0.15, ell([px + 0.62, -0.12, pz - 0.5], [0.2, 0.24, 0.18])));
    ops.push(S(0.16, (x, y, z) => { const dz = z - cz, q = x * (1 + 0.18 * clamp(-dz)) ; return Math.max((Math.hypot(q / 1.18, dz / 0.95) - 1) * 0.98, Math.abs(y) - 3); }, [0, -3, cz - 1, 1.25, 3, cz + 1]));
    bnd = [0, Math.min(sp[1] - 1.0, -h / 2 - 1.15), sp[2] - 0.45, Math.max(v.tw + 0.35, w + 0.1), h / 2 + 0.85, d + 0.15];
  }
  return { ops, b: bnd, F, reg };
}
function vertGeom(name) {
  const { ops, b, F, reg } = vertOps(name), sd = VERT[name].i * 7.3, w = VERT[name].w, h = VERT[name].h, bd = bodySdfV(name);
  return carve(ops, { b, h: reg === 'C' ? 0.16 : reg === 'T' ? 0.2 : 0.215, xf: F, dec: reg === 'L' ? 0 : 0.991, smooth: 3, relax: 3, sh: 0.32, ao: { reach: 2.2, h: 0.4, k: 0.85 }, cav: 0.55, bump: (x, y, z) => 0.016 * noise(x * 2.4 + sd, y * 2.4, z * 2.4) + 0.007 * noise(x * 6 + sd, y * 6, z * 6), color: (x, y, z, g, oc) => { const c = boneCol(x + sd, y, z, g, oc), e = smooth(0.8, 0.95, Math.abs(g[1])) * smooth(0.12, 0.02, Math.abs(bd(x, y, z))) * smooth(h * 0.3, h * 0.42, Math.abs(y)); return mixA(c, [0.82, 0.79, 0.79], e * 0.6); } });
}
const mixA = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
function atlasGeom() {
  const F = frameOf('C1'), ops = [], v = VERT.C1, cz = -1.35, tip = F.l(v.sp);
  ops.push(A(0.1, sw([[1.45, 0.0, -0.15], [1.05, 0.02, 0.62], [0, 0.0, 1.08]], [[0.42, 0.24], [0.44, 0.2], [0.5, 0.24]], { n: [0.5, 0, 1] })), A(0.2, ell([0, -0.08, 1.28], [0.32, 0.36, 0.2])));
  ops.push(A(0.3, ell([1.66, 0.04, -0.32], [0.68, 0.74, 1.04], [0, -18, 0])));
  ops.push(S(0.1, ell([1.58, 1.16, -0.2], [0.62, 0.66, 1.0], [0, -18, 16])), S(0.14, ell([1.5, -0.98, -0.2], [0.75, 0.36, 0.8], [0, 0, 20])));
  ops.push(A(0.25, sw([[1.9, 0, -1.1], [1.75, -0.02, -2.15], [1.0, -0.2, -3.1], [0, -0.3, -3.5]], [[0.36, 0.3], [0.3, 0.24], [0.4, 0.22], [0.44, 0.24]], { n: [0.4, 0, -1], seg: 14 })), A(0.2, ell(add(tip, [0, 0.1, 0.12]), [0.34, 0.36, 0.28])));
  ops.push(S(0.15, cap([2.3, 0.52, -1.45], [1.5, 0.5, -1.6], 0.22)));
  ops.push(A(0.24, ell([2.75, -0.04, -0.22], [1.05, 0.2, 0.56], [0, 6, -4])), A(0.2, sw([[2.0, 0, 0.14], [2.75, 0, 0.26], [3.35, -0.1, -0.02]], [[0.4, 0.2], [0.34, 0.16], [0.36, 0.24]], { n: [0, 0, 1] })), A(0.22, sw([[2.0, 0, -0.75], [2.75, -0.04, -0.72], [3.4, -0.14, -0.5]], [[0.4, 0.24], [0.34, 0.18], [0.4, 0.28]], { n: [0, 0, 1] })), A(0.25, ell([v.tw - 0.42, -0.14, -0.3], [0.46, 0.44, 0.38], [0, 24, 0])), S(0.08, cap([2.6, -1, -0.24], [2.6, 1, -0.24], 0.29)));
  ops.push(S(0.12, (x, y, z) => Math.max((Math.hypot(x / 1.18, (z - cz - 0.1) / 1.62) - 1) * 1.2, Math.abs(y) - 1.6), [0, -1.6, -2.9, 1.2, 1.6, 0.6]), S(0.1, ell([0, 0.05, 0.62], [0.5, 0.45, 0.22])));
  return carve(ops, { b: [0, -0.85, tip[2] - 0.35, v.tw + 0.4, 0.95, 1.55], h: 0.145, xf: F, ao: { reach: 2, h: 0.35, k: 0.85 }, cav: 0.55, bump: BUMPB, color: boneCol });
}
/** Диск: верх повторяет нижнюю замыкательную пластинку верхнего позвонка, низ — верхнюю нижнего. */
function discGeom(top, bot) {
  const R = 32, prof = [0.3, 0.58, 0.78, 0.89], rings = [], cols = [], end = (o, r, a, sgn) => { const n = o.name, v = o.v, c = Math.cos(a), s = Math.sin(a), k = Math.pow(Math.abs(c) ** 2.35 + Math.abs(s) ** 2.35, -1 / 2.35), x = v.w * r * k * c, z = v.d * r * k * s * (s < 0 ? 0.96 : 1), unc = sgn > 0 && o.unc ? 0.24 * smooth(0.62, 0.95, Math.abs(x) / v.w) * smooth(0.9, 0.2, z / v.d) : 0; return o.F.p([x, sgn * (v.h / 2 - (n ? plateDish(n, r) : 0.1 * (1 - smooth(0.25, 0.92, r)))) + unc + sgn * 0.015, z]); };
  for (const r of prof) rings.push([...Array(R)].map((_, j) => end(top, r, -j / R * 2 * Math.PI, -1)));
  const e0 = [...Array(R)].map((_, j) => end(top, 0.945, -j / R * 2 * Math.PI, -1)), e1 = [...Array(R)].map((_, j) => end(bot, 0.945, -j / R * 2 * Math.PI, 1)), cT = top.F.p([0, -top.v.h / 2, 0]), cB = bot.F.p([0, bot.v.h / 2, 0]);
  const o0 = top.v.w / 1.6; for (let k = 0; k <= 5; k++) { const t = k / 5, bl = 0.03 * o0 + (0.09 + 0.03 * o0) * Math.sin(Math.PI * t); rings.push(e0.map((p, j) => { const q = lerp3(p, e1[j], t), o = norm(sub(q, lerp3(cT, cB, t))); return add(q, mul(o, bl)); })); }
  for (const r of prof.slice().reverse()) rings.push([...Array(R)].map((_, j) => end(bot, r, -j / R * 2 * Math.PI, 1)));
  const M = rings.length; return loft(rings, { flip: true, color: (i, j) => { const e = Math.min(i, M - 1 - i), lam = 0.94 + 0.06 * Math.sin(j * 2.4) * (e > 3 ? 1 : 0); return e < 2 ? [0.9, 0.98, 1.05] : e < 4 ? [0.95, 0.97, 0.98] : [1.0 * lam, 0.96 * lam, 0.88 * lam]; } });
}

// ═════════ КРЕСТЕЦ И КОПЧИК
const S1F = (() => { const c = [0, 98.85, -3.95], u = norm([0, 0.9, 0.43]), f = [0, -u[2], u[1]]; return { v: { w: 2.5, d: 1.65, h: 0 }, F: { u, f, p: q => [q[0], c[1] + u[1] * q[1] + f[1] * q[2], c[2] + u[2] * q[1] + f[2] * q[2]] }, name: null, c }; })();
function sacrumGeom() {
  const ops = [], ax = [[0, 98.4, -4.35], [0, 96.2, -5.9], [0, 94.1, -7.35], [0, 91.9, -8.35], [0, 89.9, -8.65], [0, 88.3, -8.45]], n = [[0, -0.55, 1], [0, -0.55, 1], [0, -0.45, 1], [0, -0.2, 1], [0, 0.05, 1], [0, 0.2, 1]];
  // тело (позвонки S1–S5) и латеральные части
  ops.push(A(0.4, sw(ax, [[2.35, 1.45], [2.05, 1.1], [1.75, 0.85], [1.5, 0.68], [1.32, 0.52], [1.1, 0.4]], { n, seg: 24, sq: 2.6 })));
  ops.push(A(0.8, ell([2.7, 97.55, -5.1], [2.3, 1.15, 1.55], [30, 0, -8])), A(0.7, ell([4.35, 96.9, -5.7], [1.15, 1.75, 1.45], [28, 0, 10])));
  ops.push(A(0.6, sw([[4.3, 97.2, -5.9], [4.2, 95.2, -7.0], [3.3, 93.0, -8.3], [2.3, 91.0, -8.9], [1.35, 89.3, -8.8]], [[1.0, 1.05], [0.95, 1.0], [0.75, 0.75], [0.62, 0.55], [0.4, 0.42]], { n: [0.25, -0.35, 1], seg: 20 })));
  ops.push(A(0.6, sw([[2.6, 96.6, -6.6], [2.4, 94.4, -7.8], [1.9, 92.2, -8.8], [1.3, 90.4, -9.1]], [[1.3, 0.95], [1.1, 0.8], [0.85, 0.6], [0.6, 0.45]], { n: [0, -0.4, 1] })));
  // задняя стенка канала
  ops.push(A(0.4, sw([[0, 97.9, -7.65], [0, 95.0, -9.15], [0, 92.2, -9.95], [0, 90.4, -9.9]], [[1.9, 0.42], [1.7, 0.4], [1.3, 0.36], [0.9, 0.28]], { n: [0, 0.5, -1] })));
  ops.push(A(0.6, sw([[0, 98.2, -8.3], [0, 97.4, -8.95], [0, 96.6, -9.2], [0, 95.5, -9.95], [0, 94.7, -9.95], [0, 93.7, -10.5], [0, 92.9, -10.35], [0, 91.9, -10.6], [0, 90.9, -10.3]], [[0.3, 0.14], [0.55, 0.26], [0.4, 0.17], [0.52, 0.25], [0.36, 0.16], [0.46, 0.22], [0.3, 0.14], [0.36, 0.18], [0.2, 0.1]], { n: [1, 0, 0], seg: 27 })));
  for (const [x, y, z, r] of [[1.35, 96.9, -8.6, 0.26], [1.2, 95.0, -9.5, 0.24], [1.05, 93.3, -10.0, 0.22], [0.9, 91.7, -10.05, 0.2]]) ops.push(A(0.45, ell([x, y, z + 0.08], [r * 1.15, 0.5, r * 1.1])));
  ops.push(A(0.8, sw([[3.05, 97.6, -7.5], [3.05, 96.7, -7.95], [2.85, 95.8, -8.45], [2.7, 95.0, -8.9], [2.45, 94.1, -9.25], [2.25, 93.2, -9.55], [2.0, 92.4, -9.65], [1.8, 91.6, -9.65], [1.5, 90.6, -9.55]], [0.3, 0.42, 0.3, 0.36, 0.26, 0.3, 0.22, 0.24, 0.14], { seg: 27 })));
  // верхние суставные отростки, крестцовые рога
  ops.push(A(0.25, sw([[1.75, 98.2, -7.2], [1.85, 99.2, -7.15], [1.8, 99.85, -6.95]], [[0.52, 0.38], [0.52, 0.24], [0.44, 0.15]], { n: [0.6, 0, -1], rd: 1, seg: 12 })), A(0.2, sw([[0.75, 90.6, -9.85], [0.62, 89.3, -9.75], [0.55, 88.5, -9.45]], [0.24, 0.2, 0.12])));
  // замыкательная пластинка S1
  const u = S1F.F.u, c = S1F.c; ops.push(S(0.12, (x, y, z) => Math.max(-((y - c[1]) * u[1] + (z - c[2]) * u[2]), (Math.hypot(x / 2.75, ((y - c[1]) * S1F.F.f[1] + (z - c[2]) * S1F.F.f[2]) / 1.95) - 1) * 1.9), [0, 97, -7, 3, 102, -1]));
  ops.push(A(0.9, (x, y, z) => { const h = (y - c[1]) * u[1] + (z - c[2]) * u[2], q = (y - c[1]) * S1F.F.f[1] + (z - c[2]) * S1F.F.f[2], e = Math.pow(Math.pow(Math.abs(x) / 2.5, 2.35) + Math.pow(Math.abs(q) / 1.65, 2.35), 1 / 2.35); return smax((e - 1) * 1.65, smax(h + 0.1 * (1 - smooth(0.25, 0.92, e)), -h - 1.0, 0.5), 0.3); }, [0, 96.4, -6.4, 2.6, 100, -1.6]));
  // канал, тазовые и дорсальные отверстия, поперечные линии
  ops.push(S(0.15, sw([[0, 100.0, -6.35], [0, 97.8, -6.95], [0, 94.8, -8.5], [0, 91.6, -9.25], [0, 88.6, -9.5]], [[1.05, 0.72], [1.0, 0.62], [0.75, 0.45], [0.5, 0.32], [0.42, 0.34]], { n: [0, 0.4, -1] })));
  for (const [y, z, x, r] of [[96.1, -6.2, 1.95, 0.47], [94.4, -7.3, 1.78, 0.42], [92.65, -8.15, 1.56, 0.36], [90.95, -8.7, 1.32, 0.3]]) { ops.push(S(0.3, cap([x + 1.1, y - 0.5, z + 2.1], [x, y, z - 0.35], r * 1.25, r * 1.05)), S(0.14, cap([x, y - 0.05, z - 0.5], [x + 0.05, y + 0.1, z - 4], r * 0.72))); ops.push(A(0.18, sw([[0, y - 0.02, z + 0.92 - (y > 96 ? -0.28 : y > 94 ? 0.05 : 0.18)], [x * 0.7, y, z + 0.78 - (y > 96 ? -0.28 : y > 94 ? 0.05 : 0.18)]], [0.12, 0.1, 0.05]))); }
  return carve(ops, { b: [0, 87.8, -11.2, 5.9, 100.2, -1.9], h: 0.22, ao: { reach: 2.6, h: 0.5, k: 0.85 }, cav: 0.5, bump: (x, y, z) => 0.03 * noise(x * 1.9, y * 1.9, z * 1.9) + 0.012 * noise(x * 5, y * 5, z * 5), color: boneCol });
}
function coccyxGeom() {
  const p = [[0, 87.55, -8.65], [0, 86.65, -8.2], [0, 85.85, -7.55], [0, 85.2, -6.95], [0, 84.8, -6.55]], r = [[0.92, 0.42], [0.76, 0.4], [0.6, 0.36], [0.44, 0.32], [0.26, 0.22]], ops = [];
  p.slice(0, 4).forEach((c, i) => { const t = norm(sub(p[i + 1], c)), a = Math.atan2(t[2], -t[1]) * 180 / Math.PI; ops.push(A(0.45, ell(c, [r[i][0], [0.6, 0.54, 0.47, 0.4][i], r[i][1]], [-a, 0, 0]))); });
  ops.push(A(0.2, ell(p[4], [0.2, 0.24, 0.2])), A(0.2, sw([[0.55, 87.7, -9.05], [0.6, 88.25, -9.35]], [0.17, 0.13, 0.08])), A(0.2, ell([1.0, 87.6, -8.6], [0.42, 0.24, 0.2], [0, 0, 18])));
  return carve(ops, { b: [0, 84.4, -9.6, 1.5, 88.4, -6.2], h: 0.11, ao: { reach: 1.2, h: 0.25, k: 0.8 }, cav: 0.4, bump: BUMPB, color: boneCol });
}
function hyoidGeom() {
  const ops = [A(0.1, sw([[0, 153.75, 4.0], [0.75, 153.85, 3.8], [1.25, 153.9, 3.4]], [[0.52, 0.24], [0.48, 0.22], [0.36, 0.2]], { n: [0.15, 0.35, 1] })), A(0.15, sw([[1.2, 153.9, 3.4], [1.85, 154.05, 2.4], [2.2, 154.3, 1.2], [2.3, 154.5, 0.6]], [[0.34, 0.16], [0.22, 0.13], [0.17, 0.12], [0.2, 0.17]], { n: [1, 0, 0.4] })), A(0.12, sw([[1.2, 154.1, 3.35], [1.3, 154.4, 3.2], [1.38, 154.68, 3.02]], [0.18, 0.15, 0.09])), S(0.12, ell([0.45, 153.75, 4.3], [0.36, 0.3, 0.14])), A(0.1, sw([[0, 153.4, 4.2], [0, 154.1, 4.15]], [0.07, 0.08, 0.05]))];
  return carve(ops, { b: [0, 153.1, 0.3, 2.6, 155.1, 4.4], h: 0.11, ao: { reach: 1.2, h: 0.25, k: 0.7 }, cav: 0.4, bump: BUMPB, color: boneCol });
}

// ═════════ РЁБРА — лофт с настоящим сечением: выпуклая наружная поверхность, борозда снизу-изнутри
function ribGeom(i) {
  const n = i > 10 ? 34 : 52, path = ribPath(i, 1, n), M = path.length; for (let s = 0; s < [0, 3, 4, 5, 5, 6, 6, 7, 8, 9, 9, 9, 18][i]; s++) { const q = path.map(p => p.slice()); for (let k = 1; k < M - 1; k++) for (let c = 0; c < 3; c++) path[k][c] = q[k][c] * 0.5 + 0.25 * (q[k - 1][c] + q[k + 1][c]); } // смягчаем излом у шейки
  const L = pathLength(path), R = 14, rings = [], v = VERT['T' + i], cols = []; let s = 0; const tubS = dist(path[0], [v.tw - 0.7, RIBS[i].yb - 0.25, v.c[2] - v.d - 1.35]) + 0.75;
  { const am = i < 3 ? 0.14 : i > 10 ? 0.3 : 0.36; let q = 0; for (let k = 0; k < M; k++) { if (k) q += dist(path[k], path[k - 1]); path[k][1] += 0.1 * gs(q - tubS, 1.6) * (i > 1 ? 1 : 0) - am * smooth(tubS - 0.2, tubS + 4, q) * smooth(tubS + 15, tubS + 5.5, q); } } // за бугорком ребро сразу идёт вниз
  for (let k = 0; k < M; k++) {
    if (k) s += dist(path[k], path[k - 1]); const p = path[k], u = s / L, t = norm(sub(path[Math.min(M - 1, k + 1)], path[Math.max(0, k - 1)])), [a, zf, zb] = thoraxTab(p[1]), c = [p[0] / (a * a), 0, (p[2] - (zf + zb) / 2) / (((zf - zb) / 2) ** 2)]; let o = norm(c);
    const neck = smooth(tubS + 0.6, tubS - 0.6, s); o = norm(lerp3(o, [0.25, 0.1, -1], neck)); const flat = i === 1 ? smooth(0.1, 0.3, u) : i === 2 ? 0.5 * smooth(0.08, 0.3, u) : 0.12 * smooth(0.1, 0.35, u) - 0.1 * smooth(0.6, 1, u); if (flat) o = norm(lerp3(o, [0, 1, 0.1], flat * (i === 1 ? 0.86 : 0.62)));
    o = norm(sub(o, mul(t, dot(o, t)))); let b = cross(t, o); if (b[1] < 0 && i > 1) b = mul(b, -1); if (i === 1 && b[0] + b[2] < 0) b = mul(b, -1); const sgn = dot(cross(t, o), b) > 0 ? 1 : -1;
    const head = gs(s, 0.42), endF = smooth(L - 1.6, L - 0.1, s), ang = i > 1 && i < 12 ? gs(s - tubS - (1.2 + 0.33 * i), 0.7) : 0, scale = i === 1 ? 1.02 : i > 10 ? 0.82 : 1;
    let H = 0.6 * scale * mix(1, 0.72, neck) + 0.12 * head + 0.1 * endF - (i > 10 ? 0.32 * smooth(L - 4, L, s) : 0), T = (i === 1 ? 0.27 : 0.32) * mix(1, 0.98, neck) + 0.12 * head + 0.03 * endF - (i > 10 ? 0.12 * smooth(L - 4, L, s) : 0); if (i === 1) H += 0.16 * smooth(0.25, 0.6, u);
    const gr = smooth(tubS + 0.8, tubS + 2.6, s) * smooth(L * 0.86, L * 0.62, s) * (i === 1 || i > 11 ? 0 : 1), tb = i < 11 ? gs(s - tubS, 0.42) : 0, cl = k === 0 ? 0.62 : k === M - 1 && i > 10 ? 0.7 : 1;
    const rg = []; for (let j = 0; j < R; j++) { const A0 = j / R * 2 * Math.PI, ca = Math.cos(A0), sa = Math.sin(A0); let y = Math.sign(sa) * Math.pow(Math.abs(sa), 0.86) * H, x = Math.sign(ca) * Math.pow(Math.abs(ca), 0.8) * T * (ca > 0 ? 1.06 : 0.82);
      if (gr) { const low = gs(A0 - 4.25, 0.42); x += gr * low * 0.2; y -= gr * 0.09 * gs(A0 - 4.75, 0.35); }
      if (ca > 0) x += tb * 0.3 * ca * gs(sa + 0.25, 0.7) + ang * 0.07 * ca; const m = 1 + 0.035 * noise(p[0] * 1.3 + ca, p[1] * 1.3 + sa, p[2] * 1.3 + i * 5); rg.push([0, 1, 2].map(q => p[q] + (b[q] * y + o[q] * x) * m * cl)); }
    if (sgn < 0) rg.reverse(); rings.push(rg); cols.push([head, endF, neck, gr, sgn]);
  }
  const t0 = norm(sub(path[0], path[1])), t1 = norm(sub(path[M - 1], path[M - 2])), c0 = add(path[0], mul(t0, 0.16)), c1 = add(path[M - 1], mul(t1, i > 10 ? 0.12 : 0));
  return loft(rings, { c0, c1, morph: breathe, color: (k, j) => { const [hd, en, nk, gr, sg] = cols[k], a = (sg < 0 ? R - 1 - j : j) / R * 2 * Math.PI, g = 1 - 0.34 * gr * gs(a - 4.2, 0.5) - 0.1 * (Math.cos(a) < 0 ? -Math.cos(a) : 0), p = rings[k][j], c = boneCol(p[0], p[1], p[2]); return [c[0] * g * (1 - 0.03 * en), c[1] * g * (1 - 0.05 * en - 0.02 * hd), c[2] * g * (1 - 0.06 * en)]; } });
}
/** Рёберный хрящ: гладкий лофт от ямки костной части до грудины; VIII–X сужаются и вливаются в вышележащий, образуя дугу. */
function cartGeom(i) {
  const N = i > 5 && i < 8 ? 30 : 20, rb = ribPath(i, 1, 40), e = rb[rb.length - 1], d0 = norm(sub(e, rb[rb.length - 3])), p = cartPath(i, 1, N), path = [sub(e, mul(d0, 0.16)), add(e, mul(d0, 0.02)), ...p.slice(i > 6 ? 2 : 1), ...(i < 8 ? [add(p[N], [i === 7 ? -0.18 : -0.24, 0.03, 0.02])] : [])], M = path.length, R = 14, rings = [], cols = [], L = pathLength(path); let s = 0;
  for (let k = 0; k < M; k++) {
    if (k) s += dist(path[k], path[k - 1]); const c = path[k], u = s / L, t = k < 2 ? d0 : norm(sub(path[Math.min(M - 1, k + 1)], path[Math.max(0, k - 1)])), sc = k === 0 ? 0.82 : k === M - 1 && i < 8 ? 0.72 : 1, [a, zf, zb] = thoraxTab(c[1]); let o = norm([c[0] / (a * a) * smooth(0, 5, c[0]), 0.02, (c[2] - (zf + zb) / 2) / (((zf - zb) / 2) ** 2)]); if (i < 3) o = norm(lerp3(o, [0, 1, 0.1], (i === 1 ? 0.8 : 0.3) * (1 - smooth(0.1, 0.9, u))));
    o = norm(sub(o, mul(t, dot(o, t)))); let b = cross(t, o); const sgn = b[1] < 0 ? -1 : 1; b = mul(b, sgn);
    const r0 = i === 1 ? [0.72, 0.3] : [0.65, 0.33], r1 = i > 7 ? [0.36, 0.27] : i > 4 ? [0.42, 0.33] : [0.56, 0.37], w = smooth(0, i > 4 ? 0.6 : 0.9, u), H = mix(r0[0], r1[0], w) + (i < 8 ? 0.05 * smooth(0.85, 1, u) : 0) + 0.025 * noise(s * 0.9, i * 7.7, 1.5), T = mix(r0[1], r1[1], w), rg = [];
    for (let j = 0; j < R; j++) { const A0 = j / R * 2 * Math.PI, ca = Math.cos(A0), sa = Math.sin(A0), y = Math.sign(sa) * Math.pow(Math.abs(sa), 0.88) * H, x = Math.sign(ca) * Math.pow(Math.abs(ca), 0.88) * T, m = 1 + 0.03 * noise(c[0] + ca, c[1] + sa, c[2] + i * 3); rg.push([0, 1, 2].map(q => c[q] + (b[q] * y + o[q] * x) * m * sc)); }
    if (sgn < 0) rg.reverse(); rings.push(rg); const n = 0.5 + 0.5 * noise(c[0] * 0.7, c[1] * 0.7, c[2] * 0.7), g = 1 - 0.2 * gs(s - 0.18, 0.14) - 0.16 * gs(L - s, 0.35); cols.push([g * (1 - 0.05 * n), g * (1 - 0.02 * n), g]);
  }
  return loft(rings, { morph: breathe, color: k => cols[k] });
}
function sternumGeom() {
  const hw = table([[143.2, 1.95], [142.6, 2.74], [141.6, 2.5], [140, 1.85], [138.3, 1.38], [137.6, 1.42], [135, 1.55], [132, 1.85], [130, 1.8], [128.6, 1.25], [127.7, 0.88], [126.8, 0.74], [126.0, 0.68], [125.4, 0.6], [124.9, 0.46]]), th = table([[143.2, 0.55], [142, 0.6], [138.5, 0.48], [137.5, 0.46], [130, 0.46], [128, 0.4], [127.4, 0.24], [125, 0.19]]), sl = (y, e = 0.4) => (sternumZ(y + e) - sternumZ(y - e)) / (2 * e), ops = [];
  ops.push(A(0.1, (x, y, z) => { const s = 1 / Math.sqrt(1 + sl(y) ** 2), dz = (z - sternumZ(y) - 0.2 * gs(y - 138, 0.4) + 0.03 * x * x * smooth(139, 137, y)) * s, a = hw(y), b = th(y) * (1 - 0.25 * smooth(0.6, 1, x / a) * smooth(137, 135, y)), p = x / a, q = Math.abs(dz) / b, e = Math.cbrt(p * p * p + q * q * q); return smax(smax(e < 0.3 ? -b * 0.7 : (e - 1) * e * e / Math.hypot(p * p / a, q * q / b), y - 143.25, 0.2), 125.05 + 0.5 * x * x - y, 0.35); }, [0, 124.8, 3.4, 2.8, 143.4, 9.8]));
  ops.push(S(0.35, cap([0, 143.75, 3.4], [0, 143.95, 5.6], 0.95)), S(0.22, ell([2.35, 143.25, 4.35], [0.85, 0.62, 0.62], [0, 0, -34])));
  for (const [i, y] of [[1, 141.4], [2, 138.0], [3, 135.4], [4, 133.0], [5, 131.0], [6, 129.3], [7, 128.15]]) { if (i > 1) ops.push(S(0.1, ell([hw(y) + 0.16, y, sternumZ(y)], [0.32, 0.46, 0.6]))); else ops.push(S(0.12, ell([hw(y) + 0.2, y, sternumZ(y)], [0.32, 0.6, 0.6]))); if (i > 2 && i < 6) ops.push(A(0.12, sw([[0, y, sternumZ(y) + th(y) - 0.04], [hw(y) * 0.75, y, sternumZ(y) + th(y) - 0.09]], [0.09, 0.08, 0.05]))); }
  return carve(ops, { b: [0, 124.9, 3.5, 2.75, 143.3, 9.6], h: 0.19, smooth: 2, ao: { reach: 1.8, h: 0.45, k: 0.7 }, cav: 0.6, bump: (x, y, z, l) => 0.018 * noise(x * 1.8, y * 1.8, z * 1.8) + (l ? 0 : 0.008 * noise(x * 4.6, y * 4.6, z * 4.6)), color: boneCol, morph: breathe });
}

const ROM = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export async function build(ctx) {
  await ctx.step('Череп');
  const uT = dentalArch(ARCH_U, TW_U), lT = dentalArch(ARCH_L, TW_L), sk = skullOps(uT);
  const X = axis(0, 7.9, 0.18), Y = [...axis(157.2, 167.0, 0.18), ...axis(167.25, 175.8, 0.26)], Z = [...axis(-10.6, 0.7, p => mix(0.265, 0.2, smooth(-3, 0, p))), ...axis(0.95, 9.6, 0.18)];
  const skull = carve(sk, { keep: 1, b: [0, 157.5, -10.2, 7.7, 175.4, 9.2], axes: [X, Y, Z], h: 0.18, l2: (x, y, z) => cranialCavity(x, y, z) < 0.05, ao: { reach: 2.8, h: 0.42, k: 0.92 }, cav: 0.62, e: 0.075, bump: BUMPB, color: (x, y, z, g, oc) => { const c = boneCol(x, y, z, g, oc); return Math.abs(x) < 0.12 && y > 159 && y < 164.4 && z > 2.6 ? mul(c, Math.max(1, 0.62 / oc)) : c; } }); // перегородка носа без запечённой тьмы: на срединном срезе её плоскость и есть «срез»
  await ctx.step('Швы черепа');
  const Q = cutZones(skull, skullZones(), { refine: 3, edge: 0.18, minArea: 3, skip: (x, y, z) => cranialCavity(x, y, z) < 0.1 }), bone = { mat: 'bone', color: '#F1E9D4', ts: 0.33, ta: 0.4, tb: 0.24, cap: '#C08C74' }, cart = { mat: 'cartilage', color: '#CFDADC', tb: 0.07 };
  Q.nasal = merge([Q.nasalL, Q.nasalR]); for (const k of ['frontal', 'occipital', 'sphenoid', 'maxilla', 'nasal']) if (Q[k]) ctx.add(k, Q[k], bone);
  for (const k of ['parietal', 'temporal', 'zygomatic']) for (const s of ['L', 'R']) if (Q[k + s]) ctx.add(k, Q[k + s], { ...bone, side: s });
  await ctx.step('Нижняя челюсть и зубы');
  ctx.add('mandible', carve(mandibleOps(lT), { b: [0, 152.1, -0.7, 6.1, 162.3, 7.6], h: 0.16, smooth: 2, relax: 6, sh: 0.3, ao: { reach: 2.4, h: 0.42, k: 0.85 }, cav: 0.55, bump: BUMPB, color: boneCol }), bone);
  ctx.add('teeth', teethGeom(uT, true), { mat: 'tooth', color: '#FFFAED', part: 'Верхний зубной ряд', partLat: 'Arcus dentalis superior' });
  ctx.add('teeth', teethGeom(lT, false), { mat: 'tooth', color: '#FFFAED', part: 'Нижний зубной ряд', partLat: 'Arcus dentalis inferior' });
  ctx.add('hyoid', hyoidGeom(), bone);
  await ctx.step('Шейные позвонки');
  ctx.add('atlas', atlasGeom(), bone); ctx.add('axis', vertGeom('C2'), bone);
  for (const n of VNAMES.slice(2)) {
    if (n === 'T1') await ctx.step('Грудные позвонки'); if (n === 'L1') await ctx.step('Поясничные позвонки');
    const c = n[0]; ctx.add(c === 'C' ? 'vert-c' : c === 'T' ? 'vert-t' : 'vert-l', vertGeom(n), { ...bone, part: n, partLat: 'Vertebra ' + (c === 'C' ? 'cervicalis ' : c === 'T' ? 'thoracica ' : 'lumbalis ') + ROM[+n.slice(1)] });
  }
  await ctx.step('Крестец и диски');
  ctx.add('sacrum', sacrumGeom(), bone); ctx.add('coccyx', coccyxGeom(), bone);
  for (let i = 1; i < VNAMES.length; i++) { const a = VNAMES[i], b = VNAMES[i + 1], o = n => ({ v: VERT[n], F: frameOf(n), name: n, unc: VERT[n].i >= 2 && VERT[n].i <= 6 }); ctx.add('disc', discGeom(o(a), b ? o(b) : S1F), { ...cart, part: `${a}–${b || 'S1'}`, partLat: `Discus intervertebralis ${a}–${b || 'S1'}` }); }
  await ctx.step('Рёбра и грудина');
  const br = { anim: { wave: 'breath', morph: true } };
  for (let i = 1; i <= 12; i++) { const g = ribGeom(i), id = i < 8 ? 'rib-true' : i < 11 ? 'rib-false' : 'rib-floating', o = { ...bone, ...br, part: ROM[i] + ' ребро', partLat: 'Costa ' + ROM[i] }; ctx.add(id, g, { ...o, side: 'L' }); ctx.add(id, mirrorGeom(g), { ...o, side: 'R' }); }
  for (let i = 1; i <= 10; i++) { const g = cartGeom(i), o = { ...cart, ...br, part: ROM[i] + ' рёберный хрящ', partLat: 'Cartilago costalis ' + ROM[i] }; ctx.add('cartilage-costal', g, { ...o, side: 'L' }); ctx.add('cartilage-costal', mirrorGeom(g), { ...o, side: 'R' }); }
  ctx.add('sternum', sternumGeom(), { ...bone, ...br });
}
