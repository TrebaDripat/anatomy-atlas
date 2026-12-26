// Нервная система (периферия + спинной мозг, глаза) и разрез сегмента позвоночника.
import { tucked } from './tuck.js';
import { THREE, clamp, mix, smooth, add, sub, mul, dot, cross, len, norm, lerp3, dist, rng, table, noise, fbm, ridge, worley, spline, pathLength, at, frames, smin, smax, ellipsoid, capsule, sweep, union, project, drape, hex, mixC, sculpt, tube, merge, mirrorGeom, morph, prep } from './kernel.js';
import { VERT, VNAMES, CANAL_PATH, SACRUM, thoraxPoint, RIBS, ribPath, cartPath, diaphragmY, HEAD, BONY, PATHS, bodySDF, breathe } from './landmarks.js';

// ═════════════════════════ общие инструменты ═════════════════════════
const UK = 5, NT = { ts: 0.12, ta: 0.3, tb: 0.05 }, NV = '#F1D07A', IMP = { len: 40, speed: 0.8, width: 0.12, color: '#FFF3B0', gain: 1.4 };
/** Сетка (nu+1)×(nv+1) → буферы. P(i,j) ⇒ [x,y,z]; замкнутость по u, если wrapU. Нормали — по соседям сетки. */
function gridGeom(nu, nv, P, o = {}) {
  const W = nu + 1, N = W * (nv + 1), pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), col = new Float32Array(N * 3).fill(1), uv = new Float32Array(N * 2), idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const q = j * W + i, p = P(i, j); pos[q * 3] = p[0]; pos[q * 3 + 1] = p[1]; pos[q * 3 + 2] = p[2]; }
  const g3 = (i, j, c) => pos[(j * W + i) * 3 + c];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const wr = o.wrapU || (nu > 3 && (i === 0 || i === nu) && Math.abs(g3(0, j, 0) - g3(nu, j, 0)) + Math.abs(g3(0, j, 1) - g3(nu, j, 1)) + Math.abs(g3(0, j, 2) - g3(nu, j, 2)) < 1e-3), i0 = i ? i - 1 : wr ? nu - 1 : 0, i1 = i < nu ? i + 1 : wr ? 1 : nu, j0 = j ? j - 1 : 0, j1 = j < nv ? j + 1 : nv, q = (j * W + i) * 3;
    const ax = g3(i1, j, 0) - g3(i0, j, 0), ay = g3(i1, j, 1) - g3(i0, j, 1), az = g3(i1, j, 2) - g3(i0, j, 2), bx = g3(i, j1, 0) - g3(i, j0, 0), by = g3(i, j1, 1) - g3(i, j0, 1), bz = g3(i, j1, 2) - g3(i, j0, 2);
    let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; const l = Math.hypot(x, y, z) || 1; if (o.flip) { x = -x; y = -y; z = -z; } nor[q] = x / l; nor[q + 1] = y / l; nor[q + 2] = z / l;
    if (o.color) { const c = o.color(i, j, [pos[q], pos[q + 1], pos[q + 2]]); col[q] = c[0]; col[q + 1] = c[1]; col[q + 2] = c[2]; }
    if (o.uv) { const u = o.uv(i, j); uv[(j * W + i) * 2] = u[0]; uv[(j * W + i) * 2 + 1] = u[1]; }
    if (i && j) { const A = j * W + i, B = A - 1, C = A - W, D = C - 1; if (o.flip) idx.push(D, A, C, D, B, A); else idx.push(D, C, A, D, A, B); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}
/**
 * Нерв: слегка извилистый тяж с пучковым (фасцикулярным) сечением. pts — контрольные точки, r — число | массив | t⇒r.
 * o: raw (точки уже на пути), step, rad (граней), flat [ширина, толщина] и n (нормаль уплощения), w (извилистость, см), lobes, v0 (см от начала дерева), tint [r,g,b], sec (угол,t)⇒множитель радиуса
 */
function nerve(pts, r, o = {}) {
  const rq = typeof r === 'function' ? r : Array.isArray(r) ? t => { const k = r.length - 1, f = t * k, i = Math.min(k - 1, Math.floor(f)), u = f - i; return mix(r[i], r[i + 1], u * u * (3 - 2 * u)); } : () => r;
  const L = pathLength(pts), r1 = rq(0.5), TE = !o.flat1 && !o.raw && rq(1) >= 0.09 ? Math.min(0.2, 1.1 / L) : 0, TS = o.ts ? Math.min(0.2, 1.1 / L) : 0, rf = t => rq(t) * (TE && t > 1 - TE ? 0.45 + 0.55 * smooth(1, 1 - TE, t) : 1) * (TS && t < TS ? 0.5 + 0.5 * smooth(0, TS, t) : 1); const step = o.step ?? clamp(0.58 + r1 * 1.8, 0.66, 1.15), seg = o.raw ? pts.length - 1 : o.seg ?? clamp(Math.max(Math.round(L / step), (pts.length - 1) * 2), 5, 260) * 3, base = o.raw ? pts : spline(pts, seg), M = base.length, R = o.rad ?? (r1 > 0.28 ? 18 : r1 > 0.17 ? 12 : r1 > 0.09 ? 8 : 5), fr0 = frames(base, o.n), wA = o.w ?? Math.min(0.09, 0.03 + r1 * 0.25), sd = pts[0][0] * 3.1 + pts[0][1] * 1.7;
  const path = wA ? base.map((p, i) => { const t = i / (M - 1), s = t * L, k = wA * Math.min(1, Math.min(t, 1 - t) * L * 0.6); return add(p, add(mul(fr0[i].n, k * 1.6 * noise(s * 0.42, sd, 1.3)), mul(fr0[i].b, k * 1.6 * noise(s * 0.42, sd, 7.7)))); }) : base.slice();
  if (o.skin) for (let i = 0; i < M; i++) { const q = path[i], m = o.skin * (q[1] < 4 || (q[1] < 86 && Math.abs(q[0]) > 28) ? 0.42 : q[1] < 13 ? 0.8 : 1) + r1; if (q[1] < 151 && bodySDF(q[0], q[1], q[2]) > -m) path[i] = project(bodySDF, q, -m); } // не ближе o.skin к поверхности тела
  const flatEnd = o.flat1 ? 0.02 : 0.7, fr = o.n ? path.map((_, i) => { const t = norm(sub(path[Math.min(M - 1, i + 1)], path[Math.max(0, i - 1)])), n = norm(sub(o.n, mul(t, dot(o.n, t)))); return { t, n, b: cross(t, n) }; }) : frames(path), fl = o.flat || [1, 1], K = o.lobes ?? (R >= 11 ? (R >= 16 ? 6 : 4) : 0), v0 = o.v0 || 0, tn = o.tint || [1, 1, 1], ST = L / (M - 1);
  // прореживание: кольца сгущаются на изгибах и там, где меняется толщина
  const ix = [0], tol = o.tol ?? 0.007 + r1 * 0.018, mxs = R >= 11 ? 1.1 : 2.5; for (let i = 0; i < M - 1;) { let j = i + 1; for (; j < M - 1; j++) { const a = path[i], b = path[j + 1], d = sub(b, a), l = len(d) || 1e-6, ra = rf(i / (M - 1)), rb = rf((j + 1) / (M - 1)); if ((j + 1 - i) * ST > mxs) break; let bad = false; for (let k = i + 1; k <= j && !bad; k++) { const h = (k - i) / (j + 1 - i); if (len(cross(sub(path[k], a), d)) / l > tol || Math.abs(rf(k / (M - 1)) - mix(ra, rb, h)) > 0.012 + r1 * 0.04) bad = true; } if (bad) break; } ix.push(j); i = j; }
  const Q = ix.length, kI = j => ix[clamp(j - 1, 0, Q - 1)];
  const sec = (a, t, s) => { if (o.sec) return o.sec(a, t, s); if (!K) return 1; const tw = s * 0.16 + noise(s * 0.2, sd, 3) * 1.2; return 1 - 0.13 * Math.abs(Math.cos((a * K) / 2 + tw)) ** 6 + 0.02; };
  const g = gridGeom(R, Q + 1, (i, j) => { // два крайних ряда — закругление торцов
    const k = kI(j), t = k / (M - 1), f = fr[k], end = j === 0 ? -1 : j === Q + 1 ? 1 : 0, rr = end ? rf(t) * 0.02 : rf(t), a = i / R * Math.PI * 2, q = rr * sec(i === R ? 0 : a, t, t * L), p = end ? add(path[k], mul(f.t, end * rf(t) * (end > 0 ? flatEnd : 0.7))) : path[k], ca = Math.cos(a) * q * fl[1], sa = Math.sin(a) * q * fl[0];
    return [p[0] + f.n[0] * ca + f.b[0] * sa, p[1] + f.n[1] * ca + f.b[1] * sa, p[2] + f.n[2] * ca + f.b[2] * sa];
  }, { wrapU: true, uv: (i, j) => [i / R * Math.PI * 2 * Math.max(0.1, r1) * UK + 0.25 * noise(kI(j) * ST * 0.4, sd, 2), v0 + kI(j) * ST], color: (i, j) => { const s = kI(j) * ST, gr = K ? clamp((sec(i / R * Math.PI * 2, s / L, s) - 0.88) / 0.13) : 1, c = 0.9 + 0.1 * noise(s * 0.3, sd, i / R * 2); return [tn[0] * c * mix(0.78, 1, gr), tn[1] * c * mix(0.66, 1, gr), tn[2] * c * mix(0.5, 1, gr)]; } });
  g.userData = { path, L, v0, rf }; return g;
}
/** Дерево нерва: ветви отходят по касательной к стволу и продолжают отсчёт v (импульс переходит со ствола на ветви). */
function nerveTree(skin = 0.36) {
  const gs = [], T = {
    add(pts, r, o) { const g = nerve(pts, r, { skin, ...o }); gs.push(g); return g; },
    /** ветвь от parent в точке t (0..1) к точкам pts */
    br(parent, t, pts, r, o = {}) { const u = parent.userData; if (t == null) { let b = 1e9, k = 0; u.path.forEach((p, i) => { const d = dist(p, pts[0]); if (d < b) { b = d; k = i; } }); t = clamp(k / (u.path.length - 1) - Math.min(b * (o.back ?? 1.1), u.L * 0.3) / u.L, 0.02, 0.98); } else if (t < 0.94) { const b = at(u.path, t), d = norm(sub(at(u.path, t + 0.03), b)); if (dot(d, norm(sub(pts[0], b))) < 0.45) return T.br(parent, null, pts, r, o); } const rp = u.rf(t), ds = Math.min(0.4, Math.max(0.35, rp * 3.2) / u.L), a = at(u.path, Math.max(0, t - ds)), b = at(u.path, t), D0 = dist(pts[0], b), tw = norm(sub(pts[0], b)), td = norm(sub(at(u.path, Math.min(1, t + 0.01)), at(u.path, Math.max(0, t - 0.03)))), r0 = Array.isArray(r) ? r[0] : typeof r === 'number' ? r : r(0), h = Math.min(0.9, D0 * 0.3); return T.add([a, add(b, mul(tw, Math.max(0, rp - r0) * 0.5)), add(b, mul(norm(add(td, mul(tw, 1.1))), h + Math.max(0, rp - r0) * 0.5)), ...pts], r, { v0: u.v0 + Math.max(0, t - ds) * u.L, ...o }); },
    /** пучок мелких концевых веточек: из точки t ветви во все стороны конуса */
    twigs(parent, t, n, L, r, seed, o = {}) { const R = rng(seed), P = parent.userData.path, b = at(P, t), d = norm(sub(at(P, Math.min(1, t + 0.05)), at(P, Math.max(0, t - 0.05)))), f = frames([sub(b, d), add(b, d)])[0]; for (let i = 0; i < n; i++) { const a = o.plane ? (i % 2 ? 1 : -1) * (0.45 + 0.35 * R()) : 0.5, ph = o.plane ? 0 : i / n * 6.283 + R(), side = o.plane ? norm(cross(d, o.plane)) : add(mul(f.n, Math.cos(ph)), mul(f.b, Math.sin(ph))), l = L * (0.7 + 0.6 * R()), D = norm(add(mul(d, Math.cos(a)), mul(side, Math.sin(a)))); T.br(parent, clamp(t - 0.02 - 0.06 * i), [add(b, mul(D, l * 0.5)), add(b, mul(norm(add(D, mul(d, 0.5))), l))].map(p => (o.drape ? project(bodySDF, p, o.drape) : p)), [r, r * 0.6], { rad: 5, ...o }); } },
    geom: () => merge(gs), list: gs,
  }; return T;
}
/** Добавить структуру на обе стороны (правая — зеркало левой). */
function both(ctx, id, g, o = {}) { const { pin, breath, ...q } = o, p = { mat: 'nerve', color: NV, flow: IMP, ...NT, ...q }; if (breath) { morph(g, typeof breath === 'function' ? breath : breathe); p.anim = { wave: 'breath', morph: true }; } ctx.add(id, g, { side: 'L', ...p, pin }); ctx.add(id, mirrorGeom(g), { side: 'R', ...p, pin: pin && [-pin[0], pin[1], pin[2]] }); }
/** Гладко сросшееся сплетение: list = [{p:точки, r, v0}] → одна сетка с uv вдоль ближайшей ветви. */
function plexus(list, o = {}) {
  if (!o.k) return merge(list.map(e => { const m = Math.max(...e.r); return nerve(e.p, e.r, { ts: 1, v0: e.v0 || 0, w: 0.015, step: 0.42, rad: m > 0.3 ? 14 : m > 0.17 ? 11 : 9, lobes: m > 0.3 ? 5 : m > 0.17 ? 4 : 0 }); }));
  const S = list.map(e => { const f = sweep(e.p, e.r, { seg: Math.max(8, Math.round(pathLength(e.p) / 0.55)), far: 0.5 }); f.L = pathLength(f.path); f.v0 = e.v0 || 0; return f; }), b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const f of S) for (let i = 0; i < 3; i++) { b[i] = Math.min(b[i], f.bounds[i]); b[i + 3] = Math.max(b[i + 3], f.bounds[i + 3]); }
  const F = union(o.k ?? 0.22, S);
  return sculpt(F, { bounds: b, cell: o.cell ?? 0.1, lip: 1.5, smooth: 1, ao: { r: 0.6, k: 0.45 }, aoTint: [1, 1.25, 1.7], uv: (x, y, z) => { let m = 1e9, w = S[0]; for (const f of S) { const d = f(x, y, z); if (d < m) { m = d; w = f; } } const q = w.param(x, y, z); return [Math.atan2(q.u, q.v) * 0.25 * UK, w.v0 + q.t * w.L]; }, bump: o.bump });
}

// ═════════════════════════ позвоночный канал ═════════════════════════
const canalZ = table(CANAL_PATH.map(p => [p[1], p[2]]));
/** Полуширина/полутолщина спинного мозга: шейное (C4–T1) и поясничное (T10–L1) утолщения, конус у L1–L2. */
const cordR = table([[161, [0.6, 0.5]], [157, [0.56, 0.44]], [152.5, [0.68, 0.46]], [149.5, [0.72, 0.47]], [146, [0.62, 0.44]], [142, [0.48, 0.41]], [130, [0.46, 0.4]], [124, [0.5, 0.42]], [119.8, [0.6, 0.47]], [117.2, [0.55, 0.45]], [115, [0.36, 0.33]], [113.4, [0.16, 0.15]], [112.4, [0.06, 0.06]]]);
/** Уровень сегмента спинного мозга j: C1=0 … C8=7, T1=8 … T12=19, L1=20 … L5=24, S1=25 … S5=29. */
const segY = table([[0, 159.4], [3, 154.8], [7, 149.0], [8, 147.2], [13, 136.0], [19, 122.6], [24, 118.2], [29, 114.2]]);
/** Точка у межпозвонкового отверстия для нерва j (левая сторона). */
function foramen(j) {
  if (j === 0) return [1.35, 159.7, -1.7]; if (j > 24) { const k = j - 25; return [[1.85, 95.1, -6.55], [1.68, 93.05, -7.85], [1.55, 91.1, -8.6], [1.3, 89.5, -8.5], [0.9, 88.1, -8.5]][k]; }
  const a = VERT[VNAMES[j - 1]], b = j < 24 ? VERT[VNAMES[j]] : { c: SACRUM.s1, d: 1.7, back: [0, 0.3, -0.95] }, m = lerp3(a.c, b.c, j < 8 ? 0.55 : 0.44), k = norm(add(a.back, b.back)), D = (a.d + b.d) / 2; const p = add(m, mul(k, D + (j < 8 ? 0.12 : 0.5))); return [j < 8 ? 1.45 : j < 20 ? 1.45 : 1.75, p[1], p[2]];
}
const NB = 25;

export async function build(ctx0) {
  const ctx = tucked(ctx0);
  await ctx.step('Спинной мозг и корешки'); buildCord(ctx);
  await ctx.step('Глаза и зрительные нервы'); buildEyes(ctx);
  await ctx.step('Черепные нервы'); buildFace(ctx);
  await ctx.step('Плечевое сплетение'); buildBrachial(ctx);
  await ctx.step('Нервы руки'); buildArm(ctx);
  await ctx.step('Межрёберные нервы и симпатический ствол'); buildThorax(ctx);
  await ctx.step('Блуждающий и диафрагмальный нервы'); buildVagus(ctx);
  await ctx.step('Пояснично-крестцовое сплетение'); buildLumbar(ctx);
  await ctx.step('Нервы ноги'); buildLeg(ctx);
}

function buildCord(ctx) {
  // мозг: сечение с передней срединной щелью, задней срединной и боковыми бороздами
  const ys = []; for (let y = 161; y > 112.4; y -= 0.42) ys.push(y); const P = ys.map(y => [0, y, canalZ(y)]);
  const cord = gridGeom(36, P.length + 1, (i, j) => {
    const k = clamp(j - 1, 0, P.length - 1), end = j === 0 ? 1 : j === P.length + 1 ? -1 : 0, y = P[k][1], [a, b] = cordR(y), th = i / 36 * Math.PI * 2, s = Math.sin(th), c = Math.cos(th), g = (t0, w, d) => { let q = Math.abs(th - t0); q = Math.min(q, 6.2832 - q); return d * Math.exp(-((q / w) ** 2)); };
    const m = end ? 0.02 : 1 - g(0, 0.12, 0.3) - g(Math.PI, 0.1, 0.13) - g(2.45, 0.1, 0.1) - g(6.2832 - 2.45, 0.1, 0.1) - g(0.62, 0.1, 0.05) - g(6.2832 - 0.62, 0.1, 0.05) + 0.015 * noise(y * 1.4, th * 2, 5);
    const T = norm(sub(P[Math.min(P.length - 1, k + 1)], P[Math.max(0, k - 1)])), n = [0, -T[2], T[1]]; const ant = n[2] > 0 ? n : mul(n, -1), q = [s * a * m, P[k][1] + end * 0.12, P[k][2]]; return [q[0], q[1] + ant[1] * c * b * m, q[2] + ant[2] * c * b * m];
  }, { wrapU: true, flip: true, uv: (i, j) => [i / 36 * 3.5, j * 0.42], color: (i) => { const th = i / 36 * Math.PI * 2, d = Math.min(Math.abs(th), 6.2832 - th), e = Math.abs(th - Math.PI), f = Math.min(Math.abs(th - 2.45), Math.abs(th - 3.833)), k = 1 - 0.55 * Math.exp(-((d / 0.13) ** 2)) - 0.35 * Math.exp(-((e / 0.1) ** 2)) - 0.25 * Math.exp(-((f / 0.09) ** 2)); return [k, k * 0.96, k * 0.92]; } });
  ctx.add('spinal-cord', cord, { mat: 'whiteMatter', color: '#F2E6CF', pin: [0, 133, canalZ(133) - 0.42] });
  // корешки: из корешковых нитей → задний/передний корешок → ганглий → короткий ствол нерва с задней ветвью
  const T = nerveTree(), C = nerveTree(), R = rng(12);
  for (let j = 0; j < 30; j++) {
    const y = segY(j), [hw, hd] = cordR(y), z = canalZ(y), F = foramen(j), H = j > 20 ? C : T, long = y - F[1], dy = j < 8 ? 0.5 : j < 19 ? 0.75 : 0.3, r = j > 19 && j < 27 ? 0.085 : j > 3 && j < 9 ? 0.085 : 0.06, side = 1, v = 0;
    for (const post of [1, 0]) {
      if (j === 0 && post) continue; const X = hw * (post ? 0.62 : 0.56), Z = z + (post ? -hd * 0.72 : hd * 0.78), gy = y - Math.min(dy + 0.35, Math.max(0.3, long * 0.6));
      // точка схождения нитей и путь в канале (длинные корешки — снаружи от мозга, конский хвост — веером)
      const below = gy < 115, a = (j - 24) * 0.42 + (post ? 0.35 : 0), cr = 0.55, conv = below ? [0.18 + 0.25 * hw + 0.1 * (28 - j) * 0.35, gy, z + (post ? -0.2 : 0.2)] : [hw + 0.08, gy, z + (post ? -0.22 : 0.2)];
      const mids = []; if (long > 1.6) { const n = Math.ceil(long / 3); for (let k = 1; k < n; k++) { const t = k / n, yy = mix(gy, F[1] + 0.5, t); if (yy > 114.5) { const h2 = cordR(yy)[0]; mids.push([Math.max(h2 + 0.09, 0.62), yy, canalZ(yy) + (post ? -0.24 : 0.16) + 0.05 * (R() - 0.5)]); } else { const lane = clamp((29.5 - j) / 9), rad = 0.18 + 0.52 * lane, ph = mix(-1.05, 1.0, ((j * 0.37 + (post ? 0.5 : 0)) % 1)); mids.push([rad * Math.cos(ph) + 0.06 * noise(yy * 0.5, j, 2), yy, canalZ(yy) - (yy < 96 ? 0.02 : 0.05) + rad * Math.sin(ph) * (yy < 99 ? 0.3 : 0.85) + (yy < 99 ? 0.02 : 0.05) * noise(yy * 0.5, j, 9)]); } } }
      const pre = j > 24 ? [Math.min(1.2, F[0] - 0.3), F[1] + 0.4, canalZ(F[1] + 0.4) + 0.05] : [Math.min(F[0] - 0.55, 0.82), F[1] + 0.28, F[2] + (post ? -0.12 : 0.1)], rt = H.add([conv, ...mids, pre, [F[0], F[1], F[2] + (post ? -0.06 : 0.04)]], [r * 0.9, r, r, r * 1.1], { rad: 5, v0: 2, w: below ? 0.05 : 0.03, step: j > 20 ? 1.0 : 0.8, tint: post ? [1, 0.98, 0.92] : [0.97, 0.93, 0.84] });
      const nr = j > 26 ? 2 : 3; for (let q = 0; q < nr; q++) { const yy = y + (q / (nr - 1) - 0.35) * dy * 1.3, zz = canalZ(yy), h = cordR(yy); H.add([[h[0] * (post ? 0.6 : 0.52), yy, zz + (post ? -h[1] * 0.7 : h[1] * 0.76)], [h[0] * (post ? 0.92 : 0.86), yy - 0.16, zz + (post ? -h[1] * 0.62 : h[1] * 0.62)], [mix(h[0], conv[0], 0.6), mix(yy, conv[1], 0.6), mix(zz, conv[2], 0.7)], conv], 0.038, { rad: 4, w: 0, seg: 4 }); }
    }
    if (j < 25) { // ганглий и смешанный нерв
      const big = j > 3 && j < 9 ? 0.27 : j > 19 ? 0.31 : 0.21, D = norm(j < 8 ? [1, -0.3, 0.12] : [1, -0.42, -0.02]), e = add(F, mul(D, 0.9)); H.add([add(F, mul(D, -0.55)), F, add(F, mul(D, 0.55)), e], t => big * (0.42 + 0.58 * Math.exp(-(((t - 0.45) / 0.26) ** 2))), { rad: 8, v0: 4, w: 0, step: 0.2, lobes: 0 });
      if (j > 0) { const v2 = VERT[VNAMES[Math.min(23, j - 1)]], tz = v2.c[2] - v2.d - 1.2; H.add([add(F, mul(D, 0.5)), [F[0] + 0.75, F[1] - 0.45, F[2] - 0.6], [F[0] + 0.95, F[1] - 1.0, mix(F[2], tz, 0.75) - 0.5], [F[0] + 0.7, F[1] - 1.7, tz - 1.3]], [0.085, 0.07, 0.045], { rad: 5, v0: 5, seg: 5 }); }
    }
  }
  const root = { mat: 'nerve', color: '#EDD084', flow: IMP, ...NT }; const A = T.geom(); ctx.add('spinal-cord', A, root); ctx.add('spinal-cord', mirrorGeom(A), root);
  const Q = C.geom(); ctx.add('cauda-equina', Q, { ...root, color: '#F0D07A', pin: [0.4, 108, canalZ(108) - 0.7] }); ctx.add('cauda-equina', mirrorGeom(Q), { ...root, color: '#F0D07A' });
  ctx.add('cauda-equina', nerve([[0, 112.9, canalZ(112.9)], [0, 106, canalZ(106) - 0.25], [0, 99, canalZ(99) - 0.1], [0, 93.4, canalZ(93.4) - 0.1], [0, 90.6, -9.45]], [0.06, 0.05, 0.05, 0.05], { w: 0.03 }), { mat: 'ligament', color: '#DCE2E4' });
}

function buildEyes(ctx) {
  const E = HEAD.eye, R = HEAD.eyeR, wht = hex('#F4EFE8'), pk = hex('#D98A80'), blu = hex('#BFC9D2'), LIM = 0.52; // угол лимба, рад
  // склера с лёгкой розовой инъекцией к углам глаза; спереди — отверстие лимба, под ним ход к радужке
  const prof = th => { const k = th < LIM ? 1 : 1; return R * k; };
  const scl = gridGeom(48, 30, (i, j) => { const u = i / 48 * Math.PI * 2, t = j / 30; if (j < 3) { const q = [[0.02, 0.8], [0.62, 0.82], [0.6, 0.98]][j]; return [E[0] + Math.sin(u) * q[0] * R * 0.8, E[1] + Math.cos(u) * q[0] * R * 0.8, E[2] + q[1] * R * 0.93]; } const th = mix(LIM - 0.03, Math.PI, (j - 3) / 27), r = prof(th); return [E[0] + Math.sin(u) * Math.sin(th) * r, E[1] + Math.cos(u) * Math.sin(th) * r, E[2] + Math.cos(th) * r * 0.985]; }, { wrapU: true, uv: (i, j) => [i * 0.1, j * 0.1], color: (i, j) => { const u = i / 48 * Math.PI * 2, th = j / 30 * Math.PI, side = Math.abs(Math.sin(u)), v = smooth(0.5, 0.95, ridge(Math.sin(u) * 2.2 + 3, Math.cos(u) * 5 + 1, th * 2)), k = side ** 2 * smooth(0.6, 1.3, th) * (0.18 + 0.5 * v), l = smooth(0.62, 0.5, th); return mixC(mixC(wht, pk, k), blu, l * 0.6); } });
  const iris = [hex('#2C5F7C'), hex('#7FB2C8'), hex('#B98B4E'), hex('#0E2430')];
  const ir = gridGeom(84, 10, (i, j) => { const u = i / 84 * Math.PI * 2, q = j / 10, r = mix(0.235, 0.6, q), rf = 0.012 * Math.sin(u * 31 + 3 * noise(q * 4, u * 3, 1)) * Math.sin(q * 3.1); return [E[0] + Math.sin(u) * r, E[1] + Math.cos(u) * r, E[2] + R * 0.85 - 0.02 + 0.045 * Math.sin(q * 3.14) + rf - (j === 0 ? 0.05 : 0) - (j === 10 ? 0.06 : 0)]; }, { wrapU: true, flip: false, color: (i, j) => { const u = i / 84 * 6.2832, q = j / 10, s = 0.5 + 0.5 * noise(Math.sin(u) * 9, Math.cos(u) * 9, q * 1.2), t = 0.5 + 0.5 * noise(Math.sin(u) * 22, Math.cos(u) * 22, q * 2); let c = mixC(iris[0], iris[1], clamp(s * 0.8 + t * 0.4 - 0.15)); c = mixC(c, iris[2], smooth(0.42, 0.12, q) * 0.75); return mixC(c, iris[3], Math.max(smooth(0.8, 1, q) * 0.85, smooth(0.08, 0, q) * 0.9)); } });
  const pup = prep(new THREE.CircleGeometry(0.25, 32), hex('#020203')); pup.translate(E[0], E[1], E[2] + R * 0.85 - 0.028);
  const cor = gridGeom(40, 12, (i, j) => { const u = i / 40 * 6.2832, q = 1 - j / 12, a = q * 0.86, rc = 0.79; const r = Math.sin(a) * rc; return [E[0] + Math.sin(u) * r, E[1] + Math.cos(u) * r, E[2] + R * 0.868 - 0.515 + Math.cos(a) * rc]; }, { wrapU: true, flip: true });
  const o = s => ({ side: s > 0 ? 'L' : 'R', pin: [s * E[0], E[1], E[2] + R * 1.1] });
  for (const s of [1, -1]) { const f = g => (s > 0 ? g : mirrorGeom(g)); ctx.add('eye', f(scl), { mat: 'cartilage', color: '#ffffff', rough: 0.16, cc: 0.9, tex: null, cap: '#E8DDD0', ...o(s) }); ctx.add('eye', f(ir), { mat: 'organ', color: '#ffffff', rough: 0.45, cc: 0, tex: null, ...o(s) }); ctx.add('eye', f(pup), { mat: 'organ', color: '#ffffff', rough: 0.2, tex: null, ...o(s) }); ctx.add('eye', f(cor), { mat: 'glass', opacity: 0.1, order: 5, ...o(s) }); }
  // зрительный нерв: оболочка, S-образный ход в глазнице, канал, хиазма, зрительный тракт
  const oc = HEAD.opticCanal, n = plexus([{ p: [[E[0] - 0.22, E[1] + 0.02, E[2] - 1.12], [E[0] - 0.5, E[1] - 0.12, 4.4], [2.0, 164.55, 3.2], oc, [1.0, 164.95, 1.5], [0.45, 165.0, 1.1], [0, 165.0, 0.9]], r: [0.27, 0.23, 0.22, 0.2, 0.2, 0.21, 0.2] }, { p: [[0.0, 165.0, 0.9], [0.6, 165.1, 0.45], [1.35, 165.3, -0.3], [1.9, 165.6, -1.2]], r: [0.2, 0.19, 0.16, 0.12], v0: 6 }, { p: [[0.25, 164.99, 1.0], [0, 165.0, 0.85]], r: [0.21, 0.23] }], { cell: 0.1, k: 0.18 });
  const col = '#F0D98E'; both(ctx, 'n-optic', n, { color: col, flow: { ...IMP, len: 16, dir: 1 }, pin: [2.55, 164.6, 4.2] });
}

/** Поверхность мягких тканей головы (упрощённая модель кожи лица): ветви V и VII ложатся между ней и черепом. */
function headSoft() {
  const E = ellipsoid, occ = E([0, 165.1, -4.1], [7.3, 6.6, 6.35]), temple = E([3.2, 165.3, 1.2], [4.8, 4.4, 5.3]), brow = sweep([[0, 165.9, 8.15], [1.5, 166.2, 7.95], [3.6, 166.25, 7.05], [5.3, 165.5, 4.9]], [0.86, 0.86, 0.84, 0.55], { seg: 10 }), cheek = E([4.55, 161.3, 4.9], [1.9, 1.6, 2.15], [0, 32, -14]), arch = sweep([[5.2, 161.5, 4.4], [5.85, 161.9, 2.2], [6.0, 162.1, 0.2]], [0.8, 0.7, 0.65], { seg: 6 }), orb = sweep([[4.95, 165.5, 5.3], [5.0, 164.0, 4.6], [4.8, 162.4, 4.8]], [0.78, 0.75, 0.8], { seg: 6 });
  const muzzle = E([0, 157.8, 5.9], [3.7, 3.0, 3.25]), jowl = E([3.0, 155.7, 4.9], [1.9, 2.3, 2.7]), chin = E([0, 153.75, 6.9], [2.1, 1.65, 2.2]), jaw = sweep([[1.2, 153.2, 6.9], [3.9, 153.9, 3.8], [5.0, 155.3, 0.7], [5.45, 158.4, -0.1]], [1.05, 0.95, 1.0, 0.8], { seg: 14 }), mass = E([5.0, 157.6, 2.0], [1.2, 2.7, 1.9], [0, 0, 8]), buccal = E([4.0, 159.0, 3.9], [2.0, 3.4, 3.2], [0, 20, 6]), nose = sweep([[0, 165.0, 7.95], [0, 163.4, 8.75], [0, 161.9, 9.75], [0, 160.95, 10.5]], [0.76, 0.8, 0.86, 0.9], { seg: 8 });
  return (x0, y, z) => { const x = Math.abs(x0); let d = bodySDF(x, y, z); if (z < 4) d = smin(d, occ(x, y, z), 1.6); if (z > -7 && y > 151) { d = smin(d, temple(x, y, z), 1.1); d = smin(d, jaw(x, y, z), 0.9); d = smin(d, chin(x, y, z), 0.9); d = smin(d, mass(x, y, z), 0.9); d = smin(d, buccal(x, y, z), 1.6); d = smin(d, cheek(x, y, z), 1.6); d = smin(d, arch(x, y, z), 1.5); if (z > 0) { d = smin(d, jowl(x, y, z), 1.4); d = smin(d, muzzle(x, y, z), 1.4); d = smin(d, brow(x, y, z), 1); d = smin(d, orb(x, y, z), 1.7); d = smin(d, nose(x, y, z), 0.9); } } return d; };
}
function buildFace(ctx) {
  const D = -0.17, HS = headSoft(), dr = (pts, n) => drape(HS, pts, D, n ?? Math.max(6, Math.round(pathLength(pts) / 0.55)));
  // ── V пара
  const T = nerveTree(), root = T.add([[1.5, 163.2, 0.3], [2.2, 163.0, 0.9], [2.65, 162.6, 1.25]], [0.17, 0.18, 0.2], { rad: 9, w: 0 }), gan = T.add([[2.35, 162.75, 0.85], [2.6, 162.5, 1.25], [2.75, 162.3, 1.7]], t => 0.12 + 0.2 * Math.sin(Math.PI * clamp(t * 0.9 + 0.05)), { flat: [1.25, 0.7], n: [0.4, 1, 0], rad: 11, w: 0, step: 0.12 });
  const v1 = T.add([[2.65, 162.6, 1.4], [2.45, 163.9, 2.5], [2.5, 165.4, 4.2], [2.6, 165.75, 6.4], [2.55, 165.75, 7.7]], [0.13, 0.1, 0.085], { v0: 2 });
  const so = T.add([[2.6, 165.75, 6.6], [2.55, 165.8, 7.6], ...dr([[2.6, 166.6, 8.3], [2.8, 168.6, 8], [3.1, 170.9, 6.6], [3.3, 173.0, 3.8], [3.0, 174.4, 0.6]], 16)], [0.085, 0.07, 0.055, 0.04], { v0: 6, w: 0.05 });
  T.add([[2.55, 165.6, 5.6], [1.9, 165.8, 7.4], ...dr([[1.4, 166.5, 8.6], [1.25, 168.4, 8.4], [1.35, 170.6, 7.4]], 9)], [0.07, 0.055, 0.04], { v0: 5 });
  for (const [, a, b, c] of [[0.38, [2.0, 169.2, 8.2], [1.6, 171.2, 7.0], [1.5, 173.0, 5.2]], [0.46, [4.0, 169.6, 6.8], [4.7, 171.2, 5.0], [5.0, 172.4, 2.8]], [0.6, [2.3, 172.4, 5.8], [1.9, 174.0, 3.4], [1.7, 174.9, 1.0]]]) T.br(so, null, dr([a, b, c], 8), [0.052, 0.036], { w: 0.04 });
  const v2 = T.add([[2.7, 162.4, 1.5], [2.7, 162.7, 2.8], [3.1, 162.55, 4.6], [3.05, 162.15, 6.6], [2.95, 161.8, 7.5]], [0.12, 0.1, 0.09], { v0: 2 });
  for (const p of [[[3.3, 162.4, 8.1], [3.9, 162.9, 7.9]], [[2.3, 161.6, 8.7], [1.7, 161.5, 9.3], [1.3, 161.0, 9.8]], [[2.5, 160.6, 8.9], [2.0, 159.6, 9.2], [1.6, 158.8, 9.4]], [[2.9, 160.5, 8.7], [2.9, 159.4, 8.8], [2.7, 158.4, 8.9]], [[3.5, 160.6, 8.2], [3.9, 159.6, 7.9], [4.0, 158.7, 7.7]]]) T.br(v2, 0.97, dr(p, 6), [0.06, 0.05, 0.035], { w: 0.05 });
  const v3 = T.add([[2.75, 162.3, 1.35], [2.95, 161.2, 1.0], [3.3, 160.2, 1.1]], [0.14, 0.13, 0.12], { v0: 2, w: 0 });
  const ian = T.add([[3.2, 160.5, 1.05], [3.9, 159.2, 1.2], [4.45, 158.2, 1.0], [4.65, 156.7, 1.5], [4.2, 155.3, 3.2], [3.4, 154.9, 4.7], [3.05, 154.95, 5.75]], [0.1, 0.09, 0.085], { v0: 4 });
  for (const p of [[[2.9, 155.3, 7.3], [2.3, 155.9, 8.3], [1.6, 156.5, 8.9]], [[2.8, 154.8, 7.4], [2.0, 154.5, 8.5], [1.2, 154.1, 9.0]], [[3.2, 155.4, 7.0], [3.1, 156.2, 7.8], [3.0, 156.9, 7.9]]]) T.br(ian, 0.985, dr(p, 7), [0.055, 0.035], { w: 0.04 });
  T.add([[3.2, 160.5, 1.05], [3.5, 159.0, 1.7], [3.3, 157.2, 3.2], [1.9, 155.9, 4.6], [0.9, 156.4, 6.3]], [0.09, 0.08, 0.045], { v0: 4 });   // язычный
  T.add([[3.25, 160.4, 1.1], [4.4, 159.9, 2.4], [5.0, 158.8, 4.4], [4.7, 158.1, 5.9]], [0.07, 0.055, 0.035], { v0: 4 });                         // щёчный
  const at1 = T.add([[3.2, 160.5, 1.0], [4.3, 160.8, 0.0], [5.6, 161.0, -0.9], ...dr([[6.7, 162.2, 0.0], [7.0, 164.2, 0.5], [7.1, 166.4, 0.5], [6.9, 168.6, 0.2], [6.3, 170.8, -0.3]], 14)], [0.085, 0.075, 0.06, 0.04], { v0: 4 }); // ушно-височный
  T.br(at1, null, dr([[6.8, 167.6, 2.2], [6.3, 169.4, 3.4], [5.6, 171.0, 3.6]], 8), [0.05, 0.035]); T.br(at1, null, dr([[7.0, 168.0, -1.6], [6.7, 169.6, -3.0]], 6), [0.05, 0.035]);
  const br = { breath: false }; both(ctx, 'nn-cranial', T.geom(), { part: 'Тройничный нерв (V)', partLat: 'Nervus trigeminus', ...br, pin: dr([[2.7, 168.4, 8.2], [2.8, 168.6, 8]], 1)[1] });
  // ── VII пара: «гусиная лапка»
  const F = nerveTree(), pes = [6.15, 158.9, 0.7], tr = F.add([[4.6, 161.2, -1.7], [4.85, 160.1, -1.9], [5.5, 159.2, -1.1], pes], [0.12, 0.13, 0.15], { rad: 9, w: 0.02 }), up = F.add([[5.7, 159.1, -0.5], pes, ...dr([[6.5, 160.0, 1.7], [6.6, 161.2, 2.6]], 3)], [0.12, 0.11, 0.09], { v0: 3 }), dn = F.add([[5.7, 159.1, -0.5], [6.05, 158.6, 0.5], ...dr([[6.0, 157.4, 1.7], [5.8, 156.5, 2.4]], 3)], [0.12, 0.1, 0.085], { v0: 3 });
  const fan = (par, t, pts, r, forks) => { const g = F.br(par, t, dr(pts), [r, r * 0.8, 0.04], { w: 0.07 }); for (const [, p] of forks) F.br(g, null, dr(p), [0.05, 0.034], { w: 0.05 }); return g; };
  fan(up, 0.92, [[6.9, 163.2, 2.6], [6.75, 165.4, 4.0], [5.9, 167.2, 5.9], [4.7, 168.2, 7.2]], 0.075, [[0.4, [[6.95, 166.0, 2.8], [6.7, 168.0, 3.2], [6.1, 169.6, 3.9]]], [0.62, [[6.0, 165.9, 5.9], [4.9, 166.6, 7.3], [3.9, 166.9, 8.0]]]]);
  fan(up, 0.95, [[6.5, 162.6, 4.0], [6.0, 164.2, 5.7], [5.3, 165.2, 6.8]], 0.065, [[0.55, [[6.0, 163.0, 5.6], [5.4, 163.6, 6.8]]]]);
  fan(up, 0.9, [[6.35, 161.5, 4.0], [5.4, 162.0, 6.3], [4.5, 162.2, 7.5]], 0.07, [[0.5, [[5.4, 161.2, 6.6], [4.4, 160.9, 7.8], [3.4, 160.9, 8.5]]]]);
  fan(up, 0.6, [[6.2, 160.0, 3.6], [5.2, 159.9, 6.4], [3.6, 159.6, 8.2], [2.3, 160.0, 8.9]], 0.07, [[0.5, [[4.8, 159.0, 6.9], [3.6, 158.4, 8.2], [2.6, 158.2, 8.9]]], [0.75, [[3.2, 160.6, 8.6], [2.3, 161.3, 9.0]]]]);
  fan(dn, 0.75, [[5.9, 157.9, 3.6], [5.0, 157.2, 6.1], [3.7, 156.9, 7.8], [2.5, 156.8, 8.7]], 0.068, [[0.45, [[5.0, 158.0, 6.2], [4.1, 158.1, 7.6]]]]);
  fan(dn, 0.95, [[5.5, 155.4, 3.6], [4.7, 154.6, 5.6], [3.5, 154.0, 7.2], [2.0, 153.6, 8.2]], 0.065, [[0.6, [[3.9, 155.0, 7.0], [2.9, 155.6, 8.0]]], [0.8, [[2.4, 154.6, 8.4], [1.6, 155.0, 8.9]]]]);
  fan(dn, 0.9, [[5.5, 154.6, 2.4], [5.3, 152.4, 2.4], [4.9, 150.0, 2.9], [4.2, 147.6, 3.6]], 0.06, [[0.45, [[4.9, 151.8, 3.6], [4.2, 150.2, 4.6]]]]);
  F.add([[5.5, 159.2, -1.1], ...dr([[6.2, 159.8, -3.0], [6.9, 161.8, -4.0], [6.8, 163.6, -5.4], [5.6, 164.6, -7.4]], 9)], [0.07, 0.055, 0.035], { v0: 3 });  // задний ушной
  both(ctx, 'nn-cranial', F.geom(), { part: 'Лицевой нерв (VII)', partLat: 'Nervus facialis', color: '#F4D57A', ...br, pin: dr([[5.4, 162.0, 6.3], [5.4, 162, 6.3]], 1)[0] });
}

// ═════════════════════════ плечевое сплетение ═════════════════════════
function buildBrachial(ctx) {
  const f = [4, 5, 6, 7, 8].map(foramen), o = (p, x, y, z) => [p[0] + x, p[1] + y, p[2] + z], [c5, c6, c7, c8, t1] = f;
  // узлы: стволы → разделения → пучки вокруг подмышечной артерии
  const UT = [5.0, 148.7, -1.35], UT2 = [6.7, 147.4, -1.15], MT = [5.2, 147.4, -1.9], MT2 = [6.9, 146.4, -1.35], LT = [5.3, 146.1, -2.35], LT2 = [6.7, 145.55, -1.75], LC = [11.6, 142.75, 0.1], LC2 = [14.0, 140.95, 0.15], PC = [11.6, 142.3, -0.8], PC2 = [13.9, 140.3, -0.95], MC = [11.7, 141.05, -0.65], MC2 = [13.7, 139.35, -0.3], M = [16.2, 137.9, 0.15], X = lerp3;
  const L = [
    { p: [f[0], o(c5, 1.4, -0.45, 0.45), [3.9, 150.2, -0.75], UT, X(UT, UT2, 0.5)], r: [0.16, 0.17, 0.17, 0.17, 0.12] }, { p: [f[1], o(c6, 1.4, -0.4, 0.4), [3.9, 149.2, -1.25], UT, X(UT, UT2, 0.5)], r: [0.18, 0.18, 0.18, 0.17, 0.12] }, { p: [f[2], o(c7, 1.5, -0.45, 0.3), MT, MT2, [7.9, 145.85, -1.05]], r: [0.19, 0.2, 0.2, 0.2, 0.12] },
    { p: [f[3], o(c8, 1.3, -0.35, 0.3), [4.1, 146.6, -2.9], LT, X(LT, LT2, 0.5)], r: [0.18, 0.19, 0.19, 0.18, 0.12] }, { p: [f[4], [2.4, 145.75, -4.2], [3.9, 145.75, -3.3], LT, X(LT, LT2, 0.5)], r: [0.14, 0.15, 0.16, 0.16, 0.12] },
    { p: [X(UT, UT2, 0.15), UT2, [7.8, 146.5, -0.95]], r: [0.21, 0.23, 0.13], v0: 5 }, { p: [X(LT, LT2, 0.15), LT2, [7.8, 144.85, -1.3]], r: [0.2, 0.21, 0.13], v0: 5 },
    { p: [X(UT, UT2, 0.7), [7.8, 146.6, -0.75], [9.6, 145.15, -0.2], LC, X(LC, LC2, 0.35)], r: [0.13, 0.17, 0.16, 0.17, 0.13], v0: 7 }, { p: [X(MT, MT2, 0.7), [7.9, 145.85, -0.95], [9.6, 144.3, -0.35], LC, X(LC, LC2, 0.35)], r: [0.12, 0.15, 0.15, 0.16, 0.13], v0: 7 }, { p: [X(LT, LT2, 0.7), [8.6, 144.2, -1.15], [10.1, 142.5, -1.05], MC, MC2, [14.9, 138.0, -0.75]], r: [0.14, 0.2, 0.2, 0.21, 0.21, 0.12], v0: 7 },           // передние разделения
    { p: [X(UT, UT2, 0.7), [7.7, 146.45, -1.35], [9.4, 145.0, -1.35], PC, X(PC, PC2, 0.35)], r: [0.13, 0.15, 0.15, 0.16, 0.13], v0: 7 }, { p: [X(MT, MT2, 0.7), [7.9, 145.6, -1.4], [9.6, 144.0, -1.3], PC, X(PC, PC2, 0.35)], r: [0.12, 0.14, 0.14, 0.16, 0.13], v0: 7 }, { p: [X(LT, LT2, 0.7), [8.4, 144.6, -1.7], [10.0, 143.3, -1.4], PC, X(PC, PC2, 0.35)], r: [0.1, 0.11, 0.11, 0.13, 0.1], v0: 7 },       // задние разделения
    { p: [X(LC, LC2, 0.1), LC2, [15.0, 139.8, 0.35]], r: [0.2, 0.21, 0.12], v0: 12 }, { p: [X(PC, PC2, 0.1), PC2, [15.0, 138.9, -1.25], [16.4, 136.6, -1.85]], r: [0.22, 0.24, 0.2, 0.13], v0: 12 },
    { p: [X(LC, LC2, 0.75), [15.2, 139.5, 0.3], M, [17.2, 135.9, -0.4]], r: [0.13, 0.15, 0.16, 0.1], v0: 15 }, { p: [X(MC, MC2, 0.8), [15.0, 138.85, 0.2], M, [17.2, 135.9, -0.4]], r: [0.12, 0.14, 0.15, 0.1], v0: 15 },                       // «М»: корешки срединного нерва
    { p: [X(MC, MC2, 0.8), [15.3, 137.3, -0.85], [16.6, 135.2, -1.4]], r: [0.14, 0.16, 0.1], v0: 15 },                                                                                                                   // локтевой
    { p: [X(LC, LC2, 0.8), [15.4, 139.6, 0.7], [16.4, 138.3, 0.85], [17.2, 136.8, 0.8]], r: [0.11, 0.13, 0.13, 0.08], v0: 15 }, { p: [X(PC, PC2, 0.8), [15.2, 138.8, -1.75], [15.9, 137.9, -2.4], [16.6, 137.0, -3.0]], r: [0.13, 0.14, 0.13, 0.08], v0: 15 }, // мышечно-кожный, подмышечный
  ];
  both(ctx, 'plexus-brachial', plexus(L, {}), { pin: [9.0, 145.65, -0.1], part: 'Стволы и пучки', partLat: 'Trunci et fasciculi plexus brachialis' });
  // короткие ветви
  const S = nerveTree(), ss = S.add([UT2, [8.8, 146.4, -2.6], [11.2, 144.3, -4.4], [12.3, 142.65, -5.3], [12.7, 141.75, -6.45], [13.75, 140.5, -6.1], [13.9, 139.2, -5.95], [13.1, 137.6, -7.0], [11.6, 136.2, -9.25]], [0.11, 0.1, 0.09, 0.045], { v0: 7 }); S.br(ss, null, [[11.5, 142.4, -7.35], [10.4, 142.5, -8.45]], [0.06, 0.036]);
  const lt = S.add([[3.4, 149.6, -1.7], [5.4, 147.6, -3.2], [7.6, 145.6, -4.4], ...[[142.6, 74], [139.6, 80], [136, 84], [131.5, 86], [127, 86], [123, 84]].map(([y, th]) => thoraxPoint(y, th, 1, 1.25))], [0.08, 0.085, 0.08, 0.05], { v0: 4 }); for (let i = 0; i < 6; i++) S.br(lt, 0.45 + i * 0.09, [thoraxPoint(137.6 - i * 2.7, 76 - (i % 2) * 4, 1, 1.25), thoraxPoint(136 - i * 2.7, 68, 1, 1.2)], [0.045, 0.032]); // длинный грудной
  const td = S.add([PC2, [14.7, 138.0, -2.4], [14.9, 134.4, -4.3], [14.9, 129.6, -5.6], [14.5, 125.4, -6.4]], [0.09, 0.085, 0.05], { v0: 15 }); S.twigs(td, 0.75, 2, 2.6, 0.045, 4); // грудоспинной
  const lp = S.add([LC, [12.0, 142.2, 1.7], [11.4, 141.0, 3.7], [10.0, 139.3, 5.4]], [0.07, 0.065, 0.04], { v0: 12 }); S.br(lp, 0.6, [[12.4, 139.8, 4.3], [12.6, 138.0, 5.0]], [0.05, 0.034]); S.add([MC, [12.0, 140.3, 1.2], [11.6, 138.4, 3.4], [10.6, 136.6, 4.9]], [0.06, 0.055, 0.035], { v0: 12 });
  both(ctx, 'plexus-brachial', S.geom(), { part: 'Короткие ветви', partLat: 'Rami breves plexus brachialis', pin: thoraxPoint(136, 84, 1, 1.35) });
  const A = nerveTree(), ax = A.add([[15.9, 137.9, -2.4], [16.9, 136.5, -3.4], [18.3, 136.0, -4.0], [20.0, 136.2, -3.6], [21.0, 136.0, -2.3], [21.1, 135.6, -0.9], [20.7, 134.8, 0.5], [20.6, 133.2, 1.4], [20.9, 131.0, 1.6]], [0.14, 0.14, 0.12, 0.09, 0.05], { v0: 17, step: 0.4 }); for (const p of [[[19.3, 135.0, -4.7], [19.9, 132.6, -5.3], [20.7, 129.6, -5.1], [21.4, 127.4, -4.4]], [[20.8, 135.2, -4.0], [21.6, 132.6, -4.4], [22.4, 129.4, -4.0], [22.8, 127.0, -3.3]], [[21.8, 134.6, -2.4], [22.6, 131.8, -2.6], [23.1, 128.8, -2.5]], [[21.7, 134.3, -0.7], [22.4, 131.6, -0.4], [22.8, 128.8, -0.5]]]) A.br(ax, null, p, [0.07, 0.055, 0.034], { w: 0.08 });
  both(ctx, 'plexus-brachial', A.geom(), { part: 'Подмышечный нерв', partLat: 'Nervus axillaris', pin: [18.3, 136.0, -4.14] });
  const mc = nerveTree(), m0 = mc.add([[16.4, 138.3, 0.85], [18.3, 134.4, 0.7], [20.4, 128.6, 0.75], [22.8, 121.6, 0.85], [25.6, 115.6, 0.95], [27.8, 110.8, 0.9], [29.8, 105.4, 1.2], [32.2, 97.8, 1.3], [34.6, 90.0, 0.95]], [0.14, 0.14, 0.12, 0.09, 0.05], { v0: 17 }); mc.br(m0, 0.22, [[20.4, 129.4, 1.5], [21.2, 127.2, 1.7]], [0.06, 0.035]); mc.br(m0, 0.34, [[22.3, 122.0, 0.2], [23.4, 119.4, -0.2]], [0.06, 0.035]); mc.br(m0, 0.66, [[30.4, 104.6, 0.4], [32.4, 99.4, -0.2], [34.2, 93.0, -0.6]], [0.055, 0.034]);
  both(ctx, 'plexus-brachial', mc.geom(), { part: 'Мышечно-кожный нерв', partLat: 'Nervus musculocutaneus', pin: [22.8, 121.6, 1.0] });
  const md = nerveTree(), c0 = md.add([[14.3, 139.0, -0.05], [16.5, 135.2, -0.7], [18.4, 130.8, -0.5], [20.6, 124.4, 0.1], [22.7, 117.6, 0.6], [24.6, 111.4, 1.0], [26.6, 104.6, 1.3], [28.8, 96.0, 1.6], [30.6, 89.6, 1.5]], [0.09, 0.085, 0.07, 0.045], { v0: 16 }); md.br(c0, 0.42, [[21.9, 116.6, -0.6], [22.4, 112.4, -1.6], [23.8, 106.6, -2.2], [26.4, 97.6, -2.0]], [0.06, 0.036]); md.br(c0, 0.62, [[26.8, 107.4, 1.6], [28.8, 101.8, 1.9]], [0.05, 0.034]);
  both(ctx, 'plexus-brachial', md.geom(), { part: 'Медиальный кожный нерв предплечья', partLat: 'Nervus cutaneus antebrachii medialis', pin: [20.6, 124.4, 0.2] });
}

// ═════════════════════════ рука ═════════════════════════
const FIN = BONY.mcp.map((m, i) => { const t = BONY.tips[i], d = norm(sub(t, m)), s = norm(cross(d, [0, 0, 1])); return { m, t, d, s: s[0] > 0 ? s : mul(s, -1), L: dist(m, t) }; }); // s — к лучевой (латеральной) стороне
/** Собственный пальцевой нерв: палец i, сторона side (+1 лучевая), face (+1 ладонь, −1 тыл). */
const digital = (i, side, face = 1, end = 0.93) => { const f = FIN[i], w = i ? 0.52 : 0.62, h = face > 0 ? (i ? 0.58 : 0.74) : 0.7, q = (t, k = 1) => add(add(add(f.m, mul(f.d, f.L * t)), mul(f.s, side * w * k * mix(1, 0.72, t))), [0, 0, face * h * mix(1, 0.7, t)]); return face > 0 ? [q(0.12, 1.02), q(0.4), q(0.68), q(end, 0.75)] : [q(0.12, 1.02), q(0.36), q(end, 0.75)]; };
function handDigits(T, par, t, pairs, face, r = 0.062) { for (const [web, list] of pairs) { const c = T.br(par, t, web, [r * 1.25, r * 1.15], { w: 0.04 }); for (const [i, s] of list) { const g = T.br(c, 0.95, digital(i, s, face, face > 0 ? 0.93 : 0.62), [r, r * 0.9, 0.036], { w: 0.03 }); if (face > 0) T.twigs(g, 0.97, 3, 0.45, 0.026, i * 7 + s, { w: 0 }); } } }

function buildArm(ctx) {
  // срединный
  let T = nerveTree(); const m = T.add([[16.4, 137.6, 0.05], [17.6, 135.0, -0.55], [18.8, 131.6, -0.85], [20.2, 126.8, -0.75], [21.5, 121.6, -0.5], [23.0, 116.4, -0.3], [24.9, 111.2, 0.25], [26.2, 107.4, 0.45], [27.7, 102.6, 0.55], [29.6, 96.6, 0.75], [31.8, 90.6, 1.0], [33.3, 86.9, 1.2], [34.3, 84.2, 1.2], [34.7, 82.9, 1.2]], [0.13, 0.21, 0.2, 0.19, 0.19, 0.17], { flat: [1.12, 0.85], n: [0, 0, 1], v0: 18 });
  for (const [t, p] of [[0.5, [[26.0, 109.0, 1.3], [27.6, 106.4, 1.8]]], [0.53, [[25.6, 106.8, 1.3], [25.9, 104.2, 1.6]]], [0.6, [[29.4, 101.4, 1.2], [30.2, 98.8, 1.4]]]]) T.br(m, t, p, [0.065, 0.036]);
  T.br(m, 0.57, [[28.6, 102.6, -0.5], [30.0, 97.6, -0.7], [31.5, 92.2, 0.0], [32.6, 88.6, 0.6]], [0.07, 0.065, 0.04]); T.br(m, 0.9, [[33.9, 85.6, 1.75], [34.5, 83.4, 1.75], [34.6, 81.9, 1.7]], [0.05, 0.034]);                                // передний межкостный, ладонная ветвь
  const th = T.br(m, 0.99, [[35.6, 82.6, 1.65], [36.5, 82.2, 2.0]], [0.075, 0.06]); T.twigs(th, 0.9, 4, 0.9, 0.04, 5);
  handDigits(T, m, 0.995, [[[[36.2, 81.6, 1.75], [37.3, 80.9, 2.1]], [[0, 1], [0, -1]]], [[[36.6, 80.4, 1.4], [37.3, 78.8, 1.35]], [[1, 1]]], [[[35.9, 80.0, 1.3], [36.7, 77.8, 1.25]], [[1, -1], [2, 1]]], [[[35.0, 79.9, 1.3], [35.3, 77.6, 1.2]], [[2, -1], [3, 1]]]], 1);
  both(ctx, 'n-median', T.geom(), { pin: [29.6, 96.6, 0.95] });
  // локтевой: позади медиального надмыщелка, канал Гийона
  T = nerveTree(); const u = T.add([[15.3, 137.3, -0.85], [16.6, 135.2, -1.4], [18.2, 131.0, -1.85], [19.6, 125.8, -2.25], [21.0, 120.4, -3.0], [22.6, 115.6, -3.75], [23.75, 112.6, -4.25], [24.35, 110.9, -4.15], [24.9, 108.8, -3.2], [25.7, 105.6, -1.7], [27.0, 101.0, -0.65], [28.7, 94.8, 0.15], [30.4, 88.9, 0.75], [31.6, 85.9, 1.4], [32.55, 84.3, 1.5]], [0.11, 0.175, 0.17, 0.16, 0.13], { v0: 18 });
  for (const [t, p] of [[0.55, [[25.3, 107.6, -3.6], [26.0, 105.0, -3.2]]], [0.6, [[26.8, 104.6, -1.3], [28.2, 101.6, -1.2]]]]) T.br(u, t, p, [0.06, 0.036]);
  const dsu = T.br(u, 0.83, [[29.3, 91.4, -0.8], [29.8, 87.8, -2.1], [30.9, 85.6, -2.15], [31.8, 84.0, -1.7], [32.9, 81.4, -0.9]], [0.085, 0.08, 0.07], { w: 0.04 }); handDigits(T, dsu, 0.96, [[[[32.3, 79.9, -0.5]], [[4, -1]]], [[[33.7, 79.6, -0.6], [33.9, 78.4, -0.4]], [[4, 1], [3, -1]]]], -1, 0.055);
  handDigits(T, u, 0.99, [[[[32.0, 82.2, 1.75], [32.5, 79.8, 1.5]], [[4, -1]]], [[[32.9, 81.8, 1.6], [33.8, 78.8, 1.35]], [[4, 1], [3, -1]]]], 1); T.br(u, 0.985, [[33.0, 83.0, 1.0], [34.3, 81.9, 0.95], [35.7, 82.0, 0.95], [36.5, 82.2, 0.95]], [0.075, 0.06, 0.038], { w: 0.02 });
  both(ctx, 'n-ulnar', T.geom(), { pin: [23.75, 112.6, -4.45] });
  // лучевой: спирально сзади плечевой кости, к латеральному надмыщелку
  T = nerveTree(); const r = T.add([[15.0, 138.9, -1.25], [16.4, 136.6, -1.85], [17.7, 133.8, -2.7], [19.2, 130.6, -3.65], [21.2, 127.4, -4.0], [23.2, 124.0, -3.55], [24.95, 120.8, -2.6], [26.35, 116.9, -1.6], [27.5, 113.2, -0.75], [28.4, 111.0, -0.55]], [0.14, 0.21, 0.2, 0.18, 0.16], { v0: 18, flat: [1.1, 0.9] });
  for (const [t, p] of [[0.22, [[18.2, 131.0, -4.4], [18.6, 127.4, -5.0]]], [0.3, [[19.8, 128.6, -4.9], [21.0, 124.4, -5.4]]], [0.42, [[22.2, 124.6, -5.0], [23.6, 119.6, -5.2], [25.6, 113.6, -4.6]]]]) T.br(r, t, p, [0.07, 0.04]);
  T.br(r, 0.5, [[24.6, 121.8, -3.9], [26.8, 115.8, -4.2], [28.9, 109.6, -4.1], [31.0, 101.0, -3.3], [32.8, 93.0, -2.3]], [0.07, 0.06, 0.036]);                                                                                                     // задний кожный предплечья
  const sr = T.br(r, 0.97, [[29.2, 108.0, -0.05], [30.3, 103.6, 0.3], [32.2, 97.2, 0.45], [34.0, 91.6, 0.35], [35.7, 88.0, -0.35], [36.5, 85.4, -0.75]], [0.11, 0.105, 0.09]); handDigits(T, sr, 0.97, [[[[37.2, 83.4, -0.2], [37.9, 81.8, 0.4]], [[0, 1], [0, -1]]], [[[36.9, 82.4, -0.8], [37.2, 79.4, -0.4]], [[1, 1]]], [[[36.4, 82.0, -0.9], [36.8, 78.8, -0.4]], [[1, -1], [2, 1]]], [[[35.7, 82.0, -0.95], [35.5, 78.6, -0.5]], [[2, -1], [3, 1]]]], -1, 0.055);
  const pi = T.br(r, 0.97, [[29.3, 109.3, -1.0], [29.8, 107.4, -2.3], [29.4, 105.0, -3.0], [30.0, 100.0, -2.75], [31.6, 93.4, -2.1], [33.4, 86.8, -1.35], [34.2, 84.6, -1.1]], [0.12, 0.115, 0.1, 0.05]); for (const [t, p] of [[0.3, [[30.6, 103.0, -3.4], [31.4, 100.0, -3.3]]], [0.36, [[29.2, 101.8, -3.5], [29.6, 98.6, -3.4]]], [0.48, [[32.2, 97.4, -2.7], [33.4, 94.0, -2.2]]]]) T.br(pi, t, p, [0.06, 0.036]);
  both(ctx, 'n-radial', T.geom(), { pin: [21.2, 127.4, -4.2] });
}

// ═════════════════════════ грудная стенка и симпатический ствол ═════════════════════════
function buildThorax(ctx) {
  const T = nerveTree(0.5), away = (x, y, z) => { const b = breathe(x, y, z), k = smooth(1.2, 4.2, Math.abs(x)); return mul(b, k); }, ends = { 7: [119.6, 166], 8: [116.4, 166], 9: [111.6, 166], 10: [105.4, 166], 11: [99.8, 165], 12: [94.6, 164] }, wall = (y, th, off) => thoraxPoint(y, th, 1, off);
  for (let i = 1; i <= 12; i++) {
    const F = foramen(i + 7), rib = ribPath(i, 1, 26), R = RIBS[i], c = VERT['T' + i].c, pts = [F, [F[0] + 1.0, F[1] - 0.2, F[2] - 0.4]];
    for (let k = 4; k <= 26; k += k < 8 ? 2 : 3) { const p = rib[k], h = norm([p[0], 0, p[2] + 1]), yg = p[1] - 1.3; pts.push([p[0] - h[0] * 0.1, mix(Math.min(yg, F[1] - 0.15), yg, smooth(3, 13, k)), p[2] - h[2] * 0.1]); }
    if (i < 7) { const q = cartPath(i, 1, 6); pts.push(add(q[2], [0, -0.75, -0.2]), add(q[4], [0.2, -0.8, 0]), add(q[5], [0.45, -0.75, 0.75])); } else { const [y1, th1] = ends[i], e = pts.length; const y0 = pts[e - 1][1], th0 = R.th + 4; for (let k = 1; k <= 5; k++) { const u = k / 5; pts.push(wall(mix(y0, y1, u ** 1.15), mix(th0, th1, u), mix(0.25, 0.7, u))); } }
    const g = T.add(pts, [0.1, 0.1, 0.09, 0.05], { v0: 5, rad: 5, step: 0.95, w: 0.05 }); // поднадкостничная борозда → передняя кожная ветвь
    if (i > 1) { const L = g.userData.L, s = i === 12 ? 0.42 : i === 11 ? 0.45 : 0.5, P = g.userData.path, b = at(P, s), h = norm([b[0], 0, b[2] + 1]), d = norm(sub(at(P, s + 0.03), b)), hs = i > 7 ? 0.62 : 1, q = (k, o1, y) => add(add(b, add(mul(d, k), mul(h, o1 * hs))), [0, y, 0]), lc = T.br(g, s - 0.6 / L, [q(0.5, 0.75, -0.25), q(1.0, 1.25, -0.5), q(2.6, 1.45, -0.9), q(4.4, 1.5, -1.5)], [0.06, 0.055, 0.032], { w: 0.05 }); T.br(lc, 0.3, [q(0.9, 1.5, -1.0), q(-0.4, 1.6, -1.8), q(-1.6, 1.55, -2.3)], [0.045, 0.032], { w: 0.04 }); T.br(lc, 0.66, [q(3.6, 1.55, -0.3), q(4.6, 1.5, 0.1)], [0.036, 0.03], { w: 0.03 }); }
  }
  both(ctx, 'nn-intercostal', T.geom(), { breath: away, pin: add(ribPath(6, 1, 26)[16], [0.2, -0.68, 0]) });
  // симпатический ствол: узлы-бусины, соединительные ветви, внутренностные нервы, чревный узел
  const S = nerveTree(), G = [], push = (p, r, l) => G.push({ p, r, l });
  push([2.35, 156.0, -0.05], 0.3, 0.95); push([2.25, 150.6, -0.15], 0.17, 0.35); push([2.35, 147.0, -1.9], 0.27, 0.5);
  for (let i = 2; i <= 12; i++) { const v = VERT['T' + i]; push([v.w + 0.66, RIBS[i].yb + (i > 10 ? 0.1 : 0), v.c[2] - v.d * 0.2], 0.16, 0.3); }
  for (let i = 1; i <= 5; i++) { const v = VERT['L' + i]; push([v.w * 0.86, v.c[1] - 0.4, v.c[2] + v.d * 0.78], 0.16, 0.32); }
  push([1.9, 98.5, -2.3], 0.08, 0.2); for (const q of [[1.35, 96.5, -3.65], [1.2, 94.3, -6.0], [1.1, 92.4, -7.35], [0.85, 90.3, -7.95]]) push(q, 0.13, 0.25); push([0.0, 87.0, -7.8], 0.13, 0.2);
  const P = [[2.5, 159.4, 0.1], ...G.map(g => g.p)], path = spline(P, 210), L = pathLength(path), arc = []; { let s = 0; for (let i = 0; i < path.length; i++) { if (i) s += dist(path[i - 1], path[i]); arc.push(s); } } for (const g of G) { let b = 1e9; path.forEach((p, i) => { const d = dist(p, g.p); if (d < b) { b = d; g.s = arc[i]; } }); }
  const st = S.add(path, t => { let r = 0.075; const s = t * L; for (const g of G) { const q = (s - g.s) / g.l; if (Math.abs(q) < 3) r += (g.r - 0.06) * Math.exp(-q * q); } return r; }, { raw: true, rad: 7, w: 0, lobes: 0, v0: 4 });
  G.forEach((g, i) => { const j = i === 0 ? 1 : i === 1 ? 5 : i === 2 ? 7 : i < 14 ? i + 6 : i + 6; if (i > 18) return; const F = foramen(j), q = [F[0] + 0.55, F[1] - 0.25, F[2] + 0.15]; for (const d of [0.12, -0.16]) S.add([add(g.p, [0, d, 0]), [mix(g.p[0], q[0], 0.5) + 0.3, mix(g.p[1], q[1], 0.5) + d, mix(g.p[2], q[2], 0.5)], add(q, [0, d * 0.6, 0])], [0.045, 0.036, 0.042], { rad: 4, w: 0.02, step: 0.6, v0: 4 }); });
  const cg = [1.55, 115.9, -0.35], n = T2 => G[T2 + 1].p; const spl = S.add([n(6), [2.55, 131.4, -6.2], [2.55, 128.2, -6.05], [2.5, 125.0, -5.5], [2.5, 121.8, -4.6], [2.25, 118.4, -2.7], cg], [0.055, 0.075, 0.09, 0.085, 0.08], { v0: 6 }); for (const [k, t] of [[7, 0.2], [8, 0.36], [9, 0.52]]) { const p = n(k), e = at(spl.userData.path, t); S.add([p, lerp3(p, add(e, [0.1, 0.6, -0.1]), 0.6), e], [0.05, 0.05], { v0: 6, rad: 5 }); }
  S.add([n(10), [2.75, 121.2, -4.6], [2.6, 118.2, -2.9], add(cg, [0.25, -0.5, -0.25])], [0.05, 0.065, 0.05], { v0: 6 }); S.add([add(cg, [-0.25, 0.65, -0.05]), cg, add(cg, [0.1, -0.7, 0.1])], t => 0.06 + 0.2 * Math.sin(Math.PI * t), { rad: 9, w: 0, step: 0.12, flat: [1.2, 0.6], n: [0.3, 0, 1], v0: 14, lobes: 5 });
  for (const p of [[[1.0, 116.8, 0.55], [0.0, 117.0, 0.95]], [[1.1, 115.4, 0.75], [0.0, 115.2, 0.95]], [[1.2, 114.4, 0.75], [0.5, 112.6, 1.0], [0.35, 110.2, 1.35]], [[2.6, 115.2, -0.9], [3.6, 114.2, -2.6]], [[2.4, 116.6, 0.1], [4.0, 117.6, 0.0]], [[1.35, 113.6, 0.5], [1.2, 110.6, 0.95], [1.05, 106.8, 1.3], [0.7, 103.2, 1.1], [1.4, 99.8, -0.6], [1.9, 97.0, -2.6]]]) S.add([cg, ...p], [0.055, 0.045, 0.038], { rad: 5, v0: 14, w: 0.06 });
  both(ctx, 'truncus-symp', S.geom(), { color: '#E9B96A', pin: add(n(6), [0.1, 0, 0.18]) });
}

// ═════════════════════════ блуждающий и диафрагмальный ═════════════════════════
function buildVagus(ctx) {
  const eso = spline(PATHS.esophagus, 60), eR = 0.86, eF = frames(eso, [0, 0, 1]), O = (t, a, off = 0) => { const k = clamp(t) * 60, i = Math.min(59, Math.floor(k)), p = lerp3(eso[i], eso[i + 1], k - i), f = eF[i]; return add(p, add(mul(f.n, Math.cos(a) * (eR + off)), mul(f.b, Math.sin(a) * (eR + off)))); }; // a=0 — спереди, + — к левой стороне (b = t×n)
  const sgn = Math.sign(O(0.5, 1)[0] - O(0.5, 0)[0]) || 1, E = (t, a, off) => O(t, a * sgn, off);
  const neck = [[1.55, 161.9, -0.7], [2.3, 161.3, -0.5], [3.05, 159.6, -0.15], [3.35, 157.0, -0.25], [3.5, 154.2, 0.0], [3.45, 151.0, 0.3], [3.05, 147.8, 0.1]];
  const make = s => {
    const T = nerveTree(), left = s > 0, m = p => (left ? p : [-p[0], p[1], p[2]]);
    const chest = left ? [[2.65, 144.6, -0.15], [2.6, 142.2, 0.15], [2.75, 140.2, -0.35], [3.35, 138.5, -2.0], [3.05, 136.9, -2.9], [2.3, 135.2, -2.95], [1.5, 133.7, -3.05], E(0.56, 0.9, 0.05)] : [[-3.05, 145.2, 0.25], [-2.9, 143.1, 0.0], [-1.75, 141.0, -0.8], [-1.45, 138.8, -1.6], [-1.5, 136.6, -2.6], [-1.15, 134.9, -3.1], [-0.75, 133.4, -3.4], E(0.56, -1.3, 0.05)];
    const v = T.add([...neck.map(m), ...chest], [0.17, 0.17, 0.16, 0.15, 0.13], { rad: 9, v0: 0, step: 0.6 });
    T.add([m([2.55, 161.0, -0.3]), m([2.85, 160.0, -0.18]), m([3.2, 158.9, -0.04])], t => 0.15 + 0.09 * Math.sin(Math.PI * t), { rad: 9, w: 0, step: 0.2 }); // нижний узел
    // верхний гортанный (внутренняя и наружная ветви)
    const sl = T.br(v, 0.09, [m([2.9, 157.4, 0.8]), m([2.5, 155.4, 1.8]), m([2.0, 153.6, 2.7])], [0.075, 0.07, 0.06]); T.br(sl, 0.9, [m([1.8, 152.7, 3.1]), m([1.5, 152.2, 3.5])], [0.055, 0.036]); T.br(sl, 0.85, [m([1.95, 151.4, 3.0]), m([1.5, 149.7, 3.5])], [0.05, 0.036]);
    // возвратный гортанный: слева петля под дугой аорты, справа — под подключичной артерией
    const rl = left ? [[3.05, 138.7, -1.6], [2.5, 137.85, -1.8], [1.5, 137.85, -2.0], [0.45, 138.6, -2.05], [0.2, 140.2, -1.75], [0.75, 142.2, -0.95], [1.1, 144.4, -0.3], [1.1, 146.0, 0.35], [1.2, 148.0, 1.1], [1.3, 149.5, 1.7]] : [[-3.05, 143.1, -0.5], [-2.9, 142.45, -1.5], [-2.2, 142.9, -1.9], [-1.55, 144.0, -1.2], [-1.2, 146.0, 0.25], [-1.2, 148.0, 1.1], [-1.3, 149.5, 1.7]];
    const vp = v.userData.path; let bt = 0, bd = 1e9; vp.forEach((p, i) => { const d = dist(p, left ? [2.75, 139.9, -0.5] : [-2.95, 143.8, 0.1]); if (d < bd) { bd = d; bt = i / (vp.length - 1); } }); const rn = T.br(v, bt, rl, [0.085, 0.08, 0.075, 0.055], { step: 0.35, w: 0.03 }); T.twigs(rn, 0.985, 3, 0.7, 0.036, 9);
    for (const [t, p] of left ? [[0.36, [[2.2, 143.6, 0.9], [1.4, 140.8, 1.9], [1.1, 138.4, 2.6]]], [0.5, [[2.4, 139.4, 0.3], [2.2, 137.9, 1.2]]]] : [[0.36, [[-2.2, 143.4, 0.9], [-1.3, 141.0, 1.6], [-0.8, 139.0, 2.4]]], [0.5, [[-1.2, 139.2, -0.3], [-0.6, 138.9, 0.6]]]]) T.br(v, t, p, [0.055, 0.036]); // сердечные ветви
    for (const p of left ? [[[3.7, 136.1, -2.9], [4.8, 135.2, -2.9]], [[3.6, 135.5, -3.1], [4.8, 133.9, -3.2]]] : [[[-2.6, 135.5, -2.7], [-3.9, 134.7, -2.6]], [[-2.5, 134.9, -2.9], [-3.8, 133.4, -2.8]]]) T.br(v, left ? 0.86 : 0.84, p, [0.055, 0.036]); // лёгочные
    // пищеводное сплетение: сеть, обвивающая пищевод, собирается в передний (левый) / задний (правый) ствол
    const a0 = left ? 0.9 : -1.3, aE = left ? 0.25 : -2.9, W = [];
    for (let k = 0; k < 4; k++) { const ph = left ? [0, 0.7, -0.9, -1.7][k] : [0, 0.6, -0.4, 1.2][k], q = []; for (let i = 0; i <= 14; i++) { const t = i / 14, env = Math.sin(Math.PI * clamp(t * 1.02)) ** 0.7; q.push(E(mix(0.54, 0.94, t), mix(a0, aE, t) + ph * env + 0.45 * env * Math.sin(t * 9 + k * 1.9), 0.04 + 0.02 * k)); } W.push(T.add(q, [0.075, 0.055, 0.055, 0.075], { rad: 5, w: 0, step: 0.4, v0: 28 })); }
    for (let k = 0; k < 6; k++) { const t = 0.12 + k * 0.13, a = at(W[k % 4].userData.path, t), b = at(W[(k + 1 + (k > 3)) % 4].userData.path, t + 0.09); T.add([a, b].map(p => { let d = 1e9, c = eso[0]; for (const e of eso) { const q = dist(e, p); if (q < d) { d = q; c = e; } } return add(c, mul(norm(sub(p, c)), eR + 0.05)); }), 0.042, { rad: 5, w: 0, v0: 30 }); }
    // желудочные ветви вдоль малой кривизны
    if (left) { const g = T.add([E(0.92, 0.25, 0.06), E(1, 0.1, 0.08), [3.0, 120.7, 0.2], [3.3, 119.5, 1.2], [3.65, 118.0, 2.3], [3.7, 116.8, 3.3], [3.2, 115.6, 4.4], [2.0, 115.05, 4.4], [0.6, 115.1, 4.2]], [0.09, 0.09, 0.075, 0.045], { v0: 42 }); for (const p of [[[4.2, 119.2, 2.98], [5.2, 118.6, 4.12], [6.3, 118.0, 4.9]], [[4.4, 117.6, 4.2], [5.4, 116.8, 5.3], [6.3, 116.0, 5.75]], [[4.1, 116.4, 4.95], [4.9, 115.5, 5.85], [5.5, 114.4, 6.05]], [[3.2, 114.8, 5.3], [3.5, 113.9, 5.95], [3.9, 113.0, 6.05]], [[1.6, 114.4, 5.0], [1.3, 113.6, 5.0]]]) T.br(g, null, p, [0.05, 0.034], { w: 0.03 }); T.br(g, 0.25, [[1.2, 119.8, 1.2], [-1.2, 118.6, 1.4], [-2.6, 117.6, 1.4]], [0.05, 0.036]); }
    else { const g = T.add([E(0.92, -2.9, 0.06), E(1, -3.0, 0.1), [2.6, 119.6, -1.6], [2.7, 117.2, -0.4], [1.9, 116.2, -0.4], [1.2, 116.0, 0.4]], [0.09, 0.085, 0.07, 0.055], { v0: 42 }); T.br(g, 0.5, [[4.0, 117.8, -0.2], [5.4, 116.2, 0.3]], [0.05, 0.034]); }
    return T.geom();
  };
  for (const s of [1, -1]) { const g = morph(make(s), (x, y, z) => mul(breathe(x, y, z), smooth(0, 1, 1) * (y > 118 && y < 142 ? 1 : smooth(114, 118, y)))); ctx.add('n-vagus', g, { side: s > 0 ? 'L' : 'R', mat: 'nerve', ...NT, color: NV, flow: IMP, anim: { wave: 'breath', morph: true }, pin: [s * 3.6, 154.2, 0.28] }); }
  // диафрагмальный: C3–C5 → передняя лестничная → перикард → диафрагма
  const ph = s => {
    const T = nerveTree(), m = p => (s > 0 ? p : [-p[0], p[1], p[2]]), D = (x, z, o = 0.05) => [x, diaphragmY(x, z) + o, z], J = [3.1, 151.6, -0.1];
    for (const j of [2, 3, 4]) { const f = foramen(j); T.add([f, add(f, [1.1, -0.3, 0.6]), [2.95, mix(f[1], J[1], 0.6), -0.35], J].map(m), [0.09, 0.08, 0.075], { rad: 6, v0: 3 }); }
    const low = s > 0 ? [[3.05, 144.6, 0.7], [2.55, 142.4, 1.15], [2.15, 140.2, 1.4], [2.5, 138.2, 1.8], [3.6, 136.7, 1.9], [4.45, 135.0, 1.6], [5.6, 133.5, 1.9], [6.65, 132.0, 2.2], [7.65, 130.5, 2.7], [8.4, 128.7, 2.9], D(8.7, 3.0)] : [[-3.2, 144.4, 0.6], [-2.75, 142.2, 1.2], [-3.3, 139.8, 1.15], [-3.85, 138.0, 1.3], [-4.05, 136.4, 1.2], [-4.65, 134.8, 1.05], [-4.95, 133.0, 1.2], [-4.8, 131.0, 1.3], D(-4.6, 1.2)];
    const g = T.add([m(J), m([3.35, 149.2, 0.15]), m([3.6, 146.8, 0.35]), ...low], [0.12, 0.12, 0.115, 0.1], { rad: 8, v0: 6 }), e = low[low.length - 1];
    const ray = s > 0 ? [[[9.0, 4.4], [9.6, 6.0], [9.4, 7.0]], [[9.6, 2.6], [11.4, 2.0], [12.6, 0.6]], [[8.8, 0.8], [9.4, -2.4], [9.4, -5.4]], [[7.0, 4.6], [5.4, 6.0], [3.6, 6.9]]] : [[[-5.6, 3.2], [-7.4, 5.4], [-8.6, 6.4]], [[-6.6, 1.6], [-9.4, 1.6], [-12.0, 0.6]], [[-5.6, -0.6], [-7.0, -3.4], [-7.6, -6.0]], [[-3.8, 3.4], [-3.0, 5.6], [-2.4, 6.8]]];
    ray.forEach((q, k) => { const c = spline([[e[0], 0, e[2]], ...q.map(a => [a[0], 0, a[1]])], 12).map(a => D(a[0], a[2], 0.04)), b = T.add(c, [0.08, 0.065, 0.04], { raw: true, rad: 5, v0: 32, w: 0 }); const f = at(b.userData.path, 0.55), d = norm(sub(at(b.userData.path, 0.7), f)); for (const z of [1, -1]) { const c2 = [0.2, 0.55, 1].map(u => [f[0] + (d[0] * 2.0 - z * d[2] * 1.3) * u, 0, f[2] + (d[2] * 2.0 + z * d[0] * 1.3) * u]); T.add([f, ...c2.map(a => D(a[0], a[2], 0.03))], [0.048, 0.032], { rad: 5, v0: 35, w: 0 }); } });
    return T.geom();
  };
  for (const s of [1, -1]) ctx.add('n-phrenic', morph(ph(s), breathe), { side: s > 0 ? 'L' : 'R', mat: 'nerve', ...NT, color: '#F3D877', flow: IMP, anim: { wave: 'breath', morph: true }, pin: s > 0 ? [5.6, 133.5, 2.05] : [-4.95, 133.0, 1.35] });
}

// ═════════════════════════ пояснично-крестцовое сплетение ═════════════════════════
function buildLumbar(ctx) {
  const F = [20, 21, 22, 23, 24, 25, 26, 27, 28].map(foramen), [L1, L2, L3, L4, L5, S1, S2, S3, S4] = F, FN = PATHS.femoralN, SC = PATHS.sciatic[0], ob = [3.75, 101.6, -2.7], LT = [3.7, 98.1, -3.35], fr = (p, x, y, z) => [p[0] + x, p[1] + y, p[2] + z];
  both(ctx, 'plexus-lumbosacral', plexus([
    { p: [L1, fr(L1, 1.0, -0.8, 0.2), fr(L1, 1.9, -2.0, 0.5)], r: [0.17, 0.16, 0.14] }, { p: [fr(L1, 0.8, -0.6, 0.15), [2.9, 111.0, -4.3], fr(L2, 0.7, -0.4, 0.1)], r: [0.08, 0.07, 0.08] },
    { p: [L2, fr(L2, 1.1, -0.9, 0.5), [3.9, 106.8, -2.9], FN[0]], r: [0.2, 0.2, 0.19, 0.2] }, { p: [L3, fr(L3, 1.1, -0.8, 0.7), [4.0, 104.4, -2.5], FN[0]], r: [0.22, 0.22, 0.2, 0.2] }, { p: [L4, fr(L4, 1.1, -0.5, 0.7), [4.4, 101.9, -2.3], [5.3, 101.6, -0.75]], r: [0.23, 0.22, 0.19, 0.2] }, { p: [[4.2, 105.6, -2.0], FN[0], [5.3, 101.6, -0.75]], r: [0.16, 0.25, 0.2], v0: 6 },
    { p: [fr(L2, 0.9, -0.7, 0.3), [3.3, 105.8, -3.4], ob], r: [0.12, 0.12, 0.13] }, { p: [fr(L3, 0.9, -0.6, 0.3), [3.4, 103.9, -3.5], ob], r: [0.13, 0.12, 0.13] }, { p: [fr(L4, 0.9, -0.4, 0.4), ob], r: [0.12, 0.13] }, { p: [ob, [3.9, 99.6, -2.6]], r: [0.17, 0.16], v0: 6 },
    { p: [fr(L4, 0.8, -0.4, 0.2), [3.3, 100.9, -3.9], LT], r: [0.15, 0.15, 0.19] }, { p: [L5, [2.9, 99.0, -3.7], LT], r: [0.24, 0.23, 0.23] }, { p: [LT, [4.3, 96.2, -3.95], [4.85, 94.1, -5.85], SC], r: [0.27, 0.3, 0.31, 0.24], v0: 5 },
    { p: [S1, [2.75, 94.75, -6.0], [4.0, 93.6, -6.25], SC], r: [0.25, 0.27, 0.27, 0.2] }, { p: [S2, [2.7, 93.0, -7.25], [4.0, 92.7, -7.0], SC], r: [0.22, 0.23, 0.23, 0.18] }, { p: [S3, [2.7, 91.5, -7.7], SC], r: [0.17, 0.18, 0.15] }, { p: [S4, [2.3, 89.9, -7.95], [3.6, 90.5, -7.35]], r: [0.11, 0.11, 0.12] }, { p: [[2.7, 91.5, -7.7], [3.6, 90.5, -7.35], [4.6, 89.8, -6.95]], r: [0.12, 0.14, 0.13] },
    { p: [[4.85, 93.0, -6.6], SC, [6.4, 90.4, -7.1], PATHS.sciatic[1]], r: [0.3, 0.44, 0.45, 0.3], v0: 9 },
  ], {}), { pin: [4.3, 96.2, -3.6], part: 'Корешки и петли', partLat: 'Plexus lumbosacralis' });
  // ветви поясничного сплетения
  const T = nerveTree(), L1e = fr(L1, 1.7, -1.8, 0.45);
  const ih = T.add([fr(L1, 1.2, -1.1, 0.25), [5.0, 111.6, -6.0], [8.2, 109.4, -6.9], [10.6, 107.2, -5.0], [12.2, 104.6, -1.6], [12.0, 101.8, 2.6], [10.2, 98.9, 5.8], [6.6, 96.4, 7.6], [3.4, 95.0, 8.0]], [0.1, 0.095, 0.08, 0.05], { v0: 4 }); 
  T.add([fr(L1, 1.4, -1.5, 0.35), [4.8, 109.9, -5.7], [7.8, 107.4, -6.0], [10.0, 104.8, -4.0], [11.5, 101.9, -0.2], [10.9, 99.4, 3.4], [8.9, 96.4, 5.6], [5.6, 93.9, 6.6], [3.0, 91.6, 6.9], [2.4, 88.6, 6.0]], [0.085, 0.08, 0.07, 0.045], { v0: 4 });
  const gf = T.add([L1e, [3.9, 108.4, -1.8], [4.2, 104.8, 0.6], [4.9, 100.6, 1.2], [6.0, 97.0, 2.6]], [0.075, 0.07, 0.06], { v0: 5 }); T.br(gf, 0.96, [[7.2, 94.4, 5.3], [7.8, 91.0, 6.1], [7.9, 86.4, 6.6]], [0.05, 0.034]); T.br(gf, 0.94, [[5.4, 95.0, 4.4], [3.6, 92.4, 6.2]], [0.05, 0.034]);
  both(ctx, 'plexus-lumbosacral', T.geom(), { part: 'Подвздошно-подчревный, подвздошно-паховый и бедренно-половой нервы', partLat: 'Nn. iliohypogastricus, ilioinguinalis et genitofemoralis', pin: [8.2, 109.4, -6.8] });
  const C = nerveTree(), lf = C.add([fr(L2, 1.4, -1.2, 0.5), [5.0, 106.6, -3.4], [8.0, 103.2, -2.2], [10.4, 100.6, 1.0], [11.0, 98.4, 4.3], [12.0, 96.2, 5.5], [13.6, 90.0, 5.6], [14.5, 80.0, 5.2], [14.6, 70.0, 4.4], [13.7, 60.0, 3.8], [12.9, 54.6, 3.6]], [0.1, 0.1, 0.09, 0.05], { v0: 5 }); C.br(lf, 0.56, [[15.6, 86.6, 2.8], [16.4, 80.0, 0.8], [16.2, 73.0, -0.6]], [0.055, 0.034]); C.br(lf, 0.72, [[13.2, 74.0, 6.2], [12.4, 66.0, 6.4]], [0.05, 0.034]);
  both(ctx, 'plexus-lumbosacral', C.geom(), { part: 'Латеральный кожный нерв бедра', partLat: 'Nervus cutaneus femoris lateralis', pin: [14.5, 80.0, 5.3] });
  const O = nerveTree(), o0 = O.add([[3.8, 100.4, -2.65], [4.4, 97.4, -3.0], [5.0, 94.2, -1.9], [5.15, 91.8, 0.5], [5.4, 90.0, 2.4], [5.6, 88.4, 3.4]], [0.1, 0.16, 0.15, 0.14], { v0: 8, flat: [1.2, 0.8] }); const oa = O.br(o0, 0.95, [[5.5, 85.6, 3.9], [5.4, 80.0, 3.5], [5.3, 72.0, 2.4], [5.0, 65.6, 1.6]], [0.1, 0.09, 0.05]), op = O.br(o0, 0.9, [[6.0, 87.0, 1.7], [6.1, 82.0, 0.5], [6.2, 74.0, -0.9], [6.5, 66.0, -2.0]], [0.09, 0.08, 0.045]); O.twigs(oa, 0.4, 3, 3.2, 0.05, 3); O.twigs(op, 0.4, 2, 3.0, 0.05, 8);
  both(ctx, 'plexus-lumbosacral', O.geom(), { part: 'Запирательный нерв', partLat: 'Nervus obturatorius', pin: [5.4, 80.0, 3.6] });
  const G = nerveTree(), sg = G.add([[4.6, 94.8, -5.9], [5.7, 94.0, -7.6], [7.4, 95.2, -8.3], [9.8, 97.0, -7.6], [12.4, 97.6, -5.0], [14.2, 96.6, -1.8], [14.4, 95.8, 1.0]], [0.12, 0.12, 0.11, 0.05], { v0: 9 }); for (const [t, p] of [[0.4, [[9.6, 99.2, -8.0], [11.2, 101.0, -6.4]]], [0.55, [[12.6, 99.8, -5.4], [13.8, 101.2, -3.0]]], [0.65, [[13.6, 95.4, -4.4], [14.9, 93.6, -3.6]]]]) G.br(sg, t, p, [0.06, 0.036]);
  const ig = G.add([[5.0, 92.4, -7.3], [6.2, 90.8, -8.4], [7.4, 89.4, -9.2], [8.6, 87.6, -9.8]], [0.13, 0.12, 0.1], { v0: 9 }); for (const p of [[[9.8, 90.2, -10.1], [11.4, 91.4, -9.8]], [[8.0, 91.6, -10.2], [7.4, 94.0, -10.6]], [[9.8, 86.4, -10.0], [11.2, 84.6, -9.4]], [[7.4, 86.2, -9.9], [6.6, 84.4, -9.4]]]) G.br(ig, 0.7, p, [0.065, 0.036]);
  both(ctx, 'plexus-lumbosacral', G.geom(), { part: 'Ягодичные нервы', partLat: 'Nn. glutei superior et inferior', pin: [9.8, 97.0, -7.75] });
  const Q = nerveTree(), pf = Q.add([[5.0, 91.8, -7.5], [6.6, 89.0, -8.0], [8.2, 85.0, -8.0], [8.9, 79.0, -7.7], [9.2, 70.0, -7.1], [9.1, 60.0, -6.0], [8.9, 51.0, -5.1], [9.0, 45.0, -5.9]], [0.12, 0.115, 0.09, 0.05], { v0: 10 }); for (const [t, p] of [[0.18, [[7.6, 85.2, -9.2], [8.6, 87.8, -10.8]]], [0.2, [[6.0, 82.6, -7.8], [4.4, 82.8, -5.6]]], [0.4, [[7.6, 72.0, -7.2], [6.2, 65.4, -5.6]]], [0.5, [[11.0, 68.0, -7.0], [12.6, 61.0, -5.0]]], [0.7, [[7.8, 58.0, -5.8], [6.6, 53.0, -4.4]]]]) Q.br(pf, t, p, [0.05, 0.034]);
  both(ctx, 'plexus-lumbosacral', Q.geom(), { part: 'Задний кожный нерв бедра', partLat: 'Nervus cutaneus femoris posterior', pin: [8.9, 79.0, -7.85] });
  const U = nerveTree(), pu = U.add([[3.6, 90.5, -7.35], [4.5, 89.8, -7.0], [4.95, 88.5, -6.6], [4.95, 87.2, -5.6], [4.6, 86.0, -3.6], [4.0, 86.0, -0.8], [2.9, 87.1, 1.6], [1.2, 87.7, 3.0]], [0.12, 0.12, 0.11, 0.08, 0.05], { v0: 8, step: 0.45 }); U.br(pu, null, [[3.6, 85.3, -4.6], [2.0, 84.4, -4.4]], [0.05, 0.034]); U.br(pu, null, [[3.2, 85.3, 0.2], [2.2, 85.2, 1.4]], [0.055, 0.034]);
  both(ctx, 'plexus-lumbosacral', U.geom(), { part: 'Половой нерв', partLat: 'Nervus pudendus', pin: [4.6, 86.0, -3.75] });
}

// ═════════════════════════ нога ═════════════════════════
function buildLeg(ctx) {
  // бедренный нерв и подкожный нерв
  let T = nerveTree(); const FN = PATHS.femoralN, f = T.add([[4.5, 104.6, -1.6], ...FN.slice(0, 3), [9.3, 90.6, 4.4]], [0.14, 0.28, 0.27, 0.25], { flat: [1.35, 0.72], n: [-0.2, 0.1, 1], v0: 7 });
  const sa = T.br(f, 0.95, [[9.3, 86.0, 3.8], [8.4, 76.0, 2.9], [7.4, 66.0, 1.5], [6.0, 57.6, -0.1], [4.25, 52.0, -2.2], [4.35, 48.6, -2.3], [5.2, 44.0, -0.9], [6.0, 36.0, -0.1], [6.2, 26.0, 0.2], [6.2, 16.0, -0.2], [6.0, 10.0, 0.7], [6.3, 6.6, 3.4], [7.2, 4.9, 7.2]], [0.13, 0.12, 0.1, 0.085, 0.05], { w: 0.08 });
  T.br(sa, 0.4, [[4.25, 50.6, 0.6], [5.0, 48.4, 2.7], [6.7, 46.6, 4.2], [8.2, 46.0, 4.9]], [0.06, 0.036]); for (const [t, p] of [[0.55, [[5.0, 34.0, -1.8], [5.0, 28.0, -2.4]]], [0.68, [[6.8, 24.0, 1.6], [7.4, 19.0, 1.9]]]]) T.br(sa, t, p, [0.045, 0.034]);
  const mus = (t, p, r = 0.1, tw = 1) => { const g = T.br(f, t, p, [r, r * 0.85, 0.045]); if (tw) T.twigs(g, 0.85, 3, 2.4, 0.045, t * 100 | 0); return g; };
  mus(0.88, [[10.4, 88.4, 5.4], [11.2, 82.0, 5.6], [11.4, 74.0, 5.4]], 0.09); mus(0.9, [[11.2, 88.6, 4.2], [13.0, 83.0, 3.8], [14.0, 74.0, 2.8], [13.8, 66.0, 2.2]], 0.11); mus(0.96, [[9.6, 84.0, 4.6], [9.0, 76.0, 4.6], [7.2, 67.0, 3.8], [6.0, 60.0, 3.2]], 0.1); mus(0.93, [[10.6, 85.6, 4.3], [11.6, 78.0, 4.3], [11.4, 70.0, 4.2]], 0.08); mus(0.8, [[7.9, 92.0, 4.0], [6.8, 88.6, 3.5]], 0.06, 0);
  for (const p of [[[9.2, 88.4, 6.0], [8.6, 80.0, 7.0], [8.4, 68.0, 6.8], [8.2, 58.0, 6.2]], [[8.0, 88.0, 5.8], [6.4, 80.0, 6.2], [5.4, 70.0, 5.2], [5.0, 60.0, 4.0]]]) T.br(f, 0.92, p, [0.07, 0.055, 0.034]);
  both(ctx, 'n-femoral', T.geom(), { pin: [8.9, 93.4, 4.45] });
  // седалищный: самый толстый нерв тела
  T = nerveTree(); const Sp = PATHS.sciatic, sc = T.add([[7.4, 89.2, -6.85], Sp[1], Sp[2], [9.8, 76.0, -4.0], Sp[3], [9.65, 64.0, -3.15], Sp[4]], t => 0.45 - 0.19 * smooth(0.86, 1, t) - 0.2 * smooth(0.06, 0, t), { flat: [1.18, 0.82], n: [0, 0, -1], v0: 14, step: 0.7, lobes: 7, rad: 20 });
  for (const [t, p] of [[0.3, [[8.2, 78.0, -5.2], [7.2, 70.0, -5.2], [6.6, 62.0, -4.2]]], [0.38, [[8.8, 74.0, -5.8], [8.2, 66.0, -5.8]]], [0.5, [[10.8, 70.0, -5.0], [12.0, 63.0, -4.4]]], [0.27, [[8.0, 80.0, -3.8], [7.0, 74.0, -2.6]]]]) { const g = T.br(sc, t, p, [0.11, 0.09, 0.045]); T.twigs(g, 0.9, 3, 2.2, 0.045, t * 90 | 0); }
  both(ctx, 'n-sciatic', T.geom(), { pin: [9.8, 70.0, -3.62] });
  // большеберцовый
  T = nerveTree(); const tb = T.add([[9.6, 62.0, -3.2], Sp[4], [9.45, 54.6, -4.45], [9.5, 51.0, -5.0], [9.5, 48.0, -5.05], [9.6, 45.0, -4.75], [9.65, 40.0, -3.7], [9.4, 30.0, -3.1], [8.25, 18.0, -3.9], [7.2, 11.6, -4.35], [6.6, 8.0, -4.05], [6.5, 5.8, -2.9]], [0.32, 0.31, 0.29, 0.27, 0.24, 0.22], { flat: [1.12, 0.88], n: [0, 0, -1], v0: 46, lobes: 5 });
  for (const [t, p] of [[0.24, [[7.4, 46.6, -5.0], [6.9, 42.0, -5.4], [6.9, 38.0, -5.6]]], [0.25, [[10.6, 46.4, -5.0], [11.2, 42.0, -5.4], [11.2, 38.0, -5.5]]], [0.32, [[9.4, 40.4, -4.6], [9.4, 36.0, -5.0]]], [0.4, [[8.0, 36.0, -2.6], [7.4, 30.0, -2.4]]], [0.42, [[10.4, 34.0, -2.7], [10.8, 27.0, -2.8]]]]) { const g = T.br(tb, t, p, [0.095, 0.08, 0.045]); T.twigs(g, 0.88, 3, 1.8, 0.042, t * 77 | 0); }
  T.br(tb, null, [[6.35, 6.4, -5.0], [6.3, 4.4, -6.0], [6.7, 2.6, -6.5]], [0.07, 0.036]);
  // подошвенные нервы и пальцы
  const rays = [[[8.5, 1.9, 11.4], [9.4, 1.4, 16.4]], [[10.4, 1.8, 11.7], [11.3, 1.25, 16.1]], [[11.9, 1.75, 11.2], [12.7, 1.2, 15.3]], [[13.4, 1.7, 10.1], [14.1, 1.2, 13.8]], [[14.8, 1.6, 8.7], [15.35, 1.15, 11.9]]], toe = (i, s, up) => { const [a, b] = rays[i], d = norm(sub(b, a)), n = norm(cross([0, 1, 0], d)), w = i ? 0.42 : 0.62, y = up ? (i ? 0.55 : 0.75) : -0.42; return [0.18, 0.55, 0.92].map(t => add(add(lerp3(a, b, t), mul(n, s * w * mix(1, 0.75, t))), [0, y * mix(1, 0.7, t), 0])); };
  const digits = (par, t, list, up, r = 0.055) => { for (const [web, L] of list) { const c = T.br(par, t, web, [r * 1.25, r * 1.15], { w: 0.04 }); for (const [i, s] of L) T.br(c, 0.95, toe(i, s, up), [r, 0.034], { w: 0.02 }); } };
  const mp = T.br(tb, 0.985, [[6.9, 4.5, -1.2], [7.6, 3.4, 1.2], [8.2, 2.0, 4.2], [8.9, 1.5, 7.0]], [0.15, 0.14, 0.12]), lp = T.br(tb, 0.98, [[7.4, 3.9, -1.8], [8.8, 2.9, 0.2], [10.8, 2.2, 2.6], [12.3, 1.6, 5.0]], [0.14, 0.13, 0.11]);
  digits(mp, 0.97, [[[[8.0, 1.3, 9.4]], [[0, -1]]], [[[9.4, 1.15, 9.0], [9.8, 1.1, 11.4]], [[0, 1], [1, -1]]], [[[10.3, 1.15, 8.8], [11.15, 1.05, 11.2]], [[1, 1], [2, -1]]], [[[10.9, 1.2, 8.0], [12.6, 1.05, 10.5]], [[2, 1], [3, -1]]]]);
  digits(lp, 0.97, [[[[13.4, 0.85, 7.0], [14.15, 0.8, 9.2]], [[3, 1], [4, -1]]], [[[14.4, 0.8, 6.2], [15.7, 1.1, 8.5]], [[4, 1]]]]); T.br(lp, 0.93, [[12.0, 2.1, 6.3], [10.9, 2.3, 7.4], [9.6, 2.3, 7.8]], [0.07, 0.036]);
  // икроножный
  const su = T.br(tb, 0.2, [[9.3, 46.0, -5.4], [9.5, 40.0, -6.6], [9.8, 32.0, -7.0], [10.6, 22.0, -5.6], [11.2, 14.0, -5.0], [11.9, 8.4, -4.9], [12.6, 5.6, -3.0], [13.4, 4.0, 0.8], [14.4, 2.9, 4.8], [15.3, 2.2, 8.2]], [0.1, 0.095, 0.085, 0.05]); T.br(su, 0.72, [[11.0, 6.6, -6.6], [10.2, 4.4, -8.2]], [0.045, 0.034]);
  both(ctx, 'n-tibial', T.geom(), { pin: [9.5, 49.0, -5.32] });
  // общий малоберцовый: вокруг головки малоберцовой кости
  T = nerveTree(); const H = BONY.fibHead, fb = T.add([[9.7, 62.6, -3.2], [9.95, 58.4, -3.5], [11.1, 53.4, -3.9], [12.3, 49.6, -3.7], [13.2, 47.0, -3.1], [H[0] + 1.15, H[1] - 1.6, H[2] - 0.75], [H[0] + 1.05, H[1] - 2.9, H[2] + 0.35]], [0.23, 0.22, 0.21, 0.19], { flat: [1.2, 0.8], n: [1, 0, -0.6], v0: 46, lobes: 4 });
  const dp = T.br(fb, 0.97, [[13.1, 42.6, -0.1], [12.0, 40.6, 0.7], [11.3, 36.0, 1.2], [10.9, 28.0, 1.2], [10.0, 17.0, 1.1], [9.7, 11.0, 1.1], [9.7, 7.4, 2.0], [10.0, 5.6, 5.6], [10.2, 4.1, 9.2]], [0.13, 0.12, 0.1, 0.085]), sp = T.br(fb, 0.96, [[13.75, 41.6, -0.2], [13.3, 35.0, 0.8], [11.8, 26.0, 1.5], [11.0, 17.6, 0.85], [10.7, 11.0, 0.9]], [0.13, 0.12, 0.105]);
  for (const [t, p] of [[0.13, [[11.4, 37.4, 2.2], [11.0, 33.4, 2.5]]], [0.25, [[11.8, 31.6, 2.2], [11.6, 27.6, 2.5]]]]) T.br(dp, t, p, [0.06, 0.036]); T.br(sp, 0.2, [[13.6, 36.6, -0.6], [13.4, 31.6, -1.0]], [0.06, 0.036]);
  digits(dp, 0.985, [[[[10.1, 3.2, 11.2]], [[0, 1], [1, -1]]]], true, 0.05);
  const md = T.br(sp, 0.97, [[10.4, 7.8, 2.0], [10.0, 6.4, 4.4], [9.4, 5.1, 7.6]], [0.085, 0.08, 0.065]), im = T.br(sp, 0.98, [[11.4, 7.6, 1.9], [12.1, 5.9, 3.8], [12.6, 4.6, 6.6]], [0.085, 0.08, 0.065]);
  digits(md, 0.96, [[[[8.4, 3.6, 10.8]], [[0, -1]]], [[[10.6, 4.0, 9.4], [11.15, 2.95, 11.5]], [[1, 1], [2, -1]]]], true, 0.05); digits(im, 0.96, [[[[12.7, 3.3, 9.0], [12.75, 2.8, 10.6]], [[2, 1], [3, -1]]], [[[13.7, 3.2, 8.2], [14.2, 2.7, 9.2]], [[3, 1], [4, -1]]]], true, 0.05);
  T.br(fb, 0.35, [[12.0, 46.0, -5.0], [11.6, 38.0, -6.4], [10.8, 26.0, -6.3]], [0.07, 0.055, 0.04]);
  both(ctx, 'n-fibular', T.geom(), { pin: [H[0] + 1.33, H[1] - 1.6, H[2] - 0.85] });
}

// ═════════════════════════ РАЗРЕЗ: сегмент позвоночника ═════════════════════════
// Локальные координаты: x — влево (к зрителю), y — вверх, z — вперёд (вентрально). В сцену: X = −z, Y = y, Z = x.
const SC = 0.88, Z0 = -0.2, Y0 = 1.2, V1 = 1.7, V2 = -6.0, HB = 2.75, BA = 4.6, BB = 3.5, BZ = 5.0, ZC = -0.2, ZCUT = 3.2, YP = -6.35;
const toS = p => [(-p[2] + Z0) * SC, (p[1] + Y0) * SC, p[0] * SC], toL = (X, Y, Z) => [Z / SC, Y / SC - Y0, Z0 - X / SC];
/** Контур тела позвонка в полярных координатах вокруг (0, BZ): th=0 — вперёд, 90° — влево. */
const rhoX = th => { const s = Math.abs(Math.sin(th)), c = Math.abs(Math.cos(th)), p = 2.3, r = Math.pow(Math.pow(s / BA, p) + Math.pow(c / BB, p), -1 / p), q = Math.PI - Math.abs(Math.atan2(Math.sin(th), Math.cos(th))); return r * (1 - 0.13 * Math.exp(-((q / 0.5) ** 2))); };
let RHO = null; const rho = th => { if (!RHO) { RHO = new Float64Array(2050); for (let i = 0; i < 2050; i++) RHO[i] = rhoX(i / 2048 * Math.PI * 2); } const u = th / (Math.PI * 2), f = (u - Math.floor(u)) * 2048, i = f | 0; return RHO[i] + (RHO[i + 1] - RHO[i]) * (f - i); };
const capY = q => HB - 0.2 * smooth(1, 0.5, q) + 0.05 * Math.exp(-(((q - 0.93) / 0.06) ** 2)); // замыкательная поверхность: вогнута, по краю — кольцевой валик
const waist = v => { const u = clamp(Math.abs(v) / HB); return 0.5 * (1 - u * u) - 0.08 * smooth(0.72, 0.95, u); };
const bodyF = (x, y, z) => { const dz = z - BZ, r = Math.hypot(x, dz), R = rho(Math.atan2(x, dz)); return smax((r - R + waist(y)) * 0.93, Math.abs(y) - capY(Math.min(1.1, r / R)), 0.22); };
const canalF = (x, y, z) => { const a = Math.abs(x) / 2.25, b = (z - ZC) / 1.75, e = Math.sqrt(a * a + b * b); return (e - 1) * 1.8; };
const JC = [1.47, -4.44], JR = 2.3, cyl = (x, z) => Math.hypot(Math.abs(x) - JC[0], z - JC[1]); // цилиндр суставной щели (зеркально для обеих сторон)
/** Позвонок в собственных координатах (центр тела — y=0). */
function vertebra() {
  const N = [0.6, 0, 0.8], ped = sweep([[2.7, 1.15, 3.0], [3.1, 1.2, 1.0], [3.15, 1.1, -1.0]], [[0.8, 1.25], [0.74, 1.2], [0.85, 1.3]], { n: [0, 1, 0], seg: 6, far: 0.9 }), pil = ellipsoid([3.1, 0.6, -1.75], [0.85, 1.5, 0.8]);
  const lam = sweep([[3.1, 0.3, -1.75], [1.8, -0.15, -2.85], [0, -0.7, -3.65]], [[1.45, 0.42], [1.5, 0.44], [1.3, 0.5]], { n: [[0.7, 0.1, -0.7], [0.45, 0.25, -0.85], [0, 0.35, -0.93]], seg: 8, far: 0.9 });
  const sp = sweep([[0, -0.75, -3.6], [0, -1.15, -5.6], [0, -1.55, -7.5], [0, -1.75, -8.5]], [[1.15, 0.5], [1.2, 0.43], [1.3, 0.46], [1.1, 0.58]], { n: [1, 0, 0], seg: 8, sq: 2.6, far: 0.9 }), spt = ellipsoid([0, -2.35, -8.2], [0.5, 0.65, 0.6]);
  const tr = sweep([[3.4, 0.75, -1.3], [4.9, 1.0, -1.75], [6.3, 1.3, -2.25], [7.1, 1.4, -2.5], [7.55, 1.42, -2.62]], [[0.85, 0.5], [0.66, 0.38], [0.78, 0.38], [0.62, 0.36], [0.26, 0.24]], { n: [0.3, 0.1, -1], seg: 16, far: 0.9 }), mam = ellipsoid([3.75, 2.35, -2.75], [0.46, 0.95, 0.5]), acc = ellipsoid([3.98, 0.2, -2.25], [0.34, 0.5, 0.32]);
  const sapB = sweep([[3.2, 0.6, -1.6], [3.3, 2.0, -2.0], [3.28, 3.3, -2.06], [3.24, 4.05, -2.1]], [[0.95, 0.75], [1.05, 0.9], [1.12, 0.92], [0.8, 0.62]], { n: N, seg: 11, far: 1.1 }), iapB = sweep([[2.0, -0.6, -3.0], [2.15, -2.6, -3.35], [2.27, -4.2, -3.3], [2.27, -5.0, -3.3]], [[0.85, 0.6], [0.9, 0.78], [1.08, 0.88], [0.72, 0.6]], { n: N, seg: 11, far: 1.1 });
  const f = (x0, y, z) => {
    const x = Math.abs(x0); let d = z > 0.2 ? bodyF(x, y, z) : 1e3; if (z > 3.6) return d;
    let p = smin(smin(ped(x, y, z), pil(x, y, z), 0.5), lam(x, y, z), 0.5); if (z < -2.6 && x < 2) p = smin(smin(p, sp(x, y, z), 0.55), spt(x, y, z), 0.4);
    if (x > 2.6) { p = smin(p, tr(x, y, z), 0.45); p = smin(smin(p, mam(x, y, z), 0.7), acc(x, y, z), 0.7); }
    p = smin(p, smax(sapB(x, y, z), JR + 0.02 - cyl(x, z), 0.1), 0.45 - 0.27 * smooth(0.8, 2.4, y)); p = smin(p, smax(iapB(x, y, z), cyl(x, z) - JR + 0.33, 0.1), 0.35); if (y > 1.2 && z > -4.4) p = smax(p, JR + 0.02 - cyl(x, z) - 2 * smooth(2.4, 1.5, y), 0.1);
    p = smax(p, -canalF(x, y, z), 0.2); return smin(d, p, 0.5);
  }; f.sapB = sapB; f.iapB = iapB; return f;
}
/** Губчатое вещество: >0 — костномозговая ячейка, <0 — трабекула (вертикальные балки преобладают, у пластинок гуще). */
const trab = (x, y, z, v, th = 0.125) => { const k = 1 + 0.16 * smooth(0.5, 0.95, Math.abs(v)), [a, b] = worley(x * 2.55 * k, y * 1.6 * k + 7, z * 2.55 * k); return (b - a - th) * 0.19; };
/** Лапласово сглаживание готовой сетки: снимает складки и заусенцы мелкого ячеистого рельефа. */
function relax(g, it = 2, k = 0.5) { const p = g.attributes.position.array, I = g.index.array, n = p.length / 3; for (let s = 0; s < it; s++) { const A = new Float32Array(n * 3), C = new Float32Array(n); for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3]; for (let c = 0; c < 3; c++) { A[a * 3 + c] += p[b * 3 + c]; A[b * 3 + c] += p[a * 3 + c]; } C[a]++; C[b]++; } for (let v = 0; v < n; v++) for (let c = 0; c < 3; c++) p[v * 3 + c] = mix(p[v * 3 + c], A[v * 3 + c] / C[v], k); } g.computeVertexNormals(); return g; }
/** Разделить сетку по классификатору и закрыть вырезы (замкнутые части без видимых швов). */
function splitCapped(g, cls, capCol) {
  const p = g.attributes.position.array, I = g.index.array, by = {};
  for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2], k = cls((p[a * 3] + p[b * 3] + p[c * 3]) / 3, (p[a * 3 + 1] + p[b * 3 + 1] + p[c * 3 + 1]) / 3, (p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3); (by[k] ||= []).push(a, b, c); }
  const out = {};
  for (const k in by) {
    const E = new Map(), T = by[k], n = p.length / 3; for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) { const a = T[t + e], b = T[t + (e + 1) % 3], r = b * n + a; if (E.has(r)) E.delete(r); else E.set(a * n + b, [a, b]); }
    const next = new Map(); for (const [a, b] of E.values()) next.set(a, b);
    const re = new Map(), P = [], N = [], C = [], U = [], id = v => { if (!re.has(v)) { re.set(v, P.length / 3); for (let c = 0; c < 3; c++) { P.push(p[v * 3 + c]); N.push(g.attributes.normal.array[v * 3 + c]); C.push(g.attributes.color.array[v * 3 + c]); } } return re.get(v); }, idx = T.map(id);
    while (next.size) { const [s] = next.keys(), loop = []; let v = s; while (next.has(v)) { loop.push(v); const w = next.get(v); next.delete(v); v = w; } if (loop.length < 3) continue; const c = [0, 0, 0]; for (const w of loop) for (let q = 0; q < 3; q++) c[q] += p[w * 3 + q] / loop.length; let nn = [0, 0, 0]; loop.forEach((w, i) => { const u = loop[(i + 1) % loop.length], a = [0, 1, 2].map(q => p[w * 3 + q] - c[q]), b = [0, 1, 2].map(q => p[u * 3 + q] - c[q]); nn = add(nn, cross(b, a)); }); nn = norm(nn); const m = loop.length, b0 = P.length / 3, e1 = norm(cross(nn, Math.abs(nn[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0])), e2 = cross(nn, e1), NA = g.attributes.normal.array, inn = loop.map(w => { const v = [0, 1, 2].map(q => p[w * 3 + q] - NA[w * 3 + q] * 0.14), h = dot(sub(v, c), nn); return sub(v, mul(nn, h * 0.9)); }); for (const w of loop) for (let q = 0; q < 3; q++) { P.push(p[w * 3 + q]); N.push(nn[q]); C.push(capCol[q]); } for (const v of inn) for (let q = 0; q < 3; q++) { P.push(v[q]); N.push(nn[q]); C.push(capCol[q]); } loop.forEach((_, i) => { const k = (i + 1) % m; idx.push(b0 + k, b0 + i, b0 + m + i, b0 + k, b0 + m + i, b0 + m + k); });
      for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(inn.map(v => new THREE.Vector2(dot(v, e1), dot(v, e2))), [])) { const A = [a, b, d].map(i => inn[i]), f = dot(cross(sub(A[1], A[0]), sub(A[2], A[0])), nn); const o = b0 + m; if (f > 0) idx.push(o + a, o + b, o + d); else idx.push(o + a, o + d, o + b); } }
    const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); o.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3)); o.setAttribute('color', new THREE.BufferAttribute(new Float32Array(C), 3)); o.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); o.setIndex(idx); out[k] = o;
  }
  return out;
}
/** Замкнутый лист: A(u,v) — наружная поверхность, B(u,v) — внутренняя; грани с собственными нормалями (острые края среза). */
function sheet(nu, nv, A, B, o = {}) {
  const mid = o.edge ?? 1, col = o.color || (() => [1, 1, 1]), uv = o.uv || ((u, v) => [u, v]), E = (n, f, flip, fc) => gridGeom(n, mid + 1, (i, j) => { const [a, b] = f(i / n); return lerp3(a, b, j / (mid + 1)); }, { flip, color: (i, j) => fc(i / n, j / (mid + 1)), uv: (i, j) => uv(i / n, j / (mid + 1) * 0.1, 'e') });
  const ec = o.edgeColor || ((u, w) => col(u, 0.5, 'e')), L = [gridGeom(nu, nv, (i, j) => A(i / nu, j / nv), { color: (i, j) => col(i / nu, j / nv, 'a'), uv: (i, j) => uv(i / nu, j / nv, 'a') }), gridGeom(nu, nv, (i, j) => B(i / nu, j / nv), { flip: true, color: (i, j) => col(i / nu, j / nv, 'b'), uv: (i, j) => uv(i / nu, j / nv, 'b') })];
  L.push(E(nu, t => [A(t, 0), B(t, 0)], true, ec), E(nu, t => [A(t, 1), B(t, 1)], false, ec)); if (!o.closed) L.push(E(nv, t => [A(0, t), B(0, t)], false, ec), E(nv, t => [A(1, t), B(1, t)], true, ec)); return merge(L);
}
/** Сплошная пластина в плане (звёздчатая область вокруг O): Rf(θ) — радиус, yT/yB(x,z) — верх и низ. */
function starSolid(O, n, m, Rf, yT, yB, o = {}) {
  const pt = (i, q, y) => { const t = i / n * Math.PI * 2, r = Rf(t) * q, x = O[0] + Math.sin(t) * r, z = O[1] + Math.cos(t) * r; return [x, y(x, z), z]; }, c = o.color;
  return merge([gridGeom(n, m, (i, j) => pt(i % n, Math.max(0.002, j / m), yT), { wrapU: true, flip: true, color: c && ((i, j, p) => c(p, 't')) }), gridGeom(n, m, (i, j) => pt(i % n, Math.max(0.002, j / m), yB), { wrapU: true, color: c && ((i, j, p) => c(p, 'b')) }), gridGeom(n, 2, (i, j) => { const a = pt(i % n, 1, yT), b = pt(i % n, 1, yB); return lerp3(a, b, j / 2); }, { wrapU: true, flip: true, color: c && ((i, j, p) => c(p, 's')) })]);
}
const rayR = (O, f, max) => t => { const s = Math.sin(t), c = Math.cos(t); let a = 0, b = max; for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (f(O[0] + s * m, O[1] + c * m) < 0) a = m; else b = m; } return a; };

export async function buildDetail(ctx, name) {
  if (name !== 'spine') return;
  const M = new THREE.Matrix4().makeRotationY(-Math.PI / 2).premultiply(new THREE.Matrix4().makeScale(SC, SC, SC)).setPosition(Z0 * SC, Y0 * SC, 0);
  const put = (id, g, o = {}) => { g.applyMatrix4(M); const q = { ...o }; if (q.pin) q.pin = toS(q.pin); if (q.explode) q.explode = [-q.explode[2], q.explode[1], q.explode[0]]; if (q.mo) { const f = q.mo; morph(g, (X, Y, Z) => { const d = f(...toL(X, Y, Z)); return [-d[2] * SC, d[1] * SC, d[0] * SC]; }); delete q.mo; } ctx.add(id, g, q); }, mx = g => mirrorGeom(g);
  const vF = vertebra(), IV = hex('#EFE6D0'), IVD = hex('#D9C7A2'), MAR = hex('#B4402F'), MARY = hex('#D9955A'), CUTC = hex('#F6EDD6'), removed = (x, y, z) => Math.min(Math.max(-x, ZCUT - z), Math.max(-x, y - YP));

  // ── верхний позвонок — целый
  await ctx.step('Позвонок: тело, дуга, отростки');
  const pits = (x, y, z) => { if (noise(x * 0.45 + 5, y * 0.45, z * 0.45) < 0.08) return 0; const [a] = worley(x * 0.95 + 3, y * 0.95, z * 0.95); return smooth(0.15, 0.06, a); };
  const boneCol = (x, y, z) => { const t = clamp(0.5 + 0.5 * fbm(x * 0.5, y * 0.5, z * 0.5, 2)), k = pits(x, y, z); return mixC(mixC(IV, IVD, t * 0.55), [0.2, 0.07, 0.05], k * 0.75); };
  const bs = { ao: { r: 1.6, k: 0.62 }, aoTint: [1, 1.12, 1.32], cavity: 0.35, smooth: 1, bump: (x, y, z) => 0.1 * noise(x * 0.9, y * 0.9, z * 0.9) + 0.035 * noise(x * 2.6, y * 1.7, z * 2.6) - 0.05 * pits(x, y, z), lip: 1.4 };
  const cls = y0 => (x, y, z) => { const a = Math.abs(x), v = y - y0; if (z > 1.3) return 'body'; if (v > 2.65) return 'facet'; if (v < -2.2 && a > 0.95 && z > -4.6) return 'facet'; if (a > 4.42) return 'transverse'; if (z < -4.5) return 'spinous'; return 'arch'; };
  const NM = { body: 'spine.body', arch: 'spine.arch', facet: 'spine.facet', transverse: 'spine.transverse', spinous: 'spine.spinous' };
  const pins = { body: [3.2, 2.6, 7.4], arch: [1.7, 2.2, -3.25], facet: [3.95, 5.2, -1.6], transverse: [6.4, 3.1, -1.95], spinous: [0.45, 0.6, -6.6] };
  const f1 = (x, y, z) => vF(x, y - V1, z), g1 = sculpt(f1, { bounds: [-8.2, V1 - 6, -9.4, 8.2, V1 + 4.9, 8.8], cell: 0.142, color: boneCol, ...bs }), S1 = splitCapped(g1, cls(V1), CUTC);
  for (const k in S1) put(NM[k], S1[k], { mat: 'bone', color: '#ffffff', tex: 'bone', ts: 0.22, ta: 0.4, tb: 0.35, pin: pins[k] });
  await ctx.step('Нижний позвонок: ступенчатый срез');
  const vb = (x, y, z) => bodyF(x, y - V2, z), inn = (x, y, z) => smax(vb(x, y, z) + 0.2, -9, 0), f2 = (x, y, z) => { const c = -removed(x, y, z); if (c > 0.45) return c; const b = vF(x, y - V2, z); let d = b; if (c < -2 || d > 1) return Math.max(d, c); d = smax(d, c, 0.03); const bi = inn(x, y, z); d = Math.max(d, -Math.max(bi, -(c + 0.75))); if (c > -0.45 && b < -0.16 && bi > -0.05) { if (z < -3.2) d = Math.max(d, -Math.max(b + 0.25, -(c + 0.19), z + 3.6)); } return d; };
  const cutCol = (x, y, z) => { const b = vF(x, y - V2, z), c = -removed(x, y, z); return b > -0.05 || c < -0.6 ? boneCol(x, y, z) : CUTC; };
  const g2 = sculpt(f2, { bounds: [-8.2, V2 - 6, -9.4, 8.2, V2 + 4.9, 8.8], cell: 0.138, color: cutCol, ...bs }), S2 = splitCapped(g2, cls(V2), CUTC);
  for (const k in S2) put(NM[k], S2[k], { mat: 'bone', color: '#ffffff', tex: 'bone', ts: 0.22, ta: 0.35, tb: 0.3 });
  await ctx.step('Губчатое вещество');
  const chan = capsule([0, V2, 1.6], [0, V2, 4.7], 0.3, 0.2), fs = (x, y, z) => { const c = -removed(x, y, z); if (c > 0.35 || c < -1.1) return Math.max(c, -(c + 0.72)); const i = inn(x, y, z) + 0.035; let d = Math.max(i, c, -(c + 0.72)); if (c > -0.6 && i < 0.2) { d = smax(d, Math.min(trab(x, y, z, (y - V2) / HB, 0.12 + 0.16 * smooth(-0.03, -0.3, c)), c + 0.42), 0.05); d = Math.max(d, -chan(x, y, z)); } return d; }, spC = (x, y, z) => { const c = -removed(x, y, z), n = 0.5 + 0.5 * noise(x * 0.8, y * 0.8, z * 0.8); return mixC(mixC(hex('#F2DDB0'), hex('#E8C592'), n), mixC(MAR, MARY, n * 0.45), smooth(0.04, 0.24, -c)); };
  const fq = (x, y, z) => { const b = vF(x, y - V2, z) + 0.262; let d = Math.max(b, x + 0.005, -(x + 0.17), z + 3.62); if (d < 0.2) d = smax(d, Math.min(trab(x, y * 1.15, z * 1.15, 0), x + 0.085), 0.04); return d; };
  put('spine.spinous', relax(sculpt(fq, { bounds: [-0.22, V2 - 3.4, -8.9, 0.03, V2 + 0.9, -3.6], cell: 0.055, lip: 1.9, smooth: 1, ao: { r: 0.25, k: 0.4 }, aoTint: [0.8, 1.25, 1.3], color: (x, y, z) => mixC(hex('#F2DDB0'), mixC(MAR, MARY, 0.2), smooth(0.02, 0.08, -x)) }), 2), { mat: 'bone', color: '#ffffff', tex: null, rough: 0.5, cc: 0.25 });
  put('spine.spongiosa', relax(sculpt(fs, { bounds: [-0.75, V2 - HB, ZCUT - 1.9, 4.6, V2 + HB, 8.4], cell: 0.074, lip: 1.9, smooth: 1, ao: { r: 0.4, k: 0.55 }, aoTint: [0.8, 1.25, 1.3], color: spC }), 3), { mat: 'bone', color: '#ffffff', tex: null, rough: 0.5, cc: 0.25, pin: [0.02, V2 - 0.9, 6.6] });
  await ctx.step('Диск'); detailDisc(put);
  await ctx.step('Связки'); detailLig(put, mx, vF);
  await ctx.step('Оболочки и спинной мозг'); detailCord(put, mx);
  await ctx.step('Корешки, ганглии, нервы'); detailRoots(ctx, put, mx);
  await ctx.step('Сосуды'); detailVessels(put, mx);
  ctx.set({ view: { az: -32, el: 16 } });
}

function detailDisc(put) {
  const YT = V1 - HB, YB = V2 + HB, polar = (x, z) => { const r = Math.hypot(x, z - BZ); return r / rho(Math.atan2(x, z - BZ)); };
  // гиалиновые замыкательные пластинки: сверху и снизу верхнего позвонка, сверху нижнего (с тем же вырезом)
  const ck = [hex('#B4CBD4'), hex('#EAF1EC')], cc = (p) => mixC(ck[0], ck[1], clamp(0.55 + 0.9 * fbm(p[0] * 0.7, p[1], p[2] * 0.7, 3))), full = t => rho(t) * 0.85, op = { mat: 'cartilage', color: '#ffffff', cc: 0.6 };
  put('spine.endplate', starSolid([0, BZ], 96, 14, full, (x, z) => V1 + capY(polar(x, z)) + 0.12 * smooth(0.86, 0.78, polar(x, z)), (x, z) => V1 + capY(polar(x, z)) - 0.06, { color: cc }), { ...op, pin: [1.6, V1 + HB - 0.06, 6.4] });
  put('spine.endplate', starSolid([0, BZ], 96, 10, full, (x, z) => V1 - capY(polar(x, z)) + 0.06, (x, z) => V1 - capY(polar(x, z)) - 0.13, { color: cc }), op);
  const O = [-1.2, 2.7], f2 = (x, z) => Math.max(Math.hypot(x, z - BZ) - rho(Math.atan2(x, z - BZ)) * 0.85, Math.min(x - 0.02, z - ZCUT - 0.02));
  put('spine.endplate', starSolid(O, 220, 12, rayR(O, f2, 9), (x, z) => V2 + capY(polar(x, z)) + 0.13, (x, z) => V2 + capY(polar(x, z)) - 0.06, { color: cc }), op);
  // фиброзное кольцо: 12 пластин, волокна ±30°, внутренние выступают ступенями
  const NL = 12, tk = 0.168, L = [], lite = hex('#F1E9D6'), dark = hex('#CDB98F'), inner = hex('#D7DDD2');
  const P = (k, off, th) => { const r = rho(th) - k * tk + off; return [Math.sin(th) * r, BZ + Math.cos(th) * r]; };
  for (let k = 0; k < NL; k++) {
    const xk = 0.03 + 0.1 * k, zk = ZCUT + 0.03 + 0.1 * k; let a0 = 1.2, a1 = 2.6; for (let i = 0; i < 24; i++) { const m = (a0 + a1) / 2; if (P(k, 0, m)[1] > zk) a0 = m; else a1 = m; } let b0 = 0, b1 = 0.9; for (let i = 0; i < 24; i++) { const m = (b0 + b1) / 2; if (P(k, 0, m)[0] < xk) b0 = m; else b1 = m; }
    const A0 = a0, A1 = Math.PI * 2 + b0, nu = 110 - k * 4, bul = mix(0.2, -0.16, k / (NL - 1)), sg = k % 2 ? 1 : -1, cs = 0.866, sn = 0.5 * sg, base = mixC(k % 2 ? lite : dark, inner, smooth(5, 11, k) * 0.55);
    const S = (o) => (u, v) => { const th = mix(A0, A1, u), q = (rho(th) - k * tk) / rho(th), y0 = YB - (HB - capY(q)) + (q < 0.86 ? 0.15 : 0.02), y1 = YT + (HB - capY(q)) - (q < 0.86 ? 0.15 : 0.02), [x, z] = P(k, o + bul * (1 - (2 * v - 1) ** 2) + 0.012 * noise(th * 14, v * 3, k), th); return [x, mix(y0, y1, v), z]; };
    const len0 = (A1 - A0) * 4;
    L.push(sheet(nu, 6, S(0), S(-tk + 0.022), { edge: 3, color: (u, v, f) => { const e = Math.min(v, 1 - v), c = f === 'b' ? 0.7 : 1; return mul(base, c * (0.72 + 0.28 * smooth(0, 0.16, e)) * (0.94 + 0.06 * noise(u * 90, v * 2, k))); }, edgeColor: (u, w) => mul(k % 2 ? lite : mixC(dark, hex('#B99E70'), 0.35), 0.5 + 0.5 * Math.sin(Math.PI * clamp(w * 1.0)) ** 0.5), uv: (u, v, f) => { const s = u * len0, y = v * 2.2; return f === 'e' ? [v * 6, u * 2.2 + k] : [(s * -sn + y * cs) * 4, s * cs + y * sn]; } }));
  }
  put('spine.annulus', merge(L), { mat: 'ligament', color: '#ffffff', ts: 0.13, ta: 0.42, tb: 0.15, cc: 0.35, pin: [0.1, -2.1, 8.42], anim: { wave: 'slow', morph: true }, mo: (x, y, z) => { const c = [x, 0, z - BZ], v = clamp((y - YB) / (YT - YB)), w = 0.09 * 4 * v * (1 - v), n = norm(c); return [n[0] * w, 0, n[2] * w]; } });
  // пульпозное ядро: студенистое, выбухает из среза
  const nu = union(0.7, ellipsoid([-0.25, -2.15, 4.9], [2.75, 1.35, 1.52]), ellipsoid([1.35, -2.1, 4.75], [1.5, 1.2, 1.35])), fn = (x, y, z) => smax(nu(x, y, z), Math.abs(y + 2.15) - 0.99 - 0.08 * smooth(1.4, 0, Math.hypot(x, z - 4.9)), 0.5) - 0.07 * noise(x * 1.1, y * 1.3, z * 1.1);
  put('spine.nucleus', sculpt(fn, { bounds: [-3.3, -3.5, 3.0, 3.2, -0.8, 6.8], cell: 0.1, ao: { r: 0.8, k: 0.25 }, bump: (x, y, z) => 0.022 * fbm(x * 2.2, y * 2.2, z * 2.2, 2), color: (x, y, z) => mixC(hex('#86CCDC'), hex('#D3F0E2'), clamp(0.5 + 0.8 * fbm(x * 0.9, y * 1.4, z * 0.9, 3))) }), { mat: 'fluid', color: '#ffffff', opacity: 0.92, rough: 0.12, cc: 1, order: 2, pin: [2.8, -1.9, 5.0], anim: { wave: 'slow', scale: [1.035, 0.95, 1.035], pivot: toS([-0.3, -2.15, 4.9]) } });
}

function detailLig(put, mx, vF) {
  // поверхность тел и диска по высоте (для связок)
  const surf = (th, y, fill) => { const v = y > V1 - HB ? y - V1 : y < V2 + HB ? y - V2 : null; return rho(th) - (v == null ? -0.2 * (1 - (2 * (y - V2 - HB) / (V1 - V2 - 2 * HB) - 1) ** 2) : Math.abs(v) > HB ? 0.1 + 0.25 * (Math.abs(v) - HB) : waist(v) * fill); }, pt = (th, y, r) => [Math.sin(th) * r, y, BZ + Math.cos(th) * r];
  const band = (y0, y1, a0, a1, fill, t, nu, col, lift) => { const mk = o => (u, v) => { const y = mix(y0, y1, v), e = Math.min(u, 1 - u), c0 = a0(y), c1 = a1(y), sd = Math.min(y - Math.max(y0, -9.2), 4.95 - y), rd = 0.55 + 0.45 * Math.sqrt(clamp(sd / 0.55) * (2 - clamp(sd / 0.55))), mid = Math.abs(c1 - c0) > 0.6 || c0 > 2 ? (c0 + c1) / 2 : c1, th = mix(mix(mid, c0, rd), mix(mid, c1, rd), u); return pt(th, y, surf(th, y, fill) + 0.045 + (lift ? lift(y) : 0) + o * t * (0.45 + 0.55 * smooth(0, 0.16, e))); }; const n = Math.round((y1 - y0) / 0.16), W = Math.abs(a1(y0) - a0(y0)) * 3.6; return sheet(nu, n, mk(1), mk(0), { color: (u, v, f) => mul(col, (f === 'b' ? 0.75 : 1) * (0.9 + 0.1 * noise(u * 22, v * 5, 3))), uv: (u, v, f) => [u * W * 4 + 0.5 * noise(u * W * 0.8, mix(y0, y1, v) * 0.5, 4), mix(y0, y1, v) + 3] }); };
  const pearl = hex('#EEF0E4'), al = 0.44, up = y => 0.32 * smooth(V1 + HB - 0.1, V1 + HB + 1.1, y) ** 1.4, tw = (y, a) => a * (1 + 0.12 * noise(y * 0.6, a * 3, 1));
  const lo = { mat: 'ligament', color: '#ffffff', ts: 0.12, ta: 0.4, tb: 0.12, cc: 0.35 };
  put('spine.lig-ant', merge([band(-1.02, 4.95, y => tw(y, -al), y => tw(y, al), 0.6, 0.2, 14, pearl, up), band(-9.2, -1.02, y => tw(y, -al), () => -0.004, 0.6, 0.2, 8, pearl)]), { ...lo, pin: [1.0, 2.0, 8.3] });
  const hw = y => { const d = Math.min(Math.abs(y + 2.15), Math.abs(y - 5.55), Math.abs(y + 9.85)); return mix(0.2, 0.62, Math.exp(-((d / 0.95) ** 2))); };
  put('spine.lig-post', merge([band(YP, 4.95, y => Math.PI - hw(y), y => Math.PI + hw(y), 0.35, 0.13, 14, pearl), band(-9.2, YP, () => Math.PI + 0.004, y => Math.PI + hw(y), 0.35, 0.13, 7, pearl)]), { ...lo, pin: [0.4, 4.9, 1.78] });
  // жёлтая связка: от передней поверхности пластинки к верхнему краю нижележащей
  const yel = hex('#E9B93A'), yel2 = hex('#F6D77A'), fl = (y0, y1, s, a, b, bow) => { const mk = o => (u, v) => { const y = mix(y0, y1, v), ph = mix(a, b, u), g = bow * Math.sin(Math.PI * clamp(v * 1.0)) ** 0.8, ri = 0.8 + 0.12 * g, ro = ri + (0.1 + 0.13 * g) * (0.5 + 0.5 * smooth(0, 0.14, Math.min(u, 1 - u))), r = mix(ri, ro, o) + 0.008 * noise(u * 9, y, 4); return [s * Math.sin(ph) * 2.25 * r, y, ZC - Math.cos(ph) * 1.75 * r]; }; return sheet(12, Math.round((y1 - y0) / 0.2) + 2, s > 0 ? mk(0) : mk(1), s > 0 ? mk(1) : mk(0), { color: (u, v) => mixC(yel, yel2, clamp(0.45 + 0.5 * noise(u * 26, v * 3, 5))), uv: (u, v) => [u * 2.4 * 4 + 0.4 * noise(u * 2, v * 3, 6), mix(y0, y1, v) + 3] }); };
  put('spine.lig-flavum', merge([1, -1].flatMap(s => [fl(-5.0, 0.9, s, 0.07, 0.95, 1), fl(2.3, 5.0, s, 0.07, 0.9, 0.5)]).concat([fl(-10.4, -6.9, -1, 0.07, 0.9, 0.6)])), { ...lo, pin: [1.55, 4.95, -1.75] });
  // межостистая и надостистая
  const top = z => V1 - (0.75 + (-3.6 - z) * 0.205) - 1.12, bot = z => V2 - (0.75 + (-3.6 - z) * 0.205) + 1.1, is = o => (u, v) => { const z = mix(-4.0, -8.35, u), y = mix(bot(z), top(z), v), q = (z * 0.57 + y * 0.82), t = 0.14 + 0.05 * Math.sin(Math.PI * v) + 0.05 * noise((z * 0.82 - y * 0.57) * 3.2, q * 0.35, 1); return [o * t, y, z + 0.18 * Math.sin(Math.PI * v) * (u - 0.5) * -2]; };
  put('spine.lig-inter', sheet(56, 46, is(1), is(-1), { color: (u, v) => { const z = u * -4.35, y = v * 4.6, k = noise((z * 0.82 - y * 0.57) * 3.2, (z * 0.57 + y * 0.82) * 0.35, 1); return mixC(hex('#CDB78E'), hex('#F2EAD6'), clamp(0.55 + 0.7 * k)); }, uv: (u, v) => { const z = u * 4.3, y = v * 5.2; return [(z * 0.82 + y * 0.57) * 3.6 + 0.7 * noise(z * 0.7, y * 0.6, 3), y * 0.82 - z * 0.57 + 4]; } }), { ...lo, tb: 0.16, pin: [0.2, -3.2, -6.6] });
  put('spine.lig-inter', nerve([[0, 2.3, -8.62], [0, 1.2, -8.95], [0, -0.3, -9.15], [0, -2.6, -8.85], [0, -5.2, -8.8], [0, -7.6, -9.15], [0, -9.1, -8.98]], [0.3, 0.34, 0.34, 0.3, 0.34, 0.3], { flat: [1.35, 0.62], n: [0, 0, -1], rad: 18, lobes: 7, step: 0.35, w: 0, tint: hex('#EEEADA') }), { ...lo });
  // суставные хрящи и капсула
  const ang = Math.atan2(0.6, 0.8), car = (s, y0, r0, r1) => { const hh = 1.12, ha = 0.42, mk = r => (u, v) => { const a0 = (u - 0.5) * 2, b0 = (v - 0.5) * 2, k = Math.sqrt(1 - 0.32 * Math.min(1, a0 * a0) * 1), k2 = Math.sqrt(1 - 0.38 * Math.min(1, b0 * b0)), a = ang + a0 * ha * k2, y = y0 + b0 * hh * k, th = (1 - 0.55 * Math.max(Math.abs(a0), Math.abs(b0)) ** 6), rr = mix((r0 + r1) / 2, r, th); return [s * (JC[0] + Math.sin(a) * rr), y, JC[1] + Math.cos(a) * rr]; }; return s > 0 ? sheet(14, 18, mk(r1), mk(r0), {}) : sheet(14, 18, mk(r0), mk(r1), {}); };
  const co = { mat: 'cartilage', color: '#CFE3EA', cc: 0.7 }, jy = -2.75;
  put('spine.facet', merge([1, -1].flatMap(s => [car(s, jy, JR - 0.15, JR + 0.04), car(s, jy, JR - 0.36, JR - 0.19), car(s, jy + 7.7, JR - 0.15, JR + 0.04)]).concat([car(-1, jy - 7.7, JR - 0.36, JR - 0.19)])), { ...co, part: 'Суставной хрящ', partLat: 'Cartilago articularis', pin: [2.5, 4.95, -2.35] });
  const cap = (x0, y, z) => { const x = Math.abs(x0), b = smin(vF.sapB(x, y - V2, z), vF.iapB(x, y - V1, z), 1.0), r = cyl(x, z), t = 0.15 + 0.05 * noise(x * 2, y * 3, z * 2); let d = smax(b - t - 0.06, -(b - 0.05), 0.05); d = smax(d, Math.abs(r - JR + 0.15) - 0.62, 0.12); d = smax(d, Math.abs(y - jy) - 1.62, 0.2); if (x0 > 0) d = smax(d, -Math.max(jy - 0.35 - y - 0.2 * Math.sin(z * 4), 0.4 - (x * 0.8 - (z + 2.6) * 0.6 - 1.75)), 0.06); return d; };
  put('spine.facet', merge([1, -1].map(s => sculpt(cap, { bounds: s > 0 ? [1.2, jy - 1.9, -4.8, 4.8, jy + 1.9, -0.6] : [-4.8, jy - 1.9, -4.8, -1.2, jy + 1.9, -0.6], cell: 0.1, lip: 2, ao: { r: 0.6, k: 0.5 }, uv: (x, y, z) => [Math.atan2(Math.abs(x) - 2.8, z + 2.6) * 5, y] }))), { mat: 'ligament', color: '#E2D3B4', ts: 0.12, ta: 0.4, tb: 0.15, part: 'Капсула сустава', partLat: 'Capsula articularis', pin: [3.7, -3.6, -3.3] });
}

// сечение спинного мозга: [полуширина, полутолщина]; конус сходит на концевую нить
const cR = table([[9, [1.1, 0.86]], [4, [1.08, 0.85]], [0, [1.0, 0.8]], [-4, [0.86, 0.72]], [-6.4, [0.58, 0.52]], [-8.0, [0.22, 0.21]], [-8.8, [0.075, 0.075]], [-12, [0.06, 0.06]]]), CUT = 8.7, KX = 0.72, KZ = 0.42, cutY = (x, z) => CUT - KX * x - KZ * (z - ZC), CT = 1 / Math.hypot(1, KX, KZ); // срез скошен к зрителю: «бабочка» читается со стартового ракурса
function detailCord(put, mx) {
  // твёрдая оболочка: мешок с отвёрнутыми наружу лепестками сверху и окном слева внизу
  const DX = 1.74, DZ = 1.36, du = hex('#EFE9DD'), duI = hex('#D8C6BA'), yF = 6.0, yW = -6.75, y0 = -10.7;
  const ring = (ph, r) => [Math.sin(ph) * (DX + r), Math.cos(ph) * (DZ + r)], NP = 5;
  const dura = o => (u, v) => { // v: 0..0.82 — мешок, далее лепестки
    const y = v < 0.8 ? mix(y0, yF, v / 0.8) : yF, w = smooth(yW + 0.7, yW - 1.1, y) * 0.62, fl = smooth(yW + 0.35, yW - 0.9, y) * 0.85, s0 = (u - 0.5) * 2, side = Math.sign(s0) || 1, S = Math.PI - w, L = S + fl, s = Math.abs(s0) * L, ph0 = -Math.PI / 2; // разрез обращён влево (φ = +90°)
    let ph = ph0 + side * Math.min(s, S), r = o * 0.09 + 0.02 * noise(ph * 2, y * 0.8, 2), e = Math.max(0, s - S), p = ring(ph, r), out = [p[0], y, p[1]];
    if (e > 0) { const rc = 0.6, a = e * 1.5 / rc, n = norm([Math.sin(ph) / DX, 0, Math.cos(ph) / DZ]), t = [side * Math.cos(ph), 0, -side * Math.sin(ph)], rr = rc - o * 0.09, A = Math.min(a, 2.3); out = add([Math.sin(ph) * DX + n[0] * (rc), y, Math.cos(ph) * DZ + n[2] * (rc)], add(mul(n, -Math.cos(A) * rr), mul(t, Math.sin(A) * rr))); }
    if (v > 0.8) { const q = (v - 0.8) / 0.2, pet = Math.abs(((u * NP + 0.35) % 1) - 0.5) * 2, len0 = 1.55 * (1 - 0.62 * smooth(0.55, 1, pet)) * (0.9 + 0.2 * noise(u * NP * 1.3, 1, 8)), a = q * len0, rc = 0.42, n = norm([Math.sin(ph) / DX, 0, Math.cos(ph) / DZ]), A = Math.min(a / rc, 2.35), rest = Math.max(0, a - 2.35 * rc), rr = rc - o * 0.09; const b = add([p[0], yF, p[1]], mul(n, rc - o * 0.09 - 0.0)); out = add(add(b, mul(n, -Math.cos(A) * rr)), [0, Math.sin(A) * rr, 0]); out = add(out, add(mul(n, Math.sin(A) * rest), [0, Math.cos(A) * rest, 0])); }
    return out;
  };
  put('spine.dura', sheet(120, 110, dura(1), dura(0), { color: (u, v, f) => { const n = 0.92 + 0.08 * noise(u * 14, v * 12, 3); return mul(f === 'a' ? du : duI, n); }, uv: (u, v) => [u * 24, v * 18] }), { mat: 'ligament', color: '#ffffff', ts: 0.055, ta: 0.16, tb: 0.05, cc: 0.4, rough: 0.4, pin: [1.6, 6.2, 1.2] });
  // паутинная оболочка и ликвор
  const el = (ph, r, y) => [Math.sin(ph) * (DX - r), y, Math.cos(ph) * (DZ - r)], ys = [y0 + 0.15, y0 + 0.15, -9, -7, -5, -2, 1, 4, 5.6, 6.35, 6.35];
  put('spine.csf', gridGeom(56, 34, (i, j) => { const ph = i / 56 * Math.PI * 2, end = j === 0 || j === 34, y = mix(y0 + 0.15, 6.35, clamp((j - 1) / 32)), k = y > 5.9 ? 0.12 + 0.22 * smooth(5.9, 6.35, y) : 0.12; return end ? [0, y + (j ? 0.02 : -0.02), 0] : el(ph, k, y).map((q, c) => (c === 2 ? q : q)); }, { wrapU: true, flip: false }).translate(0, 0, ZC), { mat: 'fluid', color: '#8FD3F0', opacity: 0.26, order: 3, pin: [1.0, 6.36, 0.6] });
  const ar = o => (u, v) => { const ph = u * Math.PI * 2, y = mix(4.6, 7.0 + 0.16 * Math.sin(ph * 7) + 0.12 * noise(u * 20, 3, 1), v), k = 0.13 + 0.05 * v; return [Math.sin(ph) * (DX - k - o * 0.025), y, ZC + Math.cos(ph) * (DZ - k - o * 0.025)]; };
  put('spine.csf', sheet(90, 10, ar(0), ar(1), { closed: true }), { mat: 'membrane', color: '#DCEBF2', opacity: 0.32, order: 4 });
  // белое вещество: столб с бороздами + срез с канатиками
  const W = hex('#F3EAD8'), prof = (th, y) => { const g = (t0, w, d) => { let q = Math.abs(th - t0); q = Math.min(q, 6.2832 - q); return d * Math.exp(-((q / w) ** 2)); }, k = smooth(-8, -5, y); return 1 - k * (g(0, 0.085, 0.42) + g(Math.PI, 0.075, 0.12) + g(2.42, 0.075, 0.07) + g(6.2832 - 2.42, 0.075, 0.07) + g(0.66, 0.08, 0.035) + g(6.2832 - 0.66, 0.08, 0.035)); };
  const col = (th, y) => { const g = (t0, w) => { let q = Math.abs(th - t0); q = Math.min(q, 6.2832 - q); return Math.exp(-((q / w) ** 2)); }, k = 1 - 0.6 * g(0, 0.09) - 0.4 * g(Math.PI, 0.08) - 0.22 * (g(2.42, 0.08) + g(6.2832 - 2.42, 0.08)); return [W[0] * k, W[1] * k * 0.98, W[2] * k * 0.95]; };
  const NT = 128, yr = []; for (let y = CUT; y > -10.6; y -= 0.24) yr.push(y); const side = gridGeom(NT, yr.length, (i, j) => { const y = j < yr.length ? yr[j] : -10.62, th = i / NT * Math.PI * 2, [a, b] = cR(y), m = j < yr.length ? prof(th, y) : 0.02; const x = Math.sin(th) * a * m, z = ZC + Math.cos(th) * b * m; return [x, y > 6.9 ? mix(6.9, cutY(x, z), (y - 6.9) / (CUT - 6.9)) : y, z]; }, { wrapU: true, flip: true, color: (i, j) => col(i / NT * Math.PI * 2, yr[Math.min(j, yr.length - 1)]), uv: (i, j) => [i * 0.05, j * 0.24] });
  // тракты на срезе (мягкая тонировка): тонкий и клиновидный пучки, латеральный корково-спинномозговой, спиноталамический, мозжечковые
  const hp = [[0, 0.13], [0.13, 0.17], [0.23, 0.36], [0.33, 0.56], [0.48, 0.62], [0.62, 0.5], [0.66, 0.3], [0.56, 0.1], [0.44, -0.06], [0.37, -0.24], [0.43, -0.46], [0.56, -0.68], [0.6, -0.8], [0.5, -0.8], [0.35, -0.6], [0.24, -0.34], [0.15, -0.15], [0, -0.1]].map(([x, z]) => [x * 1.1, z * 0.86]), half = spline(hp.map(q => [q[0], q[1], 0]), 54).map(q => [Math.max(0, q[0]), q[1]]), poly = [...half, ...half.slice(1, -1).reverse().map(q => [-q[0], q[1]])];
  const tract = (x, z) => { const X = Math.abs(x) / 1.1, Z = z / 0.86, rr = Math.hypot(X, Z); let c = W; const bl = (cx, cz, rx, rz, h, k) => { const q = Math.hypot((X - cx) / rx, (Z - cz) / rz); c = mixC(c, hex(h), k * smooth(1.05, 0.8, q)); c = mul(c, 1 - 0.12 * Math.exp(-(((q - 1) / 0.07) ** 2))); };
    if (Z < 0.05 && X < 0.42) { bl(0.1, -0.62, 0.12, 0.32, '#E3C98F', 0.75); bl(0.3, -0.62, 0.12, 0.28, '#EDDDB4', 0.8); } bl(0.72, -0.3, 0.17, 0.2, '#E2A48F', 0.7); bl(0.74, 0.28, 0.13, 0.18, '#D9B7C0', 0.6); bl(0.14, 0.55, 0.09, 0.3, '#E2A48F', 0.5); if (rr > 0.86) c = mixC(c, hex('#DCD0A4'), 0.5 * smooth(0.86, 0.94, rr)); const pd = polyD(poly, x, z); c = mixC(c, hex('#8E6A5C'), 0.55 * Math.exp(-((Math.max(0, pd) / 0.03) ** 2))); return mul(c, 1 - 0.35 * smooth(0.955, 1, rr / 1)); };
  const topc = gridGeom(NT, 44, (i, j) => { const th = i / NT * Math.PI * 2, q = Math.max(0.004, j / 44), m = prof(th, CUT), [ca, cb] = cR(CUT), x = Math.sin(th) * ca * m * q, z = ZC + Math.cos(th) * cb * m * q; return [x, cutY(x, z) + 0.02 * (1 - q * q), z]; }, { wrapU: true, flip: true, color: (i, j, p) => tract(p[0], p[2] - ZC) });
  put('spine.cord-white', merge([side, topc]), { mat: 'whiteMatter', color: '#ffffff', tex: 'organ', ta: 0.1, tb: 0.03, cc: 0.35, pin: [1.06, 7.6, ZC + 0.1] });
  // серое вещество: «бабочка» вровень со срезом, приподнята на доли миллиметра
  const gm = hex('#B0807A'), gl = hex('#CB9C92'), gd = hex('#74403F'), fg = (x, y, z) => { const h = (y - cutY(x, z)) * CT; return Math.max(smax(polyD(poly, x, z - ZC), Math.abs(h + 0.13) - 0.17, 0.035), -(Math.hypot(x, z - ZC - 0.012) - 0.04)); };
  put('spine.cord-grey', sculpt(fg, { bounds: [-0.8, CUT - 1.25, ZC - 0.75, 0.8, CUT + 0.95, ZC + 0.62], cell: 0.036, lip: 1.5, smooth: 1, ao: { r: 0.25, k: 0.5 }, color: (x, y, z) => { const X = Math.abs(x) / 1.1, Z = (z - ZC) / 0.86; let c = mixC(gm, gl, clamp(0.3 + 0.5 * fbm(x * 6, z * 6, 2, 2))); if (Z < -0.55) c = mixC(c, hex('#DDBFB4'), 0.8 * smooth(-0.55, -0.68, Z)); if (Z > 0.12 && X > 0.22) { const [a] = worley(x * 8, 0.5, z * 8); c = mixC(c, gd, 0.85 * smooth(0.26, 0.14, a)); } const cc = Math.hypot(x, z - ZC - 0.012); return cc < 0.1 ? mixC(gd, c, smooth(0.05, 0.1, cc)) : c; } }), { mat: 'brain', color: '#ffffff', tex: null, cc: 0.5, rough: 0.34, pin: [0.45, cutY(0.45, ZC + 0.4) + 0.05, ZC + 0.4] });
}
/** Знаковое расстояние до замкнутого 2D-контура. */
function polyD(poly, u, v) { const N = poly.length; let d = 1e9, s = 1; for (let i = 0, j = N - 1; i < N; j = i++) { const a = poly[i], b = poly[j], ex = b[0] - a[0], ey = b[1] - a[1], wx = u - a[0], wy = v - a[1], h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-9)), bx = wx - ex * h, by = wy - ey * h; d = Math.min(d, bx * bx + by * by); const c1 = v >= a[1], c2 = v < b[1], c3 = ex * wy > ey * wx; if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s; } return s * Math.sqrt(d); }

/** Торец пересечённого нерва: эпиневрий и пучки; сосуда — стенка и просвет. */
function cutEnd(p, d, r, kind, o = {}) {
  const f = frames([p, add(p, d)])[0], n = 40, wall = kind === 'nerve' ? hex('#F7E3A0') : hex(kind === 'art' ? '#F0A79C' : '#A9C6EA'), core = kind === 'nerve' ? hex('#D9A84A') : hex(kind === 'art' ? '#5A0D12' : '#14284A');
  return gridGeom(n, 7, (i, j) => { const a = i / n * Math.PI * 2, q = Math.max(0.01, j / 7), h = kind === 'nerve' ? 0.02 : -0.5 * r * smooth(0.86, 0.55, q); return add(p, add(mul(f.t, h), add(mul(f.n, Math.cos(a) * r * q), mul(f.b, Math.sin(a) * r * q)))); }, { wrapU: true, flip: true, color: (i, j) => { const a = i / n * Math.PI * 2, q = j / 7; if (kind !== 'nerve') return mixC(core, wall, smooth(0.6, 0.86, q)); const [A, B] = worley(Math.cos(a) * q * 2.6 + 3, Math.sin(a) * q * 2.6 + r * 9, 0.5); return mixC(wall, core, smooth(0.06, 0.2, B - A) * smooth(0.97, 0.86, q)); } });
}
function detailRoots(ctx, put, mx) {
  const IN = { len: 10, speed: 0.42, width: 0.14, color: '#FFE9A0', gain: 0.75 }, A = [], P = [], G = [], N = [], cp = '#F3D27A', ca = '#E9BE5E', cg = '#E8B35A';
  /** пара корешков: y — верх сегмента, S — рукав твёрдой оболочки, Q — ганглий, nl — число нитей */
  const level = (yTop, S, Q, s, exposed) => {
    const m = p => [p[0] * s, p[1], p[2]], nl = exposed ? 8 : 5, a0 = [S[0], S[1], S[2] + 0.17], p0 = [S[0], S[1] + 0.05, S[2] - 0.2], ga = add(Q, [0.05, -0.42, 0.42]), J = add(Q, [1.15, -0.42, 0.24]);
    for (let i = 0; i < nl; i++) { const y = yTop - i * (exposed ? (s > 0 ? 0.19 : 0.25) : 0.34), [w, h] = cR(y), k = (i - (nl - 1) / 2) / nl, sag = 0.1 * Math.sin(i * 2.3); for (const post of [1, 0]) { const e = post ? p0 : a0, sx = post ? 0.66 : 0.6, sz = post ? -0.74 : 0.8, st = [w * sx * 0.96, y, ZC + h * sz * 0.96], o1 = [w * (post ? 0.98 : 0.95) + 0.05, y - 0.16, ZC + h * (post ? -0.72 : 0.72)], md = [mix(o1[0], e[0], 0.55) + 0.05, mix(o1[1], e[1], 0.5) + sag, mix(o1[2], e[2], 0.6) + k * 0.12]; (post ? P : A).push(nerve([st, o1, md, add(e, [-0.12 + k * 0.05, 0.14 + k * 0.1, k * 0.2]), add(e, [0.35, -0.12 + k * 0.12, k * 0.17])].map(m), [0.05, 0.062, 0.062, 0.058], { rad: 7, w: 0.035, step: 0.22, v0: 0 })); } }
    P.push(nerve([add(p0, [0.12, -0.02, 0]), lerp3(p0, Q, 0.5), add(Q, [-0.35, 0.12, -0.05]), Q].map(m), [0.19, 0.2, 0.24, 0.24], { rad: 16, lobes: 6, v0: 3, step: 0.18, w: 0 }));
    A.push(nerve([add(a0, [0.12, -0.04, 0]), lerp3(a0, ga, 0.55), ga, add(J, [-0.2, 0.02, 0.05]), J].map(m), [0.15, 0.16, 0.17, 0.17], { rad: 14, lobes: 5, v0: 3, step: 0.18, w: 0 }));
    const d = norm(sub(J, Q)), g0 = add(Q, mul(d, -0.75)), g1 = add(Q, mul(d, 0.85)); G.push([sweep([g0, add(Q, mul(d, -0.25)), add(Q, mul(d, 0.3)), g1].map(m), [[0.2, 0.2], [0.52, 0.45], [0.5, 0.44], [0.22, 0.2]], { n: [0, 1, 0], seg: 12, far: 1 }), m(Q)]);
    return { J, m };
  };
  const spin = (L, vr, dr, extra = []) => { const { J, m } = L, T = nerveTree(0), b = add(J, [0.6, -0.28, 0.2]), v = T.add([add(J, [-0.35, 0.12, -0.08]), J, b, ...vr].map(m), [0.36, 0.42, 0.4, 0.34, 0.3], { rad: 20, lobes: 8, v0: 5, step: 0.22, w: 0.02, flat1: true }), d = T.add([add(J, [-0.35, 0.1, -0.08]), add(J, [0.1, 0.0, -0.16]), ...dr[0]].map(m), [0.17, 0.2, 0.18, 0.15], { rad: 12, lobes: 4, step: 0.2, w: 0.02, v0: 5 }); for (const p of dr.slice(1)) T.br(d, 0.62, p.map(m), [0.11, 0.1, 0.06], { rad: 8, step: 0.22, w: 0.04 }); for (const [t, p, r] of extra) T.br(v, t, p.map(m), r, { rad: 7, step: 0.22, w: 0.05 }); const vp = v.userData.path, e = vp[vp.length - 1]; N.push(T.geom(), cutEnd(e, norm(sub(e, vp[vp.length - 3])), 0.3, 'nerve')); };
  for (const s of [1, -1]) { // верхняя пара — открыта целиком
    spin(level(s > 0 ? 7.5 : 8.1, [1.62, 5.35, ZC], [3.05, 4.78, 0.1], s, true), [[5.6, 3.6, 1.35], [6.35, 2.35, 2.5], [6.7, 1.0, 3.3]], [[[4.7, 4.25, -0.75], [4.85, 4.1, -2.1]], [[4.6, 3.95, -3.3], [3.8, 3.2, -4.4], [2.7, 1.9, -4.95]], [[5.5, 3.9, -3.2], [6.3, 3.4, -4.4]]], [[0.24, [[5.0, 3.6, 2.4], [5.1, 3.2, 4.2], [4.7, 2.9, 5.8]], [0.075, 0.07, 0.05]], [0.27, [[5.3, 3.2, 2.4], [5.2, 2.8, 4.2], [4.75, 2.6, 5.9]], [0.06, 0.055, 0.045]], [0.05, [[3.6, 4.35, 0.95], [2.6, 4.45, 1.3], [1.5, 4.3, 1.45]], [0.07, 0.055, 0.04]]]);
    spin(level(2.6, [1.62, 0.35, ZC], [2.95, -0.2, 0.15], s, false), [[5.3, -1.6, 1.4], [5.9, -3.1, 2.2], [6.05, -4.5, 2.6]], [[[4.65, -1.05, -0.7], [4.85, -1.8, -1.9]], [[4.6, -2.8, -3.2], [3.95, -3.8, -4.3], [2.9, -5.0, -4.95]], [[5.5, -2.9, -3.0], [6.1, -4.0, -3.9]]], [[0.05, [[3.4, -0.6, 1.0], [2.6, -0.8, 1.45], [1.5, -1.2, 1.6]], [0.07, 0.055, 0.04]]]);
  }
  spin(level(-3.6, [1.55, -7.35, ZC], [2.95, -7.9, 0.15], -1, false), [[5.3, -9.2, 1.4], [5.9, -10.8, 2.0]], [[[4.8, -8.7, -0.7], [4.9, -9.4, -1.9]], [[4.5, -10.2, -3.0]]]);
  // конский хвост в нижнем окне
  const R = rng(5); for (let i = 0; i < 22; i++) { const post = i % 2, s = i % 4 < 2 ? 1 : -1, y = -1.2 - i * 0.2, k = (i / 22), [w, h] = cR(y), ph = s * (post ? mix(1.75, 2.9, k) : mix(1.35, 0.3, k)), rr = 0.86 - 0.42 * k * (R() * 0.6 + 0.6), at0 = (yy, q) => [Math.sin(ph) * mix(w + 0.1, 1.45 * rr, q) + 0.07 * noise(yy * 0.6, i, 1), yy, ZC + Math.cos(ph) * mix(h + 0.08, 1.12 * rr, q) + 0.07 * noise(yy * 0.6, i, 5)]; (post ? P : A).push(nerve([[s * w * 0.62, y, ZC + (post ? -0.72 : 0.76) * h], at0(y - 0.7, 0.1), at0(mix(y, -10.6, 0.4), 0.5), at0(-8.4, 0.9), at0(-9.7, 1), at0(-10.9 - 0.35 * R(), 1.02)], [0.07, 0.1, 0.105, 0.1], { rad: 9, lobes: 3, w: 0.05, step: 0.35 })); }
  put('spine.root-post', merge(P), { mat: 'nerve', ...NT, color: cp, flow: { ...IN, dir: -1 }, pin: [1.25, 7.0, -0.85] }); put('spine.root-ant', merge(A), { mat: 'nerve', ...NT, color: ca, flow: IN, pin: [1.3, 6.9, 0.45] });
  put('spine.ganglion', merge(G.map(([f, q]) => sculpt((x, y, z) => f(x, y, z) - 0.025 * noise(x * 4, y * 4, z * 4), { bounds: f.bounds, cell: 0.07, ao: { r: 0.4, k: 0.35 }, bump: (x, y, z) => { const [a] = worley(x * 5, y * 5, z * 5); return 0.02 * a; }, color: (x, y, z) => { const [a] = worley(x * 5, y * 5, z * 5); return mixC([1, 0.86, 0.74], [1, 1, 1], smooth(0.1, 0.45, a)); }, uv: (x, y, z) => { const p = f.param(x, y, z); return [p.u * UK, p.t * 1.6]; } }))), { mat: 'nerve', ...NT, color: cg, tb: 0.03, flow: { ...IN, dir: -1 }, pin: [3.05, 5.25, 0.2] });
  put('spine.nerve', merge(N), { mat: 'nerve', ...NT, color: '#F1CC66', flow: IN, pin: [5.0, 4.25, 0.85] });
  const fl = (id, pts) => ctx.flow({ id, pts: pts.map(toS), n: 7, speed: 2.4, size: 0.055, spread: 0.24, color: '#FFF6C8', shape: 'dot', glow: 1.6 });
  fl('spine.root-post', [[5.2, 4.3, 0.5], [3.05, 4.78, 0.1], [1.7, 5.4, -0.4], [1.2, 6.6, -0.8], [0.75, 7.4, -0.8]]); fl('spine.root-ant', [[0.7, 7.4, 0.45], [1.25, 6.6, 0.4], [1.75, 5.3, 0], [3.1, 4.35, 0.55], [4.6, 4.2, 0.5], [5.6, 3.6, 1.35], [6.35, 2.35, 2.5], [6.7, 1.0, 3.3]]);
}

function detailVessels(put, mx) {
  const art = { mat: 'artery', flow: { len: 7, speed: 0.6, width: 0.45, gain: 0.5 }, part: 'Артерии', partLat: 'Arteriae' }, ven = { mat: 'vein', flow: { len: 7, speed: 0.35, width: 0.5, color: '#7FB2F0', gain: 0.4 }, part: 'Вены', partLat: 'Venae' }, A = [], V = [];
  const on = (th, y, v0, off) => { const r = rho(th) - waist(y - v0) + off; return [Math.sin(th) * r, y, BZ + Math.cos(th) * r]; }, tb = (L, p, r, o) => L.push(tube(p, r, { radial: 12, step: 0.25, ...o }));
  const seg = (v0, s, a0) => {
    const m = p => (s > 0 ? p : [-p[0], p[1], p[2]]), rg = (y, off, a1 = 1.95) => Array.from({ length: 9 }, (_, i) => m(on(mix(a0, a1, i / 8), v0 + y + 0.1 * Math.sin(i * 1.1), v0, off)));
    const open = a0 > 0.05, pa = rg(-0.1, 0.3), pv = rg(0.72, 0.32); if (open) { pa.unshift(m([0.5, v0 - 0.1, 10.1]), m([0.62, v0 - 0.1, 9.55]), m([1.0, v0 - 0.1, 9.05])); pv.unshift(m([1.05, v0 + 0.75, 10.0]), m([1.15, v0 + 0.75, 9.5]), m([1.45, v0 + 0.75, 9.05])); }
    const PA = [...pa, m([4.62, v0 - 0.42, 1.5]), m([4.5, v0 - 0.75, 0.2]), m([4.45, v0 - 0.85, -1.2]), m([4.5, v0 - 0.9, -2.6]), m([3.9, v0 - 1.3, -3.7]), m([3.0, v0 - 1.5, -4.3])], PV = [...pv, m([4.75, v0 + 0.0, 1.5])];
    tb(A, PA, t => mix(0.26, 0.06, smooth(0.35, 1, t)), { open: true }); tb(V, PV, [0.3, 0.29, 0.26, 0.2], { open: true });
    for (const [L, Q, r, k] of [[A, PA, 0.26, 'art'], [V, PV, 0.3, 'vein']]) L.push(cutEnd(Q[0], norm(sub(Q[0], Q[1])), r, k));
    tb(A, [m([4.68, v0 - 0.3, 2.0]), m([4.3, v0 - 0.62, 1.3]), m([3.6, v0 - 0.95, 1.05]), m([2.7, v0 - 1.15, 0.95]), m([1.9, v0 - 1.05, 0.95])], [0.12, 0.12, 0.11, 0.1, 0.06]); // спинномозговая ветвь
    tb(V, [m([4.75, v0 + 0.05, 1.5]), m([3.8, v0 - 0.9, 1.45]), m([2.7, v0 - 0.85, 1.55]), m([1.55, v0 - 0.4, 1.38])], [0.18, 0.17, 0.16, 0.14]);
  };
  seg(V1, 1, 0.52); seg(V1, -1, 0.52); seg(V2, -1, 0.004);
  // внутреннее позвоночное венозное сплетение
  const col = (s, y0, y1) => { const p = []; for (let y = y1; y >= y0; y -= 0.7) p.push([s * (1.42 + 0.16 * Math.sin(y * 1.7 + s)), y, 1.33 + 0.06 * Math.sin(y * 2.3)]); tb(V, p, t => 0.13 + 0.035 * Math.sin(t * 40), { radial: 9, open: true }); V.push(cutEnd(p[0], [0, 1, 0], 0.13, 'vein'), cutEnd(p[p.length - 1], [0, -1, 0], 0.13, 'vein')); }; col(1, YP + 0.3, 5.3); col(-1, -10.2, 5.3);
  for (const v0 of [V1, V2]) for (const d of [0.35, -0.25]) tb(V, [[v0 === V2 ? 0.02 : 1.35, v0 + d, 1.4], [0.5, v0 + d * 0.4, 1.5], [-0.5, v0 + d * 0.4, 1.5], [-1.35, v0 + d, 1.4]], 0.1, { radial: 8 });
  // позвоночно-базилярная вена на срезе тела
  tb(V, [[0.02, V2, 1.5], [0.03, V2, 2.8], [0.03, V2 + 0.08, 4.4]], [0.21, 0.19, 0.13]); for (const [p, r] of [[[[0.03, V2 + 0.05, 3.9], [0.04, V2 + 0.7, 5.2], [0.02, V2 + 1.1, 6.5]], 0.1], [[[0.03, V2 + 0.05, 4.2], [0.04, V2 + 0.1, 5.6], [0.02, V2 - 0.2, 7.1]], 0.1], [[[0.03, V2, 3.6], [0.04, V2 - 0.7, 4.9], [0.02, V2 - 1.3, 6.0]], 0.09], [[[0.04, V2 + 0.42, 4.7], [0.03, V2 + 1.3, 5.0], [0.02, V2 + 1.8, 5.5]], 0.06], [[[0.04, V2 - 0.5, 4.5], [0.03, V2 - 1.5, 4.5], [0.02, V2 - 1.9, 4.9]], 0.06]]) tb(V, p, [r, r * 0.8, r * 0.4], { radial: 8 });
  // спинальные артерии, большая корешковая артерия с характерной «шпилькой»
  const ys = Array.from({ length: 22 }, (_, i) => 8.1 - i * 0.75).filter(y => y > -7.6); tb(A, ys.map((y, i) => [0.035 * Math.sin(i * 2.1), i ? y : cutY(0, ZC + 0.86) - 0.03, ZC + cR(y)[1] + 0.035]), t => mix(0.085, 0.05, t), { radial: 8 }); for (const s of [1, -1]) tb(A, ys.map((y, i) => [s * (cR(y)[0] * 0.56 + 0.03 * Math.sin(i * 1.9)), i ? y : cutY(s * 0.6, ZC - 0.75) - 0.03, ZC - cR(y)[1] * 0.86 - 0.04]), 0.045, { radial: 7 });
  const ra = [[5.05, 4.35, 2.35], [4.4, 4.62, 1.75], [3.5, 4.55, 1.05], [2.4, 4.75, 0.7], [1.66, 5.4, 0.52], [1.25, 6.15, 0.7], [0.78, 6.95, 0.84], [0.32, 7.4, 0.86], [0.08, 7.2, 0.78], [0.0, 6.6, 0.72]]; tb(A, ra, [0.12, 0.11, 0.1, 0.09, 0.08], { radial: 9, step: 0.16, open: true }); A.push(cutEnd(ra[0], norm(sub(ra[0], ra[1])), 0.12, 'art'));
  put('spine.vessels', merge(A), { ...art, pin: [3.95, 1.75, 8.0] }); put('spine.vessels', merge(V), { ...ven, pin: [4.0, 2.55, 7.95] });
}
