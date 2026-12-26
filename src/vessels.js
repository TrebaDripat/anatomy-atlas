// Сосудистая система: артерии, вены, лёгочный круг. Каждый сосуд — гладкая трубка с адаптивным шагом и раструбом у корня;
// магистральные узлы (дуга, бифуркации, слияния) — SDF-скульптура, внутрь которой уходят концы трубок, поэтому стыков не видно.
// uv.v = расстояние от сердца по ходу сосуда: волна потока непрерывно проходит через границы структур (вены — dir:-1).
import { tucked } from './tuck.js';
import { THREE, clamp, mix, smooth, add, sub, mul, dot, cross, len, norm, lerp3, dist, flipX, rng, noise, spline, pathLength, frames, smin, union, ellipsoid, project, gradient, sculpt, mirrorGeom } from './kernel.js';
import { VERT, BONY, ORGANS, spineZ, thoraxSDF, ribPath, diaphragmY, abdomenSDF, cranialCavity, bodySDF, breathe } from './landmarks.js';

const EXP = [0, 0, 16];                                                  // в разнесённом виде дерево сосудов остаётся цельным
const W = { width: 0.36, gain: 0.42 }, SURF = { explode: EXP, tb: 0.07, ta: 0.4, ts: 0.34 };  // мелкий рельеф приглушён: стенка гладкая, влажная
const ART = { mat: 'artery', ...SURF, flow: { len: 14, speed: 0.7, color: '#FF8A6A', ...W } }, VEN = { mat: 'vein', ...SURF, flow: { len: 14, speed: 0.4, color: '#7FB4FF', dir: -1, ...W } };
const PUL = { mat: 'vein', ...SURF, flow: { len: 14, speed: 0.7, color: '#7FB4FF', ...W } }, PUV = { mat: 'artery', ...SURF, flow: { len: 14, speed: 0.4, color: '#FF8A6A', dir: -1, ...W } };
const BREATH = { wave: 'breath', morph: true }, PULSE = [BREATH, { wave: 'pulse', morph: true }];

// ───────── сосуд как кривая с радиусом
const REG = [];                                                          // реестр построенных кривых
const herm = (r, f) => { const k = r.length - 1, i = Math.min(k - 1, Math.floor(f)), u = f - i, u2 = u * u, u3 = u2 * u, a = r[i], b = r[i + 1], m0 = i ? (b - r[i - 1]) / 2 : b - a, m1 = i < k - 1 ? (r[i + 2] - a) / 2 : b - a; return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * b + (u3 - u2) * m1; };
const pick = (a, f) => { const i = Math.min(a.length - 2, Math.floor(f)); return mix(a[i], a[i + 1], f - i); };
// Расталкивание: новые кривые (вены) обходят уже построенные крупные сосуды из AV — пространственного хеша точек [x,y,z,r]
let AV = null; const HC = 1.3, hk = (a, b, c) => (Math.floor(a / HC) + 64) * 65536 + Math.floor(b / HC) * 256 + Math.floor(c / HC) + 64;
const MIRR = /^(carotid-(ext|int)|vertebral|brachial|radial|ulnar|iliac-(ext|int)|femoral-a|popliteal|tib-|fibular)/;
function avoidSet(re) { const g = new Map(), put = (x, y, z, r) => { const k = hk(x, y, z), l = g.get(k); if (l) l.push([x, y, z, r]); else g.set(k, [[x, y, z, r]]); }; for (const { tag, v } of REG) if (re.test(tag) && Math.max(v.R[0], v.R[v.R.length >> 1]) > 0.07) v.p.forEach((p, i) => { put(p[0], p[1], p[2], v.R[i]); if (MIRR.test(tag)) put(-p[0], p[1], p[2], v.R[i]); }); return g; }
function dodge(p, rf, s, L) {
  const n = p.length - 1, D = p.map(() => [0, 0, 0]), w = s.map(a => smooth(0.15, 1.1, Math.min(a, L - a))); let any = false;
  for (let it = 0; it < 7; it++) {
    for (let i = 1; i < n; i++) { if (!w[i]) continue; const r = rf(s[i] / L), q = add(p[i], D[i]); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) { const l = AV.get(hk(q[0] + a * HC, q[1] + b * HC, q[2] + c * HC)); if (l) for (const o of l) { if (o[3] < r * 0.42) continue; const dx = q[0] - o[0], dy = q[1] - o[1], dz = q[2] - o[2], d = Math.hypot(dx, dy, dz), m = r + o[3] + 0.05; if (d < m) { const k = (m - d) / (d || 1) * w[i] * 0.6; D[i][0] += dx * k; D[i][1] += dy * k; D[i][2] += dz * k; any = true; } } } }
    if (!any) return p; if (it < 6) for (let u = 0; u < 3; u++) { const E = D.map(d => d.slice()); for (let i = 1; i < n; i++) for (let c = 0; c < 3; c++) D[i][c] = E[i][c] * 0.5 + (E[i - 1][c] + E[i + 1][c]) * 0.25; }
  }
  return p.map((q, i) => add(q, D[i]));
}
/** pts, r: число | массив по длине | t⇒r. o: wig [амплитуда, длина волны], valves — шаг клапанных вздутий, v0 — путь от сердца до начала, seed. */
function curve(pts, r, o = {}) {
  const rf = typeof r === 'function' ? r : Array.isArray(r) ? t => herm(r, clamp(t) * (r.length - 1)) : () => r;
  const L0 = pathLength(pts), rm = Math.min(rf(0), rf(0.5), rf(1)), n = clamp(Math.ceil(L0 / Math.max(0.1, rm * 0.8)), 6, 220), sd = (o.seed || 1) * 7.31;
  let p = spline(pts, n);
  if (o.wig) { const [A, W] = o.wig; let acc = 0; const q = p.map((a, i) => { if (i) acc += dist(p[i - 1], a); const e = Math.min(1, 4 * Math.min(i, n - i) / n), T = norm(sub(p[Math.min(n, i + 1)], p[Math.max(0, i - 1)])), f = acc / W; let d = [noise(f, sd, 0.3) * 2, noise(f, sd, 5.7) * 2, noise(f, sd, 9.1) * 2]; d = sub(d, mul(T, dot(d, T))); return add(a, mul(d, A * e)); }); for (let i = 1; i < n; i++) p[i] = o.on ? o.on(q[i]) : q[i]; if (o.on) for (let k = 0; k < 4; k++) { const e = p.slice(); for (let i = 1; i < n; i++) p[i] = add(mul(e[i], 0.5), mul(add(e[i - 1], e[i + 1]), 0.25)); } }
  const s = [0], meas = () => { for (let i = 1; i <= n; i++) s[i] = s[i - 1] + dist(p[i - 1], p[i]); return s[n]; }; let L = meas(); if (AV && !o.twig && rm > 0.055) { p = dodge(p, rf, s, L); L = meas(); }
  const R = s.map(a => { let k = rf(a / L); if (o.valves) { const f = a / o.valves + noise(a * 0.13, sd, 2.2) * 0.5, u = f - Math.floor(f); k *= 1 + 0.17 * Math.exp(-(((u - 0.5) * o.valves / 0.42) ** 2)) - 0.1 * Math.exp(-((((u - 0.5) * o.valves - 0.62) / 0.3) ** 2)); } return k; });
  const v = { p, R, s, L, v0: o.v0 || 0, o, idx: t => clamp(t) * n };
  v.at = t => { const f = v.idx(t), i = Math.min(n - 1, Math.floor(f)); return lerp3(p[i], p[i + 1], f - i); };
  v.tan = t => { const i = clamp(Math.round(v.idx(t)), 0, n); return norm(sub(p[Math.min(n, i + 1)], p[Math.max(0, i - 1)])); };
  v.rad = t => pick(R, v.idx(t)); v.sAt = t => pick(s, v.idx(t));
  v.near = q => { let b = 1e9, k = 0; for (let i = 0; i <= n; i++) { const d = dist(p[i], q); if (d < b) { b = d; k = i; } } return k / n; };
  return v;
}

/** SDF трубки вдоль гладкой (эрмитовой) кривой через pts с радиусами rs: без граней ломаной. flat — сплющивание вдоль Z. near(x,y,z) ⇒ [расстояние, сегмент, доля]. */
function strand(pts, rs, flat = 1) {
  const n = pts.length - 1, X = new Float64Array(pts.flat()), R = new Float64Array(rs), G = new Float64Array(X.length), mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], rm = Math.max(...rs), far = 1.3 + rm, res = [0, 0, 0];
  for (let i = 0; i <= n; i++) for (let c = 0; c < 3; c++) { const a = Math.max(0, i - 1), b = Math.min(n, i + 1); G[i * 3 + c] = (X[b * 3 + c] - X[a * 3 + c]) / (b - a); mn[c] = Math.min(mn[c], X[i * 3 + c]); mx[c] = Math.max(mx[c], X[i * 3 + c]); }
  const near = (x, y, z) => {
    const qx = Math.max(mn[0] - x, x - mx[0], 0), qy = Math.max(mn[1] - y, y - mx[1], 0), qz = Math.max(mn[2] - z, z - mx[2], 0), q = Math.sqrt(qx * qx + qy * qy + qz * qz); if (q > far) { res[0] = q - rm; return res; }
    let b = 1e18, k = 0, h = 0;
    for (let i = 0, j = 0; i < n; i++, j += 3) { const ex = X[j + 3] - X[j], ey = X[j + 4] - X[j + 1], ez = X[j + 5] - X[j + 2], px = x - X[j], py = y - X[j + 1], pz = z - X[j + 2]; let u = (px * ex + py * ey + pz * ez) / (ex * ex + ey * ey + ez * ez + 1e-12); u = u < 0 ? 0 : u > 1 ? 1 : u; const dx = px - ex * u, dy = py - ey * u, dz = pz - ez * u, d = dx * dx + dy * dy + dz * dz; if (d < b) { b = d; k = i; h = u; } }
    let ox = 0, oy = 0, oz = 0;
    for (let it = 0; it < 3; it++) {
      const j = k * 3, u = h, u2 = u * u, u3 = u2 * u, a = 2 * u3 - 3 * u2 + 1, c = u3 - 2 * u2 + u, e = 3 * u2 - 2 * u3, f = u3 - u2, da = 6 * u2 - 6 * u, dc = 3 * u2 - 4 * u + 1, df = 3 * u2 - 2 * u;
      ox = x - (a * X[j] + c * G[j] + e * X[j + 3] + f * G[j + 3]); oy = y - (a * X[j + 1] + c * G[j + 1] + e * X[j + 4] + f * G[j + 4]); oz = z - (a * X[j + 2] + c * G[j + 2] + e * X[j + 5] + f * G[j + 5]); if (it === 2) break;
      const tx = da * (X[j] - X[j + 3]) + dc * G[j] + df * G[j + 3], ty = da * (X[j + 1] - X[j + 4]) + dc * G[j + 1] + df * G[j + 4], tz = da * (X[j + 2] - X[j + 5]) + dc * G[j + 2] + df * G[j + 5]; let w = u + (ox * tx + oy * ty + oz * tz) / (tx * tx + ty * ty + tz * tz + 1e-12);
      if (w < 0 && k > 0) { k--; w = Math.max(0, 1 + w); } else if (w > 1 && k < n - 1) { k++; w = Math.min(1, w - 1); } h = w < 0 ? 0 : w > 1 ? 1 : w;
    }
    const r = herm(R, k + h), l2 = ox * ox + oy * oy + oz * oz; res[1] = k; res[2] = h;
    if (flat === 1) res[0] = Math.sqrt(l2) - r; else { const rz = r * flat, w = Math.max(0, l2 - oz * oz), k0 = Math.sqrt(w / (r * r) + oz * oz / (rz * rz)), k1 = Math.sqrt(w / r ** 4 + oz * oz / rz ** 4); res[0] = k1 < 1e-9 ? -rz : k0 * (k0 - 1) / k1; }
    return res;
  };
  return { near, f: (x, y, z) => near(x, y, z)[0] };
}

// ───────── сетка: накопитель трубок и скульптурных узлов одной структуры
export const registry = () => REG;
function net(tag = '') {
  const P = [], N = [], C = [], U = [], RR = [], I = []; let nv = 0;
  const M = {
    /** Вывести кривую трубкой. o: flare — раструб у корня, rootR — радиус материнского сосуда, flat [коэф., нормаль], tip — сужение конца. */
    tube(v, o = {}) {
      const { p, R, s, L } = v, n = p.length - 1, rm = Math.max(...R), tw = o.twig || o.cr, rad = rm > 0.8 ? 24 : rm > 0.45 ? 16 : rm > 0.28 ? 12 : rm > 0.17 ? 9 : rm > 0.1 ? 7 : rm > (tw ? 0.065 : 0.05) ? 5 : 4, fl = o.flat ? o.flat[0] : 1;
      const f0 = o.flare ?? 0, f1 = o.flareEnd ?? 0, a0 = o.rootR || 0, a1 = o.endR || 0, tip = o.tip ?? 0, r0 = R[0], r1 = R[n];
      const rr = i => { let k = R[i]; if (f0) k *= 1 + f0 * Math.exp(-Math.max(0, s[i] - a0 * 0.9) / (r0 * 0.75)); if (f1) k *= 1 + f1 * Math.exp(-Math.max(0, L - s[i] - a1 * 0.9) / (r1 * 0.75)); if (tip) k *= 1 - tip * smooth(L - Math.min(L * 0.5, r1 * 14), L, s[i]); return k; };
      const T = p.map((_, i) => norm(sub(p[Math.min(n, i + 1)], p[Math.max(0, i - 1)]))), keep = [0], aMax = tw ? (rm > 0.1 ? 0.97 : rm > 0.05 ? 0.955 : 0.93) : rm > 0.09 ? 0.978 : rm > 0.05 ? 0.965 : 0.94; let k = 0;
      for (let i = 1; i <= n; i++) { const ra = rr(k), rb = rr(i), near = (f0 && s[i] < a0 + r0 * 3) || (f1 && L - s[i] < a1 + r1 * 3); if (i === n || dot(T[k], T[i]) < aMax || s[i] - s[k] > (near ? Math.max(0.05, r0 * (rm > 0.09 ? 0.8 : 2.5)) : clamp(R[i] * 4.5, 1.7, 2.8)) || Math.abs(rb / ra - 1) > (o.valves ? 0.13 : 0.4)) { keep.push(i); k = i; } }
      const path = keep.map(i => p[i]), fr = frames(path, o.flat?.[1]), rings = keep.map((i, j) => ({ p: p[i], f: fr[j], r: rr(i), s: s[i], k: 0 }));
      const cap = (g, q) => (rm > 0.16 ? [0.55, 0.9, 0.998] : rm > 0.07 ? [0.75, 0.998] : [0.998]).map(z => ({ ...g, p: add(g.p, mul(g.f.t, q * g.r * z * 0.8)), r: g.r * Math.sqrt(1 - z * z), s: g.s + q * g.r * z, k: q * z }));
      if (a0) { if (rm > 0.07) rings.unshift(cap(rings[0], -1).at(-1)); } else rings.unshift(...cap(rings[0], -1).reverse()); if (a1) rings.push(cap(rings[rings.length - 1], 1).at(-1)); else rings.push(...cap(rings[rings.length - 1], 1));
      for (let i = 0; i < rings.length; i++) {
        const g = rings[i], a = rings[Math.max(0, i - 1)], b = rings[Math.min(rings.length - 1, i + 1)], sl = g.k ? 0 : clamp((b.r - a.r) / (dist(a.p, b.p) || 1), -1, 1);
        const sh = (1 - (a0 ? 0.42 * Math.exp(-Math.max(0, g.s - a0) / (r0 * 1.1 + 0.02)) : 0)) * (1 - (a1 ? 0.42 * Math.exp(-Math.max(0, L - g.s - a1) / (r1 * 1.1 + 0.02)) : 0)) * (1 + 0.07 * noise(g.p[0] * 0.45, g.p[1] * 0.45, g.p[2] * 0.45));
        for (let j = 0; j <= rad; j++) {
          const w = j / rad * Math.PI * 2, c = Math.cos(w), q = Math.sin(w), { n: e, b: h, t } = g.f, c1 = c / fl, l = Math.hypot(c1, q) || 1, kk = Math.sqrt(1 - g.k * g.k), m = norm([0, 1, 2].map(x => (e[x] * c1 + h[x] * q) / l * kk + t[x] * (g.k - sl)));
          for (let x = 0; x < 3; x++) { P.push(g.p[x] + (e[x] * c * fl + h[x] * q) * g.r); N.push(m[x]); } C.push(sh, sh ** 1.25, sh ** 1.25); U.push(w * Math.max(0.05, rm), v.v0 + g.s); RR.push(g.r);
          if (i && j) { const A = nv + i * (rad + 1) + j, B = A - 1, D = A - rad - 1; I.push(D - 1, D, A, D - 1, A, B); }
        }
      }
      nv += rings.length * (rad + 1); if (tag) REG.push({ tag, v, o, nt: rings.length * rad * 2 }); return v;
    },
    /** Новый сосуд с нуля. */
    V: (pts, r, o = {}) => M.tube(curve(pts, r, o), o),
    /** Ветвь от сосуда par (w — доля длины или ближайшая точка): корень утоплен в материнский сосуд и расширен раструбом. */
    B(par, w, pts, r, o = {}) {
      const t = typeof w === 'number' ? w : par.near(w), p0 = par.at(t), T = par.tan(t), Rp = par.rad(t), d = sub(pts[0], p0), al = dot(d, T), dp = norm(sub(d, mul(T, al)));
      const lead = len(d) > Rp * 2.4 && o.lead !== false ? [add(p0, add(mul(T, al > 0 ? Rp * 0.6 : -Rp * 0.1), mul(dp, Rp * 0.95)))] : [];
      return M.tube(curve([p0, ...lead, ...pts], r, { ...o, v0: par.v0 + par.sAt(t) }), { flare: 0.5, rootR: Rp, tip: 0.45, ...o });
    },
    /** Анастомоз между двумя сосудами. */
    link(a, ta, pts, b, tb, r, o = {}) { const u = typeof ta === 'number' ? ta : a.near(ta), w = typeof tb === 'number' ? tb : b.near(tb); return M.tube(curve([a.at(u), ...pts, b.at(w)], r, { ...o, v0: a.v0 + a.sAt(u) }), { flare: 0.4, flareEnd: 0.4, rootR: a.rad(u), endR: b.rad(w), ...o }); },
    /**
     * Ветвление вдоль сосуда. Ветвь отходит под углом ang и на протяжении длины отклоняется к ходу материнского сосуда (lie 0..1), поэтому стелется вдоль мышцы, а не торчит.
     * o: n, t0,t1, len, r, dir (сторона отхождения: вектор|fn), spread, bias (тяга, см. направление мышечных волокон), nrm(p)⇒нормаль слоя (веер лежит в слое), sway — плавный изгиб, fit(p)⇒p|null, depth, sub.
     */
    grow(par, o) {
      const R = rng(o.seed || 1), out = [], { n = 6, t0 = 0.1, t1 = 0.95, ang = 46, spread = 0.7, depth = 1, fit = p => p, steps = 5, sway = 0.5, lie = 0.7, bias } = o, f = frames(par.p), hd = o.up ? -1 : 1;
      for (let i = 0; i < n; i++) {
        const t = clamp(t0 + (t1 - t0) * (i + 0.5 + (R() - 0.5) * 0.6) / n), p0 = par.at(t), T = mul(par.tan(t), hd), g = f[Math.round(par.idx(t))], a = i * 2.4 + R() * 1.2 + (o.az || 0);
        let e = o.dir ? add(typeof o.dir === 'function' ? o.dir(p0, t, i) : o.dir, [0, 1, 2].map(() => (R() - 0.5) * 2 * spread)) : add(mul(g.n, Math.cos(a)), mul(g.b, Math.sin(a)));
        if (o.nrm && !o.dir) { const N = o.nrm(p0); e = add(mul(norm(cross(T, N)), i % 2 ? 1 : -1), mul(N, (R() - 0.5) * 0.4)); } e = norm(sub(e, mul(T, dot(e, T))));
        const A = (ang + (R() - 0.5) * 16) * Math.PI / 180, l = o.len * (0.72 + 0.56 * R()) * (o.fade ? mix(1, o.fade, t) : 1), st = l / steps, pts = [], ph = R() * 6.283, w = cross(T, e), c0 = Math.cos(A), s0 = Math.sin(A); let q = add(p0, mul(e, par.rad(t) * 0.6));
        for (let j = 0; j < steps; j++) {
          const u = (j + 0.4) / steps, k = lie * smooth(0, 0.85, u), Tj = mul(par.tan(clamp(t + hd * (j * st) / par.L)), hd), sw = sway * 0.5 * Math.sin(ph + u * 5.2); let d = add(mul(Tj, mix(c0, 1, k)), add(mul(e, mix(s0, 0.12, k)), mul(w, sw))); if (bias) d = add(d, mul(bias, 0.9 * smooth(0, 0.6, u)));
          const z = fit(add(q, mul(norm(d), st))); if (!z || dist(z, q) < st * 0.35) break; q = z; pts.push(q);
        }
        if (pts.length < 2) continue; const r0 = Math.min(o.r * (0.85 + 0.3 * R()), par.rad(t) * 0.75), v = M.B(par, t, pts, [r0, r0 * 0.86, r0 * 0.68, r0 * 0.48], { lead: false, seed: i + 3, twig: 1, tip: 0.4 }); out.push(v);
        if (depth > 0) out.push(...M.grow(v, { ...o, n: o.sub ?? 2, t0: 0.18, t1: 0.8, len: o.len * 0.58, r: r0 * 0.72, depth: depth - 1, seed: (o.seed || 1) * 31 + i, dir: null, up: 0, az: R() * 6, ang: ang * 0.8, steps: Math.max(3, steps - 1), fade: 0.7 }));
      }
      return out;
    },
    /** Скульптурный узел из отрезков сосудов: seg = [v, от, до, свободноеНачало, свободныйКонец] (см; свободные концы сходят внутрь трубок). */
    fuse(segs, o = {}) {
      const S = segs.map(([v, a = 0, b = v.L, fa, fb, k = 1]) => {
        a = Math.max(0, a); b = Math.min(v.L, b); const n = clamp(Math.ceil((b - a) / (o.step || 0.35)), 3, 60), pts = [], rs = [], ss = [], pb = v.R[0];
        for (let i = 0; i <= n; i++) { const s = mix(a, b, i / n); let lo = 0, hi = v.s.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (v.s[m] > s) hi = m; else lo = m; } const u = clamp((s - v.s[lo]) / (v.s[hi] - v.s[lo] || 1)), r = mix(v.R[lo], v.R[hi], u) * k, e = Math.min(fa ? (s - a) / (r * 1.25) : 9, fb ? (b - s) / (r * 1.25) : 9); pts.push(lerp3(v.p[lo], v.p[hi], u)); rs.push(r * mix(0.88, o.grow ?? 1.045, smooth(0, 1, e)) + 0.008 * smooth(0, 1, e)); ss.push(v.v0 + s); }
        return { ...strand(pts, rs, o.flat || 1), pts, rs, ss, fa, fb, a, b };
      });
      const sdf = union(o.k ?? 0.4, S.map(q => q.f), ...(o.extra || [])), mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; let rmin = 9;
      for (const q of S) q.pts.forEach((p, i) => { rmin = Math.min(rmin, q.rs[i]); for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p[c] - q.rs[i]); mx[c] = Math.max(mx[c], p[c] + q.rs[i]); } }); if (o.pad) for (let c = 0; c < 3; c++) { mn[c] -= o.pad; mx[c] += o.pad; }
      const near = (x, y, z) => { let b = 1e9, out = null; for (const q of S) { const e = q.near(x, y, z); if (e[0] < b) { b = e[0]; out = [q, e[1], e[2]]; } } return out; };
      const g = sculpt(sdf, { bounds: [...mn, ...mx], cell: o.cell ?? clamp(rmin * 0.26, 0.045, 0.12), ao: { r: o.aoR ?? rmin * 2.5, k: 0.6 }, cavity: 0.15, smooth: 1, color: (x, y, z) => { const s = 1 + 0.07 * noise(x * 0.45, y * 0.45, z * 0.45); return [s, s, s]; } }), p = g.attributes.position.array, m = p.length / 3;
      for (let i = 0; i < m; i++) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], [q, j, h] = near(x, y, z), e = lerp3(q.pts[j], q.pts[j + 1], h), t = norm(sub(q.pts[j + 1], q.pts[j])), w = sub([x, y, z], e), ref = norm(sub([0.3, 0.2, 1], mul(t, 0.3 * t[0] + 0.2 * t[1] + t[2]))); P.push(x, y, z); U.push(Math.acos(clamp(dot(norm(w), ref), -1, 1)) * q.rs[j], mix(q.ss[j], q.ss[j + 1], h)); RR.push(q.rs[j]);
        const u = (j + h) / (q.pts.length - 1), len0 = (q.b - q.a), ed = Math.min(q.fa ? u * len0 : 9, q.fb ? (1 - u) * len0 : 9) / q.rs[j], fd = smooth(0.4, 2.6, ed), cc = g.attributes.color.array, nn = 1 + 0.07 * noise(e[0] * 0.45, e[1] * 0.45, e[2] * 0.45); for (let c = 0; c < 3; c++) C.push(mix(nn, cc[i * 3 + c], fd)); }
      // сглаживание uv по сетке: на границе «ближайшей» ветви координаты скачут, без этого текстура и волна потока ломаются в развилке
      const ix = g.index.array, u0 = U.length - m * 2, Q = new Float32Array(m * 3); for (let k = 0; k < 12; k++) { Q.fill(0); for (let t = 0; t < ix.length; t += 3) for (let e = 0; e < 3; e++) { const a = ix[t + e], b = ix[t + (e + 1) % 3]; Q[a * 3] += U[u0 + b * 2]; Q[a * 3 + 1] += U[u0 + b * 2 + 1]; Q[a * 3 + 2]++; } for (let i = 0; i < m; i++) for (let c = 0; c < 2; c++) U[u0 + i * 2 + c] = mix(U[u0 + i * 2 + c], Q[i * 3 + c] / Q[i * 3 + 2], 0.7); }
      for (const a of g.attributes.normal.array) N.push(a); for (const a of ix) I.push(a + nv); nv += m; if (tag && o.reg) for (const s of segs) REG.push({ tag, v: s[0], o: {} });
    },
    /** Узел на месте отхождения ветви: участок материнского сосуда ±l и начало дочерних. */
    weld(par, w, kids, l, o = {}) { const t = typeof w === 'number' ? w : par.near(w), s = par.sAt(t), a = s - l, b = s + l; M.fuse([[par, a, b, a > 0.01, b < par.L - 0.01], ...kids.map(k => [k, 0, Math.min(k.L * 0.8, (o.kl ?? 1.2) * l), false, true])], { k: 0.7 * Math.min(...kids.map(k => k.R[0])), ...o }); },
    /** Готовая геометрия. breath — смещение при вдохе (как у соседних органов, у руки затухает), pulse — доля радиуса для пульсации. Порядок morph targets: вдох, пульс. */
    geo(o = {}) {
      const g = new THREE.BufferGeometry(), put = (k, a, n) => g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a), n)), mt = []; put('position', P, 3); put('normal', N, 3); put('color', C, 3); put('uv', U, 2); g.setIndex(new THREE.BufferAttribute(nv > 65535 ? new Uint32Array(I) : new Uint16Array(I), 1));
      if (o.breath || o.pulse) { const a = new Float32Array(nv * 3); for (let i = 0; i < nv * 3; i += 3) if (P[i + 1] > 103 && P[i + 1] < 148) { const b = breathe(P[i], P[i + 1], P[i + 2]), w = 1 - smooth(14, 17.5, Math.abs(P[i])); for (let c = 0; c < 3; c++) a[i + c] = b[c] * w; } mt.push(a); }
      if (o.pulse) { const a = new Float32Array(nv * 3); for (let i = 0; i < nv * 3; i++) a[i] = N[i] * RR[(i / 3) | 0] * o.pulse; mt.push(a); }
      if (mt.length) { g.morphAttributes.position = mt.map(a => new THREE.BufferAttribute(a, 3)); g.morphTargetsRelative = true; }
      return g;
    },
  };
  return M;
}

// ───────── ограничения роста: кости (капсулы), кожа, лёгкие, печень
const BONES = [[[17.2, 140.6, -2.2], [17.4, 140.2, -2.2], 2.6, 2.5], [[18.6, 137.5, -2.1], [26.2, 113, -2.6], 1.35, 1.2], [[23.8, 111.6, -2.9], [28.8, 111.8, -2.6], 0.95, 1.1], [[28.2, 109.6, -2.2], [31.0, 97, -1.3], 0.95, 0.75], [[31.0, 97, -1.3], [34.5, 86.6, -0.3], 0.75, 1.15], [[26.0, 112.4, -4.6], [26.6, 107, -2.3], 1.0, 0.95], [[26.6, 107, -2.3], [31.0, 87.4, -1.0], 0.85, 0.95],
  [[8.9, 91.8, -0.2], [14.2, 90.6, -0.9], 2.5, 1.9], [[13.6, 90, -0.9], [11.3, 70, 1.3], 1.8, 1.45], [[10.8, 87.4, -1.8], [11.0, 85.6, -1.4], 1.0, 1.0], [[11.3, 70, 1.3], [9.2, 56, 0.9], 1.45, 1.9], [[6.7, 51.8, 0.1], [11.1, 51.8, 0.1], 2.1, 2.1], [[5.9, 52.9, -0.2], [11.9, 52.9, -0.2], 1.35, 1.35], [[6.9, 47.0, 0.4], [11.0, 47.0, 0.4], 2.0, 2.0], [[9.0, 45.4, 1.1], [8.7, 29, 1.0], 2.15, 1.5], [[8.7, 29, 1.0], [8.9, 9.4, -1.9], 1.5, 1.65], [[12.8, 46.2, -1.6], [12.0, 7.6, -2.9], 0.75, 0.7]];
/** Вытолкнуть точку из костей-капсул (левая сторона) с зазором g. */
function clearBones(p, g = 0.15) { let q = p; for (const [a, b, ra, rb] of BONES) { const d = sub(b, a), h = clamp(dot(sub(q, a), d) / dot(d, d)), c = add(a, mul(d, h)), e = sub(q, c), l = len(e), r = mix(ra, rb, h) + g; if (l < r) q = add(c, mul(l > 1e-3 ? e : [0, 0, 1], r / (l || 1))); } return q; }
/** Точка не ближе d к коже. */
const under = (p, d) => { const v = bodySDF(p[0], p[1], p[2]); return v > -d ? project(bodySDF, p, -d, 3) : p; };
const limb = (d, g) => p => under(clearBones(p, g), d);
/** Подкожная вена лежит в клетчатке НАД мышцами: всё, что близко к коже, садится на глубину d; глубокие участки не трогает. */
const skim = d => p => { const w = smooth(-1.3, -0.7, bodySDF(p[0], p[1], p[2])); return w ? lerp3(p, project(bodySDF, p, -d, 3), w) : p; };
/** Нормаль подкожного слоя (для вееров, лежащих в одном слое). */
const skinN = p => gradient(bodySDF, p[0], p[1], p[2], 0.4).slice(0, 3);
/** Путь под кожей на глубине d; на участках t<a и t>b плавно отходит вглубь (к исходным точкам). */
function skinPath(pts, d, a = 0, b = 1, step = 1.3) { if (pts.length < 2) return pts.map(p => project(bodySDF, p, -d, 4)); const n = Math.max(6, Math.round(pathLength(pts) / step)); return spline(pts, n).map((p, i) => { const t = i / n, w = (a > 0 ? smooth(a * 0.5, a, t) : 1) * (b < 1 ? 1 - smooth(b, b + (1 - b) * 0.5, t) : 1); return w > 0 ? lerp3(p, project(bodySDF, p, -d, 4), w) : p; }); }
const drapeOn = (f, pts, off, step = 0.8) => { const n = Math.max(5, Math.round(pathLength(pts) / step)); return spline(pts, n).map(p => project(f, p, off, 4)); };
/** Подкожный слой головы: под кожей, но всегда снаружи свода черепа. */
const scalp = (x, y, z) => { const b = bodySDF(x, y, z) + 0.36; return y > 158 ? smin(b, cranialCavity(x, y, z) - 0.78 - 0.4 * smooth(-5.5, -8, z) * smooth(170.5, 168, y) * smooth(162.8, 164.4, y) - 0.27 * smooth(5.4, 7.4, z) * smooth(169.5, 167, y) * smooth(4.8, 2.6, Math.abs(x)) + Math.max(0, 160.2 - y) * 0.6, 0.25) : b; };
const nearScalp = p => (Math.abs(scalp(p[0], p[1], p[2])) < 0.5 ? project(scalp, p, 0, 2) : p);
const scalpPath = (pts, step = 1.1) => drapeOn(scalp, pts, 0, step), onScalp = p => project(scalp, p, 0, 2), scalpN = p => gradient(scalp, p[0], p[1], p[2], 0.3).slice(0, 3);
/** Поверхность мозга: глубина d под внутренней пластинкой черепа (у височной ямки кость толще). */
const pia = (p, d, it = 3) => project(cranialCavity, p, -d - 0.26 * smooth(3.4, 4.8, Math.abs(p[0])) * smooth(168.6, 166.5, p[1]) * smooth(-3.5, -1, p[2]), it);
const both = (ctx, id, g, base, o = {}) => { ctx.add(id, g, { ...base, side: 'L', ...o }); ctx.add(id, mirrorGeom(g), { ...base, side: 'R', ...o, ...(o.pin ? { pin: flipX(o.pin) } : {}) }); };
const sided = s => p => p.map(q => [s * q[0], q[1], q[2]]);

// ───────── дуга аорты, плечеголовной ствол, корни
async function trunk(ctx) {
  await ctx.step('Аорта и её дуга');
  const A = net('aorta-arch'), arch = curve([[0.3, 132.5, 1.45], [-0.7, 134.9, 2.2], [-0.95, 137.4, 1.95], [-0.15, 139.5, 0.85], [1.2, 140.0, -1.2], [2.15, 138.7, -3.2], [2.42, 136.4, -4.3], [2.42, 135.2, -4.5]], [1.28, 1.36, 1.3, 1.25, 1.2, 1.16, 1.14, 1.14]);
  const L = P => curve(P[0], P[1], { v0: arch.v0 + arch.sAt(arch.near(P[0][0])) });
  const bct = L([[[-0.5, 138.8, 1.3], [-0.85, 140.1, 1.2], [-1.15, 141.2, 1.05]], [0.7, 0.62, 0.6]]), lcc = L([[[0.35, 139.7, 0.2], [0.8, 141.0, 0.5], [1.12, 141.9, 0.7]], [0.44, 0.38, 0.36]]), lsa = L([[[1.35, 139.9, -1.4], [1.85, 141.2, -1.65], [2.25, 142.3, -1.65]], [0.56, 0.47, 0.45]]);
  const ax = arch.tan(0.05), u = norm(cross(ax, [0, 0, 1])), w = cross(ax, u), c = arch.at(0.055), sinus = [0.6, 2.7, 4.8].map(a => ellipsoid(add(c, add(mul(u, 0.72 * Math.cos(a)), mul(w, 0.72 * Math.sin(a)))), [0.92, 1.0, 0.92]));
  A.fuse([[arch, 0, 99, false, true], [bct, 0, 99, false, true], [lcc, 0, 99, false, true], [lsa, 0, 99, false, true]], { k: 0.75, cell: 0.24, extra: sinus, pad: 0.5, aoR: 1.4 });
  ctx.add('aorta-arch', A.geo({ pulse: 0.05 }), { ...ART, anim: PULSE, pin: [0.2, 140.6, 0.9] });
  const lig = net(); lig.V([[2.75, 137.2, -0.7], [2.5, 138.0, -1.5], [2.1, 138.9, -2.3]], [0.2, 0.16, 0.2]); ctx.add('aorta-arch', lig.geo({ breath: 1 }), { anim: BREATH, mat: 'ligament', explode: EXP, part: 'Артериальная связка', partLat: 'Ligamentum arteriosum' });

  // грудная аорта с пищеводными, бронхиальными и верхними диафрагмальными ветвями
  const T = net('aorta-thor'), ao = T.V([[2.4, 137.2, -4.05], [2.45, 135, -4.6], [2.4, 131, -4.7], [1.85, 126, -4.0], [0.95, 121, -2.75], [0.35, 118.2, -1.65], [0.22, 116.9, -1.25]], [1.13, 1.13, 1.1, 1.06, 1.03, 1.02, 1.0], { v0: arch.L - 1.6 });
  T.B(ao, [2.3, 134.8, -4.6], [[1.0, 135.4, -3.9], [-0.6, 135.4, -2.7], [-2.6, 134.9, -2.7]], [0.1, 0.07], {}); T.B(ao, [2.4, 134, -4.6], [[3.0, 134.5, -3.3], [4.4, 134.4, -3.0]], [0.09, 0.06]);
  for (const [y, z] of [[132.4, -4.3], [130.2, -4.2], [127.6, -3.8], [125, -3.3]]) T.B(ao, [2.2, y, -4.5], [[1.45, y - 0.3, z + 0.7], [0.9, y - 0.9, z + 1.35], [0.4, y - 2.2, z + 1.55]], [0.08, 0.05]);
  for (const s of [1, -1]) T.B(ao, [1.1, 122, -3], [[s * 2.0 + 0.4, 122.4, -2.5], [s * 4.6, 123.4, -4.2], [s * 6.8, 124, -5.4]], [0.09, 0.05]);
  ctx.add('aorta-thor', T.geo({ pulse: 0.05 }), { ...ART, anim: PULSE });

  // плечеголовной ствол и магистрали дуги
  const v0 = 8.2, B = net('brachiocephalic-a'), bc = B.V([[-0.72, 139.7, 1.2], [-1.12, 141.0, 1.05], [-1.9, 142.3, 0.95], [-2.75, 143.2, 0.7]], [0.6, 0.6, 0.6, 0.56], { v0 });
  const cR = curve([[-2.45, 142.95, 0.75], [-2.85, 144.0, 0.85], [-2.7, 146.4, 1.05], [-2.88, 149.5, 1.05], [-3.1, 152.2, 1.3], [-3.15, 153.3, 1.35]], [0.36, 0.35, 0.34, 0.34, 0.36, 0.42], { v0: v0 + 4.2 }), cL = curve([[0.78, 140.95, 0.5], [1.4, 142.8, 0.85], [2.2, 146.4, 1.05], [2.86, 149.5, 1.05], [3.1, 152.2, 1.3], [3.15, 153.3, 1.35]], [0.38, 0.35, 0.34, 0.34, 0.36, 0.42], { v0: 10.4 });
  const sR = curve([[-2.45, 142.95, 0.75], [-3.3, 144.2, -0.1], [-4.4, 145.2, -0.85], [-5.6, 145.32, -0.85], [-7.2, 144.4, -0.4], [-9.2, 142.9, -0.2], [-11.0, 141.9, -0.15], [-12.6, 141.1, -0.2]], [0.46, 0.44, 0.43, 0.42, 0.4, 0.39, 0.38, 0.37], { v0: v0 + 4.2 }), sL = curve([[1.85, 141.2, -1.65], [2.35, 142.8, -1.6], [3.2, 144.4, -1.4], [4.4, 145.2, -1.1], [5.6, 145.32, -0.85], [7.2, 144.4, -0.4], [9.2, 142.9, -0.2], [11.0, 141.9, -0.15], [12.6, 141.1, -0.2]], [0.47, 0.45, 0.44, 0.43, 0.42, 0.4, 0.39, 0.38, 0.37], { v0: 13.2 });
  B.fuse([[bc, 1.2, 99, true, false], [cR, 0, 1.9, false, true], [sR, 0, 2.2, false, true]], { k: 0.5, cell: 0.14 });
  ctx.add('brachiocephalic-a', B.geo({ pulse: 0.05 }), { ...ART, anim: PULSE });
  return { arch, ao, cL, cR, sL, sR };
}

// ───────── сонные, позвоночные и мозговые артерии
async function head(ctx, K) {
  await ctx.step('Сонные артерии и артерии головы');
  const Ex = net('carotid-ext'), In = net('carotid-int'), v0 = 24, sk = onScalp;
  const cc = curve([[2.86, 149.5, 1.05], [3.1, 152.2, 1.3], [3.15, 153.3, 1.35]], [0.34, 0.36, 0.42], { v0: v0 - 4 });
  const ica = In.V([[3.13, 152.9, 1.33], [3.35, 154.1, 1.0], [3.3, 156.4, 0.6], [3.0, 158.8, 0.62], [2.85, 160.5, 0.35], [2.55, 161.6, 0.1], [1.8, 162.35, 0.45], [1.22, 163.1, 0.4], [1.08, 163.85, 0.95], [1.22, 164.35, 1.8], [1.4, 165.0, 1.75], [1.46, 165.4, 1.25]], [0.4, 0.36, 0.26, 0.25, 0.25, 0.24, 0.23, 0.22, 0.21, 0.2, 0.19, 0.18], { v0 });
  const eca = Ex.V([[3.13, 152.9, 1.36], [3.4, 154.1, 1.75], [4.0, 155.6, 0.55], [4.6, 157.4, -0.5], [5.05, 159.0, -0.95], [5.5, 160.4, -1.05], [6.0, 161.5, -0.8], [6.35, 162.6, -0.55]], [0.27, 0.27, 0.25, 0.23, 0.21, 0.19, 0.16, 0.14], { v0 });
  In.fuse([[cc, 0, 99, true, false], [ica, 0, 2.4, false, true], [eca, 0, 2.0, false, true]], { k: 0.3, cell: 0.135 });
  // поверхностная височная
  const sta = Ex.B(eca, 0.93, [[6.35, 162.6, -0.55], ...scalpPath([[6.6, 163.4, -0.3], [7.1, 165.4, 0.4], [7.2, 166.6, 0.8]])], [0.14, 0.13, 0.12], { flare: 0, tip: 0, lead: false });
  const fr = Ex.B(sta, 0.9, scalpPath([[7.1, 167.4, 1.9], [6.6, 168.8, 3.9], [5.4, 170.6, 5.5], [3.9, 172.3, 5.9], [2.2, 173.8, 5.2], [1.2, 174.7, 3.6]]), [0.11, 0.09, 0.07, 0.05], { wig: [0.3, 1.5], on: nearScalp }), pa = Ex.B(sta, 0.96, scalpPath([[7.3, 168.6, 0.4], [7.0, 171.0, -0.6], [5.7, 173.4, -1.4], [3.6, 175.0, -1.8], [1.5, 175.6, -2.0]]), [0.11, 0.09, 0.07, 0.05], { wig: [0.3, 1.6], seed: 4, on: nearScalp });
  const sc = { r: 0.055, fit: sk, nrm: scalpN, ang: 44, lie: 0.55, sub: 2, sway: 0.8 }; Ex.grow(fr, { ...sc, n: 4, t0: 0.1, len: 4.4, seed: 11 }); Ex.grow(pa, { ...sc, n: 4, t0: 0.08, len: 4.8, seed: 12 });
  // затылочная, задняя ушная
  const oc = Ex.B(eca, [4.45, 156.9, -0.2], [[4.9, 157.9, -2.2], [5.0, 158.5, -3.8], [4.85, 159.2, -5.3], ...scalpPath([[4.8, 161.0, -7.4], [4.0, 163.6, -8.8], [3.4, 166.8, -10], [2.9, 170.0, -9.4], [2.3, 172.8, -7.4]])], [0.15, 0.13, 0.12, 0.09, 0.05], { wig: [0.25, 1.7], seed: 5, on: nearScalp }); Ex.grow(oc, { ...sc, n: 5, t0: 0.45, len: 4.8, seed: 13 });
  const pau = Ex.B(eca, [5.2, 159.6, -1], [[5.9, 160.6, -2.4], ...scalpPath([[6.6, 162.4, -3.6], [7.2, 165.6, -4.0], [7.0, 168.2, -4.4]])], [0.09, 0.08, 0.05]); Ex.grow(pau, { ...sc, n: 3, t0: 0.5, len: 3.2, r: 0.04, seed: 14, depth: 0 });
  // лицевая с губными и угловой
  const fa = Ex.B(eca, [3.85, 155.2, 0.9], [[3.95, 154.2, 1.7], [4.1, 153.5, 2.8], [4.55, 153.45, 3.7], ...skinPath([[5.0, 154.4, 4.6], [4.9, 155.9, 5.2], [3.9, 157.2, 6.9], [2.9, 158.9, 8.2], [1.95, 160.9, 8.8], [1.5, 163.2, 8.8], [1.6, 164.6, 8.6]], 0.42)], [0.16, 0.15, 0.14, 0.12, 0.1, 0.07], { wig: [0.22, 1.1], seed: 6 });
  const face = p => project(bodySDF, p, -0.45, 2); Ex.B(fa, [3.95, 157.1, 6.8], skinPath([[2.9, 156.6, 8.0], [1.5, 156.1, 8.9], [0.1, 156.0, 9.1]], 0.42), [0.08, 0.05], { wig: [0.16, 0.8], tip: 0 }); Ex.B(fa, [3.3, 158.2, 7.7], skinPath([[2.4, 158.5, 8.6], [1.2, 158.7, 9.4], [0.1, 158.7, 9.7]], 0.42), [0.08, 0.05], { wig: [0.16, 0.8], tip: 0 });
  Ex.B(fa, [1.75, 161.6, 8.8], skinPath([[1.3, 161.4, 9.6], [0.8, 161.9, 10.2]], 0.35), [0.06, 0.04]); Ex.B(fa, 0.16, [[3.0, 153.6, 5.0], [1.6, 152.9, 6.8], [0.8, 152.8, 7.6]], [0.08, 0.05]); Ex.grow(fa, { n: 5, t0: 0.3, t1: 0.75, len: 2.2, r: 0.045, fit: face, seed: 15, depth: 0, dir: [1, 0.2, -0.4] });
  // верхняя щитовидная, язычная
  const st = Ex.B(eca, [3.3, 153.6, 1.7], [[3.1, 153.4, 2.7], [2.8, 152.0, 3.0], [2.5, 150.8, 3.1]], [0.13, 0.11, 0.09]); for (const q of [[[2.2, 149.8, 3.5], [1.5, 148.7, 3.9], [0.7, 148.2, 4.4]], [[2.9, 149.8, 3.0], [3.0, 148.4, 2.9], [2.8, 147.4, 2.6]], [[1.9, 150.9, 3.9], [1.2, 151.3, 4.2]]]) Ex.B(st, q[0][0] < 2 ? 0.7 : 0.97, q, [0.075, 0.05]);
  const li = Ex.B(eca, [3.5, 154.3, 1.6], [[2.85, 154.1, 2.7], [1.9, 154.5, 4.1], [1.2, 155.6, 5.6], [0.8, 156.7, 7.0], [0.6, 157.3, 7.8]], [0.12, 0.1, 0.06], { wig: [0.18, 1.0] }); Ex.grow(li, { n: 3, t0: 0.4, len: 1.4, r: 0.05, depth: 0, dir: [0, 1, -0.4], seed: 16 });
  // верхнечелюстная: средняя менингеальная, глубокие височные, нижняя альвеолярная, подглазничная
  const mx = Ex.B(eca, [5.4, 160.2, -1.05], [[4.75, 160.2, -0.3], [4.4, 160.3, 0.9], [3.9, 160.6, 2.2], [3.1, 161.2, 3.1]], [0.14, 0.12, 0.09], { wig: [0.14, 1.1], seed: 9 }), dura = p => pia(p, 0.12, 3), onDura = q => { const n = Math.max(5, Math.round(pathLength(q) / 0.8)); return spline(q, n).map(dura); };
  const mm = Ex.B(mx, 0.42, [[4.5, 161.4, 1.1], ...onDura([[5.2, 163.4, 1.6], [6.3, 165.0, 2.2], [6.7, 166.6, 2.4]])], [0.07, 0.065]); for (const [i, q] of [[1, [[6.7, 168.4, 2.6], [5.9, 170.8, 2.3], [4.2, 172.8, 1.6], [2.4, 173.9, 0.8]]], [2, [[6.8, 167.4, -0.4], [6.4, 169.0, -3.2], [5.3, 170.9, -5.4], [3.6, 172.2, -6.4]]]]) { const v = Ex.B(mm, 0.94, onDura(q), [0.055, 0.045, 0.035]); Ex.grow(v, { n: 5, t0: 0.15, len: 2.8, r: 0.033, fit: dura, seed: 16 + i, depth: 0, ang: 40, lie: 0.5 }); }
  Ex.B(mx, 0.5, [[4.4, 159.5, 1.7], [4.6, 157.8, 2.5], [4.2, 156.2, 4.2], [2.9, 154.8, 6.6]], [0.07, 0.045]); for (const [z, y] of [[1.0, 166.2], [2.8, 165.8]]) Ex.B(mx, 0.62, [[5.5, 161.3, z + 0.7], [6.65, 162.7, z + 0.3], [7.1, 164.4, z], [7.1, y + 0.6, z - 0.2]], [0.07, 0.045]);
  Ex.B(mx, 1, [[2.8, 162.4, 4.6], [2.6, 162.7, 6.6], ...skinPath([[2.5, 161.9, 8.0], [2.4, 160.8, 8.6]], 0.6)], [0.07, 0.045], { rootR: 0, flare: 0 });
  // глазная артерия
  const op = In.B(ica, [1.24, 164.5, 1.85], [[1.5, 164.62, 2.8], [2.15, 164.45, 3.9], [2.15, 164.75, 5.0], [1.75, 164.95, 6.3], [1.65, 165.3, 7.6], ...scalpPath([[1.7, 166.4, 8.3], [1.9, 168.4, 8.0], [2.0, 170.4, 6.9]])], [0.08, 0.06, 0.04], { wig: [0.12, 1.2], on: p => (p[1] > 166 ? nearScalp(p) : p) }); In.B(op, 0.3, [[2.55, 164.85, 4.7], [2.4, 165.2, 6.0], [2.75, 165.5, 7.4], ...scalpPath([[3.4, 166.6, 7.7], [3.7, 168.6, 7.2]])], [0.055, 0.035]);
  const cN = { L: net('carotid-com'), R: net('carotid-com') };
  for (const s of ['L', 'R']) { const N = cN[s]; N.tube(K['c' + s], { tip: 0 }); ctx.add('carotid', N.geo({ pulse: 0.05 }), { ...ART, anim: PULSE, side: s, part: 'Общая сонная артерия', partLat: 'Arteria carotis communis' }); }
  both(ctx, 'carotid', Ex.geo(), ART, { part: 'Наружная сонная артерия', partLat: 'Arteria carotis externa' }); both(ctx, 'carotid', In.geo(), ART, { part: 'Внутренняя сонная артерия', partLat: 'Arteria carotis interna' });

  await ctx.step('Позвоночные артерии и виллизиев круг');
  const Ve = net('vertebral-a'), f = n => { const v = VERT[n]; return [n === 'C2' ? 1.95 : 1.8, v.c[1] - 0.05, v.c[2] - 0.35]; };
  const ve = Ve.B(K.sL, [3.2, 144.4, -1.4], [[3.0, 145.9, -1.35], [2.5, 147.4, -1.05], [2.05, 149.0, -0.85], f('C6'), f('C5'), f('C4'), f('C3'), f('C2'), [2.6, 158.0, -0.9], [2.85, 158.9, -1.2], [2.55, 159.45, -2.2], [1.7, 159.5, -2.65], [1.0, 160.15, -2.3], [0.85, 161.0, -1.6], [0.7, 161.6, -0.85], [0.35, 162.1, -0.1], [0.0, 162.45, 0.14]], [0.2, 0.19, 0.18, 0.18, 0.17, 0.16], { tip: 0 });
  Ve.B(ve, [0.6, 161.8, -0.2], [[0.3, 161.5, -0.1], [0.08, 160.6, -0.85], [0.05, 159.2, -1.35]], [0.06, 0.04]); for (const n of ['C5', 'C3']) { const a = f(n); Ve.B(ve, a, [[a[0] + 0.5, a[1] - 0.2, a[2] - 1.2], [a[0] + 0.4, a[1] - 0.6, a[2] - 2.6]], [0.06, 0.04]); }
  both(ctx, 'vertebral-a', Ve.geo({ breath: 1 }), { ...ART, anim: BREATH });
  brain(ctx, ica, ve);
  return {};
}
function brain(ctx, ica, ve) {
  const H = net('cerebral-a'), Mid = net('cerebral-mid'), on = d => p => pia(p, d, 2), S = (pts, d = 0.24) => { const n = Math.max(5, Math.round(pathLength(pts) / 0.8)); return spline(pts, n).map(p => pia(p, d)); }, W = [0.2, 0.8];
  const ba = Mid.V([[0, 162.25, -0.02], [0, 162.8, 0.27], [0, 163.45, 0.52], [0, 164.1, 0.6], [0, 164.75, 0.36]], [0.18, 0.18, 0.175, 0.17], { v0: ve.v0 + ve.L });
  const inner = p => { const q = [Math.max(0.13, p[0]), p[1], p[2]]; const d = cranialCavity(...q); return d > -0.26 ? pia(q, 0.26, 2) : q; };
  // средняя мозговая: M1 → сильвиева борозда → корковые ветви
  const v0 = ica.v0 + ica.L, m1 = H.V([[1.42, 165.1, 1.7], [1.6, 165.45, 1.2], [2.8, 165.35, 1.7], [4.0, 165.6, 1.7], [4.9, 166.0, 1.2]], [0.18, 0.17, 0.16, 0.15, 0.14], { v0 }), sup = H.B(m1, 0.97, S([[5.5, 166.5, 1.4], [6.0, 167.2, 0.4], [6.2, 168.0, -1.6], [6.1, 168.8, -3.6], [5.7, 169.6, -5.2], [4.7, 170.8, -6.6], [3.2, 171.8, -7.0]]), [0.12, 0.11, 0.09, 0.07, 0.05], { wig: W, lead: false, flare: 0.2, seed: 21 }), inf = H.B(m1, 0.95, S([[5.6, 165.9, 0.6], [6.2, 166.3, -1.2], [6.2, 166.9, -3.2], [5.7, 167.1, -5.4], [4.7, 167.0, -7.2], [3.4, 167.2, -8.2]]), [0.12, 0.1, 0.08, 0.05], { wig: W, lead: false, flare: 0.2, seed: 22 });
  const up = [[0.03, [[5.4, 167.4, 3.4], [4.5, 167.4, 5.0], [3.2, 167.5, 6.2]]], [0.08, [[5.9, 168.3, 3.0], [5.2, 170.0, 4.2], [3.7, 171.7, 4.8], [2.3, 172.6, 4.7]]], [0.14, [[6.2, 169.0, 1.5], [5.6, 171.2, 1.9], [4.0, 172.9, 2.0], [2.2, 173.7, 1.8]]], [0.24, [[6.4, 169.6, -0.3], [5.7, 171.7, -0.5], [4.0, 173.3, -0.8], [2.2, 173.9, -1.0]]], [0.38, [[6.2, 170.1, -2.0], [5.3, 172.0, -2.6], [3.6, 173.3, -3.2], [1.9, 173.6, -3.8]]], [0.55, [[5.8, 170.6, -3.9], [4.7, 172.1, -4.8], [3.0, 172.9, -5.4]]]];
  const dn = [[0.03, [[5.1, 165.1, 2.6], [4.4, 164.7, 3.3]]], [0.1, [[6.2, 165.2, 1.2], [5.7, 164.3, 1.3], [4.8, 163.8, 1.4]]], [0.25, [[6.5, 165.3, -1.2], [6.1, 164.1, -1.8], [5.2, 163.2, -2.0]]], [0.45, [[6.1, 165.8, -3.6], [5.7, 164.7, -4.6]]], [0.62, [[5.2, 165.9, -6.0], [4.2, 165.2, -7.2], [2.8, 165.2, -8.1]]]];
  [[sup, up, 30], [inf, dn, 50]].forEach(([par, L, sd]) => L.forEach(([t, q], i) => { const v = H.B(par, t, S(q), [0.075, 0.062, 0.042], { wig: [0.24, 0.85], lead: false, seed: sd + i }); H.grow(v, { n: par === inf && !i ? 2 : 4, t0: 0.2, len: par === inf && i < 2 ? 1.2 : 2.3, r: 0.038, ang: 48, lie: 0.4, sway: 0.9, fit: on(0.25), seed: sd + i, depth: 1, sub: 1, steps: 4 }); }));
  H.grow(sup, { n: 5, t0: 0.6, len: 1.7, r: 0.036, ang: 44, fit: on(0.25), seed: 61, depth: 0, steps: 4 }); H.grow(inf, { n: 5, t0: 0.5, len: 1.7, r: 0.036, ang: 44, fit: on(0.25), seed: 62, depth: 0, steps: 4 }); H.grow(m1, { n: 5, t0: 0.15, t1: 0.7, len: 1.3, r: 0.03, ang: 80, dir: [0, 1, 0], spread: 0.25, seed: 63, depth: 0, steps: 3, lie: 0.1, sway: 0.2 }); // чечевицеобразно-полосатые
  // передняя мозговая
  const a1 = H.V([[1.42, 165.1, 1.7], [1.35, 165.5, 1.6], [0.75, 165.75, 2.2], [0.2, 165.85, 2.65], [0.13, 166.2, 3.4], [0.12, 167.3, 3.75], [0.12, 168.7, 3.2], [0.12, 169.6, 1.4], [0.12, 169.75, -0.8], [0.12, 169.2, -2.9], [0.12, 168.0, -4.3]], [0.13, 0.12, 0.12, 0.11, 0.1, 0.09, 0.07, 0.05], { v0 });
  const cm = H.B(a1, [0.12, 166.8, 3.7], [[0.12, 167.7, 4.7], [0.12, 169.5, 4.6], [0.12, 170.7, 2.7], [0.12, 171.0, -0.2], [0.12, 170.6, -2.6], [0.12, 170.4, -4.4]], [0.075, 0.065, 0.045], { wig: [0.1, 1.2] });
  for (const [i, [par, q, e]] of [[a1, [0.13, 166.2, 3.4], [[0.2, 166.8, 4.6], [0.6, 167.4, 5.7], [1.1, 168.1, 6.4]]], [a1, [0.12, 166.8, 3.7], [[0.15, 167.6, 6.0], [0.6, 169.2, 6.6], [1.6, 170.2, 6.0]]], [cm, [0.12, 169.5, 4.6], [[0.15, 171.4, 5.0], [0.8, 172.6, 4.4], [2.0, 172.9, 4.0]]], [cm, [0.12, 170.8, 2.4], [[0.15, 172.6, 2.6], [0.9, 174.0, 2.2], [2.0, 173.9, 2.9]]], [cm, [0.12, 171, 0], [[0.15, 172.8, -0.5], [0.9, 174.1, -0.8], [1.9, 174.0, 0.4]]], [cm, [0.12, 170.5, -3], [[0.15, 172.2, -3.6], [0.9, 173.6, -4.2], [1.9, 173.3, -4.7]]], [a1, [0.12, 168.2, -4.2], [[0.15, 170.6, -6.2], [0.7, 172.3, -6.4], [1.6, 172.0, -6.8]]]].entries()) { const v = H.B(par, q, e.map(inner), [0.06, 0.05, 0.038], { wig: [0.14, 0.9], seed: 70 + i }); H.grow(v, { n: 4, t0: 0.4, len: 1.5, r: 0.034, fit: p => on(0.25)([Math.max(0.35, p[0]), p[1], p[2]]), seed: 70 + i, depth: 0, steps: 4 }); }
  // задняя мозговая, задняя соединительная, мозжечковые
  const pca = H.B(ba, 1, [[0.55, 164.95, 0.45], [1.2, 165.05, -0.1], [1.75, 165.1, -1.4], [1.75, 165.3, -3.2], [1.1, 165.8, -5.4], [0.3, 166.6, -7.2], [0.15, 167.8, -8.4]].map((p, i) => (i > 3 ? inner(p) : p)), [0.13, 0.13, 0.11, 0.09, 0.06], { flare: 0, rootR: 0 });
  H.link(ica, 0.985, [[1.3, 165.2, 0.7]], pca, [1.15, 165.05, -0.05], [0.07, 0.065]);
  for (const [i, [q, e]] of [[[1.75, 165.2, -2.4], [[2.8, 164.8, -2.7], [3.9, 164.4, -2.7], [4.9, 164.2, -2.4]]], [[1.6, 165.4, -4], [[2.7, 164.9, -5.2], [3.8, 164.9, -6.0], [4.4, 165.5, -6.6]]], [[0.7, 166.3, -6.8], [[0.9, 166.0, -8.2], [1.8, 166.2, -8.6], [2.8, 166.6, -8.5]]], [[0.4, 167.2, -8], [[0.3, 169.0, -8.6], [0.8, 170.4, -8.2], [1.6, 171.0, -7.8]]]].entries()) { const v = H.B(pca, q, e.map(inner), [0.07, 0.055, 0.04], { wig: [0.16, 0.9], seed: 80 + i }); H.grow(v, { n: 4, t0: 0.35, len: 1.5, r: 0.034, fit: on(0.25), seed: 80 + i, depth: 0, steps: 4 }); }
  const C = ORGANS.cerebellum, cb = ellipsoid(C.c, C.r), cs = p => { const q = project(cb, p, 0.06, 2); return cranialCavity(...q) > -0.3 ? project(cranialCavity, q, -0.3, 2) : q; }, D = P => P.map(cs);
  for (const [i, [par, w, q]] of [[ba, 0.9, [[0.9, 164.45, 0.3], [1.75, 164.45, -1.0], ...D([[2.6, 164.7, -3.0], [3.2, 164.9, -5.0], [2.6, 164.6, -6.8]])]], [ba, 0.35, [[0.9, 162.7, 0.15], [1.9, 162.6, -1.0], [2.9, 162.3, -2.35], [3.6, 162.2, -3.3], [4.2, 162.3, -4.6]]], [ve, [0.8, 161.3, -1.0], [[1.25, 161.1, -1.9], ...D([[1.5, 160.9, -3.4], [1.9, 160.8, -5.0], [2.4, 161.3, -7.0]])]]].entries()) { const v = H.B(par, w, q, [0.09, 0.075, 0.05], { wig: [0.14, 1.0], seed: 90 + i }); H.grow(v, { n: 5, t0: 0.45, len: i === 1 ? 0.9 : 1.5, r: 0.034, fit: cs, seed: 90 + i, depth: 0, steps: 4 }); }
  for (let i = 0; i < 4; i++) H.B(ba, 0.25 + i * 0.16, [[0.5, 162.75 + i * 0.35, 0.5], [1.05, 162.8 + i * 0.35, 0.15]], [0.035, 0.025]);
  Mid.V([[-0.22, 165.86, 2.66], [0, 165.9, 2.72], [0.22, 165.86, 2.66]], 0.08, { v0: v0 + 1.9 });
  ctx.add('cerebral-a', Mid.geo(), ART); const g = H.geo(); ctx.add('cerebral-a', g, ART); ctx.add('cerebral-a', mirrorGeom(g), ART);
}

// ───────── подключичные артерии с ветвями, межрёберные
const CH = p => (thoraxSDF(...p) > -0.12 ? project(thoraxSDF, p, -0.12, 3) : p), OUT = d => p => project(thoraxSDF, p, d, 2);
async function chestArteries(ctx, K) {
  await ctx.step('Артерии грудной стенки и плечевого пояса');
  for (const s of [1, -1]) {
    const N = net(s > 0 ? 'subclavian-a' : 'subclavian-a-r'), m = sided(s), sc = N.tube(s > 0 ? K.sL : K.sR, { tip: 0 }), B = (p, w, q, r, o) => N.B(p, w.length ? m([w])[0] : w, m(q), r, o), fit = f => p => { const q = f([s * p[0], p[1], p[2]]); return q && [s * q[0], q[1], q[2]]; };
    // внутренняя грудная → верхняя надчревная и мышечно-диафрагмальная
    const itPts = [[4.05, 143.8, -0.1], [4.2, 142.5, 1.4], ...[[3.3, 141, 4.0], [2.8, 138.4, 5.6], [2.7, 135.2, 6.6], [2.75, 131.6, 7.4], [2.9, 128, 7.9], [3.15, 125.6, 8.1]].map(p => project(thoraxSDF, p, -0.16, 5))];
    const it = B(sc, [3.95, 144.95, -1.2], itPts, [0.17, 0.16, 0.15, 0.14, 0.13], { tip: 0 }), se = B(it, 1, [[3.3, 123.2, 8.35], [3.5, 120, 8.75], [3.6, 115.5, 8.7], [3.6, 111, 8.5], [3.55, 107.4, 8.3]], [0.12, 0.1, 0.07, 0.05], { flare: 0, rootR: 0, wig: [0.16, 2.2] });
    B(it, 1, [[4.6, 123.7, 7.7], [6.9, 121.0, 6.9], [9.3, 118.8, 5.5], [11.2, 116.9, 3.7]], [0.1, 0.08, 0.05], { flare: 0, rootR: 0 });
    N.grow(se, { n: 6, t0: 0.08, len: 4.4, r: 0.055, dir: (p, t, i) => [i % 2 ? 1 : -1, -0.3, 0.1], spread: 0.3, seed: 3 + s, depth: 1, sub: 1, lie: 0.55, fit: p => (Math.abs(p[0]) < 0.4 ? null : [p[0], p[1], clamp(p[2], 8.2, 9.3)]) });
    for (let i = 1; i <= 6; i++) { const a = ribPath(i, 1), b = ribPath(i + 1, 1), e = lerp3(a[a.length - 1], b[b.length - 1], 0.42), y = [0, 140, 137.0, 134.4, 131.9, 129.5, 127.0][i], q = [[4.0, y - 0.2, 0], [5.4, mix(y, e[1], 0.45), 0]].map(p => { let z = 8; for (let k = 0; k < 30 && thoraxSDF(p[0], p[1], z) > -0.1; k++) z -= 0.25; return [p[0], p[1], z]; }); B(it, [2.75, y, 7], [...q, CH([e[0] - 0.25, e[1], e[2] - 0.2]), CH([e[0] + 1.6, e[1] + 0.5, e[2] - 1.2])].slice(i < 2 ? 1 : 0), [0.07, 0.06, 0.045], { tip: 0.2 }); if (i < 6) B(it, [2.75, y + 0.2, 7], [[2.35, y + 0.35, sternZ(y) + 0.9], [2.7, y + 0.5, sternZ(y) + 1.6], [3.6, y + 0.4, sternZ(y) + 1.7]], [0.05, 0.035]); }
    // щитошейный ствол: нижняя щитовидная, поперечная шеи, надлопаточная
    const tc = B(sc, [4.3, 145.15, -1.05], [[4.3, 146.0, -0.7], [4.2, 146.7, -0.3]], [0.2, 0.18], { tip: 0 });
    const ith = B(tc, 0.98, [[3.95, 147.9, -0.1], [3.3, 148.8, 0.1], [2.75, 148.3, 0.5], [2.45, 147.5, 1.2]], [0.12, 0.11, 0.09], { flare: 0 }); B(ith, 0.9, [[2.2, 147.9, 1.6], [2.0, 149.0, 1.4]], [0.06, 0.04]); B(ith, 0.9, [[1.9, 147.0, 1.9], [1.3, 146.9, 2.6]], [0.06, 0.04]);
    const tcv = B(tc, 0.85, [[5.4, 147.2, -0.9], [7.2, 147.2, -3.0], [8.4, 146.0, -6.0], [8.0, 144.4, -9.2]], [0.11, 0.09, 0.06], { flare: 0.3, wig: [0.15, 1.8] }); N.grow(tcv, { n: 3, t0: 0.45, len: 5, r: 0.05, seed: 8, depth: 0, fit: fit(p => under(p, 0.9)) });
    const ss = B(tc, 0.7, [[5.7, 146.0, -0.3], [8.6, 145.6, -1.9], [11.6, 144.4, -5.0], [12.6, 143.0, -6.4]], [0.11, 0.09, 0.06], { flare: 0.3 }); N.grow(ss, { n: 2, t0: 0.6, len: 4, r: 0.05, seed: 9, depth: 0, fit: fit(p => under(p, 0.9)) });
    // рёберно-шейный ствол
    const co = B(sc, [4.4, 145.2, -1.2], [[4.2, 146.2, -2.6], [3.9, 146.3, -4.2]], [0.12, 0.1], { tip: 0 }); B(co, 1, [[3.6, 147.2, -4.6], [3.0, 149.4, -4.4], [2.6, 152.4, -3.6]], [0.08, 0.05], { flare: 0 });
    B(co, 0.9, [[3.9, 145.0, -5.9], [3.7, 143.4, -7.0], [3.9, 142.3, -7.6]], [0.08, 0.06], { flare: 0 });
    ctx.add('subclavian-a', N.geo({ breath: 1 }), { ...ART, anim: BREATH, side: s > 0 ? 'L' : 'R' });
  }
  await ctx.step('Межрёберные артерии');
  for (const s of [1, -1]) {
    const N = net('intercostal-a');
    for (let i = 3; i <= 11; i++) {
      const v = VERT['T' + i], y0 = v.c[1] - 0.2, z = v.c[2], w = v.w + 0.22, d = v.d + 0.22, a0 = K.ao.near([2.2, i < 5 ? 136 - (i - 3) * 0.7 : y0 - 0.6, 0]), org = K.ao.at(a0), wrap = [];
      for (const a of s > 0 ? [62, 95, 118] : [20, -15, -50, -85, -112]) wrap.push([w * Math.sin(a * Math.PI / 180), mix(org[1], y0, i < 5 ? smooth(0, 1, wrap.length / 2) : 1), z + d * Math.cos(a * Math.PI / 180)]);
      N.B(K.ao, a0, [...wrap.slice(s > 0 && i > 7 ? 0 : s > 0 ? 1 : 0), ...ribLine(i, s, 1.12, 0.02)], [0.12, 0.11, 0.1, 0.09, 0.075, 0.055], { flare: 0.4, tip: 0.3, cr: 1 });
    }
    ctx.add('intercostal-a', N.geo({ breath: 1 }), { ...ART, anim: BREATH, side: s > 0 ? 'L' : 'R' });
  }
}
const sternZ = y => { let z = 9.4; while (thoraxSDF(0, y, z) > 0 && z > 0) z -= 0.1; return z; };
/** Линия сосуда под нижним краем ребра i: down — смещение вниз, inn — внутрь; от шейки ребра до t1 длины. */
function ribLine(i, s, down, inn, t1 = 0.93, n = 11) {
  const r = ribPath(i, s, 40), out = [];
  for (let k = 0; k <= n; k++) { const t = mix(0.17, t1, k / n), j = Math.round(t * (r.length - 1)), p = r[j], T = norm(sub(r[Math.min(r.length - 1, j + 1)], r[Math.max(0, j - 1)])), h = [p[0], 0, p[2] + 1.2], o = norm(h), dn = norm(sub([0, -1, 0], mul(T, -T[1]))); const g = add(add(p, mul(dn, down)), mul(o, -inn)); out.push(k === 0 ? add(g, [0, 0, 0.35]) : g); }
  return out;
}

// ───────── артерии руки (левая, правая — зеркально)
async function armArteries(ctx, K) {
  await ctx.step('Артерии руки');
  const N = net('brachial-a'), li = limb(0.75), ax = N.V([[11.0, 141.9, -0.15], [12.6, 141.1, -0.2], [15.2, 138.5, -0.4], [17.3, 134.9, -0.95], [18.5, 131, -1.1], [20.0, 126.2, -1.05], [23.0, 117.2, -0.55], [25.2, 111.9, -0.05], [25.75, 110.4, 0.0], [25.95, 109.6, -0.05]], [0.37, 0.36, 0.35, 0.33, 0.29, 0.27, 0.25, 0.24, 0.23, 0.2], { v0: 27 });
  const ta = N.B(ax, [12.9, 140.9, -0.25], [[12.7, 141.0, 0.9], [12.5, 140.8, 1.7]], [0.16, 0.14], { tip: 0 }), pecF = p => project(thoraxSDF, p, 1.75, 2);
  const pc = N.B(ta, 0.98, [[12.0, 139.4, 3.4], ...[[11.4, 136.6, 5.6], [10.4, 133.4, 7.4], [9.2, 130.6, 8.8]].map(pecF)], [0.11, 0.1, 0.07, 0.05], { flare: 0.1, wig: [0.2, 2] }); N.grow(pc, { n: 5, t0: 0.12, len: 6.2, r: 0.06, seed: 5, fit: pecF, nrm: skinN, ang: 48, depth: 1, sub: 2, lie: 0.5, bias: [-0.25, 0, 0] });
  const ac = N.B(ta, 0.9, [[13.6, 142.4, 2.4], [15.6, 143.6, 1.8], [17.6, 144.3, -0.4]].map(p => under(p, 0.7)), [0.08, 0.05], { flare: 0.2 }); N.grow(ac, { n: 2, t0: 0.5, len: 3, r: 0.04, seed: 6, depth: 0, fit: p => under(p, 0.6) });
  const de = N.B(ta, 0.98, [[14.4, 140.6, 2.9], [17.0, 137.6, 2.9], [19.0, 133.6, 2.4], [20.4, 129.6, 2.0]].map(p => under(p, 0.8)), [0.09, 0.07, 0.05], { flare: 0.1 }); N.grow(de, { n: 3, t0: 0.25, len: 6.5, r: 0.055, seed: 7, depth: 1, sub: 1, nrm: skinN, ang: 38, fit: li });
  N.B(ta, 0.95, [[11.6, 142.2, 2.3], [9.8, 142.4, 2.8]], [0.06, 0.04], { flare: 0.2 });
  const lt = N.B(ax, [14.2, 139.6, -0.3], [[13.5, 138.3, -0.8], [13.0, 136.8, -0.1], ...[[13.6, 133.8, 1.9], [14.2, 129.6, 2.0], [14.2, 125.6, 1.6], [13.8, 122.6, 1.2]].map(p => project(thoraxSDF, p, 1.35, 3))], [0.12, 0.11, 0.1, 0.08, 0.05]); N.grow(lt, { n: 4, t0: 0.2, len: 4.6, r: 0.05, seed: 8, depth: 0, nrm: skinN, ang: 40, lie: 0.5, fit: OUT(1.35) });
  const sb = N.B(ax, [16.1, 137.1, -0.7], [[15.5, 135.6, -2.6], [14.9, 133.2, -4.4]], [0.21, 0.19], { tip: 0 }), td = N.B(sb, 0.98, [[14.6, 130.4, -5.2], [14.2, 126.4, -5.8], [13.6, 121.6, -6.4]].map(p => project(thoraxSDF, p, 1.5, 3)), [0.12, 0.1, 0.06], { flare: 0.05, lead: false }); N.grow(td, { n: 4, t0: 0.15, len: 6, r: 0.055, seed: 9, depth: 1, sub: 1, nrm: skinN, ang: 42, lie: 0.55, fit: OUT(1.55) });
  const cs = N.B(sb, 0.8, [[14.6, 133.4, -6.2], [13.2, 132.8, -8.8], [11.4, 133.2, -11.0]].map(p => under(p, 1)), [0.12, 0.1, 0.07], { flare: 0.2 }); N.grow(cs, { n: 3, t0: 0.35, len: 4.8, r: 0.055, seed: 10, depth: 1, sub: 1, nrm: skinN, lie: 0.4, fit: p => under(p, 0.9) });
  const pch = N.B(ax, [17.2, 135.2, -0.95], [[17.5, 135.0, -2.6], [18.4, 135.5, -4.1], [19.9, 136.0, -4.0], [20.9, 136.1, -2.7], [21.0, 136.0, -1.2]], [0.14, 0.13, 0.11, 0.08, 0.06]); N.grow(pch, { n: 4, t0: 0.42, len: 7, r: 0.06, seed: 11, depth: 1, sub: 1, fit: limb(1.0), dir: p => add(mul(norm(sub(p, [18.7, p[1], -2.1])), 0.8), [0.1, -0.7, 0]), spread: 0.25, ang: 66, lie: 0.1, bias: [0.34, -1.5, 0] });
  const ach = N.B(ax, [17.0, 135.6, -0.9], [[17.6, 136.0, -0.2], [18.9, 136.3, -0.15], [20.1, 136.3, -0.6], [20.9, 136.2, -1.4]], [0.09, 0.08, 0.06]); N.B(ach, 0.45, [[18.5, 137.8, 0.3], [18.7, 139.6, 0.45]], [0.05, 0.03]);
  // глубокая артерия плеча: спираль позади кости
  const pr = N.B(ax, [18.3, 131.8, -1.1], [[18.9, 130.2, -2.6], [20.2, 127.8, -4.1], [21.9, 124.6, -4.2], [23.7, 121.6, -3.6], [25.0, 119.0, -2.2], [26.4, 115.6, -0.9], [27.9, 111.6, -0.6], [28.6, 109.2, -0.5]].map(p => clearBones(p, 0.2)), [0.17, 0.16, 0.14, 0.12, 0.1, 0.07]); N.grow(pr, { n: 5, t0: 0.1, t1: 0.7, len: 6.4, r: 0.065, ang: 36, seed: 12, depth: 1, sub: 1, fit: li });
  const suc = N.B(ax, [20.2, 125.6, -1.05], [[20.9, 120.8, -1.9], [22.2, 115.4, -3.2], [23.1, 112.6, -4.25], [24.2, 110.4, -4.0], [25.2, 108.6, -2.2]], [0.1, 0.09, 0.06], { tip: 0.2 }), iuc = N.B(ax, [24.2, 114, -0.3], [[23.2, 113.4, -1.4], [22.6, 112.2, -2.6], [23.4, 110.6, -2.0]], [0.075, 0.05]);
  N.grow(suc, { n: 2, t0: 0.1, t1: 0.6, len: 4.6, r: 0.045, seed: 13, depth: 0, fit: li }); N.grow(ax, { n: 6, t0: 0.38, t1: 0.86, len: 6.6, r: 0.07, ang: 38, seed: 14, depth: 1, sub: 1, fit: li, dir: (p, t, i) => [i % 2 ? 0.8 : -0.6, 0, 1], spread: 0.5 });

  // предплечье и кисть
  const F = net('radial-a'), G = net('ulnar-a'), v0 = ax.v0 + ax.L - 1.2;
  const ra = F.V([[25.62, 110.9, 0.0], [26.2, 109.4, 0.05], [27.2, 107.2, 0.5], [29.4, 101.0, 0.85], [32.9, 91.2, 1.15], [34.4, 87.3, 1.1], [35.4, 86.3, 1.0], [36.35, 85.6, 0.25], [36.55, 84.7, -0.75], [36.75, 83.6, -0.85], [36.95, 82.7, -0.25], [36.6, 82.15, 0.7]], [0.2, 0.17, 0.165, 0.155, 0.15, 0.145, 0.14, 0.14, 0.135, 0.13, 0.13, 0.12], { v0 });
  const ul = G.V([[25.62, 110.9, 0.0], [26.0, 109.2, -0.2], [26.6, 106.8, -0.25], [27.6, 102.6, 0.05], [29.8, 93.6, 0.55], [31.3, 87.6, 0.95], [31.75, 85.3, 1.25]], [0.21, 0.19, 0.18, 0.17, 0.165, 0.155, 0.15], { v0 });
  N.fuse([[ax, ax.L - 3, ax.L - 0.4, true, false], [ra, 0.2, 2.6, false, true], [ul, 0.2, 2.6, false, true]], { k: 0.2, cell: 0.11 });
  const rr = F.B(ra, [27.0, 107.6, 0.45], [[28.0, 108.4, 0.6], [28.4, 110.4, 0.3], [27.9, 112.8, -0.2]], [0.08, 0.05]), ur = G.B(ul, [26.2, 108.6, -0.2], [[25.0, 108.6, -1.2], [24.3, 110.2, -3.3], [23.8, 112.4, -4.4]], [0.08, 0.05]);
  const ci = G.B(ul, [26.5, 107, -0.25], [[27.2, 105.9, -0.9], [27.8, 104.8, -1.2]], [0.12, 0.11], { tip: 0 }), ai = G.B(ci, 0.98, [[28.9, 101, -1.0], [30.4, 94.6, -0.75], [32.0, 88.8, -0.1]], [0.09, 0.08, 0.05], { flare: 0.05 }), pi = G.B(ci, 0.95, [[28.3, 103.8, -2.6], [29.4, 99.0, -3.2], [30.8, 93.4, -2.9], [32.3, 88.0, -2.3]], [0.08, 0.07, 0.045], { flare: 0.05 });
  F.grow(ra, { n: 5, t0: 0.08, t1: 0.58, len: 5.6, r: 0.05, ang: 34, seed: 15, depth: 1, sub: 1, fit: li, dir: [0.8, 0, 0.3], spread: 0.8 }); G.grow(ul, { n: 5, t0: 0.16, t1: 0.74, len: 5.4, r: 0.05, ang: 34, seed: 16, depth: 1, sub: 1, fit: li, dir: [-0.8, 0, 0.2], spread: 0.8 }); G.grow(pi, { n: 3, t0: 0.08, t1: 0.7, len: 4.6, r: 0.04, ang: 34, seed: 17, depth: 0, fit: li, dir: [0, 0, -1] });
  // поверхностная ладонная дуга, общие и собственные пальцевые
  const mc = BONY.mcp, tp = BONY.tips, H = net('hand-a');
  const spa = G.link(ul, 1, [[32.0, 83.9, 1.3], [32.4, 82.2, 1.38], [33.3, 80.9, 1.45], [34.6, 80.5, 1.46], [35.7, 81.2, 1.5], [35.9, 82.6, 1.5], [35.3, 84.6, 1.4]], ra, [34.9, 86.3, 1], [0.14, 0.13, 0.12, 0.11, 0.09, 0.075], { flare: 0, rootR: 0 });
  const web = i => { const a = add(mc[i], mul(norm(sub(tp[i], mc[i])), 0.5)), b = add(mc[i + 1], mul(norm(sub(tp[i + 1], mc[i + 1])), 0.5)); const c = lerp3(a, b, 0.5); return [c[0], c[1], Math.max(a[2], b[2]) + 0.35]; };
  const fingerSide = (i, sd) => { const f = norm(sub(tp[i], mc[i])), L = dist(tp[i], mc[i]), pn = i ? [0, 0, 1] : norm([0.35, 0.1, 1]), l = mul(norm(cross(f, pn)), sd), n = cross(l, f), nn = n[2] > 0 ? n : mul(n, -1), k = i === 4 ? 0.85 : 1; return [0.24, 0.5, 0.76, 0.93].map((t, j) => add(lerp3(mc[i], tp[i], t), add(mul(l, [0.58, 0.52, 0.44, i ? 0.2 : 0.42][j] * k), mul(nn, [0.36, 0.31, 0.27, i ? 0.22 : 0.34][j] * k)))); };
  const lat = (i, q) => { const f = norm(sub(tp[i], mc[i])); return cross(f, [0, 0, 1])[0] * (q[0] - mc[i][0]) > 0 ? 1 : -1; };
  for (let i = 1; i < 4; i++) { const w = web(i), s = spa.near(lerp3([34.6, 80.5, 1.46], w, 0.15)), c = G.B(spa, s, [lerp3(spa.at(s), w, 0.5), w], [0.09, 0.08], { tip: 0, lead: false }); for (const j of [i, i + 1]) G.B(c, 1, fingerSide(j, lat(j, w)), [0.065, 0.058, 0.045], { flare: 0, rootR: 0, tip: 0.3 }); }
  G.B(spa, 0.2, [[32.3, 80.4, 1.35], [32.2, 78.6, 1.1], ...fingerSide(4, lat(4, [30, 78, 0]))], [0.07, 0.06, 0.045]);
  const dpa = F.link(ra, 1, [[35.4, 82.3, 1.05], [34.2, 82.2, 1.1], [33.1, 82.7, 1.1], [32.3, 83.6, 1.25]], ul, 0.985, [0.12, 0.11, 0.09, 0.075], { flare: 0, rootR: 0 });
  for (let i = 1; i < 4; i++) F.B(dpa, 0.16 + 0.2 * i, [lerp3(dpa.at(0.16 + 0.2 * i), web(i), 0.55), add(web(i), [0, 0.35, -0.45])], [0.055, 0.04], { lead: false });
  const pp = F.B(ra, 0.985, [[36.5, 81.6, 1.5], [36.9, 80.8, 2.3], ...fingerSide(0, 1)], [0.085, 0.07, 0.05], { lead: false }); F.B(pp, 0.32, fingerSide(0, -1), [0.06, 0.045]); F.B(ra, 0.99, [[36.6, 81.0, 1.35], [37.8, 78.8, 1.45], ...fingerSide(1, lat(1, [40, 78, 0]))], [0.075, 0.062, 0.045], { lead: false });
  // тыльная сеть запястья
  const dc = F.B(ra, [36.55, 84.6, -0.75], [[35.6, 84.4, -1.3], [34.0, 83.6, -1.45], [32.3, 84.0, -1.35]], [0.07, 0.05]); for (let i = 1; i < 4; i++) F.B(dc, 0.25 * i, [lerp3([35.0 - i * 0.7, 82, -1.3], web(i), 0.3), add(web(i), [0, 0.8, -1.4])], [0.045, 0.03], { lead: false });
  Object.assign(K, { ax, ra, ul });
  both(ctx, 'brachial-a', N.geo({ breath: 1 }), { ...ART, anim: BREATH }); both(ctx, 'radial-a', F.geo(), ART, { part: 'Лучевая артерия', partLat: 'Arteria radialis' }); both(ctx, 'radial-a', G.geo(), ART, { part: 'Локтевая артерия', partLat: 'Arteria ulnaris' });
}

// ───────── брюшная аорта и её ветви
const abd = p => { const q = [p[0], p[1], p[2]]; return abdomenSDF(...q) > -0.3 ? project(abdomenSDF, q, -0.3, 3) : q; };
async function abdomen(ctx, K) {
  await ctx.step('Брюшная аорта и чревный ствол');
  const v0 = K.ao.v0 + K.ao.L - 1.3, N = net('aorta-abd'), aa = curve([[0.25, 118.3, -1.7], [0.2, 116.8, -1.25], [0.2, 113.5, -0.4], [0.3, 109, 0.35], [0.3, 105.6, 0.62], [0.3, 104.5, 0.62]], [1.0, 1.0, 0.95, 0.9, 0.87, 0.84], { v0 });
  const at = y => v0 + 118.2 - y, st = (P, r) => curve(P, r, { v0: at(P[0][1]) });
  const ce = st([[0.2, 116.7, -0.9], [0.18, 116.85, 0.3], [0.15, 116.9, 1.05]], [0.42, 0.37, 0.35]), sm = st([[0.2, 115.1, -0.7], [0.2, 114.5, 0.3], [0.22, 113.7, 0.75]], [0.4, 0.34, 0.31]), im = st([[0.4, 107.8, 0.5], [0.75, 107.1, 1.25], [1.1, 106.0, 1.5]], [0.26, 0.21, 0.19]);
  const rl = st([[0.3, 113.8, -0.45], [1.3, 113.75, -0.7], [2.0, 113.65, -1.2]], [0.36, 0.31, 0.29]), rR = st([[0.1, 113.6, -0.45], [-0.9, 113.45, -0.75], [-1.55, 113.3, -1.1]], [0.36, 0.31, 0.29]);
  const cl = curve([[0.3, 104.9, 0.62], [0.9, 103.4, 0.65], [2.3, 100.8, 0.25], [3.6, 98.7, -0.55], [4.6, 97.3, -1.15]], [0.58, 0.55, 0.52, 0.5, 0.48], { v0: at(104.9) }), cr = curve([[0.3, 104.9, 0.62], [-0.45, 103.4, 0.98], [-1.6, 101.6, 1.3], [-3.0, 99.6, 0.65], [-4.6, 97.3, -1.05]], [0.58, 0.55, 0.52, 0.5, 0.48], { v0: at(104.9) });
  N.tube(aa); N.fuse([[aa, 0.7, 6.1, true, true], [ce, 0, 99, false, true], [sm, 0, 99, false, true], [rl, 0, 99, false, true], [rR, 0, 99, false, true]], { k: 0.5, cell: 0.24, aoR: 1.0 }); N.fuse([[aa, 11.6, 99, true, false], [cl, 0, 2.6, false, true], [cr, 0, 2.6, false, true]], { k: 0.5, cell: 0.23, aoR: 1.0 }); N.fuse([[aa, 9.6, 11.8, true, true], [im, 0, 99, false, true]], { k: 0.4, cell: 0.22 });
  for (const [i, n] of ['L1', 'L2', 'L3', 'L4'].entries()) for (const s of [1, -1]) { const v = VERT[n], w = v.w + 0.2, d = v.d + 0.2, q = [35, 70, 105].map(a => [s * w * Math.sin(a * Math.PI / 180), v.c[1] - 0.1, v.c[2] + d * Math.cos(a * Math.PI / 180)]), l = N.B(aa, [s * 0.2 + 0.25, v.c[1] + 0.5, 0], [...q, [s * 3.6, v.c[1] - 0.6, v.c[2] - 2.6], [s * (i < 3 ? 6 : 5), v.c[1] - 0.9, v.c[2] - (i < 3 ? 4.1 : 2.4)], [s * (i < 3 ? 8.8 : 7), v.c[1] - 1.2, v.c[2] - (i < 3 ? 3.4 : 1.4)]], [0.12, 0.1, 0.09, 0.075, 0.05]); N.B(l, 0.55, [[s * 2.6, v.c[1] - 0.8, v.c[2] - 4.4], [s * 2.2, v.c[1] - 1.6, v.c[2] - 6]], [0.06, 0.04]); }
  N.B(aa, 0.985, [[0.15, 103.2, 0.05], [0.05, 101.0, -1.0], [0, 98.8, -1.65], [0, 96.6, -3.3], [0, 93, -5.4]], [0.09, 0.08, 0.05], { lead: false }); // срединная крестцовая
  for (const s of [1, -1]) {
    const ph = N.B(aa, [0.2, 117.2, -1.3], [[s * 1.0 + 0.2, 118.4, -1.3], [s * 2.6, 121.4, -2.4], [s * 4.8, 124.2, -3.6], [s * 7.4, 125.0, -3.2], [s * 9.4, 124.2, -1.0]].map(p => { const y = diaphragmY(p[0], p[2]) - 0.55; return p[1] > y ? [p[0], y, p[2]] : p; }), [0.11, 0.1, 0.08, 0.05]); N.grow(ph, { n: 4, t0: 0.4, len: 4.6, r: 0.05, seed: 3, depth: 0, fit: p => [p[0], Math.min(diaphragmY(p[0], p[2]) - 0.5, 128), p[2]] });
    N.B(ph, 0.2, [[s * 2.6, 119.8, -3.6], [s * 3.9, 119.6, -4.4]], [0.06, 0.04]);
    N.B(aa, [s * 0.3 + 0.2, 110.6, 0.1], [[s * 1.6 + 0.2, 109.4, s < 0 ? 1.75 : 0.9], [s * 3.4, 106.4, 1.1], [s * 4.8, 102, 1.2], [s * 6.4, 97.6, 2.0], [s * 7.9, 95.4, 3.6], [s * 6.4, 93.6, 5.7], [s * 4.1, 91.6, 6.7], [s * 2.6, 89.2, 6.9], [s * 2.2, 86.8, 6.7]], [0.1, 0.09, 0.085, 0.08, 0.07, 0.06], { wig: [0.12, 2.2], seed: 5, tip: 0.1 });
  }
  ctx.add('aorta-abd', N.geo({ pulse: 0.05 }), { ...ART, anim: PULSE });

  // чревный ствол
  const C = net('celiac'), S = ORGANS.stomach, sp = ORGANS.spleen, trunkC = C.V([[0.18, 116.85, 0.25], [0.15, 116.95, 1.0], [0.18, 117.1, 1.6]], [0.33, 0.33, 0.32], { v0: ce.v0 + 1.1 }), cv = trunkC.v0 + trunkC.L - 0.25;
  const cha = C.V([[0.18, 117.05, 1.45], [-0.5, 116.95, 2.0], [-1.3, 116.1, 2.35], [-1.75, 116.1, 2.5], [-2.2, 116.7, 2.35], [-2.65, 117.4, 2.3]], [0.25, 0.24, 0.23, 0.2, 0.19, 0.18], { v0: cv, wig: [0.08, 1.4] });
  const spl = C.V([[0.18, 117.05, 1.45], [1.1, 117.4, 1.35], [2.4, 116.9, 0.55], [3.5, 117.4, -0.5], [4.6, 117.0, -1.3], [5.6, 118.1, -2.2], [6.6, 117.9, -3.1], [7.6, 119.0, -3.6], [8.5, 119.5, -3.8]], [0.27, 0.27, 0.26, 0.26, 0.25, 0.24, 0.23, 0.22], { v0: cv, wig: [0.5, 1.5], seed: 4 });
  const lga = C.V([[0.18, 117.05, 1.45], [0.75, 118.3, 1.15], [1.5, 119.9, 0.35], [2.4, 121.0, 0.0], [3.3, 120.6, 0.35], [3.9, 118.8, 1.3], [3.75, 116.6, 2.6], [3.1, 115.0, 3.6]], [0.18, 0.17, 0.16, 0.15, 0.13, 0.11, 0.09], { v0: cv, tip: 0 });
  C.fuse([[trunkC, 0.2, 99, true, false], [cha, 0, 1.5, false, true], [spl, 0, 1.5, false, true], [lga, 0, 1.1, false, true]], { k: 0.26, cell: 0.1 });
  const gut = p => abd(p);
  for (const [w, q] of [[0.98, [[9.6, 121.6, -4.6], [10.3, 123.2, -5.0]]], [0.97, [[9.8, 119.9, -4.8], [10.7, 120.2, -5.4]]], [0.96, [[9.5, 117.9, -4.4], [10.2, 116.8, -4.9]]], [0.95, [[9.3, 120.8, -4.4], [10.0, 121.4, -5.4]]]]) { const v = C.B(spl, w, q, [0.13, 0.1, 0.07], { lead: false }); C.grow(v, { n: 3, t0: 0.5, len: 1.5, r: 0.05, seed: 7, depth: 0 }); }
  const lge = C.B(spl, 0.93, [[8.9, 118.4, -2.6], [10.2, 116.4, -0.2], [10.4, 113.9, 2.0], [9.2, 111.9, 3.6]], [0.12, 0.11, 0.09, 0.07], { tip: 0, wig: [0.1, 1.6] }); for (let i = 0; i < 3; i++) C.B(spl, 0.88 + i * 0.03, [[8.2 + i * 0.4, 121.6 + i, -3.4], [8.0 + i * 0.7, 124.0 + i * 0.5, -3.0]], [0.055, 0.035]);
  for (let i = 0; i < 5; i++) C.B(spl, 0.2 + i * 0.13, [add(spl.at(0.2 + i * 0.13), [0.1, -0.9, 0.35]), add(spl.at(0.2 + i * 0.13), [0.3, -1.6, 0.6])], [0.05, 0.03]);
  const gda = C.B(cha, 0.5, [[-1.8, 114.9, 2.6], [-2.05, 113.2, 2.7], [-2.0, 111.9, 3.2]], [0.16, 0.15, 0.14], { tip: 0 }), rge = C.B(gda, 1, [[-0.9, 111.3, 4.6], [1.6, 110.9, 5.8], [4.6, 110.9, 5.9], [7.4, 111.3, 5.1], [9.2, 111.9, 3.6]], [0.12, 0.11, 0.09, 0.07], { flare: 0, rootR: 0, tip: 0, wig: [0.1, 1.6] });
  for (const [z, sd] of [[2.3, 0], [-0.4, 1]]) C.B(gda, 0.75, [[-3.0, 113.2, z], [-4.0, 111.4, z - 0.2], [-3.9, 109.2, z - 0.1], [-2.6, 107.9, z]], [0.075, 0.065, 0.05], { seed: sd });
  C.grow(rge, { n: 8, t0: 0.08, t1: 0.98, len: 2.8, r: 0.048, ang: 68, lie: 0.25, seed: 8, depth: 1, sub: 1, dir: [0, 1, 0.55], spread: 0.35 }); C.grow(lge, { n: 5, t0: 0.2, t1: 0.98, len: 2.8, r: 0.048, ang: 68, lie: 0.25, seed: 9, depth: 1, sub: 1, dir: [-0.6, 0.7, 0.8], spread: 0.35 });
  C.grow(lga, { n: 7, t0: 0.42, t1: 0.98, len: 3.2, r: 0.055, ang: 62, lie: 0.3, seed: 10, depth: 1, sub: 1, dir: (p, t, i) => [1, i % 2 ? 0.2 : -0.2, i % 2 ? 1 : -0.6], spread: 0.3 });
  const rga = C.B(cha, 0.72, [[-1.2, 115.7, 3.2], [0.4, 114.9, 3.9], [1.9, 114.6, 4.1], [3.1, 115.0, 3.6]], [0.085, 0.075, 0.07], { tip: 0 }); C.grow(rga, { n: 4, t0: 0.3, len: 2.2, r: 0.045, ang: 64, lie: 0.3, seed: 11, depth: 0, dir: [0, -0.7, 0.8] });
  const lv = p => { const y = diaphragmY(p[0], p[2]) - 1.0, lo = mix(113.6, 121.6, clamp((p[0] + 11.5) / 17)) + 0.5; return abdomenSDF(p[0], clamp(p[1], lo, y), p[2]) > -0.8 ? null : [p[0], clamp(p[1], lo, y), p[2]]; };
  const rh = C.B(cha, 1, [[-3.5, 118.2, 2.3], [-5.4, 119.1, 1.6], [-7.8, 120.0, 1.0]], [0.15, 0.13, 0.1], { flare: 0, rootR: 0 }), lh = C.B(cha, 0.96, [[-1.8, 118.2, 3.0], [-0.2, 119.7, 3.5], [1.6, 121.4, 3.9]], [0.13, 0.11, 0.08], { flare: 0.1 });
  C.grow(rh, { n: 5, t0: 0.3, len: 5.2, r: 0.075, seed: 12, depth: 1, sub: 2, fit: lv, lie: 0.45 }); C.grow(lh, { n: 3, t0: 0.4, len: 4, r: 0.065, seed: 13, depth: 1, sub: 2, fit: lv, lie: 0.45 }); C.B(rh, 0.25, [[-3.9, 116.7, 2.2], [-4.8, 114.9, 4.4], [-5.5, 113.6, 6.0]], [0.07, 0.045]);
  ctx.add('celiac', C.geo({ breath: 1 }), { ...ART, anim: BREATH });

  // почечные артерии с сегментарными и надпочечниковыми ветвями
  for (const s of [1, -1]) {
    const R = net('renal-a'), O = s > 0 ? ORGANS.kidneyL : ORGANS.kidneyR, h = O.hilum, ra = s > 0 ? R.V([[1.0, 113.75, -0.6], [2.0, 113.65, -1.2], [3.0, 113.6, -2.6], [4.0, 113.55, -3.7]], [0.29, 0.28, 0.27, 0.25], { v0: rl.v0 + 0.8 }) : R.V([[-0.6, 113.5, -0.65], [-1.55, 113.3, -1.1], [-2.5, 112.9, -2.0], [-3.4, 112.4, -3.1], [-4.0, 112.0, -3.8]], [0.29, 0.28, 0.27, 0.26, 0.25], { v0: rR.v0 + 0.8 });
    for (const [i, q] of [[0, [[0.7, 1.7, 0.35], [1.7, 3.2, 0.2]]], [1, [[0.9, 0.7, 0.6], [2.0, 1.4, 0.75]]], [2, [[0.9, -0.5, 0.6], [2.1, -1.1, 0.75]]], [3, [[0.7, -1.5, 0.3], [1.6, -3.0, 0.25]]], [4, [[0.8, 0.2, -0.5], [1.9, 0.3, -0.7]]]]) { const v = R.B(ra, 0.86 + i * 0.03, q.map(d => [h[0] + s * d[0], h[1] + d[1], h[2] + d[2]]), [0.14, 0.12, 0.08], { lead: false, flare: 0.25 }); R.grow(v, { n: 3, t0: 0.45, len: 1.3, r: 0.05, seed: 3 + i, depth: 0, steps: 3 }); }
    R.B(ra, 0.55, [[s * 3.2, h[1] + 2.4, -3.8], [s * 4.2, h[1] + 4.6, -4.6]], [0.06, 0.04]); R.B(ra, 0.8, [[s * 3.9, h[1] - 1.8, -3.6], [s * 3.9, h[1] - 4, -2.7]], [0.05, 0.035]);
    ctx.add('renal-a', R.geo({ breath: 1 }), { ...ART, anim: BREATH, side: s > 0 ? 'L' : 'R' });
  }
  mesenteric(ctx, sm, im); return { cl, cr, spl, rl, rR };
}
/** Веер брыжейки: корень root(u) → наружный край rim(u); дуги-аркады k порядков и прямые сосуды. */
function fan(N, par, par0, par1, rim, o) {
  const n = o.n, br = [], P = (u, r) => { const a = par.at(mix(par0, par1, u)), b = rim(u), p = lerp3(a, b, r); p[2] += (o.bow ?? 0.5) * Math.sin(Math.PI * r) + 0.22 * Math.sin(u * 23 + r * 5); return p; };
  for (let i = 0; i < n; i++) { const u = (i + 0.5) / n; br.push(N.B(par, mix(par0, par1, u), [0.25, 0.45, o.r1 ?? 0.62].map(r => P(u, r)), [o.r, o.r * 0.9, o.r * 0.8], { tip: 0, seed: i })); }
  const arc = (u0, u1, r0, h, r) => N.V([0, 0.25, 0.5, 0.75, 1].map(t => P(mix(u0, u1, t), r0 + h * Math.sin(Math.PI * t))), [r, r * 0.92, r], { v0: par.v0 + par.sAt(mix(par0, par1, (u0 + u1) / 2)) + 5 });
  for (let i = 0; i < n - 1; i++) arc((i + 0.5) / n, (i + 1.5) / n, o.r1 ?? 0.62, 0.09, o.r * 0.72);
  for (let i = 0; i < n; i++) { arc(i ? i / n : 0.25 / n, i < n - 1 ? (i + 1) / n : 1 - 0.25 / n, (o.r1 ?? 0.62) + 0.085, 0.07, o.r * 0.52); }
  const m = n * (o.vr ?? 4); for (let i = 0; i < m; i++) { const u = (i + 0.5) / m, a = 0.80 + 0.035 * Math.sin(i * 2.1), w = 0.012 * Math.sin(i * 2.7), v = N.V([P(u, a - 0.05), P(u + w, a + 0.08), P(u + w * 0.4, 0.97 + 0.05 * Math.sin(i * 1.9))], [0.042, 0.036, 0.024], { v0: par.v0 + par.L * u + 7 }); void v; }
}
const JEJ = [[7.6, 109.4, 2.0], [9.4, 106.2, 2.9], [8.8, 102.2, 4.0], [6.2, 99.0, 4.6], [2.4, 96.4, 4.4], [-1.6, 95.0, 3.9], [-4.6, 95.8, 3.2], [-6.4, 97.6, 2.6]];
function mesenteric(ctx, sm, im) {
  const N = net('mesenteric-sup'), rim = (() => { const p = spline(JEJ, 60); return u => { const f = clamp(u) * 60, i = Math.min(59, Math.floor(f)); return lerp3(p[i], p[i + 1], f - i); }; })();
  const a = N.V([[0.2, 114.35, 0.4], [0.24, 113.4, 0.9], [0.3, 111.9, 1.95], [0.45, 109.6, 3.0], [0.4, 107.2, 3.75], [-0.3, 104.6, 3.9], [-1.7, 102.4, 3.7], [-3.8, 100.8, 3.0], [-6.2, 99.9, 2.3]], [0.32, 0.32, 0.31, 0.3, 0.28, 0.25, 0.21, 0.17, 0.12], { v0: sm.v0 + 0.9, tip: 0 });
  fan(N, a, 0.3, 0.97, rim, { n: 11, r: 0.105, vr: 5, bow: 0.5 });
  // ободочные ветви и краевая артерия (Drummond): отступ внутрь от оси кишки
  const O = ORGANS, asc = [[-7.0, 100.4, 2.3], [-7.3, 104.0, 1.9], [-7.4, 108.0, 1.6], [-6.6, 109.6, 2.4]], tr = [[-6.0, 109.6, 3.4], [-3.0, 110.9, 3.9], [0.4, 111.2, 4.1], [3.4, 111.1, 4.0], [6.4, 113.0, 2.8], [8.0, 115.2, 0.6], [8.2, 116.2, -1.4]], des = [[8.0, 113.4, -1.8], [7.7, 109, -1.2], [7.4, 105, -0.6], [6.6, 101.6, 0.6], [5.6, 99.6, 1.6]];
  const ma = N.V([...asc, ...tr], [0.09, 0.1, 0.1, 0.1, 0.095, 0.09], { v0: a.v0 + 12, tip: 0, wig: [0.2, 2.4] });
  const ic = N.B(a, 0.82, [[-4.6, 102.3, 2.9], [-6.2, 101.2, 2.5], [-7.05, 100.7, 2.3]], [0.13, 0.12, 0.1], { tip: 0 }), rc = N.B(a, 0.52, [[-1.1, 106.2, 4.5], [-2.8, 106.4, 3.7], [-5.2, 106.2, 2.6], [-7.3, 106.0, 1.8]], [0.13, 0.12, 0.115, 0.1], { tip: 0 }), mcA = N.B(a, 0.2, [[-0.2, 110.2, 3.3], [-0.9, 110.8, 3.9], [-1.4, 111.0, 4.0]], [0.15, 0.13, 0.11], { tip: 0 });
  N.B(mcA, 0.6, [[1.0, 111.0, 4.0], [2.8, 111.2, 4.0]], [0.1, 0.09], { tip: 0 }); N.B(ic, 0.7, [[-6.9, 98.9, 1.4], [-6.9, 96.6, 1.0], [-6.4, 94.6, 1.3]], [0.06, 0.04]); N.B(rc, 0.65, [[-6.6, 107.6, 2.2], [-7.3, 108.6, 1.8]], [0.08, 0.07], { tip: 0 });
  const vasa = (net_, v, n, tgt, seed) => { for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, p = v.at(t), q = tgt(p, t); net_.B(v, t, [add(lerp3(p, q, 0.5), mul(v.tan(t), 0.16 * Math.sin(i * 2.7))), lerp3(p, q, 1 + 0.12 * Math.sin(i * 1.9))], [0.05, 0.03], { lead: false, seed: seed + i }); } };
  const toward = P => { const c = spline(P, 40); return p => { let b = 1e9, k = 0; c.forEach((q, i) => { const d = dist(p, q); if (d < b) { b = d; k = i; } }); const d = sub(c[k], p); return add(p, mul(norm(d), Math.max(0.3, len(d) - 1.75))); }; };
  vasa(N, ma, 26, toward([...O.colonAsc, ...O.colonTrans.slice(1)]), 1); N.B(a, 0.09, [[-1.2, 113.0, 1.4], [-2.6, 112.0, 1.3]], [0.07, 0.05]);
  ctx.add('mesenteric-a', N.geo({ breath: 1 }), { ...ART, anim: BREATH, part: 'Верхняя брыжеечная артерия', partLat: 'Arteria mesenterica superior' });
  const M = net('mesenteric-inf'), ia = M.V([[0.62, 107.35, 1.0], [1.1, 106.0, 1.5], [1.7, 103.2, 1.7], [2.2, 100.4, 1.3], [2.3, 98.2, 0.1], [1.7, 96.0, -2.2], [0.9, 93.8, -4.0]], [0.2, 0.19, 0.18, 0.16, 0.14, 0.12, 0.1], { v0: im.v0 + 1.1 });
  const md = M.V([tr[6], ...des, [4.4, 98.7, 1.9], [2.9, 98.4, 1.1]], [0.09, 0.09, 0.085, 0.08, 0.07], { v0: ma.v0 + ma.L, tip: 0, wig: [0.2, 2.4], seed: 3 }), lc = M.B(ia, 0.16, [[3.2, 106.2, 1.2], [5.4, 107.0, 0.2], [7.6, 107.6, -1.0]], [0.13, 0.115, 0.095], { tip: 0 }); M.B(lc, 0.55, [[5.8, 109.6, -0.3], [7.8, 112.2, -1.6]], [0.09, 0.08], { tip: 0 });
  for (const [t, q] of [[0.32, [[3.9, 103.2, 1.5], [6.0, 102.0, 1.1], [6.9, 102.4, 0.3]]], [0.42, [[3.4, 101.2, 1.9], [4.8, 100.0, 1.9], [5.5, 99.6, 1.6]]], [0.52, [[2.9, 99.8, 1.8], [3.2, 98.9, 1.5]]]]) M.B(ia, t, q, [0.085, 0.075, 0.07], { tip: 0 });
  vasa(M, md, 17, toward([...O.colonDesc, ...O.colonSigm.slice(1, 5)]), 50); for (const s of [1, -1]) { const v = M.B(ia, 0.97, [[s * 1.7, 92.0, -5.2], [s * 1.9, 89.6, -5.4], [s * 1.7, 87.0, -4.4]], [0.08, 0.065, 0.045], { lead: false }); M.grow(v, { n: 4, t0: 0.3, len: 1.4, r: 0.035, seed: 60, depth: 0, steps: 3 }); }
  ctx.add('mesenteric-a', M.geo({ breath: 1 }), { ...ART, anim: BREATH, part: 'Нижняя брыжеечная артерия', partLat: 'Arteria mesenterica inferior' });
}

// ───────── таз и нога (левая → зеркало)
async function legArteries(ctx, A) {
  await ctx.step('Артерии таза и ноги');
  for (const s of ['L', 'R']) { const N = net('iliac-com'); const v = N.tube(s === 'L' ? A.cl : A.cr, { tip: 0 }); void v; ctx.add('iliac-a', N.geo(), { ...ART, side: s, part: 'Общая подвздошная артерия', partLat: 'Arteria iliaca communis' }); }
  const E = net('iliac-ext'), I = net('iliac-int'), v0 = A.cl.v0 + A.cl.L - 0.6, cm = curve([[3.4, 99.0, -0.4], [4.2, 97.95, -0.9], [4.65, 97.2, -1.15]], [0.48, 0.47, 0.44], { v0: v0 - 2 });
  const ex = E.V([[4.4, 97.65, -1.0], [4.85, 96.8, -0.45], [5.6, 95.8, 1.2], [6.45, 95.3, 3.0], [7.05, 94.4, 4.5], [7.5, 93.0, 5.1], [7.75, 91.6, 5.0]], [0.42, 0.42, 0.42, 0.42, 0.42, 0.42, 0.42], { v0 }), ii = I.V([[4.4, 97.65, -1.0], [4.75, 96.6, -1.9], [4.75, 95.2, -3.3], [4.6, 94.2, -4.6]], [0.33, 0.32, 0.3, 0.28], { v0, tip: 0 });
  I.fuse([[cm, 0, 99, true, false], [ex, 0, 2.2, false, true], [ii, 0, 2.0, false, true]], { k: 0.35, cell: 0.18 });
  const sg = I.B(ii, 0.95, [[4.9, 93.4, -6.2], [5.9, 92.9, -8.2], [7.6, 93.6, -9.7]], [0.2, 0.18, 0.15], { tip: 0, flare: 0.1, lead: false }), glut = p => under(p, 1.4);
  for (const [i, q] of [[0, [[9.0, 95.6, -9.8], [10.6, 98.4, -8.6], [12.2, 100.6, -5.8]]], [1, [[9.4, 93.6, -9.2], [11.8, 94.4, -6.8], [13.6, 95.6, -3.2]]], [2, [[8.0, 91.8, -11], [9.6, 89.6, -10.8]]]].map(([i, q]) => [i, q.map(glut)])) { const v = I.B(sg, 1, q, [0.12, 0.1, 0.06], { flare: 0, rootR: 0 }); I.grow(v, { n: 3, t0: 0.15, t1: 0.8, len: 5.8, r: 0.065, seed: 20 + i, depth: 1, sub: 1, nrm: skinN, lie: 0.5, fit: glut }); }
  const ig = I.B(ii, 0.97, [[4.7, 92.4, -5.4], [5.5, 90.6, -7.4], [7.2, 87.8, -8.8], [8.4, 84.2, -8.6], [9.2, 79.0, -6.6]], [0.17, 0.16, 0.14, 0.1, 0.06], { flare: 0.1, lead: false }); I.grow(ig, { n: 5, t0: 0.4, t1: 0.86, len: 6.4, r: 0.065, seed: 23, depth: 1, sub: 1, nrm: skinN, lie: 0.55, fit: p => under(p, 1.5) });
  const ob = I.B(ii, 0.75, [[5.0, 93.8, -1.8], [4.75, 92.4, 0.8], [4.65, 90.9, 2.6], [5.4, 89.2, 3.2], [6.4, 87.0, 2.6]], [0.11, 0.1, 0.08, 0.05]); I.grow(ob, { n: 2, t0: 0.7, len: 4, r: 0.045, seed: 24, depth: 0 });
  const uv = I.B(ii, 0.7, [[4.2, 94.0, -2.4], [3.7, 92.8, -0.4], [3.3, 92.6, 1.4], [2.6, 93.4, 3.0]], [0.1, 0.085, 0.05]); I.B(uv, 0.75, [[3.0, 91.0, 1.4], [2.4, 89.6, 1.2]], [0.05, 0.035]);
  I.B(ii, 0.92, [[3.9, 92.6, -3.4], [3.4, 90.6, -1.2], [2.6, 89.4, 0.8]], [0.08, 0.06, 0.04]); I.B(ii, 0.94, [[3.8, 92.0, -4.8], [2.8, 90.2, -5.4], [2.0, 89.0, -5.3]], [0.07, 0.05]);
  const pu = I.B(ii, 1, [[4.4, 92.0, -5.8], [4.9, 89.6, -6.9], [4.9, 87.4, -5.8], [4.5, 86.2, -3.4], [3.3, 86.4, -0.4], [2.0, 87.2, 2.2], [0.7, 88.0, 3.8]], [0.12, 0.11, 0.09, 0.06], { flare: 0, rootR: 0 }); I.B(pu, 0.5, [[2.9, 85.0, -4.0], [1.6, 84.4, -4.4]], [0.05, 0.035]);
  I.B(ii, 0.6, [[3.4, 95.2, -5.0], [2.9, 93.6, -6.4], [2.7, 91.6, -7.1]], [0.07, 0.05]); I.B(ii, 0.35, [[5.6, 97.8, -3.6], [7.6, 99.4, -3.4], [10.2, 101.2, -2.2], [11.6, 101.6, 0.4]].map(abd), [0.09, 0.08, 0.05]);
  const ie = E.B(ex, 0.74, [[6.9, 94.7, 5.5], [5.6, 95.8, 6.6], [4.3, 98.6, 7.7], [3.8, 102.4, 8.35], [3.6, 106.2, 8.4]], [0.13, 0.115, 0.09, 0.055], { wig: [0.14, 2.4] }); E.grow(ie, { n: 4, t0: 0.36, len: 4.4, r: 0.05, seed: 25, depth: 1, sub: 1, dir: (p, t, i) => [i % 2 ? 1 : -0.8, 0.4, 0], spread: 0.3, fit: p => (p[0] < 0.4 ? null : [p[0], p[1], clamp(p[2], 7.0, 8.9)]) });
  const dc = E.B(ex, 0.8, [[8.8, 95.0, 5.0], [10.6, 97.2, 5.2], [11.7, 99.4, 4.6], [12.4, 102.0, 2.4], [12.6, 104.0, -0.6]].map(p => under(p, 1.2)), [0.1, 0.09, 0.07, 0.05]); E.B(dc, 0.6, [[11.6, 101.8, 5.6], [11.0, 104.2, 6.2]].map(p => under(p, 1.4)), [0.055, 0.035]);
  both(ctx, 'iliac-a', E.geo({ breath: 1 }), { ...ART, anim: BREATH }, { part: 'Наружная подвздошная артерия', partLat: 'Arteria iliaca externa' }); both(ctx, 'iliac-a', I.geo(), ART, { part: 'Внутренняя подвздошная артерия', partLat: 'Arteria iliaca interna' });

  // бедро
  const F = net('femoral-a'), li = limb(1.1), fa = F.V([[7.3, 93.7, 4.85], [7.65, 92.3, 5.1], [7.85, 86.0, 4.15], [7.3, 74.0, 2.6], [6.95, 63.5, 0.35], [7.8, 57.2, -1.9], [8.5, 53.4, -2.7]], [0.43, 0.43, 0.41, 0.38, 0.35, 0.33, 0.32], { v0: ex.v0 + ex.L - 2.0 });
  const pf = F.B(fa, [7.8, 89.8, 4.6], [[8.6, 88.6, 3.6], [9.4, 85.6, 2.0], [9.9, 80.0, 0.4], [10.1, 73.0, -0.7], [10.0, 66.0, -1.2], [9.7, 60.0, -1.9]], [0.32, 0.31, 0.27, 0.23, 0.18, 0.13, 0.08], { flare: 0 }); F.weld(fa, [7.8, 89.8, 4.6], [pf], 1.5, { cell: 0.165, k: 0.3 });
  for (const [i, y] of [[0, 81.5], [1, 75], [2, 68.5], [3, 62.5]]) { const v = F.B(pf, pf.near([9.9, y + 1, 0]), [[11.0, y + 0.2, -1.5], [12.6, y - 0.2, -1.9], [14.2, y - 0.4, -0.8], [15.0, y - 1.4, 0.8]].map(p => clearBones(p, 0.2)), [0.12, 0.1, 0.08, 0.05]); F.grow(v, { n: 3, t0: 0.3, t1: 0.9, len: 6.6, r: 0.06, seed: 30 + i, depth: 1, sub: 1, fit: li, ang: 62, lie: 0.15, dir: (p, t, j) => [0.3, j === 1 ? 1 : -1, -0.3], spread: 0.25, bias: [0.03, i % 2 ? -0.7 : -0.5, 0] }); }
  const lc = F.B(pf, 0.06, [[10.2, 88.0, 3.7], [12.0, 87.2, 3.4], [13.6, 86.8, 2.6]], [0.18, 0.16, 0.13], { tip: 0 }); const da = F.B(lc, 0.6, [[12.4, 83.6, 4.0], [12.9, 76, 4.6], [13.0, 67, 4.3], [12.8, 59, 3.4], [12.6, 54.8, 2.4]], [0.13, 0.12, 0.1, 0.08, 0.05]); F.grow(da, { n: 5, t0: 0.08, t1: 0.75, len: 7.5, r: 0.06, ang: 30, seed: 35, depth: 1, sub: 1, fit: li, dir: (p, t, j) => [j % 2 ? 1 : -0.8, -0.2, 0.7] });
  const aa = F.B(lc, 1, [[14.6, 89.0, 2.8], [14.8, 92.6, 2.8], [14.0, 95.6, 2.6]], [0.1, 0.08, 0.05], { flare: 0, rootR: 0 }); F.grow(aa, { n: 3, t0: 0.3, len: 4.4, r: 0.05, nrm: skinN, seed: 36, depth: 0, fit: li }); F.B(lc, 0.98, [[15.4, 86.4, 1.2], [15.8, 86.2, -1.2], [14.6, 86.6, -3.2]].map(p => clearBones(p, 0.2)), [0.08, 0.05], { flare: 0.1, lead: false });
  const mcf = F.B(pf, 0.05, [[8.4, 88.2, 1.6], [9.3, 87.4, -0.5], [9.8, 87.4, -3.1], [11.0, 88.5, -4.2], [13.3, 90.3, -4.3]].map(p => clearBones(p, 0.2)), [0.15, 0.14, 0.12, 0.09, 0.06]); F.grow(mcf, { n: 3, t0: 0.25, len: 5.2, r: 0.055, seed: 37, bias: [0, -0.9, 0], depth: 1, sub: 1, fit: li });
  const sup = p => project(bodySDF, p, -0.7, 2); for (const [q, r] of [[[[7.2, 93.0, 6.2], [6.8, 96.4, 7.6], [6.2, 101, 8.6]], 0.07], [[[9.2, 93.4, 5.8], [11.6, 95.6, 5.8], [13.8, 97.6, 4.6]], 0.06], [[[6.0, 91.6, 6.0], [4.0, 91.8, 7.4], [2.4, 91.4, 7.8]], 0.07]]) { const v = F.B(fa, [7.8, 91.2, 4.7], q.map(sup), [r, r * 0.85, r * 0.6]); F.grow(v, { n: 3, t0: 0.3, len: 4, r: 0.04, seed: 38, depth: 0, nrm: skinN, ang: 36, fit: sup }); }
  const dg = F.B(fa, [7.0, 62.8, 0.2], [[5.8, 60, 0.6], [4.7, 56.6, 0.8], [4.5, 53.2, 1.4], [5.2, 50.6, 2.8]], [0.12, 0.1, 0.08, 0.05]); F.grow(dg, { n: 3, t0: 0.15, len: 4.2, r: 0.045, ang: 36, seed: 39, depth: 0, fit: li }); F.grow(fa, { n: 7, t0: 0.1, t1: 0.78, len: 8.5, r: 0.08, ang: 34, seed: 40, depth: 1, sub: 1, fit: li, dir: (p, t, j) => [j % 2 ? 0.9 : -0.9, 0, j % 3 ? 0.5 : -0.4] });
  both(ctx, 'femoral-a', F.geo(), ART);

  // подколенная, голень, стопа
  await ctx.step('Артерии голени и стопы');
  const P = net('popliteal'), T = net('tib-post'), D = net('tib-ant'), B = net('fibular'), pv = fa.v0 + fa.L - 1.5;
  const po = P.V([[8.35, 54.2, -2.5], [8.75, 51.0, -3.25], [8.95, 47.6, -3.35], [9.05, 45.0, -3.0], [9.1, 43.6, -2.8]], [0.31, 0.31, 0.3, 0.29, 0.27], { v0: pv });
  const at = D.V([[9.08, 44.4, -2.9], [9.7, 43.2, -2.2], [10.7, 42.2, -1.1], [11.0, 41.0, 0.1], [10.95, 37, 0.7], [10.7, 28, 0.9], [10.1, 18, 0.95], [9.5, 12, 1.05], [9.35, 9.0, 1.35], [9.5, 7.3, 2.6], [9.6, 6.1, 4.4], [9.35, 5.2, 6.4]], [0.21, 0.2, 0.19, 0.18, 0.175, 0.165, 0.155, 0.15, 0.145, 0.14, 0.13, 0.12], { v0: pv + 9.6 }), tp = T.V([[9.08, 44.4, -2.9], [9.1, 42.4, -2.95], [9.0, 39.6, -2.9], [8.5, 30, -2.5], [7.5, 20, -2.9], [6.75, 13.4, -3.4], [6.35, 9.2, -3.5], [6.3, 6.9, -2.9], [6.6, 5.0, -1.4], [6.95, 4.2, -0.2]], [0.25, 0.23, 0.2, 0.185, 0.175, 0.17, 0.165, 0.16, 0.15, 0.14], { v0: pv + 9.6 });
  P.fuse([[po, po.L - 2.4, 99, true, false], [at, 0, 2.2, false, true], [tp, 0, 2.2, false, true]], { k: 0.24, cell: 0.12 });
  const fi = B.B(tp, [9.05, 40.6, -2.95], [[9.9, 38.6, -3.0], [10.9, 34.6, -3.2], [11.0, 26, -3.4], [10.9, 17, -3.9], [11.0, 10.6, -4.5], [11.0, 7.4, -5.0], [10.3, 4.8, -6.2]], [0.17, 0.16, 0.155, 0.15, 0.14, 0.12, 0.09, 0.06]); B.B(fi, [11, 11.6, -4.4], [[10.3, 10.8, -2.9], [10.5, 9.8, -1.0], [11.2, 7.6, 0.5]], [0.06, 0.045]);
  const lc2 = limb(0.8); B.grow(fi, { n: 5, t0: 0.1, t1: 0.72, len: 6, r: 0.055, ang: 34, seed: 41, depth: 1, sub: 1, fit: lc2, dir: [0.7, 0, -0.8] }); T.grow(tp, { n: 5, t0: 0.08, t1: 0.56, len: 7, r: 0.06, ang: 34, seed: 42, depth: 1, sub: 1, fit: lc2, dir: [-0.5, 0, -1] }); D.grow(at, { n: 6, t0: 0.13, t1: 0.56, len: 6, r: 0.055, ang: 32, seed: 43, depth: 1, sub: 1, fit: lc2, dir: (p, t, j) => [j % 2 ? 0.8 : -0.3, 0, 1] });
  for (const x of [-1, 1]) { const g = P.B(po, 0.35, [[8.8 + x * 1.5, 47.6, -5.0], [8.8 + x * 2.6, 43, -6.2], [8.8 + x * 2.7, 37, -6.6]], [0.13, 0.12, 0.09, 0.06]); P.grow(g, { n: 3, t0: 0.2, t1: 0.8, len: 6.5, r: 0.06, seed: 44 + x, depth: 1, sub: 1, nrm: skinN, ang: 32, fit: lc2 }); }
  // коленная сеть
  const kn = (q, r) => q.map(p => under(clearBones(p, 0.16), 0.6)), sm = P.B(po, 0.12, kn([[7.0, 54.6, -2.8], [5.0, 54.6, -1.6], [4.6, 54.2, 0.4], [5.4, 53.6, 2.8], [6.9, 53.4, 4.6]]), [0.1, 0.09, 0.075, 0.06]), sl = P.B(po, 0.12, kn([[10.4, 54.8, -2.8], [12.6, 54.8, -1.6], [13.1, 54.4, 0.4], [12.4, 53.7, 2.8], [10.9, 53.4, 4.6]]), [0.1, 0.09, 0.075, 0.06]), im = P.B(po, 0.72, kn([[7.2, 46.0, -3.0], [4.9, 45.2, -1.8], [4.5, 45.4, 0.8], [5.6, 47.2, 3.4], [7.0, 49.6, 4.7]]), [0.09, 0.08, 0.07, 0.055]), il = P.B(po, 0.6, kn([[10.8, 48.6, -3.0], [13.0, 48.8, -1.4], [13.3, 48.9, 1.0], [12.3, 49.2, 3.2], [10.9, 50.2, 4.7]]), [0.09, 0.08, 0.07, 0.055]);
  const ring = [0, 45, 90, 135, 180, 225, 270, 315, 360].map(a => [8.9 + 2.5 * Math.cos(a * Math.PI / 180), 51.7 + 2.75 * Math.sin(a * Math.PI / 180), 4.75 + 0.35 * Math.abs(Math.sin(a * Math.PI / 180))]); P.V(ring, 0.055, { v0: pv + 9, wig: [0.12, 1.4] }); P.grow(P.V(ring.slice(0, 5).map(p => [mix(p[0], 8.9, 0.35), mix(p[1], 51.7, 0.35), p[2] + 1.25]), 0.035, { v0: pv + 10 }), { n: 4, t0: 0.1, len: 1.2, r: 0.03, seed: 47, depth: 0, dir: [0, -1, 0.3] });
  D.B(at, [11, 40.6, 0.2], [[11.2, 43.0, 1.8], [11.2, 45.6, 3.2], [10.9, 48.2, 4.2]], [0.075, 0.05]); for (const [s, q] of [[sm, 0], [sl, 0]]) P.B(s, 0.62, [[q + (s === sm ? 4.6 : 13.2), 52.2, 1.4], [s === sm ? 4.7 : 13.2, 49.8, 1.8]], [0.05, 0.035]);
  // стопа: тыльная артерия, дугообразная, подошвенная дуга, пальцевые
  const mh = [BONY.mt1Head, [10.4, 1.95, 11.6], [11.95, 1.85, 11.1], [13.45, 1.7, 10.1], BONY.mt5Head], tt = [BONY.hallux, [11.3, 1.3, 16.2], [12.8, 1.25, 15.2], [14.2, 1.2, 13.7], BONY.toe5], gap = (i, t, dy) => { const a = lerp3(mh[i], tt[i], t), b = lerp3(mh[i + 1], tt[i + 1], t), c = lerp3(a, b, 0.5); return [c[0], c[1] + dy, c[2]]; };
  const base = i => add(mh[i], [[-0.4, 2.6, -7.0], [-0.5, 2.6, -6.6], [-0.7, 2.3, -6.6], [-1.0, 1.7, -6.2], [-1.3, 1.1, -5.6]][i]), mid = (i, t, dy) => { const c = lerp3(lerp3(base(i), mh[i], t), lerp3(base(i + 1), mh[i + 1], t), 0.5); return [c[0], c[1] + dy, c[2]]; };
  D.B(at, [9.5, 7.6, 2.3], [[11.0, 7.0, 2.0], [12.4, 5.6, 1.8], [13.0, 4.6, 2.6]], [0.07, 0.045]); D.B(at, [9.45, 8.6, 1.6], [[8.0, 8.2, 1.4], [6.6, 7.6, 0.6]], [0.065, 0.045]);
  const arc = D.B(at, [9.9, 5.6, 5.6], [[11.2, 5.3, 5.8], [12.7, 4.5, 5.4], [14.0, 3.5, 5.0]], [0.1, 0.085, 0.06]), dig = (N, v, w, i, y1, r) => { const m = N.B(v, w, [mid(i, 0.45, y1), gap(i, 0.05, y1 * 0.8)], [r, r * 0.85], { tip: 0, lead: false }); for (const j of [i, i + 1]) { const sd = (j === i ? 1 : -1) * (j ? 0.45 : 0.62); N.B(m, 1, [0.22, 0.45, 0.72, 0.95].map((t, q) => { const p = lerp3(mh[j], tt[j], t); return [p[0] + sd * [1.25, 1, 1, 0.6][q], p[1] + y1 * (y1 > 0 ? [0.8, 0.75, 0.65, 0.5] : [0.72, 0.56, 0.44, 0.36])[q], p[2]]; }), [r * 0.7, r * 0.55, r * 0.4], { flare: 0, rootR: 0 }); } return m; };
  for (let i = 1; i < 4; i++) dig(D, arc, 0.25 * i, i, 0.75, 0.06); dig(D, at, 1, 0, 0.75, 0.08);
  const mp = T.B(tp, 1, [[6.8, 3.0, 1.6], [7.7, 2.2, 4.4], [7.9, 1.4, 7.4], [8.1, 1.0, 9.4]], [0.1, 0.09, 0.07, 0.05], { flare: 0, rootR: 0 }), lp = T.B(tp, 0.99, [[8.6, 2.6, 0.8], [10.8, 1.7, 2.6], [12.3, 1.35, 5.0], [12.4, 1.4, 6.8], [11.4, 1.7, 8.0], [10.2, 2.0, 8.3], [9.25, 2.9, 7.7], [9.3, 4.6, 6.8]], [0.13, 0.125, 0.12, 0.11, 0.1, 0.1, 0.09], { flare: 0.1, tip: 0, lead: false }); void mp;
  for (let i = 0; i < 4; i++) dig(T, lp, [0.79, 0.7, 0.62, 0.55][i], i, -0.75, 0.065); T.B(tp, [6.0, 7.2, -3], [[6.4, 5.2, -4.4], [7.0, 3.4, -5.8]], [0.07, 0.045]);
  Object.assign(A, { ex, ii, fa, pf, po, tp, at, fi });
  both(ctx, 'tibial-a', P.geo(), ART, { part: 'Подколенная артерия', partLat: 'Arteria poplitea' }); both(ctx, 'tibial-a', T.geo(), ART, { part: 'Задняя большеберцовая артерия', partLat: 'Arteria tibialis posterior' }); both(ctx, 'tibial-a', D.geo(), ART, { part: 'Передняя большеберцовая артерия', partLat: 'Arteria tibialis anterior' }); both(ctx, 'tibial-a', B.geo(), ART, { part: 'Малоберцовая артерия', partLat: 'Arteria fibularis' });
}

// ───────── вены. Строятся от сердца к периферии (v растёт от сердца), поэтому поток dir:-1
/** Вена-спутница вдоль пути: dir — сторона (вектор), d — расстояние между осями. */
function beside(v, t0, t1, dir, d, step = 1.6) { const n = Math.max(4, Math.round((t1 - t0) * v.L / step)), out = []; for (let i = 0; i <= n; i++) { const t = mix(t0, t1, i / n), T = v.tan(t), D = typeof dir === 'function' ? dir(i / n) : dir, e = norm(sub(D, mul(T, dot(D, T)))); out.push(add(v.at(t), mul(e, typeof d === 'function' ? d(t) : d + v.rad(t)))); } return out; }
const rungs = (N, a, b, n, r, sd = 1) => { const R = rng(sd); for (let i = 0; i < n; i++) { const t = (i + 0.35 + 0.4 * R()) / n, u = clamp(t + (R() - 0.5) * 0.03); N.link(a, t, [], b, b.near(a.at(u)), r, { flare: 0.3, flareEnd: 0.3 }); } };
async function upperVeins(ctx, K) {
  await ctx.step('Верхняя полая вена и её притоки');
  const S = net('svc'), sv = curve([[-2.6, 133.5, 0.95], [-2.85, 135.6, 1.3], [-3.0, 138.2, 1.6], [-2.85, 140.2, 1.8], [-2.75, 141.1, 1.85]], [1.0, 0.96, 0.92, 0.9, 0.86]), v0 = sv.L - 0.4;
  const bR = curve([[-2.78, 140.6, 1.82], [-2.95, 141.8, 1.95], [-3.25, 143.0, 1.9], [-3.45, 143.95, 1.65]], [0.7, 0.68, 0.66, 0.62], { v0 }), bL = curve([[-2.72, 140.5, 1.8], [-1.9, 141.35, 2.25], [-0.3, 142.0, 2.65], [1.5, 142.8, 2.55], [2.8, 143.5, 2.05], [3.45, 143.95, 1.65]], [0.7, 0.66, 0.62, 0.61, 0.62, 0.62], { v0 });
  const az0 = curve([[-3.0, 137.7, 1.4], [-3.25, 138.15, 0.4], [-3.3, 138.35, -0.7]], [0.42, 0.36, 0.34], { v0: 4.2 });
  S.tube(sv, { flat: [0.88, [0, 0, 1]] }); S.fuse([[sv, 3.0, 99, true, false], [bR, 0, 2.0, false, true], [bL, 0, 2.3, false, true], [az0, 0, 99, false, true]], { k: 0.6, cell: 0.25, flat: 0.88, aoR: 1.1 });
  ctx.add('svc', S.geo({ breath: 1 }), { ...VEN, anim: BREATH, pin: [-3.1, 138.6, 2.4] });
  for (const s of [1, -1]) {
    const sd = s > 0 ? 'L' : 'R', b = s > 0 ? bL : bR, vA = b.v0 + b.L - 0.5, m = sided(s), N = net('bcv-' + sd), X = net('subclavian-v-' + sd), J = net('jug-int-' + sd), Y = net('jug-ext-' + sd), Fv = net('jug-fac-' + sd), BB = (M, p, w, q, r, o) => M.B(p, w.length ? m([w])[0] : w, m(q), r, o);
    const ang = m([[3.42, 143.9, 1.67]])[0], sub1 = X.V([ang, ...m([[4.6, 144.55, 1.4], [6.1, 144.8, 1.1], [7.7, 143.9, 0.95], [9.5, 142.4, 0.95], [12.1, 140.5, 0.85], [14.4, 137.7, 0.45], [16.2, 134.6, 0.0], [16.9, 132.9, -0.3]])], [0.56, 0.53, 0.51, 0.49, 0.47, 0.44, 0.4, 0.35, 0.3], { v0: vA });
    const ij = J.V([ang, ...m([[3.5, 145.4, 1.4], [3.72, 148.4, 1.0], [3.9, 151.8, 0.7], [4.05, 154.4, -0.05], [4.05, 156.7, -0.4], [3.95, 158.6, -0.35], [3.8, 159.8, -0.95], [3.6, 160.6, -1.95]])], [0.6, 0.58, 0.5, 0.5, 0.47, 0.43, 0.4, 0.38, 0.33], { v0: vA, tip: 0 });
    N.tube(b, { tip: 0 }); N.fuse([[b, b.L - 2.2, 99, true, false], [sub1, 0, 1.9, false, true], [ij, 0, 1.9, false, true]], { k: 0.45, cell: 0.2 });
    // нижняя и средние щитовидные, внутренняя грудная, позвоночная вены
    if (s > 0) { const it = N.B(b, 0.42, [[-0.1, 143.4, 3.1], [0.35, 145.0, 3.7], [0.5, 146.4, 4.1]], [0.14, 0.12, 0.08]); N.B(it, 0.3, [[-0.5, 144.8, 3.7], [-0.7, 146.4, 4.1]], [0.1, 0.07]); }
    const itv = BB(N, b, s > 0 ? [2.6, 143.4, 2.1] : [3.3, 143.1, 1.9], [[2.7, 142.0, 3.0], ...[[2.35, 140.4, 4.6], [2.2, 137.6, 6.0], [2.25, 134, 7.0], [2.35, 130, 7.7], [2.6, 126.4, 8.05]].map(p => project(thoraxSDF, p, -0.16, 4))], [0.16, 0.15, 0.13, 0.1], { valves: 4.5 }); void itv;
    ctx.add('brachiocephalic-v', N.geo({ breath: 1 }), { ...VEN, anim: BREATH, side: sd });
    const veb = X.B(sub1, 0.12, m([[4.1, 145.6, -0.4], [3.4, 147.2, -1.9]]), [0.16, 0.11]); void veb;
    // подмышечные притоки: латеральная грудная, подлопаточная
    const lt = BB(X, sub1, [14.0, 138.3, 0.5], [[13.5, 136.6, 1.4], ...[[13.6, 133, 2.6], [13.8, 128.6, 2.6], [13.5, 124.6, 2.2]].map(p => project(thoraxSDF, p, 1.4, 3))], [0.15, 0.13, 0.08], { valves: 3.6, wig: [0.25, 2] }), ssv = BB(X, sub1, [15.8, 135.4, 0.1], [[15.0, 134.0, -2.0], [14.1, 131.4, -4.4], ...[[13.8, 127.4, -5.6], [13.2, 122.8, -6.2]].map(p => project(thoraxSDF, p, 1.35, 3))], [0.2, 0.17, 0.13, 0.08], { valves: 3.8 }); void lt; void ssv;
    ctx.add('subclavian-v', X.geo({ breath: 1 }), { ...VEN, anim: BREATH, side: sd });
    // внутренняя яремная: щитовидные притоки, сигмовидный и поперечный синусы
    const dura = p => project(cranialCavity, p, -0.24 - 0.2 * smooth(-7.6, -8.6, p[2]) * smooth(2.4, 0.6, Math.abs(p[0])), 4); J.V([ij.at(0.97), ...m([[3.35, 161.35, -2.75], [3.85, 162.3, -3.5], [4.5, 163.4, -4.4]]), ...m([[4.7, 164.2, -5.5], [3.9, 164.6, -6.8], [2.2, 164.8, -8.1], [0.25, 165.0, -8.7]]).map(dura)], [0.31, 0.29, 0.28, 0.28, 0.28, 0.28, 0.28, 0.27], { v0: ij.v0 + ij.L, flat: undefined });
    if (s > 0) J.V([[0.05, 165.0, -8.75], [0, 167.4, -9.1], [0, 171.0, -7.9], [0, 173.6, -4.4], [0, 174.4, -0.6], [0, 173.3, 3.4], [0, 170.6, 6.2], [0, 167.6, 7.4]].map(dura), [0.32, 0.31, 0.29, 0.27, 0.24, 0.2, 0.15, 0.09], { v0: ij.v0 + ij.L + 13.5, tip: 0.3 });
    BB(J, ij, [3.8, 149.8, 0.95], [[3.2, 150.4, 2.4], [2.6, 150.8, 3.1]], [0.12, 0.08]); BB(J, ij, [3.65, 147.6, 1.1], [[3.2, 147.7, 2.2], [2.8, 147.9, 2.9]], [0.11, 0.08]);
    // лицевая вена
    const fv = BB(Fv, ij, [4.05, 152.9, 0.7], [[4.35, 152.9, 1.6], [4.85, 153.15, 2.7], ...skinPath([[5.3, 154.4, 3.8], [5.05, 156.2, 4.8], [4.35, 157.8, 6.3], [3.3, 159.6, 7.7], [2.3, 161.8, 8.4], [1.75, 163.6, 8.4]], 0.36), [1.75, 164.9, 8.05], [1.65, 166.2, 8.32], [1.5, 168.0, 8.38], ...scalpPath([[1.4, 169.8, 8.0], [1.6, 172.2, 6.6]])], [0.21, 0.19, 0.17, 0.15, 0.13, 0.11, 0.09, 0.06], { wig: [0.16, 2.1], on: p => (p[1] > 169 ? nearScalp(p) : p) }), sk = onScalp;
    Fv.grow(fv, { n: 5, t0: 0.25, t1: 0.95, len: 3.2, r: 0.065, seed: 3, depth: 1, sub: 1, ang: 40, fit: p => (s * p[0] < 0.35 ? null : p[1] > 169 ? sk(p) : project(bodySDF, p, -0.32, 2)), dir: (p, t, i) => [i % 2 ? s : -s * 0.5, 0.3, 0] });
    // наружная яремная, занижнечелюстная, поверхностная височная
    const ej = BB(Y, sub1, [5.4, 144.75, 1.2], [[5.6, 145.8, 1.3], ...skinPath([[5.9, 147.4, 1.2], [5.9, 150.6, 0.9], [5.9, 153.8, -0.1], [5.9, 156.2, -0.9]], 0.5), [5.75, 158.4, -1.3], [6.0, 160.4, -1.4], ...scalpPath([[6.5, 162.4, -0.9], [7.0, 164.6, -0.3], [7.2, 166.6, 0.0]])], [0.26, 0.25, 0.23, 0.21, 0.19, 0.17, 0.14], { valves: 5, tip: 0 });
    const tf = Y.B(ej, 1, scalpPath(m([[7.1, 168.4, 1.8], [6.4, 170.4, 3.4], [5.0, 172.3, 4.4], [3.2, 173.8, 4.4]])), [0.13, 0.11, 0.09, 0.05], { flare: 0, rootR: 0, wig: [0.3, 2.1], on: nearScalp }), tp = Y.B(ej, 1, scalpPath(m([[7.3, 168.8, -1.2], [6.9, 171.2, -2.4], [5.4, 173.6, -3.2], [3.2, 175.0, -3.6]])), [0.13, 0.11, 0.09, 0.05], { flare: 0, rootR: 0, wig: [0.3, 2.1], seed: 3, on: nearScalp }), pa = Y.B(ej, 0.62, [...m([[6.35, 159.0, -1.8], [6.6, 160.3, -2.6], [6.45, 161.6, -3.6]]), ...scalpPath(m([[6.0, 163.0, -5.5], [5.2, 164.7, -7.8], [4.2, 168.0, -9.2], [3.4, 171.0, -8.4]]))], [0.14, 0.12, 0.09, 0.05], { wig: [0.25, 2], on: nearScalp });
    for (const [v, q] of [[tf, 5], [tp, 6], [pa, 7]]) Y.grow(v, { n: 4, t0: 0.12, len: 4.6, r: 0.065, seed: q, depth: 1, sub: 1, fit: sk, nrm: scalpN, ang: 42, lie: 0.55, sway: 0.7 });
    const aj = BB(Y, ej, 0.05, skinPath([[4.4, 145.6, 3.4], [2.6, 146.0, 4.6], [1.5, 147.6, 5.0], [1.3, 150.6, 5.0], [1.3, 153.0, 5.6]], 0.52), [0.1, 0.1, 0.09, 0.05], { valves: 3.5, wig: [0.3, 2.4] }); void aj;
    ctx.add('jugular-v', J.geo({ breath: 1 }), { ...VEN, anim: BREATH, side: sd, part: 'Внутренняя яремная вена и синусы', partLat: 'Vena jugularis interna, sinus durae matris' }); ctx.add('jugular-v', Y.geo({ breath: 1 }), { ...VEN, anim: BREATH, side: sd, part: 'Наружная яремная вена', partLat: 'Vena jugularis externa' }); ctx.add('jugular-v', Fv.geo(), { ...VEN, side: sd, part: 'Лицевая вена', partLat: 'Vena facialis' });
    if (s > 0) Object.assign(K, { sub1 });
  }
  // непарная и полунепарная вены с задними межрёберными
  await ctx.step('Непарная и полунепарная вены');
  const Z = net('azygos'), fz = y => { let i = 7; for (let k = 7; k < 20; k++) if (Math.abs(VERT['T' + Math.min(12, k - 6)].c[1] - y) < Math.abs(VERT['T' + Math.min(12, i - 6)].c[1] - y)) i = k; return spineZ(y) + VERT['T' + Math.min(12, i - 6)].d; };
  const az = Z.V([[-3.25, 138.15, 0.4], [-3.3, 138.4, -0.9], [-3.0, 138.5, -2.4], [-2.1, 137.8, -3.9], ...[135.6, 132, 128, 124, 120.5, 117.5].map(y => [-1.05, y, fz(y) + 0.5]), [-1.7, 114.6, -1.95], [-2.6, 111.6, -2.4]], [0.36, 0.36, 0.35, 0.34, 0.33, 0.31, 0.29, 0.27, 0.24, 0.2, 0.16, 0.12], { v0: 5.6, wig: [0.12, 4] });
  const hx = [2.1, -0.15], hz = y => spineZ(y) + hx[1], he = Z.B(az, [-1.05, 127.4, fz(127.4)], [[0.2, 127.5, fz(127.4) + 0.24], [1.3, 127.0, fz(127) - 0.75], [hx[0], 125.6, hz(125.6)], [hx[0], 122, hz(122)], [2.1, 118.8, hz(118.8)], [2.6, 115.4, -3.2]], [0.22, 0.21, 0.2, 0.18, 0.12]), ha = Z.B(az, [-1.05, 131, fz(131)], [[0.2, 131.0, fz(131) + 0.24], [1.2, 131.3, fz(131) - 0.7], [hx[0], 132.6, hz(132.6)], [hx[0], 136, hz(136)], [1.8, 139.4, hz(139.4)]], [0.18, 0.17, 0.15, 0.1]);
  for (const s of [1, -1]) for (let i = 4; i <= 11; i++) { const v = VERT['T' + i], y = v.c[1] - 0.05, par = s < 0 ? az : i >= 8 ? he : ha, q = ribLine(i, s, 0.86, 0.04, 0.86, 9), w = v.w + 0.25; Z.B(par, [s < 0 ? -1.05 : hx[0], y, s < 0 ? fz(y) : hz(y)], s < 0 ? [[-w * 0.94, y, v.c[2] + v.d * 0.35], [-w, y, v.c[2] - v.d * 0.35], ...q] : [[w + 0.25, y - 0.05, v.c[2] - v.d * 0.45], ...q], [0.12, 0.11, 0.1, 0.09, 0.06], { flare: 0.4, cr: 1 }); }
  ctx.add('azygos', Z.geo({ breath: 1 }), { ...VEN, anim: BREATH });
}

async function abdominalVeins(ctx, K) {
  await ctx.step('Нижняя полая вена');
  const N = net('ivc'), iv = curve([[-2.2, 129.9, 1.1], [-2.35, 127.4, 0.9], [-2.5, 123.5, 0.5], [-2.6, 118, 0.15], [-2.5, 112.5, 0.3], [-2.25, 107, 0.4], [-1.6, 103.6, 0.2], [-1.15, 101.9, -0.1]], [1.12, 1.16, 1.15, 1.12, 1.12, 1.06, 0.96, 0.86]), at = y => 129.9 - y;
  const cR = curve([[-1.4, 102.6, 0.0], [-1.95, 100.8, -0.7], [-3.1, 98.9, -1.6], [-4.45, 97.1, -2.35]], [0.66, 0.6, 0.57, 0.54], { v0: at(102.6) }), cL = curve([[-1.2, 102.5, 0.0], [-0.2, 101.15, -0.4], [1.4, 99.9, -1.05], [3.0, 98.4, -1.75], [4.45, 97.1, -2.35]], [0.66, 0.6, 0.58, 0.56, 0.54], { v0: at(102.6) });
  const rl = curve([[-2.0, 111.8, 0.6], [-0.9, 112.0, 1.2], [0.25, 112.15, 1.3], [1.4, 112.4, 0.6], [2.4, 112.8, -0.9]], [0.42, 0.36, 0.33, 0.35, 0.36], { v0: at(112) }), rr = curve([[-2.7, 111.9, 0.3], [-3.5, 111.95, -0.6], [-3.9, 111.9, -1.8]], [0.42, 0.37, 0.36], { v0: at(112) });
  const fl = [0.8, [0, 0, 1]]; N.tube(iv, { flat: fl }); N.fuse([[iv, 24.6, 99, true, false], [cR, 0, 2.6, false, true], [cL, 0, 2.6, false, true]], { k: 0.6, cell: 0.25, flat: 0.8, aoR: 1.1 }); N.fuse([[iv, 15.4, 20.6, true, true], [rl, 0, 2.6, false, true], [rr, 0, 1.8, false, true]], { k: 0.5, cell: 0.25, flat: 0.8, aoR: 1.1 });
  for (const i of [2, 3]) for (const s of [1, -1]) { const v = VERT['L' + i]; N.B(iv, [-2.4, v.c[1] - 0.8, 0], s < 0 ? [[-2.9, v.c[1] - 0.9, -1.4], [-3.2, v.c[1] - 1.1, v.c[2] - 1.4], [-5.6, v.c[1] - 1.4, v.c[2] - 2.6]] : [[-1.0, v.c[1] - 0.8, v.c[2] + v.d + 0.12], [1.2, v.c[1] - 0.8, v.c[2] + v.d + 0.02], [2.7, v.c[1] - 0.9, v.c[2] - 0.2], [5.4, v.c[1] - 1.4, v.c[2] - 2.6]], [0.11, 0.1, 0.07], { flare: 0.3 }); }
  const gon = (M, par, w, s) => M.B(par, w, [[s * 3.4, 108, s < 0 ? 1.0 : 0.9], [s * 3.9, 105.6, 1.25], [s * 5.2, 101.6, 1.5], [s * 6.8, 97.4, 2.3], [s * 8.2, 95.6, 3.9], [s * 6.6, 93.9, 5.9], [s * 4.3, 91.9, 6.95], [s * 2.8, 89.2, 7.15], [s * 2.4, 86.9, 6.95]], [0.15, 0.13, 0.12, 0.11, 0.09], { wig: [0.16, 1.6], seed: 7 }); gon(N, iv, [-2.4, 110.4, 0.5], -1);
  ctx.add('ivc', N.geo({ breath: 1 }), { ...VEN, anim: BREATH });
  for (const s of [1, -1]) {
    const R = net('renal-v'), O = s > 0 ? ORGANS.kidneyL : ORGANS.kidneyR, h = O.hilum, v = s > 0 ? R.V([[0.6, 112.25, 1.1], [1.4, 112.4, 0.6], [2.4, 112.75, -0.9], [3.3, 113.0, -2.5], [4.0, 113.1, -3.3]], [0.33, 0.35, 0.37, 0.38, 0.36], { v0: rl.v0 + 2 }) : R.V([[-3.3, 111.98, -0.3], [-3.7, 111.9, -1.3], [-3.95, 111.65, -2.6], [-4.15, 111.5, -3.4]], [0.35, 0.37, 0.38, 0.36], { v0: rr.v0 + 0.8 });
    for (const [i, q] of [[0, [[0.8, 1.4, 0.75], [1.7, 2.8, 0.7]]], [1, [[1.0, 0.3, 1.0], [2.1, 0.6, 1.1]]], [2, [[0.8, -1.0, 0.75], [1.8, -2.4, 0.7]]]]) { const b = R.B(v, 0.9 + i * 0.02, q.map(d => [h[0] + s * d[0], h[1] - 0.4 + d[1], h[2] + d[2]]), [0.2, 0.17, 0.11], { lead: false, flare: 0.2 }); R.grow(b, { n: 3, t0: 0.5, len: 1.2, r: 0.07, seed: 4 + i, depth: 0, steps: 3 }); }
    if (s > 0) { gon(R, v, 0.55, 1); R.B(v, 0.6, [[3.2, 115.2, -2.2], [4.0, 117.6, -4.2]], [0.12, 0.09]); }
    ctx.add('renal-v', R.geo({ breath: 1 }), { ...VEN, anim: BREATH, side: s > 0 ? 'L' : 'R' });
  }
  // печёночные вены: три ствола под куполом
  const H = net('hepatic-v'), lv = p => { const y = diaphragmY(p[0], p[2]) - 0.9, lo = mix(113.4, 121.4, clamp((p[0] + 11.5) / 17)) + 0.8; if (abdomenSDF(p[0], clamp(p[1], lo, y - 0.2), p[2]) > -0.9 || lo > y - 0.6) return null; return [p[0], clamp(p[1], lo, y), p[2]]; };
  const hv = [[[-2.75, 126.7, 0.8], [[-4.4, 126.6, 0.4], [-6.6, 125.2, -0.6], [-8.8, 122.2, -1.6], [-10.2, 118.6, -1.4]], [0.42, 0.4, 0.33, 0.25, 0.15], 1], [[-2.6, 126.9, 1.2], [[-3.4, 126.6, 2.4], [-4.9, 124.6, 3.6], [-6.2, 121.4, 4.2], [-6.9, 117.8, 4.0]], [0.36, 0.34, 0.28, 0.21, 0.13], 2], [[-2.2, 126.9, 1.2], [[-1.0, 126.5, 2.2], [0.8, 125.6, 3.0], [2.8, 124.7, 3.4], [4.4, 124.0, 3.4]], [0.33, 0.31, 0.25, 0.18, 0.1], 3], [[-2.7, 121.6, 0.2], [[-4.3, 121.0, -0.9], [-6.0, 119.4, -2.4], [-7.4, 117.4, -3.0]], [0.2, 0.17, 0.12], 4]].map(([w, q, r, sd]) => { const v = H.B(iv, w, q, r, { tip: 0.2 }); H.grow(v, { n: sd > 3 ? 3 : 6, t0: 0.2, t1: 0.97, len: 4.8, r: r[0] * 0.38, seed: sd, depth: 1, sub: 2, fit: lv, ang: 50, lie: 0.5 }); return v; }); void hv;
  ctx.add('hepatic-v', H.geo({ breath: 1 }), { ...VEN, anim: BREATH });
  portal(ctx, lv);
  iliacVeins(ctx, K, cL, cR);
}
function portal(ctx, lv) {
  const P = net('portal-v'), pv = P.V([[-2.75, 117.4, 1.6], [-2.1, 116.0, 1.8], [-1.25, 114.6, 1.6], [-0.65, 113.2, 1.75]], [0.56, 0.58, 0.6, 0.6], { v0: 30, tip: 0 });
  const smv = P.V([[-0.8, 113.6, 1.72], [-0.62, 112.4, 2.0], [-0.6, 110.4, 2.65], [-0.72, 107.6, 3.75], [-1.3, 104.8, 4.0], [-2.7, 102.6, 3.8], [-4.8, 101.5, 3.0], [-6.4, 100.6, 2.4]], [0.52, 0.5, 0.47, 0.43, 0.37, 0.29, 0.21, 0.13], { v0: pv.v0 + pv.L, tip: 0 }), sv = P.V([[-0.75, 113.5, 1.72], [0.25, 113.8, 1.75], [1.8, 114.1, 0.7], [3.4, 114.7, -0.7], [5.0, 115.9, -1.9], [6.6, 117.2, -3.0], [7.9, 118.5, -3.5], [8.6, 119.0, -3.7]], [0.42, 0.41, 0.4, 0.39, 0.38, 0.37, 0.35, 0.32], { v0: pv.v0 + pv.L, wig: [0.12, 3] });
  const r = P.B(pv, 0.06, [[-3.9, 117.9, 1.35], [-5.6, 118.4, 0.5], [-7.6, 118.9, 0.3]], [0.42, 0.38, 0.28], { flare: 0 }), l = P.B(pv, 0.06, [[-2.3, 118.5, 1.6], [-1.0, 119.4, 2.3], [0.8, 121.0, 2.9], [1.8, 121.8, 4.0]], [0.36, 0.33, 0.26, 0.17], { flare: 0 });
  P.fuse([[pv, 0, 99, false, false], [smv, 0, 2.2, false, true], [sv, 0, 2.2, false, true], [r, 0, 1.9, false, true], [l, 0, 1.9, false, true]], { k: 0.4, cell: 0.23 });
  for (const [w, q, rr] of [[0.62, [[-6.9, 120.2, 2.0], [-8.4, 121.8, 2.6]], 0.24], [0.62, [[-6.8, 117.2, 1.8], [-8.6, 115.8, 2.4]], 0.2], [0.98, [[-9.0, 120.2, -1.4], [-10.2, 121.6, -2.2]], 0.2], [0.98, [[-9.2, 117.4, -0.8], [-10.4, 115.6, -0.4]], 0.18]]) { const v = P.B(r, w, q, [rr, rr * 0.75, rr * 0.45], { flare: 0.2 }); P.grow(v, { n: 4, t0: 0.25, len: 3.6, lie: 0.45, r: rr * 0.42, seed: rr * 100 + q[0][1], depth: 1, sub: 1, fit: lv }); }
  P.grow(l, { n: 7, t0: 0.35, len: 3, r: 0.09, seed: 9, depth: 1, sub: 1, fit: lv });
  // притоки: вены брыжейки рядом с артериями, нижняя брыжеечная, желудочные
  const rim = u => { const p = spline(JEJ, 40), f = clamp(u) * 40, i = Math.min(39, Math.floor(f)); return add(lerp3(p[i], p[i + 1], f - i), [0, 0.4, 0.25]); }; const R = rng(5);
  for (let i = 0; i < 9; i++) { const u = (i + 0.7) / 9.4, t = 0.3 + 0.66 * u, a = smv.at(t), b = rim(u), n = v => { const p = lerp3(a, b, v); p[2] += 0.75 * Math.sin(Math.PI * v) + 0.2; return p; }, v = P.B(smv, t, [n(0.25), n(0.5), n(0.72)], [0.13, 0.12, 0.09], { wig: [0.14, 1.8], seed: i, tip: 0.1 }); for (const q of [-0.045, 0.045]) P.B(v, 0.9, [lerp3(n(0.72), rim(u + q), 0.45), lerp3(n(0.72), rim(u + q), 0.85 + 0.1 * R())], [0.07, 0.045], { lead: false }); }
  P.B(smv, 0.5, [[-2.9, 106.9, 3.6], [-5.4, 106.7, 2.8], [-6.9, 107.0, 2.0]], [0.16, 0.14, 0.09], { wig: [0.12, 2] }); P.B(smv, 0.12, [[-1.2, 111.7, 3.4], [-1.9, 111.2, 4.0], [-3.0, 110.4, 4.0]], [0.16, 0.14, 0.09]);
  const imv = P.B(sv, 0.36, [[2.9, 113.2, 0.3], [3.3, 110.8, 0.6], [2.9, 107.4, 1.2], [2.7, 103.4, 1.9], [2.9, 100.2, 1.6], [2.9, 98.0, 0.0], [2.1, 95.6, -2.4]], [0.2, 0.19, 0.18, 0.15, 0.1], { wig: [0.12, 3] }); P.B(imv, 0.4, [[4.2, 105.9, 1.4], [6.0, 106.3, 0.6], [7.2, 106.9, -0.4]], [0.13, 0.08]); P.B(imv, 0.68, [[4.0, 101.6, 2.2], [5.4, 100.6, 2.0]], [0.11, 0.07]);
  P.B(pv, 0.4, [[-1.2, 116.7, 2.6], [-0.2, 118.0, 2.2], [1.2, 119.6, 1.4], [2.9, 120.0, 1.1], [3.5, 118.2, 2.0], [3.3, 116.2, 3.1]], [0.15, 0.13, 0.11, 0.07]); P.B(pv, 0.55, [[-0.9, 114.9, 3.4], [0.6, 114.2, 4.1], [2.0, 114.0, 4.4]], [0.1, 0.07]);
  for (const q of [[[9.4, 120.8, -4.0], [10.1, 122.4, -4.4]], [[9.7, 119.0, -4.3], [10.6, 118.8, -4.8]], [[9.3, 117.4, -4.0], [9.9, 116.0, -4.4]]]) P.B(sv, 0.98, q, [0.19, 0.15, 0.09], { lead: false });
  ctx.add('portal-v', P.geo({ breath: 1 }), { ...VEN, anim: BREATH });
}
function iliacVeins(ctx, K, cL, cR) {
  for (const s of ['L', 'R']) { const N = net('iliac-v-com'); N.tube(s === 'L' ? cL : cR, { tip: 0 }); ctx.add('iliac-v', N.geo(), { ...VEN, side: s, part: 'Общая подвздошная вена', partLat: 'Vena iliaca communis' }); }
  const E = net('iliac-v-ext'), v0 = cL.v0 + cL.L - 0.6, cm = curve([[3.0, 98.4, -1.75], [3.8, 97.7, -2.05], [4.5, 97.05, -2.35]], [0.57, 0.56, 0.52], { v0: v0 - 1.8 });
  const ex = E.V([[4.3, 97.25, -2.3], [4.6, 96.3, -1.6], [5.0, 95.5, 0.2], [5.45, 95.2, 2.2], [5.95, 94.75, 3.8], [6.35, 93.6, 4.75], [6.6, 91.9, 4.75]], [0.5, 0.5, 0.49, 0.48, 0.48, 0.5, 0.5], { v0 }), ii = E.V([[4.3, 97.25, -2.3], [4.25, 95.9, -3.4], [4.0, 94.4, -4.9], [3.95, 93.0, -5.9]], [0.42, 0.4, 0.36, 0.3], { v0 });
  E.fuse([[cm, 0, 99, true, false], [ex, 0, 2.1, false, true], [ii, 0, 1.9, false, true]], { k: 0.4, cell: 0.2 });
  const glut = p => under(p, 1.4), sg = E.B(ii, 0.85, [[4.5, 92.9, -6.6], [5.7, 92.3, -8.6], [7.6, 93.0, -10.1], [9.8, 95.0, -10.0], [11.2, 97.6, -8.4]].map((p, i) => (i > 2 ? glut(p) : p)), [0.22, 0.2, 0.17, 0.12, 0.07], { lead: false }), ig = E.B(ii, 0.98, [[4.2, 91.6, -6.2], [5.0, 90.0, -7.9], [6.7, 87.2, -9.3], [7.9, 83.6, -9.0]], [0.18, 0.16, 0.13, 0.07], { lead: false, flare: 0.1 }); for (const [v, q] of [[sg, 1], [ig, 2]]) E.grow(v, { n: 3, t0: 0.4, len: 5.4, r: 0.075, seed: q, depth: 1, sub: 1, nrm: skinN, lie: 0.55, fit: glut });
  const ob = E.B(ii, 0.55, [[4.6, 93.4, -2.6], [4.35, 91.7, 0.2], [4.2, 90.2, 2.1], [5.0, 88.4, 2.7]], [0.13, 0.11, 0.07]); void ob; for (const q of [[[3.4, 92.6, -3.4], [2.9, 90.6, -1.0], [2.3, 89.4, 1.0]], [[3.2, 91.8, -5.6], [2.2, 90.0, -6.4], [1.6, 88.4, -5.9]], [[3.6, 90.6, -6.4], [4.4, 88.6, -6.9], [4.3, 86.6, -5.0], [3.5, 85.6, -2.0], [2.4, 86.6, 1.2], [1.0, 87.6, 3.2]]]) E.B(ii, 0.9, q, [0.13, 0.11, 0.07], { lead: false, wig: [0.15, 1.6] });
  const ie = E.B(ex, 0.7, [[5.7, 94.4, 4.6], [4.7, 96.0, 6.2], [3.8, 99.0, 7.5], [3.3, 102.6, 8.1]], [0.13, 0.11, 0.06], { valves: 3 }); void ie;
  both(ctx, 'iliac-v', E.geo(), VEN, { part: 'Наружная и внутренняя подвздошные вены', partLat: 'Venae iliacae externa et interna' }); K.vx = ex;
}

// ───────── вены конечностей (левая → зеркало)
async function limbVeins(ctx, K) {
  await ctx.step('Вены руки');
  const A = net('arm-v-ceph'), Bv = net('arm-v-bas'), Dv = net('arm-v-deep'), v0 = K.sub1.v0, sk = p => project(bodySDF, p, -0.3, 2), sv = K.sub1, d = 0.36, on = skim(d);
  const ce = A.B(sv, [12.0, 140.6, 0.9], [[12.8, 141.2, 2.0], [14.0, 140.9, 3.0], ...skinPath([[15.8, 139.4, 3.6], [17.8, 136.6, 3.4], [20.2, 131.6, 3.0], [22.4, 125.6, 2.6], [25.0, 118.6, 2.1], [27.4, 112.8, 2.0], [29.6, 107.4, 1.9], [31.8, 101.0, 1.7], [34.2, 93.6, 1.1], [35.9, 88.0, -0.1], [36.5, 85.0, -0.9], [36.7, 82.6, -0.9]], d)], [0.27, 0.27, 0.26, 0.25, 0.25, 0.24, 0.23, 0.22, 0.2, 0.17, 0.14], { valves: 4.6, wig: [0.28, 5], tip: 0, seed: 2, on });
  const de = Dv.V([[16.75, 133.4, -0.2], [17.2, 131.8, -0.5], [18.5, 126.6, -0.45], [20.2, 120.8, -0.35], [22.0, 115.0, -0.2], [23.8, 111.6, 0.2]], [0.27, 0.25, 0.22, 0.2, 0.19, 0.17], { v0: sv.v0 + sv.L - 0.6, valves: 4, wig: [0.12, 3] });
  const ba = Bv.B(de, 0.08, [[17.5, 130.0, -1.7], [18.7, 125.6, -1.9], [20.0, 121.2, -1.8], ...skinPath([[21.6, 116.8, -1.2], [23.2, 112.6, -0.2], [24.9, 108.0, 0.1], [26.4, 103.0, -0.5], [28.1, 96.4, -1.5], [30.0, 90.0, -2.3], [31.1, 87.2, -2.4], [31.7, 84.6, -1.8], [32.2, 81.8, -1.2]], d, 0.25)], [0.25, 0.25, 0.24, 0.24, 0.23, 0.22, 0.2, 0.17, 0.14], { valves: 4.4, wig: [0.25, 5], tip: 0, seed: 3, on: p => lerp3(on(p), p, smooth(112, 119, p[1])) });
  const mcv = Bv.link(ce, [28.2, 111.2, 2.0], skinPath([[27.4, 111.8, 2.3], [25.9, 113.0, 2.0], [24.2, 114.2, 1.0]], d), ba, [22.4, 114.8, -0.7], [0.2, 0.19, 0.19, 0.2], { valves: 2.6 });
  const mav = Bv.B(mcv, 0.45, skinPath([[27.4, 108.6, 2.2], [28.8, 103.0, 2.2], [30.4, 97.2, 2.1], [32.0, 91.0, 2.1], [33.0, 86.8, 2.0]], d), [0.15, 0.14, 0.13, 0.11, 0.08], { valves: 3.8, wig: [0.3, 3], tip: 0.2, on });
  A.link(ce, [32.4, 99, 1.6], skinPath([[31.5, 95.0, 2.2]], d), mav, [32.0, 91, 2.1], 0.09); Bv.link(ba, [27.4, 99.4, -1], skinPath([[28.0, 101.4, 0.9], [28.9, 102.0, 1.9]], d), mav, [29.0, 102.4, 2.2], 0.09); A.link(ce, [35.0, 91, 0.6], skinPath([[34.6, 89.6, -2.0], [32.8, 88.6, -2.8]], d), ba, [30.4, 88, -2], [0.12, 0.11, 0.12], { valves: 3 });
  for (const [N, v, a, b, n, q] of [[A, ce, 0.2, 0.82, 6, 1], [Bv, ba, 0.36, 0.86, 5, 2]]) N.grow(v, { n, t0: a, t1: b, len: 7, r: 0.075, seed: q, depth: 1, sub: 1, fit: sk, nrm: skinN, ang: 36, sway: 0.8 });
  // тыльная венозная сеть кисти
  const mc = BONY.mcp, tp = BONY.tips, dor = p => project(bodySDF, [p[0], p[1], p[2] - 0.8], -0.5, 4), wb = i => dor(add(lerp3(mc[i], mc[i + 1], 0.5), [0, 0.7, -1.0])), arc = Bv.link(ce, 1, [[36.35, 81.7, -1], [35.7, 80.9, -1], [34.8, 80.5, -1], [33.8, 80.7, -1], [32.8, 81.5, -1]].map(dor), ba, 1, [0.14, 0.13, 0.13, 0.13, 0.14], { flare: 0, flareEnd: 0, rootR: 0, endR: 0, wig: [0.14, 1.6] });
  for (let i = 1; i < 4; i++) { const w = wb(i), m = Bv.B(arc, 0.2 + 0.22 * i, [dor(lerp3(arc.at(0.2 + 0.22 * i), w, 0.5)), w], [0.11, 0.09], { tip: 0, wig: [0.14, 1.4], seed: i, lead: false }); for (const j of [i, i + 1]) { const f = norm(sub(tp[j], mc[j])), sd = Math.sign(w[0] - mc[j][0]) * 0.38; Bv.B(m, 1, [0.9, 2.6, 4.2].map((l, k) => add(add(mc[j], mul(f, l)), [sd * [1, 0.8, 0.5][k], 0, [-0.72, -0.6, -0.52][k]])), [0.07, 0.06, 0.04], { flare: 0, rootR: 0 }); } }
  for (const [v, w, j, sd] of [[ce, 0.985, 0, 0.4], [ce, 1, 1, 0.45], [ba, 1, 4, -0.45]]) { const f = norm(sub(tp[j], mc[j])); Bv.B(v, w, [0.1, 1.9, 3.8].map((l, k) => add(add(mc[j], mul(f, l)), j ? [sd * [1, 0.9, 0.6][k], 0, [-0.8, -0.62, -0.52][k]] : mul([0.28, 0.1, -0.96], [0.95, 0.78, 0.62][k]))), [0.09, 0.075, 0.045], { lead: false, flare: 0.1 }); }
  // глубокие вены предплечья — парные спутницы
  for (const [v, D] of [[K.ra, [1, 0, 0.4]], [K.ul, [1, 0, 0.6]]]) for (const g of [1, -1]) Dv.V([[24.6 + 0.5 * g, 110.8, 0.35], ...beside(v, 0.12, 0.72, mul(D, g), 0.14, 2.2)], [0.13, 0.12, 0.11, 0.1, 0.08], { v0: de.v0 + de.L, valves: 3.4, wig: [0.06, 2], seed: g + 2, tip: 0.1 });
  const de2 = Dv.V(beside(K.ax, 0.42, 0.94, [1, 0, 0.7], 0.2, 2.4), [0.16, 0.15, 0.14, 0.12], { v0: de.v0 + 2, valves: 3.6, wig: [0.08, 2.4], seed: 6 }); rungs(Dv, de2, de, 5, 0.06, 3);
  both(ctx, 'arm-v', A.geo({ breath: 1 }), { ...VEN, anim: BREATH }, { part: 'Головная вена', partLat: 'Vena cephalica' }); both(ctx, 'arm-v', Bv.geo(), VEN, { part: 'Основная вена и тыльная сеть кисти', partLat: 'Vena basilica, rete venosum dorsale manus' }); both(ctx, 'arm-v', Dv.geo(), VEN, { part: 'Плечевые вены и вены предплечья', partLat: 'Venae brachiales, radiales et ulnares' });

  await ctx.step('Вены ноги');
  const F = net('femoral-v'), li = limb(1.2), fv0 = K.vx.v0 + K.vx.L - 2, fv = F.V([[6.35, 93.6, 4.75], [6.58, 92.1, 4.75], [6.75, 88.6, 3.85], [6.85, 84.0, 3.0], [6.75, 74.0, 1.35], [7.1, 63.5, -0.85], [8.1, 57.4, -3.0], [8.75, 53.4, -3.9]], [0.5, 0.5, 0.5, 0.48, 0.45, 0.42, 0.41, 0.4], { v0: fv0, valves: 7, tip: 0 });
  const pf = F.B(fv, [6.75, 88.0, 3.7], [[7.9, 86.4, 2.4], [9.0, 83.2, 0.9], [9.3, 78.0, -0.5], [9.3, 71.0, -1.5], [9.1, 64.0, -2.2], [8.9, 60, -2.8]], [0.34, 0.33, 0.29, 0.24, 0.18, 0.1], { flare: 0, valves: 5 }); F.weld(fv, [6.75, 88.0, 3.7], [pf], 1.5, { cell: 0.2, k: 0.3 });
  for (const [i, y] of [[0, 79.6], [1, 73.2], [2, 66.8]]) F.B(pf, [9.3, y + 1, -1], [[10.8, y + 0.2, -2.2], [12.8, y - 0.2, -2.5], [14.6, y - 0.6, -1.4], [15.3, y - 1.6, 0.2]].map(p => clearBones(p, 0.25)), [0.14, 0.12, 0.1, 0.06], { wig: [0.14, 2], seed: i });
  F.B(fv, [6.8, 87.0, 3.6], [[8.6, 87.2, 3.2], [10.8, 86.4, 4.2], [12.6, 85.6, 3.6], [13.6, 84.2, 2.8]], [0.2, 0.18, 0.14, 0.09], { wig: [0.1, 2] }); F.grow(fv, { n: 5, t0: 0.22, t1: 0.8, len: 8, r: 0.1, ang: 34, seed: 5, depth: 1, sub: 1, fit: li, dir: (p, t, j) => [j % 2 ? -0.9 : 0.9, 0, -0.5] });
  both(ctx, 'femoral-v', F.geo(), VEN);
  // подколенная вена и парные глубокие вены голени с мостиками
  const T = net('tibial-v'), pv0 = fv.v0 + fv.L - 1, po = T.V([[8.6, 54.4, -3.6], [8.95, 51.4, -4.4], [9.2, 48.0, -4.4], [9.4, 45.4, -4.0], [9.5, 43.4, -3.75]], [0.4, 0.4, 0.39, 0.36, 0.32], { v0: pv0, valves: 4 });
  const pair = (v, a, b, D, r, sd, top) => { const V = [1, -1].map(g => T.V([...top, ...beside(v, a, b, mul(D, g), r + 0.05, 1.9)], [r * 1.35, r * 1.1, r, r, r * 0.8], { v0: po.v0 + po.L - 1, valves: 5, wig: [0.07, 2.6], seed: sd + g, tip: 0.1 })); rungs(T, V[0], V[1], 5, r * 0.55, sd); return V; };
  pair(K.tp, 0.16, 0.86, [1, 0, -0.35], 0.145, 3, [[9.45, 44.2, -3.8], [9.35, 42.0, -3.7]]); pair(K.at, 0.3, 0.86, [1, 0, 0.5], 0.12, 5, [[9.55, 44.6, -3.6], [10.0, 43.4, -2.6]]); pair(K.fi, 0.16, 0.8, [1, 0, -0.5], 0.125, 7, [[9.6, 43.0, -3.9], [9.9, 40.4, -3.9]]);
  for (const x of [-1, 1]) { const g = T.B(po, 0.42, [[9.0 + x * 1.2, 47.0, -6.0], [9.0 + x * 2.2, 42.6, -6.9], [9.0 + x * 2.4, 36.8, -7.0], [9.0 + x * 1.9, 32, -6.4]].map(p => under(p, 1)), [0.18, 0.18, 0.16, 0.1], { valves: 3, wig: [0.14, 2.6], seed: 8 + x }); T.grow(g, { n: 3, t0: 0.25, t1: 0.8, len: 6, r: 0.07, seed: 9 + x, depth: 0, nrm: skinN, ang: 34, fit: p => under(p, 1) }); }
  both(ctx, 'tibial-v', T.geo(), VEN);
  // большая подкожная вена с притоками, тыльная дуга стопы, малая подкожная
  const S = net('saphenous-v'), Q = net('saphena-parva'), ds = 0.36, sp = p => project(bodySDF, p, -0.3, 2);
  const gs = S.B(fv, [6.7, 90.4, 4.2], [[6.3, 90.5, 5.5], ...skinPath([[6.0, 89.0, 6.6], [5.2, 84.6, 6.6], [4.2, 77.0, 5.0], [3.3, 68.0, 2.6], [2.9, 59.0, -0.4], [3.1, 52.4, -2.4], [3.6, 46.4, -2.2], [4.2, 38.0, -1.4], [4.9, 28.0, -0.6], [5.3, 18.0, -0.4], [5.4, 11.6, 0.0], [5.9, 8.4, 0.9], [6.8, 6.8, 3.6], [8.0, 5.0, 7.2]], ds, 0.04), [9.2, 3.8, 9.5]], [0.32, 0.3, 0.28, 0.27, 0.26, 0.25, 0.24, 0.22, 0.2, 0.17, 0.14], { valves: 5.2, wig: [0.35, 6], tip: 0, seed: 4, on });
  const acc = S.B(gs, [6.0, 87.6, 6.7], skinPath([[7.4, 84.8, 7.6], [9.0, 78.0, 8.0], [10.2, 70.0, 7.6], [10.6, 62.0, 6.6]], ds), [0.18, 0.17, 0.13, 0.07], { valves: 4, wig: [0.35, 4], on }), pac = S.B(gs, [4.8, 82, 6.2], skinPath([[3.4, 78.0, 2.8], [2.9, 70.0, -1.6], [4.2, 60.0, -4.6]], ds), [0.17, 0.15, 0.08], { valves: 4, wig: [0.35, 4], seed: 2, on }), leo = S.B(gs, [3.8, 44.4, -2.1], skinPath([[4.0, 40.0, -3.6], [4.4, 32.0, -4.6], [4.8, 22.0, -4.4], [5.4, 13.0, -4.4], [6.2, 9.0, -4.6]], ds), [0.16, 0.15, 0.13, 0.08], { valves: 3.6, wig: [0.3, 3.6], seed: 3, on }), aat = S.B(gs, [3.7, 46, -2.2], skinPath([[4.6, 43.6, 1.4], [6.4, 38.0, 3.6], [8.6, 30.0, 4.4], [10.4, 22.0, 3.6]], ds), [0.15, 0.14, 0.11, 0.06], { valves: 3.6, wig: [0.3, 3.6], seed: 5, on });
  S.B(gs, 0.03, skinPath([[6.4, 93.0, 7.2], [6.0, 97.6, 8.6], [5.6, 103.0, 9.2]], 0.4), [0.12, 0.1, 0.05], { valves: 3, wig: [0.25, 3], on }); S.B(gs, 0.035, skinPath([[8.6, 92.0, 6.8], [11.6, 94.4, 6.6], [14.2, 97.2, 4.8]], 0.4), [0.11, 0.09, 0.05], { valves: 3, wig: [0.2, 3], on }); S.B(gs, 0.035, skinPath([[4.6, 91.0, 7.6], [2.8, 91.0, 8.0], [1.4, 90.4, 7.9]], 0.5), [0.1, 0.08, 0.05], { wig: [0.2, 2] });
  for (const [v, n, q] of [[gs, 7, 11], [acc, 3, 12], [pac, 3, 13], [leo, 3, 14], [aat, 3, 15]]) S.grow(v, { n, t0: v === gs ? 0.1 : 0.2, t1: 0.78, len: 8.5, r: 0.075, seed: q, depth: 1, sub: 1, fit: sp, nrm: skinN, ang: 36, sway: 0.8, fade: 0.7 });
  for (const t of [0.42, 0.62, 0.7, 0.77]) { const p = gs.at(t); S.B(gs, t, [lerp3(p, clearBones([p[0] + 1.4, p[1] - 0.4, p[2] - 0.8]), 0.5), [p[0] + 1.6, p[1] - 0.6, p[2] - 1.0]].map(q => clearBones(q, 0.2)), [0.09, 0.07], { flare: 0.4 }); }
  const top = p => project(bodySDF, p, -0.34, 4), ms = Q.V([[13.05, 3.9, 3.0], [13.0, 4.7, -1.6], [12.6, 6.2, -5.0], [11.4, 10, -5.8], [10.2, 18, -6.2], [9.6, 28, -7.6], [9.4, 37, -7.6], [9.25, 44.4, -6.35], [9.1, 48.2, -5.3], [9.15, 50.4, -4.4]].reverse().map((p, i) => (i < 3 ? p : sp(p))), [0.22, 0.22, 0.21, 0.2, 0.19, 0.17, 0.14], { v0: po.v0 + 4, valves: 4.2, wig: [0.25, 5], tip: 0, on });
  const da = Q.link(gs, 1, [[10.6, 3.85, 10], [12.2, 3.88, 9.3], [13.35, 4.1, 7.6], [13.5, 4.15, 5.4]], ms, 1, [0.14, 0.14, 0.13, 0.13, 0.14], { flare: 0, flareEnd: 0, rootR: 0, endR: 0, wig: [0.16, 2] }), mh = [BONY.mt1Head, [10.4, 1.95, 11.6], [11.95, 1.85, 11.1], [13.45, 1.7, 10.1], BONY.mt5Head], tt = [BONY.hallux, [11.3, 1.3, 16.2], [12.8, 1.25, 15.2], [14.2, 1.2, 13.7], BONY.toe5];
  for (let i = 0; i < 4; i++) { const g = lerp3(mh[i], mh[i + 1], 0.5), m = Q.B(da, [0.05, 0.27, 0.46, 0.62][i], [[g[0], g[1] + 1.4, g[2] + 0.2]], [0.11, 0.09], { tip: 0, lead: false }); for (const j of [i, i + 1]) Q.B(m, 1, [0.3, 0.55, 0.85].map((t, k) => add(lerp3(mh[j], tt[j], t), [(j === i ? 0.32 : -0.32) * (j ? 1 : 1.3), [1.0, 0.84, 0.56][k], 0])), [0.07, 0.045], { flare: 0, rootR: 0 }); }
  for (const [a, b, p] of [[0.2, [7.6, 7.2, 4.4], [9.8, 6.4, 5.4]], [0.55, [11.6, 6.0, 4.6], [10.2, 7.2, 3.0]]]) Q.B(da, a, [p, b].map(top), [0.08, 0.05], { wig: [0.15, 1.6] }); Q.grow(ms, { n: 5, t0: 0.15, t1: 0.74, len: 7.5, r: 0.07, seed: 16, depth: 1, sub: 1, fit: sp, nrm: skinN, ang: 36, sway: 0.8 });
  both(ctx, 'saphenous-v', S.geo(), VEN, { part: 'Большая подкожная вена', partLat: 'Vena saphena magna' }); both(ctx, 'saphenous-v', Q.geo(), VEN, { part: 'Малая подкожная вена и тыльная дуга стопы', partLat: 'Vena saphena parva, arcus venosus dorsalis pedis' });
}

// ───────── лёгочный круг
async function pulmonary(ctx) {
  await ctx.step('Лёгочный ствол и сосуды лёгких');
  const T = net('pulm-trunk'), pt = curve([[1.75, 133.1, 3.9], [2.05, 134.6, 3.1], [2.25, 135.9, 1.8], [2.0, 136.75, 0.4]], [1.22, 1.3, 1.24, 1.12]), v0 = pt.L - 0.3;
  const R = curve([[2.0, 136.7, 0.5], [0.8, 136.75, -0.1], [-0.7, 136.5, -0.2], [-2.5, 135.8, -0.55], [-3.9, 134.8, -0.9], [-5.0, 133.6, -1.4]], [1.0, 0.86, 0.8, 0.79, 0.74, 0.6], { v0 }), L = curve([[2.1, 136.7, 0.5], [2.9, 137.0, -0.5], [3.8, 136.9, -1.6], [4.9, 136.0, -2.6], [5.7, 134.6, -3.0]], [1.0, 0.88, 0.8, 0.74, 0.6], { v0 });
  const cusp = [0.4, 2.5, 4.6].map(a => { const t = pt.tan(0), u = norm(cross(t, [0, 1, 0])), w = cross(t, u); return ellipsoid(add(pt.at(0.12), add(mul(u, 0.62 * Math.cos(a)), mul(w, 0.62 * Math.sin(a)))), [0.82, 0.82, 0.82]); });
  T.fuse([[pt, 0, 99, false, false], [R, 0, 99, false, true], [L, 0, 99, false, true]], { k: 0.7, cell: 0.25, extra: cusp, pad: 0.35, aoR: 1.3 });
  const V = net('pulm-veins');
  // рост только внутри лёгкого: под плеврой, над диафрагмой, вне сердца и средостения
  const fit = p => { const s = Math.sign(p[0]) || 1; let q = p; if (thoraxSDF(...q) > -0.7) q = project(thoraxSDF, q, -0.7, 2); const dy = diaphragmY(q[0], q[2]) + 0.8; if (q[1] < dy) q = [q[0], dy, q[2]]; const h = [(q[0] - 2.6) / 6.3, (q[1] - 130.6) / 6.0, (q[2] - 2.6) / 4.6], l = Math.hypot(...h); if (l < 1 && s > 0) q = [2.6 + h[0] / l * 6.3, 130.6 + h[1] / l * 6.0, 2.6 + h[2] / l * 4.6]; return s * q[0] < 2.6 || thoraxSDF(...q) > -0.45 ? null : q; };
  const seg = { R: [['sup', [-6.2, 137.2, -1.6], [[-5.6, 143.4, -3.0], [-7.8, 139.6, 3.4], [-8.4, 140.0, -6.4]]], ['med', [-6.4, 132.4, 0.6], [[-10.6, 131.6, 3.0], [-6.6, 131.4, 6.0]]], ['inf', [-6.4, 131.0, -3.0], [[-6.8, 134.8, -8.4], [-10.6, 129.6, 0.4], [-11.6, 127.6, -4.4], [-7.6, 129.2, -8.2], [-4.6, 130.6, -5.4]]]], L: [['sup', [6.4, 137.0, -2.0], [[5.6, 143.2, -3.4], [8.4, 139.6, 2.8], [8.2, 140.2, -6.4], [10.6, 134.0, 3.2], [10.9, 130.6, 4.4]]], ['inf', [6.8, 131.4, -4.0], [[6.6, 135.0, -8.6], [11.0, 128.6, -0.4], [11.6, 127.2, -4.6], [7.8, 127.8, -8.4]]]] };
  let k = 1; for (const [par, side, r0] of [[R, 'R', 0.46], [L, 'L', 0.46]]) for (const [n, c, tg] of seg[side]) {
    const lob = T.B(par, n === 'sup' ? 0.78 : 1, n === 'sup' ? [c] : [lerp3(par.at(1), c, 0.55), c], n === 'sup' ? [r0, 0.38] : [0.52, 0.46, 0.4], { tip: 0, flare: n === 'sup' ? 0.2 : 0, rootR: n === 'sup' ? par.rad(0.8) : 0 });
    for (const g of tg) { k++; const d = sub(g, c), m = add(add(c, mul(d, 0.5)), [0, 0.5, 0.3]), v = T.B(lob, 0.86 + 0.02 * (k % 6), [m, g].map(p => fit(p) || p), [0.27, 0.21, 0.11], { lead: false, flare: 0.25, tip: 0.2 }); T.grow(v, { n: 4, t0: 0.25, t1: 0.97, len: 4.2, r: 0.09, seed: k, depth: 0, fit, ang: 46, lie: 0.45, fade: 0.7 }); }
  }
  const pvT = [[[[-1.7, 132.5, -1.75], [-3.0, 132.7, -1.45], [-4.5, 132.8, -0.9]], [[-6.6, 135.2, 1.0], [-6.8, 141.4, 0.6], [-9.8, 137.6, -1.4], [-8.6, 133.6, 4.6]], 'R'], [[[-1.7, 131.4, -2.0], [-3.0, 131.0, -1.95], [-4.6, 130.6, -2.1]], [[-6.0, 129.9, -4.0], [-9.4, 131.4, -7.0], [-9.8, 128.4, -1.8], [-6.6, 130.8, -7.4]], 'R'], [[[2.6, 132.8, -1.8], [3.7, 133.0, -1.7], [5.0, 133.4, -1.1]], [[7.4, 136.0, 0.4], [6.9, 141.6, 0.0], [9.8, 137.6, -1.8], [9.8, 134.6, 1.4]], 'L'], [[[2.6, 131.6, -2.1], [3.8, 131.2, -2.3], [5.2, 130.7, -2.9]], [[6.8, 129.8, -4.6], [9.6, 131.6, -7.4], [10.0, 128.0, -2.2], [7.0, 130.6, -8.0]], 'L']];
  AV = avoidSet(/^pulm-trunk/); pvT.forEach(([p, tg], i) => { const v = V.V(p, [0.66, 0.58, 0.55, 0.5], { v0: 0, tip: 0 }), kid = tg.slice(0, 3).map((g, j) => V.B(v, [0.99, 0.93, 0.97][j], (j ? [add(lerp3(p[2], g, 0.5), [0, -0.5, -0.2]), g] : [g, add(g, mul(norm(sub(g, p[2])), 3.2))]).map(q => fit(q) || q), [0.36, 0.27, 0.13], { lead: false, flare: 0.1, tip: 0.2 })); V.fuse([[v, 0.6, 99, true, false], ...kid.map(q => [q, 0, 1.5, false, true])], { k: 0.3, cell: 0.2 }); const ex = V.B(v, 0.9, [lerp3(p[2], tg[3], 0.5), tg[3]].map(q => fit(q) || q), [0.26, 0.2, 0.1], { lead: false }); [...kid, ex].forEach((q, j) => V.grow(q, { n: 4, t0: 0.35, t1: 0.98, len: 3.8, r: 0.085, seed: 40 + i * 5 + j, depth: 0, fit, ang: 48, lie: 0.45, fade: 0.7 })); });
  ctx.add('pulm-trunk', T.geo({ breath: 1 }), { ...PUL, anim: BREATH, pin: [2.6, 135.3, 3.8] }); ctx.add('pulm-veins', V.geo({ breath: 1 }), { ...PUV, anim: BREATH });
}
/** Общий организм: сначала артерии, затем вены (обходят артерии), затем лёгочный круг. */
export async function build(ctx0) {
  const ctx = tucked(ctx0);
  REG.length = 0; AV = null; const K = await trunk(ctx); await head(ctx, K); await chestArteries(ctx, K); await armArteries(ctx, K); Object.assign(K, await abdomen(ctx, K)); await legArteries(ctx, K);
  AV = avoidSet(/^(?!cerebral)/); await upperVeins(ctx, K); await abdominalVeins(ctx, K); await limbVeins(ctx, K); AV = null; await pulmonary(ctx); AV = null;
}
