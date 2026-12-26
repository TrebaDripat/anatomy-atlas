// Мочевая система, эндокринные железы, лимфатическая система; разрез «Почка и нефрон».
import { tucked } from './tuck.js';
import { THREE, clamp, mix, smooth, add, sub, mul, dot, cross, len, norm, lerp3, dist, rng, noise, fbm, worley, spline, pathLength, frames, smin, smax, ellipsoid, capsule, sweep, union, project, hex, mixC, sculpt, tube, merge, mirrorGeom, split, morph } from './kernel.js';
import { PATHS, ORGANS, bodySDF, thoraxSDF, breathe } from './landmarks.js';

const PI = Math.PI, TAU = PI * 2;
const LINK = { bead: 0.9, rings: 3, radial: 5, open: true, tone: 1.18 };
/** Дольчатость: 0 в борозде, 1 на выпуклости дольки, без изломов. */
const lobes = (n, w) => 1 - Math.exp(-n * n / (w * w));
const LYMPH_FLOW = { len: 9, speed: 0.11, width: 0.35, color: '#CFFFD8', gain: 0.5 };

/** Бобовидное тело: дуга радиуса Rc с раствором ±th, эллиптическое сечение. Оси: a — латерально, b — вверх, t — вперёд. */
const bean = ({ x0, Rc, th, r, ru, rl, z, zq = 0.1 }) => { const cx = x0 - Rc; return (a, b, t) => {
  const dx = a - cx, g = clamp(Math.atan2(b, dx), -th, th), q = g / th, R = r + (q > 0 ? ru : rl) * q * q, Z = z * (1 - zq * q * q), e1 = dx - Rc * Math.cos(g), e2 = b - Rc * Math.sin(g), p2 = e1 * e1 + e2 * e2, t2 = t * t;
  const k0 = Math.sqrt(p2 / (R * R) + t2 / (Z * Z)), k1 = Math.sqrt(p2 / R ** 4 + t2 / Z ** 4); return k1 < 1e-9 ? -Z : k0 * (k0 - 1) / k1;
}; };

/** Лимфатический сосуд с чёткообразными клапанными перехватами (лимфангионы). */
const beaded = (pts, r, o = {}) => { const p = o.raw ? pts : spline(pts, Math.max(8, pts.length * 5)), L = pathLength(p), n = Math.max(1, Math.round(L / (o.bead || 1.1))), q = o.rings || 4, tn = o.tone || 1; return tube(p, t => { const k = Math.abs(Math.sin(t * n * PI)); return r * (0.6 + 0.52 * k ** 0.7) * (o.taper ? o.taper(t) : 1); }, { seg: n * q, radial: o.radial || 6, open: o.open, color: t => { const k = Math.abs(Math.sin(t * n * PI)); return [(0.8 + 0.2 * k) * tn, (0.86 + 0.14 * k) * tn, (0.8 + 0.2 * k) * tn]; } }); };

/** Заготовки бобовидных узлов единичной полудлины с воротами (−X). */
function nodeLibrary() {
  const w = hex('#FFFFFF'), h = hex('#F0C6A8');
  return [[0.62, 0.55, 0.1], [0.74, 0.6, -0.12], [0.54, 0.5, 0.2]].map(([a, c, k], i) => { const e = ellipsoid([0, 0, 0], [a, 1, c]), hil = ellipsoid([-a * 1.02, k, 0], [0.34, 0.36, 0.26]);
    return sculpt((x, y, z) => smax(e(x + 0.22 * y * y, y, z), -hil(x + 0.22 * y * y, y, z), 0.28) - 0.04 * noise(x * 2.2 + i * 9, y * 2.2, z * 2.2), { bounds: [-1.1, -1.05, -0.7, 0.9, 1.05, 0.7], cell: 0.25, ao: { r: 0.7, k: 0.75 }, color: (x, y, z) => mixC(w, h, smooth(0.2, -0.12, hil(x + 0.22 * y * y, y, z))) }); });
}
/** Поставить узел: центр p, длинная ось axis, ворота к точке to, полудлина s. */
function putNode(lib, p, axis, to, s, k = 0, tone = 1) {
  const Y = norm(axis); let X = sub(p, to); X = sub(X, mul(Y, dot(X, Y))); X = len(X) < 1e-3 ? cross(Y, [0.3, 0.2, 0.9]) : X; X = norm(X); const Z = cross(X, Y), g = lib[k % lib.length].clone();
  g.applyMatrix4(new THREE.Matrix4().set(X[0] * s, Y[0] * s, Z[0] * s, p[0], X[1] * s, Y[1] * s, Z[1] * s, p[1], X[2] * s, Y[2] * s, Z[2] * s, p[2], 0, 0, 0, 1));
  const c = g.attributes.color; for (let i = 0; i < c.array.length; i++) c.array[i] = Math.min(1, c.array[i] * tone); return g;
}
/** Точку, вышедшую к коже, возвращает на глубину m. */
const inset = (p, m = 0.6) => (bodySDF(...p) > -m ? project(bodySDF, p, -m) : p);
/** Группа узлов в точках pts (полудлины size) с приносящими/выносящими связями между соседями; возвращает {geoms, pts}. */
function nodeChain(lib, given, { size = [0.32, 0.55], seed = 1, m = 0.6, link = 0.08, twin = true } = {}) {
  const R = rng(seed), pts = given.map(p => inset(p, m)), last = pts.length - 1;
  const out = pts.map((p, i) => { const T = last ? norm(sub(pts[Math.min(last, i + 1)], pts[Math.max(0, i - 1)])) : [0.2, 1, 0.1], ax = norm(add(T, [(R() - 0.5) * 0.9, (R() - 0.5) * 0.5, (R() - 0.5) * 0.9])); return putNode(lib, p, ax, add(p, [-1, 0.2, 0.35]), mix(size[0], size[1], R() ** 1.2), i + seed, 0.86 + 0.14 * R()); });
  for (let i = 1; i <= last; i++) for (let k = 0; k < (twin && i % 2 ? 2 : 1); k++) { const a = pts[i - 1], b = pts[i], l = dist(a, b), bow = [(R() - 0.5) * l * 0.3, 0, (k ? 1 : -1) * l * (0.08 + 0.1 * R())]; out.push(beaded([a, inset(add(lerp3(a, b, 0.5), bow), 0.42), b], link, LINK)); }
  return { geoms: out, pts };
}

// ═════════════════════════ ОБЩИЙ ОРГАНИЗМ ═════════════════════════
/** Почка в теле: местные оси по ORGANS, SDF, цвет. */
function bodyKidney(O, seed) {
  const V = norm(sub(O.upper, O.lower)); let H = sub(O.hilum, O.c); H = norm(sub(H, mul(V, dot(H, V)))); const U = mul(H, -1), s = Math.sign(O.c[0]); let W = cross(U, V); if (W[2] < 0) W = mul(W, -1);
  const B = bean({ x0: 0.24, Rc: 8.2, th: 0.45, r: 2.46, ru: -0.18, rl: -0.36, z: 1.86, zq: 0.08 }), hil = ellipsoid([-2.45, -0.1, 0.3], [1.3, 1.45, 0.6]), hump = ellipsoid([1.55, 0.3, -0.1], [1.4, 2.5, 1.2]), L = s > 0;
  const loc = (x, y, z) => { x -= O.c[0]; y -= O.c[1]; z -= O.c[2]; return [x * U[0] + y * U[1] + z * U[2], x * V[0] + y * V[1] + z * V[2], x * W[0] + y * W[1] + z * W[2]]; };
  const base = (a, b, t) => { let d = B(a, b, t * (1 + 0.06 * Math.sign(t))); if (L && d < 2) d = smin(d, hump(a, b, t), 1.2); return smax(d, -hil(a, b, t), 0.62); };
  const lob = (a, b, t) => { const [p, q] = worley(a * 0.5 + seed, b * 0.46, t * 0.5); return smooth(0.26, 0, q - p); };
  const f = (x, y, z) => { const [a, b, t] = loc(x, y, z), d = base(a, b, t); return Math.abs(d) > 0.5 ? d : d + 0.022 * lob(a, b, t) - 0.05 * noise(a * 0.8 + seed, b * 0.8, t * 0.8); };
  const at = (a, b, t) => add(O.c, add(add(mul(U, a), mul(V, b)), mul(W, t)));
  return { f, loc, at, hil, lob, U, V, W };
}
const absColor = (list) => list.map(hex);

export async function build(ctx0) {
  const ctx = tucked(ctx0);
  const O = ORGANS;
  // ───────── почки
  await ctx.step('Почки и надпочечники');
  const [cK, cK2, cKd, cFat, cVn] = absColor(['#A0564A', '#86423A', '#6A302E', '#DDC08A', '#74404E']), Ks = {};
  for (const [side, Q, id, seed] of [['L', O.kidneyL, 'kidney-l', 3], ['R', O.kidneyR, 'kidney-r', 11]]) {
    const K = Ks[side] = bodyKidney(Q, seed), c = Q.c;
    const g = sculpt(K.f, { bounds: [c[0] - 4.3, c[1] - 6.4, c[2] - 3, c[0] + 4.3, c[1] + 6.4, c[2] + 3], cell: 0.21, ao: { r: 1.4, k: 0.6 }, morph: breathe, color: (x, y, z) => {
      const [a, b, t] = K.loc(x, y, z), h = K.hil(a, b, t), n = 0.5 + 0.5 * fbm(a * 0.7, b * 0.7, t * 0.7 + seed, 3); let q = mixC(cK2, cK, smooth(0.2, 0.75, n)); q = mixC(q, cKd, 0.28 * K.lob(a, b, t));
      const st = smooth(0.07, 0.0, Math.abs(noise(a * 1.5 + 4, b * 1.5, t * 1.5))) * smooth(0.45, 0.6, n); q = mixC(q, cVn, 0.4 * st);
      return mixC(q, mul(cFat, 0.85 + 0.15 * noise(a * 4, b * 4, t * 4)), smooth(0.12, -0.22, h));
    } });
    ctx.add(id, g, { mat: 'kidney', color: '#FFFFFF', cc: 0.4, rough: 0.34, ta: 0.24, tb: 0.05, pin: project(K.f, K.at(1.6, 1.4, 2.2)), anim: { wave: 'breath', morph: true } });
  }
  // ───────── надпочечники: уплощённые, 0.5 см толщиной; правый — пирамидка между печенью, НПВ и полюсом почки, левый — полулуние по медиальному краю полюса до ворот
  const [cA, cA2, cA3] = absColor(['#E0B56C', '#CC9A54', '#96683A']);
  const adrenal = (side, seed) => {
    const K = Ks[side], on = (a, b, t, off) => project(K.f, K.at(a, b, t), off), gradN = p => { const e = 0.1, f = K.f; return norm([f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)]); };
    let parts, lim = null;
    if (side === 'L') { // тело-полулуние с продольным гребнем и двумя уплощёнными ножками, охватывающими край полюса
      const P = [on(0.1, 6, 0.7, 0.24), on(-0.9, 5.9, 1.0, 0.36), on(-2.0, 5.1, 1.15, 0.42), on(-2.75, 3.9, 1.25, 0.42), on(-2.95, 2.7, 1.35, 0.36), on(-2.7, 1.75, 1.45, 0.24)], N = P.map(gradN);
      parts = [sweep(P, [[0.3, 0.14], [0.66, 0.22], [0.86, 0.25], [0.82, 0.25], [0.6, 0.22], [0.26, 0.14]], { n: N, seg: 26 }), sweep(P.slice(1, 5).map((p, i) => add(p, mul(N[i + 1], 0.2))), [0.1, 0.2, 0.2, 0.1], { seg: 14 })];
    } else { // уплощённая пирамидка: широкая передняя грань с пологим гребнем, короткие медиальная и задняя ножки
      const top = K.at(-1.7, 7.0, 0.85), F = on(-1.15, 5.15, 1.7, 0.26), M = on(-2.4, 4.9, 0.9, 0.24), Bk = on(-1.3, 5.6, -0.4, 0.2), n0 = gradN(F);
      const leaf = (p, w, th, k) => sweep([top, add(lerp3(top, p, 0.5), mul(gradN(p), k)), p], [[0.12, 0.1], [w * 0.62, th], [w, 0.2]], { n: norm(add(gradN(p), mul(n0, 0.4))), seg: 16 });
      parts = [leaf(F, 1.3, 0.3, 0.12), leaf(M, 0.7, 0.24, 0.1), leaf(Bk, 0.7, 0.2, 0.05), sweep([top, add(lerp3(top, F, 0.45), mul(n0, 0.3)), add(F, mul(n0, 0.0))], [0.08, 0.16, 0.06], { seg: 10 })];
      lim = (x, y, z) => -5.0 + 0.32 * smooth(-5.2, -2.6, z) - 2.5 * smooth(118.3, 116.4, y) - x; // правая доля печени лежит латеральнее
    }
    const core = union(side === 'L' ? 0.5 : 0.8, ...parts), und = (x, y, z) => noise(x * 1.25 + seed, y * 1.0, z * 1.25), fur = (x, y, z) => lobes(noise(x * 1.5 + seed + 0.3 * und(x, y, z), y * 0.75, z * 1.5), 0.16);
    const f = (x, y, z) => { const d = core(x, y, z); if (d > 0.6) return d; let q = smax(d - 0.05 * und(x, y, z) + 0.035 * (1 - fur(x, y, z)), 0.05 - K.f(x, y, z), 0.24); if (lim) q = smax(q, lim(x, y, z), 0.2); return q; };
    const all = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const p of parts) for (let i = 0; i < 3; i++) { all[i] = Math.min(all[i], p.bounds[i]); all[i + 3] = Math.max(all[i + 3], p.bounds[i + 3]); }
    const g = sculpt(f, { bounds: all, cell: 0.12, ao: { r: 0.8, k: 0.5 }, aoTint: [1, 1.12, 1.25], aoSdf: (x, y, z) => Math.min(f(x, y, z), K.f(x, y, z)), cavity: 0.12, morph: breathe, bump: (x, y, z) => 0.012 * noise(x * 3.6, y * 3.0, z * 3.6), color: (x, y, z) => mixC(mixC(cA, cA2, 0.5 + 0.6 * noise(x * 1.3, y * 1.3, z * 1.3)), cA3, 0.4 * (1 - fur(x, y, z))) });
    const pin = side === 'L' ? project(f, on(-2.4, 4.6, 1.6, 0.9)) : project(f, add(on(-1.0, 5.6, 1.9, 0.9), [0, 0.5, 0.4])); ctx.add('adrenal', g, { side, mat: 'gland', color: '#FFFFFF', tex: 'organ', ts: 0.6, ta: 0.3, tb: 0.05, cc: 0.25, rough: 0.42, cap: '#8A4A28', pin, anim: { wave: 'breath', morph: true } });
  };
  adrenal('L', 5); adrenal('R', 9);

  // ───────── мочеточники: чашечки → сплющенная лоханка → трубка с тремя сужениями (прилоханочное, у подвздошных сосудов, пристеночное); ложатся на переднюю поверхность большой поясничной мышцы, перекидываются через подвздошные сосуды
  await ctx.step('Мочеточники и пузырь');
  const [cU, cU2] = absColor(['#E8C8AA', '#CFA08A']);
  for (const side of ['L', 'R']) {
    const K = Ks[side], s = side === 'L' ? 1 : -1, y0 = side === 'L' ? 0 : -1.7, path = [[4.45, 111.3 + y0, -2.1 - y0 * 0.42], [3.75, 108.2 + y0 * 0.6, -0.72], [3.55, 104.8, -0.55], [3.45, 101.8, -0.35], [3.75, 99.2, 0.3], [4.75, 97.0, -0.7], [5.25, 95.0, -2.6], [4.7, 93.0, -3.3], [3.3, 91.4, -1.7], [2.05, 90.75, 0.1]].map(p => [p[0] * s, p[1], p[2]]);
    const at = K.at, exit = path[0], turn = add(at(-2.95, -0.65, 0.1), [0.25 * s, 0, 0.25]), P = [at(-1.1, 0.15, 0.05), at(-2.2, 0.0, 0.1), turn, add(lerp3(turn, exit, 0.6), mul(K.U, -0.1)), exit, lerp3(path[0], path[1], 0.16)];
    const body = sweep(P, [[1.05, 0.34], [1.08, 0.42], [0.68, 0.4], [0.38, 0.3], [0.21, 0.21], [0.12, 0.12]], { n: K.W, seg: 30 }), cal = [[1.25, 0.12], [0.15, 0.1], [-1.1, 0.05]].map(([b, t]) => sweep([at(-1.9, b * 0.25, 0.08), at(-1.0, b, t)], [[0.34, 0.26], [0.3, 0.24], [0.42, 0.34]], { n: K.W, seg: 6 }));
    const f = union(0.35, body, ...cal), c = lerp3(P[0], P[4], 0.55);
    const pel = sculpt(f, { bounds: [c[0] - 2.3, c[1] - 2.6, c[2] - 1.7, c[0] + 2.3, c[1] + 2.6, c[2] + 1.7], cell: 0.13, ao: { r: 0.8, k: 0.55 }, aoSdf: (x, y, z) => Math.min(f(x, y, z), K.f(x, y, z)), morph: breathe, color: (x, y, z) => mixC(cU, cU2, 0.35 + 0.4 * noise(x * 1.6, y * 1.6, z * 1.6)) });
    const up = [lerp3(P[3], exit, 0.7), exit, ...path.slice(1)], prof = t => { const pin = (c0, w, k) => 1 - k * Math.exp(-(((t - c0) / w) ** 2)); return 0.235 * pin(0.05, 0.035, 0.22) * pin(0.56, 0.05, 0.32) * pin(0.985, 0.05, 0.42) * (0.8 + 0.2 * smooth(0, 0.03, t)) * (1 + 0.08 * Math.sin(t * 34) * smooth(0.05, 0.12, t)); };
    const t = tube(up, prof, { seg: 104, radial: 10, wobble: 0.1, color: (q, p) => mixC(cU, cU2, 0.3 + 0.35 * noise(p[0] * 1.5, p[1] * 1.1, p[2] * 1.5)) }); morph(t, breathe);
    ctx.add('ureter', merge([pel, t]), { side, mat: 'organ', color: '#FFFFFF', cc: 0.4, ta: 0.35, tb: 0.12, cap: '#B5705E', pin: add(path[2], [0, 0, 0.24]), flow: { len: 7, speed: 0.16, width: 0.32, color: '#FFD978', gain: 0.35 }, anim: { wave: 'breath', morph: true } });
  }
  // ───────── мочевой пузырь: верхушка вперёд-вверх к симфизу, дно назад-вниз, шейка; гладкая брюшина сверху, ниже — продольные пучки детрузора
  {
    const core = union(1.4, ellipsoid([0, 91.35, 1.6], [3.1, 2.05, 2.45], [-10, 0, 0]), ellipsoid([0, 90.7, 0.25], [2.5, 1.5, 1.5]), capsule([0, 91.7, 2.4], [0, 92.75, 4.0], 1.5, 0.55), capsule([0, 90.3, 1.6], [0, 88.45, 1.8], 1.35, 0.46)), ax = norm(sub([0, 92.9, 3.6], [0, 88.6, 1.5])), e1 = [1, 0, 0], e2 = cross(ax, e1);
    const urach = tube([[0, 92.4, 3.6], [0, 93.3, 4.55], [0, 94.4, 5.35], [0, 95.7, 5.95]], [0.42, 0.2, 0.12, 0.08], { seg: 16, radial: 8, wobble: 0.12, color: t => mixC(hex('#D9AC9A'), hex('#EAD6BE'), smooth(0.1, 0.5, t)) });
    const loc = (x, y, z) => { const p = [x, y - 90.8, z - 1.8]; return [dot(p, e1), dot(p, ax), dot(p, e2)]; }, top = (x, y, z) => smooth(-0.35, 0.35, y - 91.75 - 0.32 * (z - 1.6) + 0.12 * noise(x * 0.9, z * 0.9, 3)); // 1 — под брюшиной
    const bund = (x, y, z) => { const [a, h, b] = loc(x, y, z), w = 0.35 * noise(a * 0.6, h * 0.5, b * 0.6); return lobes(noise(a * 1.55 + w + 3, h * 0.2, b * 1.55 + w), 0.2); }, f = (x, y, z) => { const d = core(x, y, z); return Math.abs(d) > 0.5 ? d : d - 0.055 * (bund(x, y, z) - 0.5) * (1 - 0.85 * top(x, y, z)) * smooth(88.3, 89.3, y); }, [c1, c2, c3] = absColor(['#CF8D80', '#A9625B', '#DDB0A2']);
    ctx.add('bladder', merge([sculpt(f, { bounds: [-3.6, 87.6, -1.8, 3.6, 94.0, 5.0], cell: 0.18, ao: { r: 1, k: 0.4 }, color: (x, y, z) => mixC(mixC(c2, c1, 0.25 + 0.75 * bund(x, y, z)), c3, 0.9 * top(x, y, z)) }), urach]), { mat: 'organ', color: '#FFFFFF', tex: 'fiber', uv: false, ts: 0.3, ta: 0.22, tb: 0.1, cc: 0.4, rough: 0.34, cap: '#B4685E', pin: [1.3, 92.3, 3.6] });
    const uf = union(0.45, sweep([[0, 89.0, 1.75], [0, 87.6, 1.85], [0, 86.4, 2.1], [0, 85.2, 2.5]], [0.56, 0.36, 0.32, 0.27], { seg: 12 }), ellipsoid([0, 86.5, 2.08], [0.56, 0.95, 0.5], [-12, 0, 0])), sph = y => smooth(1.25, 0.35, Math.abs(y - 86.5)), fib = (x, y, z) => 0.006 * sph(y) * Math.sin(y * 17 + 2.2 * noise(x * 1.6, y * 0.8, z * 1.6)) + 0.012 * (1 - sph(y)) * noise(Math.atan2(x, z - 2) * 4, y * 0.6, 3);
    ctx.add('urethra', sculpt((x, y, z) => uf(x, y, z) - fib(x, y, z), { bounds: [-0.9, 84.8, 1, 0.9, 88.75, 3.1], cell: 0.1, ao: { r: 0.7, k: 0.45 }, color: (x, y, z) => mixC(hex('#D09385'), hex('#A9574E'), sph(y) * (0.78 + 0.16 * Math.sin(y * 17 + 2.2 * noise(x * 1.6, y * 0.8, z * 1.6)))) }), { mat: 'organ', color: '#FFFFFF', ta: 0.3, tb: 0.1, cap: '#C98078', pin: [0, 86.3, 2.6] });
  }

  // ───────── щитовидная железа и паращитовидные
  await ctx.step('Щитовидная железа и тимус');
  {
    const airway = union(0.2, sweep([[0, 144, 1.2], [0, 146.0, 1.8], [0, 148.4, 2.7]], 1.02, { seg: 8 }), sweep([[0, 148.5, 2.75], [0, 149.7, 2.9], [0, 150.4, 3.0]], [[1.2, 1.18], [1.28, 1.2], [1.3, 1.16]], { n: [0, 0, 1], seg: 6 }), sweep([[0, 150.2, 2.7], [0, 151.2, 2.9], [0, 152.2, 2.9]], [[1.25, 1.2], [1.5, 1.35], [1.55, 1.3]], { n: [0, 0, 1], seg: 6 })), car = sweep(PATHS.carotidL, 0.5, { seg: 14 });
    const lobe = (s, k) => sweep([[1.72 * s, 151.7 * 1 + k, 2.0], [1.95 * s, 150.5 + k * 0.6, 2.35], [2.12 * s, 149.0, 2.45], [2.02 * s, 147.7, 2.5], [1.8 * s, 147.0 - k * 0.4, 2.42]], [[0.3, 0.28], [0.58, 0.64], [0.88, 0.98], [0.93, 1.02], [0.72, 0.78]], { n: [0.45 * s, 0, 0.9], seg: 22 });
    const gl = union(0.6, lobe(1, 0.15), lobe(-1, -0.1), sweep([[-1.5, 147.8, 3.15], [-0.7, 147.75, 3.72], [0, 147.8, 3.84], [0.7, 147.75, 3.72], [1.5, 147.8, 3.15]], [[0.85, 0.38], [0.7, 0.3], [0.62, 0.26], [0.7, 0.3], [0.85, 0.38]], { n: [0, 0, 1], seg: 18 }), sweep([[0.42, 148.1, 3.88], [0.52, 149.2, 4.16], [0.45, 150.2, 4.4], [0.36, 150.9, 4.5]], [[0.42, 0.22], [0.27, 0.18], [0.2, 0.15], [0.13, 0.12]], { n: [0, 0, 1], seg: 14 }));
    const lb = (x, y, z) => lobes(noise(x * 1.15 + 0.4 * noise(x * 2, y * 2, z * 2), y * 0.95, z * 1.15), 0.16);
    const f = (x, y, z) => { let d = gl(x, y, z); if (d > 0.6 || d < -0.5) return d; d = smax(d - 0.032 * lb(x, y, z) + 0.016, 0.05 - airway(x, y, z), 0.12); return smax(d, 0.06 - car(Math.abs(x), y, z), 0.15); }, [t1, t2, t3] = absColor(['#B0604F', '#96493E', '#75382F']);
    const g = sculpt(f, { bounds: [-3.2, 145.9, 1, 3.2, 152.3, 4.9], cell: 0.135, ao: { r: 0.9, k: 0.55 }, aoSdf: (x, y, z) => Math.min(f(x, y, z), airway(x, y, z)), cavity: 0.12, bump: (x, y, z) => 0.008 * noise(x * 4.4, y * 4.2, z * 4.4), color: (x, y, z) => { const e = lb(x, y, z), w = Math.abs(noise(x * 3.6, y * 3.4, z * 3.6)), v = smooth(0.06, 0.01, Math.abs(noise(x * 1.7 + 9, y * 1.7, z * 1.7))); return mixC(mixC(t3, mixC(t2, t1, clamp(0.3 + 1.4 * w)), 0.45 + 0.55 * e), t3, 0.4 * v); } });
    ctx.add('thyroid', g, { mat: 'thyroid', color: '#FFFFFF', tex: 'organ', ts: 0.6, ta: 0.25, tb: 0.05, cc: 0.3, rough: 0.38, pin: project(f, [2.3, 149, 3.6]) });
    const [y1, y2] = absColor(['#DDB87C', '#B98C54']);
    for (const [s, h, nm, la] of [[1, 1, 'верхняя левая', 'superior sinistra'], [-1, 1, 'верхняя правая', 'superior dextra'], [1, 0, 'нижняя левая', 'inferior sinistra'], [-1, 0, 'нижняя правая', 'inferior dextra']]) { // лежат на задней поверхности долей
      const p0 = project(f, [s * (h ? 1.95 : 1.8), (h ? 149.75 : 147.35) + s * 0.12, 1.2], 0.1), e = ellipsoid(p0, h ? [0.24, 0.34, 0.15] : [0.26, 0.31, 0.17], [12, s * 24, s * (h ? 18 : -26)]), pf = (x, y, z) => smax(e(x, y, z) - 0.02 * noise(x * 6, y * 6, z * 6), 0.012 - f(x, y, z), 0.05);
      ctx.add('parathyroid', sculpt(pf, { bounds: [p0[0] - 0.42, p0[1] - 0.45, p0[2] - 0.4, p0[0] + 0.42, p0[1] + 0.45, p0[2] + 0.4], cell: 0.07, ao: { r: 0.3, k: 0.4 }, color: (x, y, z) => mixC(y1, y2, 0.5 + 0.5 * noise(x * 5, y * 5, z * 5)) }), { part: nm, partLat: 'Glandula parathyroidea ' + la, mat: 'gland', color: '#FFFFFF', tex: 'organ', ts: 0.8, ta: 0.25, tb: 0.1, cc: 0.5, pin: project(pf, add(p0, [0, 0, -0.4])) });
    }
  }
  // ───────── тимус: две асимметричные уплощённые доли, спаянные по средней линии; рога уходят на шею, задняя поверхность лежит на аорте и перикарде, передняя — на грудине
  {
    const n = [0, 0.32, 0.95], lobeL = sweep([[0.7, 143.1, 3.45], [0.74, 142.0, 3.6], [0.92, 140.4, 3.76], [1.1, 138.4, 4.18], [1.18, 136.3, 4.82], [1.02, 134.5, 5.75]], [[0.26, 0.18], [0.5, 0.32], [1.0, 0.55], [1.5, 0.68], [1.6, 0.62], [0.95, 0.4]], { n, seg: 26 }), lobeR = sweep([[-0.78, 142.4, 3.5], [-0.74, 141.3, 3.66], [-0.84, 139.9, 3.82], [-0.94, 138.1, 4.22], [-0.9, 136.4, 4.75], [-0.66, 135.0, 5.45]], [[0.24, 0.17], [0.48, 0.32], [0.94, 0.55], [1.35, 0.66], [1.3, 0.58], [0.74, 0.36]], { n, seg: 26 });
    const cell = (x, y, z) => { const j = 0.22 * noise(x * 1.1, y * 1.1, z * 1.1), [p, q] = worley(x * 1.25 + j, y * 1.05 + j, z * 0.8 + 5); return q - p; }, und = (x, y, z) => noise(x * 0.75, y * 0.75, z * 0.6 + 2);
    const f = (x, y, z) => { const a = lobeL(x, y, z), b = lobeR(x, y, z), g = Math.abs(a - b + 0.16 * noise(x, y * 0.7, z)), d = smax(Math.min(a, b), 0.03 - g * 0.8, 0.08); if (Math.abs(d) > 0.6) return d; return smax(d - 0.15 * und(x, y, z) + 0.045 * smooth(0.22, 0, cell(x, y, z)), thoraxSDF(x, y, z) + 0.12 - 3 * smooth(140, 143, y), 0.2); }, [c1, c2, c3] = absColor(['#D49C8C', '#C08376', '#E3C39C']);
    ctx.add('thymus', sculpt(f, { bounds: [-2.6, 133.3, 2.6, 3.0, 143.7, 6.7], cell: 0.16, ao: { r: 0.9, k: 0.5 }, cavity: 0.1, morph: breathe, bump: (x, y, z) => { const [p, q] = worley(x * 3.1, y * 2.9, z * 2.6); return 0.012 * smooth(0, 0.3, q - p); }, color: (x, y, z) => mixC(c3, mixC(c1, c2, 0.5 + 0.6 * noise(x * 0.9, y * 0.9, z * 0.9)), 0.25 + 0.75 * smooth(0.02, 0.24, cell(x, y, z))) }), { mat: 'gland', color: '#FFFFFF', tex: 'organ', ts: 0.5, ta: 0.25, tb: 0.05, cc: 0.35, rough: 0.4, cap: '#B56E5C', pin: project(f, [1.4, 137.0, 6.4]), anim: { wave: 'breath', morph: true } });
  }

  // ───────── лимфоузлы
  await ctx.step('Лимфатические узлы');
  const lib = nodeLibrary(), G = {}, end = c => c.pts[c.pts.length - 1];
  const both = (id, geoms, o) => { const g = merge(geoms); ctx.add(id, g, { side: 'L', mat: 'lymph', flow: LYMPH_FLOW, ...o }); ctx.add(id, mirrorGeom(g), { side: 'R', mat: 'lymph', flow: LYMPH_FLOW, ...o, pin: [-o.pin[0], o.pin[1], o.pin[2]] }); };
  { // шейные: глубокая цепь позади-латеральнее внутренней яремной вены под грудино-ключично-сосцевидной мышцей, добавочная — в заднем треугольнике, надключичные; поднижнечелюстные под краем челюсти, подбородочный, околоушные, сосцевидный, затылочный
    const deep = nodeChain(lib, [[4.15, 154.1, -1.65], [4.3, 152.7, -1.0], [4.42, 151.2, -0.6], [4.48, 149.8, -0.38], [4.55, 148.3, -0.25], [4.45, 146.8, -0.1], [3.85, 145.3, -0.05]], { size: [0.42, 0.66], seed: 21, twin: false }), acc = nodeChain(lib, [[5.35, 153.4, -2.1], [5.7, 150.7, -1.7], [6.15, 148.1, -1.35]], { size: [0.36, 0.5], seed: 33 }), scl = nodeChain(lib, [[6.5, 146.4, -0.6], [5.6, 145.9, -0.4], [4.75, 145.5, -0.35]], { size: [0.36, 0.54], seed: 41 });
    const smd = nodeChain(lib, [[3.45, 153.0, 3.1], [3.0, 152.6, 4.0], [2.3, 152.2, 4.9]], { size: [0.36, 0.52], seed: 52, m: 0.6 }), smt = nodeChain(lib, [[0.75, 152.0, 5.8]], { size: [0.36, 0.38], seed: 7, m: 0.6 }), par = nodeChain(lib, [[6.3, 160.7, 0.5], [6.1, 158.4, 0.2]], { size: [0.32, 0.42], seed: 9, m: 0.42 }), mas = nodeChain(lib, [[5.8, 158.6, -3.6]], { size: [0.36, 0.38], seed: 13, m: 0.5 }), occ = nodeChain(lib, [[3.3, 159.4, -7.7]], { size: [0.36, 0.38], seed: 17, m: 0.55 });
    const l = (a, b, m) => beaded([a, inset(add(lerp3(a, b, 0.5), m || [0.2, 0, 0]), 0.42), b], 0.08, LINK);
    both('ln-cervical', [deep, acc, scl, smd, smt, par, mas, occ].flatMap(c => c.geoms).concat([l(end(par), deep.pts[0], [0.7, 0, -0.5]), l(end(mas), acc.pts[0], [0.2, 0, 0]), l(occ.pts[0], acc.pts[0], [0.9, 0, -0.5]), l(smd.pts[0], deep.pts[1], [0.55, 0, 0]), l(smt.pts[0], end(smd), [0, -0.1, 0.1]), l(end(acc), scl.pts[0]), l(end(scl), end(deep), [0, 0, 0.2])]), { pin: add(deep.pts[2], [0.4, 0, 0.35]) });
    G.cervEnd = end(deep);
  }
  { // подмышечные: латеральные (вдоль подмышечной вены), грудные под краем малой грудной, подлопаточные, центральные в клетчатке ямки, верхушечные
    const lat = nodeChain(lib, [[15.9, 134.3, 0.5], [15.0, 136.2, 1.2]], { size: [0.5, 0.66], seed: 61 }), cen = nodeChain(lib, [[14.85, 135.0, -1.2], [14.35, 136.5, -0.5], [13.9, 137.9, 0.5]], { size: [0.62, 0.86], seed: 67, twin: false }), pec = nodeChain(lib, [[15.0, 131.4, 1.5], [14.4, 133.4, 2.2], [13.9, 135.6, 2.2]], { size: [0.42, 0.6], seed: 71 }), sbs = nodeChain(lib, [[15.3, 132.3, -3.2], [15.0, 134.0, -3.0]], { size: [0.44, 0.6], seed: 77 }), api = nodeChain(lib, [[12.9, 139.6, 0.3], [12.4, 141.3, 1.3], [10.5, 142.9, 1.9]], { size: [0.42, 0.6], seed: 83 });
    const l = (a, b, m = [0.2, -0.2, 0.2], r = 0.095) => beaded([a, add(lerp3(a, b, 0.5), m), b], r, LINK);
    both('ln-axillary', [lat, cen, pec, sbs, api].flatMap(c => c.geoms).concat([l(end(lat), cen.pts[1], [0, -0.1, 0.3]), l(end(pec), cen.pts[2], [0, 0.1, 0]), l(end(sbs), cen.pts[0], [0, 0, -0.1]), l(end(cen), api.pts[0], [0, 0.1, 0.1]), beaded([end(api), [8.4, 144.2, 1.6], [6.2, 144.9, 0.9], [4.4, 144.4, 1.1], [3.1, 143.7, 0.8]], 0.12, { ...LINK, bead: 1.2 })]), { pin: add(cen.pts[0], [0, -0.3, 0.7]) }); G.ax = { lat, pec, api, cen, sbs };
  }
  { // паховые: горизонтальная группа под связкой, вертикальная вдоль большой подкожной вены, глубокий узел медиально от бедренной вены; далее наружные и общие подвздошные
    const hor = nodeChain(lib, [[10.3, 94.0, 6.4], [8.8, 92.9, 6.7], [7.2, 92.0, 6.6], [5.4, 91.3, 6.3]], { size: [0.5, 0.82], seed: 91, twin: false }), ver = nodeChain(lib, [[7.1, 89.7, 6.3], [6.9, 87.2, 6.2]], { size: [0.62, 0.9], seed: 97 }), deep = nodeChain(lib, [[5.6, 92.3, 5.0]], { size: [0.42, 0.46], seed: 101 }), il = nodeChain(lib, [[6.8, 95.1, 2.9], [5.55, 97.3, -1.1], [3.95, 99.4, -1.45], [2.65, 101.6, -0.55]], { size: [0.38, 0.56], seed: 107, twin: false });
    const l = (a, b, m = [0.1, 0, 0.2], r = 0.1) => beaded([a, add(lerp3(a, b, 0.5), m), b], r, LINK);
    both('ln-inguinal', [hor, ver, deep, il].flatMap(c => c.geoms).concat([l(ver.pts[0], hor.pts[2], [0.15, 0, 0.1]), l(ver.pts[0], hor.pts[2], [-0.25, 0, 0]), l(hor.pts[2], deep.pts[0], [-0.1, 0.1, 0]), l(hor.pts[3], deep.pts[0], [0, 0.1, -0.1]), l(deep.pts[0], il.pts[0], [0.25, 0.2, 0]), l(hor.pts[1], il.pts[0], [0.2, 0.3, -0.2])]), { pin: add(hor.pts[2], [0, 0, 0.6]) }); G.ing = { hor, ver, deep, il };
  }
  { // поясничные (по обе стороны аорты, между аортой и НПВ) и брыжеечные (корень брыжейки вдоль верхней брыжеечной артерии и её ветвей)
    const pl = nodeChain(lib, [[1.95, 103.2, -0.6], [1.85, 105.7, -0.7], [1.8, 108.4, -0.45], [1.75, 111.2, -0.6], [1.7, 113.9, -1.0]], { size: [0.34, 0.52], seed: 111 }), ic = nodeChain(lib, [[-0.95, 104.6, 1.0], [-1.0, 107.5, 1.25], [-0.95, 110.4, 1.05]], { size: [0.3, 0.42], seed: 117, twin: false }), rc = nodeChain(lib, [[-3.4, 102.6, 0.3], [-3.9, 106.0, 0.3], [-4.0, 109.4, -0.2]], { size: [0.3, 0.46], seed: 121, twin: false }), cel = nodeChain(lib, [[-1.3, 117.5, 0.5], [0.3, 116.5, 0.95], [1.75, 116.3, 0.4]], { size: [0.32, 0.46], seed: 127 });
    const sma = nodeChain(lib, [[0.95, 111.4, 1.5], [1.15, 109.4, 3.3], [0.9, 107.0, 3.9], [0.2, 104.9, 3.7], [-1.2, 103.0, 3.1], [-3.0, 101.6, 2.5]], { size: [0.36, 0.52], seed: 131, twin: false }), arc = [[[3.1, 106.6, 4.2]], [[2.3, 103.4, 4.2]], [[-0.4, 101.2, 3.9]], [[-3.6, 105.4, 3.2]]].map((p, i) => nodeChain(lib, p, { size: [0.3, 0.38], seed: 141 + i }));
    const l = (a, b, m = [0, 0, 0.2]) => beaded([a, add(lerp3(a, b, 0.5), m), b], 0.075, LINK);
    const g = merge([pl, ic, rc, cel, sma, ...arc].flatMap(c => c.geoms).concat([l(arc[0].pts[0], sma.pts[2]), l(arc[1].pts[0], sma.pts[3]), l(arc[2].pts[0], sma.pts[4]), l(arc[3].pts[0], sma.pts[3], [0, 0.3, 0.3]), l(sma.pts[0], cel.pts[1], [0.3, 0, 0.4]), l(end(pl), cel.pts[2], [0.2, 0, 0.1]), l(end(rc), ic.pts[2], [0, 0.4, 1.0]), beaded([end(ic), [-1.15, 111.4, 0.5], [-1.1, 111.8, -0.2]], 0.09, LINK)]));
    ctx.add('ln-mesenteric', g, { mat: 'lymph', flow: LYMPH_FLOW, pin: add(sma.pts[3], [0, 0, 0.45]) });
  }

  // ───────── грудной проток: млечная цистерна (L1–L2) → между аортой и непарной веной → T5 влево → дуга → левый венозный угол
  await ctx.step('Грудной проток и сосуды конечностей');
  {
    const P = [[-1.08, 111.2, -0.42], [-1.08, 112.4, -0.62], [-1.05, 113.8, -0.95], [-0.95, 115.8, -1.5], [-0.85, 118.4, -2.15], [-0.45, 121.6, -3.15], [-0.15, 125.0, -4.05], [0.3, 129.0, -4.85], [0.5, 133.0, -5.0], [0.75, 136.4, -4.75], [1.0, 139.4, -4.05], [1.55, 142.0, -3.1], [2.15, 144.4, -2.35], [2.85, 145.95, -1.7], [3.5, 146.05, -0.75], [3.6, 145.2, 0.05], [3.25, 144.2, 0.4], [2.85, 143.45, 0.5]];
    const p = spline(P, 200), L = pathLength(p), n = Math.round(L / 1.35), cis = t => 0.2 * Math.exp(-(((t * L - 1.5) / 1.15) ** 2)), duct = tube(p, t => (0.155 + 0.035 * smooth(0.75, 1, t)) * (0.78 + 0.34 * Math.abs(Math.sin(t * n * PI)) ** 0.7) + cis(t), { seg: 216, radial: 10, wobble: 0.12, color: t => { const k = Math.abs(Math.sin(t * n * PI)); return [0.84 + 0.16 * k, 0.9 + 0.1 * k, 0.82 + 0.18 * k]; } });
    const trunks = [[[1.95, 103.2, -0.6], [1.6, 106.4, -0.75], [0.4, 109.7, -0.8], [-0.98, 111.2, -0.5]], [[-3.4, 102.6, 0.2], [-3.3, 106.4, -0.9], [-1.6, 109.9, -0.95], [-1.12, 111.4, -0.46]], [[0.6, 112.6, 1.4], [-0.5, 113.2, 1.0], [-1.02, 112.9, 0.15], [-1.08, 112.2, -0.4]]].map(q => beaded(q, 0.13, { bead: 0.9, radial: 7, rings: 5 }));
    ctx.add('thoracic-duct', merge([duct, ...trunks]), { mat: 'lymph', color: '#93C79A', cc: 0.5, ta: 0.25, flow: { ...LYMPH_FLOW, len: 12 }, pin: add(p[118], [-0.16, 0, 0.1]) });
    ctx.add('thoracic-duct', beaded([[-4.6, 145.6, 0.7], [-3.8, 144.9, 0.75], [-3.1, 144.1, 0.65], [-2.85, 143.45, 0.5]], 0.16, { bead: 0.8, radial: 8, rings: 6 }), { part: 'правый лимфатический проток', partLat: 'Ductus lymphaticus dexter', mat: 'lymph', color: '#93C79A', cc: 0.5, ta: 0.25, flow: LYMPH_FLOW, pin: [-3.8, 144.9, 0.9] });
  }
  { // поверхностные коллекторы лежат в подкожной клетчатке рядом с подкожными венами: веер притоков на тыле стопы и кисти собирается в немногие крупные стволы, идущие к паховым и подмышечным узлам
    const I = G.ing, X = G.ax, out = { leg: [], arm: [] };
    /** Путь под кожей; у начала и конца (from/to — точки узлов) плавно уходит с кожи к узлу. */
    const route = (pts, { from, to, off = -0.44, step = 1.4 } = {}) => { const all = [...(from ? [from] : []), ...pts, ...(to ? [to] : [])], n = Math.max(8, Math.round(pathLength(all) / step)), raw = spline(all, n); let p = raw.map((q, i) => { const t = i / n, L = 5 / (n * step), w = (from ? smooth(0, L, t) : 1) * (to ? smooth(0, L, 1 - t) : 1); return lerp3(q, project(bodySDF, q, off, 5), w); }); for (let k = 0; k < 3; k++) p = p.map((q, i) => (i && i < p.length - 1 ? lerp3(q, lerp3(p[i - 1], p[i + 1], 0.5), 0.6) : q)); return p; };
    const vess = (p, r, r0 = 0.62) => beaded(p, r, { bead: 2.3, rings: 3.6, radial: 5, taper: t => mix(r0, 1, smooth(0, 0.55, t)) });
    /** Приток: впадает в ствол main под острым углом по ходу лимфы, чуть проксимальнее своей последней точки. */
    const trib = (main, pts, r = 0.095) => { const q = pts[pts.length - 1]; let i = 0; main.forEach((m, k) => { if (dist(m, q) < dist(main[i], q)) i = k; }); const k = Math.min(main.length - 1, i + 2 + Math.round(dist(main[i], q) / 0.8)), p = route([...pts, lerp3(main[k - 2], q, 0.3), main[k]]); p[p.length - 1] = main[k]; return beaded(p, r, { bead: 1.7, rings: 4, radial: 5, taper: t => mix(0.55, 1, t) }); };
    { // нога: медиальный пучок вдоль большой подкожной вены — два ствола, перекидная ветвь с голени, задний ствол к подколенным узлам
      const A = route([[9.4, 4.0, 8.6], [8.0, 5.4, 5.8], [6.7, 7.6, 2.6], [6.0, 12, 1.0], [5.4, 20, 0.8], [4.8, 29, 0.6], [4.3, 38, 0.3], [3.9, 45, -0.7], [3.6, 51, -1.0], [3.5, 57, 0.4], [3.9, 65, 3.0], [4.6, 73, 5.2], [5.6, 81, 6.9], [6.4, 85.6, 7.2]], { to: I.ver.pts[1] }), B = route([[5.6, 7.0, -1.6], [5.3, 13, -2.4], [4.5, 22, -2.6], [3.9, 32, -2.8], [3.6, 41, -3.0], [3.7, 48, -3.4], [3.2, 55, -2.3], [2.9, 62, -0.4], [3.0, 70, 1.8], [3.6, 78, 4.2], [4.8, 85.5, 6.3]], { to: I.ver.pts[0] });
      const C = route([[12.6, 4.4, 6.0], [12.0, 9.5, 1.4], [12.0, 18, 1.9], [11.6, 28, 3.0], [10.4, 38, 4.4], [8.2, 46, 5.2], [6.0, 53, 4.6], [5.2, 61, 4.8], [5.4, 70, 6.2], [6.6, 79, 7.8], [7.6, 86, 7.6]], { to: I.ver.pts[0] });
      const pop = [[8.9, 51.9, -3.7], [9.1, 49.3, -4.1]], pn = nodeChain(lib, pop, { size: [0.44, 0.58], seed: 151 }), D = route([[12.2, 5.6, -4.0], [11.0, 11, -5.0], [10.2, 20, -6.0], [9.9, 29, -7.0], [9.6, 38, -7.2], [9.3, 44, -6.6]], { to: pop[1] }), dp = spline([pop[0], [8.2, 57.0, -2.4], [6.3, 64, 0.4], [6.3, 74, 3.0], [6.0, 84, 4.6], I.deep.pts[0]], 26);
      out.leg.push(vess(A, 0.21, 0.6), vess(B, 0.185, 0.5), vess(C, 0.17, 0.55), ...pn.geoms, vess(D, 0.17, 0.55), vess(dp, 0.13, 0.8),
        trib(A, [[12.6, 3.5, 9.6], [11.0, 4.1, 8.9]], 0.09), trib(A, [[7.8, 3.0, 9.6], [7.6, 4.4, 7.4]], 0.09), trib(C, [[14.0, 3.2, 8.2], [13.2, 4.0, 6.8]], 0.085), trib(D, [[13.4, 3.4, -0.6], [12.9, 4.4, -2.6]], 0.085),
        trib(A, [[7.4, 32, 3.4], [6.2, 35, 2.8]]), trib(B, [[4.6, 60, -4.8], [3.4, 65, -3.0]]), trib(C, [[10.8, 60, 7.2], [8.0, 66, 7.6]]),
        vess(route([[15.4, 79, 1.0], [13.6, 86.5, 5.6]], { to: I.hor.pts[0] }), 0.11, 0.5), vess(route([[13.4, 106, 4.6], [12.2, 100, 6.8]], { to: I.hor.pts[0] }), 0.11, 0.5), vess(route([[4.6, 106, 9.6], [6.2, 99, 8.8]], { to: I.hor.pts[2] }), 0.11, 0.5));
    }
    { // рука: лучевой пучок вдоль головной вены, локтевой вдоль основной (через локтевые узлы), срединный ствол предплечья; рядом — притоки грудной стенки
      const cub = [[23.0, 113.7, -0.9], [22.2, 115.9, -1.2]].map(p => inset(p, 0.95)), cn = nodeChain(lib, cub, { size: [0.4, 0.52], seed: 161 });
      const R = route([[37.0, 82.4, -0.5], [36.2, 86.4, -0.6], [35.2, 92, -0.2], [33.6, 99, 1.2], [31.0, 106, 2.3], [27.6, 113.4, 2.9], [25.0, 121, 2.8], [22.4, 129.6, 3.2], [19.4, 136.2, 4.0], [16.0, 140.2, 4.4]], { to: X.api.pts[1] }), U = route([[33.6, 81.6, -0.9], [32.0, 86.4, -1.8], [30.3, 92, -2.4], [27.8, 99, -2.6], [25.0, 106, -1.8]], { to: cub[0] }), U2 = route([[20.6, 121, -1.6], [18.4, 128, -1.4]], { from: cub[1], to: X.lat.pts[0] }), M = route([[33.4, 85.6, 1.7], [31.2, 93, 2.4], [28.6, 101, 2.2], [25.6, 108.6, 1.4], [22.6, 116.6, 1.4], [20.0, 124.6, 1.3], [17.6, 131, 1.6]], { to: X.lat.pts[1] });
      out.arm.push(...cn.geoms, vess(R, 0.17, 0.5), vess(U, 0.155, 0.5), vess(U2, 0.17, 0.95), vess(M, 0.15, 0.5), trib(R, [[36.2, 79.6, -0.6], [36.6, 81.4, -0.8]], 0.08), trib(U, [[34.8, 80.0, -0.8], [34.0, 82.2, -1.2]], 0.08), trib(M, [[35.2, 83.2, 2.0], [34.6, 85.0, 1.9]], 0.08), trib(R, [[33.4, 95.4, -2.6], [32.6, 100.6, -1.2]]), trib(M, [[27.0, 97.6, 1.6], [26.0, 101.6, 1.8]]),
        vess(route([[9.6, 121, 10.4], [12.2, 126.6, 9.2]], { to: X.pec.pts[1] }), 0.105, 0.5), vess(route([[14.8, 120.6, 3.6], [15.6, 126, 3.0]], { to: X.pec.pts[0] }), 0.105, 0.5), vess(route([[13.6, 124, -8.6], [15.6, 129, -6.0]], { to: X.sbs.pts[0] }), 0.105, 0.5));
    }
    both('lymph-vessels', [...out.leg, ...out.arm], { pin: project(bodySDF, [4.6, 30, 0.4], -0.3), color: '#8CC498', ta: 0.2, flow: { ...LYMPH_FLOW, gain: 0.6 } }); // нога и рука одной стороны — одна структура
  }
}

// ═════════════════════════ РАЗРЕЗ «ПОЧКА И НЕФРОН» ═════════════════════════
/** Лист поверхности среза: область f(x,y)<0 с мелкой сеткой, микрорельефом h(x,y) и закруглённой кромкой, уходящей вглубь на skirt. */
function sheet(f, { bounds: [x0, y0, x1, y1], cell, z = 0, h, color, skirt = 0.3, bevel = 0.03 }) {
  const nx = Math.ceil((x1 - x0) / cell) + 2, ny = Math.ceil((y1 - y0) / cell) + 2, V = new Float32Array(nx * ny), id = new Int32Array(nx * ny).fill(-1), ed = new Map(), pos = [], nor = [], col = [], idx = [], seg = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) V[j * nx + i] = i && j && i < nx - 1 && j < ny - 1 ? f(x0 + i * cell, y0 + j * cell) : 1;
  const hh = h || (() => 0), e = cell * 0.7, put = (x, y, rim) => {
    const h0 = hh(x, y), a = -(hh(x + e, y) - h0) / e, b = -(hh(x, y + e) - h0) / e, c = color(x, y); let n = [a, b, 1]; if (rim) { const g = grad2(f, x, y); n = [a + g[0] * 0.8, b + g[1] * 0.8, 1]; } n = norm(n);
    pos.push(x, y, z + h0); nor.push(...n); col.push(...c); return pos.length / 3 - 1; };
  const node = q => (id[q] < 0 ? (id[q] = put(x0 + (q % nx) * cell, y0 + Math.floor(q / nx) * cell)) : id[q]);
  const edge = (a, b) => { const k = Math.min(a, b) * 2 + (Math.abs(a - b) > 1 ? 1 : 0); let v = ed.get(k); if (v === undefined) { const t = clamp(V[a] / (V[a] - V[b]), 0.02, 0.98); v = put(x0 + (a % nx + (b % nx - a % nx) * t) * cell, y0 + (Math.floor(a / nx) + (Math.floor(b / nx) - Math.floor(a / nx)) * t) * cell, true); ed.set(k, v); } return v; };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const q = j * nx + i, c = [q, q + 1, q + nx + 1, q + nx], s = c.map(k => V[k] < 0); if (!(s[0] || s[1] || s[2] || s[3])) continue; const P = [], E = [];
    for (let k = 0; k < 4; k++) { const a = c[k], b = c[(k + 1) % 4]; if (s[k]) { P.push(node(a)); E.push(0); } if (s[k] !== s[(k + 1) % 4]) { P.push(edge(a, b)); E.push(s[k] ? 1 : 2); } }
    for (let k = 1; k < P.length - 1; k++) idx.push(P[0], P[k], P[k + 1]);
    for (let k = 0; k < P.length; k++) if (E[k] === 1 && E[(k + 1) % P.length] === 2) seg.push(P[k], P[(k + 1) % P.length]);
  }
  const lo = new Map(), ring = v => { let r = lo.get(v); if (r === undefined) { const x = pos[v * 3], y = pos[v * 3 + 1], zz = pos[v * 3 + 2], g = grad2(f, x, y); r = pos.length / 3; for (const [o, d, k] of [[bevel * 0.7, bevel, 0.85], [bevel * 0.7, skirt, 0.6]]) { pos.push(x + g[0] * o, y + g[1] * o, zz - d); nor.push(...norm([g[0], g[1], o === d ? 0.5 : 0])); col.push(col[v * 3] * k, col[v * 3 + 1] * k, col[v * 3 + 2] * k); } lo.set(v, r); } return r; };
  for (let k = 0; k < seg.length; k += 2) { const a = seg[k], b = seg[k + 1], A = ring(a), B = ring(b); idx.push(a, A, B, a, B, b, A, A + 1, B + 1, A, B + 1, B); }
  const g = new THREE.BufferGeometry(); for (const [k, a, s] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a), s)); g.setIndex(idx); return g;
}
const grad2 = (f, x, y, e = 0.02) => { const a = f(x + e, y) - f(x - e, y), b = f(x, y + e) - f(x, y - e), l = Math.hypot(a, b) || 1; return [a / l, b / l]; };

/** Расталкивает пересекающиеся нити: strands [{p:[[x,y,z]…], r, fix:(i,n)⇒bool}], keep(p, r) — внешние ограничения. Точки меняются на месте. */
function relax(strands, { it = 24, gap = 0.05, keep, smoothK = 0.25 } = {}) {
  const X = [], S = [], Rr = [], I = [], F = [], N0 = []; strands.forEach((s, k) => { const n = s.p.length; s.p.forEach((q, i) => { X.push(q[0], q[1], q[2]); S.push(k); Rr.push(s.r); I.push(i); F.push(s.fix?.(i, n) || i === 0 || i === n - 1 ? 1 : 0); N0.push(n); }); });
  const n = S.length, P = new Float64Array(X), stp = strands.map(s => pathLength(s.p) / (s.p.length - 1));
  // пары-кандидаты пересобираются раз в несколько итераций
  let cand = []; const collect = () => { cand = []; const ord = Array.from({ length: n }, (_, i) => i).sort((a, b) => P[a * 3 + 1] - P[b * 3 + 1]); for (let a = 0; a < n; a++) { const i = ord[a]; for (let b = a + 1; b < n; b++) { const j = ord[b], dy = P[j * 3 + 1] - P[i * 3 + 1]; if (dy > 1.1) break; const m = Rr[i] + Rr[j] + gap, w = m + 0.25; if (dy > w || Math.abs(P[i * 3] - P[j * 3]) > w || Math.abs(P[i * 3 + 2] - P[j * 3 + 2]) > w || (F[i] && F[j])) continue; if (S[i] === S[j] && Math.abs(I[i] - I[j]) * stp[S[i]] < m * 1.75) continue; cand.push(i, j); } } };
  for (let k = 0; k < it; k++) {
    if (k % 6 === 0) collect();
    for (let c = 0; c < cand.length; c += 2) { const i = cand[c] * 3, j = cand[c + 1] * 3, m = Rr[cand[c]] + Rr[cand[c + 1]] + gap; let dx = P[j] - P[i], dy = P[j + 1] - P[i + 1], dz = P[j + 2] - P[i + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d >= m) continue; if (d < 1e-4) { dz = 1; d = 1; } const fi = F[cand[c]], fj = F[cand[c + 1]], q = (m - d) / d * (fi || fj ? 0.8 : 0.42); if (!fi) { P[i] -= dx * q; P[i + 1] -= dy * q; P[i + 2] -= dz * q; } if (!fj) { P[j] += dx * q; P[j + 1] += dy * q; P[j + 2] += dz * q; } }
    for (let i = 1; i < n - 1; i++) if (!F[i]) { const q = i * 3; for (let c = 0; c < 3; c++) P[q + c] += smoothK * ((P[q + c - 3] + P[q + c + 3]) / 2 - P[q + c]); }
    if (keep) for (let i = 0; i < n; i++) if (!F[i]) { const q = keep([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], Rr[i], S[i]); P[i * 3] = q[0]; P[i * 3 + 1] = q[1]; P[i * 3 + 2] = q[2]; }
  }
  for (let i = 0; i < n; i++) strands[S[i]].p[I[i]] = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
}

/**
 * Каналец с клеточным рельефом и вскрытыми «окнами» к зрителю (+Z): видны толщина эпителия с ядрами и просвет.
 * path — плотные точки; rf(t) — радиус; o: {wall, cw — ширина клетки, amp — рельеф, win: [[t0,t1,полуугол°]…], ca, cb (наружный цвет и борозда), ci (просвет), cn (ядра), tint(t,rgb)}
 */
function tubule(path, rad, o) {
  const rf = typeof rad === 'function' ? rad : () => rad;
  const M = path.length, fr = frames(path), RA = o.radial || 28, L = pathLength(path), wall = typeof o.wall === 'function' ? 0 : o.wall ?? 0.35, wf = typeof o.wall === 'function' ? o.wall : () => wall, cw = o.cw || 0.2, amp = o.amp ?? 0.012, win = o.win || [], pos = [], nor = [], col = [], uv = [], idx = [];
  const ca = hex(o.ca), cb = hex(o.cb), ci = hex(o.ci || o.ca), cn = hex(o.cn || '#6B4A7E'), cr = hex(o.cr || o.ca), tint = o.tint || ((t, c) => c);
  let v = 0; const R = [], VV = [], W = [], AZ = [];
  for (let i = 0; i < M; i++) { if (i) v += dist(path[i - 1], path[i]); const t = i / (M - 1); VV.push(v); R.push(rf(t)); let w = 0; for (const [a, b, d] of win) if (t >= a && t <= b) { const u = (t - a) / (b - a), e = Math.min(1, 0.45 * L * (b - a) / R[i]); w = Math.max(w, d * PI / 180 * Math.pow(clamp(Math.sin(PI * clamp(u, o.openStart && a <= 0 ? 0.5 : 0, o.openEnd && b >= 1 ? 0.5 : 1)) * (1 + e)), 0.55)); } W.push(w); AZ.push(Math.atan2(fr[i].b[2], fr[i].n[2])); }
  const push = (p, n, c, u, vv) => { pos.push(...p); nor.push(...n); col.push(clamp(c[0]), clamp(c[1]), clamp(c[2])); uv.push(u, vv); return pos.length / 3 - 1; };
  const cells = (a, vv, r) => { const k = Math.max(4, Math.round(TAU * r / cw)), row = Math.floor(vv / cw), p = Math.abs((((a / TAU * k + (row & 1) * 0.5) % 1) + 1) % 1 - 0.5) * 2, q = Math.abs((vv / cw) % 1 - 0.5) * 2, m = Math.max(p, q); return 1 - smooth(0.55, 1, m); };
  const ringOf = (i, inner) => { const g = fr[i], r = R[i] * (inner ? 1 - wf(i / (M - 1)) : 1), rP = R[Math.max(0, i - 1)], rN = R[Math.min(M - 1, i + 1)], sl = (rN - rP) / (VV[Math.min(M - 1, i + 1)] - VV[Math.max(0, i - 1)] || 1), t = i / (M - 1), out = [];
    for (let j = 0; j <= RA; j++) { const a = AZ[i] + mix(W[i], TAU - W[i], j / RA), c = Math.cos(a), s = Math.sin(a), d = [0, 1, 2].map(k => g.n[k] * c + g.b[k] * s); let e = 0, hA = 0, hV = 0;
      if (!inner && amp) { e = cells(a, VV[i], R[i]); const da = 0.06; hA = (cells(a + da, VV[i], R[i]) - e) * amp / (da * R[i]); hV = (cells(a, VV[i] + 0.02, R[i]) - e) * amp / 0.02; }
      const B = [0, 1, 2].map(k => -g.n[k] * s + g.b[k] * c), rr = r + (inner ? 0 : amp * (e - 0.5)), p = add(path[i], mul(d, rr)); let n = norm(sub(sub(d, mul(g.t, sl + hV)), mul(B, hA))); if (inner) n = mul(d, -1);
      const cc = inner ? mul(ci, 0.82 + 0.18 * noise(a * 3, VV[i] * 9, 2)) : mixC(cb, ca, 0.62 + 0.38 * e); out.push(push(p, n, tint(t, cc, inner), a * R[i], VV[i])); } return out; };
  const rings = path.map((_, i) => ringOf(i, false)); for (let i = 1; i < M; i++) for (let j = 1; j <= RA; j++) { const A = rings[i][j], B = rings[i][j - 1], C = rings[i - 1][j], D = rings[i - 1][j - 1]; idx.push(D, C, A, D, A, B); }
  const need = W.map((w, i) => w > 0 || W[i - 1] > 0 || W[i + 1] > 0), inn = path.map((_, i) => (need[i] ? ringOf(i, true) : null)), K = 5;
  for (let i = 1; i < M; i++) if (inn[i] && inn[i - 1]) for (let j = 1; j <= RA; j++) { const A = inn[i][j], B = inn[i][j - 1], C = inn[i - 1][j], D = inn[i - 1][j - 1]; idx.push(D, A, C, D, B, A); }
  for (const side of [0, 1]) { let prev = null; for (let i = 0; i < M; i++) { if (!need[i]) { prev = null; continue; } const a = AZ[i] + (side ? TAU - W[i] : W[i]), g = fr[i], d = [0, 1, 2].map(k => g.n[k] * Math.cos(a) + g.b[k] * Math.sin(a)), B = [0, 1, 2].map(k => (-g.n[k] * Math.sin(a) + g.b[k] * Math.cos(a)) * (side ? 1 : -1)), cur = [], nu = 1 - smooth(0.16, 0.34, Math.abs((VV[i] / cw) % 1 - 0.5)), bd = 1 - smooth(0.05, 0.16, 0.5 - Math.abs((VV[i] / cw) % 1 - 0.5));
      for (let k = 0; k <= K; k++) { const q = k / K, r = R[i] * mix(1, 1 - wf(i / (M - 1)), q); let c = mixC(cr, ci, 0.7 * smooth(0.65, 1, q)); c = mixC(c, cb, 0.55 * bd); c = mixC(c, cn, 0.85 * nu * (1 - smooth(0.12, 0.34, Math.abs(q - 0.4)))); cur.push(push(add(path[i], mul(d, r)), B, tint(i / (M - 1), c, true), r, VV[i])); }
      if (prev) for (let k = 1; k <= K; k++) { const A = cur[k], Bq = cur[k - 1], C = prev[k], D = prev[k - 1]; side ? idx.push(D, C, A, D, A, Bq) : idx.push(D, A, C, D, Bq, A); } prev = cur; } }
  for (const [on, i, k] of [[o.openStart, 0, -1], [o.openEnd, M - 1, 1]]) if (on && inn[i]) for (let j = 1; j <= RA; j++) { const r = rings[i], q = inn[i], v4 = [r[j - 1], r[j], q[j], q[j - 1]].map((g, m) => push(pos.slice(g * 3, g * 3 + 3), mul(fr[i].t, k), tint(i ? 1 : 0, mixC(cr, ci, m > 1 ? 0.6 : 0), true), 0, 0)); k > 0 ? idx.push(v4[0], v4[1], v4[2], v4[0], v4[2], v4[3]) : idx.push(v4[0], v4[2], v4[1], v4[0], v4[3], v4[2]); }
  for (const end of [0, M - 1]) { if (end ? o.openEnd : o.openStart) continue; const g = fr[end], s = end ? 1 : -1, c = push(add(path[end], mul(g.t, s * R[end] * 0.55)), mul(g.t, s), tint(end ? 1 : 0, ca, false), 0, VV[end]), r = rings[end]; for (let j = 1; j <= RA; j++) end ? idx.push(r[j - 1], r[j], c) : idx.push(r[j], r[j - 1], c); }
  const G = new THREE.BufferGeometry(); for (const [k, a, s] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['uv', uv, 2]]) G.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a), s)); G.setIndex(idx); return G;
}
/** Облако мелких шаровидных телец: [[центр, радиус | [a,b,c], rgb], …] → одна геометрия. */
function dots(list, u = 8, v = 6) {
  const T = new THREE.SphereGeometry(1, u, v), p = T.attributes.position, I = T.index.array, n = p.count, P = new Float32Array(list.length * n * 3), N = new Float32Array(P.length), C = new Float32Array(P.length), X = new Uint32Array(list.length * I.length);
  list.forEach(([c, r, col], k) => { const R = Array.isArray(r) ? r : [r, r, r]; for (let i = 0; i < n; i++) { const q = (k * n + i) * 3, e = [p.getX(i), p.getY(i), p.getZ(i)], m = norm([e[0] / R[0], e[1] / R[1], e[2] / R[2]]); for (let a = 0; a < 3; a++) { P[q + a] = c[a] + e[a] * R[a]; N[q + a] = m[a]; C[q + a] = col[a]; } } for (let i = 0; i < I.length; i++) X[k * I.length + i] = I[i] + k * n; });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(new THREE.BufferAttribute(X, 1)); return g;
}
/** Плавное сосудистое дерево: ветви [{p, r, v0?}] сливаются гладко, uv.v — расстояние от начала (для бегущего потока). hollow — вскрытый торец первой ветви. */
function vesselTree(br, { k = 0.12, cell = 0.08, ca, cb, lumen, wall = 0.09 }) {
  const S = br.map(b => sweep(b.p, b.r, { seg: Math.max(8, b.p.length * 4), far: 0.7 })), Ln = S.map(s => pathLength(s.path)), b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const s of S) for (let i = 0; i < 3; i++) { b[i] = Math.min(b[i], s.bounds[i]); b[i + 3] = Math.max(b[i + 3], s.bounds[i + 3]); }
  const a0 = br[0].p[0], r0 = Array.isArray(br[0].r) ? br[0].r[0] : br[0].r, ax = norm(sub(S[0].path[2], a0)), hol = capsule(add(a0, mul(ax, -1)), add(a0, mul(ax, 0.9)), r0 - wall, r0 - wall * 1.6), cutP = d => dot(d, ax) - dot(a0, ax), U = union(k, ...S), f = (x, y, z) => smax(Math.max(U(x, y, z), -cutP([x, y, z]) + 0.02), -hol(x, y, z), 0.04), A = hex(ca), B = hex(cb), C = hex(lumen);
  return sculpt(f, { bounds: b, cell, ao: { r: 0.5, k: 0.4 }, color: (x, y, z) => (hol(x, y, z) < 0.03 ? C : mixC(A, B, 0.35 + 0.5 * noise(x * 1.8, y * 1.8, z * 1.8))), uv: (x, y, z) => { let m = 1e9, j = 0; for (let i = 0; i < S.length; i++) { const d = S[i](x, y, z); if (d < m) { m = d; j = i; } } const q = S[j].param(x, y, z); return [Math.atan2(q.v, q.u) * 0.3, (j ? Ln[0] : 0) + q.t * Ln[j]]; } });
}
/** Равномерный пересчёт пути с шагом ≈ step. */
const even = (p, step) => { const L = pathLength(p); return spline(p, Math.max(6, Math.round(L / step))); };

export async function buildDetail(ctx, name) {
  if (name !== 'kidney') return;
  const KX = -5.1, NX = 6.4, sh = (g, x) => { g.translate(x, 0, 0); return g; }, K1 = (id, g, o = {}) => ctx.add(id, sh(g, KX), { ...o, pin: o.pin && add(o.pin, [KX, 0, 0]) }), N1 = (id, g, o = {}) => ctx.add(id, sh(g, NX), { ...o, pin: o.pin && add(o.pin, [NX, 0, 0]) });
  const WHITE = { color: '#FFFFFF' };
  // ───────── геометрия почки: дуга Rc = 9, ворота на −X, фронтальный срез z = 0, сохранена задняя половина
  const Rc = 9, th = 0.611, X0 = 1, CX = X0 - Rc, DM = 1.3, K = bean({ x0: X0, Rc, th, r: 3.6, ru: -0.2, rl: -0.4, z: 2.7 }), rad = u => { const q = clamp(u, -1, 1); return 3.6 + (q > 0 ? -0.2 : -0.4) * q * q; };
  const rim = (u, d) => { const R = rad(u) - d, a = Math.abs(u) <= 1 ? u * th : Math.sign(u) * (th + (Math.abs(u) - 1) * PI), t = clamp(u, -1, 1) * th, n = [Math.cos(a), Math.sin(a)]; return [CX + Rc * Math.cos(t) + n[0] * R, Rc * Math.sin(t) + n[1] * R, n[0], n[1]]; };
  const S1 = th * 11.2, u2s = u => Math.sign(u) * (Math.abs(u) <= 1 ? Math.abs(u) * S1 : S1 + (Math.abs(u) - 1) * PI * 2.1), s2u = s => Math.sign(s) * (Math.abs(s) <= S1 ? Math.abs(s) / S1 : 1 + (Math.abs(s) - S1) / (PI * 2.1));
  const arcS = (x, y) => { const g = Math.atan2(y, x - CX); if (Math.abs(g) <= th) return g * 11.2; const s = Math.sign(g); let a = Math.atan2((y - s * Rc * Math.sin(th)) * s, x - CX - Rc * Math.cos(th)); if (a < -1) a += TAU; return s * (S1 + (a - th) * 2.1); };
  const sinA = ellipsoid([-1.32, 0, 0], [1.85, 3.85, 1.75]), sinB = ellipsoid([-3.5, -0.15, 0], [2.3, 1.85, 1.5]), Sn = (x, y, z) => smin(sinA(x, y, z), sinB(x, y, z), 0.5);
  // пирамиды: u центра основания, куда смотрит сосочек, полуширина основания
  const pyr = [[1.61, [-1.55, 2.2], 1.02], [1.21, [-1.25, 2.0], 1.1], [0.8, [-1.55, 0.85], 1.13], [0.385, [-2.0, 0.5], 1.13], [-0.02, [-2.2, 0], 1.16], [-0.43, [-2.0, -0.6], 1.12], [-0.845, [-1.45, -0.95], 1.1], [-1.27, [-1.2, -2.0], 1.05], [-1.68, [-1.5, -2.3], 0.95]].map(([u, q, w], i) => {
    const b = rim(u, DM - 0.05), dir = norm([q[0] - b[0], q[1] - b[1], 0]); let l = 0.5; const deep = i < 2 || i > 6 ? -0.2 : -0.42; while (Sn(b[0] + dir[0] * l, b[1] + dir[1] * l, 0) > deep && l < 5) l += 0.04;
    const T = [b[0] + dir[0] * l, b[1] + dir[1] * l, -0.05], a = mul(dir, -1), nn = [-a[1], a[0]]; return { u, i, T, a, n: nn, L: l, w, B: b, mid: add(T, mul(a, l * 0.5)) };
  });
  const prof = (q, t) => { const w0 = 0.29; if (t < 0.13) return w0 * Math.sqrt(Math.max(0, 1 - (1 - Math.max(0, t) / 0.13) ** 2)); const u = (t - 0.13) / 0.87; return mix(w0, q.w - 0.13, u ** 0.8) + 0.05 * Math.sin(u * 3); };
  let hit = null, hT = 0, hQ = 0; // последняя найденная пирамида: номер, t вдоль оси, поперечная координата
  const Pf = (x, y, z) => { let m = 9; hit = null; for (const q of pyr) { const dx = x - q.T[0], dy = y - q.T[1], dz = z - q.T[2]; if (Math.abs(dx - q.a[0] * q.L * 0.5) + Math.abs(dy - q.a[1] * q.L * 0.5) > 4.2) continue; const l = dx * q.a[0] + dy * q.a[1], v = dx * q.n[0] + dy * q.n[1], r = Math.sqrt(v * v + dz * dz), t = l / q.L, d = t < 0 ? Math.hypot(r, l) : (r - prof(q, t)) * 0.92; if (d < m) { m = d; hit = q; hT = t; hQ = v / Math.max(0.2, prof(q, Math.max(0.1, t))); } } return m; };
  const pyrF = (x, y, z) => { const p = Pf(x, y, z), q = Math.min(1.2, Math.abs(hQ)); return smax(p, K(x, y, z) + DM + 0.26 * q * q * q, 0.34); }; // основание выпуклое, края закруглены
  const gapS = pyr.slice(1).map((q, i) => u2s((q.u + pyr[i].u) / 2));

  // ───────── цвета среза
  const [cxA, cxB, cxR, cxG, cxS] = absColor(['#C08370', '#A4604F', '#E9C3AC', '#7E2A28', '#8E4A44']), [pyO, pyO2, pyI, pyI2, pyT, pyT2] = absColor(['#7A2F31', '#A65650', '#9C4C49', '#BC746A', '#DDA898', '#C98676']);
  const gran = (x, y) => 0.5 + 0.5 * noise(x * 7, y * 7, 3) + 0.28 * noise(x * 17, y * 17, 8), glom = (x, y) => { const X = Math.floor(x * 4.4), Y = Math.floor(y * 4.4); let m = 9; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const h = Math.sin((X + i) * 127.1 + (Y + j) * 311.7) * 43758.5453, k = Math.sin((X + i) * 269.5 + (Y + j) * 183.3) * 43758.5453, a = X + i + h - Math.floor(h), b = Y + j + k - Math.floor(k); m = Math.min(m, Math.hypot(a - x * 4.4, b - y * 4.4)); } return m; };
  const cortexCol = (x, y, rays) => { const dep = -K(x, y, 0), g = gran(x, y); let c = mixC(cxB, cxA, clamp(g)), ray = 0; if (rays) { // мозговые лучи — только над пирамидами, над столбами их нет
      const s = arcS(x, y), k = Math.abs((((s / 0.42) % 1) + 1) % 1 - 0.5) * 2, h = clamp((DM - dep) / (DM * 0.78)); let o = 9; for (const q of gapS) o = Math.min(o, Math.abs(s - q)); ray = smooth(0.62 * (1 - h) + 0.02, 0.0, k + 0.1 * noise(s * 9, dep * 2, 5)) * (1 - smooth(0.75, 1, h)) * smooth(0.12, 0.45, o + 0.3 * h); c = mixC(c, cxR, ray * (0.6 + 0.25 * noise(s * 18, dep * 1.4, 1))); c = mixC(c, cxS, 0.3 * smooth(0.12, 0, dep)); }
    return ray < 0.35 ? mixC(c, cxG, 0.6 * smooth(0.2, 0.12, glom(x, y))) : c; };
  const pyrCol = (x, y, z) => { const d = Pf(x, y, z), t = hT, q = hQ, i = hit ? hit.i : 0, s = noise(q * 11 + i * 7, t * 1.3, 2 + i), s2 = noise(q * 15 + i * 3, t * 2.2, 9), k = clamp(0.5 + 0.75 * s + 0.35 * s2), out = mixC(pyO, pyO2, k * k), inn = mixC(pyI, pyI2, k), tip = mixC(pyT2, pyT, k); const e = 0.05 * s; let c = mixC(inn, out, smooth(0.5, 0.62, t + e)); c = mixC(c, tip, smooth(0.36, 0.1, t + e)); const edge = smooth(-0.1, 0, d) * smooth(0.2, 0.4, t); return mixC(c, pyO, 0.35 * edge); };

  // ───────── корковое вещество, столбы, пирамиды: тело + лист среза
  await ctx.step('Почка: корковое и мозговое вещество');
  const bnd = [-4.4, -8.7, -2.9, 4.9, 8.9, 0.05], rough2 = (x, y) => 0.012 * noise(x * 9, y * 9, 1) + 0.006 * noise(x * 21, y * 21, 4);
  {
    const lob = (x, y, z) => 1 - lobes(noise(x * 0.42 + 2, y * 0.4, z * 0.42 + 7), 0.09), surf = absColor(['#9C5146', '#7E3A35', '#6C3440']);
    const body = sculpt((x, y, z) => { const k = K(x, y, z) + 0.02; return Math.abs(k) > 1.6 && k > 0 ? k : smax(Math.max(k + 0.05 * lob(x, y, z) * smooth(0, -0.6, z), -(k + DM - 0.05), z + 0.07), -Sn(x, y, z), 0.12); }, { bounds: bnd, cell: 0.2, lip: 2, ao: { r: 1, k: 0.4 }, color: (x, y, z) => { if (z > -0.12) return cortexCol(x, y, true); const n = 0.5 + 0.5 * fbm(x * 0.5, y * 0.5, z * 0.5, 3), st = smooth(0.06, 0, Math.abs(noise(x * 1.1, y * 1.1, z * 1.1 + 5))); return mixC(mixC(surf[1], surf[0], n), surf[2], Math.max(0.5 * st * smooth(0.4, 0.6, n), 0.3 * lob(x, y, z))); } });
    const f = (x, y) => Math.max(K(x, y, 0), -(K(x, y, 0) + DM - 0.02), -Sn(x, y, 0));
    const face = sheet(f, { bounds: [-4.4, -8.5, 4.8, 8.7], cell: 0.044, h: rough2, color: (x, y) => { const c = cortexCol(x, y, true); return mul(c, 0.8 + 0.2 * smooth(0, 0.07, Math.min(-K(x, y, 0), Sn(x, y, 0)))); } });
    const q = rim(0.62, 0.55); K1('kidney.cortex', merge([body, face]), { ...WHITE, mat: 'kidney', ta: 0.18, tb: 0.08, rough: 0.34, cc: 0.4, cap: '#A4604F', pin: [q[0], q[1], 0.03] });
    const fc = (x, y, z) => { const k = K(x, y, z); return Math.max(k + DM + 0.02, 0.03 - pyrF(x, y, z), -Sn(x, y, z)); }, cb = sculpt((x, y, z) => { const k = K(x, y, z); return k > 0.4 ? k + DM : Math.max(fc(x, y, z), z + 0.09); }, { bounds: [-4, -7.6, -1.7, 3.7, 7.7, 0], cell: 0.21, lip: 2, ao: false, color: (x, y) => cortexCol(x, y, false) }), f2 = (x, y) => fc(x, y, 0);
    const cf = sheet(f2, { bounds: [-4, -7.4, 3.6, 7.5], cell: 0.045, z: -0.02, h: rough2, color: (x, y) => { const d = Math.min(pyrF(x, y, 0), Sn(x, y, 0)); return mul(cortexCol(x, y, false), 0.76 + 0.24 * smooth(0, 0.09, d)); } });
    const m = pyr[3], n = pyr[4], cp = add(lerp3(lerp3(m.T, m.B, 0.3), lerp3(n.T, n.B, 0.3), 0.5), [0, -0.27, 0]); K1('kidney.columns', merge([cb, cf]), { ...WHITE, mat: 'kidney', ta: 0.18, tb: 0.08, rough: 0.36, cap: '#A4604F', pin: [cp[0], cp[1], 0] });
    const tP = 0.2, fp = (x, y, z) => { const d = pyrF(x, y, z); return Math.max(d, (tP + 0.004 - hT) * 3); }, pb = sculpt((x, y, z) => Math.max(fp(x, y, z), z + 0.06), { bounds: [-3.9, -7.6, -1.5, 3.7, 7.7, 0], cell: 0.17, lip: 2, ao: { r: 0.8, k: 0.3 }, color: pyrCol }), f3 = (x, y) => { const d = pyrF(x, y, 0); return Math.max(d, (tP - 0.07 - hT) * 3); };
    const pf = sheet(f3, { bounds: [-3.9, -7.5, 3.6, 7.6], cell: 0.038, z: 0.045, h: (x, y) => { Pf(x, y, 0); return hit ? 0.016 * noise(hQ * 11 + hit.i * 7, hT * 1.3, 2 + hit.i) + 0.006 * noise(hQ * 15 + hit.i * 3, hT * 2.2, 9) : 0; }, color: (x, y) => { const c = pyrCol(x, y, 0); return mul(c, 0.78 + 0.22 * smooth(0, 0.08, -pyrF(x, y, 0))); } });
    const p5 = pyr[4], c5 = add(p5.T, mul(p5.a, p5.L * 0.66)); K1('kidney.pyramids', merge([pb, pf]), { ...WHITE, mat: 'kidney', ta: 0.12, tb: 0.06, rough: 0.32, cap: '#8A3A38', pin: [c5[0], c5[1], 0.06] });
    // сосочки: закруглённые верхушки с отверстиями собирательных протоков
    const pap = pyr.map(q => { const c = add(q.T, mul(q.a, 0.3)); return sculpt((x, y, z) => Math.max(pyrF(x, y, z), (hT - tP + 0.004) * 3, z - 0.1 + 0.085 * smooth(0.07, tP, hT)), { bounds: [c[0] - 0.75, c[1] - 0.75, -0.7, c[0] + 0.75, c[1] + 0.75, 0.1], cell: 0.046, lip: 2, ao: { r: 0.3, k: 0.25 }, color: (x, y, z) => { const c0 = pyrCol(x, y, z), por = z < 0.06 && hT < 0.09 ? smooth(0.17, 0.1, Math.hypot(((hQ * 5) % 1 + 1) % 1 - 0.5, ((z * 9) % 1 + 1) % 1 - 0.5)) : 0; return mixC(c0, hex('#7A3A38'), 0.7 * por); } }); });
    K1('kidney.papilla', merge(pap), { ...WHITE, mat: 'mucosa', tex: 'organ', ta: 0.12, tb: 0.06, rough: 0.3, cc: 0.4, cap: '#D9A392', pin: add(pyr[3].T, [0.12, 0.05, 0.1]) });
  }

  // ───────── фиброзная капсула: плёнка по наружной поверхности; на верхнем полюсе надрезана и отвёрнута полосой, под ней — голая кора
  await ctx.step('Почка: капсула, чашечки, лоханка');
  {
    const NU = 200, NV = 16, off = 0.04;
    // обход по контуру: латеральная дуга → верхний полюс → медиальный край → нижний полюс
    const Lb = 2 * th * (Rc + 3.5), Lc = PI * 3.2, Lm = 2 * th * (Rc - 3.5), Lt = Lb + 2 * Lc + Lm;
    const around = p => { let l = ((p % 1) + 1) % 1 * Lt; if (l < Lb) { const g = (l / Lb * 2 - 1) * th; return [g, [Math.cos(g), Math.sin(g)], g / th]; } l -= Lb; if (l < Lc) { const a = th + l / Lc * PI; return [th, [Math.cos(a), Math.sin(a)], 1]; } l -= Lc; if (l < Lm) { const g = (1 - 2 * l / Lm) * th; return [g, [-Math.cos(g), -Math.sin(g)], g / th]; } l -= Lm; const a = PI - th + l / Lc * PI; return [-th, [Math.cos(a), Math.sin(a)], -1]; };
    const pt = (p, phi) => { const [g, n, q] = around(p), R = rad(q) + off, Z = 2.7 * (1 - 0.1 * q * q) + off, c = [CX + Rc * Math.cos(g), Rc * Math.sin(g)], cp = Math.cos(phi), sp = Math.sin(phi); return { p: [c[0] + n[0] * R * cp, c[1] + n[1] * R * cp, -Z * sp], n: norm([n[0] * cp / R, n[1] * cp / R, -sp / Z]) }; };
    const p0 = 0.325, p1 = 0.45, width = u => 1.02 + 0.1 * noise(u * 3.1, 2, 5) - 0.12 * smooth(0.55, 1, u), start = p => { let f = 0; for (let k = 0; k < 24; k++) { const q = pt(p, f).p; if (Sn(q[0], q[1], q[2]) > 0.1) break; f += 0.05; } return f; }; // u: 0 — перегиб (p1), 1 — свободный край (p0)
    const geo = (P, N, C, I) => { const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', P], ['normal', N], ['color', C]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a), 3)); g.setIndex(I); return fixWinding(g); }, c1 = hex('#F6E7DA'), c2 = hex('#E3B9A8'), cv = hex('#B4473E');
    const ps = [...new Set([...Array.from({ length: NU + 1 }, (_, i) => i / NU), p0 - 1e-4, p0 + 1e-4, p1 - 1e-4, p1 + 1e-4])].sort((a, b) => a - b), phi0 = p => (p > p0 && p < p1 ? width((p1 - p) / (p1 - p0)) : start(p)), pos = [], nor = [], col = [], idx = [];
    ps.forEach((p, i) => { const f0 = phi0(p); for (let j = 0; j <= NV; j++) { const q = pt(p, mix(f0, PI / 2, j / NV)); pos.push(...q.p); nor.push(...q.n); col.push(...mixC(c1, c2, 0.4 + 0.5 * noise(q.p[0] * 0.8, q.p[1] * 0.8, q.p[2]))); if (i && j) { const A = i * (NV + 1) + j, B = A - 1, C = A - NV - 1, D = C - 1; idx.push(D, C, A, D, A, B); } } });
    K1('kidney.capsule', geo(pos, nor, col, idx), { ...WHITE, mat: 'membrane', opacity: 0.34, cc: 1, rough: 0.12, double: true, order: 4, pin: [...rim(-0.2, -0.12).slice(0, 2), 0.02] });
    // отвёрнутая полоса: от линии перегиба поднимается по касательной и закручивается наружу, как снятая кожура
    const FU = 64, FV = 22, len0 = 4.7, bend = u => 0.12 + 1.0 * u + 3.1 * u * u, curl = (u, v) => { const phi = v * width(u) * (1 - 0.1 * u), h = pt(p1, phi), e = pt(p1 - 0.004, phi), T = norm(sub(e.p, h.p)), n = 30; let x = 0, y = 0; for (let k = 0; k < n; k++) { const w = u * (k + 0.5) / n, a = bend(w) + 0.1 * noise(w * 3, v * 2.2, 7) * w; x += Math.cos(a) * u * len0 / n; y += Math.sin(a) * u * len0 / n; } const a = bend(u); return [add(add(h.p, mul(T, x)), mul(h.n, y)), norm(add(mul(h.n, Math.cos(a)), mul(T, -Math.sin(a))))]; };
    const P = [], N = [], C = [], I = []; for (const [o, sg] of [[0.011, 1], [-0.011, -1]]) { const b = P.length / 3; for (let i = 0; i <= FU; i++) for (let j = 0; j <= FV; j++) { const [q, n] = curl(i / FU, j / FV), v = smooth(0.05, 0.0, Math.abs(noise(i * 0.12, j * 0.2, 4))); P.push(...add(q, mul(n, o))); N.push(...mul(n, sg)); C.push(...mixC(mixC(c1, c2, 0.25 + 0.3 * noise(i * 0.12, j * 0.12, 1)), cv, 0.4 * v)); if (i && j) { const A = b + i * (FV + 1) + j, B = A - 1, D = A - FV - 1, E = D - 1; I.push(E, D, A, E, A, B); } } }
    const edgeP = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => pt(mix(from, to, i / n), 0).p), lip = (() => { let a = 0.6, b = 1; for (let i = 0; i <= 400; i++) { const p = 0.5 + 0.5 * i / 400; if (start(p) > 0.02) { a = p; break; } } for (let i = 0; i <= 400; i++) { const p = 1 - 0.5 * i / 400; if (start(p) > 0.02) { b = p; break; } } return [a, b]; })(), cut = o => ({ raw: true, radial: 7, color: () => c1, ...o });
    const lines = [tube(edgeP(p1, lip[0], 110), 0.04, cut()), tube(edgeP(lip[1], 1 + p0, 210), 0.04, cut()), tube(Array.from({ length: 61 }, (_, i) => curl(i / 60, 0)[0]), t => 0.04 - 0.012 * t, cut()), tube(Array.from({ length: 25 }, (_, i) => curl(1, i / 24)[0]), 0.026, cut()), tube(Array.from({ length: 61 }, (_, i) => curl(i / 60, 1)[0]), 0.022, cut()), tube([...Array.from({ length: 13 }, (_, i) => pt(p0, width(1) * i / 12).p), ...Array.from({ length: 40 }, (_, i) => { const p = mix(p0, p1, (i + 1) / 40); return pt(p, width((p1 - p) / (p1 - p0))).p; })], 0.024, cut())];
    K1('kidney.capsule', geo(P, N, C, I), { ...WHITE, mat: 'membrane', opacity: 0.82, rough: 0.2, cc: 0.8, order: 5 }); K1('kidney.capsule', merge(lines), { ...WHITE, mat: 'membrane', opacity: 1, rough: 0.2, cc: 0.8 });
  }

  // ───────── чашечки, лоханка, мочеточник: вскрытая полая система; клетчатка пазухи
  const J = { a: [-1.62, 2.62, -0.12], b: [-1.05, 0.5, -0.12], c: [-1.5, -2.5, -0.12] }, PV = [-2.35, -0.55, -0.12], uret = [[-4.45, -2.5, -0.15], [-4.85, -4.0, -0.15], [-4.8, -6.0, -0.15], [-4.45, -8.7, -0.15]];
  // на полюсах чашечки сложные: одна охватывает два сосочка; остальные — по одному
  const N3 = [0, 0, 1], cups = [[0, 1], [2], [3], [4], [5], [6], [7, 8]].map((ix, k) => { const q = ix.map(i => pyr[i]), two = q.length > 1, T = two ? lerp3(q[0].T, q[1].T, 0.5) : q[0].T, a = two ? norm(add(q[0].a, q[1].a)) : q[0].a, j = [J.a, J.a, J.b, J.b, J.c, J.c, J.c][k], far = add(T, mul(a, two ? -0.72 : -0.62)), w = two ? 0.42 : 0; return { T, a, q, k: k < 2 ? 0 : k < 4 ? 1 : 2, p: [add(T, mul(a, 0.4)), add(T, mul(a, 0.1)), add(T, mul(a, -0.24)), far, lerp3(far, j, 0.55), j], r: [[0.47 + w, 0.47], [0.49 + w, 0.49], [0.42 + w * 0.7, 0.42], [0.25, 0.25], [0.24, 0.24], [0.33, 0.33]] }; });
  const maj = [{ p: [J.a, [-1.95, 1.35, -0.12], PV], r: [0.36, 0.4, 0.56] }, { p: [J.b, [-1.6, 0.1, -0.12], PV], r: [0.34, 0.38, 0.5] }, { p: [J.c, [-1.95, -1.6, -0.12], PV], r: [0.36, 0.4, 0.56] }], pel = { p: [PV, [-3.0, -0.95, -0.12], [-3.75, -1.6, -0.14], uret[0], [-4.7, -3.3, -0.15]], r: [0.72, 0.78, 0.5, 0.33, 0.315] };
  const WALL = 0.105, thin = v => (Array.isArray(v) ? v.map(q => q - WALL) : v - WALL), pair = ({ p, r, a, T }) => [sweep(p, r, { seg: 14, far: 0.35, n: a ? N3 : undefined }), sweep(a ? [add(T, mul(a, 0.9)), ...p] : p, a ? [thin(r[0]).map(v => v + 0.03), ...r.map(thin)] : r.map(thin), { seg: a ? 17 : 14, far: 0.35, n: a ? N3 : undefined })];
  const grp = [cups, maj, [pel]].map(g => g.map(pair)), all = grp.flat(), outer = (x, y, z) => { let d = 9; for (const g of all) d = smin(d, g[0](x, y, z), 0.24); return d; };
  const which = (x, y, z) => { let m = 9, k = 0; grp.forEach((g, i) => { for (const s of g) { const d = s[0](x, y, z); if (d < m - 1e-4) { m = d; k = i; } } }); return k; };
  {
    const inner = (x, y, z) => { let d = 9; for (const g of all) d = smin(d, g[1](x, y, z), 0.08); return d; }, fold = (x, y, z) => 0.015 * noise(x * 4, y * 2, z * 4);
    const lim = (x, y, z) => Math.max(x < -3.4 ? dot(sub([x, y, z], [-4.66, -3.05, -0.15]), norm([-0.2, -1, 0])) : -9, x > -2.6 ? Sn(x, y, z) - 0.03 : -9), Z0 = 0.05;
    const f = (x, y, z) => { if (z > 0.3) return z; const o = outer(x, y, z), b = Math.max(o, lim(x, y, z), z - Z0 + 0.02); if (b > 0.22) return b; const d = Math.max(smax(o, 0.02 - inner(x, y, z) - fold(x, y, z), 0.02), lim(x, y, z), z - Z0 + 0.02); return d > 0.12 ? d : Math.max(d, 0.02 - pyrF(x, y, z)); };
    const [w1, w2, w3] = absColor(['#F4CDB0', '#F2C4A6', '#EDB99A']), lum = hex('#FFBE9E'), cut = hex('#F7DCC6'), cut2 = hex('#E8B79C');
    const g = sculpt(f, { bounds: [-5.1, -4.5, -1.1, 1.1, 4.7, 0.05], cell: 0.066, lip: 2, ao: false, color: (x, y, z) => { const c = y > -2 && x > -1.9 ? w1 : x > -2.4 ? w2 : w3; const v = smooth(0.05, 0.01, Math.abs(noise(x * 2.4, y * 1.5, z * 2.4 + 3))); return mixC(inner(x, y, z) < 0.06 ? mixC(c, lum, 0.75) : c, hex('#C86A5C'), 0.25 * v); } }), S = split(g, which);
    const fs = (x, y) => { const o = outer(x, y, Z0 - 0.06); if (o > 0.2) return o; return Math.max(o, 0.02 - inner(x, y, Z0 - 0.06), lim(x, y, 0), 0.02 - pyrF(x, y, 0)); }, SF = split(sheet(fs, { bounds: [-5.1, -4.6, 1.1, 4.8], cell: 0.036, z: Z0, skirt: 0.12, bevel: 0.022, color: (x, y) => mixC(cut2, cut, smooth(0, 0.035, -fs(x, y))) }), (x, y, z) => which(x, y, z)); for (const k in SF) S[k] = S[k] ? merge([S[k], SF[k]]) : SF[k];
    const o = { ...WHITE, mat: 'mucosa', tex: 'organ', ta: 0.1, tb: 0.06, cc: 0.7, cap: '#D9A890' }, c3 = cups[2];
    K1('kidney.calyx-minor', S[0], { ...o, pin: add(c3.T, [-0.1, 0.45, 0.1]) }); K1('kidney.calyx-major', S[1], { ...o, pin: [-1.88, -1.62, -0.36] }); K1('kidney.pelvis', S[2], { ...o, pin: [-2.95, -0.95, -0.5] }); K1('kidney.ureter', tubule(even([[-4.36, -2.38, -0.15], ...uret.slice(0).map((p, i) => (i ? p : [-4.62, -2.95, -0.15]))], 0.08), t => 0.3 - 0.03 * smooth(0, 0.12, t) + 0.01 * Math.sin(t * 40), { ca: '#F1C3A2', cb: '#DDA488', ci: '#FFC9A8', cr: '#F7DCC6', cn: '#E8B79C', wall: 0.36, cw: 0.3, amp: 0.004, radial: 30, win: [[0, 1, 50]], openStart: true, openEnd: true }), { ...o, pin: [-4.85, -5.4, 0.1] });
    // жировая клетчатка
    const fw = (x, y, z) => [lobes(noise(x * 1.7 + 3, y * 1.7, z * 1.7), 0.14), lobes(noise(x * 3.3, y * 3.3, z * 3.3 + 4), 0.18)], ff = (x, y, z) => { const s = Sn(x, y, z); if (s > 0.6) return s; const [a, b] = fw(x, y, z), d = smax(smax(s + 0.06, -3.75 - x + 0.25 * Math.sin(y * 2.3), 0.3), z + 0.16, 0.16) - 0.13 * a - 0.05 * b + 0.07; if (d > 0.4) return d; return smax(smax(d, 0.05 - outer(x, y, z), 0.1), 0.04 - Pf(x, y, z), 0.08); }, [f1, f2, f3] = absColor(['#FFDFA6', '#FBC478', '#FFEBCB']);
    K1('kidney.sinus-fat', sculpt(ff, { bounds: [-4.2, -4.2, -1.9, 0.9, 4.2, 0.1], cell: 0.115, lip: 2, ao: { r: 0.5, k: 0.28 }, aoTint: [1, 1.08, 1.2], color: (x, y, z) => { const [a, b] = fw(x, y, z); return mixC(f3, mixC(f2, f1, b), 0.25 + 0.75 * a); } }), { ...WHITE, mat: 'fat', tex: 'organ', ts: 0.5, ta: 0.12, tb: 0.1, pin: [-1.25, -0.45, 0.0] });
  }

  // ───────── сосуды почки
  await ctx.step('Почка: сосудистое дерево');
  {
    const gapU = pyr.slice(1).map((q, i) => (q.u + pyr[i].u) / 2), gaps = gapU.map((u, i) => { const a = pyr[i], b = pyr[i + 1], e = rim(u, DM), m = lerp3(add(a.T, mul(a.a, a.L * 0.24)), add(b.T, mul(b.a, b.L * 0.24)), 0.5), d = norm(sub([e[0], e[1], 0], m)), side = [-d[1], d[0], 0]; return { u, m, e: [e[0], e[1], 0], d, side }; });
    const Ha = [-3.45, 0.95, 0.26], Hv = [-3.55, 1.95, 0.42], way = [[[-2.85, 2.1, 0.36], [-2.45, 3.0, 0.3]], [[-2.7, 1.9, 0.38], [-1.75, 2.35, 0.4], [-1.0, 2.9, 0.26]], [[-2.4, 1.4, 0.4], [-1.25, 1.75, 0.38]], [[-2.45, 1.05, 0.4], [-1.3, 1.15, 0.38]], [[-3.0, 0.3, -0.75], [-2.1, -0.4, -1.05], [-0.95, -0.62, -0.55]], [[-3.05, 0.1, -0.8], [-2.3, -0.9, -1.1], [-1.1, -1.35, -0.7]], [[-3.1, 0.0, -0.8], [-2.6, -1.5, -1.1], [-1.55, -2.9, -0.75]], [[-3.15, -0.1, -0.8], [-2.8, -2.2, -1.1], [-1.75, -3.7, -0.95]]];
    const zz = 0.05, off = (g, k) => mul(g.side, k), art = [{ p: [[-7.3, 1.25, 0.1], [-6.0, 1.05, 0.25], [-4.6, 0.85, 0.32], Ha], r: [0.34, 0.33, 0.31, 0.26] }], vein = [{ p: [[-7.3, 2.75, 0.3], [-6.0, 2.5, 0.42], [-4.7, 2.2, 0.46], Hv], r: [0.44, 0.44, 0.41, 0.34] }];
    // каждая ветвь — непрерывная трубка от сегментарного сосуда до дуги; начальные участки сливаются гладким деревом
    const aT = [], aS = [], vS = [], gl = [], R = rng(77), cA = hex('#CF3E3A'), cV = hex('#4672B4'), cAd = hex('#A82C2C'), T = (list, p, r, c, o = {}) => list.push(tube(p, r, { radial: 7, step: 0.12, color: () => c, ...o }));
    const rA = t => mix(0.155, 0.066, smooth(0, 0.8, t)), rV = t => mix(0.185, 0.08, smooth(0, 0.8, t)), stub = (P, rf) => ({ p: P.filter((_, k) => k % 6 === 0 && k <= 36), r: t => (rf(t * 0.514) + 0.014) * (1 - 0.55 * smooth(0.7, 1, t)) });
    gaps.forEach((g, i) => { const line = (H, k, sh) => spline([H, ...way[i].map(p => add(p, sh)), add(add(g.m, off(g, k)), [0, 0, zz]), ...[1, 2, 3].map(j => add(add(lerp3(g.m, g.e, j / 3), off(g, k + 0.05 * Math.sin(j * 2.1 + i))), [0, 0, zz]))], 70), A = line(Ha, 0.075, [0, 0, 0]), V = line(Hv, -0.085, add(off(g, -0.17), [-0.04, 0.17, 0.08])); let km = 0; A.forEach((p, k) => { if (dist(p, g.m) < dist(A[km], g.m)) km = k; });
      art.push(stub(A, rA)); vein.push(stub(V, rV)); const part = (list, a, b) => list.push(tube(A.slice(a, b + 1), t => rA((a + (b - a) * t) / 70), { raw: true, radial: 9, color: () => cA })); part(aS, 6, km); part(aT, km - 1, 70); vS.push(tube(V.slice(6), t => rV((6 + 64 * t) / 70), { raw: true, radial: 9, color: () => cV })); });
    K1('kidney.artery', merge([vesselTree(art, { ca: '#D8453F', cb: '#B5302F', lumen: '#6E1618', cell: 0.086, k: 0.12, wall: 0.125 }), ...aS]), { ...WHITE, mat: 'artery', tex: 'organ', uv: false, ta: 0.15, tb: 0.06, flow: { len: 5, speed: 0.6, gain: 0.5 }, pin: [-5.4, 0.95, 0.62] });
    const vT = vesselTree(vein, { ca: '#4E7FC4', cb: '#355F9E', lumen: '#1E3358', cell: 0.09, k: 0.2, wall: 0.14 });
    const arcN = 14; pyr.forEach((q, i) => { const hi = i ? gapU[i - 1] : Math.min(1.88, q.u + 0.24), lo = i < 8 ? gapU[i] : Math.max(-1.97, q.u - 0.26), path = (a, b, d, z) => Array.from({ length: arcN + 1 }, (_, k) => { const t = k / arcN, u = mix(a, b, t), e = rim(u, d + 0.05 * Math.sin(t * 9 + i)); return [e[0], e[1], z]; }); // дуговые артерии концевые (не анастомозируют), дуговые вены — сплошные аркады
      if (i) T(aT, path(hi, mix(q.u, hi, 0.06), DM - 0.02, 0.075), [0.066, 0.055, 0.028], cA); if (i < 8) T(aT, path(lo, mix(q.u, lo, 0.06), DM - 0.02, 0.075), [0.066, 0.055, 0.028], cA); T(vS, path(hi, lo, DM + 0.13, 0.06), [i ? 0.074 : 0.024, 0.058, i < 8 ? 0.074 : 0.024], cV); });
    for (let s = u2s(-1.92); s < u2s(1.86); s += 0.42) { // междольковые артерии (между мозговыми лучами) с почечными тельцами
      const u = s2u(s + 0.02 + 0.07 * (R() - 0.5)), top = 0.16 + 0.3 * R(), lean = (R() - 0.5) * 0.02, p = [0, 0.25, 0.5, 0.75, 1].map((t, j) => { const e = rim(u + lean * t + (j ? (R() - 0.5) * 0.007 : 0), mix(DM - 0.03, top, t)); return [e[0], e[1], 0.03]; }); if (Sn(p[1][0], p[1][1], 0) < 0.25) continue; T(aT, p, [0.034, 0.026, 0.012], cA, { radial: 5, step: 0.12 }); const nn = rim(u, 0), side = [-nn[3], nn[2], 0], up = [nn[2], nn[3], 0], P = spline(p, 40);
      if (R() < 0.6) { const b = P[18 + Math.floor(R() * 8)], sg = R() < 0.5 ? 1 : -1; T(aT, [b, add(b, add(mul(up, 0.16), mul(side, 0.07 * sg))), add(b, add(mul(up, 0.4), mul(side, 0.09 * sg)))], [0.02, 0.015, 0.009], cA, { radial: 4, step: 0.15 }); }
      for (let k = 0; k < 7; k++) { const b = P[Math.min(39, 4 + Math.floor(k * 5 + R() * 5))], sg = R() < 0.5 ? 1 : -1, w = 0.055 + 0.06 * R(), e = add(b, add(mul(side, sg * w), mul(up, 0.02 + 0.05 * R()))); gl.push([[e[0], e[1], 0.022], 0.03 + 0.014 * R(), cAd]); aT.push(tube([b, add(lerp3(b, e, 0.6), mul(up, 0.015)), e], 0.008, { radial: 3, seg: 2, open: true, color: () => cA })); } }
    const g3 = gaps[3]; K1('kidney.arcuate', merge([...aT, dots(gl, 8, 6)]), { ...WHITE, mat: 'artery', ta: 0.15, flow: { len: 3, speed: 0.7, gain: 0.35 }, pin: add(lerp3(g3.m, g3.e, 0.75), add(off(g3, 0.075), [0, 0, 0.13])) });
    K1('kidney.vein', merge([vT, ...vS]), { ...WHITE, mat: 'vein', tex: 'organ', uv: false, ta: 0.15, tb: 0.06, flow: { len: 5, speed: 0.4, dir: -1, gain: 0.35, color: '#8FC0FF' }, pin: [-5.4, 2.36, 0.88] });
  }
  // моча: сосочек → чашечки → лоханка → мочеточник
  for (const c of cups) for (const q of c.q) ctx.flow({ id: 'kidney.pelvis', pts: [add(q.T, mul(q.a, -0.05)), ...c.p.slice(3, 5), ...maj[c.k].p, ...pel.p.slice(1, 4), ...uret.slice(1)].map(p => add(p, [KX, 0, 0.04])), n: 11, speed: 0.9, size: 0.055, spread: 0.13, color: '#FFD04A', shape: 'dot', glow: 0.55 });
  await nephron(ctx, N1, NX, WHITE);
  // ───────── лупа: участок коркового и мозгового вещества → нефрон
  {
    const e = rim(0.02, 0.95), c = [e[0] + KX, e[1], 0.32], r = 0.95, top = [NX - 4.68, 8.6, -1.62], bot = [NX - 4.35, -8.7, -1.62], dT = norm(sub(top, c)), dB = norm(sub(bot, c)), t1 = add(c, mul(norm([-dT[1], dT[0], 0]), r)), t2 = add(c, mul(norm([dB[1], -dB[0], 0]), r)), ring = Array.from({ length: 73 }, (_, i) => { const a = i / 72 * TAU; return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, c[2]]; });
    const xe = KX + 4.95, bend = (a, b) => { const t = (xe - a[0]) / (b[0] - a[0]); return [a, [xe, mix(a[1], b[1], t), a[2]], b]; }, q1 = bend(t1, top), q2 = bend(t2, bot);
    const ray = q => merge([tube(q.slice(0, 2), 0.022, { radial: 6, seg: 2 }), tube(q.slice(1), 0.022, { radial: 6, seg: 2 })]), g = merge([tube(ring, 0.05, { raw: true, radial: 8, open: true }), ray(q1), ray(q2)]);
    ctx.add('kidney.cortex', g, { part: 'участок под увеличением', partLat: 'Lobulus corticalis', mat: 'glow', color: '#8CCBE8', pickable: false, pin: [c[0], c[1] + r, c[2]] });
    const fan = new THREE.BufferGeometry(); fan.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...q1[1], ...q2[1], ...bot, ...top]), 3)); fan.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3)); fan.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 0.35, 0.35, 0.35, 0.35, 0.35, 0.35]), 3)); fan.setIndex([0, 1, 2, 0, 2, 3]);
    ctx.add('kidney.cortex', fan, { part: 'участок под увеличением', partLat: 'Lobulus corticalis', mat: 'glass', color: '#7FC4E4', opacity: 0.2, double: true, pickable: false, order: 6 });
  }
  ctx.set({ view: { az: 7, el: 6 } });
}
/** Приводит обход треугольников в соответствие с нормалями вершин. */
function fixWinding(g) { const p = g.attributes.position.array, n = g.attributes.normal.array, I = g.index.array; for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, u = [0, 1, 2].map(k => p[b + k] - p[a + k]), v = [0, 1, 2].map(k => p[c + k] - p[a + k]), m = cross(u, v); if (m[0] * (n[a] + n[b] + n[c]) + m[1] * (n[a + 1] + n[b + 1] + n[c + 1]) + m[2] * (n[a + 2] + n[b + 2] + n[c + 2]) < 0) { const q = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = q; } } return g; }
/** Увеличенный нефрон в «плашке» коркового и мозгового вещества. */
async function nephron(ctx, N1, NX, WHITE) {
  await ctx.step('Нефрон: канальцы');
  const G = [-1.35, 5.3, 0], Rb = 1.5, VD = norm([-0.84, -0.52, 0.12]), UD = norm([0.88, 0.47, 0.02]), VP = add(G, mul(VD, Rb)), UP = add(G, mul(UD, Rb)), MD = add(VP, mul(VD, 0.31));
  const rP = 0.325, rN = 0.1, rK = 0.235, rD = 0.25, CDx = 3.15; // тонкий сегмент петли втрое тоньше проксимального канальца, толстый восходящий — вдвое толще тонкого
  const pct = even([add(UP, mul(UD, 0.07)), add(UP, mul(UD, 0.6)), [0.75, 7.2, 0.45], [1.45, 7.8, 0.35], [2.2, 7.4, 0.2], [2.2, 6.7, 0.6], [1.45, 6.5, 0.85], [0.85, 5.9, 0.75], [1.2, 5.25, 0.7], [2.1, 5.45, 0.4], [2.45, 6.1, -0.35], [1.9, 6.9, -0.7], [1.1, 6.8, -0.8], [0.6, 6.1, -0.8], [1.0, 5.2, -0.8], [1.9, 5.0, -0.7], [2.4, 4.4, -0.05], [2.0, 3.85, 0.6], [1.2, 4.2, 0.75], [0.6, 4.5, 0.1], [0.45, 3.7, -0.4], [1.05, 3.2, -0.6], [1.9, 3.2, -0.4], [2.25, 2.55, 0.15], [1.6, 2.2, 0.45], [1.0, 2.35, 0.2], [0.72, 1.6, 0.05], [0.74, 0.6, 0], [0.8, -0.9, 0]], 0.17);
  const loop = even([[0.8, -0.85, 0], [0.8, -2.5, 0.02], [0.78, -5, 0], [0.74, -7.2, 0], [0.62, -7.95, 0], [0.34, -8.25, 0], [0.06, -7.95, 0], [-0.06, -7.2, 0], [-0.08, -5, 0.02], [-0.1, -2.4, 0], [-0.12, 0.2, 0.02], [-0.3, 1.5, 0.1], [-1.1, 2.75, 0.22], [-2.1, 3.55, 0.28], MD], 0.17);
  const dct = even([MD, [-3.12, 4.75, -0.28], [-3.22, 5.6, -0.4], [-2.95, 6.6, -0.05], [-2.2, 7.15, 0.62], [-1.4, 7.2, 0.72], [-1.0, 7.75, 0.5], [-1.6, 8.3, 0.35], [-2.5, 8.25, 0.1], [-2.95, 7.7, -0.3], [-2.3, 7.2, -0.6], [-1.4, 7.25, -0.62], [-0.75, 7.75, -0.4], [-0.2, 8.4, -0.1], [0.6, 8.6, -0.1], [1.4, 8.55, -0.3], [2.2, 8.5, -0.3]], 0.17);
  const aff = even([[-3.95, 6.1, -0.38], [-3.86, 6.0, 0.1], [-3.6, 5.6, 0.42], [-3.2, 5.12, 0.46], add(VP, [-0.12, 0.3, 0.26]), add(VP, [0.16, 0.16, 0.12])], 0.1), eff = even([add(VP, [0.18, -0.14, 0.12]), add(VP, [-0.04, -0.36, 0.3]), [-2.85, 3.75, 0.7], [-3.1, 3.05, 0.78], [-2.95, 2.3, 0.85], [-2.6, 1.55, 0.88]], 0.1);
  const cd = even([[2.15, 8.5, -0.3], [2.75, 8.4, -0.2], [CDx - 0.03, 7.9, -0.05], [CDx, 7.1, 0], [CDx, 5, 0], [3.2, 1, 0], [3.2, -4, 0], [3.1, -8.75, 0]], 0.25), rCD = t => mix(0.27, 0.36, smooth(0, 0.12, t)) + 0.14 * t;
  const st = [{ p: pct, r: rP, fix: (i, n) => pct[i][1] < 1.3 || i < 3 }, { p: loop, r: rK, fix: i => loop[i][1] < 1 }, { p: dct, r: rD, fix: (i, n) => i < 3 || i > n - 4 }, { p: aff, r: 0.2, fix: (i, n) => i > n - 7 }, { p: eff, r: 0.15, fix: i => i < 5 }, { p: cd, r: 0.36, fix: () => true }];
  relax(st, { it: 40, gap: 0.13, keep: (p, r, k) => { if (k < 3) { const v = sub(p, G), l = len(v), m = Rb + r + 0.07; if (l < m && dist(p, UP) > 0.75 && dist(p, MD) > 0.4) p = add(G, mul(v, m / l)); } return [clamp(p[0], -3.35, 2.6), Math.min(8.65, p[1]), clamp(p[2], -1.15, 1.15)]; } });

  // окна: участки, обращённые к зрителю и не закрытые другими канальцами
  const cover = (P, i, r) => { const p = P[i]; for (const s of st) for (let j = 0; j < s.p.length; j++) { if (s.p === P && Math.abs(j - i) < 9) continue; const q = s.p[j]; if (q[2] > p[2] + 0.12 && Math.hypot(q[0] - p[0], q[1] - p[1]) < (r + s.r) * 0.8) return true; } return Math.hypot(p[0] - G[0], p[1] - G[1]) < Rb && p[2] < 0; };
  const windows = (P, r, { max = 1.5, min = 0.75, gap = 0.5, ang = 52, a = 0, b = 1 }) => { const n = P.length, L = pathLength(P), ds = L / (n - 1), ok = P.map((_, i) => { const t = i / (n - 1); if (t < a || t > b) return false; const T = norm(sub(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)])); return Math.abs(T[2]) < 0.6 && !cover(P, i, r); }), W = []; for (let i = 0; i < n;) { if (!ok[i]) { i++; continue; } let j = i; while (j < n && ok[j]) j++; const l = (j - i) * ds; if (l > min) { const k = Math.max(1, Math.round(l / (max + gap))), w = l / k; for (let q = 0; q < k; q++) W.push([(i * ds + q * w + gap / 2) / L, (i * ds + (q + 1) * w - gap / 2) / L, ang]); } i = j; } return W; };
  const C = { pA: '#EBB09A', pB: '#C47C68', pI: '#FFC3A4', nA: '#9ADBC6', nB: '#66AE9C', kA: '#52ADA2', kB: '#2F766F', kI: '#9DEBD8', dA: '#B095D2', dB: '#7E62A8', dI: '#D9BDFA', cA: '#E8BE66', cB: '#BC8C3C', cI: '#FFDD8A' };
  const wP = windows(pct, rP, { max: 1.5, min: 0.8, gap: 0.45, ang: 54, a: 0.075, b: 0.97 }), wL = windows(loop, rK, { max: 2.3, min: 1, gap: 0.55, ang: 62, a: 0.02, b: 0.96 }), wD = windows(dct, rD, { max: 1.4, min: 0.7, gap: 0.4, ang: 54, a: 0.04, b: 0.97 });
  const pinOn = (P, W, r, k = 0.5) => { const w = W[Math.floor(W.length * k)] || [0.45, 0.55], p = at2(P, (w[1] + 0.012)); return add(p, [0, 0, r]); }, at2 = (P, t) => P[Math.round(clamp(t) * (P.length - 1))];
  N1('kidney.tubule-prox', tubule(even(pct, 0.06), t => rP * (1 - 0.1 * smooth(0.85, 1, t)) * (0.96 + 0.05 * Math.sin(t * 60)), { ca: C.pA, cb: C.pB, ci: C.pI, wall: 0.42, cw: 0.21, amp: 0.013, radial: 32, win: [[0, 0.055, 56], ...wP], openStart: true }), { ...WHITE, mat: 'mucosa', ta: 0.12, tb: 0.06, cc: 0.6, pin: pinOn(pct, wP, rP) });
  { const tY = y => { let b = 0; for (let i = loop.length - 1; i > 0; i--) if (loop[i][1] < y) { b = i / (loop.length - 1); break; } return b; }, tk = tY(-4.4), rL = t => (t < tk ? mix(rP * 0.9, rN, smooth(0, 0.04, t)) : mix(rN, rK, smooth(tk, tk + 0.025, t)));
    const kA = hex(C.kA), nA = hex(C.nA), ra = [0, 1, 2].map(i => kA[i] / nA[i]), p0 = hex(C.pA).map((v, i) => v / nA[i]); // тонкое колено светлее, толстое восходящее — насыщенно-бирюзовое
    N1('kidney.loop', tubule(even(loop, 0.075), rL, { ca: C.nA, cb: C.nB, ci: C.kI, cr: C.nA, wall: t => mix(t < 0.03 ? 0.4 : 0.24, 0.42, smooth(tk, tk + 0.03, t)), cw: 0.19, amp: 0.01, radial: 22, win: wL, tint: (t, c, inn) => { const k = smooth(tk - 0.005, tk + 0.03, t) * (inn ? 0.35 : 1), q = (inn ? 0 : 1) * (1 - smooth(0, 0.035, t)); return [0, 1, 2].map(i => c[i] * mix(1, ra[i], k) * mix(1, p0[i], q)); } }), { ...WHITE, mat: 'mucosa', ta: 0.12, tb: 0.06, cc: 0.6, pin: [-0.1, -1.4, rK] }); }
  const md = hex('#4C3488'); N1('kidney.tubule-dist', merge([tubule(even(dct, 0.06), t => rD * (1 + 0.12 * smooth(0.8, 1, t)), { ca: C.dA, cb: C.dB, ci: C.dI, wall: 0.3, cw: 0.17, amp: 0.012, radial: 28, win: wD, tint: (t, c) => mixC(c, md, 0.65 * (1 - smooth(0.012, 0.03, t))) }),
    ...[[[CDx + 0.37, 5.4, -0.06], [3.7, 5.75, -0.2], [4.0, 6.4, -0.25], [4.25, 7.0, -0.15]], [[CDx + 0.4, 2.3, -0.02], [3.75, 2.65, 0.05], [3.95, 3.3, 0.2], [4.3, 3.8, 0.1]]].map(p => tubule(even(p, 0.06), 0.22, { ca: C.dA, cb: C.dB, ci: C.dI, wall: 0.32, cw: 0.17, radial: 24, win: [[0.55, 1, 62]], openEnd: true }))]), { ...WHITE, mat: 'mucosa', ta: 0.12, tb: 0.06, cc: 0.6, pin: pinOn(dct, wD, rD, 0.4) });
  N1('kidney.duct', merge([tubule(even(cd, 0.07), rCD, { ca: C.cA, cb: C.cB, ci: C.cI, wall: 0.27, cw: 0.22, amp: 0.007, radial: 34, win: [[0.1, 0.19, 46], [0.25, 0.4, 48], [0.43, 0.63, 50], [0.66, 1, 54]], openEnd: true }), tubule(even([[3.56, -6.25, -0.1], [3.72, -5.4, -0.25], [3.85, -4.0, -0.3], [3.88, -2.6, -0.28]], 0.08), 0.3, { ca: C.cA, cb: C.cB, ci: C.cI, wall: 0.28, cw: 0.22, amp: 0.007, radial: 26, win: [[0.5, 1, 55]], openEnd: true })]), { ...WHITE, mat: 'mucosa', ta: 0.12, tb: 0.06, cc: 0.6, pin: [3.2, 0.95, 0.45] });

  // ───────── почечное тельце
  await ctx.step('Нефрон: клубочек и капсула');
  const Rt = 1.24, rc = 0.082, R = rng(5), hub = add(G, mul(VD, 0.95)), loops = []; {
    const dirs = []; for (let i = 0; i < 16; i++) { const y = 1 - (i + 0.5) / 8, r = Math.sqrt(1 - y * y), a = i * 2.39996 + 0.4; const d = [r * Math.cos(a), y, r * Math.sin(a)]; if (dot(d, VD) < 0.72) dirs.push(d); }
    for (const d0 of dirs) { const c = add(G, mul(d0, 0.71)), d = norm(add(d0, mul([R() - 0.5, R() - 0.5, R() - 0.5], 2.1))), e1 = norm(cross(d, [0.3, 0.8, 0.5])), e2 = cross(d, e1), rl = 0.45, turns = 1.9 + 0.8 * R(), nz = R() * 50, a0 = R() * TAU, P = [add(hub, mul([R() - 0.5, R() - 0.5, R() - 0.5], 0.3)), lerp3(hub, c, 0.55)], n = 50, sp = (be, a) => { const q = add(c, add(mul(d, rl * Math.cos(be)), add(mul(e1, rl * Math.sin(be) * Math.cos(a)), mul(e2, rl * Math.sin(be) * Math.sin(a))))); return add(q, [0.2 * noise(q[0] * 2.6 + nz, q[1] * 2.6, q[2] * 2.6), 0.2 * noise(q[0] * 2.6, q[1] * 2.6 + nz, q[2] * 2.6), 0.2 * noise(q[0] * 2.6, q[1] * 2.6, q[2] * 2.6 + nz)]); };
      for (let i = 0; i <= n; i++) { const u = i / n; P.push(sp(mix(2.5, 0.12, u), a0 + u * turns * TAU)); } for (let i = 1; i <= n; i++) { const u = 1 - i / n; P.push(sp(mix(2.5, 0.12, u), a0 + PI + u * turns * TAU)); }
      P.push(lerp3(hub, c, 0.5), add(hub, mul([R() - 0.5, R() - 0.5, R() - 0.5], 0.3))); loops.push({ p: spline(P, 105), r: rc }); }
    relax(loops, { it: 24, gap: 0.02, smoothK: 0.16, keep: p => { const v = sub(p, G), l = len(v); return l > Rt - rc ? add(G, mul(v, (Rt - rc) / l)) : p; } });
  }
  const gA = hex('#E2453C'), gB = hex('#A3283A'), beat = { wave: 'pulse', scale: [1.035, 1.035, 1.035], pivot: add(VP, [NX, 0, 0]) }, front = loops.map(l => l.p[52]).sort((a, b) => b[2] - a[2])[0];
  N1('kidney.glomerulus', merge(loops.map(l => tube(l.p, rc, { seg: 190, radial: 8, wobble: 0.08, color: t => mixC(gA, gB, smooth(0.15, 0.9, t)) }))), { ...WHITE, mat: 'artery', tex: 'organ', uv: false, ta: 0.15, tb: 0.08, cc: 0.7, rough: 0.26, flow: { len: 1.6, speed: 0.9, width: 0.45, color: '#FF9A80', gain: 0.35 }, pin: add(front, [0, 0, rc]), anim: beat });
  { // капсула Боумена: париетальный листок (вскрыт к зрителю) + подоциты висцерального листка
    const fr = norm([0.12, 0.16, 1]), nk = [add(G, mul(UD, 1.1)), UP, add(UP, mul(UD, 0.3))], o1 = sweep(nk, [0.68, 0.53, 0.45], { seg: 8, far: 1 }), o2 = sweep([nk[0], UP, add(UP, mul(UD, 0.9))], [0.52, 0.38, 0.345], { seg: 10, far: 1 }), hole = capsule(add(G, mul(VD, 1.2)), add(G, mul(VD, 1.8)), 0.4, 0.42), wv = p => 0.05 * noise(p[0] * 1.7, p[1] * 1.7, 3);
    const f = (x, y, z) => { const v = [x - G[0], y - G[1], z - G[2]], l = len(v), w = 0.03 * noise(x * 1.2, y * 1.2, z * 1.2), O = smin(l - Rb - w, o1(x, y, z), 0.25), In = smin(l - Rb + 0.12 - w, o2(x, y, z), 0.2); return smax(smax(Math.max(O, -In), dot(v, fr) - 0.36 - wv(v), 0.04), -hole(x, y, z), 0.05); };
    const [b1, b2, b3] = absColor(['#EBC49E', '#FFD6AE', '#C08E70']), shellG = sculpt(f, { bounds: [G[0] - 1.65, G[1] - 1.65, -1.65, G[0] + 2.05, G[1] + 1.65, 0.75], cell: 0.06, lip: 1.8, ao: { r: 0.5, k: 0.15 }, bump: (x, y, z) => 0.02 * smooth(0.25, 0, worley(x * 2.6, y * 2.6, z * 2.6)[0]), color: (x, y, z) => { const l = dist([x, y, z], G); const [p] = worley(x * 2.6, y * 2.6, z * 2.6); return mixC(l < Rb - 0.06 ? b2 : b1, b3, 0.6 * smooth(0.2, 0.1, p)); } });
    const pod = [], arms = [], pc = hex('#D9B4C6'), pd = hex('#9C6E9E'), used = []; for (const l of loops) for (let i = 6; i < l.p.length - 6; i += 3) { const p = l.p[i], v = sub(p, G), r = len(v); if (r < Rt * 0.8 || v[2] < -0.5 || used.some(q => dist(q, p) < 0.4)) continue; used.push(p); const n = norm(v), b = add(p, mul(n, rc + 0.035)), e1 = norm(cross(n, [0.2, 1, 0.3])), e2 = cross(n, e1), a0 = R() * TAU; pod.push([b, [0.062, 0.062, 0.062], pc], [add(b, mul(n, 0.028)), 0.036, pd]); for (let k = 0; k < 5; k++) { const a = a0 + k * TAU / 5 + 0.4 * (R() - 0.5), d = add(mul(e1, Math.cos(a)), mul(e2, Math.sin(a))), L = 0.2 + 0.08 * R(); arms.push(tube([b, add(add(b, mul(d, L * 0.55)), mul(n, -0.02)), add(add(b, mul(d, L)), mul(n, -0.1))], [0.024, 0.014, 0.007], { seg: 4, radial: 5, open: true, color: () => pc })); } }
    N1('kidney.bowman', shellG, { ...WHITE, mat: 'mucosa', ta: 0.12, tb: 0.06, cc: 0.6, cap: '#E0B894', pin: add(G, [0.35, -1.42, 0.3]) }); N1('kidney.bowman', merge([dots(pod, 9, 7), ...arms]), { ...WHITE, mat: 'mucosa', ta: 0.1, tb: 0.05, cc: 0.7, anim: beat });
  }
  { // артериолы (приносящая шире), юкстагломерулярные клетки с гранулами ренина, мезангий между артериолами
    const ar = { ca: '#DC4A42', cb: '#A82A2A', ci: '#F0A08C', cn: '#5E1A2A', cw: 0.12, amp: 0.011, radial: 22, wall: 0.3 }, wA = windows(aff, 0.2, { max: 1.2, min: 0.35, gap: 0.2, ang: 58, a: 0.08, b: 0.8 }), wE = windows(eff, 0.15, { max: 1.2, min: 0.35, gap: 0.2, ang: 58, a: 0.25, b: 0.95 });
    const jg = [], cg = hex('#F2C66A'), cj = hex('#E88A70'), n = aff.length; for (let i = 0; i < 26; i++) { const p = aff[n - 3 - Math.floor(R() * 5)], a = i * 2.4, d = norm([Math.cos(a), Math.sin(a) * 0.8, Math.sin(a * 1.7)]); jg.push([add(p, mul(d, 0.2)), 0.055 + 0.02 * R(), cj]); for (let k = 0; k < 2; k++) jg.push([add(p, mul(norm(add(d, [R() - 0.5, R() - 0.5, R() - 0.5])), 0.25)), 0.017, cg]); } const ms = hex('#D9A9B8'); for (let i = 0; i < 16; i++) jg.push([add(add(VP, mul(VD, 0.05)), mul([R() - 0.5, R() - 0.5, R() - 0.5], 0.36)), 0.055, ms]);
    N1('kidney.arterioles', merge([tubule(even(aff, 0.035), t => 0.2 + 0.03 * smooth(0.6, 0.85, t), { ...ar, win: wA }), tubule(even(eff, 0.035), 0.145, { ...ar, ca: '#C23A44', win: wE }), dots(jg, 8, 6)]), { ...WHITE, mat: 'artery', tex: 'organ', uv: false, ta: 0.12, tb: 0.05, pin: add(aff[Math.round(n * 0.35)], [0, 0.05, 0.22]) });
  }

  // ───────── сосуды плашки
  await ctx.step('Нефрон: сосуды и плашка');
  const red = hex('#DB463E'), vio = hex('#8C4C8E'), blu = hex('#4D7CC2'), grad = t => (t < 0.5 ? mixC(red, vio, smooth(0, 0.5, t)) : mixC(vio, blu, smooth(0.5, 1, t))), cap = [], wavy = (p, a, s) => p.map((q, i) => (i && i < p.length - 1 ? add(q, [a * noise(i * 1.3 + s, s, 1), 0, a * noise(i * 1.3 + s, s, 9)]) : q));
  const artI = [[-3.1, -0.36, -1.18], [-3.7, 0.0, -1.05], [-3.95, 0.9, -0.75], [-3.97, 2.0, -0.5], [-3.95, 4.0, -0.4], [-3.95, 6.2, -0.38], [-4.0, 8.75, -0.4]], arcA = [[-4.62, -0.75, -1.12], [-2, -0.2, -1.2], [1, -0.05, -1.2], [4.35, -0.45, -1.15]], arcV = [[-4.62, -1.25, -1.1], [-2, -0.66, -1.2], [1, -0.5, -1.22], [4.35, -0.9, -1.15]], venI = [[-3.5, -0.86, -1.16], [-4.1, -0.5, -1.08], [-4.34, 0.4, -0.95], [-4.36, 1.8, -0.8], [-4.34, 5, -0.75], [-4.36, 8.7, -0.7]];
  N1('kidney.arcuate', merge([tube(artI, [0.19, 0.18, 0.17, 0.15, 0.1], { radial: 14, step: 0.12 }), tube(arcA, 0.21, { radial: 14, step: 0.15 }), tube([[-3.96, 7.6, -0.4], [-3.6, 8.0, -0.7], [-3.2, 8.5, -1.0]], [0.1, 0.09, 0.05], { radial: 9 }), tube([[-3.96, 2.4, -0.45], [-3.6, 2.2, -0.9], [-3.3, 2.5, -1.2]], [0.1, 0.09, 0.05], { radial: 9 })]), { part: 'дуговая и междольковая артерии у нефрона', partLat: 'Arteria arcuata et arteria corticalis radiata', mat: 'artery', flow: { len: 4, speed: 0.7, gain: 0.5 }, pin: [-3.95, 3.2, -0.22] });
  N1('kidney.vein', merge([tube(venI, [0.23, 0.22, 0.2, 0.14], { radial: 14, step: 0.12 }), tube(arcV, 0.26, { radial: 14, step: 0.15 })]), { part: 'дуговая и междольковая вены у нефрона', partLat: 'Vena arcuata et vena corticalis radiata', mat: 'vein', flow: { len: 4, speed: 0.4, dir: -1, gain: 0.35, color: '#8FC0FF' }, pin: [-4.34, 6.4, -0.55] });
  { // прямые сосуды: нисходящие (красные) → шпилька → восходящие (синие), «лестница» капилляров
    const e = eff[eff.length - 1], trunk = spline([e, [-2.1, 0.95, 0.88], [-1.2, 0.62, 0.86], [0.1, 0.42, 0.72], [1.2, 0.34, 0.52], [2.0, 0.12, 0.36]], 40), hair = [[-0.58, -0.92, -6.4, 0.3], [0.24, 0.5, -7.1, 0.34], [1.3, 1.62, -5.6, 0.18], [2.05, 2.38, -3.9, 0.1], [-1.5, -1.8, -4.6, 0.05]], onT = x => trunk.reduce((m, q) => (Math.abs(q[0] - x) < Math.abs(m[0] - x) ? q : m));
    cap.push(tube(trunk, [0.135, 0.12, 0.1, 0.085, 0.066], { raw: true, radial: 9, color: t => mixC(red, vio, 0.25 * t) }));
    hair.forEach(([a, b, y, z], k) => { const q0 = onT(a - 0.22), dn = [q0, [a - 0.04, q0[1] - 0.22, mix(q0[2], z, 0.35)], ...[-0.6, -2, -3.4, -4.8, -6.2].filter(v => v > y + 0.6).map(v => [a, v, z]), [a + (b - a) * 0.1, y + 0.25, z]], up = [[a + (b - a) * 0.5, y, z], [b - (b - a) * 0.1, y + 0.25, z], ...[-6.2, -4.8, -3.4, -2].filter(v => v > y + 0.6).map(v => [b, v, z]), [b, -0.75, z * 0.4], [b - 0.05, -0.55, -0.6], [b - 0.1, -0.6, -1.1]], P = wavy(spline([...dn, ...up], 90), 0.07, k * 5); cap.push(tube(P, t => 0.062 + 0.014 * smooth(0.45, 0.6, t), { seg: 200, radial: 8, color: grad })); for (let q = y + 0.6 + 0.5 * R(), s = 0; q < -1; q += 0.42 + 0.7 * R(), s++) { const t = clamp((q - y) / (-0.8 - y)); cap.push(tube([[a, q, z], [(a + b) / 2, q + 0.24 * (R() - 0.5), z + 0.09 * (s & 1 ? 1 : -1)], [b, q + 0.4 * (R() - 0.5), z]], 0.03, { seg: 5, radial: 6, open: true, color: u => mixC(mixC(red, vio, 0.35 + 0.4 * (1 - t)), blu, u * 0.6) })); } });
    // околоканальцевая сеть: капилляры, оплетающие извитые канальцы
    const field = p => clamp((p[1] - 2.2) / 5.6 + 0.12 * noise(p[0], p[1], p[2])), net = (P, r, s0, per) => { const F = frames(P), n = P.length, pt = (i, a, l) => add(P[i], add(mul(F[i].n, Math.cos(a) * l), mul(F[i].b, Math.sin(a) * l))), ph = []; for (let k = 0; k < per; k++) { const A = i => k * TAU / per + s0 + i * 0.045 * (k & 1 ? -1 : 1) + 1.5 * noise(i * 0.09, k * 7 + s0, 2), q = P.map((_, i) => pt(i, A(i), r + 0.05 + 0.025 * noise(i * 0.4, k, s0))); ph.push(A); cap.push(tube(q, t => 0.034 + 0.008 * Math.sin(t * 90 + k), { seg: n * 2, radial: 6, color: (_, p) => grad(field(p)) })); }
      for (let i = 4; i < n - 4; i += 5 + Math.floor(R() * 5)) { const k = Math.floor(R() * per), a = ph[k](i), b0 = ph[(k + 1) % per](i + 3), b = a + ((b0 - a) % TAU + TAU + PI) % TAU - PI, q = Array.from({ length: 7 }, (_, j) => pt(Math.min(n - 1, i + Math.round(j / 2)), mix(a, b, j / 6), r + 0.045)); cap.push(tube(q, 0.024, { seg: 10, radial: 5, open: true, color: (_, p) => grad(field(p)) })); } };
    net(pct.slice(4, -8), rP, 1, 2); net(dct.slice(6, -3), rD, 5, 2);
    const onP = (y, z) => { const c = pct.filter(p => p[1] < y + 0.25 && p[1] > y - 0.25).sort((a, b) => a[0] - b[0])[0] || pct[pct.length - 9]; return [c[0] - rP - 0.02, c[1], c[2] + z]; }, pA = onP(2.4, 0.1), pB = onP(3.7, 0);
    cap.push(...[[lerp3(eff[eff.length - 9], e, 0.3), [-2.1, 2.0, 1.02], [-1.0, 2.35, 0.95], [0.0, 2.3, 0.75], pA], [[-1.0, 2.35, 0.95], [-0.45, 2.75, 0.85], [-0.1, 3.35, 0.45], pB]].map(p => tube(p, [0.08, 0.055, 0.036], { radial: 7, step: 0.1, color: (_, q) => grad(field(q) * 0.8) })), tube([[-2.9, 7.6, -0.62], [-3.4, 7.5, -0.85], [-4.3, 7.0, -0.75]], [0.04, 0.07, 0.09], { radial: 7, step: 0.1, color: () => blu }), tube([[0.3, 3.9, -0.75], [-1.2, 3.1, -1.1], [-3, 2.9, -1.05], [-4.3, 2.4, -0.85]], [0.04, 0.06, 0.08, 0.09], { radial: 7, step: 0.1, color: t => mixC(vio, blu, smooth(0, 0.5, t)) }));
    N1('kidney.vasa-recta', merge(cap), { ...WHITE, mat: 'artery', tex: 'organ', uv: false, ta: 0.1, tb: 0.05, flow: { len: 2.2, speed: 0.6, width: 0.4, color: '#FFB0A0', gain: 0.22 }, pin: [-0.58, -3.0, 0.38] });
  }
  { // плашка: корковая и мозговая зоны, капсула сверху, граница зон
    const slab = pts => { const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 3, curveSegments: 4 }); g.translate(0, 0, -1.85); return prepG(g); }, wave = x => -0.2 + 0.12 * Math.sin(x * 1.1) + 0.05 * Math.sin(x * 2.7), row = (a, b, n, fy) => Array.from({ length: n + 1 }, (_, i) => { const x = mix(a, b, i / n); return [x, fy(x)]; }), topY = x => 9.2 - 0.022 * x * x, botY = x => -9.1 + 0.02 * x * x;
    const cor = slab([...row(-4.55, 4.55, 30, x => wave(x) + 0.04), ...row(4.65, -4.65, 24, topY)]), med = slab([...row(-4.2, 4.2, 20, botY), ...row(4.5, -4.5, 30, x => wave(x) - 0.04)]);
    N1('kidney.cortex', merge([cor]), { part: 'корковая зона нефрона', partLat: 'Cortex renalis', mat: 'glass', color: '#FFC6B4', opacity: 0.29, order: -4, pin: [-0.4, 9.0, -1.6] }); N1('kidney.pyramids', med, { part: 'мозговая зона нефрона', partLat: 'Medulla renalis', mat: 'glass', color: '#DC6A78', opacity: 0.3, order: -4, pin: [1.9, -7.6, -1.6] });
    N1('kidney.cortex', merge([tube(row(-4.55, 4.55, 60, wave).map(p => [p[0], p[1], -1.6]), 0.028, { raw: true, radial: 6, color: () => hex('#F2C6A8') }), tube(row(-4.65, 4.65, 40, x => topY(x) + 0.1).map(p => [p[0], p[1], -1.77]), 0.075, { raw: true, radial: 8, color: () => hex('#F3E4D4') })]), { ...WHITE, part: 'корковая зона нефрона', partLat: 'Cortex renalis', mat: 'membrane', opacity: 1, pickable: false });
  }

  // ───────── потоки: кровь, фильтрат, моча
  const w = p => p.map(q => add(q, [NX, 0, 0])), thin = (p, k) => p.filter((_, i) => i % k === 0 || i === p.length - 1), toUP = d => { const a = add(G, mul(norm(d), 1.36)); return [a, add(G, mul(norm(add(norm(d), mul(UD, 0.9))), 1.37)), add(G, mul(UD, 1.42))]; };
  const near = loops.map((l, i) => [l.p.reduce((s, q) => s + q[2], 0) / l.p.length, i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; k < 5; k++) { const l = loops[near[k][1]].p; ctx.flow({ id: 'kidney.glomerulus', pts: w([...thin(aff, 3), ...thin(l, 2), ...thin(eff, 3)]), n: 26, speed: 1.5, size: 0.085, spread: 0.02, color: '#F0463C', shape: 'rbc', wave: 'pulse', glow: 0.45 }); }
  for (const d of [[0.1, 1, 0.35], [-0.6, 0.6, 0.6], [0.3, -0.9, 0.5]]) ctx.flow({ id: 'kidney.bowman', pts: w([...toUP(d), ...pct.slice(0, 6)]), n: 14, speed: 0.9, size: 0.045, spread: 0.06, color: '#FFE27A', shape: 'dot', glow: 0.8 });
  ctx.flow({ id: 'kidney.tubule-prox', pts: w(thin(pct, 1)), n: 90, speed: 1.1, size: 0.058, spread: 0.12, color: '#FFDF6E', shape: 'dot', glow: 0.7 });
  ctx.flow({ id: 'kidney.loop', pts: w(loop), n: 64, speed: 1.0, size: 0.046, spread: 0.045, color: '#FFDF6E', shape: 'dot', glow: 0.7 });
  ctx.flow({ id: 'kidney.tubule-dist', pts: w(dct), n: 40, speed: 0.9, size: 0.05, spread: 0.08, color: '#FFD456', shape: 'dot', glow: 0.7 });
  ctx.flow({ id: 'kidney.duct', pts: w(cd), n: 54, speed: 0.9, size: 0.07, spread: 0.2, color: '#FFC23A', shape: 'dot', glow: 0.55 });
}
/** ExtrudeGeometry → индексированная геометрия с цветом. */
const prepG = g => { const n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); g.deleteAttribute('uv'); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i)); g.clearGroups(); return g; };
