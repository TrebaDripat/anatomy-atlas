// Дыхательная система: полость носа, гортань, трахея, бронхи, доли лёгких, плевра (build) и разрез «Лёгкое и альвеолы» (buildDetail).
import { THREE, clamp, mix, smooth, add, sub, mul, dot, cross, len, norm, lerp3, dist, rng, table, noise, fbm, worley, spline, at, frames, pathLength, smin, smax, ellipsoid, capsule, sphere, sweep, plate, sculpt, tube, merge, split, morph, hex, mixC } from './kernel.js';
import { thoraxTab, spineZ, diaphragmY, cranialCavity, PATHS, ORGANS, RIBS, breathe } from './landmarks.js';

// ───────────────────────── вспомогательная явная геометрия ─────────────────────────
/** Замкнутый листок по параметрической поверхности fn(u,v)⇒[x,y,z], u,v∈[0,1]; край сходит на нет. th — толщина (число | (u,v)⇒), o: {color(u,v,top), uv:[su,sv], taper, even} */
function sheet(fn, nu, nv, th, o = {}) {
  const tf = typeof th === 'function' ? th : () => th, W = nu + 1, sp = (i, n) => (o.even ? i / n : mix(i / n, 0.5 - 0.5 * Math.cos(Math.PI * i / n), 0.72)), P = [], pw = o.taper ?? 6;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(fn(sp(i, nu), sp(j, nv)));
  const pos = [], col = [], uv = [], N = [], top = [], bot = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const du = sub(P[j * W + Math.min(nu, i + 1)], P[j * W + Math.max(0, i - 1)]), dv = sub(P[Math.min(nv, j + 1) * W + i], P[Math.max(0, j - 1) * W + i]); N.push(norm(cross(du, dv)));
  }
  const push = (p, i, j, s) => { pos.push(p[0], p[1], p[2]); const u = sp(i, nu), v = sp(j, nv), c = o.color ? o.color(u, v, s) : [1, 1, 1]; col.push(c[0], c[1], c[2]); const q = o.uv || [1, 1]; uv.push(u * q[0], v * q[1]); return pos.length / 3 - 1; };
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const k = j * W + i, u = sp(i, nu), v = sp(j, nv), e = Math.sqrt(Math.max(0, (1 - Math.abs(2 * u - 1) ** pw) * (1 - Math.abs(2 * v - 1) ** pw))), h = tf(u, v) * 0.5 * e, edge = i === 0 || j === 0 || i === nu || j === nv;
    top[k] = push(add(P[k], mul(N[k], edge ? 0 : h)), i, j, 1); bot[k] = edge ? top[k] : push(add(P[k], mul(N[k], -h)), i, j, -1);
  }
  const I = []; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * W + i, b = a + 1, c = a + W, d = c + 1; I.push(top[a], top[b], top[d], top[a], top[d], top[c], bot[a], bot[d], bot[b], bot[a], bot[c], bot[d]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}
/** Лента эллиптического сечения вдоль готового пути: a — полуширина (по бинормали), b — полутолщина (по нормали nf(i)); торцы скруглены. */
function strip(path, nf, a, b, o = {}) {
  const M = path.length, R = o.radial ?? 10, L = pathLength(path), fa = typeof a === 'function' ? a : () => a, fb = typeof b === 'function' ? b : () => b, sq = o.sq ?? 0.72, cap = o.cap ?? fa(0.5);
  const pos = [], nor = [], col = [], uv = [], I = []; let acc = 0; const cs = v => Math.sign(v) * Math.abs(v) ** sq;
  const T = path.map((_, i) => norm(sub(path[Math.min(M - 1, i + 1)], path[Math.max(0, i - 1)])));
  for (let i = 0; i < M; i++) {
    if (i) acc += dist(path[i - 1], path[i]); const t = acc / L; let n = nf(i, path[i]); n = norm(sub(n, mul(T[i], dot(n, T[i])))); const B = cross(T[i], n);
    const e = Math.min(acc, L - acc) / cap, k = o.open ? 1 : e >= 1 ? 1 : Math.sqrt(Math.max(0, 1 - (1 - e) ** 2)), A = fa(t) * k, C = fb(t) * k, end = e < 0.6 && !o.open ? (acc < L / 2 ? -1 : 1) * (1 - e / 0.6) : 0, c = o.color ? o.color(t, path[i]) : [1, 1, 1];
    for (let j = 0; j <= R; j++) { const q = j / R * Math.PI * 2, x = cs(Math.cos(q)), y = cs(Math.sin(q)); pos.push(...add(path[i], add(mul(B, x * A), mul(n, y * C)))); let m = add(mul(B, Math.cos(q) / Math.max(fa(t), 1e-3)), mul(n, Math.sin(q) / Math.max(fb(t), 1e-3))); m = norm(add(mul(norm(m), 1 - Math.abs(end)), mul(T[i], end))); nor.push(...m); col.push(...c); uv.push(q * (fa(t) + fb(t)) * 0.5, acc); if (i && j) { const V = i * (R + 1) + j, D = V - R - 1; I.push(D - 1, V, D, D - 1, V - 1, V); } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(I); return g;
}
/** Сглаживает «пилу» на острых рёбрах сетки sculpt: лаплас только у вершин, где нормали соседей расходятся. */
function soften(g, it = 8, lim = 0.72) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, I = g.index.array, N = p.length / 3, m = new Uint8Array(N), nd = (a, b) => n[a * 3] * n[b * 3] + n[a * 3 + 1] * n[b * 3 + 1] + n[a * 3 + 2] * n[b * 3 + 2];
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3]; if (nd(a, b) < lim) m[a] = m[b] = 1; }
  const m2 = m.slice(); for (let t = 0; t < I.length; t += 3) if (m[I[t]] || m[I[t + 1]] || m[I[t + 2]]) m2[I[t]] = m2[I[t + 1]] = m2[I[t + 2]] = 1;
  const T = []; for (let t = 0; t < I.length; t += 3) if (m2[I[t]] || m2[I[t + 1]] || m2[I[t + 2]]) T.push(I[t], I[t + 1], I[t + 2]);
  const A = new Float32Array(N * 3), C = new Float32Array(N);
  for (let k = 0; k < it; k++) { A.fill(0); C.fill(0); for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) { const a = T[t + e], b = T[t + (e + 1) % 3]; for (let c = 0; c < 3; c++) { A[a * 3 + c] += p[b * 3 + c]; A[b * 3 + c] += p[a * 3 + c]; } C[a]++; C[b]++; } for (let v = 0; v < N; v++) if (m2[v]) for (let c = 0; c < 3; c++) p[v * 3 + c] += (A[v * 3 + c] / C[v] - p[v * 3 + c]) * 0.55; }
  A.fill(0); for (let t = 0; t < T.length; t += 3) { const [a, b, c] = [T[t] * 3, T[t + 1] * 3, T[t + 2] * 3], x1 = p[b] - p[a], y1 = p[b + 1] - p[a + 1], z1 = p[b + 2] - p[a + 2], x2 = p[c] - p[a], y2 = p[c + 1] - p[a + 1], z2 = p[c + 2] - p[a + 2], f = [y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2]; for (const v of [a, b, c]) for (let q = 0; q < 3; q++) A[v + q] += f[q]; }
  for (let v = 0; v < N; v++) if (m2[v]) { const l = Math.hypot(A[v * 3], A[v * 3 + 1], A[v * 3 + 2]) || 1; for (let c = 0; c < 3; c++) n[v * 3 + c] = A[v * 3 + c] / l; } return g;
}
/** Сглаживание Таубина (без усадки): убирает «пилу» сетки на краях. lim — только вершины у рёбер, где нормали соседей расходятся сильнее; skip — маска неподвижных. */
function taubin(g, it = 10, lim = 2, skip = null) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, I = g.index.array, N = p.length / 3, m = new Uint8Array(N); if (lim > 1) m.fill(1);
  else { for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e] * 3, b = I[t + (e + 1) % 3] * 3; if (n[a] * n[b] + n[a + 1] * n[b + 1] + n[a + 2] * n[b + 2] < lim) m[a / 3] = m[b / 3] = 1; } const q = m.slice(); for (let t = 0; t < I.length; t += 3) if (q[I[t]] || q[I[t + 1]] || q[I[t + 2]]) m[I[t]] = m[I[t + 1]] = m[I[t + 2]] = 1; }
  if (skip) for (let i = 0; i < N; i++) if (skip[i]) m[i] = 0; const T = []; for (let t = 0; t < I.length; t += 3) if (m[I[t]] || m[I[t + 1]] || m[I[t + 2]]) T.push(I[t], I[t + 1], I[t + 2]);
  const A = new Float32Array(N * 3), C = new Float32Array(N); for (let t = 0; t < T.length; t++) C[T[t]] += 2;
  for (let k = 0; k < it * 2; k++) { A.fill(0); for (let t = 0; t < T.length; t += 3) for (let c = 0; c < 3; c++) { const a = T[t] * 3 + c, b = T[t + 1] * 3 + c, d = T[t + 2] * 3 + c, s = p[a] + p[b] + p[d]; A[a] += s - p[a]; A[b] += s - p[b]; A[d] += s - p[d]; } const w = k & 1 ? -0.53 : 0.5; for (let i = 0; i < N; i++) if (m[i]) for (let c = 0; c < 3; c++) p[i * 3 + c] += (A[i * 3 + c] / C[i] - p[i * 3 + c]) * w; }
  A.fill(0); for (let t = 0; t < T.length; t += 3) { const [a, b, c] = [T[t] * 3, T[t + 1] * 3, T[t + 2] * 3], x1 = p[b] - p[a], y1 = p[b + 1] - p[a + 1], z1 = p[b + 2] - p[a + 2], x2 = p[c] - p[a], y2 = p[c + 1] - p[a + 1], z2 = p[c + 2] - p[a + 2], f = [y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2]; for (const v of [a, b, c]) for (let q = 0; q < 3; q++) A[v + q] += f[q]; }
  for (let v = 0; v < N; v++) if (m[v]) { const l = Math.hypot(A[v * 3], A[v * 3 + 1], A[v * 3 + 2]) || 1; for (let c = 0; c < 3; c++) n[v * 3 + c] = A[v * 3 + c] / l; } return g;
}
/** Замкнутая сетка → оболочка толщиной t: добавляет вывернутую внутреннюю поверхность. */
function hollow(g, t) {
  const o = g.clone(), p = o.attributes.position.array, n = o.attributes.normal.array, I = o.index.array; for (let i = 0; i < p.length; i++) { p[i] -= n[i] * t; n[i] = -n[i]; } for (let i = 0; i < I.length; i += 3) { const q = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = q; } return merge([g, o]);
}
/** С-образные хрящевые кольца вдоль пути (сзади — перепончатая стенка). rf(t) — наружный радиус дыхательной трубки. */
function cRings(ctrl, rf, count, t0, t1, back, o = {}) {
  const path = spline(ctrl, 60), out = [], R = rng(o.seed ?? 3), h = o.h ?? 0.19, b = o.b ?? 0.085;
  for (let k = 0; k < count; k++) {
    const t = mix(t0, t1, count > 1 ? k / (count - 1) : 0.5), p = at(path, t), T = norm(sub(at(path, Math.min(1, t + 0.02)), at(path, Math.max(0, t - 0.02)))), B = norm(sub(back, mul(T, dot(back, T)))), S = cross(T, B), r = rf(t), half = (o.arc ?? 136) + (R() - 0.5) * 14, tilt = (R() - 0.5) * 0.12, pts = [], nn = [], fork = R() < (o.fork ?? 0.2) ? (R() < 0.5 ? -1 : 1) : 0, n = o.n ?? 30;
    for (let i = 0; i <= n; i++) { const s = 0.5 - 0.5 * Math.cos(Math.PI * i / n), a = mix(-half, half, mix(i / n, s, 0.5)) * Math.PI / 180, d = add(mul(B, -Math.cos(a)), mul(S, Math.sin(a))), flat = 1 - 0.1 * smooth(100, 150, Math.abs(a) * 57.3), wob = 0.045 * noise(a * 1.4 + k * 3.1, k * 7.7, 0.5); nn.push(d); pts.push(add(add(p, mul(d, r * flat)), mul(T, tilt * Math.sin(a) * r + wob + (o.dip ?? 0) * Math.max(0, Math.cos(a)) ** 6))); if (o.fit) pts[i] = o.fit(pts[i]); }
    const w = q => h * (0.86 + 0.14 * Math.cos((q - 0.5) * 6.283)) * (1 + 0.1 * noise(q * 5, k * 1.3, 2.2)); out.push(strip(pts, i => nn[i], w, b, { radial: o.radial ?? 8, cap: h * 1.2 }));
    if (fork) { const m = pts.slice(fork > 0 ? n - 9 : 0, fork > 0 ? n + 1 : 10), q = m.map((v, i) => add(v, mul(T, 0.26 * smooth(0, 1, fork > 0 ? i / 9 : 1 - i / 9)))); out.push(strip(q, i => nn[i + (fork > 0 ? n - 9 : 0)], h * 0.7, b * 0.9, { radial: o.radial ?? 8, cap: h })); }
  }
  return merge(out);
}
/** Хрящевые пластинки неправильной формы на поверхности бронха (путь, радиус по t). */
function plates(path, rf, L, R, o = {}) {
  const out = [], fr = frames(path), M = path.length - 1, r0 = rf(0.5), step = o.step ?? r0 * 1.15; let s = step * (0.45 + 0.3 * R()), row = 0;
  while (s < L - step * 0.35) {
    const t = s / L, r = rf(t), n = Math.max(2, Math.round((o.per ?? 3.2) - row % 2 * 0.6)), a0 = R() * 6.28 + row * 1.1;
    for (let k = 0; k < n; k++) {
      if (R() < (o.skip ?? 0.12)) continue; const ac = a0 + k / n * 6.283 + (R() - 0.5) * 0.5, aw = (o.aw ?? 0.72) * 3.1416 / n * (0.75 + 0.4 * R()), lw = step * (0.34 + 0.16 * R()), sk = (R() - 0.5) * 0.9, wb = R() * 40, tc = t + (R() - 0.5) * step * 0.45 / L;
      out.push(sheet((u, v) => { let x = u * 2 - 1, y = v * 2 - 1; const X = x * Math.sqrt(1 - y * y * 0.42), Y = y * Math.sqrt(1 - x * x * 0.42), e = 1 + 0.2 * noise(Math.atan2(y, x) * 0.9 + wb, wb, 0.3) * Math.max(Math.abs(x), Math.abs(y)), a = ac + X * aw * e, q = clamp(tc + (Y * lw * e + sk * X * lw) / L), f = q * M, i = Math.min(M - 1, Math.floor(f)), g = fr[i], p = lerp3(path[i], path[i + 1], f - i); return add(p, mul(add(mul(g.n, Math.cos(a)), mul(g.b, Math.sin(a))), rf(q) + (o.lift ?? 0.02))); }, o.nu ?? 8, o.nv ?? 7, o.th ?? r0 * 0.16, { taper: 4 }));
    }
    s += step; row++;
  }
  return out;
}
/**
 * Дихотомическое дерево, заполняющее объём (расщепление облака точек-территорий, метод Тавай): каждая ветвь растёт к центру масс своей территории, та делится пополам.
 * P — точки ткани, start/dir — начало; o: {r, exp, frac, max, min, R, bend, len(lev)}. → [{path, r0, r1, lev, n, up, end}]
 */
function growTree(P, start, dir, o) {
  const out = [], R = o.R, N0 = P.length, ex = o.exp ?? 0.4, mean = ids => { const c = [0, 0, 0]; for (const p of ids) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; } return mul(c, 1 / ids.length); };
  const rad = n => Math.max(o.rmin ?? 0.02, o.r * (n / N0) ** ex);
  (function go(ids, p0, d0, lev, up) {
    const c = mean(ids); let v = sub(c, p0); const D = len(v) || 1e-3; v = mul(v, 1 / D); const last = ids.length < (o.min ?? 8) * 2 || lev >= o.max;
    const ca = dot(v, d0), lim = o.lim ?? 0.35; if (ca < lim) { const s = norm(sub(v, mul(d0, ca))); v = norm(add(mul(d0, lim), mul(s, Math.sqrt(1 - lim * lim)))); }
    const L = clamp(D * (last ? o.tip ?? 0.9 : o.frac ?? 0.42), rad(ids.length) * 2.2, o.lmax ?? 1e9) * (0.9 + 0.2 * R()), fx = q => (o.fix ? o.fix(q, lev) : q), p1 = fx(add(p0, mul(v, L))), j = () => (R() - 0.5) * L * (o.bend ?? 0.16), m1 = fx(add(add(p0, mul(d0, L * 0.3)), [j() * 0.3, j() * 0.3, j() * 0.3])), m2 = fx(add(lerp3(p0, p1, 0.66), [j(), j(), j()]));
    const r0 = rad(ids.length), r1 = last ? r0 * 0.7 : rad(ids.length * 0.62), k = out.length; out.push({ ctl: [p0, m1, m2, p1], r0, r1, lev, n: ids.length, up, end: last, L, d0, d1: norm(sub(p1, m2)) }); if (last) return;
    // плоскость раздела — через центр масс, вдоль ветви; нормаль — направление наибольшего разброса территории
    const a = norm(cross(v, Math.abs(v[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), b = cross(v, a); let saa = 0, sbb = 0, sab = 0; for (const p of ids) { const q = sub(p, c), x = dot(q, a), y = dot(q, b); saa += x * x; sbb += y * y; sab += x * y; }
    const th = 0.5 * Math.atan2(2 * sab, saa - sbb) + (R() - 0.5) * 0.35, nn = add(mul(a, Math.cos(th)), mul(b, Math.sin(th))), sh = (R() - 0.5) * 0.35 * Math.sqrt(Math.max(saa, sbb) / ids.length), A = [], B = []; for (const p of ids) (dot(sub(p, c), nn) > sh ? A : B).push(p);
    if (A.length < (o.keep ?? 2) || B.length < (o.keep ?? 2)) { out[k].end = true; return; } const d1 = out[k].d1; for (const q of [A, B]) if (q.length >= (o.keep ?? 2)) go(q, p1, d1, lev + 1, k);
  })(P, start, dir, 0, -1);
  return out;
}

// ───────────────────────── грудная полость: быстрые таблицы ─────────────────────────
function chest() {
  const lut = (f, a, b, n) => { const T = new Float64Array(n + 2); for (let i = 0; i <= n + 1; i++) T[i] = f(a + (b - a) * i / n); const k = n / (b - a); return x => { const q = clamp((x - a) * k, 0, n - 1e-6), i = q | 0; return T[i] + (T[i + 1] - T[i]) * (q - i); }; };
  const W = lut(y => thoraxTab(y)[0], 106, 149, 344), ZF = lut(y => thoraxTab(y)[1], 106, 149, 344), ZB = lut(y => thoraxTab(y)[2], 106, 149, 344), SZ = lut(spineZ, 106, 150, 220), RB = lut(table([[147, 2.0], [141, 2.3], [134, 2.55], [126, 2.65], [118, 2.85]]), 106, 150, 88);
  const thorax = (x, y, z) => {
    let a = W(y), zf = ZF(y), zb = ZB(y), b = (zf - zb) / 2, zz = z - (zf + zb) / 2, e = Math.pow(Math.pow(Math.abs(x) / a, 2.27) + Math.pow(Math.abs(zz) / b, 2.27), 1 / 2.27), l = Math.sqrt(x * x + zz * zz), d = e < 1e-6 ? -b : (e - 1) * l / e * (e < 1 ? 1 : 0.96);
    const s = Math.max(0, z - SZ(y)); if (z < -4 && d < 1.5) d = smax(d, SZ(y) - RB(y) - z, 1.1); // шейки рёбер и поперечные отростки вдаются в полость сзади
    return smax(smax(d, y - 146.9, 2.2), (y > 118 ? 1.9 : 2.3) - Math.sqrt(x * x + s * s), 1.2 + 2.2 * smooth(-4.5, -8, z));
  };
  // купол диафрагмы и поправка на уклон — чтобы «y − купол» было настоящим расстоянием
  const nx = 211, nz = 161, st = 0.15, D = new Float64Array(nx * nz), K = new Float64Array(nx * nz); for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) D[k * nx + i] = diaphragmY(-15.75 + i * st, -12 + k * st);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const gx = (D[k * nx + Math.min(nx - 1, i + 2)] - D[k * nx + Math.max(0, i - 2)]) / (4 * st), gz = (D[Math.min(nz - 1, k + 2) * nx + i] - D[Math.max(0, k - 2) * nx + i]) / (4 * st); K[k * nx + i] = 1 / Math.sqrt(1 + gx * gx + gz * gz); }
  const dia = (x, y, z, off) => { const u = clamp((x + 15.75) / st, 0, nx - 1.001), v = clamp((z + 12) / st, 0, nz - 1.001), i = u | 0, k = v | 0, f = u - i, g = v - k, q = k * nx + i, h = T => (T[q] * (1 - f) + T[q + 1] * f) * (1 - g) + (T[q + nx] * (1 - f) + T[q + nx + 1] * f) * g; return (h(D) + off - y) * h(K); };
  return { thorax, dia };
}

/** Доли лёгких: SDF по сторонам. side +1 — левое. */
function lungFields() {
  const { thorax, dia } = chest(), P = PATHS, swp = (p, r, far = 1.4) => sweep(p, r, { seg: 14, far });
  // сердце в перикарде: гладкое объединение шаров, подогнанное к готовому перикарду (ср. кв. отклонение 2.5 мм)
  const HS = [-1.51, 132.16, 0.96, 3.6, 3.11, 128.09, 4.82, 2.09, 3.53, 130.47, 1.39, 3.37, 5.92, 128.94, 3.04, 2.14, 1.22, 133.11, 2.27, 3.36, 6.9, 127.05, 5.14, 1.58, 0.29, 130.27, 3.85, 2.91, 2.62, 131.89, -1.04, 2.59];
  const heart = (x, y, z) => { const c = Math.sqrt((x - 2) ** 2 + (y - 130.5) ** 2 + (z - 2.2) ** 2) - 7.6; if (c > 2.2) return c; let d = 1e3; for (let i = 0; i < 32; i += 4) d = smin(d, Math.sqrt((x - HS[i]) ** 2 + (y - HS[i + 1]) ** 2 + (z - HS[i + 2]) ** 2) - HS[i + 3], 1.6); return d; };
  const svc = swp([[-2.6, 132.6, 0.95], [-2.85, 135.6, 1.3], [-3.0, 138.2, 1.6], [-2.85, 141.1, 1.85], [-3.0, 143.2, 1.9]], 1.12), arch = swp(P.aortaArch, 1.5), thor = swp([...P.aortaThor], 1.4), azy = swp([[-0.9, 124, -3.4], [-1.05, 135.6, -4.4], [-2.1, 137.8, -3.9], [-3.0, 138.5, -2.4], [-3.3, 138.4, -0.9], [-3.25, 138.1, 0.4]], 0.5, 2.4);
  // ворота: воронка вокруг корня лёгкого — лёгочная артерия дугой над левым бронхом и спереди от правого, две вены ниже и спереди, главный бронх сзади
  const root = (list, far) => { const fs = list.map(([p, r]) => swp(p, r, far)); return (x, y, z) => { let d = 9; for (const f of fs) d = smin(d, f(x, y, z), 1.3); return d; }; };
  const hilR = root([[[[-0.7, 136.5, -0.2], [-2.5, 135.8, -0.55], [-3.9, 134.8, -0.9], [-5.0, 133.6, -1.4], [-5.5, 132.8, -1.8]], [1.02, 1.0, 0.94, 0.82, 0.5]], [[[-1.7, 132.5, -1.75], [-3.0, 132.7, -1.45], [-5.2, 132.9, -0.8]], [0.84, 0.76, 0.5]], [[[-1.7, 131.4, -2.0], [-3.0, 131.0, -1.95], [-4.7, 130.8, -2.1]], [0.84, 0.8, 0.8]], [[[-1.8, 136.0, -1.6], [-3.4, 134.4, -1.95], [-4.7, 132.3, -2.0]], [0.92, 0.95, 1.0]]], 2);
  const hilL = root([[[[2.1, 136.7, 0.5], [2.9, 137.0, -0.5], [3.8, 136.9, -1.6], [4.9, 136.0, -2.6], [5.7, 134.6, -3.0], [6.1, 133.6, -3.3]], [1.1, 1.06, 1.0, 0.92, 0.78, 0.5]], [[[2.6, 132.8, -1.8], [3.7, 133.0, -1.7], [5.6, 133.6, -0.9]], [0.84, 0.76, 0.5]], [[[2.6, 131.6, -2.1], [3.8, 131.2, -2.3], [5.1, 131.0, -2.8]], [0.84, 0.8, 0.8]], [[[1.8, 136.1, -1.7], [4.4, 134.6, -2.3], [5.3, 133.2, -2.5]], [0.8, 0.9, 1.0]]], 2);
  // передние края: вверху расходятся перед тимусом, у IV хряща сближаются; слева ниже — сердечная вырезка и язычок
  const antR = table([[121, 1.7], [126, 1.0], [130, 0.5], [132.3, 0.7], [134, 1.6], [136, 2.55], [138, 2.8], [140, 2.45], [142, 2.3], [144.5, 2.9]]), antL = table([[122, 5.6], [124, 6.0], [125, 6.9], [126, 8.0], [127, 8.4], [128, 7.7], [129, 6.1], [130.2, 4.3], [131.6, 3.0], [133, 2.45], [134.4, 2.9], [136, 3.3], [138, 3.25], [140, 2.6], [142, 2.3], [144.5, 2.9]]);
  const lutY = f => { const T = new Float64Array(302); for (let i = 0; i < 302; i++) T[i] = f(119 + i * 0.1); return y => { const q = clamp((y - 119) * 10, 0, 300), i = q | 0; return T[i] + (T[i + 1] - T[i]) * (q - i); }; }, aR = lutY(antR), aL = lutY(antL);
  const med = (x, y, z, s) => {
    const xs = x * s, ant = smooth(-1, 4.2, z), up = smooth(138.5, 145, y) * smooth(-6, -1.5, z), w = mix(mix(1.95, (s > 0 ? aL : aR)(y), ant), 3.1, up); let d = (xs - w) * 0.9;
    d = smin(d, heart(x, y, z) - 0.1, 0.8);
    if (y > 131) d = smin(d, s < 0 ? svc(x, y, z) : arch(x, y, z), 1.5);
    d = smin(d, (s > 0 ? thor : azy)(x, y, z), s > 0 ? 0.8 : 1.5); if (xs < 9 && y > 128 && y < 140 && z < 3 && z > -6.5) d = smin(d, (s > 0 ? hilL : hilR)(x, y, z), 1.2);
    return d;
  };
  // отпечатки рёбер: карта по высоте и углу
  const nt = 91, ny = 176, G = new Float32Array(nt * ny); for (let i = 1; i <= 11; i++) for (let a = 0; a < nt; a++) { const th = a * 2, r = RIBS[i], u = clamp((th - 33) / (r.th - 33)), y = mix(r.yb - 0.5, r.yf, Math.pow(u, 1.12)), k = smooth(18, 40, th) * (1 - smooth(r.th, r.th + 14, th)); for (let j = 0; j < ny; j++) G[j * nt + a] += k * Math.exp(-((((112 + j * 0.2) - y) / 0.62) ** 2)); }
  const rib = (x, y, z) => { const c = thoraxTabMid(y), th = Math.atan2(Math.abs(x) / c[0], -(z - c[1]) / c[2]) * 57.2958, u = clamp(th / 2, 0, nt - 1.01), v = clamp((y - 112) / 0.2, 0, ny - 1.01), i = u | 0, j = v | 0, f = u - i, g = v - j, q = j * nt + i; return (G[q] * (1 - f) + G[q + 1] * f) * (1 - g) + (G[q + nt] * (1 - f) + G[q + nt + 1] * f) * g; };
  const mid = []; for (let j = 0; j <= 80; j++) { const [a, f, b] = thoraxTab(110 + j * 0.5); mid.push([a, (f + b) / 2, (f - b) / 2]); } const thoraxTabMid = y => mid[clamp(Math.round((y - 110) * 2), 0, 80)];
  // нижний край — тупой скруглённый (≈5 мм), выше дна рёберно-диафрагмального синуса; передний край и верхушка тоже скруглены
  const lung = s => (x, y, z) => {
    const t = thorax(x, y, z); let d = t + 0.15; if (d > 3) return d; const dd = dia(x, y, z, 0.15); d = smax(d, dd, 0.9); d = smax(d, (120.6 + 3.4 * smooth(-1, 8, z) - 0.35 * t - y) * 0.9, 0.9); if (y > 138) d = smax(d, y * 0.8 + z * 0.6 - 115.0, 1.1); if (d > 3) return d; if (x * s < 10.5) d = smax(d, -med(x, y, z, s), mix(0.5, 1.15, Math.max(smooth(0, 4, z), smooth(139, 142.5, y), smooth(-2.4, -0.8, dd))));
    if (d > -0.6 && d < 0.6 && x * s > 3) d += 0.06 * rib(x, y, z) * smooth(3, 5.5, x * s); return d;
  };
  // междолевые щели
  const ob = s => (x, y, z) => { const q = clamp((z + 9.5) / 16, 0, 1.3), yo = mix(s > 0 ? 141.2 : 140.2, s > 0 ? 122.6 : 123.0, q) + 1.5 * Math.sin(q * 3.1416) + 0.25 * Math.sin(z * 0.8 + x * 0.35) - 0.10 * (Math.abs(x) - 7); return (y - yo) * 0.66; };
  const hz = (x, y, z) => y - (133.0 + 0.05 * z + 0.05 * (Math.abs(x) - 7) + 0.22 * Math.sin(x * 0.7 + z * 0.5));
  return { lung, ob, hz, thorax, dia, med };
}
const GAP = 0.012;
/** Поля долей: [наружная поверхность с неглубокой ложбинкой у щели, грань щели, …]; доля — их пересечение. */
function lobeFields(F) {
  const R = F.lung(-1), L = F.lung(1), oR = F.ob(-1), oL = F.ob(1), hz = F.hz, dip = d => 0.1 * Math.exp(-Math.abs(d) / 0.28);
  const A = (f, o, h) => (x, y, z) => { const d = f(x, y, z); if (d > 2.5 || d < -2.5) return d; const a = o(x, y, z); return d + dip(a) + (h && a > -0.1 ? dip(hz(x, y, z)) : 0); };
  return {
    'lung-r-sup': [A(R, oR, 1), (x, y, z) => GAP - oR(x, y, z), (x, y, z) => GAP - hz(x, y, z)], 'lung-r-mid': [A(R, oR, 1), (x, y, z) => GAP - oR(x, y, z), (x, y, z) => GAP + hz(x, y, z)], 'lung-r-inf': [A(R, oR), (x, y, z) => GAP + oR(x, y, z)],
    'lung-l-sup': [A(L, oL), (x, y, z) => GAP - oL(x, y, z)], 'lung-l-inf': [A(L, oL), (x, y, z) => GAP + oL(x, y, z)],
  };
}
const inter = (fs, k) => (x, y, z) => { let d = fs[0](x, y, z); if (d > 2.5) return d; for (let i = 1; i < fs.length; i++) d = k ? smax(d, fs[i](x, y, z), k) : Math.max(d, fs[i](x, y, z)); return d; };
/**
 * Острые рёбра сетки sculpt (как в dual contouring): вершины ячеек, через которые проходит ребро «наружная поверхность × грань щели», ставятся точно на ребро,
 * поэтому соседние доли смыкаются ровной линией. Нормали у ребра — от скруглённой формы: край читается мягким. fs — поля, h — ячейка, o0 — начало сетки.
 */
function crease(g, fs, h, o0, o = {}) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.color.array, n = P.length / 3, e = 0.03, A = fs[0], lim = h * 1.5;
  const gr = (f, p, v) => [(f(p[0] + e, p[1], p[2]) - v) / e, (f(p[0], p[1] + e, p[2]) - v) / e, (f(p[0], p[1], p[2] + e) - v) / e];
  const EA = [0, 0, 0, 1, 1, 2, 2, 3, 4, 4, 5, 6], EB = [1, 2, 4, 3, 5, 3, 6, 7, 5, 6, 7, 7];
  // какие поверхности пересекают рёбра ячейки (правило dual contouring): ребро формы есть там, где их не меньше двух
  const faces = (F, lo) => { const v = F.map(f => Array.from({ length: 8 }, (_, c) => f(lo[0] + (c & 1) * h, lo[1] + (c >> 1 & 1) * h, lo[2] + (c >> 2) * h))), hit = new Set(); for (let q = 0; q < 12; q++) { const a = EA[q], b = EB[q], ma = Math.max(...v.map(u => u[a])), mb = Math.max(...v.map(u => u[b])); if (ma < 0 === mb < 0) continue; const t = ma / (ma - mb); let k = 0, best = -9; v.forEach((u, i) => { const w = mix(u[a], u[b], t); if (w > best) { best = w; k = i; } }); hit.add(k); } return F.filter((_, i) => hit.has(i)); };
  const solve = (F, p0) => { let p = p0; for (let it = 0; it < 4; it++) { const r = F.map(f => f(...p)), G = F.map((f, i) => gr(f, p, r[i])); if (F.length > 2) { const X = cross(G[1], G[2]), D = dot(G[0], X); if (Math.abs(D) < 0.15) return null; p = sub(p, mul(add(add(mul(X, r[0]), mul(cross(G[2], G[0]), r[1])), mul(cross(G[0], G[1]), r[2])), 1 / D)); } else { const a = dot(G[0], G[0]), b = dot(G[0], G[1]), c = dot(G[1], G[1]), D = a * c - b * b; if (D < 0.02) return null; p = sub(p, add(mul(G[0], (r[0] * c - r[1] * b) / D), mul(G[1], (a * r[1] - b * r[0]) / D))); } } return dist(p, p0) < 1.7 * h ? p : null; };
  const kind = new Uint8Array(n), ring = []; // 1 — на ребре, 2 — полоса наружной поверхности рядом с ним
  for (let i = 0; i < n; i++) {
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; let m = 9, top = -9; for (let k = 1; k < fs.length; k++) { const v = fs[k](...p); top = Math.max(top, v); m = Math.min(m, Math.abs(v)); } if (m > 2.6 * h) continue; const a = A(...p); if (a < -lim) continue;
    let q = null; if (m < lim) { const F = faces(fs, p.map((v, c) => o0[c] + Math.floor((v - o0[c]) / h) * h)); if (F[0] === A && F.length > 1) q = solve(F, p) || solve([A, F[1]], p); if (!q && m < 0.4 * h && Math.abs(a) < 0.4 * h) q = solve([A, fs.slice(1).reduce((u, v) => (Math.abs(v(...p)) < Math.abs(u(...p)) ? v : u))], p); } if (q) { P.set(q, i * 3); kind[i] = 1; ring.push(i); } else if (a > top) { kind[i] = 2; ring.push(i); }
  }
  // выравниваем полосу: вершины рядом с ребром отходят на равное расстояние (иначе блик дрожит «зубчиками»), затем возвращаются на поверхность
  const I = g.index.array, T = []; for (let t = 0; t < I.length; t += 3) if (kind[I[t]] || kind[I[t + 1]] || kind[I[t + 2]]) T.push(I[t], I[t + 1], I[t + 2]);
  const S = new Float32Array(n * 3), W = new Float32Array(n), back = (F, p) => { const v = F(...p), G = gr(F, p, v), l = dot(G, G) || 1; return sub(p, mul(G, v / l)); };
  for (let it = 0; it < 6; it++) {
    for (const i of T) { W[i] = 0; S[i * 3] = S[i * 3 + 1] = S[i * 3 + 2] = 0; }
    for (let t = 0; t < T.length; t += 3) for (let c = 0; c < 3; c++) { const a = T[t + c], b = T[t + (c + 1) % 3], one = kind[a] === 1, two = kind[b] === 1; for (const [u, v] of [[a, b], [b, a]]) { if (kind[u] === 1 && !(one && two)) continue; W[u]++; for (let q = 0; q < 3; q++) S[u * 3 + q] += P[v * 3 + q]; } }
    for (const i of ring) if (W[i]) for (let q = 0; q < 3; q++) P[i * 3 + q] += (S[i * 3 + q] / W[i] - P[i * 3 + q]) * 0.5;
  }
  for (const i of ring) {
    let p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; if (kind[i] === 2) p = back(A, p); else { const f = fs.slice(1).reduce((u, v) => (Math.abs(v(...p)) < Math.abs(u(...p)) ? v : u)); for (let k = 0; k < 2; k++) p = back(A, back(f, p)); }
    P.set(p, i * 3); let m = 9; for (let k = 1; k < fs.length; k++) m = Math.min(m, Math.abs(fs[k](...p))); const G = norm(gr(A, p, A(...p))), q = Math.exp(-m / 0.24); for (let c = 0; c < 3; c++) { N[i * 3 + c] = G[c]; C[i * 3 + c] *= 1 - [0.3, 0.42, 0.4][c] * q; }
  }
  return taubin(g, 24, 0.86, kind);
}
const LOBES = {
  'lung-r-sup': { b: [-13, 127, -10.5, -0.3, 148, 7.5], c: '#D3938F', pin: [-7.6, 139.2, 4.6], ex: [-9, 5, 3] }, 'lung-r-mid': { b: [-13.8, 118.5, -6, -0.2, 135, 8.6], c: '#DB9E99', pin: [-7.4, 128.6, 7.0], ex: [-11, 0, 9] },
  'lung-r-inf': { b: [-13.8, 118, -10.6, -0.8, 142, 6.5], c: '#C4817F', pin: [-10.6, 125.6, -5.6], ex: [-10, -5, -4] }, 'lung-l-sup': { b: [0.3, 119.5, -10.5, 13.8, 148, 8.6], c: '#D3938F', pin: [7.8, 139.0, 4.6], ex: [9, 5, 3] }, 'lung-l-inf': { b: [1, 118, -10.6, 13.8, 142.6, 7], c: '#C4817F', pin: [10.6, 125.6, -5.6], ex: [10, -5, -4] },
};

// ───────────────────────── общий организм ─────────────────────────
export async function build(ctx) {
  const br = { wave: 'breath', morph: true };
  await ctx.step('Лёгкие'); const F = lungFields(), lobes = lobeFields(F), project1 = (f, p) => { let [x, y, z] = p; for (let i = 0; i < 24; i++) { const d = f(x, y, z), e = 0.1, gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1; x -= gx / l * d * 0.8; y -= gy / l * d * 0.8; z -= gz / l * d * 0.8; if (Math.abs(d) < 0.01) break; } return [x, y, z]; };
  for (const id in LOBES) {
    const q = LOBES[id], fs = lobes[id], f = inter(fs), h = 0.31, o0 = [0, 1, 2].map(i => q.b[i] - 2 * h);
    const g = crease(sculpt(f, { bounds: q.b, cell: h, lip: 2, smooth: 0, ao: { r: 2.2, k: 0.5 }, aoTint: [1, 1.25, 1.2],
      color: (x, y, z) => { const m = smooth(0.0, 0.65, fbm(x * 0.5, y * 0.38, z * 0.5, 3) + 0.25), t = 0.92 + 0.08 * smooth(120, 146, y); return [mix(1, 0.88, m) * t, mix(1, 0.8, m) * t, mix(1, 0.83, m) * t]; } }), fs, h, o0);
    ctx.add(id, morph(g, breathe), { mat: 'lung', color: q.c, ts: 0.2, ta: 0.32, tb: 0.06, cc: 0.3, rough: 0.42, cap: '#B9626A', anim: br, pin: project1(f, q.pin), explode: q.ex }); await ctx.step('Лёгкие');
  }
  // плевра: тонкая париетальная плёнка на 0.05 см от лёгкого, с рёберно-диафрагмальным синусом
  await ctx.step('Плевра');
  { const pl = s => (x, y, z) => { const t = F.thorax(x, y, z); let d = t + 0.02; if (d > 3) return d; d = smax(d, F.dia(x, y, z, 0.05 - 1.1 * smooth(-2.6, -0.4, t)), 1.1); d = smax(d, (118.7 + 0.05 * (z + 9) + 3.6 * smooth(-1, 8, z) - 0.3 * t - y) * 0.9, 1.3); if (y > 138) d = smax(d, y * 0.8 + z * 0.6 - 114.85, 1.1); return x * s < 10.5 ? smax(d, 0.18 - F.med(x, y, z, s), 1.3) : d; };
    for (const s of [1, -1]) { const g = soften(taubin(sculpt(pl(s), { bounds: s > 0 ? [0.2, 113, -10.8, 14, 147.2, 8.8] : [-14, 113, -10.8, -0.1, 147.2, 8.8], cell: 0.58, lip: 2.6, ao: false, morph: breathe }), 40), 6, 0.93); ctx.add('pleura', g, { side: s > 0 ? 'L' : 'R', mat: 'membrane', color: '#D9E6F2', opacity: 0.12, cap: '#C8DCEB', anim: br, order: 20, pin: project1(pl(s), [s * 12.6, 117.6, 0]), explode: [s * 16, 0, 0] }); } }

  await ctx.step('Трахея и бронхи');
  // дуга аорты проходит вплотную: трахея отклонена вправо и назад (≤ 5 мм от ориентира), слева спереди на ней — аортальное вдавление
  const TR = [[0, 148.7, 2.8], [0, 146.0, 1.8], [-0.12, 142.8, 0.28], [-0.58, 139.8, -1.0], [-0.45, 137.5, -1.4]], T = spline(TR, 60), tz = table(T.map(p => [p[1], p[2]])), BR = [TR[4], [-1.9, 136.0, -1.95], [-3.4, 134.4, -2.15]], BL = [TR[4], [1.75, 136.1, -1.95], [4.4, 134.6, -2.3]];
  const ao = sweep(PATHS.aortaArch, 1.04, { seg: 14, far: 1.5 }), dent = (x, y, z) => (y > 137 && y < 142.6 ? 0.03 - ao(x, y, z) : -9);
  // стенка: гладко сливающиеся трубки, сзади уплощена (перепончатая стенка с трахейной мышцей), внутри — просвет и острая карина
  const back = norm([0, 0.28, -0.96]), D = (path, r) => { const q = sweep(path, r, { seg: 20, far: 2 }); return (x, y, z) => q(x, y, z); };
  const LOB = { // устья и ход долевых бронхов (правые, левые)
    R: [[[-2.4, 135.45, -2.05], [-3.6, 135.9, -2.05], [-5.0, 136.6, -1.9]], [[-3.4, 134.4, -2.15], [-4.4, 132.9, -2.1], [-5.0, 131.7, -2.0]], [[-4.8, 132.1, -2.0], [-5.4, 131.5, -0.9], [-6.2, 130.9, 0.6]], [[-5.0, 131.7, -2.0], [-5.7, 131.1, -2.9], [-6.6, 130.7, -4.2]]],
    L: [[[4.4, 134.6, -2.3], [5.4, 134.9, -1.95], [6.4, 135.8, -1.4]], [[5.3, 134.8, -1.95], [6.3, 133.6, -0.9], [7.3, 132.2, 0.4]], [[4.4, 134.6, -2.3], [5.2, 133.3, -2.9], [6.0, 131.4, -3.5]]],
  }, LR = { R: [0.5, 0.52, 0.36, 0.46], L: [0.5, 0.38, 0.48] };
  const tub = [D([[0, 149.3, 2.98], ...TR], 0.86), D([lerp3(BR[0], BR[1], -0.2), ...BR], [0.74, 0.7, 0.68, 0.64]), D([lerp3(BL[0], BL[1], -0.2), ...BL], [0.7, 0.62, 0.58, 0.56])], lob = { R: LOB.R.map((p, i) => D(p, [LR.R[i] * 1.12, LR.R[i], LR.R[i] * 0.92])), L: LOB.L.map((p, i) => D(p, [LR.L[i] * 1.12, LR.L[i], LR.L[i] * 0.92])) };
  // наружный контур и просвет считаются из одних и тех же расстояний
  const Q = [0, 0], both = (x, y, z) => { const a = tub[0](x, y, z), b = tub[1](x, y, z), c = tub[2](x, y, z); let d = smin(smin(a, b, 0.35), c, 0.35), l = Math.min(a, b, c); if (y < 138) for (const f of x < 0 ? lob.R : lob.L) { const v = f(x, y, z); d = smin(d, v, 0.3); if (v < l) l = v; } l += 0.25; if (y > 137.2) { const w = (tz(y) - z) * 0.95 - 0.9 * smooth(139.2, 137.3, y); d = smax(d, w - 0.66, 0.3); l = smax(l, w - 0.42, 0.25); if (d < 0.5) { const q = dent(x, y, z); if (q > -0.8) { d = smax(d, q, 0.35); l = smax(l, q + 0.23, 0.3); } } } Q[0] = d; Q[1] = l; };
  const wall = (x, y, z) => { both(x, y, z); return Q[0] > 0.5 ? Q[0] : smax(smax(Q[0], -Q[1], 0.06), y - 0.35 * (z - 2.9) - 149.0, 0.08); };
  // границы: трахея | главные | долевые
  const zone = (x, y, z) => { if (tub[0](x, y, z) < 0.12 && y > 137.0 + 0.4 * Math.abs(x) || (Math.abs(x + 0.45) < 0.55 && y > 136.3)) return 'T'; const s = x < 0 ? 'R' : 'L', m = tub[s === 'R' ? 1 : 2](x, y, z); let l = 9; for (const f of lob[s]) l = Math.min(l, f(x, y, z)); return m < l + 0.03 ? 'M' + s : 'B' + s; };
  const wcol = (x, y, z) => { const pm = y > 137.8 ? smooth(-0.35, -0.6, z - tz(y)) : 0, st = pm * (0.5 + 0.5 * Math.sin(y * 21 + noise(x * 1.6, y * 1.3, 1) * 5)), c = mixC([0.93, 0.8, 0.76], [0.82, 0.52, 0.46], pm * 0.55 + st * 0.25), q = 0.94 + 0.06 * noise(x * 3, y * 3, z * 3); return [c[0] * q, c[1] * q, c[2] * q]; };
  const bump = (x, y, z) => { const pm = y > 137.8 ? smooth(-0.35, -0.6, z - tz(y)) : 0; return pm * 0.011 * Math.sin(y * 21 + noise(x * 1.6, y * 1.3, 1) * 5); };
  const parts = split(sculpt(wall, { bounds: [-7, 127.8, -4.4, 8.1, 149.6, 4.2], cell: 0.155, lip: 1.8, ao: { r: 0.6, k: 0.55 }, color: wcol, bump, morph: breathe }), zone);
  const air = { mat: 'airway', color: '#E6C4B8', tex: 'organ', ts: 0.9, ta: 0.25, tb: 0.1, anim: br, cap: '#C58A80' }, cart = { mat: 'cartilage', color: '#D3DEE0', anim: br, explode: [0, 4, 13] }, B = g => morph(g, breathe);
  const fit = p => { const q = dent(...p) + 0.05; if (q < -0.5) return p; const e = 0.04, g = norm([ao(p[0] + e, p[1], p[2]) - ao(p[0] - e, p[1], p[2]), 0, ao(p[0], p[1], p[2] + e) - ao(p[0], p[1], p[2] - e)]); return add(p, mul(g, smax(q, 0, 0.5))); };
  ctx.add('trachea', parts.T, { ...air, pin: [0.1, 143.9, 1.72], explode: [0, 4, 13] });
  ctx.add('trachea', B(merge([cRings(TR, () => 0.9, 18, 0.03, 0.9, back, { seed: 5, n: 26, fit }), cRings(TR, () => 1.0, 1, 0.945, 0.945, back, { seed: 8, dip: 0.42, h: 0.2, b: 0.11, arc: 118 })])), { ...cart });
  const fr = t => mix(0.76, 0.69, t), fl = t => mix(0.7, 0.6, t);
  for (const s of ['R', 'L']) {
    const sg = s === 'R' ? -1 : 1, side = { side: s, explode: [0, 4, 13] }, m = s === 'R' ? BR : BL; if (parts['M' + s]) ctx.add('bronchi-main', parts['M' + s], { ...air, ...side, pin: [m[1][0], m[1][1] + 0.1, m[1][2] + (s === 'R' ? 0.72 : 0.62)] });
    ctx.add('bronchi-main', B(cRings(m, s === 'R' ? fr : fl, s === 'R' ? 6 : 9, s === 'R' ? 0.24 : 0.2, 0.96, norm([sg * 0.15, 0.15, -1]), { seed: s === 'R' ? 11 : 17, h: 0.16, b: 0.07, n: 20, arc: 132, fork: 0.1 })), { ...cart, ...side });
    // сегментарные и субсегментарные ветви внутри своих долей
    const R = rng(s === 'R' ? 41 : 57), ids = s === 'R' ? ['lung-r-sup', null, 'lung-r-mid', 'lung-r-inf'] : ['lung-l-sup', 'lung-l-sup', 'lung-l-inf'], list = [], pl = [];
    ids.forEach((id, i) => {
      const path = spline(LOB[s][i], 24), rr = LR[s][i]; pl.push(...plates(path, t => mix(rr * 1.12, rr * 0.92, t) - 0.01, pathLength(path), R, { th: 0.09, step: rr * 0.95, per: 3.4, nu: 5, nv: 4 })); if (!id) return;
      const f = inter(lobes[id]), b = LOBES[id].b, P = []; for (let k = 0; k < 9000 && P.length < 370; k++) { const p = [mix(b[0], b[3], R()), mix(b[1], b[4], R()), mix(b[2], b[5], R())]; if (s === 'L' && i < 2 && (p[1] > 133.6 - 0.2 * p[2]) !== (i === 0)) continue; if (f(...p) < -0.6) P.push(p); }
      const e = LOB[s][i][2], q = growTree(P, e, norm(sub(e, LOB[s][i][1])), { r: rr * 0.92, exp: 0.42, frac: 0.42, max: 6, min: 4, R, rmin: 0.055, bend: 0.16, tip: 0.95, fix: (a, lev) => { if (!lev) return a; let [x, y, z] = a; for (let k = 0; k < 6; k++) { const d = f(x, y, z) + 0.35; if (d < 0) break; const h = 0.1, gx = f(x + h, y, z) - f(x - h, y, z), gy = f(x, y + h, z) - f(x, y - h, z), gz = f(x, y, z + h) - f(x, y, z - h), l = Math.hypot(gx, gy, gz) || 1, m = Math.min(d, 0.8) / l; x -= gx * m; y -= gy * m; z -= gz * m; } return [x, y, z]; } });
      for (const t of q) { list.push(tube(t.ctl, [t.r0, mix(t.r0, t.r1, 0.6), t.r1], { seg: t.lev < 2 ? 9 : t.lev < 4 ? 6 : 4, radial: t.lev < 1 ? 12 : t.lev < 3 ? 8 : 5, wobble: 0.08, color: () => mixC([0.93, 0.8, 0.76], [0.9, 0.68, 0.63], t.lev / 5) })); if (t.lev < 2 && t.L > 0.9) { const pp = spline(t.ctl, 16); pl.push(...plates(pp, u => mix(t.r0, t.r1, u), pathLength(pp), R, { th: 0.07, step: t.r0 * 1.25 + 0.08, per: 3 - t.lev * 0.4, nu: 4, nv: 4, skip: 0.2 })); } }
    });
    const e = LOB[s][0]; if (parts['B' + s]) ctx.add('bronchi-lobar', parts['B' + s], { ...air, ...side, pin: [e[1][0], e[1][1], e[1][2] + 0.5] });
    ctx.add('bronchi-lobar', B(merge(list)), { ...air, ...side }); ctx.add('bronchi-lobar', B(merge(pl)), { ...cart, ...side });
  }
  await buildLarynx(ctx); await buildNose(ctx);
}

// ───────────────────────── гортань ─────────────────────────
async function buildLarynx(ctx) {
  await ctx.step('Гортань'); const ex = [0, 8, 13], cart = { mat: 'cartilage', color: '#D3DEE0', explode: ex }, muc = { mat: 'mucosa', color: '#D08A80', ts: 1.3, ta: 0.3, tb: 0.16, explode: ex };
  // щитовидный хрящ: пластинка в координатах (u — назад от средней линии, v — вверх от 151.2)
  const poly = [[-0.35, 0.62], [0.12, 0.72], [0.34, 1.12], [0.8, 1.36], [1.5, 1.34], [2.2, 1.2], [2.62, 1.3], [2.8, 1.72], [2.84, 2.5], [3.0, 2.62], [3.14, 2.45], [3.14, 1.4], [3.04, 0.5], [3.04, -0.4], [3.16, -1.2], [3.1, -2.05], [2.9, -2.2], [2.7, -2.0], [2.72, -1.3], [2.36, -1.02], [1.9, -1.24], [1.4, -1.2], [0.8, -1.02], [-0.35, -0.98]];
  const uv = norm([1.78, 0, -2.5]), lam = plate(spline(poly.map(p => [p[0], p[1], 0]), 46, true).slice(0, 46), { o: [0, 151.2, 4.22], u: uv, v: [0.05, 1, 0] }, (u, v) => 0.2 + (0.08 * smooth(2.4, 3.0, u) + 0.05 * smooth(0.7, 1.2, Math.abs(v))) * (1 - smooth(1.3, 1.9, v)) * (1 - smooth(-1.2, -1.7, v)), { round: 0.12, bend: (u, v) => 0.2 * Math.sin(clamp(u / 3) * 3.14) - 0.26 * smooth(-0.4, -2.2, v) * smooth(2.2, 3, u) + 0.05 * v });
  const thy = (X, y, z) => { const x = Math.abs(X), p = 0.36 * smooth(150.2, 151.95, y) * (1 - smooth(0, 1.5, x)), zz = z - p; let d = lam(x, y, zz); if (d > 0.6) return d; const u = x * uv[0] + (zz - 4.22) * uv[2], v = y - 151.2, l = (u - (2.05 + 0.36 * v)) / 1.06; return d - 0.085 * Math.exp(-l * l * 70) * smooth(-1.25, -0.9, v) * (1 - smooth(1.0, 1.35, v)) - 0.02 * noise(x * 2.2, y * 2.2, z * 2.2); };
  ctx.add('larynx', soften(taubin(sculpt(thy, { bounds: [-2.4, 148.6, 1, 2.4, 154.1, 5], cell: 0.09, lip: 1.9, ao: { r: 0.7, k: 0.5 }, cavity: 0.15, color: (x, y, z) => { return mixC([0.93, 0.94, 0.9], [1, 1, 1], smooth(0.25, 1.4, fbm(x * 1.1, y * 1.1, z * 1.1, 3) + 0.55)).map(v => Math.min(1, v)); } }), 16), 4, 0.9), { ...cart, part: 'Щитовидный хрящ', partLat: 'Cartilago thyroidea', pin: [0.75, 151.4, 4.2] });
  // перстневидный хрящ: низкая дуга спереди, высокая пластинка сзади
  const cz = 2.72, cr = (x, y, z) => { const dx = x / 1.02, dz = (z - cz), q = Math.hypot(dx, dz), a = Math.atan2(Math.abs(dx), dz) * 57.3, B = smooth(62, 142, a), t = mix(149.66, 151.05, B) - 0.12 * smooth(168, 180, a), b = 149.08 - 0.12 * smooth(50, 90, a) * smooth(140, 100, a), th = mix(0.17, 0.2, B), R = 1.02 + 0.03 * B; let d = smax(Math.abs(q - R) - th, Math.abs(y - (t + b) / 2) - (t - b) / 2, 0.16); if (d < 0.5) d -= 0.05 * Math.exp(-((x / 0.09) ** 2)) * smooth(150, 170, a) + 0.07 * Math.exp(-(((a - 104) / 9) ** 2) - (((y - 149.55) / 0.2) ** 2)); return d; };
  ctx.add('larynx', sculpt(cr, { bounds: [-1.4, 148.8, 1.3, 1.4, 151.4, 4.1], cell: 0.074, lip: 1.9, ao: { r: 0.6, k: 0.5 } }), { ...cart, color: '#C9D7DA', part: 'Перстневидный хрящ', partLat: 'Cartilago cricoidea', pin: [0.35, 149.4, 3.88] });
  const ary = (X, y, z) => { const x = Math.abs(X); let d = smin(capsule([0.56, 151.28, 1.86], [0.42, 151.95, 1.8], 0.3, 0.15)(x, y, z), capsule([0.52, 151.22, 2.0], [0.2, 151.24, 2.7], 0.17, 0.07)(x, y, z), 0.2); d = smin(d, capsule([0.6, 151.25, 1.85], [1.0, 151.2, 1.72], 0.2, 0.13)(x, y, z), 0.2); return smin(d, capsule([0.4, 152.0, 1.76], [0.26, 152.32, 1.7], 0.13, 0.08)(x, y, z), 0.06); };
  ctx.add('larynx', sculpt(ary, { bounds: [-1.2, 150.9, 1.4, 1.2, 152.5, 2.9], cell: 0.06, ao: { r: 0.4, k: 0.4 } }), { ...cart, color: '#DCE2DE', part: 'Черпаловидные хрящи', partLat: 'Cartilagines arytenoideae', pin: [0.5, 151.5, 2.12] });
  // надгортанник: лепесток на стебельке, края завёрнуты назад, кончик отогнут вперёд
  const ep = (u, v) => { const x = (u * 2 - 1), w = mix(0.17, 1.04, smooth(0.02, 0.66, v)) * Math.sqrt(Math.max(0.004, 1 - Math.pow(Math.max(0, (v - 0.5) / 0.5), 4.2))) * (1 - 0.05 * Math.exp(-(((v - 1) / 0.05) ** 2))), c = [0, mix(151.55, 154.95, v), 3.92 - 1.35 * v + 0.62 * v * v + 0.28 * smooth(0.7, 1, v)]; return [x * w, c[1] - 0.12 * x * x * v * smooth(1, 0.7, v), c[2] - 0.42 * x * x * w * (1 - 0.7 * smooth(0.6, 1, v)) + 0.06 * Math.cos(x * 5) * smooth(0.1, 0.5, v) * smooth(0.98, 0.75, v)]; };
  ctx.add('larynx', sheet(ep, 22, 28, (u, v) => mix(0.3, 0.17, smooth(0, 0.35, v)), { color: (u, v) => { const k = smooth(0.95, 0.3, Math.abs(2 * u - 1)) * 0.6; return mixC([0.86, 0.62, 0.56], [0.95, 0.87, 0.74], k); } }), { mat: 'mucosa', color: '#F2D0BE', tex: 'organ', ts: 0.8, tb: 0.08, ta: 0.25, explode: ex, part: 'Надгортанник', partLat: 'Epiglottis', pin: ep(0.62, 0.86) });
  // голосовые и преддверные складки, эластический конус, черпалонадгортанные складки
  const vf = [], ff = [], cn = [], ae = [];
  for (const s of [1, -1]) {
    const free = t => [s * (0.05 + 0.2 * Math.pow(t, 0.9)), 151.14 + 0.06 * t, mix(3.92, 2.62, t)], cric = t => { const a = mix(0.12, 2.15, t); return [s * 0.86 * Math.sin(a), 149.8 + 0.35 * smooth(0.5, 1, t), cz + 0.84 * Math.cos(a)]; };
    vf.push(strip(Array.from({ length: 19 }, (_, i) => add(free(i / 18), [s * 0.07, -0.03, 0])), () => [s * -0.75, 0.66, 0], 0.15, 0.085, { radial: 10, cap: 0.1 }));
    cn.push(sheet((u, v) => { const t = u, a = add(free(t), [s * 0.1, -0.06, 0]), b = cric(t), q = lerp3(a, b, v), k = Math.sin(v * 3.14) * 0.1; return [q[0] + s * k, q[1], q[2]]; }, 16, 10, 0.09, { color: (u, v) => mixC([0.95, 0.82, 0.76], [0.85, 0.55, 0.5], smooth(0, 0.5, v)) }));
    ff.push(sheet((u, v) => { const a = [s * mix(0.16, 0.42, u), 151.62 + 0.1 * u - 0.05 * Math.sin(u * 3.14), mix(3.82, 2.2, u)], b = [s * mix(0.42, 0.62, u), 151.86 + 0.14 * u, mix(3.72, 2.2, u)], q = lerp3(a, b, v); return [q[0], q[1] + 0.05 * Math.sin(v * 3.14), q[2]]; }, 14, 8, 0.2, {}));
    ae.push(sheet((u, v) => { const e = ep(s > 0 ? 0.95 : 0.05, mix(0.1, 0.66, v)), a = lerp3([s * 0.55, 151.75, 2.0], [s * 0.36, 152.42, 1.66], v), q = lerp3(e, a, u), w = Math.sin(u * 3.14); return [q[0] + s * 0.2 * w * (0.4 + 0.6 * v), q[1] - 0.22 * w * v, q[2]]; }, 18, 14, (u, v) => 0.09 + 0.08 * smooth(0.8, 1, v), {}));
  }
  ctx.add('larynx', merge(vf), { mat: 'ligament', color: '#F4EBDD', tex: 'organ', uv: false, cc: 0.7, rough: 0.22, explode: ex, part: 'Голосовые складки', partLat: 'Plicae vocales', pin: [0.16, 151.24, 3.2] });
  ctx.add('larynx', merge(cn), { ...muc, color: '#DDA79B', part: 'Эластический конус', partLat: 'Conus elasticus' }); ctx.add('larynx', merge(ff), { ...muc, part: 'Складки преддверия', partLat: 'Plicae vestibulares' }); ctx.add('larynx', merge(ae), { ...muc, part: 'Черпалонадгортанные складки', partLat: 'Plicae aryepiglotticae' });
  // мембраны и перстнещитовидная мышца
  const lx = u => { const p = add([0, 0, 4.22], mul(uv, u)); return p; }, arc = u => { const a = u * 1.74; return [1.95 * Math.sin(a) * 0.98, 153.55 + 0.25 * Math.abs(u), 1.95 + 1.6 * Math.cos(a)]; };
  const thm = sheet((u, v) => { const q = u * 2 - 1, k = Math.abs(q), l = lx(k * 2.75), a = [Math.sign(q) * l[0], 152.0 + 0.5 * smooth(0, 0.3, k), l[2] + 0.36 * (1 - smooth(0, 0.5, k))]; return lerp3(a, arc(q), v); }, 36, 8, 0.05, {});
  ctx.add('larynx', thm, { mat: 'ligament', color: '#DCCFB4', opacity: 0.62, tex: 'fiber', uv: true, explode: ex, part: 'Щитоподъязычная мембрана', partLat: 'Membrana thyrohyoidea', pin: [0.6, 153.0, 3.95] });
  ctx.add('larynx', sheet((u, v) => { const a = (u * 2 - 1) * 0.5, z0 = cz + 1.16 * Math.cos(a * 0.9), p = [1.1 * Math.sin(a), 149.6, z0], q = [0.75 * Math.sin(a) * 1.2, 150.24, 4.22 - 0.35 * Math.abs(a)]; return lerp3(p, q, v); }, 12, 8, 0.09, { uv: [1, 0.7] }), { mat: 'ligament', color: '#E3D3A8', explode: ex, part: 'Перстнещитовидная связка', partLat: 'Ligamentum cricothyroideum', pin: [0, 149.95, 4.12] });
  const ct = []; for (const s of [1, -1]) ct.push(sheet((u, v) => { const a = mix(0.42, 1.15, u), p = [s * 1.2 * Math.sin(a), 149.42 - 0.12 * u, cz + 1.2 * Math.cos(a)], l = lx(mix(1.0, 2.45, u)), q = [s * (l[0] + 0.12), 150.2 + 0.05 * u, l[2] + 0.08]; const m = lerp3(p, q, s > 0 ? v : 1 - v); m[0] += s * 0.1 * Math.sin(v * 3.14); m[2] += 0.06 * Math.sin(v * 3.14); return m; }, 12, 10, 0.2, { uv: [0.9, 1.1], color: (u, v) => mixC([1, 1, 1], [1, 0.95, 0.9], smooth(0.3, 0, Math.min(v, 1 - v))) }));
  ctx.add('larynx', merge(ct), { mat: 'muscle', explode: ex, part: 'Перстнещитовидная мышца', partLat: 'Musculus cricothyroideus', pin: [1.12, 149.9, 3.5] });
}

// ───────────────────────── полость носа ─────────────────────────
async function buildNose(ctx) {
  await ctx.step('Полость носа'); const ex = [0, 4, 16];
  const roof = table([[2.9, 161.9], [3.6, 162.3], [4.6, 162.7], [5.6, 163.4], [6.6, 164.0], [7.6, 164.1], [8.4, 163.5], [9.2, 162.4], [10.0, 161.2]]), floor = table([[2.9, 160.0], [6, 159.95], [8.4, 160.0], [9.2, 159.85], [10, 159.6]]);
  const xw = (y, z) => { const h = clamp((y - floor(z)) / (roof(z) - floor(z))); return mix(mix(1.52, 1.3, smooth(0, 0.45, h)), 0.38, smooth(0.45, 0.95, h)) * mix(1, 0.62, smooth(7.6, 9.6, z)) * mix(0.84, 1, smooth(2.9, 4, z)); };
  // слизистая оболочка стенок: полупрозрачная, чтобы были видны раковины
  const pit = ellipsoid([0.62, 159.75, 9.5], [0.62, 0.8, 0.95]); // преддверие носа — ноздря кожи: слизистая до неё не доходит и снаружи не видна
  const cav = (x, y, z) => { const ax = Math.abs(x); let d = smax(smax((ax - xw(y, z)) * 0.9, floor(z) - y, 0.35), (y - roof(z)) * 0.8, 0.35); d = smax(smax(d, 2.95 - z, 0.12), z - 9.95, 0.3); if (z > 7.6 && y < 161.6) d = smax(d, 0.16 - pit(ax, y, z), 0.25); return smax(d, 0.42 - cranialCavity(x, y, z), 0.15); };
  ctx.add('nasal-cavity', hollow(sculpt((x, y, z) => cav(x, y, z) - 0.06, { bounds: [-1.8, 159.3, 2.7, 1.8, 164.5, 10.2], cell: 0.19, lip: 2, ao: { r: 0.8, k: 0.35 } }), 0.09), { mat: 'mucosa', color: '#E08E86', opacity: 0.2, tb: 0.1, explode: ex, order: 8, part: 'Слизистая оболочка стенок', partLat: 'Tunica mucosa nasi', pin: [1.45, 160.6, 6.4] });
  // перегородка: четырёхугольный хрящ спереди, сошник и перпендикулярная пластинка сзади
  const top = z => Math.min(roof(z), 200) - 0.04, sp = (u, v) => { const z = mix(3.05, 9.85, u) - 0.5 * (1 - u) * v * 0.2, y = mix(floor(z) + 0.02, top(z), v); return [0.07 * Math.sin(z * 0.9) * Math.sin(v * 3.1), y, z]; };
  ctx.add('nasal-cavity', sheet(sp, 34, 20, (u, v) => 0.2 + 0.08 * smooth(0.25, 0, v), { taper: 14, color: (u, v) => mixC([0.95, 0.72, 0.68], [0.92, 0.88, 0.86], smooth(0.52, 0.62, u + 0.16 * (v - 0.5)) * 0.8) }), { mat: 'mucosa', color: '#E7A79C', tex: 'pial', ts: 0.5, ta: 0.5, tb: 0.12, explode: ex, part: 'Перегородка носа', partLat: 'Septum nasi', pin: [0.12, 161.6, 7.4] });
  // раковины: завиток в поперечном сечении, вытянутый спереди назад
  const con = [['Нижняя носовая раковина', 'Concha nasalis inferior', 3.5, 8.3, z => 160.98 - 0.02 * (z - 6), 0.92, 0.78, 0.3], ['Средняя носовая раковина', 'Concha nasalis media', 3.7, 7.2, z => 162.0 + 0.1 * (z - 5), 0.72, 0.72, 0.22], ['Верхняя носовая раковина', 'Concha nasalis superior', 3.7, 5.5, z => 162.42 + 0.22 * (z - 4.2), 0.4, 0.42, 0.14]];
  for (const [ru, la, z0, z1, yy, wd, ht, th] of con) {
    const gs = []; for (const s of [1, -1]) gs.push(sheet((u, v) => {
      const vv = s > 0 ? v : 1 - v, z = mix(z0, z1, vv), e = Math.pow(Math.sin(Math.PI * Math.pow(mix(0.012, 0.985, vv), 0.86)), 0.62), y = yy(z), w = xw(y, z), cy = 0.05 * noise(z * 1.6, u * 2, th * 9);
      const q = u < 0.4 ? [w - wd * e * Math.sin(u / 0.4 * 1.57), y + 0.16 * Math.sin(u / 0.4 * 3.14) * e] : (() => { const a = (u - 0.4) / 0.6 * 3.9, r = ht * 0.5 * e * (1 - 0.3 * (u - 0.4) / 0.6); return [w - wd * e + r * 0.8 * (1 - Math.cos(a)) * 0.85 - 0.03, y - r * Math.sin(Math.min(a, 1.57)) - r * (a > 1.57 ? 1 - Math.sin(a) : 0) * 0.8]; })();
      return [s * Math.max(0.16, q[0] + cy), q[1] + cy, z];
    }, 22, 20, (u, v) => th * (0.55 + 0.75 * smooth(0.15, 0.55, u) * (1 - 0.4 * smooth(0.7, 1, u))) * Math.min(1, 0.25 + 1.3 * Math.sin(Math.PI * v)), { color: (u, v) => { const k = 0.9 + 0.1 * noise(u * 6, v * 9, th * 20); return [k, k * mix(0.84, 0.95, u), k * mix(0.84, 0.95, u)]; } }));
    const mz = (z0 + z1) / 2; ctx.add('nasal-cavity', merge(gs), { mat: 'mucosa', color: '#D8736C', tex: 'pial', ts: 0.6, ta: 0.5, tb: 0.16, explode: ex, part: ru, partLat: la, pin: [xw(yy(mz), mz) - wd, yy(mz) - 0.1, mz] });
  }
  // хоаны — края задних отверстий
  const ch = []; for (const s of [1, -1]) { const c = [s * 0.72, 161.0, 3.0], p = Array.from({ length: 41 }, (_, i) => { const a = i / 40 * 6.2832; return [c[0] + 0.58 * Math.cos(a), c[1] + 0.92 * Math.sin(a) * (1 - 0.05 * Math.cos(2 * a)), c[2] + 0.05 * Math.sin(a)]; }); ch.push(strip(p, i => norm(sub(p[i], c)), 0.24, 0.055, { radial: 10, open: true })); }
  ctx.add('nasal-cavity', merge(ch), { mat: 'mucosa', color: '#D98A80', ts: 1.2, tb: 0.15, explode: ex, part: 'Хоаны', partLat: 'Choanae', pin: [0.72, 161.9, 2.95] });
}
// ═════════════════════════ разрез «Лёгкое и альвеолы» ═════════════════════════
const LX = -7.3, AX = 7.5, SEED_B = 52, ACI = 1.2;
// направления разноса: дерево остаётся целым, слои расходятся к зрителю, ацинус раскрывается вокруг дыхательной бронхиолы
const EXP = { 'lung.parenchyma': [-1.5, 0, -3], 'lung.fissure': [-1.5, 0, 0.5], 'lung.pleura': [-4, 0.5, -5.5], 'lung.bronchus-main': [1, 0.7, 2.4], 'lung.bronchus-lobar': [1, 0.7, 2.4], 'lung.bronchus-segm': [1, 0.7, 2.4], 'lung.bronchioles': [1, 0.7, 2.4], 'lung.cartilage': [1.4, 1.1, 4], 'lung.artery': [1.6, 1.4, 6], 'lung.vein': [2.2, -1.2, 8], 'lung.nodes': [2.6, 0.4, 9.5], 'lung.bronchiole-term': [-0.6, 2, 1], 'lung.bronchiole-resp': [0, 0.8, 1], 'lung.smooth-muscle': [-1.4, 2.6, 4], 'lung.alveolar-duct': [2.4, 0.4, 2.6], 'lung.capillaries': [-1.2, -1, 3.6] };                                       // центры лёгкого и ацинуса
// якоря подписей: точки, видимые со стартового ракурса (сняты пикингом)
const PIN = { 'lung.parenchyma': [-10.92, 1.81, -0.06], 'lung.fissure': [-10.56, -1.27, -0.04], 'lung.bronchus-main': [-3.09, 2.33, 0.7], 'lung.bronchus-lobar': [-5.47, -2.26, 0.61], 'lung.bronchus-segm': [-7.25, 2.98, 0.57], 'lung.bronchioles': [-10.46, -2.91, 0.42], 'lung.cartilage': [-5.01, -0.08, 0.68], 'lung.artery': [-3.27, 0.76, 1.41], 'lung.vein': [-3.34, -0.36, 1.35], 'lung.bronchiole-term': [3.85, 5.46, 0.89], 'lung.bronchiole-resp': [7.82, 2.05, 0.39], 'lung.alveolar-duct': [10.26, 0.29, 0.31], 'lung.capillaries': [5.06, -1.79, 1.53], 'Гроздь альвеол': [5.73, -1.5, 1.6], 'Вскрытые альвеолы и поры Кона': [12.04, 2.18, -0.47], 'Эритроциты': [10.04, -5.49, 1.17], 'Базальная мембрана': [8.1, -3, 1.1], 'Альвеолоцит I типа': [8.28, -5.08, 1.08], 'Сурфактант': [8.72, -4.66, 0.03], 'Альвеолярный макрофаг': [9.36, -4.31, 0.21] };
/** Поверхность, заданная сеткой точек (замкнутая по i, полюс при j=0); inward — внутренняя сторона. */
function gridMesh(P, C, nu, nv, flip, uvS = 1) {
  const W = nu + 1, pos = new Float32Array(P.length * 3), col = new Float32Array(P.length * 3), uv = new Float32Array(P.length * 2), I = []; P.forEach((p, i) => { pos.set(p, i * 3); col.set(C ? C[i] : [1, 1, 1], i * 3); uv[i * 2] = (i % W) / nu * uvS; uv[i * 2 + 1] = ((i / W) | 0) / nv * uvS; });
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * W + i, b = a + 1, c = a + W, d = c + 1; if (flip) I.push(a, d, b, a, c, d); else I.push(a, b, d, a, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(I); g.computeVertexNormals(); const N = g.attributes.normal.array; for (let j = 0; j <= nv; j++) { const a = j * W, b = a + nu; if (dist(P[a], P[b]) < 1e-5) for (let c = 0; c < 3; c++) N[a * 3 + c] = N[b * 3 + c] = N[a * 3 + c] + N[b * 3 + c]; } for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]); if (l > 1.01) { N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } } for (let i = 0; i < N.length; i += 3) if (N[i] ** 2 + N[i + 1] ** 2 + N[i + 2] ** 2 < 0.25) { const q = i + 3 * W < N.length ? i + 3 * W : i - 3 * W; N[i] = N[q]; N[i + 1] = N[q + 1]; N[i + 2] = N[q + 2] || 1; } return g;
}
/** Слой стенки чаши (альвеолы): сферическая оболочка r0..r1, полярный угол f0 (край среза, ≈90°)…f1 (дно), азимут a0…a1. */
function bowl(c, r0, r1, f0, f1, a0, a1, nu, nv, col, o = {}) {
  const R0 = typeof r0 === 'function' ? r0 : () => r0, R1 = typeof r1 === 'function' ? r1 : () => r1, D = Math.PI / 180, pt = (a, f, r) => [c[0] + r * Math.sin(f) * Math.cos(a), c[1] + r * Math.sin(f) * Math.sin(a), c[2] + r * Math.cos(f)], out = [], cf = typeof col === 'function' ? col : () => col;
  const patch = (fn, n, m, flip) => { const P = [], C = []; for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const [p, q] = fn(i / n, j / m); P.push(p); C.push(q); } out.push(gridMesh(P, C, n, m, flip)); };
  const A = u => mix(a0, a1, u) * D, Fv = v => mix(f0, f1, v) * D;
  patch((u, v) => { const a = A(u), f = Fv(v); return [pt(a, f, R0(a, f)), cf(a, f, 0)]; }, nu, nv, false); if (!o.noOuter) patch((u, v) => { const a = A(u), f = Fv(v); return [pt(a, f, R1(a, f)), cf(a, f, 1)]; }, nu, nv, true);
  patch((u, v) => { const a = A(u), f = Fv(0), w = v * 2 - 1, r = mix(R0(a, f), R1(a, f), v), q = pt(a, f, r); q[2] += (o.crown ?? 0.02) * (1 - w ** 4); return [q, cf(a, f, v)]; }, nu, o.nr ?? 4, true);
  if (a1 - a0 < 359) for (const e of [0, 1]) patch((u, v) => { const a = A(e), f = Fv(u), r = mix(R0(a, f), R1(a, f), v); return [pt(a, f, r), cf(a, f, v)]; }, Math.min(8, nv), 3, e === 0);
  return merge(out);
}
const paint = (g, c) => { const N = g.attributes.position.count, a = new Float32Array(N * 3); for (let i = 0; i < N; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
/** Эритроцит — двояковогнутый диск. */
function rbc(R, p, n, col) { const pr = []; for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI, x = Math.sin(a); pr.push(new THREE.Vector2(Math.max(1e-3, x) * R, -Math.cos(a) * R * (0.13 + 0.2 * x * x))); } const g = new THREE.LatheGeometry(pr, 20); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...norm(n)))); g.translate(...p); const N = g.attributes.position.count, c = new Float32Array(N * 3); for (let i = 0; i < N; i++) c.set(col || [1, 1, 1], i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }

/** Быстрое расстояние до набора ломаных с радиусами: [[путь, r], …]. */
function polyField(list) { const A = []; for (const [p, r] of list) for (let i = 0; i < p.length - 1; i++) { const d = sub(p[i + 1], p[i]); A.push(...p[i], ...d, dot(d, d) || 1e-9, r); } const F = new Float64Array(A), n = F.length; return (x, y, z) => { let b = 1e3; for (let i = 0; i < n; i += 8) { const px = x - F[i], py = y - F[i + 1], pz = z - F[i + 2], dx = F[i + 3], dy = F[i + 4], dz = F[i + 5]; let h = (px * dx + py * dy + pz * dz) / F[i + 6]; h = h < 0 ? 0 : h > 1 ? 1 : h; const ex = px - dx * h, ey = py - dy * h, ez = pz - dz * h, d = Math.sqrt(ex * ex + ey * ey + ez * ez) - F[i + 7]; if (d < b) b = d; } return b; }; }
/** Открытый срез сосуда: кольцо стенки и тёмный просвет; n — наружу. */
function cutEnd(p, n, r) { const pr = [[1, -0.35], [1, -0.05], [0.94, 0.02], [0.84, 0.03], [0.74, -0.01], [0.68, -0.2], [0.5, -0.5], [0, -0.6]].map(([a, b]) => new THREE.Vector2(Math.max(1e-3, a) * r, -b * r)).reverse(), g = new THREE.LatheGeometry(pr, 16); const N = g.attributes.position.count, c = new Float32Array(N * 3); for (let i = 0; i < N; i++) { const v = [0.12, 0.2, 0.45, 0.8, 1, 1, 1, 1][i % 8]; c.set([v, v, v], i * 3); } g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...norm(n)))); g.translate(...p); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }
/** Лёгкое разреза: локальные координаты u = x − LX (медиально — +), срез z = 0, остаётся задняя половина. */
function sectionLung() {
  const lut = rows => { const f = table(rows), T = new Float64Array(402); for (let i = 0; i < 402; i++) T[i] = f(-9 + i * 0.045); return y => { const q = clamp((y + 9) / 0.045, 0, 400), i = q | 0; return T[i] + (T[i + 1] - T[i]) * (q - i); }; };
  const XL = lut([[8.7, 0.7], [7.8, -1.0], [6.4, -2.35], [4.4, -3.55], [2.2, -4.45], [0, -5.0], [-3, -5.45], [-6, -5.75], [-8.6, -5.95]]), XM = lut([[8.7, 1.9], [7.8, 2.75], [6, 3.35], [4, 3.6], [2.4, 3.45], [0.6, 2.95], [-1.4, 2.6], [-3.2, 2.75], [-5, 3.3], [-7, 3.95]]), ZB = lut([[8.7, 1.0], [7.4, 2.0], [5, 3.0], [2, 3.7], [-2, 4.15], [-6, 4.3], [-8.6, 4.2]]);
  const D = (x, y, z) => {
    const u = x - LX, l = XL(y), m = XM(y), a = (m - l) / 2, c = (m + l) / 2, b = ZB(y), e = Math.sqrt((u - c) ** 2 / (a * a) + z * z / (b * b)), r = Math.sqrt((u - c) ** 2 + z * z); let d = e < 1e-4 ? -Math.min(a, b) : (e - 1) * r / e * 0.97;
    d = smax(d, y - 8.45, 1.9); if (y < -1) { const q = Math.max(0, 1 - ((u + 0.9) / 5.7) ** 2 - ((z + 0.2) / 4.7) ** 2); d = smax(d, (-8.75 + 0.15 * (u + 5.6) + 3.0 * q ** 0.8 - y) * 0.8, 0.8); } return d;
  };
  const ob = (x, y, z) => { const u = x - LX; return (y - (-2.75 - 0.5 * (u + 0.6) - 1.05 * z + 0.16 * Math.sin(u * 1.1))) * 0.65; }, hz = (x, y, z) => { const u = x - LX; return y - (1.05 - 0.07 * u + 0.05 * z + 0.1 * Math.sin(u * 1.3 + 0.6)); };
  return { D, ob, hz };
}

export async function buildDetail(ctx0, name) {
  // ацинус показан в 1.2 раза крупнее исходных координат (вокруг [AX, 0, 0]): вровень с лёгким по высоте
  let zoom = 1; const Z = p => [AX + (p[0] - AX) * zoom, p[1] * zoom, p[2] * zoom], grown = g => { if (zoom === 1) return g; const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 3) { p[i] = AX + (p[i] - AX) * zoom; p[i + 1] *= zoom; p[i + 2] *= zoom; } const m = g.morphAttributes.position?.[0]?.array; if (m) for (let i = 0; i < m.length; i++) m[i] *= zoom; return g; };
  const ctx = { ...ctx0, zoom: k => { zoom = k; }, flow: f => ctx0.flow({ ...f, pts: f.pts.map(Z), size: f.size * zoom, spread: f.spread * zoom, speed: f.speed * zoom }), add: (id, g, o) => { const pin = PIN[o.part || id] || o.pin; ctx0.add(id, grown(g), { ...o, ...(EXP[id] && { explode: EXP[id] }), ...(pin && { pin: Z(pin) }), ...(o.anim?.pivot && { anim: { ...o.anim, pivot: Z(o.anim.pivot) } }) }); } };
  await ctx.step('Лёгкое: доли'); const S = sectionLung(), { D, ob, hz } = S, X = LX, P3 = (u, y, z) => [X + u, y, z], white = [1, 1, 1];
  // ── скелет бронхов: главный → долевые → заполняющее территорию долей дерево
  const main = [P3(5.5, 2.55, 0.35), P3(4.4, 1.95, 0.25), P3(3.3, 1.2, 0.2)], bi = [P3(3.5, 1.35, 0.2), P3(2.75, 0.45, 0.2), P3(2.2, -0.75, 0.2)], rul = [P3(3.9, 1.62, 0.2), P3(2.8, 2.15, 0.28), P3(1.75, 2.85, 0.3)], rml = [P3(2.35, -0.4, 0.2), P3(1.4, -0.8, 0.4), P3(0.55, -1.0, 0.45)], rll = [P3(2.25, -0.65, 0.2), P3(1.75, -2.2, 0.2), P3(0.7, -3.45, 0.22)];
  const R = rng(20), lobe = (x, y, z) => (ob(x, y, z) < 0 ? 'i' : hz(x, y, z) < 0 ? 'm' : 's'), pts = { s: [], m: [], i: [] }, want = { s: 480, m: 170, i: 330 };
  for (let k = 0; k < 40000 && (pts.s.length < want.s || pts.m.length < want.m || pts.i.length < want.i); k++) { const x = X + mix(-6, 4, R()), y = mix(-8.6, 8.6, R()), d = D(x, y, 0), l = lobe(x, y, 0); if (d > -0.24 || pts[l].length >= want[l] || Math.abs(ob(x, y, 0)) < 0.18 || (l !== 'i' && Math.abs(hz(x, y, 0)) < 0.2)) continue; pts[l].push([x, y, 0.12 + Math.min(0.75, -d * 0.45) * R()]); }
  const fix = p => { let [x, y, z] = p; for (let i = 0; i < 5; i++) { const d = D(x, y, 0) + 0.2; if (d < 0) break; const e = 0.05, gx = D(x + e, y, 0) - D(x - e, y, 0), gy = D(x, y + e, 0) - D(x, y - e, 0), l = Math.hypot(gx, gy) || 1; x -= gx / l * d; y -= gy / l * d; } return [x, y, Math.min(z, 0.1 - 0.55 * (D(x, y, 0) + 0.2))]; }, lob = { s: [rul, 0.42], m: [rml, 0.3], i: [rll, 0.4] }, trees = {}; for (const l in lob) { const [p, r] = lob[l]; trees[l] = growTree(pts[l], p[2], norm(sub(p[2], p[1])), { r: r * 0.95, exp: 0.41, frac: 0.4, max: 7, min: 1.6, keep: 1, R, rmin: 0.042, bend: 0.22, tip: 1, lim: 0.3, fix }); }
  const sw = (p, r, o) => sweep(p, r, { seg: 12, far: 0.8, ...o }), bigU = (fs, k) => (x, y, z) => { let d = 9; for (const f of fs) d = smin(d, f(x, y, z), k); return d; };
  const fMain = sw(main, [0.66, 0.62, 0.58]), fLob = [sw(bi, [0.54, 0.5, 0.42]), sw(rul, [0.46, 0.44, 0.42]), sw(rml, [0.34, 0.31, 0.3]), sw(rll, [0.44, 0.42, 0.4])], seg = [], tubesB = [];
  for (const l in trees) for (const t of trees[l]) (t.lev < 2 ? seg : tubesB).push(t); const fSeg = seg.map(t => sw(t.ctl, [t.r0, (t.r0 + t.r1) / 2, t.r1], { seg: 8 }));
  const bronchi = bigU([fMain, ...fLob, ...fSeg], 0.16), trunk = bigU([fMain, ...fLob], 0.16), lumen = sw([P3(6.0, 2.85, 0.4), ...main.slice(0, 2), P3(3.6, 1.42, 0.2)], [0.47, 0.47, 0.44, 0.3]);
  // ── паренхима: задняя половина, губчатый срез, неглубокие междолевые щели
  const ZC = 0, GP = 0.038;
  const pit0 = (x, y) => { const [a, b] = worley(x * 2.3, y * 2.3, 0.4), [c, e] = worley(x * 5.6, y * 5.6, 7.4); return 0.11 * smooth(0.06, 0.4, b - a) + 0.05 * smooth(0.05, 0.4, e - c); };
  const pw = 212, ph = 352, pm = new Float32Array(pw * ph); for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) pm[j * pw + i] = pit0(X - 6.2 + i * 0.05, -8.8 + j * 0.05); // карта ямок губчатого среза
  const pit = (x, y) => { const u = clamp((x - X + 6.2) * 20, 0, pw - 1.01), v = clamp((y + 8.8) * 20, 0, ph - 1.01), i = u | 0, j = v | 0, f = u - i, g = v - j, q = j * pw + i; return (pm[q] * (1 - f) + pm[q + 1] * f) * (1 - g) + (pm[q + pw] * (1 - f) + pm[q + pw + 1] * f) * g; };
  const par = (x, y, z) => {
    const o = D(x, y, z); if (o > 1.2) return o; let c = z - ZC; if (c > 1.2) return Math.max(o, c); if (Math.abs(c) < 0.5 && o < 0.1) c += pit(x, y) * smooth(0.02, 0.2, -o) * smooth(0.05, 0.22, Math.min(Math.abs(ob(x, y, z)), ob(x, y, z) > 0 ? Math.abs(hz(x, y, z)) : 9)); let d = smax(o, c, 0.05);
    if (d > -0.55 && d < 0.6) { const s = -0.42 - d, a = Math.abs(ob(x, y, z)), h = ob(x, y, z) > -GP ? Math.abs(hz(x, y, z)) : 9; d = smax(d, -Math.max(Math.min(a, h) - GP, s), 0.1); }
    if (z > -1.1 && d < 0.6 && x > X + 0.2 && y < 3.6 && y > -4.4) d = smax(d, 0.06 - trunk(x, y, z), 0.12); return d;
  };
  const tint = { s: hex('#E9A5A0'), m: hex('#F2BDAE'), i: hex('#DC8F8C') }, pale = hex('#FADFD3'), deep = hex('#B4505A');
  const isCut = (x, y, z) => z > -0.36 && D(x, y, z) < -0.03 - 0.2 * Math.max(0, -z);
  const pg = soften(sculpt(par, { bounds: [X - 6.1, -8.7, -4.4, X + 4.2, 8.7, 0.06], cell: 0.108, lip: 1.8, ao: { r: 0.5, k: 0.42 }, color: (x, y, z, nx, ny, nz) => {
    let c = tint[lobe(x, y, z)]; if (isCut(x, y, z)) { const [a, b] = worley(x * 0.85 + 0.2 * noise(x, y, 3), y * 0.85, 2.7), sp = smooth(0.09, 0.02, b - a), v = smooth(0, 0.17, -(z - ZC)); c = mixC(mixC(mixC(c, pale, 0.42), deep, v * 0.62), pale, sp * 0.75); }
    else { const m = smooth(0, 0.6, fbm(x * 0.7, y * 0.6, z * 0.7, 3) + 0.2); c = [c[0] * mix(0.94, 0.8, m), c[1] * mix(0.9, 0.66, m), c[2] * mix(0.9, 0.7, m)]; } return c; } }), 5);
  const pp = split(pg, (x, y, z) => (isCut(x, y, z) ? 'cut' : 'out')); await ctx.step('Лёгкое: паренхима');
  ctx.add('lung.parenchyma', pp.cut, { mat: 'lung', color: '#ffffff', tex: 'fat', ts: 0.75, ta: -0.75, tb: -0.6, cc: 0.15, rough: 0.55, cap: '#C77A78', pin: P3(-3.3, 3.2, 0.02) }); ctx.add('lung.parenchyma', pp.out, { mat: 'lung', color: '#ffffff', ts: 0.24, ta: 0.45, tb: 0.18, cap: '#C77A78' });
  // междолевые щели — двойной листок плевры
  const fis = (F, ok) => { const z1 = 0.035, zs = []; for (let z = z1; z > -4.4; z -= 0.12) { let lo = null, hi = null; for (let i = 0; i <= 120; i++) { const x = X - 6 + i * 10.2 / 120, y = F(x, z); if (D(x, y, Math.min(z, 0)) < -0.03 && ok(x, y, z)) { lo ??= x; hi = x; } } if (lo == null || hi - lo < 0.5) break; zs.push([z, lo, hi]); } const n = zs.length - 1; return sheet((u, v) => { const f = v * n, i = Math.min(n - 1, Math.floor(f)), q = lerp3(zs[i], zs[i + 1], f - i), x = mix(q[1], q[2], u); return [x, F(x, q[0]), q[0]]; }, 40, 22, 0.07, { taper: 30 }); };
  const yOb = (x, z) => { const u = x - X; return -2.75 - 0.5 * (u + 0.6) - 1.05 * z + 0.16 * Math.sin(u * 1.1); }, yHz = (x, z) => { const u = x - X; return 1.05 - 0.07 * u + 0.05 * z + 0.1 * Math.sin(u * 1.3 + 0.6); };
  ctx.add('lung.fissure', merge([fis(yOb, () => true), fis(yHz, (x, y, z) => ob(x, y, z) > 0.03)]), { mat: 'membrane', color: '#EBC6BE', opacity: 1, rough: 0.35, cc: 0.3, pin: [X - 4.2, yHz(X - 4.2, 0), 0.05] });
  // плевра: плёнка по наружной поверхности и блестящая кромка по срезу
  { const c = [X - 0.9, -0.6, 0.0], rim = Array.from({ length: 181 }, (_, i) => { const a = i / 180 * 6.28318, d = [Math.cos(a), Math.sin(a), 0]; let t0 = 0.5, t1 = 11; for (let k = 0; k < 20; k++) { const t = (t0 + t1) / 2; D(c[0] + d[0] * t, c[1] + d[1] * t, 0) < 0.012 ? (t0 = t) : (t1 = t); } return add(c, mul(d, t0)); });
    const film = split(soften(sculpt((x, y, z) => smax(D(x, y, z) - 0.05, z - 0.03, 0.02), { bounds: [X - 6.1, -8.7, -4.4, X + 4.2, 8.7, 0.1], cell: 0.24, lip: 2, ao: false }), 6), (x, y, z) => (z > -0.03 ? null : 'f')).f;
    ctx.add('lung.pleura', film, { mat: 'membrane', color: '#DCE8F2', opacity: 0.16, order: 12, pin: rim[98] }); ctx.add('lung.pleura', strip(rim, i => norm(sub(rim[i], c)), 0.05, 0.03, { radial: 7, open: true }), { mat: 'membrane', color: '#E3B4AE', opacity: 1, tex: null, rough: 0.22, cc: 0.7 }); }

  // ── бронхи
  await ctx.step('Бронхиальное дерево'); const cB = [hex('#EFD6C8'), hex('#E6B9A8')], bcol = lev => mixC(cB[0], cB[1], clamp(lev / 6));
  const wall = (x, y, z) => { const d = bronchi(x, y, z); return d > 0.4 || x < X + 3.4 ? d : smax(smax(d, -lumen(x, y, z), 0.05), dot(sub([x, y, z], main[0]), norm(sub(main[0], main[1]))) - 0.02, 0.05); };
  const pick = (x, y, z) => { let b = fMain(x, y, z) - 0.02, k = 'M'; for (const f of fLob) { const d = f(x, y, z); if (d < b) { b = d; k = 'L'; } } for (const f of fSeg) { const d = f(x, y, z) + 0.03; if (d < b) { b = d; k = 'S'; } } return k; };
  const bg = split(sculpt(wall, { bounds: [X - 3.6, -6.4, -0.6, X + 6.0, 6.4, 1.3], cell: 0.08, lip: 1.6, ao: { r: 0.35, k: 0.45 }, color: (x, y, z) => { const q = 0.95 + 0.05 * noise(x * 4, y * 4, z * 4), c = lumen(x, y, z) < 0.06 && x > X + 3.4 ? hex('#D9988A') : cB[0]; return [c[0] * q, c[1] * q, c[2] * q]; } }), pick);
  const air = { mat: 'airway', color: '#ffffff', tex: 'organ', ts: 0.8, ta: 0.25, tb: 0.12, cap: '#C88F80' }, tb = (t, col, r = 1) => tube(t.ctl, [t.r0 * r, (t.r0 * 0.6 + t.r1 * 0.4) * r, t.r1 * r], { seg: t.lev < 4 ? 8 : 6, radial: t.lev < 3 ? 9 : t.lev < 5 ? 7 : 5, wobble: 0.1, color: () => col });
  ctx.add('lung.bronchus-main', bg.M, { ...air, pin: P3(4.6, 2.2, 0.86) }); ctx.add('lung.bronchus-lobar', bg.L, { ...air, pin: P3(2.7, 0.45, 0.7) }); ctx.add('lung.bronchus-segm', merge([bg.S, ...tubesB.filter(t => t.lev === 2).map(t => tb(t, bcol(2)))]), { ...air, pin: add(seg[1].ctl[2], [0, 0, 0.22]) });
  const bro = tubesB.filter(t => t.lev > 2); ctx.add('lung.bronchioles', merge(bro.map(t => tb(t, bcol(t.lev)))), { ...air, pin: add(bro[8].ctl[2], [0, 0, 0.06]) });
  const pl = [cRings(main, t => mix(0.67, 0.6, t), 6, 0.04, 0.86, [0, 0, -1], { h: 0.14, b: 0.055, n: 20, arc: 128, seed: 31, fork: 0.15 })], pR = rng(8);
  for (const [p, a, b] of [[bi, 0.54, 0.42], [rul, 0.46, 0.42], [rml, 0.34, 0.3], [rll, 0.44, 0.4]]) { const q = spline(p, 26); pl.push(...plates(q, t => mix(a, b, t), pathLength(q), pR, { th: 0.09, step: a * 0.95, per: 3.6, nu: 7, nv: 6 })); }
  for (const t of [...seg, ...tubesB.filter(t => t.lev === 2)]) if (t.L > 0.5) { const q = spline(t.ctl, 16); pl.push(...plates(q, u => mix(t.r0, t.r1, u), pathLength(q), pR, { th: 0.06, step: t.r0 * 1.2 + 0.04, per: 3.2 - t.lev * 0.3, nu: 5, nv: 5, skip: 0.15 + t.lev * 0.08 })); }
  ctx.add('lung.cartilage', merge(pl), { mat: 'cartilage', color: '#C9DEE8', pin: P3(3.35, 1.05, 0.82) });

  // ── сосуды: артерии идут вместе с бронхами, вены — между сегментами
  await ctx.step('Сосуды лёгкого'); const art = [], artT = [], off = (d, r) => { const v = [-0.2, 0.86, 0.3], n = norm(sub(v, mul(d, dot(v, d)))); return mul(n, r); };
  for (const l in trees) { const E = []; trees[l].forEach((t, i) => { const w = t.r1 * 1.6 + 0.025, a = t.up < 0 ? off(t.d0, t.r0 * 1.62) : E[t.up], b = off(t.d1, w); E[i] = b; const q = { ...t, ctl: t.ctl.map((p, k) => add(p, lerp3(a, b, [0, 0.35, 0.7, 1][k]))), r0: t.r0 * 0.56, r1: t.r1 * (t.lev > 4 ? 0.3 : 0.56) }; if (t.lev < 2) art.push(q); else if (t.lev < 6) artT.push(q); }); lob[l].push(add(lob[l][0][2], off(trees[l][0].d0, trees[l][0].r0 * 1.62))); }
  const [sA, mA, iA] = ['s', 'm', 'i'].map(l => lob[l][2]), pa = [[[P3(5.3, 0.75, 1.05), P3(4.2, 0.72, 1.0), P3(3.1, 0.78, 0.92), P3(2.2, 0.62, 0.7)], [0.45, 0.42, 0.38, 0.34]], [[P3(3.2, 0.78, 0.92), P3(2.75, 1.5, 0.85), P3(2.35, 2.45, 0.72), sA], [0.3, 0.28, 0.26, 0.24]], [[P3(2.6, 0.72, 0.8), P3(1.75, 0.35, 0.62), P3(1.45, -0.6, 0.62), P3(1.2, -1.9, 0.5), iA], [0.33, 0.31, 0.28, 0.25, 0.23]], [[P3(1.5, -0.45, 0.62), P3(1.05, -0.62, 0.72), mA], [0.2, 0.18, 0.17]]];
  const vesselSet = (id, trunks, list, thin, col, o) => { const fs = [...trunks.map(([p, r]) => sw(p, r, { list: true })), ...list.map(t => sw(t.ctl, [t.r0, (t.r0 + t.r1) / 2, t.r1], { seg: 8 }))], f = bigU(fs, 0.13), A = trunks[0][0], cutN = norm(sub(A[0], A[1])), B = trunks.map(([p]) => [p[0], norm(sub(p[0], p[1]))]).filter(b => b[0][0] > X + 4); const capL = new Map(B.map(([p, n], i) => [p, capsule(add(p, mul(n, 0.4)), add(p, mul(n, -0.75)), 0.3 - i * 0.02, 0.2)])), g = (x, y, z) => { let d = f(x, y, z); if (x > X + 3.6 && d < 0.5) for (const [p, n] of B) if (dist([x, y, z], p) < 1) { d = smax(d, dot(sub([x, y, z], p), n), 0.05); d = smax(d, -capL.get(p)(x, y, z), 0.05); } return d; }; let b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const q of fs) q.bounds.forEach((v, i) => { b[i] = i < 3 ? Math.min(b[i], v) : Math.max(b[i], v); }); const big = sculpt(g, { bounds: b, cell: 0.085, ao: { r: 0.3, k: 0.35 }, color: (x, y, z) => { let k = 1; if (x > X + 3.6) for (const [p] of B) if (capL.get(p)(x, y, z) < 0.03) k = 0.45; return [k, k, k]; } }); ctx.add(id, merge([big, ...thin.map(t => tb(t, white))]), { mat: id === 'lung.artery' ? 'artery' : 'vein', tex: 'organ', uv: false, ts: 0.6, ta: 0.25, tb: 0.1, color: col, ...o }); };
  vesselSet('lung.artery', pa, art, artT, '#4279CE', { cap: '#27457E', pin: P3(4.0, 0.72, 1.42) });
  const vp = { s: [], i: [] }, vR = rng(77); for (let k = 0; k < 20000 && (vp.s.length < 260 || vp.i.length < 150); k++) { const x = X + mix(-6, 4, vR()), y = mix(-8.6, 8.6, vR()), d = D(x, y, 0), l = lobe(x, y, 0) === 'i' ? 'i' : 's'; if (d > -0.45 || vp[l].length > (l === 's' ? 260 : 150)) continue; vp[l].push([x, y, 0.03 + 0.42 * vR() * Math.min(1, -d)]); }
  const v1 = [P3(5.0, -0.75, 1.0), P3(3.9, -0.35, 1.0), P3(3.0, 0.35, 0.75), P3(2.0, 1.1, 0.5)], v2 = [P3(4.9, -2.7, 0.8), P3(3.8, -2.95, 0.75), P3(2.6, -3.55, 0.6), P3(1.5, -3.95, 0.42)], vt = [growTree(vp.s, v1[3], norm(sub(v1[3], v1[2])), { r: 0.27, exp: 0.42, frac: 0.36, max: 7, min: 1.6, keep: 1, R: vR, rmin: 0.03, bend: 0.3, tip: 1, lim: 0.2, fix }), growTree(vp.i, v2[3], norm(sub(v2[3], v2[2])), { r: 0.27, exp: 0.42, frac: 0.38, max: 7, min: 1.6, keep: 1, R: vR, rmin: 0.03, bend: 0.3, tip: 1, lim: 0.2, fix })].flat();
  vesselSet('lung.vein', [[v1, [0.38, 0.35, 0.3, 0.25]], [v2, [0.36, 0.33, 0.29, 0.25]]], vt.filter(t => t.lev < 2), vt.filter(t => t.lev > 1), '#D8403F', { cap: '#7E1418', pin: P3(4.1, -0.4, 1.36) });
  // лимфоузлы ворот
  { const N = [[4.3, 1.42, 0.78, 0.36, 0.24, 28], [3.45, 1.95, 0.72, 0.32, 0.22, 38], [2.62, -0.35, 0.72, 0.29, 0.2, 68], [4.6, 0.08, 0.78, 0.33, 0.21, -4], [2.42, -1.3, 0.66, 0.31, 0.2, 80], [2.45, 1.25, 0.6, 0.24, 0.18, 50], [2.75, -2.05, 0.62, 0.27, 0.19, 30]], fs = N.map(([u, y, z, a, b, r]) => { const c = P3(u, y, z), e = ellipsoid(c, [a, b, b * 0.9], [0, 0, r]), q = r / 57.3, h = [c[0] - Math.sin(q) * b * 1.1, c[1] + Math.cos(q) * b * 1.1, c[2] + 0.05], s = sphere(h, b * 0.5); return (x, y, z) => { const d = e(x, y, z); return d > 0.4 ? d : smax(d, -s(x, y, z), 0.1) - 0.022 * noise(x * 6, y * 6, z * 6); }; });
    ctx.add('lung.nodes', sculpt((x, y, z) => { let d = 9; for (const f of fs) d = Math.min(d, f(x, y, z)); return d; }, { bounds: [X + 1.6, -2.5, 0.3, X + 5.2, 2.4, 1.2], cell: 0.05, ao: { r: 0.25, k: 0.4 }, color: (x, y, z) => mixC([1, 1, 1], [0.34, 0.36, 0.36], smooth(0.02, 0.5, fbm(x * 3.1, y * 3.1, z * 3.1, 3) + 0.08) * 0.85) }), { mat: 'lymph', color: '#8FC79A', pin: P3(4.3, 1.42, 1.0) }); }
  // мелкие бронхиолы и сосуды, перерезанные плоскостью: кольцо + синяя артерия, вены в перегородках
  { const cR = rng(5), rings = [], ar = [], ve = []; for (let k = 0; k < 900 && rings.length < 70; k++) { const x = X + mix(-6, 4, cR()), y = mix(-8.4, 8.4, cR()); if (D(x, y, 0) > -0.3 || Math.abs(ob(x, y, 0)) < 0.2 || Math.abs(hz(x, y, 0)) < 0.2 || bronchi(x, y, 0.1) < 0.35) continue; const r = 0.05 + 0.07 * cR() ** 2, a = cR() * 6.28, c = [x, y, -0.02], n = norm([cR() - 0.5, cR() - 0.5, 1.6]), t1 = norm(cross(n, [0, 1, 0])), t2 = cross(n, t1), P = Array.from({ length: 13 }, (_, i) => add(c, add(mul(t1, Math.cos(i / 12 * 6.2832) * r), mul(t2, Math.sin(i / 12 * 6.2832) * r)))); rings.push(strip(P, i => norm(sub(P[i], c)), 0.075, r * 0.3, { radial: 6, open: true })); const q = add(c, [Math.cos(a) * r * 2.3, Math.sin(a) * r * 2.3, 0]); ar.push(tube([add(q, [0, 0, -0.1]), add(q, [0.01, 0, 0.05])], r * 0.7, { seg: 6, radial: 8 })); if (cR() < 0.6) { const w = add(c, [Math.cos(a + 2.6) * r * 4.5, Math.sin(a + 2.6) * r * 4.5, 0]); if (D(...w) < -0.2) ve.push(tube([add(w, [0, 0, -0.1]), add(w, [0.01, 0, 0.045])], r * 0.65, { seg: 6, radial: 8 })); } }
    ctx.add('lung.bronchioles', merge(rings), { ...air, color: '#F1D9CC' }); ctx.add('lung.artery', merge(ar), { mat: 'vein', color: '#4279CE' }); ctx.add('lung.vein', merge(ve), { mat: 'artery', color: '#D8403F' }); }
  ctx.zoom(ACI); await buildAcinus(ctx); ctx.zoom(1);
  ctx.set({ view: { az: -6, el: 5, target: [0.7, 0, 0], dist: 51 } });
}

// ───────────────────────── увеличенный ацинус ─────────────────────────
/** Альвеолы вокруг альвеолярных ходов: филлотаксис + расталкивание. ducts: [{p, r, n, end}] → [[центр, радиус]] */
function placeAlveoli(ducts, R, avoid) {
  const S = [], segs = ducts.map(d => spline(d.p, 40)), near = q => { let b = 9, bp = null; segs.forEach(s => { for (const p of s) { const d = dist(p, q); if (d < b) { b = d; bp = p; } } }); return [b, bp]; };
  ducts.forEach((d, k) => { const P = segs[k], fr = frames(P), M = P.length - 1; for (let i = 0; i < d.n; i++) { const t = (i + 0.5) / d.n, f = mix(d.t0 ?? 0, 1, t) * M, j = Math.min(M, Math.round(f)), a = i * 2.39996 + k, r = mix(0.6, 0.8, R()); S.push([add(P[j], mul(add(mul(fr[j].n, Math.cos(a)), mul(fr[j].b, Math.sin(a))), d.r + r * 0.62)), r]); } for (let i = 0; i < d.end; i++) { const a = i / Math.max(1, d.end - 1) * 6.283, r = mix(0.62, 0.8, R()), T = fr[M].t, v = i ? norm(add(mul(T, 0.55), add(mul(fr[M].n, Math.cos(a)), mul(fr[M].b, Math.sin(a))))) : T; S.push([add(P[M], mul(v, d.r + r * 0.62)), r]); } });
  for (let it = 0; it < 60; it++) for (let i = 0; i < S.length; i++) { const [c, r] = S[i], v = [0, 0, 0]; for (let j = 0; j < S.length; j++) if (j !== i) { const e = sub(c, S[j][0]), l = len(e) || 0.01, w = 0.8 * (r + S[j][1]) - l; if (w > 0) for (let q = 0; q < 3; q++) v[q] += e[q] / l * w * 0.3; } const [b, bp] = near(c), g = 0.42 + r * 0.6 - b, e = sub(c, bp), l = len(e) || 0.01; for (let q = 0; q < 3; q++) v[q] += e[q] / l * g * 0.35; if (avoid) for (const [ac, ar] of avoid) { const h = sub(c, ac), m = len(h), w = ar + r * 0.7 - m; if (w > 0) for (let q = 0; q < 3; q++) v[q] += h[q] / m * w * 0.4; } for (let q = 0; q < 3; q++) c[q] += v[q]; }
  return S;
}
/** Два ближайших шара: пишет в out расстояния до поверхностей d1 ≤ d2 и номер ближайшего. */
function ballField(S) { const n = S.length, X = S.map(s => s[0][0]), Y = S.map(s => s[0][1]), Z = S.map(s => s[0][2]), Q = S.map(s => s[1]); return (x, y, z, o) => { let a = 1e3, b = 1e3, k = 0; for (let i = 0; i < n; i++) { const dx = x - X[i], dy = y - Y[i], dz = z - Z[i], d = Math.sqrt(dx * dx + dy * dy + dz * dz) - Q[i]; if (d < a) { b = a; a = d; k = i; } else if (d < b) b = d; } o[0] = a; o[1] = b; o[2] = k; }; }

async function buildAcinus(ctx) {
  await ctx.step('Ацинус: бронхиолы'); const Q = (u, y, z) => [AX + u, y, z], R = rng(12), white = [1, 1, 1], o = [0, 0, 0], br = { wave: 'breath', morph: true };
  const T = [Q(-3.9, 5.5, 1.35), Q(-3.1, 4.55, 0.5), Q(-2.2, 3.6, 0.1), Q(-1.3, 2.75, 0.05)], R0 = [Q(-1.3, 2.75, 0.05), Q(-0.8, 2.2, 0.05), Q(-0.45, 1.75, 0.05)], R1 = [Q(-0.55, 1.9, 0.05), Q(-1.25, 1.1, 0.1), Q(-1.95, 0.35, 0.1)], R2 = [Q(-0.55, 1.9, 0.05), Q(0.5, 1.75, 0), Q(1.5, 1.35, 0)];
  const pA = R1[2], pB = R2[2], CB = Q(1.7, -4.05, 1.05), dA = [{ p: [pA, Q(-2.3, -0.9, 0.1), Q(-2.2, -2.5, 0.15)], r: 0.42, n: 18, t0: 0.14, end: 7 }], dB = [{ p: [pB, Q(2.5, 0.75, 0.05), Q(3.1, -0.3, 0.05)], r: 0.44, n: 13, t0: 0.12, end: 0 }, { p: [Q(3.1, -0.3, 0.05), Q(3.9, 0.35, 0), Q(4.1, 1.3, 0)], r: 0.4, n: 6, t0: 0.3, end: 5 }, { p: [Q(3.1, -0.3, 0.05), Q(3.25, -1.2, 0), Q(3.0, -2.0, 0)], r: 0.4, n: 6, t0: 0.3, end: 5 }];
  const sA = placeAlveoli(dA, R), sB = placeAlveoli(dB, rng(SEED_B), [[CB, 2.2]]), fbA = ballField(sA), fbB = ballField(sB);
  const buds = [[-1.35, 2.05, 0.62, 0.4], [-0.05, 2.35, 0.35, 0.42], [-1.65, 1.3, -0.45, 0.42], [-0.75, 1.05, 0.52, 0.44], [0.35, 1.15, 0.42, 0.44], [0.75, 2.15, 0.45, 0.42], [-1.9, 0.95, 0.5, 0.42], [-0.25, 1.55, -0.6, 0.45], [1.15, 1.95, -0.45, 0.42], [-0.6, 2.7, -0.3, 0.38]].map(([a, b, c, r]) => [Q(a, b, c), r]), fbC = ballField(buds);
  const grow = (p0, f) => (x, y, z) => { const w = 0.055 * f(x, y, z); return [(x - p0[0]) * w, (y - p0[1]) * w, (z - p0[2]) * w]; }, mA = grow(pA, () => 1), mB = grow(pB, () => 1);
  // ── концевая и дыхательная бронхиолы: общая гладкая форма, складчатый просвет на открытом конце
  const fT = sweep(T, [0.66, 0.6, 0.55, 0.5], { seg: 18, list: true, far: 1.2 }), fR = [sweep(R0, [0.49, 0.46, 0.44], { seg: 8, list: true, far: 1 }), sweep(R1, [0.44, 0.42, 0.42], { seg: 10, list: true, far: 1 }), sweep(R2, [0.44, 0.42, 0.44], { seg: 10, list: true, far: 1 })], nT = norm(sub(T[0], T[1])), fT0 = frames(fT.path)[0];
  const tree = (x, y, z) => { let d = fT(x, y, z); for (const f of fR) d = smin(d, f(x, y, z), 0.16); fbC(x, y, z, o); return smin(d, smin(o[0], o[1], 0.06), 0.09); };
  const fold = (x, y, z) => { const q = fT.param(x, y, z), a = Math.atan2(q.u, q.v), r = Math.hypot(q.u, q.v); return r - (mix(0.36, 0.3, q.t) + 0.05 * Math.cos(a * 7) + 0.02 * Math.cos(a * 13 + 1)); };
  const r2L = capsule(R2[1], add(R2[2], mul(norm(sub(R2[2], R2[1])), 0.6)), 0.24, 0.35), bw = (x, y, z) => { const d = tree(x, y, z); if (d > 0.4) return d; if (x > AX + 0.7) return smax(d, -r2L(x, y, z), 0.06); if (y < 3.2 || x > AX - 1.6) return d; const c = dot(sub([x, y, z], T[0]), nT); return smax(smax(d, c, 0.05), -fold(x, y, z), 0.05); };
  const cT = hex('#EDC3B2'), cE = hex('#F7E2D2'), cM = hex('#B5534A'), cBud = hex('#EDB3A8'), gT = split(sculpt(bw, { bounds: [AX - 4.7, 0.0, -1.3, AX + 2.0, 6.2, 2.0], cell: 0.066, ao: { r: 0.45, k: 0.5 }, bump: (x, y, z) => 0.008 * noise(x * 5, y * 5, z * 5), color: (x, y, z) => {
    if (y > 3 && x < AX - 1.6) { const c = dot(sub([x, y, z], T[0]), nT), d = fT(x, y, z); if (c > -0.06 && d < -0.03) { const k = fold(x, y, z); return k < 0.075 ? cE : k < 0.17 ? mixC(cE, cM, smooth(0.075, 0.1, k)) : mixC(cM, cT, smooth(0.15, 0.2, k)); } if (d < -0.12) return mixC(cE, hex('#E0A090'), 0.4); }
    fbC(x, y, z, o); return mixC(cBud, cT, smooth(-0.02, 0.16, o[0])); } }), (x, y, z) => (fT.param(x, y, z).t < 0.985 && x < AX - 1.0 && y > 2.6 ? 'T' : 'R'));
  const mu = { mat: 'mucosa', color: '#ffffff', tex: 'organ', ts: 0.9, ta: 0.25, tb: 0.12, cap: '#C27A70' }; ctx.add('lung.bronchiole-term', gT.T, { ...mu, pin: add(T[2], [0.1, 0.1, 0.56]) }); ctx.add('lung.bronchiole-resp', gT.R, { ...mu, pin: Q(-0.5, 1.95, 0.5) });
  // спиральные гладкие мышцы: две встречные спирали, на дыхательных бронхиолах прерываются альвеолами
  { const out = [], mc = t => mixC(hex('#FFFFFF'), hex('#F3D8CC'), smooth(0.08, 0, Math.min(t, 1 - t)) * 0.5), helix = (path, rf, turns, dir, ph, a, skip) => { const P = spline(path, 90), fr = frames(P), N = Math.round(turns * 26); let run = [], nn = []; const flush = () => { if (run.length > 7) { const m = nn; out.push(strip(run, i => m[i], a, 0.045, { radial: 7, cap: 0.22, sq: 0.8, color: mc })); } run = []; nn = []; }; for (let i = 0; i <= N; i++) { const t = i / N, f = t * 90, j = Math.min(89, Math.floor(f)), g = fr[j], c = lerp3(P[j], P[j + 1], f - j), q = dir * t * turns * 6.2832 + ph, d = add(mul(g.n, Math.cos(q)), mul(g.b, Math.sin(q))), p = add(c, mul(d, rf(t) + 0.03)); if (skip && skip(p)) { flush(); continue; } run.push(p); nn.push(d); } flush(); };
    for (const [d, ph] of [[1, 0], [1, 3.14], [-1, 0.6], [-1, 3.74]]) helix([lerp3(T[0], T[1], 0.12), ...T.slice(1), R0[1]], t => mix(0.655, 0.475, t), 3.4, d, ph, 0.095);
    const sk = p => { fbC(...p, o); if (o[0] < 0.05) return true; let c = 0; for (const f of fR) if (f(...p) < 0.0) c++; return c > 0; }; for (const [d, ph] of [[1, 0], [-1, 0.6]]) { helix([R0[1], ...R1.slice(1), dA[0].p[1]].slice(0, 3), t => mix(0.45, 0.425, t), 2.6, d, ph, 0.075, sk); helix([R0[2], ...R2.slice(1)], t => 0.435, 2.6, d, ph + 1, 0.075, sk); }
    ctx.add('lung.smooth-muscle', merge(out), { mat: 'muscle', color: '#B4473F', ts: 0.9, ta: 0.7, tb: 0.6, pin: add(T[1], [0.42, 0.28, 0.55]) }); }

  // ── гроздь A: целые альвеолы, оплетённые капиллярами
  await ctx.step('Альвеолы'); const A = (x, y, z) => { fbA(x, y, z, o); return smin(o[0], o[1], 0.1); }, cA = hex('#F0B4A8'), cA2 = hex('#E39A92');
  ctx.add('lung.alveoli', sculpt(A, { bounds: boundsOfBalls(sA), cell: 0.08, ao: { r: 0.7, k: 0.65 }, aoTint: [1, 1.35, 1.35], morph: mA, bump: (x, y, z) => 0.012 * noise(x * 4.2, y * 4.2, z * 4.2), color: (x, y, z) => mixC(cA, cA2, smooth(-0.3, 0.5, noise(x * 0.9, y * 0.9, z * 0.9))) }), { ...mu, anim: br, explode: [-1.2, -1, 0], part: 'Гроздь альвеол', partLat: 'Alveoli pulmonis', pin: topOf(sA, [0.3, 0.2, 1]) });
  // ── гроздь B: вскрыта, видны полости, перегородки, поры Кона и альвеолярный ход
  const duct = polyField([...dB.map(d => [spline(d.p, 9), d.r]), [spline([R2[1], pB, dB[0].p[1]], 7), 0.36]]);
  const zc = (x, y) => 0.24 + 1.9 * smooth(1.8, 1.4, x - AX + 0.35 * (1.6 - y)), pores = []; for (let i = 0; i < sB.length; i++) for (let j = i + 1; j < sB.length; j++) { const [a, ra] = sB[i], [b, rb] = sB[j], L = dist(a, b); if (L > (ra + rb) * 0.93) continue; const n = norm(sub(b, a)), m = add(a, mul(n, (L + ra - rb) / 2)), h = Math.sqrt(Math.max(0, ra * ra - ((L + ra - rb) / 2) ** 2)); for (let q = 0; q < (R() < 0.35 ? 2 : 1); q++) { const t = norm(cross(n, [R() - 0.5, R() - 0.5, R() - 0.5])), p = add(m, mul(t, h * (0.25 + 0.4 * R()))); if (p[2] < 0.12 && p[2] > -1.2 && duct(...p) > 0.15) pores.push([p, 0.085 + 0.03 * R()]); } } const fbP = ballField(pores.length > 1 ? pores : [[[99, 0, 0], 0.1], [[99, 1, 0], 0.1]]);
  const B = (x, y, z) => { fbB(x, y, z, o); const d1 = o[0], d2 = o[1], out = smin(d1, d2, 0.1); if (out > 0.4) return out; const cut = z - zc(x, y); if (cut > 0.4) return Math.max(out, cut); const dd = duct(x, y, z); let air = Math.max(d1 + 0.115, (d1 - d2 + 0.12 + 0.05 * Math.exp(-((dd / 0.1) ** 2))) * 0.62); air = smin(air, dd, 0.05); if (air > -0.25 && air < 0.3) { fbP(x, y, z, o); air = Math.min(air, o[0]); } return smax(smax(out, -air, 0.035), cut, 0.02); };
  const cCut = hex('#FBE6DA'), cIn = hex('#EDA69C'), cCap = hex('#C93C44'), cTip = hex('#CE7466'); const gB = split(taubin(sculpt(B, { bounds: (b => [b[0], b[1], b[2], b[3], b[4], 2.2])(boundsOfBalls(sB)), cell: 0.063, lip: 1.6, smooth: 1, ao: { r: 0.6, k: 0.6 }, aoTint: [1, 1.3, 1.3], morph: mB, color: (x, y, z) => { const dd = duct(x, y, z), cut = z - zc(x, y); if (dd < 0.1) return mixC(cTip, cCut, smooth(0.02, 0.1, dd) * (cut > -0.03 ? 1 : 0.4)); if (cut > -0.03) return cCut; fbB(x, y, z, o); if (o[0] > -0.03) return mixC(cA, cA2, smooth(-0.3, 0.5, noise(x * 0.9, y * 0.9, z * 0.9))); const [a, b] = worley(x * 3.6, y * 3.6, z * 3.6); return mixC(cIn, cCap, smooth(0.13, 0.03, b - a) * 0.6); } }), 10, 0.8), (x, y, z) => (duct(x, y, z) < 0.1 ? 'D' : 'A'));
  const pinB = [...sB].filter(s => Math.abs(s[0][2]) < 0.4).sort((a, b) => b[0][0] - a[0][0])[0]; ctx.add('lung.alveoli', gB.A, { ...mu, tb: 0.06, anim: br, explode: [2.4, 0.4, 0], part: 'Вскрытые альвеолы и поры Кона', partLat: 'Septa interalveolaria et pori', pin: add(pinB[0], [0, 0, -pinB[1] + 0.12]) }); ctx.add('lung.alveolar-duct', gB.D, { ...mu, tb: 0.06, anim: br, pin: add(dB[0].p[1], [0, 0, -0.35]) });
  { const t = [...dB[0].p]; const gl = [tube([lerp3(pB, t[1], 0.45), ...t.slice(1)], [0.24, 0.27, 0.27], { seg: 16, radial: 14 }), tube(dB[1].p, [0.27, 0.24, 0.2], { seg: 12, radial: 14 }), tube(dB[2].p, [0.27, 0.24, 0.2], { seg: 12, radial: 14 })]; ctx.add('lung.alveolar-duct', morph(merge(gl), mB), { mat: 'fluid', color: '#BFE6F7', opacity: 0.13, anim: br, order: 6 }); }

  // ── капиллярная сеть: перегородки ячеек Вороного на поверхности грозди A
  await ctx.step('Капиллярная сеть'); const seeds = [], bb = boundsOfBalls(sA), cell = 0.285, H = new Map(), key = (i, j, k) => ((i + 512) * 1024 + j + 512) * 1024 + k + 512, cov = (x, y, z) => smooth(-1.3, -0.4, (x - AX + 2.2) * -0.35 + z * 0.75 + (y + 1) * 0.1 + 0.35 * noise(x * 0.8, y * 0.8, z * 0.8)); // сеть редеет сзади
  const proj = p => { let [x, y, z] = p; for (let i = 0; i < 6; i++) { const d = A(x, y, z), e = 0.03, gx = A(x + e, y, z) - A(x - e, y, z), gy = A(x, y + e, z) - A(x, y - e, z), gz = A(x, y, z + e) - A(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1; x -= gx / l * d; y -= gy / l * d; z -= gz / l * d; } return [x, y, z]; };
  const hs = 0.38, addSeed = p => { const i = Math.floor(p[0] / hs), j = Math.floor(p[1] / hs), k = Math.floor(p[2] / hs); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const q of H.get(key(i + a, j + b, k + c)) || []) if (dist(p, q) < cell) return; const h = key(i, j, k); H.has(h) ? H.get(h).push(p) : H.set(h, [p]); seeds.push(p); };
  for (let i = 0; i < 9000; i++) { const s = sA[(R() * sA.length) | 0], z = R() * 2 - 1, a = R() * 6.283, r = Math.sqrt(1 - z * z), p = add(s[0], mul([r * Math.cos(a), r * Math.sin(a), z], s[1])); fbA(...p, o); if (o[0] < -0.03 || p[2] < -1.1) continue; addSeed(proj(p)); }
  const cache = { i: 1e9, j: 0, k: 0, L: null }, near = (x, y, z) => { const i = Math.floor(x / hs), j = Math.floor(y / hs), k = Math.floor(z / hs); if (cache.i !== i || cache.j !== j || cache.k !== k) { const L = []; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) { const q = H.get(key(i + a, j + b, k + c)); if (q) for (const s of q) L.push(s); } cache.i = i; cache.j = j; cache.k = k; cache.L = L; } return cache.L; };
  const net = (x, y, z) => { const d0 = A(x, y, z); if (Math.abs(d0) > 0.3) return Math.abs(d0) - 0.06; const L = near(x, y, z); let a = 1e3, b = 1e3, p = null, q = null; for (let i = 0; i < L.length; i++) { const s = L[i], e = (x - s[0]) ** 2 + (y - s[1]) ** 2 + (z - s[2]) ** 2; if (e < a) { b = a; q = p; a = e; p = s; } else if (e < b) { b = e; q = s; } } if (!q) return 0.3; const e = (b - a) / (2 * dist(p, q)), h = d0 - 0.035, c = cov(x, y, z); return Math.sqrt(e * e + h * h) - 0.052 * mix(0.2, 1, c) + (1 - smooth(0, 0.35, c)) * 0.2; };
  const aIn = Q(-1.1, 0.2, 1.3), aOut = Q(-3.7, -2.4, 0.3), dv = sub(aOut, aIn), dl = dot(dv, dv), oxy = (x, y, z) => smooth(0.2, 0.75, dot(sub([x, y, z], aIn), dv) / dl + 0.12 * noise(x * 1.3, y * 1.3, z * 1.3)), blue = hex('#4574CE'), mid = hex('#8E4A98'), red = hex('#E0393F'), oc = t => (t < 0.5 ? mixC(blue, mid, t * 2) : mixC(mid, red, t * 2 - 1));
  ctx.add('lung.capillaries', sculpt(net, { bounds: [bb[0] - 0.1, bb[1] - 0.1, -1.3, bb[3] + 0.1, bb[4] + 0.1, bb[5] + 0.1], cell: 0.046, lip: 1.2, ao: false, morph: mA, color: (x, y, z) => { const c = oc(oxy(x, y, z)), k = 0.8 + 0.2 * smooth(-0.02, 0.07, A(x, y, z)); return [c[0] * k, c[1] * k, c[2] * k]; } }), { mat: 'artery', color: '#ffffff', tex: null, rough: 0.3, cc: 0.5, anim: br, pin: proj(Q(-2.3, -1.2, 1.9)) });
  // приводящая артериола и отводящая венула с веточками, ложащимися на гроздь
  { const lay = pts => pts.map(p => (Array.isArray(p) ? p : p)), wA = (x, y, z) => { const w = smooth(1.0, 0.1, A(x, y, z)), m = mA(x, y, z); return mul(m, w); }, dr = (pts, off) => spline(pts, 18).map(p => add(proj(p), mul(norm(sub(proj(p), dA[0].p[1])), off)));
    const stemA = [Q(-2.9, 5.7, 1.5), Q(-2.2, 4.6, 1.15), Q(-1.25, 3.6, 1.0), Q(-0.55, 2.7, 1.2), Q(-0.75, 1.5, 1.45), Q(-1.15, 0.55, 1.35)], a0 = stemA[5], bA = [[a0, Q(-1.2, -0.4, 1.6), Q(-1.0, -1.5, 1.4), Q(-1.0, -2.6, 1.1)], [a0, Q(-1.9, -0.1, 1.7), Q(-2.4, -0.8, 1.8), Q(-2.5, -1.8, 1.7)], [a0, Q(-1.9, 0.3, 1.4), Q(-2.7, 0.2, 1.3), Q(-3.3, -0.3, 1.0)]], A1 = [cutEnd(stemA[0], sub(stemA[0], stemA[1]), 0.19), tube(stemA, [0.19, 0.18, 0.17, 0.16, 0.15, 0.14], { seg: 40, radial: 12, open: true }), ...bA.map(p => tube(dr(p, 0.09), [0.12, 0.09, 0.06, 0.04], { raw: true, radial: 9 })), tube([stemA[3], Q(0.4, 2.75, 1.0), Q(1.1, 2.7, 0.75), Q(1.75, 2.55, 0.35), Q(2.3, 2.62, -0.2)], [0.12, 0.1, 0.08, 0.06], { seg: 24, radial: 9 })];
    ctx.add('lung.artery', morph(merge(A1), wA), { mat: 'vein', tex: 'organ', uv: false, ts: 0.8, ta: 0.2, tb: 0.08, color: '#4574CE', cap: '#27457E', anim: br });
    const stemV = [Q(-3.55, -2.3, 0.75), Q(-4.25, -1.2, 0.5), Q(-4.45, 0.5, 0.3), Q(-4.55, 2.4, 0.3), Q(-4.75, 4.0, 0.5), Q(-5.0, 5.2, 0.9)], v0 = stemV[0], bV = [[v0, Q(-3.2, -2.9, 1.0), Q(-2.5, -3.6, 1.0), Q(-1.7, -3.9, 0.8)], [v0, Q(-3.1, -2.2, 1.3), Q(-2.5, -2.4, 1.6), Q(-1.8, -2.6, 1.5)], [stemV[1], Q(-3.7, -1.0, 0.9), Q(-3.2, -1.1, 1.4), Q(-2.8, -1.5, 1.6)], [stemV[2], Q(-3.6, 0.1, 0.7), Q(-3.1, -0.2, 1.1)]];
    ctx.add('lung.vein', morph(merge([cutEnd(stemV[5], sub(stemV[5], stemV[4]), 0.2), tube(stemV, [0.13, 0.15, 0.17, 0.18, 0.19, 0.2], { seg: 40, radial: 12, open: true }), ...bV.map(p => tube(dr(p, 0.09), [0.12, 0.09, 0.06, 0.04], { raw: true, radial: 9 }))]), wA), { mat: 'artery', tex: 'organ', uv: false, ts: 0.8, ta: 0.2, tb: 0.08, color: '#E0393F', anim: br });
    const cpath = i => [...spline(bA[i], 10).map(p => add(proj(p), [0, 0, 0.12]))], vp = i => spline(bV[i], 10).map(p => add(proj(p), [0, 0, 0.12])).reverse();
    for (const [i, j] of [[0, 1], [1, 2], [2, 3]]) { const a = cpath(i), v = vp(j), m = add(proj(lerp3(a[a.length - 1], v[0], 0.5)), [0, 0, 0.1]); ctx.flow({ id: 'lung.capillaries', pts: [...a.slice(1), m], n: 12, speed: 0.55, size: 0.085, color: '#4F78C8', spread: 0.05, shape: 'rbc', wave: 'pulse', glow: 0.5 }); ctx.flow({ id: 'lung.capillaries', pts: [m, ...v], n: 12, speed: 0.55, size: 0.085, color: '#E5484D', spread: 0.05, shape: 'rbc', wave: 'pulse', glow: 0.5 }); } }
  // газы: кислород внутрь, углекислый газ наружу
  { const inl = [Q(-4.7, 6.4, 2.2), ...T, R0[1], ...R2], e1 = [...dB[0].p.slice(1), dB[1].p[1], dB[1].p[2], add(dB[1].p[2], [0.2, 0.6, 0])], e2 = [...dB[0].p.slice(1), dB[2].p[1], dB[2].p[2], add(dB[2].p[2], [-0.1, -0.6, 0])]; for (const e of [e1, e2]) { ctx.flow({ id: 'lung.alveolar-duct', pts: [...inl, ...e], n: 34, speed: 1.0, size: 0.05, color: '#D6F1FF', spread: 0.2, shape: 'dot', glow: 1.1 }); ctx.flow({ id: 'lung.alveolar-duct', pts: [...inl, ...e].reverse(), n: 16, speed: 0.8, size: 0.05, color: '#9AA7B8', spread: 0.24, shape: 'dot', glow: 0.25 }); } }
  await buildBarrier(ctx, CB, sB);
}
const boundsOfBalls = S => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const [c, r] of S) for (let q = 0; q < 3; q++) { b[q] = Math.min(b[q], c[q] - r); b[q + 3] = Math.max(b[q + 3], c[q] + r); } return b; };
const topOf = (S, d) => { const n = norm(d); let b = -1e9, p = null; for (const [c, r] of S) { const q = add(c, mul(n, r)), v = dot(q, n); if (v > b) { b = v; p = q; } } return p; };

/** Одна альвеола крупно: слоистая стенка — аэрогематический барьер. */
async function buildBarrier(ctx, C, sB) {
  await ctx.step('Аэрогематический барьер'); const D = Math.PI / 180, ex = [0.6, -2.4, 3];
  // ядра плоских альвеолоцитов I типа выпячивают внутреннюю поверхность; капилляры просвечивают валиками
  const nuc = [[20, 100], [75, 118], [130, 98], [165, 130], [250, 112], [300, 125], [345, 106], [40, 150], [220, 152], [110, 160]].map(([a, f]) => { const s = Math.sin(f * D); return [s * Math.cos(a * D), s * Math.sin(a * D), Math.cos(f * D)]; }), dir = (a, f) => [Math.sin(f) * Math.cos(a), Math.sin(f) * Math.sin(a), Math.cos(f)];
  const capR = (a, f) => { const d = dir(a, f), [p, q] = worley(d[0] * 2.6 + 5, d[1] * 2.6 + 5, d[2] * 2.6 + 5); return smooth(0.34, 0.1, q - p); }, inner = (a, f) => { const d = dir(a, f); let h = 0; for (const n of nuc) h = Math.max(h, Math.exp(-((1 - dot(d, n)) / 0.006))); return 1.36 - 0.09 * h - 0.035 * capR(a, f) * smooth(92 * D, 104 * D, f); };
  const c1 = hex('#F6C9B8'), c1n = hex('#B8687A'), cc = hex('#D4555A'), k1 = (a, f, s) => { const d = dir(a, f); let h = 0; for (const n of nuc) h = Math.max(h, Math.exp(-((1 - dot(d, n)) / 0.004))); const c = s === 0 ? mixC(c1, cc, capR(a, f) * 0.55 * smooth(94 * D, 104 * D, f)) : c1; return mixC(c, c1n, h * 0.75); };
  const w = (a, f, k = 1) => (0.012 * Math.sin(a * 5 + k) + 0.008 * Math.sin(a * 11 + k * 2)) * Math.sin(f) ** 4, E = 1.46, B0 = 1.475, B1 = 1.525, L0 = 1.6, L1 = 1.93, O0 = 2.0, O1 = 2.1, mu = { mat: 'mucosa', color: '#ffffff', tex: 'organ', ts: 1.4, ta: 0.2, tb: 0.08, explode: ex };
  ctx.add('lung.barrier', bowl(C, (a, f) => inner(a, f), (a, f) => E + w(a, f), 89.2, 179.9, 0, 360, 168, 44, k1, { noOuter: true, nr: 4 }), { ...mu, part: 'Альвеолоцит I типа', partLat: 'Epitheliocytus alveolaris typus I', pin: [C[0] - 0.9, C[1] + 1.05, C[2] + 0.02] });
  ctx.add('lung.barrier', bowl(C, (a, f) => B0 + w(a, f), (a, f) => B1 + w(a, f), 88.7, 98, 0, 360, 168, 2, hex('#F7DE8E'), { nr: 3, crown: 0.03 }), { mat: 'ligament', color: '#ffffff', tex: null, rough: 0.35, explode: ex, part: 'Базальная мембрана', partLat: 'Membrana basalis', pin: [C[0] - 1.06, C[1] + 1.06, C[2] + 0.05] });
  const dn = (a, f, k) => { const d = dir(a, f); return noise(d[0] * k + 3, d[1] * k + 7, d[2] * k + 1); };
  // эндотелий: продольно вскрытый капилляр внизу (200°…338°) и поперечные срезы вверху
  const a0 = 197, a1 = 343, endo = hex('#E2605C'), en = (r0, r1, f1) => bowl(C, (a, f) => r0 + w(a, f), (a, f) => r1 + w(a, f), 88.4, f1, a0, a1, 90, 5, endo, { nr: 3, crown: 0.025 }), G = [en(1.54, 1.6, 100), en(1.93, 1.99, 100), bowl(C, 1.58, 1.95, 96, 101, a0, a1, 90, 2, hex('#8E2A34'), { nr: 6, crown: -0.03 })];
  const cross8 = [15, 48, 80, 112, 146, 177], rb = [], disc = [], blue = hex('#4574CE'), mid = hex('#93508F'), red = hex('#E0393F'), oc = t => (t < 0.5 ? mixC(blue, mid, t * 2) : mixC(mid, red, t * 2 - 1));
  for (const g of cross8) { const a = g * D, c = add(C, [1.765 * Math.cos(a), 1.765 * Math.sin(a), 0.03]), e1 = [Math.cos(a), Math.sin(a), 0], e2 = [-Math.sin(a), Math.cos(a), 0], ra = 0.165, rbb = 0.25, P = Array.from({ length: 33 }, (_, i) => { const q = i / 32 * 6.28318; return add(c, add(mul(e1, ra * Math.cos(q)), mul(e2, rbb * Math.sin(q)))); }); G.push(strip(P, i => norm(sub(P[i], c)), 0.06, 0.032, { radial: 8, open: true, color: () => endo })); const n = 24, Pp = [], Cc = []; for (let j = 0; j <= 3; j++) for (let i = 0; i <= n; i++) { const q = i / n * 6.28318, k = j / 3; Pp.push(add(add(c, [0, 0, -0.035 * (1 - k * k) + 0.0]), add(mul(e1, ra * k * Math.cos(q)), mul(e2, rbb * k * Math.sin(q))))); Cc.push(hex('#8E2A34')); } disc.push(gridMesh(Pp, Cc, n, 3, false)); rb.push(rbc(0.155, add(c, [0, 0, 0.05]), add(mul(e1, 1), [0.1, 0.1, 0.55]), g > 90 ? blue : red)); }
  ctx.add('lung.barrier', merge([...G, ...disc]), { ...mu, part: 'Эндотелий капилляра', partLat: 'Endothelium capillare', pin: add(C, [1.96 * Math.cos(230 * D), 1.96 * Math.sin(230 * D), 0.06]) });
  const row = []; for (let i = 0; i < 10; i++) { const g = mix(a0 + 5, a1 - 9, (i + 0.5) / 10) * D, t = i / 9, tn = [-Math.sin(g), Math.cos(g), 0]; row.push(rbc(0.152, add(C, [1.765 * Math.cos(g), 1.765 * Math.sin(g), 0.03]), add(tn, [0.22 * Math.sin(i * 2.1), 0.18 * Math.cos(i * 1.7), 0.5]), oc(smooth(0.15, 0.75, t)))); }
  const er = { mat: 'artery', color: '#ffffff', tex: null, cc: 0.5, rough: 0.28, explode: ex, part: 'Эритроциты', partLat: 'Erythrocyti' };
  ctx.add('lung.barrier', merge(rb), er); ctx.add('lung.barrier', merge(row), { ...er, anim: { wave: 'pulse', rotate: 4.5, axis: [0, 0, 1], pivot: C }, pin: add(C, [1.765 * Math.cos(305 * D), 1.765 * Math.sin(305 * D), 0.18]) });
  // интерстиций между капиллярами и наружный листок (эпителий соседней альвеолы)
  ctx.add('lung.barrier', merge([bowl(C, (a, f) => 1.54 + w(a, f), (a, f) => 1.99 + w(a, f), 90.6, 179.9, a1 + 0.5, a0 + 359.5, 84, 20, (a, f, s) => mixC(hex('#E9A79C'), hex('#F3CDBE'), 0.5 + 0.5 * dn(a, f, 9 + s)), { nr: 8 }), bowl(C, (a, f) => 2.0 + w(a, f), (a, f) => O1 + w(a, f) + 0.07 * dn(a, f, 2.1) * smooth(91 * D, 110 * D, f), 88.9, 179.9, 0, 360, 120, 30, (a, f, s) => mixC(hex('#F0B4A8'), hex('#E39A92'), smooth(-0.3, 0.5, dn(a, f, 1.7))), { nr: 4 })]), { ...mu, part: 'Интерстиций и эпителий соседней альвеолы', partLat: 'Interstitium septi', pin: add(C, [2.05 * Math.cos(28 * D), 2.05 * Math.sin(28 * D), 0.04]) });
  // альвеолоциты II типа с пластинчатыми тельцами
  { const cells = [[60, 1.27, 0.0], [190, 1.27, 0.0], [318, 1.25, 0.0]], fs = cells.map(([g, r, z]) => ellipsoid(add(C, [r * Math.cos(g * D), r * Math.sin(g * D), z]), [0.17, 0.235, 0.2], [0, 0, g])), rr = rng(3), org = [], ball = (p, r, c, k = 0.45) => { const g = new THREE.SphereGeometry(r, 12, 8); g.scale(1, 1, k); g.translate(...p); return paint(g, c); };
    const f2 = (x, y, z) => { let d = 9; for (const f of fs) d = Math.min(d, f(x, y, z)); return smax(d - 0.02 * noise(x * 9, y * 9, z * 9), z - C[2] - 0.07, 0.05); };
    for (const [g, r] of cells) { const o = add(C, [r * Math.cos(g * D), r * Math.sin(g * D), 0.07]), e1 = [Math.cos(g * D), Math.sin(g * D), 0], e2 = [-Math.sin(g * D), Math.cos(g * D), 0]; org.push(ball(add(o, mul(e1, 0.045)), 0.074, hex('#6E4590')), ball(add(o, add(mul(e1, 0.06), [0, 0, 0.026])), 0.024, hex('#3B2260'))); const put = []; for (let k = 0; k < 60 && put.length < 9; k++) { const u = (rr() - 0.62) * 0.26, v = (rr() - 0.5) * 0.38, q = 0.022 + 0.013 * rr(); if ((u / 0.14) ** 2 + (v / 0.2) ** 2 > 0.9 || Math.hypot(u - 0.045, v) < 0.074 + q || put.some(p => Math.hypot(p[0] - u, p[1] - v) < p[2] + q + 0.006)) continue; put.push([u, v, q]); const c = add(o, add(mul(e1, u), mul(e2, v))); org.push(ball(c, q, hex('#C9702E')), ball(add(c, [0, 0, q * 0.3]), q * 0.55, hex('#FCE3AE'), 0.6)); } }
    const g2 = sculpt(f2, { bounds: [C[0] - 1.55, C[1] - 1.2, C[2] - 0.4, C[0] + 1.25, C[1] + 1.45, C[2] + 0.1], cell: 0.045, ao: { r: 0.2, k: 0.3 }, color: () => hex('#F0C274') });
    ctx.add('lung.barrier', merge([g2, ...org]), { mat: 'gland', color: '#ffffff', tex: null, cc: 0.4, explode: ex, part: 'Альвеолоцит II типа', partLat: 'Epitheliocytus alveolaris typus II', pin: add(C, [1.27 * Math.cos(60 * D), 1.27 * Math.sin(60 * D), 0.1]) }); }
  // сурфактант — тончайшая плёнка жидкости
  ctx.add('lung.barrier', bowl(C, (a, f) => inner(a, f) - 0.05, (a, f) => inner(a, f) - 0.015, 88.9, 176, 0, 360, 120, 24, [1, 1, 1], { nr: 2 }), { mat: 'fluid', color: '#9ADCF5', opacity: 0.2, order: 9, explode: ex, part: 'Сурфактант', partLat: 'Surfactant', pin: add(C, [-1.3, 0.1, 0.03]) });
  // альвеолярный макрофаг
  { const c = add(C, [0.25, -0.35, -1.0]), f = (x, y, z) => { const e = Math.hypot(x - c[0], y - c[1], z - c[2]) - 0.21; return e > 0.3 ? e : e - 0.075 * noise(x * 6.5, y * 6.5, z * 6.5) - 0.03 * noise(x * 15, y * 15, z * 15); }; ctx.add('lung.barrier', sculpt(f, { bounds: [c[0] - 0.4, c[1] - 0.4, c[2] - 0.4, c[0] + 0.4, c[1] + 0.4, c[2] + 0.4], cell: 0.035, lip: 2.4, color: (x, y, z) => mixC(hex('#D8C6E8'), hex('#5B4668'), smooth(0.05, 0.5, noise(x * 8, y * 8, z * 8))) }), { mat: 'gland', color: '#ffffff', tex: null, explode: ex, part: 'Альвеолярный макрофаг', partLat: 'Macrophagocytus alveolaris', pin: add(c, [0, 0, 0.24]) }); }
  // газообмен сквозь барьер и движение эритроцитов в капилляре
  for (const g of [215, 245, 270, 296, 324]) { const d = [Math.cos(g * D), Math.sin(g * D), 0]; ctx.flow({ id: 'lung.barrier', pts: [add(C, mul(d, 0.35)), add(C, mul(d, 0.9)), add(C, mul(d, 1.35)), add(C, add(mul(d, 1.72), [0, 0, 0.08]))], n: 7, speed: 0.4, size: 0.035, color: '#D6F1FF', spread: 0.13, shape: 'dot', glow: 1.2 }); ctx.flow({ id: 'lung.barrier', pts: [add(C, add(mul(d, 1.72), [0, 0, 0.1])), add(C, add(mul(d, 1.3), [0, 0, 0.1])), add(C, mul(d, 0.6))], n: 4, speed: 0.32, size: 0.035, color: '#9AA7B8', spread: 0.16, shape: 'dot', glow: 0.2 }); }
  // «лупа»: тонкие рамки и лучи — от дистальной веточки к ацинусу и от одной альвеолы к барьеру
  const ringP = (c, r, n = 96) => Array.from({ length: n + 1 }, (_, i) => [c[0] + r * Math.cos(i / n * 6.28318), c[1] + r * Math.sin(i / n * 6.28318), c[2]]), tn = (p, r, q, s) => { const d = sub(q, p), a = Math.atan2(d[1], d[0]), L = Math.hypot(d[0], d[1]), k = s * Math.acos(clamp((r - 0) / L, -1, 1)); return [p[0] + r * Math.cos(a + k), p[1] + r * Math.sin(a + k), p[2]]; }, link = (p, r, q, R2, w) => { const out = [tube(ringP(p, r, 48), w, { raw: true, radial: 6, open: true }), tube(ringP(q, R2), w, { raw: true, radial: 6, open: true })]; const d = Math.hypot(q[0] - p[0], q[1] - p[1]), a = Math.atan2(q[1] - p[1], q[0] - p[0]); for (const s of [1, -1]) { const k = s * Math.acos((r - R2) / d), e = v => [Math.cos(a + k) * v, Math.sin(a + k) * v, 0]; out.push(tube([add(p, e(r)), add(q, e(R2))], w * 0.8, { seg: 2, radial: 6 })); } return merge(out); };
  const lens = { explode: [0, 0, 0], mat: 'glow', color: '#5FBEEA', opacity: 0.5, pickable: false, order: 14 }; ctx.add('lung.alveoli', link([AX + (LX - 3.9 - AX) / ACI, -3.35 / ACI, 1.0 / ACI], 0.34 / ACI, [AX + 0.1, 0.1, -0.9], 6.35, 0.018), { ...lens, part: 'Увеличение' });
  const s = [...sB].sort((a, b) => dist(a[0], C) - dist(b[0], C))[2]; ctx.add('lung.barrier', link([s[0][0], s[0][1], 0.45], s[1] * 0.95, [C[0], C[1], C[2] - 0.02], 2.24, 0.015), { ...lens, part: 'Увеличение' });
}
