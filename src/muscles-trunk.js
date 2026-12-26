// Мышцы головы, шеи и туловища, диафрагма, тазовое дно.
// Метод: мышца — замкнутый пласт над сеткой направляющих (пучков), идущих от начала к прикреплению. Линии сетки совпадают с фасцикулами,
// поэтому борозды между пучками — настоящая геометрия, а не картинка; толщина ограничена контуром тела (bodySDF), края скруглены.
import { THREE, clamp, mix, smooth, add, sub, mul, dot, cross, norm, dist, rng, noise, capsule, ellipsoid, sweep, smax, sculpt, offset, table, spline, pathLength, smin, project, gradient, hex, mixC, mirrorGeom } from './kernel.js';
import { VERT, thoraxTab, thoraxPoint, thoraxSDF, RIBS, cartPath, diaphragmY, abdomenTab, abdomenSDF, cranialCavity, bodySDF, breathe } from './landmarks.js';

const MUS = ['#74302E', '#9C4540', '#B8695C'].map(hex), TEN = hex('#DAD0BC'), TEN2 = hex('#C9B79C');
const trapRidge = capsule([3.2, 150.4, -3.2], [16.8, 142.8, -2.4], 3.4, 3.0);
/** Контур тела; bodySDF обрывает надплечье на y=152 — продолжаем его плавно. */
const bodyS = (x, y, z) => { const d = bodySDF(x, y, z); return y >= 152 && y < 158 ? smin(d, trapRidge(Math.abs(x), y, z), 3) : d; };
const cub = (a, b, c, d, u) => b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
const TILE = 1 / 0.3;
const breatheTrunk = (x, y, z) => { const k = 1 - smooth(14, 17.5, Math.abs(x)), b = breathe(x, y, z); return [b[0] * k, b[1] * k, b[2] * k]; };

// ───────────────────────── пласт ─────────────────────────
/**
 * o.g — направляющие [[точки…]…] от начала (s=0) к прикреплению (s=1), по порядку поперёк (t=0…1), лежат на подлежащем слое.
 * h(s,t,p) — толщина наружу, d — внутрь (см); nf — число пучков, a — глубина борозд; rt/rs — ширина скругления края вдоль t / s, см;
 * belly — эллиптическое сечение; s0(t), s1(t) — зубчатые концы; ten(s,t,p) — доля сухожилия 0..1, tj — разброс её границы по пучкам;
 * cap — глубина под кожей, которую нельзя превысить; out — опорное направление наружу.
 */
function sheet(o) {
  const J = o.g.length, K = 28, C = o.g.map(p => spline(p, K)), LL = C.map(pathLength), R = rng((o.seed ?? 1) * 7919 + 13);
  const P = (s, t) => {
    const ft = clamp(t) * (J - 1), j = Math.min(J - 2, Math.floor(ft)), u = ft - j, fs = clamp(s) * K, i = Math.min(K - 1, Math.floor(fs)), w = fs - i, q = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], r = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      for (let e = 0; e < 4; e++) { const jj = j + e - 1; if (jj < 0 || jj >= J) continue; const G = C[jj], b = G[i][c], d = G[i + 1][c], a = i ? G[i - 1][c] : 2 * b - d, f = i + 2 <= K ? G[i + 2][c] : 2 * d - b; q[e][c] = cub(a, b, d, f, w); }
      if (j === 0) q[0][c] = 2 * q[1][c] - q[2][c]; if (j + 2 >= J) q[3][c] = 2 * q[2][c] - q[1][c];
      r[c] = cub(q[0][c], q[1][c], q[2][c], q[3][c], u);
    }
    return r;
  };
  const wid = s => { let w = 0, a = P(s, 0); for (let i = 1; i <= 6; i++) { const b = P(s, i / 6); w += dist(a, b); a = b; } return w; };
  const L = LL.reduce((a, b) => a + b) / J, W = Math.max(wid(0.25), wid(0.5), wid(0.75)), nf = o.nf, ns = o.ns ?? Math.round(clamp(L / 0.8, 8, 56)), a0 = o.a ?? 0.07;
  // границы пучков: случайная ширина, часть борозд глубже (пучки собраны в тяжи)
  const bd = [0], gd = [], tint = [], jit = []; for (let k = 0; k < nf; k++) bd.push(bd[k] + 0.72 + 0.56 * R());
  for (let k = 0; k <= nf; k++) { bd[k] /= bd[nf]; gd.push(k % 4 === 0 ? 0.9 + 0.5 * R() : 0.35 + 0.6 * R()); tint.push(R()); jit.push(R() - 0.5); }
  const fine = o.q ?? 1, X = fine ? [0, 0.2, 0.5, 0.8] : [0, 0.28, 0.72], cols = [], rimF = fine ? [0, 0.07, 0.28, 0.62] : [0, 0.12, 0.5], nr = rimF.length;
  if (!o.belly) for (const f of rimF) cols.push({ r: f, side: 0, k: 0, w: 0.7, dk: 0 });
  for (let k = 0; k < nf; k++) for (const x of X) { const q = Math.min(x, 1 - x) * 2; cols.push({ b: mix(bd[k], bd[k + 1], x), k, w: 1 - (1 - q) ** 2.4, g: x === 0 ? gd[k] : x < 0.5 ? gd[k] : gd[k + 1] }); }
  cols.push({ b: 1, k: nf - 1, w: 0, g: gd[nf] });
  if (!o.belly) for (const f of rimF.slice().reverse()) cols.push({ r: f, side: 1, k: nf - 1, w: 0.7 });
  const T = cols.length, bs = []; { const nb = Math.max(4, Math.round(T / (o.bot ?? (fine ? 8 : 5)))); for (let i = 1; i < nb; i++) { const c = Math.round(mix(0, T - 1, o.belly ? i / nb : i / nb)); if (c > 0 && c < T - 1 && c !== bs[bs.length - 1]) bs.push(c); } if (!o.belly) { if (bs[0] > 2) bs.unshift(2); if (bs[bs.length - 1] < T - 3) bs.push(T - 3); } bs.reverse(); }
  const rsw = Math.min(0.3, (o.rs ?? 0.5) / L), sr = o.loop ? [] : (fine ? [0, 0.1, 0.42] : [0, 0.3]).map(f => f * rsw), rows = o.loop ? Array.from({ length: ns }, (_, i) => i / ns) : [...sr, ...Array.from({ length: ns + 1 }, (_, i) => mix(rsw, 1 - rsw, i / ns)), ...sr.map(v => 1 - v).reverse()], S = rows.length, Rn = T + bs.length;
  const pg = new Float64Array(S * T * 3), tg = new Float64Array(S * T), sg = new Float64Array(S * T);
  for (let i = 0; i < S; i++) {
    const rw = Math.min(0.32, (o.rt ?? 0.35) / Math.max(0.3, wid(rows[i])));
    for (let c = 0; c < T; c++) { const q = cols[c]; let t = q.r != null ? (q.side ? 1 - q.r * rw : q.r * rw) : o.belly ? (1 - Math.cos(Math.PI * q.b)) / 2 : rw + (1 - 2 * rw) * q.b; const a = o.s0 ? o.s0(t) / L : 0, b = 1 - (o.s1 ? o.s1(t) / L : 0), s = mix(a, b, rows[i]), p = P(s, t), e = i * T + c; pg.set(p, e * 3); tg[e] = t; sg[e] = s; }
  }
  // нормали опорной поверхности
  const ng = new Float64Array(S * T * 3), G = (i, c) => { const e = (i * T + c) * 3; return [pg[e], pg[e + 1], pg[e + 2]]; };
  for (let i = 0; i < S; i++) for (let c = 0; c < T; c++) { const u = o.loop ? sub(G((i + 1) % S, c), G((i + S - 1) % S, c)) : sub(G(Math.min(S - 1, i + 1), c), G(Math.max(0, i - 1), c)), v = sub(G(i, Math.min(T - 1, c + 1)), G(i, Math.max(0, c - 1))); ng.set(norm(cross(u, v)), (i * T + c) * 3); }
  const mi = (S >> 1) * T + (T >> 1), mp = [pg[mi * 3], pg[mi * 3 + 1], pg[mi * 3 + 2]], ref = typeof o.out === 'function' ? o.out(mp) : o.out || [mp[0], 0, mp[2] + 1.5], sgn = ng[mi * 3] * ref[0] + ng[mi * 3 + 1] * ref[1] + ng[mi * 3 + 2] * ref[2] < 0 ? -1 : 1;
  const V = S * Rn, pos = new Float32Array(V * 3), uv = new Float32Array(V * 2), col = new Float32Array(V * 3), hs = new Float32Array(S * T), capD = o.cap ?? 0.45, u0 = R() * 9, v0 = R() * 9, D = typeof o.d === 'function' ? o.d : () => o.d ?? 0.12;
  for (let i = 0; i < S; i++) for (let c = 0; c < T; c++) {
    const e = i * T + c, q = cols[c], s = sg[e], t = tg[e], r = rows[i], p = G(i, c), n = [ng[e * 3] * sgn, ng[e * 3 + 1] * sgn, ng[e * 3 + 2] * sgn];
    const rw = o.belly ? 0 : tg[i * T + nr] || 0.1, pe = o.belly ? 0 : 1 - clamp(Math.min(t, 1 - t) / rw), pt = o.belly ? Math.sqrt(Math.max(0, 4 * t * (1 - t))) : Math.sqrt(1 - pe * pe), se = o.loop ? 0 : 1 - clamp(Math.min(r, 1 - r) / rsw), ps = Math.sqrt(1 - se * se);
    let H = o.h(s, t, p); if (capD < 9) { const room = -(o.env || bodyS)(p[0], p[1], p[2]) - capD; if (o.fill) H = mix(H, room, o.fill); H = Math.max(o.min ?? 0.2, smin(H, room, 0.35)); }
    let ten = o.ten ? clamp(o.ten(s + (o.tj ?? 0.06) * jit[q.k], t, p)) : 0; ten = ten * ten * (3 - 2 * ten);
    const sl = (o.loop ? Math.abs(2 * s - 1) / 2 : s) * L, wv = noise(q.k * 1.37 + (o.seed ?? 1) * 3.1, sl * 0.16, 2.2), am = a0 * (1 + 0.5 * wv) * mix(1, 0.4, ten);
    H *= pt * ps; H += (-am * (q.g ?? 0.5) * (1 - q.w) + am * 0.5 * (tint[q.k] - 0.4)) * ps * Math.min(1, pt * 1.6); hs[e] = H;
    for (let k = 0; k < 3; k++) pos[(i * Rn + c) * 3 + k] = p[k] + n[k] * H;
    const v = (o.loop ? Math.abs(2 * s - 1) / 2 : s) * mix(LL[Math.min(J - 1, Math.floor(t * (J - 1)))], LL[Math.min(J - 1, Math.ceil(t * (J - 1)))], (t * (J - 1)) % 1) + v0; uv[(i * Rn + c) * 2] = t * W + u0; uv[(i * Rn + c) * 2 + 1] = v * (o.vs ?? 0.6);
    const m = clamp(0.5 + 0.32 * (tint[q.k] - 0.5) + 0.35 * noise(q.k * 0.7, sl * 0.22, 7.7) + (o.tone ?? 0)), base = m < 0.5 ? mixC(MUS[0], MUS[1], m * 2) : mixC(MUS[1], MUS[2], m * 2 - 1), tc = mixC(TEN, TEN2, 0.5 * tint[q.k]), g = 1 - (0.34 - 0.18 * ten) * (1 - q.w) * (q.g ?? 0.3);
    const cc = mixC(base, tc, ten); for (let k = 0; k < 3; k++) col[(i * Rn + c) * 3 + k] = cc[k] * g ** (k ? 1.3 : 1);
  }
  for (let i = 0; i < S; i++) bs.forEach((c, j) => {
    const e = i * T + c, x = i * Rn + T + j, s = sg[e], t = tg[e], r = rows[i], rw = o.belly ? 0 : tg[i * T + nr] || 0.1, pe = o.belly ? 0 : 1 - clamp(Math.min(t, 1 - t) / rw), pt = o.belly ? Math.sqrt(Math.max(0, 4 * t * (1 - t))) : Math.sqrt(1 - pe * pe), se = o.loop ? 0 : 1 - clamp(Math.min(r, 1 - r) / rsw), H = D(s, t) * pt * Math.sqrt(1 - se * se);
    for (let k = 0; k < 3; k++) { pos[x * 3 + k] = pg[e * 3 + k] - ng[e * 3 + k] * sgn * H; col[x * 3 + k] = col[(i * Rn + c) * 3 + k]; }
    uv[x * 2] = uv[(i * Rn + c) * 2] + 1.7; uv[x * 2 + 1] = uv[(i * Rn + c) * 2 + 1];
  });
  const idx = [], N = o.loop ? S : S - 1;
  for (let i = 0; i < N; i++) for (let j = 0; j < Rn; j++) { const a = i * Rn + j, b = i * Rn + (j + 1) % Rn, i2 = (i + 1) % S, c = i2 * Rn + j, d = i2 * Rn + (j + 1) % Rn; if (sgn > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
  if (!o.loop) for (const [i, fl] of [[0, sgn > 0], [S - 1, sgn < 0]]) {
    const V3 = c => { const e = (i * Rn + c) * 3; return [pos[e], pos[e + 1], pos[e + 2]]; }, bot = [[0, 0], ...bs.map((c, j) => [c, T + j]).reverse(), [T - 1, T - 1]]; let gap = 0;
    for (let q = 0; q < bot.length - 1; q++) { const [c0, a] = bot[q], [c1, b] = bot[q + 1], A = V3(a), B = V3(b), l = dist(A, B) || 1; for (let c = c0 + 1; c < c1; c++) gap = Math.max(gap, Math.hypot(...cross(sub(V3(c), A), sub(B, A))) / l); }
    const b0 = i * Rn, tri3 = (a, b, c) => (fl ? idx.push(b0 + a, b0 + b, b0 + c) : idx.push(b0 + a, b0 + c, b0 + b)); if (gap > 0.004) for (let q = 0; q < bot.length - 1; q++) { const [c0, a] = bot[q], [c1, b] = bot[q + 1]; for (let c = c0; c < c1; c++) if (c !== a) tri3(a, c, c + 1); if (c1 !== b) tri3(a, c1, b); }
  }
  return { pos, uv, col, idx, nor: normals(pos, idx), solid: { S, T, Rn, bs }, P, L };
}
/** Веретено вдоль пути: w — полуширина, h/d — выпуклость наружу/внутрь (массивы по длине), n — направление наружу. */
function belly(path, w, h, d, o = {}) {
  const N = 14, c = spline(path, N), tb = a => (Array.isArray(a) ? table(a.map((v, i) => [i / (a.length - 1), v])) : () => a), wf = tb(w), hf = tb(h), df = tb(d), g = [[], [], [], [], []];
  c.forEach((p, i) => { const t = norm(sub(c[Math.min(N, i + 1)], c[Math.max(0, i - 1)])); let n = typeof o.n === 'function' ? o.n(p, i / N) : o.n || gradient(bodyS, ...p, 0.3).slice(0, 3); n = norm(sub(n, mul(t, dot(n, t)))); const b = cross(t, n); for (let j = 0; j < 5; j++) g[j].push(add(p, mul(b, wf(i / N) * (j - 2) / 2))); });
  const mid = c[N >> 1], out = typeof o.n === 'function' ? o.n(mid, 0.5) : o.n || gradient(bodyS, ...mid, 0.3).slice(0, 3);
  return sheet({ belly: true, rs: 0.5, nf: 9, bot: 2.2, ...o, g, out, h: s => hf(s), d: s => df(s) });
}
function normals(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const e of [a, b, c]) { n[e] += x; n[e + 1] += y; n[e + 2] += z; } }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; } return n;
}

// ───────────────────────── затенение от соседей: воксельная занятость слоя ─────────────────────────
const VX = 0.4, VO = [-1.2, 78, -15], VN = [54, 250, 72];
function occupancy(parts) {
  let A = new Float32Array(VN[0] * VN[1] * VN[2]); const S1 = VN[0], S2 = VN[0] * VN[1], put = (x, y, z) => { const i = Math.round((x - VO[0]) / VX), j = Math.round((y - VO[1]) / VX), k = Math.round((z - VO[2]) / VX); if (i >= 0 && j >= 0 && k >= 0 && i < VN[0] && j < VN[1] && k < VN[2]) A[i + j * S1 + k * S2] = 1; };
  for (const { pos, solid: q } of parts) { if (!q) continue; const nb = q.bs.length; for (let i = 0; i < q.S - 1; i++) for (let j = 0; j < nb; j++) { const c0 = q.bs[j], c1 = j + 1 < nb ? q.bs[j + 1] : 0; for (let c = c1; c <= c0; c += 2) { const a = (i * q.Rn + c) * 3, b = (i * q.Rn + q.T + j) * 3, a2 = a + q.Rn * 3, b2 = b + q.Rn * 3, th = Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]), n = Math.min(8, Math.ceil(th / 0.35) + 1); if (th > 6) continue; for (let e = 0; e <= 1; e += 0.5) for (let k = 0; k <= n; k++) { const u = k / n; put(mix(mix(pos[a], pos[a2], e), mix(pos[b], pos[b2], e), u), mix(mix(pos[a + 1], pos[a2 + 1], e), mix(pos[b + 1], pos[b2 + 1], e), u), mix(mix(pos[a + 2], pos[a2 + 2], e), mix(pos[b + 2], pos[b2 + 2], e), u)); } } } }
  for (const st of [1, S1, S2]) { const B = new Float32Array(A.length); for (let i = st; i < A.length - st; i++) B[i] = (A[i - st] + 2 * A[i] + A[i + st]) / 4; A = B; }
  return (x, y, z) => { const fx = (Math.abs(x) - VO[0]) / VX, fy = (y - VO[1]) / VX, fz = (z - VO[2]) / VX, i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz); if (i < 0 || j < 0 || k < 0 || i > VN[0] - 2 || j > VN[1] - 2 || k > VN[2] - 2) return 0; const u = fx - i, v = fy - j, w = fz - k, q = i + j * S1 + k * S2, l = (a, b, t) => a + (b - a) * t; return l(l(l(A[q], A[q + 1], u), l(A[q + S1], A[q + S1 + 1], u), v), l(l(A[q + S2], A[q + S2 + 1], u), l(A[q + S1 + S2], A[q + S1 + S2 + 1], u), v), w); };
}
function shade(p, occ, k = 0.62) {
  const { pos, nor, col } = p, n = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], N = [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]], a = norm(Math.abs(N[1]) < 0.9 ? cross(N, [0, 1, 0]) : cross(N, [1, 0, 0])), b = cross(N, a); let o = 0;
    for (let q = 0; q < 5; q++) { const c = q ? Math.cos(q * Math.PI / 2 + 0.4) * 1.05 : 0, s = q ? Math.sin(q * Math.PI / 2 + 0.4) * 1.05 : 0, d = norm([N[0] + a[0] * c + b[0] * s, N[1] + a[1] * c + b[1] * s, N[2] + a[2] * c + b[2] * s]); o += (q ? 0.18 : 0.28) * Math.min(1, 0.55 * occ(x + d[0] * 0.8, y + d[1] * 0.8, z + d[2] * 0.8) + 0.4 * occ(x + d[0] * 1.4, y + d[1] * 1.4, z + d[2] * 1.4) + 0.3 * occ(x + d[0] * 2.3, y + d[1] * 2.3, z + d[2] * 2.3)); }
    const f = 1 - k * clamp(o * 1.25); col[i * 3] *= f; col[i * 3 + 1] *= f ** 1.25; col[i * 3 + 2] *= f ** 1.25;
  }
}
function toGeom(list, mo) {
  let nv = 0, ni = 0; for (const p of list) { nv += p.pos.length / 3; ni += p.idx.length; }
  const g = new THREE.BufferGeometry(), A = { pos: new Float32Array(nv * 3), nor: new Float32Array(nv * 3), col: new Float32Array(nv * 3), uv: new Float32Array(nv * 2) }, I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let b = 0, q = 0;
  for (const p of list) { for (const k in A) A[k].set(p[k], b * (k === 'uv' ? 2 : 3)); for (const v of p.idx) I[q++] = v + b; b += p.pos.length / 3; }
  g.setAttribute('position', new THREE.BufferAttribute(A.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(A.nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(A.col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(A.uv, 2)); g.setIndex(new THREE.BufferAttribute(I, 1));
  if (mo) { const m = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) m.set(mo(A.pos[i * 3], A.pos[i * 3 + 1], A.pos[i * 3 + 2]), i * 3); g.morphAttributes.position = [new THREE.BufferAttribute(m, 3)]; g.morphTargetsRelative = true; }
  return g;
}

// ───────────────────────── поверхности-ориентиры ─────────────────────────
const deep = (p, d) => project(bodyS, p, -d);                                             // точка на глубине d под кожей
const rib = (y, th, off = 1.0) => thoraxPoint(y, th, 1, off);                               // наружная поверхность рёбер
const ribY = (i, th) => mix(RIBS[i].yb - 0.5, RIBS[i].yf, clamp((th - 33) / (RIBS[i].th - 33)) ** 1.12); // высота ребра i на угле th
const onRib = (i, th, off = 1.0, dy = 0) => rib(ribY(i, th) + dy, th, off);
/** Брюшная стенка: точка на слое off над полостью живота; th как в thoraxPoint. */
const wall = (y, th, off) => { const [a, zf, zb] = abdomenTab(y), t = th * Math.PI / 180, s = Math.sin(t), c = Math.cos(t), p = 0.833; return [(a + off) * Math.abs(s) ** p, y, (zf + zb) / 2 - ((zf - zb) / 2 + off) * Math.sign(c) * Math.abs(c) ** p]; };
/** Передняя точка брюшной стенки с заданным x. */
const wallX = (x, y, off) => { const [a, zf, zb] = abdomenTab(y), e = 1 - Math.min(0.999, Math.abs(x) / (a + off)) ** 2.4; return [x, y, (zf + zb) / 2 + ((zf - zb) / 2 + off) * e ** (1 / 2.4)]; };
const ribX = (x, y, off = 1.0) => { const [a, zf, zb] = thoraxTab(y), e = 1 - Math.min(0.999, Math.abs(x) / (a + off)) ** 2.27; return [x, y, (zf + zb) / 2 + ((zf - zb) / 2 + off) * e ** (1 / 2.27)]; };

export async function build(ctx) {
  const bag = [], put = (id, layer, parts, o = {}) => bag.push({ id, layer, parts: [].concat(parts), o });

  await ctx.step('Мышцы груди');
  // большая грудная: ключичная часть лежит поверх грудино-рёберной у прикрепления; нижние пучки подворачиваются вверх (подмышечная складка)
  put('m-pec-major', 1, [
    sheet({ seed: 1, nf: 9, a: 0.09, rt: 0.8, rs: 0.6, h: (s, t) => (0.9 + 0.9 * Math.sin(Math.PI * clamp(s * 0.95 + 0.05)) ** 0.8) * (0.16 + 0.84 * smooth(0, 0.2, s)) - 0.3 * smooth(0.75, 1, s), ten: (s, t) => smooth(0.8, 0.95, s) + smooth(0.06, 0, s), g: [
      [[2.3, 142.75, 5.0], [5.6, 140.9, 6.2], [9.6, 138.6, 6.0], [13.6, 136.7, 3.9], [16.6, 135.2, 1.3], [18.7, 133.8, -0.6]],
      [[4.7, 143.35, 4.75], [7.6, 141.4, 5.8], [11.2, 139.1, 5.2], [14.5, 137.1, 3.0], [16.9, 135.9, 0.9], [18.7, 134.6, -0.6]],
      [[6.9, 143.95, 3.65], [9.8, 141.9, 4.9], [12.8, 139.7, 4.0], [15.4, 137.7, 2.1], [17.3, 136.5, 0.5], [18.7, 135.5, -0.6]],
      [[9.4, 144.35, 1.75], [11.9, 142.3, 3.4], [14.0, 140.4, 2.9], [16.0, 138.4, 1.3], [17.6, 137.2, 0.1], [18.7, 136.3, -0.6]]] }),
    sheet({ seed: 2, nf: 21, a: 0.1, rt: 1.0, rs: 0.7, d: 0.25, h: (s, t) => (0.7 + 1.5 * Math.sin(Math.PI * clamp(s * 0.9 + 0.1)) ** 0.75) * (0.1 + 0.9 * smooth(-0.02, 0.24, s)) * (1 - 0.25 * smooth(0.12, 0, t)) - 0.6 * smooth(0.75, 1, s), ten: (s, t) => smooth(0.8, 0.95, s) + smooth(0.06, 0.0, s), s0: t => 0.3 * Math.abs(Math.sin(t * Math.PI * 5.5)), g: [
      [[0.95, 142.4, 5.55], [5.2, 141.4, 5.75], [9.4, 139.4, 5.65], [13.4, 137.0, 3.5], [16.4, 135.1, 0.7], [18.6, 134.4, -0.9]],
      [[0.72, 138.0, 7.55], [4.8, 137.2, 7.3], [9.0, 135.6, 6.7], [13.0, 134.2, 4.6], [16.2, 134.4, 1.2], [18.6, 135.0, -0.95]],
      [[0.75, 134.0, 8.35], [4.6, 133.6, 8.0], [9.0, 132.6, 7.1], [13.0, 132.4, 4.7], [16.1, 133.8, 1.2], [18.6, 135.7, -1.0]],
      [[0.95, 130.2, 9.1], [4.6, 129.9, 8.75], [9.0, 129.7, 7.5], [13.0, 130.6, 4.6], [16.0, 133.2, 1.1], [18.6, 136.4, -1.05]],
      [[1.7, 127.0, 9.55], [5.2, 126.8, 9.4], [9.2, 127.3, 7.75], [13.0, 129.2, 4.2], [15.9, 132.8, 0.8], [18.6, 137.0, -1.1]],
      [[3.3, 124.9, 9.8], [6.4, 125.1, 9.25], [9.6, 126.1, 7.5], [13.1, 128.4, 3.6], [15.9, 132.5, 0.4], [18.6, 137.5, -1.1]]] }),
  ], { mo: breatheTrunk, pin: [8, 133, 9.4] });
  // малая грудная: три зубца от III–V рёбер к клювовидному отростку
  put('m-pec-minor', 2, [[3, 143, 141.3, 0], [4, 138, 141.0, 1], [5, 133, 140.7, 2]].map(([i, th, y, k]) => { const a = onRib(i, th, 1.05), c = [14.3 - k * 0.12, y, 1.3 - k * 0.2]; return belly([a, add(mix3(a, c, 0.45), [0.35, 0, 0.42]), add(mix3(a, c, 0.8), [0.1, 0, 0.35]), c], [0.7, 1.4, 0.85, 0.4], [0.15, 0.34, 0.32, 0.2], [0.1, 0.18, 0.2, 0.15], { seed: 11 + k, q: 0, nf: 7, ten: s => smooth(0.82, 0.97, s) + smooth(0.08, 0, s), cap: 2.2, n: norm([0.45, 0.15, 0.85]) }); }), { mo: breatheTrunk });
  // передняя зубчатая: девять зубцов от рёбер к медиальному краю лопатки
  const serTip = [0, 100, 118, 128, 134, 133, 127.5, 120, 111, 100], serIn = [0, 142.6, 141.6, 139.0, 136.4, 133.6, 131.6, 130.2, 129.2, 128.3];
  put('m-serratus', 1, [1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => {
    const th = serTip[i], edge = (dt, w0, w1) => { const p = []; for (let k = 0; k <= 7; k++) { const u = k / 7, a = mix(th, 40, u), w = mix(w0, w1, smooth(0, 0.3, u)) * mix(1, i > 4 ? 0.55 : 0.85, smooth(0.45, 1, u)), y = mix(ribY(i, a), serIn[i], smooth(0.35, 1, u)); p.push(rib(y + 0.15 + dt * w, a, 0.95 + 0.35 * smooth(0.55, 0.9, u))); } return p; };
    return sheet({ seed: 20 + i, nf: 5, a: 0.08, rt: 0.6, rs: 1.0, ns: 11, bot: 7, g: [edge(-1, 0.3, 1.6), edge(0, 1, 1), edge(1, 0.3, 1.45)], h: s => 0.3 + 0.95 * smooth(0, 0.16, s) * (1 - 0.78 * smooth(0.35, 0.65, s)), d: 0.1, ten: s => 0.4 * smooth(0.04, 0, s), cap: 0.5 });
  }), { mo: breatheTrunk, pin: rib(125.5, 116, 1.9) });

  await ctx.step('Мышцы живота');
  // наружная косая: зубцы от V–XII рёбер; пучки вниз и медиально; светлый апоневроз до края прямой мышцы, снизу — паховая связка
  const eo = [[5, 126], [6, 119], [7, 111], [8, 101], [9, 90.5], [10, 80], [11, 68], [12, 52]];
  const eoEnd = [[8.1, 123.4], [7.2, 116.6], [6.6, 109.0], [5.6, 101.6], [3.9, 95.4], [2.4, 91.9]];
  const eg = [], EO = 1.0;
  eo.forEach(([i, th], k) => {
    const a = i < 12 ? onRib(i, th, 0.95, -1.2) : rib(114.6, 50, 1.2);
    if (k < 5) { const e = wallX(...eoEnd[k], EO); eg.push([a, layer(a, e, 0.33, EO), layer(a, e, 0.66, EO), e]); }
    else if (k === 5) { const e = [2.7, 91.9, 5.7]; eg.push([a, wall(108.6, 103, EO + 0.1), wall(102.5, 118, EO), wallX(6.6, 97.0, EO), e]); const e2 = [7.4, 95.2, 5.9], a2 = rib(112.8, 75, 0.95); eg.push([a2, wall(108.2, 94, EO + 0.15), wall(103.0, 106, EO), [9.6, 98.6, 6.2], e2]); }
    else if (k === 6) { eg.push([a, wall(109.6, 81, EO + 0.2), wall(105.0, 92, EO + 0.3), [12.3, 99.9, 5.1]]); }
    else { eg.push([rib(113.4, 60, 1.1), wall(110.5, 68, EO + 0.2), wall(107.0, 76, EO + 0.4), [14.0, 104.6, 0.3]]); eg.push([a, wall(111, 56, EO + 0.2), wall(108, 60, EO + 0.4), [13.6, 105.3, -3.6]]); }
  });
  const nG = eg.length - 1, digit = t => { const f = t * nG; return f > 7 ? 0 : (f < 5 || f > 6 ? 1 : 0.4) * Math.abs(Math.sin(Math.PI * f)) ** 0.8; };
  put('m-ext-oblique', 1, sheet({ seed: 40, nf: 33, a: 0.09, rt: 0.6, rs: 0.6, ns: 30, g: eg, s0: t => 1.7 * digit(t), h: (s, t, p) => (0.42 + 0.85 * smooth(0.02, 0.3, s)) * mix(1, 0.32, apo(p)) + 0.25 * Math.exp(-(((p[1] - 106.5) / 2.6) ** 2)) * smooth(9, 12.5, p[0]), d: 0.05, ten: (s, t, p) => apo([p[0] + 0, p[1], p[2]]), tj: 0, min: 0.18 }), { mo: breatheTrunk, pin: [13.2, 110, 5.5] });
  // прямая мышца живота с сухожильными перемычками
  const rm = table([[91.6, 0.12], [98, 0.18], [103, 0.32], [105, 0.6], [107, 0.45], [112, 0.5], [118, 0.62], [122, 0.75], [127, 1.0]]), rl = table([[91.6, 2.5], [96, 4.2], [101, 5.9], [107, 6.9], [113, 7.3], [119, 8.0], [123, 8.8], [128, 9.7]]), rz = (x, y) => { const w = wallX(x, y, 0.6), r = ribX(x, Math.max(y, 112), 0.95); return y > 112 ? Math.max(w[2], mix(w[2], r[2], smooth(114, 123, y))) : y < 95 ? mix(5.35, w[2], smooth(91.6, 95, y)) : w[2]; };
  const inter = [121.0, 114.6, 108.0], ix = (t, k) => inter[k] + 0.55 * Math.sin(t * 9 + k * 2.1) + (k ? -0.8 : 0.9) * (t - 0.4), cut = (t, y) => { let m = 0; for (let k = 0; k < 3; k++) m = Math.max(m, Math.exp(-(((y - ix(t, k)) / 0.5) ** 2))); return Math.max(m, 0.75 * smooth(0.35, 0.7, t) * Math.exp(-(((y - 101.2 - 0.4 * Math.sin(t * 8)) / 0.42) ** 2))); };
  put('m-rectus-abd', 1, sheet({ seed: 50, nf: 9, a: 0.07, ns: 70, rt: 1.3, rs: 0.8, d: 0.03, g: [0, 0.25, 0.5, 0.75, 1].map(t => Array.from({ length: 13 }, (_, i) => { const y = mix(91.6, 127.2 + 2.2 * t, i / 12), x = mix(rm(y), rl(y), t); return [x, y, rz(x, y)]; })),
    h: (s, t, p) => (1.55 - 0.45 * smooth(100, 92, p[1]) - 1.2 * smooth(121.5, 126.5, p[1])) * (1 - 0.42 * cut(t, p[1])), ten: (s, t, p) => 0.85 * cut(t, p[1]) + smooth(94.5, 91.6, p[1]), tj: 0 }), { mo: breatheTrunk, pin: [4, 111, 10] });
  // белая линия с пупочным кольцом, полулунные линии и задняя пластинка влагалища
  const lw = table([[90.8, 0.3], [97, 0.36], [103, 0.58], [105, 0.95], [107, 0.75], [114, 0.88], [120, 1.02], [123, 1.12], [125.4, 0.92], [127.4, 0.35]]), navel = (x, y) => Math.hypot(x, (y - 105) * 0.8), lz = (x, y) => mix(rz(x, y), 9.12 - 0.5 * x * x, smooth(122.6, 125.4, y));
  put('linea-alba', 1, [sheet({ seed: 60, nf: 8, a: 0.035, ns: 46, rt: 0.45, rs: 1.6, vs: 0.3, d: 0.12, cap: 0.55, min: 0.03, g: [-1, -0.5, 0, 0.5, 1].map(t => Array.from({ length: 17 }, (_, i) => { const y = mix(90.8, 127.4, i / 16), x = t * lw(y); return [x, y, lz(x, y)]; })), out: [0, 0, 1], h: (s, t, p) => { const n = navel(p[0], p[1]); return (0.32 + 0.1 * smooth(98, 92, p[1])) * (1 - 0.72 * smooth(121.5, 126.5, p[1])) + 0.5 * smooth(1.0, 0.62, n) * smooth(0.12, 0.5, n) - 0.3 * smooth(0.45, 0.1, n); }, ten: () => 1 })], { mo: breatheTrunk, mat: 'tendon', pin: [0, 117, 10] });
  put('linea-alba', 3, [...[1, -1].map(sd => sheet({ seed: 61, q: 0, nf: 6, vs: 0.13, a: 0.02, rt: 0.2, rs: 0.3, ns: 20, bot: 3, d: 0.05, cap: 99, out: [0, 0, 1], g: [0, 0.33, 0.66, 1].map(t => [98.6, 104, 110, 116, 121.5].map((y, i) => { const x = mix(0.2, rl(y) + 0.3, t), q = wallX(x, y + (i ? 0 : 1.6 * Math.sin(t * Math.PI) - 0.8), 0.5); q[0] *= sd; return q; })), h: () => 0.04, ten: () => 1 }))], { mo: breatheTrunk, mat: 'tendon' });

  await ctx.step('Мышцы спины');
  const D = (x, y, z, d = 1.0) => deep([x, y, z], d), spT = (y, x = 0.15, o = 0.3) => [x, y, spZ(y) - o];
  // трапециевидная: затылок – выйная связка – Т12 → ключица, акромион, ость лопатки; сухожильное зеркало у С7
  put('m-trapezius', 1, sheet({ seed: 70, nf: 36, a: 0.09, rt: 0.5, rs: 0.3, ns: 29, d: 0.15, g: [
    [[2.6, 163.0, -9.3], [3.0, 161.2, -8.3], [3.6, 159.6, -6.7], D(4.1, 157.2, -6, 0.9), D(4.9, 154.0, -4.0, 1.05), D(6.8, 150.6, -2.0, 1.35), D(9.4, 147.9, -0.8, 1.5), [11.4, 145.0, -0.55]],
    [[1.3, 163.1, -9.75], [1.6, 161.2, -8.9], [2.2, 159.6, -7.5], D(3.0, 157.2, -7, 0.9), D(4.0, 153.8, -5.6, 1.0), D(6.3, 150.4, -4.2, 1.3), D(10.4, 148.2, -2.6, 1.5), [14.8, 144.85, -2.2]],
    [[0.06, 162.9, -9.95], [0.25, 161.0, -9.15], [0.7, 159.4, -7.9], D(1.7, 157.0, -7, 0.85), D(2.9, 153.2, -6.4, 0.95), D(5.8, 149.8, -5.8, 1.25), D(11.0, 147.4, -4.0, 1.4), [16.6, 144.25, -3.3]],
    [D(0.06, 157.2, -7, 0.75), D(1.4, 154.8, -6.6, 0.8), D(3.1, 151.8, -6.6, 0.95), D(6.0, 148.8, -6.2, 1.2), D(11.4, 146.1, -5, 1.35), [17.0, 144.05, -4.4]],
    [spT(152, 0.03, 0.7), D(2.6, 149.8, -7, 0.9), D(6, 147.6, -7, 1.2), D(11.5, 145.4, -5.8, 1.3), [16.6, 143.95, -5.6]],
    [spT(146.9, 0.03, 0.45), D(4, 146, -9, 1), D(8.5, 145, -8.6, 1.1), [14.8, 143.35, -6.2]],
    [spT(141.6, 0.03, 0.7), D(4, 142.2, -12, 1), D(8, 142.9, -11.5, 1.0), [12.4, 142.3, -8.75]],
    [spT(135.8, 0.03, 0.65), D(3.5, 137.8, -13.5, 0.95), D(6.5, 139.8, -13, 0.9), [10.6, 141.6, -10.4]],
    [spT(130.2, 0.03, 0.55), D(3.2, 133.4, -13.7, 0.95), D(6.0, 137.8, -13.2, 0.9), [9.2, 141.0, -11.3]],
    [spT(122.8, 0.03, 0.55), D(2.9, 128.5, -13.4, 0.9), D(5.6, 135.4, -13.4, 0.9), [8.3, 140.65, -11.65]],
    [spT(116.2, 0.03, 0.55), D(2.3, 123.5, -12.8, 0.8), D(4.9, 132.6, -13.6, 0.85), [7.6, 140.1, -11.75]]],
    h: (s, t) => (0.35 + (t < 0.5 ? 0.95 * Math.sin(Math.PI * clamp(s)) * smooth(0.52, 0.22, t) + 0.35 * smooth(0, 0.3, s) : 0.35 * smooth(0, 0.3, s))) * (1 - 0.72 * smooth(0.86, 1, s)), min: 0.1, tj: 0.05,
    ten: (s, t) => { const g = Math.exp(-(((t - 0.5) / 0.105) ** 2)); return 1.25 * smooth(0.05 + 0.24 * g, 0.24 * g - 0.03, s) + smooth(0.92, 0.985, s) + smooth(0.935, 1, t) * smooth(0.2, 0.08, s); } }), { pin: [5, 147.6, -6.4] });
  // широчайшая: грудопоясничная фасция → мышечная часть → плоское сухожилие в межбугорковой борозде
  const xm = table([[92, 9.6], [103, 8.9], [106, 7.6], [110, 5.9], [116, 3.4], [122, 1.4], [128, 0.8]]), ltT = (s, t, p) => 1 - smooth(xm(p[1]) - 0.5, xm(p[1]) + 0.8, p[0]);
  put('m-latissimus', 1, sheet({ seed: 71, nf: 31, a: 0.09, rt: 0.6, rs: 0.3, ns: 32, d: 0.1, min: 0.16, tj: 0, g: [
    [spT(127.5, 0.03, 0), D(4.5, 128.9, -13.3, 1.15), [8.9, 130.6, -12.42], D(12.4, 131.7, -10, 1.35), [15.4, 132.9, -5.3], [17.5, 135.2, -1.9], [18.2, 136.5, -0.85]],
    [spT(122.8, 0.03, 0.05), D(4, 123.8, -12.7, 1.12), [8.7, 127.4, -12.32], D(12.4, 129.0, -9.4, 1.3), [15.6, 131.6, -4.8], [17.6, 134.6, -1.75], [18.3, 135.9, -0.8]],
    [spT(116.4, 0.03, 0.15), D(3.6, 118.4, -11.8, 0.95), D(8.2, 121.6, -11.2, 0.95), D(12.6, 125.8, -8.6, 1.3), [15.7, 130.4, -4.4], [17.7, 134.0, -1.65], [18.4, 135.4, -0.8]],
    [spT(110.4, 0.03, 0.6), D(4, 113.0, -11, 0.7), D(8.6, 117.2, -10.4, 0.95), D(13.0, 122.8, -7, 1.25), [15.7, 129.2, -4.1], [17.7, 133.4, -1.7], [18.5, 134.9, -0.85]],
    [spT(104.0, 0.03, 1.15), D(4.2, 107.2, -10.5, 0.7), D(9, 112.6, -9.3, 0.9), D(13.3, 119.6, -5.6, 1.15), [15.6, 127.6, -3.6], [17.6, 132.6, -1.5], [18.5, 134.3, -0.8]],
    [[0.03, 95.0, -10.75], [2.9, 98.4, -10.5], [6.4, 103.4, -9.35], D(10.6, 110.2, -8.2, 0.8), D(13.8, 117.4, -4.1, 1.1), [15.5, 126.4, -3.0], [17.5, 131.9, -1.3], [18.4, 133.8, -0.8]],
    [[0.03, 88.3, -9.3], [1.9, 91.0, -10.4], [3.6, 95.6, -10.5], [6.0, 101.0, -9.2], [10.9, 105.4, -7.1], D(13.6, 112.6, -4.0, 0.8), D(14.7, 119.8, -2.4, 1.0), [15.5, 126.6, -2.2], [17.3, 131.4, -1.1], [18.3, 133.3, -0.8]]],
    h: (s, t, p) => mix(0.2 + 0.25 * smooth(4.5, 6.5, p[0]) + 0.75 * smooth(0.2, 0.55, s) * smooth(1, 0.8, s) + 0.45 * smooth(0.7, 1, t) * smooth(0.45, 0.7, s) * smooth(1, 0.85, s), 0.22, ltT(s, t, p)), ten: (s, t, p) => ltT(s, t, p) + smooth(0.9, 0.97, s) }), { mo: breatheTrunk, pin: [12, 122, -9] });
  put('m-rhomboid', 2, sheet({ seed: 72, q: 0, nf: 20, a: 0.08, rt: 0.5, rs: 0.5, ns: 16, cap: 1.15, min: 0.12, h: s => 0.2 + 0.3 * smooth(0, 0.35, s), d: 0.12, ten: s => smooth(0.12, 0.02, s) + smooth(0.95, 1, s), g: [[148.6, 142.4, 7.35, -10.4], [144.6, 139.8, 7.0, -11.4], [140.2, 136.4, 7.35, -11.85], [136.2, 133.0, 7.5, -12.0], [132.6, 129.5, 8.15, -11.95]].map(([y0, y1, x1, z1], k) => { const e = [x1, y1, z1]; return [spT(y0, 0.2, -0.1), D(3.4, mix(y0, y1, 0.42), -13, k ? 1.6 : 1.9), D(5.6, mix(y0, y1, 0.72), -13, 1.6), e]; }) }), { part: 'Большая и малая ромбовидные мышцы', partLat: 'Mm. rhomboidei major et minor' });
  put('m-rhomboid', 2, belly([[3.0, 157.0, -1.4], [4.0, 153.0, -2.8], D(5.3, 148.8, -6, 2.0), D(6.8, 145.6, -8, 1.9), [7.6, 143.0, -9.2]], [0.45, 0.8, 0.95, 0.95, 0.7], [0.3, 0.5, 0.6, 0.55, 0.3], [0.3, 0.45, 0.5, 0.4, 0.2], { seed: 73, q: 0, nf: 8, cap: 1.9, n: [0.62, 0.35, -0.7], ten: s => smooth(0.18, 0.02, s) + smooth(0.95, 1, s) }), { part: 'Мышца, поднимающая лопатку', partLat: 'M. levator scapulae' });
  // выпрямляющая: остистая (+ полуостистая головы), длиннейшая, подвздошно-рёберная
  const back = (x, y, o = 0.95) => { const [a, zf, zb] = thoraxTab(y), e = 1 - (x / (a + o)) ** 2.27; return [x, y, (zf + zb) / 2 - ((zf - zb) / 2 + o) * e ** (1 / 2.27)]; }, nb = [0.12, 0, -1];
  put('m-erector', 2, [
    belly([[0.9, 105, -7.9], [0.85, 112, -8.1], back(1.0, 119, 0.7), back(1.05, 126, 0.75), back(1.1, 133, 0.6), back(1.1, 139, 0.6), [1.2, 144.6, -7.6], [1.25, 150, -5.0], [1.35, 156, -5.3], [1.7, 161.8, -8.2]], [0.55, 0.8, 0.9, 0.92, 0.95, 0.98, 1.05, 1.15, 1.25, 1.0], [0.4, 0.7, 0.8, 0.7, 0.6, 0.5, 0.4, 0.5, 0.8, 0.4], [0.4, 0.6, 0.5, 0.4, 0.4, 0.4, 0.5, 0.6, 0.6, 0.3], { seed: 80, q: 0, nf: 9, ns: 25, cap: 1.45, n: nb, ten: s => smooth(0.05, 0, s) + smooth(0.97, 1, s) }),
    belly([[1.7, 93.6, -8.9], [2.3, 98, -8.6], [2.6, 104, -8.3], [2.75, 110, -8.2], [2.9, 116, -8.9], back(3.2, 122, 1.0), back(3.3, 128, 1.0), back(3.2, 134, 0.95), back(3.0, 140, 0.95), [3.0, 146, -7.3], [2.9, 151, -5.2], [3.5, 156.4, -4.0]], [0.7, 1.35, 1.8, 1.9, 1.8, 1.7, 1.6, 1.45, 1.3, 1.1, 0.85, 0.5], [0.3, 1.1, 1.6, 1.7, 1.6, 1.35, 1.2, 1.1, 0.95, 0.8, 0.6, 0.3], [0.2, 0.45, 0.75, 0.75, 0.7, 0.35, 0.2, 0.2, 0.25, 0.4, 0.4, 0.3], { seed: 81, q: 0, nf: 11, ns: 27, cap: 1.45, n: nb, ten: (s, t) => 0.9 * smooth(0.32 - 0.14 * t, 0.1, s) + smooth(0.97, 1, s) }),
    belly([[3.4, 97.2, -9.2], [4.6, 100.8, -8.8], [5.3, 106, -8.1], [5.8, 112, -7.9], back(6.1, 118, 1.0), back(6.4, 124, 1.0), back(6.4, 130, 1.0), back(6.0, 136, 0.95), back(5.2, 142, 0.95), [4.0, 147.6, -6.0], [3.5, 152.4, -3.7]], [0.5, 1.15, 1.55, 1.65, 1.6, 1.45, 1.35, 1.2, 1.0, 0.7, 0.4], [0.3, 0.9, 1.4, 1.5, 1.3, 1.1, 0.9, 0.75, 0.6, 0.5, 0.3], [0.2, 0.35, 0.5, 0.42, 0.3, 0.15, 0.15, 0.15, 0.2, 0.3, 0.3], { seed: 82, q: 0, nf: 9, ns: 25, cap: 1.45, n: [0.35, 0, -0.93], ten: s => 0.85 * smooth(0.2, 0.06, s) + smooth(0.97, 1, s) })]);
  put('m-quad-lumb', 3, sheet({ seed: 85, q: 0, nf: 9, ns: 18, a: 0.08, rt: 0.8, rs: 0.5, cap: 2.2, out: [0, 0, -1], h: s => 0.18 + 0.12 * Math.sin(Math.PI * s), d: 0.36, ten: s => smooth(0.12, 0, s) + smooth(0.93, 1, s), g: [[[5.0, 102.4, -6.8], [4.4, 108.4, -6.7], [4.0, 115.8, -6.8]], [[7.4, 103.6, -6.95], [6.6, 109, -7.05], [6.1, 116.8, -7.7]], [[10.2, 104.4, -6.5], [8.8, 109.6, -7.15], [8.2, 115.8, -7.9]]] }));

  await ctx.step('Мышцы лопатки');
  put('m-supraspinatus', 2, belly([[8.1, 142.7, -10.0], [10.4, 143.3, -8.0], [13.4, 143.5, -5.4], [16.4, 143.0, -3.2], [18.7, 141.9, -2.2]], [0.7, 1.15, 1.1, 0.75, 0.6], [0.45, 0.95, 0.9, 0.45, 0.25], [0.2, 0.4, 0.4, 0.3, 0.2], { seed: 90, q: 0, nf: 9, cap: 1.5, n: [-0.2, 0.75, -0.6], ten: s => smooth(0.7, 0.86, s) }));
  // под остистой частью дельтовидной мышцы подостная и малая круглая лежат глубже: там их верх опущен на толщину дельты
  const dlt = table([[9.6, 141.9], [11, 140.6], [14.2, 137.2], [19.8, 134.6]]), under = k => (x, y, z) => bodyS(x, y, z) + k * smooth(-0.9, 1.0, y - dlt(x)) * smooth(9.8, 11.4, x);
  put('m-infraspinatus', 2, sheet({ seed: 91, nf: 17, a: 0.1, rt: 0.9, rs: 0.7, ns: 20, d: 0.06, out: BN, env: under(1.35), h: (s, t) => (0.5 + 1.35 * Math.sin(Math.PI * clamp(s * 0.85 + 0.12)) - 0.4 * smooth(0.75, 1, s)) * (0.3 + 0.7 * smooth(0, 0.16, s)), min: 0.12, ten: (s, t) => smooth(0.78 - 0.1 * Math.sin(Math.PI * t), 0.9, s) + 0.9 * smooth(0.05, 0, s), g: [
    [blade(7.25, 139.9, 0.05), blade(10.4, 140.7, 0.2), [14.4, 141.7, -5.75], [18.0, 141.8, -4.5], [19.3, 141.1, -3.5]],
    [blade(7.05, 137.0, 0.05), blade(10.8, 138.4, 0.25), [14.5, 140.3, -5.9], [18.0, 141.0, -4.75], [19.5, 140.6, -3.65]],
    [blade(7.35, 133.6, 0.05), blade(10.8, 136.0, 0.25), [14.4, 138.9, -6.2], [18.0, 140.1, -4.8], [19.6, 140.0, -3.7]],
    [blade(8.2, 129.7, 0.05), blade(11.2, 133.6, 0.25), [14.6, 137.4, -6.4], [18.0, 139.2, -4.8], [19.6, 139.4, -3.7]]] }), { part: 'Подостная мышца', partLat: 'M. infraspinatus', pin: [12.4, 137, -9.4] });
  put('m-infraspinatus', 2, belly([blade(11.0, 132.4, 0.3), blade(12.8, 134.9, 0.5), [15.6, 136.8, -6.0], [18.2, 138.3, -4.7], [19.5, 138.6, -3.75]], [0.5, 1.05, 1.0, 0.7, 0.5], [0.3, 0.75, 0.75, 0.5, 0.25], [0.15, 0.3, 0.4, 0.3, 0.2], { seed: 92, q: 0, nf: 7, cap: 0.9, env: under(1.1), min: 0.12, n: BN, ten: s => smooth(0.8, 0.92, s) + smooth(0.05, 0, s) }), { part: 'Малая круглая мышца', partLat: 'M. teres minor' });
  put('m-teres-major', 2, belly([blade(9.2, 129.6, 0.05), blade(11.7, 131.7, 0.6), [14.6, 134.3, -7.0], [17.1, 135.7, -3.9], [18.3, 136.0, -2.3]], [0.8, 1.4, 1.25, 1.0, 0.8], [0.12, 0.95, 1.0, 0.5, 0.2], [0.1, 0.45, 0.4, 0.35, 0.2], { seed: 93, q: 0, nf: 11, cap: 0.75, n: [0.55, -0.1, -0.83], ten: s => smooth(0.88, 0.97, s) + smooth(0.04, 0, s) }));
  put('m-subscapularis', 3, sheet({ seed: 94, q: 0, nf: 18, a: 0.1, rt: 0.6, rs: 0.6, ns: 24, d: 0.12, cap: 99, out: [-0.64, -0.18, 0.74], h: (s, t) => (0.25 + 0.5 * smooth(0.1, 0.45, s) * smooth(1, 0.75, s)), ten: s => smooth(0.8, 0.93, s) + 0.6 * smooth(0.06, 0, s), g: [
    [[8.0, 142.2, -9.5], [11.0, 141.7, -6.9], [13.7, 141.0, -2.0], [16.1, 140.7, 0.3], [17.9, 140.0, 0.45]],
    [[7.8, 138.6, -11.05], [11.0, 139.4, -8.0], [13.5, 139.7, -2.6], [16.3, 139.9, 0.2], [17.9, 139.5, 0.4]],
    [[8.3, 134.4, -11.25], [11.2, 136.6, -8.7], [13.6, 138.0, -4.0], [16.4, 138.9, -0.3], [18.0, 139.0, 0.3]],
    [[9.3, 129.8, -10.8], [12.0, 133.4, -7.2], [14.2, 136.2, -4.2], [16.7, 137.8, -0.8], [18.1, 138.4, 0.2]]] }));

  await ctx.step('Мышцы шеи');
  const nk = (x, y, z, d) => deep([x, y, z], d);
  put('m-scm', 1, [
    belly([[4.4, 144.1, 4.75], nk(4.3, 147.0, 3.4, 1.25), nk(4.8, 151.2, 1.4, 1.2), nk(5.2, 155.6, -1.5, 1.1), [5.35, 159.2, -3.5], [5.75, 161.9, -4.8]], [1.6, 1.35, 1.2, 1.15, 1.15, 1.0], [0.3, 0.4, 0.45, 0.42, 0.3, 0.12], [0.2, 0.3, 0.35, 0.35, 0.3, 0.2], { seed: 100, q: 0, nf: 11, cap: 0.55, rs: 0.6, ten: s => smooth(0.09, 0.01, s) + smooth(0.92, 1, s) }),
    belly([[1.5, 142.3, 5.35], nk(2.3, 145.6, 4.6, 0.95), nk(3.6, 150.0, 3.6, 0.95), nk(5.1, 154.9, 0.2, 0.95), [5.75, 159.0, -2.5], [6.0, 161.8, -3.3]], [0.42, 0.7, 1.15, 1.3, 1.25, 1.1], [0.35, 0.5, 0.62, 0.6, 0.4, 0.15], [0.25, 0.35, 0.45, 0.4, 0.3, 0.2], { seed: 101, nf: 11, cap: 0.4, rs: 0.6, ten: s => smooth(0.2, 0.05, s) + smooth(0.92, 1, s) })], { pin: [4.6, 152, 3] });
  put('m-infrahyoid', 2, [
    belly([[1.5, 142.2, 3.7], [1.2, 145.6, 3.95], [0.98, 149.6, 4.45], [0.74, 153.6, 4.3]], [0.85, 0.98, 0.88, 0.6], [0.14, 0.28, 0.28, 0.14], [0.12, 0.2, 0.2, 0.12], { seed: 110, q: 0, nf: 7, cap: 0.4, n: [0.25, 0, 1], ten: s => smooth(0.05, 0, s) + smooth(0.95, 1, s) }),
    belly([[1.0, 141.6, 3.3], [1.5, 145.6, 3.4], [2.0, 148.6, 3.5], [1.8, 151.0, 3.7]], [0.7, 0.95, 0.9, 0.6], [0.18, 0.22, 0.22, 0.15], [0.12, 0.15, 0.15, 0.1], { seed: 111, q: 0, nf: 7, cap: 0.75, n: [0.45, 0, 0.9], ten: s => smooth(0.05, 0, s) + smooth(0.95, 1, s) }),
    belly([[1.75, 151.2, 3.75], [1.7, 152.4, 3.75], [1.45, 153.5, 3.75]], [0.6, 0.6, 0.5], [0.2, 0.22, 0.15], [0.12, 0.12, 0.1], { seed: 112, q: 0, nf: 5, ns: 8, rs: 0.3, cap: 0.75, n: [0.5, 0, 0.87] }),
    belly([[1.55, 153.5, 3.8], [2.35, 150.4, 3.7], [3.5, 147.4, 2.7], [5.0, 145.7, 1.6], [7.6, 145.1, -0.4], [10.2, 144.6, -3.6], [11.6, 143.6, -6.4]], [0.4, 0.55, 0.45, 0.22, 0.45, 0.5, 0.4], [0.2, 0.26, 0.24, 0.14, 0.26, 0.28, 0.2], [0.12, 0.15, 0.15, 0.1, 0.18, 0.18, 0.12], { seed: 113, q: 0, nf: 5, ns: 40, cap: 0.7, n: [0.45, 0.4, 0.8], ten: s => smooth(0.33, 0.4, s) * smooth(0.53, 0.45, s) + smooth(0.03, 0, s) })]);
  // белая линия шеи: сращение фасций между грудино-подъязычными мышцами
  put('m-infrahyoid', 2, belly([[0.25, 142.9, 3.5], [0.17, 145.6, 3.85], [0.12, 149.6, 4.42], [0.12, 151.3, 4.55], [0.12, 153.4, 4.3]], [0.27, 0.19, 0.14, 0.14, 0.14], 0.07, 0.07, { seed: 116, q: 0, nf: 2, ns: 12, a: 0.02, cap: 99, n: [0, 0, 1], ten: () => 1 }));
  // надподъязычные: челюстно-подъязычная — дно полости рта; двубрюшная — от сосцевидного отростка через петлю у подъязычной кости к подбородку
  put('m-infrahyoid', 2, [
    sheet({ seed: 114, q: 0, nf: 13, ns: 10, a: 0.05, rt: 0.3, rs: 0.25, d: 0.06, cap: 99, out: [0, -1, 0.15], h: s => 0.12 + 0.08 * Math.sin(Math.PI * s), ten: s => smooth(0.08, 0, s) + smooth(0.93, 1, s), g: [
      [[0.95, 153.5, 6.45], [0.5, 153.3, 6.35], [0.015, 153.2, 6.3]], [[1.9, 153.95, 5.35], [1.0, 153.4, 5.25], [0.015, 153.2, 5.2]], [[2.75, 154.6, 4.0], [1.5, 153.5, 4.4], [0.015, 153.35, 4.35]], [[3.35, 155.2, 2.7], [2.1, 153.9, 3.3], [0.75, 153.7, 4.1]], [[3.9, 155.9, 1.6], [2.6, 154.4, 2.4], [1.35, 153.85, 3.7]]] }),
    belly([[0.72, 152.75, 6.35], [1.15, 152.6, 5.3], [1.6, 152.95, 4.3], [2.0, 153.5, 3.5], [2.6, 153.85, 2.75], [3.7, 155.0, 1.5], [4.7, 157.2, -0.5], [5.2, 159.4, -2.0], [5.35, 160.4, -2.8]], [0.4, 0.62, 0.5, 0.2, 0.17, 0.42, 0.55, 0.5, 0.35], [0.12, 0.3, 0.26, 0.13, 0.11, 0.24, 0.32, 0.28, 0.12], [0.1, 0.22, 0.2, 0.12, 0.1, 0.2, 0.28, 0.24, 0.12], { seed: 115, q: 0, nf: 6, ns: 34, cap: 0.35, min: 0.06, n: (p, t) => (t < 0.4 ? [0.25, -1, 0.1] : norm([0.8, -0.5, 0.3])), ten: s => smooth(0.05, 0, s) + smooth(0.27, 0.34, s) * smooth(0.48, 0.41, s) + smooth(0.95, 1, s) })], { part: 'Надподъязычные мышцы (двубрюшная и челюстно-подъязычная)', partLat: 'Mm. digastricus et mylohyoideus' });
  put('m-scalenes', 3, [
    belly([[2.5, 154.4, -0.1], [3.3, 151.4, 0.1], [4.6, 147.8, 0.1], [5.7, 144.9, 0.4]], [0.35, 0.6, 0.65, 0.4], [0.3, 0.45, 0.45, 0.25], [0.25, 0.35, 0.35, 0.2], { seed: 120, q: 0, nf: 7, n: [0.75, 0.2, 0.6], cap: 1, ten: s => smooth(0.12, 0, s) + smooth(0.86, 1, s) }),
    belly([[2.8, 155.6, -0.8], [3.8, 151.8, -1.1], [5.3, 148.2, -1.8], [6.5, 145.6, -2.4]], [0.4, 0.75, 0.85, 0.6], [0.3, 0.5, 0.55, 0.3], [0.25, 0.4, 0.4, 0.2], { seed: 121, q: 0, nf: 8, n: [0.9, 0.35, 0.1], cap: 1, ten: s => smooth(0.12, 0, s) + smooth(0.9, 1, s) }),
    belly([[2.9, 152.6, -1.8], [4.2, 149.6, -2.8], [6.2, 146.4, -4.0], [7.9, 143.7, -4.6]], [0.35, 0.6, 0.65, 0.45], [0.25, 0.4, 0.45, 0.25], [0.2, 0.3, 0.3, 0.2], { seed: 122, q: 0, nf: 6, n: [0.8, 0.5, -0.3], cap: 1, ten: s => smooth(0.12, 0, s) + smooth(0.9, 1, s) })]);
  put('m-splenius', 2, sheet({ seed: 125, q: 0, nf: 14, a: 0.07, rt: 0.5, rs: 0.5, ns: 26, d: 0.15, cap: 0.85, min: 0.12, h: s => 0.2 + 0.3 * smooth(0, 0.3, s), ten: s => smooth(0.1, 0.01, s) + smooth(0.94, 1, s), g: [
    [spT(153.6, 0.25, 0.6), D(1.9, 158.2, -7, 1.35), [3.0, 163.0, -8.4]],
    [spT(149.6, 0.25, 0.2), D(2.4, 154.4, -6, 1.3), D(3.9, 159.0, -5.8, 1.2), [4.5, 162.6, -6.9]],
    [spT(145.4, 0.25, 0), D(2.6, 150.6, -7, 1.35), D(4.3, 156.4, -4.6, 1.2), [5.3, 161.6, -5.3]],
    [spT(141.4, 0.25, 0), D(2.6, 146.6, -8.6, 1.4), D(4.5, 152.8, -4.4, 1.25), D(5.2, 157.6, -3.4, 1.1), [5.6, 160.8, -4.2]]] }));

  await ctx.step('Глубокие мышцы');
  // внутренняя косая: веер от гребня и паховой связки вверх-медиально
  const W = wall, io = 0.5;
  put('m-int-oblique', 2, sheet({ seed: 130, q: 0, nf: 24, a: 0.07, rt: 0.5, rs: 0.5, ns: 28, d: 0.03, cap: 0.95, min: 0.14, g: [
    [W(104.2, 52, io), W(109, 50, io), onRib(12, 48, 0.75, -0.6)],
    [W(105.3, 66, io), W(110.0, 74, io), onRib(11, 82, 0.75, -0.9)],
    [W(104.8, 80, io), W(109.0, 94, io), W(113.0, 113, io)],
    [W(103.6, 92, io), W(107.2, 114, io), wallX(9.3, 116.2, io), wallX(7.9, 119.4, io)],
    [W(101.8, 103, io), W(104.6, 124, io), wallX(8.4, 109.0, io), wallX(7.3, 111.6, io)],
    [W(100.0, 112, io), W(101.0, 128, io), wallX(8.0, 103.4, io), wallX(6.6, 104.6, io)],
    [W(98.4, 119, io), wallX(8.4, 98.8, io), wallX(5.8, 98.8, io)],
    [wallX(7.6, 95.6, io), wallX(5.6, 95.0, io), wallX(3.0, 92.6, io)]], h: (s, t, p) => 0.26 + 0.12 * Math.sin(Math.PI * s), ten: (s, t, p) => smooth(9.6, 8.3, p[0]) * smooth(80, 95, p[1]) * smooth(-1, 2, p[2]), tj: 0 }), { mo: breatheTrunk });
  // поперечная: горизонтальные пучки
  put('m-transversus', 3, sheet({ seed: 131, q: 0, nf: 26, a: 0.06, rt: 0.4, rs: 0.4, ns: 24, d: 0.02, cap: 99, h: () => 0.36, g: [92.6, 96, 100, 104, 108, 112, 115.4, 118.6, 121.8].map((y, k) => { const a0 = [130, 118, 78, 52, 44, 44, 62, 100, 132][k], x1 = rl(y) - 0.2, y1 = y + (k > 5 ? 0.6 : 0), e = wallX(x1, y1, 0.1); return [0, 0.3, 0.62].map(u => { const p = W(mix(y, y1, u), mix(a0, 128, u * (a0 < 120 ? 1 : 0)), 0.1); return a0 < 120 ? p : mix3(W(y, a0, 0.1), e, u); }).concat([e]).map(p => p); }), ten: (s, t, p) => smooth(9.4, 8.0, p[0] + 0.12 * Math.abs(p[1] - 108)) * smooth(0, 3, p[2]) + smooth(0.08, 0.02, s) * (p[2] < -2 ? 1 : 0), tj: 0 }), { mo: breatheTrunk });
  // подвздошно-поясничная
  // живот — «уступающая» граница: передняя поверхность мышцы не заходит в полость брюшины
  const cav = (x, y, z) => -abdomenSDF(x, y, z), outAb = p => (abdomenSDF(...p) < 0.3 && p[1] > 95.5 ? project(abdomenSDF, p, 0.1) : p);
  put('m-iliopsoas', 3, [
    belly([[1.9, 118.0, -4.7], [2.8, 114.0, -4.0], [3.3, 109.4, -2.9], [3.8, 104.8, -2.6], [4.9, 100.6, -1.8], [6.7, 97.4, 1.2], [8.5, 95.0, 4.0], [9.6, 92.8, 4.0], [10.4, 90.0, 2.4], [10.9, 87.8, -0.3], [10.9, 86.8, -1.7]], [0.5, 1.25, 1.65, 1.7, 1.55, 1.3, 1.15, 1.1, 0.95, 0.75, 0.5], [0.3, 1.1, 1.6, 1.7, 1.55, 1.2, 0.95, 0.9, 0.75, 0.5, 0.25], [0.3, 0.9, 1.4, 1.5, 1.3, 1.0, 0.8, 0.8, 0.7, 0.5, 0.3], { seed: 140, q: 0, nf: 13, ns: 30, a: 0.1, cap: 0.05, env: cav, min: 0.12, n: (p, s) => norm([0.25, 0.15 + 0.3 * smooth(0.4, 0.6, s), 1]), ten: s => smooth(0.05, 0, s) + smooth(0.84, 0.95, s) }),
    sheet({ seed: 141, q: 0, nf: 16, a: 0.09, rt: 0.7, rs: 0.5, ns: 20, cap: 0.05, env: cav, min: 0.12, out: [-0.6, 0.3, 0.8], d: 0.04, h: s => 0.3 + 0.6 * Math.sin(Math.PI * clamp(s * 1.1 + 0.05)), ten: s => smooth(0.9, 0.98, s) + smooth(0.03, 0, s), g: [
      [[7.7, 102.5, -5.35], [6.8, 100.2, -5.6], [6.9, 98.0, -4.0], [7.8, 95.9, 0.4], [8.9, 94.6, 4.1], [10.0, 91.8, 3.2], [10.8, 87.6, -0.9]],
      [[10.0, 103.6, -3.5], [9.2, 100.7, -3.2], [8.7, 98.2, -1.6], [8.9, 96.2, 1.6], [9.5, 94.8, 4.2], [10.4, 91.8, 3.2], [11.0, 87.6, -0.8]],
      [[12.2, 104.1, -1.85], [10.6, 100.8, -1.5], [9.9, 98.4, 0.1], [9.8, 96.6, 2.6], [10.1, 94.9, 4.2], [10.7, 91.8, 3.1], [11.2, 87.7, -0.7]],
      [[13.0, 102.8, 0.6], [11.9, 100.4, 1.6], [10.9, 98.4, 2.4], [10.6, 96.8, 3.4], [10.6, 95.0, 4.1], [11.0, 91.9, 2.9], [11.4, 87.9, -0.6]]].map(q => q.map(outAb)) })]);

  // межрёберные: наружные — вниз и вперёд, внутренние — крест-накрест, между хрящами видны внутренние
  const ics = [];
  for (let i = 1; i <= 11; i++) {
    const thE = Math.min(RIBS[i].th, i < 10 ? RIBS[i + 1].th + 4 : i < 11 ? 84 : 58) - 2;
    // направляющие идут поперёк промежутка: пучок = от верхнего ребра к нижнему
    const mk = (a0, a1, off, sk, seed, h, nk1 = 0.48, out) => { const L = (a1 - a0) * 0.22, J = Math.max(4, Math.round((a1 - a0) / 9)), g = []; for (let j = 0; j <= J; j++) { const th = mix(a0, a1, j / J), t1 = clamp(th + sk, a0 - 1, RIBS[i + 1].th), c0 = ribY(i, th), c1 = ribY(i + 1, t1), hw = Math.min(0.68, (c0 - c1) * 0.4), yu = c0 - hw, yl = Math.min(c1 + hw, yu - 0.15); g.push([rib(yu, th, off), rib(mix(yu, yl, 0.5), (th + t1) / 2, off + 0.03), rib(yl, t1, off)]); } return sheet({ seed, m: 3, q: 0, nf: Math.max(5, Math.round(L * nk1)), a: 0.05, ns: 2, rt: 0.25, rs: 0.2, bot: 4, cap: 99, h: () => h, d: 0.06, g, out, ten: s => 0.7 * smooth(0.14, 0.02, s) + 0.7 * smooth(0.86, 0.98, s), tj: 0.1 }); };
    if (thE > 42) { ics.push(mk(36, thE, 0.52, i < 10 ? 9 : 6, 150 + i, 0.16)); ics.push(mk(i < 10 ? 48 : 40, thE, 0.18, i < 10 ? -8 : -5, 170 + i, 0.14, 0.38)); }
    if (i <= 6) { const a = cartPath(i, 1), b = cartPath(i + 1, 1), g = []; for (let j = 0; j <= 6; j++) { const u = j / 6; if (j === 0) { const t0 = Math.min(RIBS[i].th, RIBS[i + 1].th) - 4, y0 = ribY(i, t0) - 0.62, y1 = ribY(i + 1, t0) + 0.62; g.push([rib(y0, t0, 0.32), rib((y0 + y1) / 2, t0, 0.36), rib(y1, t0, 0.32)]); } const p = a[Math.round(mix(0, 15.4, u))], q = b[Math.round(mix(0, 15.4, clamp(u - 0.12)))], d = Math.max(0.5, dist(p, q)), w = Math.min(0.38, 0.56 / d); const A = mix3(p, q, w), Bq = mix3(p, q, 1 - w); g.push([[A[0], A[1], A[2] - 0.1], add(mix3(A, Bq, 0.5), [0.03, 0, 0.02]), [Bq[0], Bq[1], Bq[2] - 0.1]]); } ics.push(sheet({ seed: 190 + i, q: 0, nf: 10, a: 0.05, ns: 2, rt: 0.25, rs: 0.18, bot: 3, cap: 99, out: [0.2, 0, 1], h: () => 0.15, d: 0.1, g, ten: s => 0.6 * smooth(0.14, 0.02, s) + 0.6 * smooth(0.86, 0.98, s), tj: 0.1 })); }
  }
  put('m-intercostals', 3, ics, { mo: breathe, pin: [11.6, 127, 4.6] });


  await ctx.step('Диафрагма');
  const [phM, phT] = phren(), phO = { mo: breathe, explode: [0, -4, 0] };
  const crus = (seed, g, out) => sheet({ seed, q: 0, nf: 14, ns: 24, a: 0.06, rt: 0.35, rs: 0.3, d: 0.1, cap: 99, out, h: s => 0.26, ten: s => smooth(0.62, 0.92, s), g: g.map(p => [[p[0][0], diaphragmY(p[0][0], p[0][2]) - 0.42, p[0][2]], ...p.slice(1)]) });
  put('diaphragm', 3, [phM,
    // ножки: веером от края щели купола к телам L1–L3, аорта проходит между ними
    crus(160, [[[-0.05, 0, -2.9], [-0.75, 121.5, -1.75], [-1.2, 117.5, -2.0], [-1.3, 113, -1.35], [-1.15, 108.6, -0.7]], [[-1.25, 0, -3.3], [-1.7, 121.5, -2.6], [-1.75, 117.5, -2.45], [-1.65, 113, -1.65], [-1.4, 108.6, -0.9]], [[-1.95, 0, -4.2], [-2.2, 121.5, -3.7], [-2.15, 117.5, -3.15], [-2.05, 113, -2.3], [-1.7, 108.8, -1.3]], [[-1.95, 0, -5.9], [-2.45, 121, -5.0], [-2.5, 117.5, -4.0], [-2.35, 113.2, -3.0], [-1.95, 109, -1.8]]], [-0.6, 0.1, 1]),
    crus(161, [[[1.9, 0, -2.75], [2.35, 121.5, -2.3], [1.85, 117.5, -2.0], [1.55, 114, -1.5], [1.35, 111.4, -1.0]], [[2.7, 0, -4.1], [2.9, 121.5, -3.6], [2.35, 117.5, -2.85], [2.0, 114, -2.1], [1.65, 111.4, -1.35]], [[2.6, 0, -6.0], [3.0, 121, -5.0], [2.7, 117.5, -4.0], [2.35, 114, -2.9], [2.0, 111.6, -1.9]]], [0.6, 0.1, 1]),
    belly([[-1.5, 117.4, -1.85], [-0.8, 120.4, -1.5], [0.7, 122.7, -1.4], [2.5, 124.0, -2.2]], [0.45, 0.6, 0.65, 0.6], [0.18, 0.2, 0.2, 0.12], [0.15, 0.18, 0.18, 0.12], { seed: 162, q: 0, nf: 6, ns: 12, cap: 99, n: [-0.1, 0.2, 1] })], { ...phO, pin: [-9, diaphragmY(-9, 3.5) - 0.02, 3.5] });
  put('diaphragm', 3, phT, { ...phO, mat: 'tendon' });

  await ctx.step('Тазовое дно');
  const both = p => [p, reflect(p)];
  put('m-pelvic-floor', 3, [
    ...both(sheet({ seed: 165, q: 0, nf: 18, ns: 10, a: 0.07, rt: 0.35, rs: 0.35, d: 0.22, cap: 99, out: [0.3, -1, 0], h: s => 0.2 + 0.14 * Math.sin(Math.PI * s), ten: s => smooth(0.1, 0.01, s) + 0.5 * smooth(0.96, 1, s), g: [
      [[1.5, 89.6, 4.0], [1.15, 88.6, 3.5], [0.85, 87.9, 2.8]], [[3.0, 90.2, 3.2], [2.2, 88.4, 2.3], [1.25, 87.2, 1.4]], [[4.4, 90.6, 1.4], [3.2, 88.0, 0.6], [1.6, 86.5, -0.4]], [[5.0, 90.4, -1.0], [3.7, 87.7, -1.4], [1.75, 86.2, -2.4]],
      [[5.2, 89.9, -3.4], [3.9, 87.5, -3.6], [1.5, 86.1, -4.2]], [[5.1, 88.9, -5.3], [3.4, 87.3, -5.3], [0.85, 86.3, -5.4]], [[4.0, 88.8, -6.5], [2.3, 87.4, -6.4], [0.12, 86.4, -6.0]], [[2.6, 88.8, -7.7], [1.5, 87.8, -7.2], [0.12, 87.0, -6.7]]] })),
    ...both(belly([[0.9, 88.5, 3.7], [1.35, 87.7, 1.6], [1.75, 86.9, -1.2], [1.6, 86.6, -3.8], [0.0, 86.7, -5.3]], [0.35, 0.5, 0.55, 0.55, 0.5], [0.2, 0.35, 0.42, 0.42, 0.4], [0.15, 0.3, 0.35, 0.35, 0.35], { seed: 166, q: 0, nf: 6, ns: 18, cap: 99, rs: 0.15, n: (p, t) => (t < 0.75 ? [1, -0.15, 0] : norm([Math.max(0.05, 1 - (t - 0.75) * 4), -0.1, -(t - 0.75) * 4])), ten: s => smooth(0.12, 0, s) })),
    sphincter()], { pin: [0, 86.4, -5.8] });

  await ctx.step('Мышцы головы');
  const cr = (p, off) => project(cranialCavity, p, off), fc = (x, y, z, d) => { let q = 12; for (let i = 0; i < 40; i++) { const e = FACE(x, y, q) + d; if (Math.abs(e) < 0.01) return [x, y, q]; q -= e * 0.8; if (q < 1) break; } return project(FACE, [x, y, z], -d); };   // точка на глубине d под лицом: проекция спереди назад
  const lace = (seed, pts, w, h = 0.22, nf = 5, dd = 0.42) => belly(pts.map(p => fc(p[0], p[1], p[2], p[3] ?? dd)), w, [h * 0.3, h, h, h * 0.25], [0.06, 0.13, 0.13, 0.06], { seed, q: 0, nf, ns: 12, a: 0.05, cap: 0.12, min: 0.03, env: FACE, n: p => gradient(FACE, ...p, 0.3).slice(0, 3), ten: s => smooth(0.07, 0, s) });
  // затылочно-лобная: лобное и затылочное брюшки, между ними апоневротический шлем
  const wd = k => 1 + 0.24 * Math.sin(Math.PI * clamp((k - 0.5) / 7.5)), scalp = lam => { const l = lam * Math.PI / 180, a0 = -15 + 7 * (lam / 47) ** 2, a1 = 211 - 10 * (lam / 47) ** 2, g = []; for (let k = 0; k <= 9; k++) { const a = mix(a0, a1, k / 9) * Math.PI / 180, R = 8.2; const p = cr([R * Math.sin(l * wd(k)), 167.2 + R * Math.cos(l * wd(k)) * Math.sin(a), -0.8 + R * Math.cos(l * wd(k)) * Math.cos(a)], 0.74); if (p[2] > 3 && p[1] < 169.5) p[2] = mix(p[2], fc(p[0], p[1], 9, 0.5)[2], smooth(169.5, 166.8, p[1])); g.push(p); } return g; };
  put('m-frontalis', 1, sheet({ seed: 170, nf: 30, ns: 27, a: 0.045, rt: 0.5, rs: 0.6, d: 0.04, cap: 0.22, min: 0.12, env: FACE, out: p => sub(p, [0, 166, -1]), g: [-47, -36, -24, -12, 0, 12, 24, 36, 47].map(scalp),
    h: s => 0.2 + 0.12 * (smooth(0.26, 0.12, s) + smooth(0.86, 0.94, s)), tj: 0.035, ten: (s, t) => { const m = Math.exp(-(((t - 0.5) / 0.05) ** 2)), v = Math.abs(t - 0.5); return smooth(0.2 - 0.11 * m, 0.27 - 0.13 * m, s) * smooth(0.9 + 0.14 * Math.exp(-((v / 0.09) ** 2)) + 0.1 * smooth(0.36, 0.44, v), 0.85 + 0.1 * Math.exp(-((v / 0.09) ** 2)), s); } }), { pin: [2.2, 169, 8.2] });
  // круговая мышца глаза: кольцевые пучки, пальпебральная и глазничная части
  const ringEye = k => Array.from({ length: 17 }, (_, i) => { const a = Math.PI + i / 16 * 2 * Math.PI, c = Math.cos(a), q = Math.sin(a), rx = mix(1.36, c > 0 ? 2.65 : 1.95, k), ry = mix(0.025, q < 0 ? 2.15 : 2.3, k ** 0.9), sag = -0.2 * (1 - c * c) * (1 - k); return fc(3.2 + rx * c + 0.1 * k, 163.72 + sag + 0.3 * k + ry * q * (1 - 0.18 * k * Math.max(0, -c)), 9, 0.17 + 0.4 * k ** 2.2 * (1 - 0.95 * smooth(-0.1, 0.45, c) * smooth(1.2, 0.6, q)) + 0.1 * k * Math.max(0, q)); });
  // веки сомкнуты: внутренние пучки сходятся к ресничному краю, наружный край сходит на нет, ложась на край глазницы и под лобное брюшко
  put('m-orb-oculi', 1, sheet({ seed: 171, nf: 9, ns: 38, a: 0.032, rt: 0.12, rs: 0.3, d: 0.03, cap: 0.13, min: 0.02, env: FACE, out: [0.3, 0, 1], g: [0, 0.22, 0.45, 0.72, 1].map(ringEye), h: (s, t) => 0.05 + 0.13 * smooth(0.1, 0.5, t) * smooth(1.02, 0.6, t), ten: (s, t) => 0.34 * smooth(0.42, 0.25, t) + smooth(0.05, 0.01, s) + smooth(0.95, 0.99, s), tj: 0.015 }), { pin: [5.2, 163.0, 6.4] });
  put('m-frontalis', 1, both(lace(178, [[0.45, 162.9, 9, 1.5], [0.46, 163.8, 9, 1.18], [0.48, 164.7, 9, 0.78], [0.5, 165.5, 9, 0.3], [0.56, 166.6, 9, 0.17], [0.62, 167.8, 9, 0.27]], [0.42, 0.45, 0.48, 0.5, 0.46, 0.34], 0.08, 6)).flat(), { part: 'Мышца гордецов', partLat: 'M. procerus' });
  // круговая мышца рта и радиальные пучки, вплетающиеся в неё
  const ringMouth = k => Array.from({ length: 24 }, (_, i) => { const a = i / 24 * 2 * Math.PI, c = Math.cos(a), q = Math.sin(a); return fc(mix(2.4, 3.4, k) * Math.sign(c) * Math.abs(c) ** 0.9, 157.42 + 0.1 * (1 - k) * (1 - c * c) * Math.cos(c * 5) + (q > 0 ? mix(0.03, 1.95 - 0.25 * Math.exp(-((c / 0.18) ** 2)), k) : mix(0.03, 1.9, k)) * q, 11, 0.24 + 0.36 * k ** 1.8); });
  put('m-orb-oris', 1, sheet({ seed: 172, nf: 10, ns: 48, loop: true, a: 0.04, rt: 0.16, d: 0.04, cap: 0.1, min: 0.02, env: FACE, out: [0, 0, 1], g: [0, 0.25, 0.5, 0.75, 1].map(k => { const r = ringMouth(k); return [...r, r[0]]; }), h: (s, t) => 0.04 + 0.2 * smooth(1.0, 0.25, t) * (0.55 + 0.45 * smooth(0, 0.2, t)) }), { pin: [0, 158.6, 9.3] });
  put('m-orb-oris', 1, both(lace(173, [[2.95, 153.6, 6.5, 1.25], [3.2, 154.9, 7, 0.8], [3.15, 156.4, 7.8, 0.36], [2.95, 157.4, 7.8, 0.26]], [1.05, 0.95, 0.55, 0.32], 0.24, 7)).flat(), { part: 'Мышца, опускающая угол рта', partLat: 'M. depressor anguli oris' });
  put('m-orb-oris', 1, [...both(lace(174, [[2.0, 153.35, 7.6, 0.92], [1.75, 154.6, 8, 0.72], [1.4, 156.1, 8.6, 0.42]], [0.95, 0.9, 0.75], 0.2, 7)), ...both(lace(175, [[0.42, 155.7, 8.6, 0.85], [0.5, 154.7, 8.8, 0.7], [0.6, 153.9, 8.6, 0.78], [0.66, 153.25, 8.6, 1.05]], [0.3, 0.5, 0.62, 0.62], 0.3, 6))], { part: 'Мышцы подбородка и нижней губы', partLat: 'M. mentalis et m. depressor labii inferioris' });
  put('m-orb-oris', 2, both(sheet({ seed: 176, q: 0, nf: 9, ns: 12, a: 0.06, rt: 0.4, rs: 0.4, d: 0.15, cap: 0.75, min: 0.15, env: FACE, out: [1, 0, 0.4], h: () => 0.35, g: [[[4.7, 160.4, 2.6], [4.3, 159.8, 4.8], [2.9, 158.0, 7.4]], [[4.8, 158.4, 2.2], [4.4, 158.0, 4.8], [2.9, 157.4, 7.4]], [[4.7, 156.4, 2.0], [4.2, 156.2, 4.8], [2.9, 156.8, 7.4]]] })).flat(), { part: 'Щёчная мышца', partLat: 'M. buccinator' });
  put('m-zygomaticus', 1, [lace(180, [[5.25, 161.5, 5.6, 1.0], [4.5, 159.9, 7, 0.55], [3.6, 158.5, 7.8, 0.36], [2.95, 157.6, 8.2, 0.26]], [0.6, 0.58, 0.48, 0.35], 0.3, 6), lace(181, [[4.4, 161.8, 6.6, 0.8], [3.65, 160.5, 7.6, 0.6], [2.75, 159.3, 8.4, 0.42], [2.05, 158.6, 8.8, 0.3]], [0.42, 0.42, 0.38, 0.35], 0.24, 4)], { pin: [4.3, 159.7, 7.1] });
  put('m-zygomaticus', 1, [lace(182, [[2.75, 162.3, 7.6, 0.6], [2.45, 161.1, 8.2, 0.6], [1.95, 159.8, 8.8, 0.5], [1.5, 158.7, 9, 0.35]], [1.05, 0.95, 0.75, 0.6], 0.2, 8), lace(183, [[1.25, 163.7, 8.4, 0.6], [1.5, 162.3, 8.8, 0.7], [1.78, 160.9, 9.2, 0.6], [1.6, 159.0, 9.1, 0.35]], [0.3, 0.38, 0.4, 0.35], 0.18, 4)], { part: 'Мышцы, поднимающие верхнюю губу', partLat: 'M. levator labii superioris (et alaeque nasi)' });
  // нос: хрящевой остов (спинка, крылья, ноздри) и поперечная часть носовой мышцы поверх него
  const nw = table([[159.4, 1.3], [160.4, 1.6], [161.2, 1.42], [162.2, 1.12], [163.4, 0.8]]), nb0 = table([[159.4, 8.0], [161.6, 7.6], [162.4, 7.9], [163.4, 8.1]]), nst = ellipsoid([0.62, 159.75, 9.6], [0.34, 0.8, 0.85], [12, 0, 0]);
  const seamN = (x, y) => Math.exp(-(((y - 161.25 - 0.28 * Math.sin(x * 2.2)) / 0.1) ** 2)) * smooth(1.55, 1.2, x);   // граница латерального и большого крыльного хрящей
  const NOSE = (x, y, z) => { x = Math.abs(x); let d = smax(FACE(x, y, z) + 0.34 + 0.05 * Math.exp(-((x / 0.09) ** 2)) * smooth(161.4, 160.8, y), x - nw(y), 0.35); d = smax(smax(d, y - 163.15 + 0.5 * x, 0.2), 160.0 - y, 0.25); return smax(smax(d, nb0(y) - z, 0.2), -nst(x, y, z), 0.12); };
  const nose = sculpt(NOSE, { bounds: [-1.8, 159.7, 7.3, 1.8, 163.4, 11.3], cell: 0.125, uv: (x, y) => [x, y * 0.3], bump: (x, y) => -0.05 * seamN(Math.abs(x), y), color: (x, y, z) => { const c = mixC(hex('#D8D2C0'), hex('#C3C6BD'), clamp(0.5 + 0.7 * noise(x * 1.5, y, z))), k = 1 - 0.3 * seamN(Math.abs(x), y); return [c[0] * k, c[1] * k * 0.98, c[2] * k * 0.96]; } });
  put('m-orb-oris', 1, { pos: nose.attributes.position.array, nor: nose.attributes.normal.array, col: nose.attributes.color.array, uv: nose.attributes.uv.array, idx: Array.from(nose.index.array), solid: null }, { mat: 'cartilage', tex: null, uv: false, ta: 0.2, tb: 0.1, part: 'Хрящи носа', partLat: 'Cartilagines nasi' });
  put('m-zygomaticus', 1, sheet({ seed: 184, nf: 8, ns: 14, a: 0.035, rt: 0.25, rs: 0.2, d: 0.05, cap: 0.1, min: 0.04, env: FACE, out: [0.4, 0, 1], h: s => 0.13 - 0.06 * s, ten: s => 0.75 * smooth(0.6, 0.95, s) + smooth(0.08, 0, s), g: [[1.95, 160.7, 161.7, 0.55, 0.42], [1.95, 161.2, 162.2, 0.6, 0.6], [1.85, 161.8, 162.7, 0.6, 0.85], [1.6, 162.4, 163.1, 0.6, 1.15]].map(([x, y0, y1, e0, e1]) => [[0, 0], [0.22, 0.15], [0.45, 0.4], [0.72, 0.72], [1, 1]].map(([u, v]) => fc(mix(x, 0.012, u), mix(y0, y1, v), 12, mix(e0, e1, v)))) }), { part: 'Носовая мышца', partLat: 'M. nasalis' });
  // жевательные
  const tl = [[5.0, 165.8, 5.75], [5.6, 169.2, 4.2], [5.9, 171.0, 1.4], [6.0, 170.9, -1.8], [6.1, 169.2, -4.8], [6.3, 166.4, -6.0], [6.4, 164.4, -4.9]], tb = [4.75, 4.15, 3.5, 2.8, 2.2, 1.7, 1.2];
  put('m-temporalis', 1, sheet({ seed: 185, nf: 24, ns: 15, a: 0.08, rt: 0.5, rs: 0.5, d: 0.1, cap: 0.3, min: 0.14, env: FACE, out: [1, 0, 0], h: s => 0.18 + 0.42 * smooth(0, 0.4, s) * smooth(0.86, 0.72, s), ten: s => smooth(0.7, 0.86, s), g: tl.map((p, i) => { const a = cr(p, 0.72), q = u => cr([7.4, mix(a[1], 163.3, u), mix(a[2], tb[i], u)], 0.74); return [a, q(0.35), q(0.7), q(0.96), [5.45, 162.0, mix(tb[i], 2.6, 0.3)], [5.0, 160.4, mix(3.0, 1.9, i / 6)]]; }) }), { pin: [6.9, 168, 0.4] });
  const mn = [0.93, -0.1, 0.35];
  put('m-masseter', 1, [
    belly([[5.75, 161.4, 2.4], [5.35, 159.4, 1.6], [5.3, 157.4, 0.8]], [1.0, 1.0, 0.7], [0.3, 0.42, 0.25], [0.2, 0.3, 0.2], { seed: 188, q: 0, nf: 7, ns: 14, cap: 0.3, env: FACE, n: mn, ten: s => smooth(0.12, 0, s) }),
    belly([[5.7, 161.5, 4.5], [5.25, 159.5, 3.6], [5.1, 157.5, 2.3], [5.3, 155.2, 1.0]], [1.05, 1.5, 1.6, 1.3], [0.35, 0.6, 0.62, 0.3], [0.2, 0.35, 0.35, 0.2], { seed: 187, nf: 11, ns: 16, a: 0.09, cap: 0.24, env: FACE, n: mn, ten: (s, t) => smooth(0.3 - 0.2 * Math.abs(t - 0.5), 0.02, s) + smooth(0.95, 1, s) })], { pin: [5.9, 158.2, 3] });

  bag.forEach(b => b.o.mid ??= ['linea-alba', 'm-frontalis', 'm-orb-oris', 'diaphragm', 'm-pelvic-floor'].includes(b.id));
  await finish(ctx, bag);
}
const spZ = table([...['C2','C3','C4','C5','C6','C7','T1','T2','T3','T4','T5','T6','T7','T8','T9','T10','T11','T12','L1','L2','L3','L4','L5'].map(n => [VERT[n].sp[1], VERT[n].sp[2]]), [95, -8.6], [90, -9.4], [162.6, -9.0]].sort((a, b) => b[0] - a[0]));
/** Задняя (дорсальная) поверхность тела лопатки; off — назад-наружу, отрицательное (от −0.6) — рёберная поверхность. */
const BN = norm([0.55, 0.12, -0.82]), scX = table([[7, -11.95], [8, -11.75], [9, -11.2], [10, -10.45], [11, -9.4], [12, -8.0], [13, -6.65], [14, -5.6], [15, -4.8]]), blade = (x, y, off = 0) => add([x, y, scX(x) - (y < 138 ? 0.13 * (138 - y) : -0.27 * (y - 138))], mul(BN, off));
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
/** Точка брюшной/грудной стенки между a и b (по углу и высоте), на слое off. */
const layer = (a, b, t, off) => { const p = mix3(a, b, t), w = wallX(p[0], p[1], off), r = ribX(p[0], p[1], 1.0); return p[1] > 119 ? r : p[1] > 113 ? mix3(w, r, (p[1] - 113) / 6) : w; };
/** Граница апоневроза наружной косой: латеральнее прямой мышцы и ниже линии пупок — передняя верхняя ость. */
const apo = p => clamp(smooth(10.3, 8.9, p[0] - 0.12 * Math.max(0, 112 - p[1]) + 0.25 * Math.max(0, p[1] - 118)) + smooth(101.8, 99.6, p[1] - 0.12 * (p[0] - 12)) * smooth(-1, 2, p[2]));

/** Лицевая оболочка: контур тела плюс скулы, надбровье, челюсть, губы — по тем же ориентирам, что кожа лица. */
const FACE = (() => {
  const n = [0, 0, 1], parts = [[offset(cranialCavity, 1.02), 1.2], [ellipsoid([0, 157.8, 5.9], [3.7, 3.0, 3.25]), 1.4], [ellipsoid([0, 153.75, 6.9], [2.1, 1.65, 2.2]), 0.9], [ellipsoid([3.0, 155.7, 4.9], [1.9, 2.3, 2.7]), 1.4], [ellipsoid([4.55, 161.3, 4.9], [1.9, 1.6, 2.15], [0, 32, -14]), 1.6], [ellipsoid([5.0, 157.6, 2.0], [1.2, 2.7, 1.9], [0, 0, 8]), 0.9], [ellipsoid([3.2, 164.16, 6.42], [1.62, 1.42, 1.46], [0, 14, 0]), 0.4],
    [sweep([[1.2, 153.2, 6.9], [3.9, 153.9, 3.8], [5.0, 155.3, 0.7], [5.45, 158.4, -0.1]], [1.05, 0.95, 1.0, 0.8], { seg: 10 }), 0.9], [sweep([[0, 165.9, 8.15], [1.5, 166.2, 7.95], [3.6, 166.25, 7.05], [5.3, 165.5, 4.9]], [0.86, 0.86, 0.84, 0.55], { seg: 8 }), 1.0], [sweep([[5.2, 161.5, 4.4], [5.85, 161.9, 2.2], [6.0, 162.1, 0.2]], [0.8, 0.7, 0.65], { seg: 6 }), 1.5], [sweep([[0, 165.0, 7.95], [0, 163.4, 8.75], [0, 161.9, 9.5]], [0.72, 0.7, 0.75], { n, seg: 8 }), 0.9], [sweep([[4.75, 166.0, 5.7], [4.95, 164.4, 5.75], [4.8, 162.8, 5.75]], 0.77, { seg: 6 }), 0.7], [sweep([[0.42, 164.4, 7.75], [0.62, 162.6, 8.5], [0.85, 161.0, 9.2]], [0.75, 0.95, 0.9], { seg: 8 }), 0.8], [ellipsoid([0, 160.75, 10.4], [0.92, 0.8, 0.98]), 0.6], [ellipsoid([1.12, 160.42, 9.3], [0.7, 0.76, 1.05], [0, 18, 0]), 0.5]];
  return (x, y, z) => { x = Math.abs(x); let d = bodyS(x, y, z); if (y > 151) for (const [f, k] of parts) d = smin(d, f(x, y, z), k); return d; };
})();
/** Зеркальная часть (для непарных структур). */
function reflect(p) { const f = a => { const b = a.slice(); for (let i = 0; i < b.length; i += 3) b[i] = -b[i]; return b; }, idx = p.idx.slice(); for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } return { ...p, pos: f(p.pos), nor: f(p.nor), col: p.col.slice(), uv: p.uv.slice(), idx, solid: null }; }
/** Наружный сфинктер заднего прохода — кольцо вокруг анального канала. */
function sphincter() {
  const ring = (r, y) => Array.from({ length: 17 }, (_, i) => { const a = i / 16 * 2 * Math.PI; return [r * Math.sin(a) * 0.85, y - 0.12 * Math.cos(a), -3.8 + r * Math.cos(a) * 1.15]; });
  return sheet({ seed: 167, q: 0, loop: true, nf: 7, ns: 30, a: 0.06, rt: 0.35, d: 0.35, cap: 99, out: [0, 0, 1], bot: 3, h: () => 0.36, g: [ring(0.85, 85.6), ring(1.0, 86.0), ring(1.15, 86.5)] });
}
/** Диафрагма: полярная сетка купола с отверстиями НПВ и пищевода; сзади раскрыта щелью вокруг позвоночника и аорты. → [мышечная часть, сухожильный центр] */
function phren() {
  const C = [0, 1.4], NA = 120, NR = 27, TH = 0.35, top = (x, z) => diaphragmY(x, z) - 0.03, holes = [[-2.35, 0.9, 1.2, 1.2], [1.65, -1.5, 0.95, 0.72]];
  const slit = (x, z, side) => { const w = (side > 0 ? 2.7 : 1.9) * smooth(-2.5, -4.0, z) * (1 - 0.25 * smooth(-5, -8, z)); return x + side * w * (1 - clamp(Math.abs(x) / 8)) ** 2; }, out = (x, z) => { const y = top(x, z); return Math.max(thoraxSDF(x, y, z) + 0.05, thoraxSDF(x, y - 1.2, z) - 0.1, 112.6 - y); };
  const P = [], D0 = [], uv = [], ten = [], lobes = [[0.2, 2.9, 5.0, 2.9], [-5.6, -0.6, 4.6, 3.3], [5.8, -1.0, 4.3, 3.1], [0, 0.6, 3.6, 2.6]], R = rng(5), jt = Array.from({ length: NA }, () => R() - 0.5);
  for (let a = 0; a < NA; a++) {
    const an = (a + 0.5) / NA * 2 * Math.PI, dx = Math.sin(an), dz = Math.cos(an), side = dx < 0 ? -1 : 1, at = r => { const z = C[1] + dz * r; return [slit(C[0] + dx * r, z, side), z]; };
    let r = 1; while (r < 15 && out(...at(r)) < 0) r += 0.15; let lo = r - 0.15, hi = r; for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (out(...at(m)) < 0) lo = m; else hi = m; } r = lo * (1 - 0.02 * (1 - Math.abs(Math.sin(Math.PI * (a + 0.5) / 5)) ** 0.6));
    const M = 48, ac = [0]; let q = null; for (let i = 0; i <= M; i++) { const [x, z] = at(r * i / M), p = [x, top(x, z), z]; if (i) ac.push(ac[i - 1] + dist(p, q)); q = p; }
    for (let k = 0; k <= NR; k++) { const want = ac[M] * (k / NR) ** 1.12; let i = 1; while (i < M && ac[i] < want) i++; let [x, z] = at(r * (i - 1 + (want - ac[i - 1]) / (ac[i] - ac[i - 1])) / M), d0 = 9;
      for (const [hx, hz, ra, rb] of holes) { const u = (x - hx) / ra, v = (z - hz) / rb, d = Math.hypot(u, v) || 1e-3, DD = 2.2; if (d < DD) { const e = 1 + (DD - 1) * (d / DD) ** 2; x = hx + u / d * e * ra; z = hz + v / d * e * rb; d0 = d; } }
      P.push([x, top(x, z), z]); D0.push(d0); uv.push([(a + 0.5) / NA * 20 * TILE, want]); const l = Math.min(...lobes.map(([cx, cz, A, B]) => Math.hypot((x - cx) / A, (z - cz) / B))); ten.push(smooth(1.1 + 0.1 * jt[a], 0.94 + 0.1 * jt[a], l)); }
  }
  const id = (a, k) => (a % NA) * (NR + 1) + k, tri = [], bad = i => D0[i] < 0.95, cutZ = -2.75;
  for (let a = 0; a < NA; a++) for (let k = 0; k < NR; k++) { const q = [id(a, k), id(a + 1, k), id(a + 1, k + 1), id(a, k + 1)]; if (q.some(bad) || (a === NA / 2 - 1 && q.some(i => P[i][2] < cutZ))) continue; if (k) tri.push(q[0], q[2], q[1]); tri.push(q[0], q[3], q[2]); }
  const E = new Map(); for (let t = 0; t < tri.length; t += 3) for (let e = 0; e < 3; e++) { const a = tri[t + e], b = tri[t + (e + 1) % 3], k = Math.min(a, b) * 1e5 + Math.max(a, b); E.has(k) ? E.delete(k) : E.set(k, [a, b]); }
  const edge = [...E.values()], rim = new Set(edge.flat()); for (const i of rim) if (D0[i] < 2) { const p = P[i], h = holes.map(q => [q, Math.hypot((p[0] - q[0]) / q[2], (p[2] - q[1]) / q[3])]).sort((a, b) => a[1] - b[1])[0]; if (h[1] < 1.6) { p[0] = h[0][0] + (p[0] - h[0][0]) / h[1]; p[2] = h[0][1] + (p[2] - h[0][1]) / h[1]; p[1] = top(p[0], p[2]); } }   // подтянуть край отверстий к окружности
  const n = P.length, nor = normals(P.flat(), tri), pos = new Float32Array(n * 6), col = new Float32Array(n * 6), U = new Float32Array(n * 4), W = new Float32Array(n * 4), idx = tri.slice();
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i / (NR + 1)), k = i % (NR + 1), sl = Math.abs(Math.sin(Math.PI * (a + 0.5) / 5)) ** 0.7 * (1 - ten[i]) * smooth(0.3, 0.7, k / NR), m = clamp(0.5 + 0.5 * jt[a] + 0.4 * noise(P[i][0] * 0.4, P[i][1] * 0.4, P[i][2] * 0.4)), base = m < 0.5 ? mixC(MUS[0], MUS[1], m * 2) : mixC(MUS[1], MUS[2], m * 2 - 1), c = mixC(base, TEN, ten[i]), th = rim.has(i) ? 0.12 : TH;
    for (let e = 0; e < 3; e++) { pos[i * 3 + e] = P[i][e] - nor[i * 3 + e] * (0.06 * (1 - sl) * (1 - ten[i]) + (rim.has(i) ? 0.1 : 0)); pos[(n + i) * 3 + e] = P[i][e] - nor[i * 3 + e] * (th + 0.12 * sl + (rim.has(i) ? 0.1 : 0)); col[i * 3 + e] = c[e] * (0.82 + 0.18 * Math.max(sl, ten[i])); col[(n + i) * 3 + e] = c[e] * (0.74 + 0.26 * Math.max(sl, ten[i])); }
    U[i * 2] = uv[i][0]; U[i * 2 + 1] = uv[i][1] * 0.6; U[(n + i) * 2] = uv[i][0] + 1.3; U[(n + i) * 2 + 1] = U[i * 2 + 1];
    // волокна сухожильного центра расходятся дугами в три листка
    const [x, , z] = P[i], w = [z + 0.055 * x * x, x]; for (const o of [0, n]) { W[(i + o) * 2] = w[0] * 1.1; W[(i + o) * 2 + 1] = 1.65 + w[1] * 0.12; }
  }
  for (let t = 0; t < tri.length; t += 3) idx.push(tri[t] + n, tri[t + 2] + n, tri[t + 1] + n); for (const [a, b] of edge) idx.push(a, a + n, b, b, a + n, b + n);
  const N = normals(pos, idx), im = [], it = [];
  for (const [out, tendon] of [[im, false], [it, true]]) { const B = new Map(); for (let t = 0; t < tri.length; t += 3) { const q = [tri[t], tri[t + 1], tri[t + 2]]; if ((ten[q[0]] + ten[q[1]] + ten[q[2]] > 1.5) !== tendon) continue; out.push(...q, q[0] + n, q[2] + n, q[1] + n); for (let e = 0; e < 3; e++) { const a = q[e], b = q[(e + 1) % 3], k = Math.min(a, b) * 1e5 + Math.max(a, b); B.has(k) ? B.delete(k) : B.set(k, [a, b]); } } for (const [a, b] of B.values()) out.push(a, a + n, b, b, a + n, b + n); }
  // замыкание по углу: столбец 0 для треугольников последнего сектора дублируется со сдвигом u на целое число тайлов
  const dup = new Map(), xp = [], xc = [], xn = [], xu = [], im2 = im.slice(); let nx = 2 * n; for (let t = 0; t < im2.length; t += 3) { const A = [0, 1, 2].map(e => Math.floor((im2[t + e] % n) / (NR + 1))); if (!A.includes(0) || !A.includes(NA - 1)) continue; for (let e = 0; e < 3; e++) if (A[e] === 0) { const v = im2[t + e]; if (!dup.has(v)) { dup.set(v, nx++); for (let c = 0; c < 3; c++) { xp.push(pos[v * 3 + c]); xc.push(col[v * 3 + c]); xn.push(N[v * 3 + c]); } xu.push(U[v * 2] + 20 * TILE, U[v * 2 + 1]); } im2[t + e] = dup.get(v); } }
  const cat = (a, b) => { const o = new Float32Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
  return [{ pos: cat(pos, xp), uv: cat(U, xu), col: cat(col, xc), idx: im2, nor: cat(N, xn), solid: null }, { pos: pos.slice(), uv: W, col: col.slice(), idx: it, nor: N.slice(), solid: null }];
}

/** Якорь подписи: ближайшая к желаемой точке вершина поверхности либо середина наружной стороны самой крупной части. */
function anchor(parts, want) {
  let best = 1e9, r = null; const near = (pos, q) => { for (let i = 0; i < pos.length; i += 3) { const d = (pos[i] - q[0]) ** 2 + (pos[i + 1] - q[1]) ** 2 + (pos[i + 2] - q[2]) ** 2; if (d < best) { best = d; r = [pos[i], pos[i + 1], pos[i + 2]]; } } };
  if (want) { for (const p of parts) near(p.pos, want); return r; }
  const p = parts.filter(q => q.solid).sort((a, b) => b.pos.length - a.pos.length)[0]; if (!p) return undefined; const { S, T, Rn } = p.solid, e = ((S >> 1) * Rn + (T >> 1)) * 3; return [p.pos[e], p.pos[e + 1], p.pos[e + 2]];
}
async function finish(ctx, bag) {
  await ctx.step('Затенение мышц');
  const occ = {}; for (const l of [1, 2, 3]) occ[l] = occupancy(bag.filter(b => b.layer === l).flatMap(b => b.parts));
  for (const b of bag) { for (const p of b.parts) shade(p, occ[b.layer]); const g = toGeom(b.parts, b.o.mo), { mo, mid, sidePart, ...o } = b.o, opt = { mat: 'muscle', color: '#ffffff', ta: 0.62, tb: 0.5, ...o, pin: anchor(b.parts, o.pin) }; if (mo) opt.anim = { wave: 'breath', morph: true }; if (mid) ctx.add(b.id, g, opt); else { ctx.add(b.id, g, { ...opt, side: 'L' }); ctx.add(b.id, mirrorGeom(g), { ...opt, side: 'R', ...(opt.pin ? { pin: [-opt.pin[0], opt.pin[1], opt.pin[2]] } : {}), ...(opt.explode ? { explode: [-opt.explode[0], opt.explode[1], opt.explode[2]] } : {}) }); } }
}
