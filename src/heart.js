// Сердце: общий вид (сердце, перикард, венечные артерии) и фронтальный разрез по длинной оси.
import { THREE, sweep, union, project, drape, spline, table, tube, merge, smin, smax, clamp, mix, smooth, norm, sub, add, mul, dot, cross, len, dist, lerp3, noise, fbm, hex, mixC, rng, capsule, ellipsoid, sphere, prep } from './kernel.js';
import { ORGANS, PATHS, diaphragmY, breathe } from './landmarks.js';

// ───────────────────────── carve: быстрый скульптинг дорогих составных SDF ─────────────────────────
// Как sculpt из ядра, но форма вычисляется один раз на узлах сетки у поверхности; проекция, нормали, AO и вогнутости берутся
// из трикубической/трилинейной выборки этой сетки. Для слоёных стенок сердца это в 5–8 раз быстрее при том же рельефе.
// o.cut(x,y,z) — секущая поверхность (>0 — срезано): вершины на кромке среза решаются точно на пересечении формы и плоскости и
// раздваиваются (своя нормаль у среза и у стенки), поэтому кромки ровные, а слои стенки стыкуются в плоскости среза без щелей.
// o.rim(x,y,z) — на грани среза линия rim=0 режет треугольники: чёткая граница двух цветов (эндокард, эпикард) без зубцов.
function carve(f, o) {
  const h = o.cell, lip = o.lip ?? 1.25, B = 4, pad = 3, ox = o.bounds[0] - pad * h, oy = o.bounds[1] - pad * h, oz = o.bounds[2] - pad * h;
  const dim = c => Math.ceil((o.bounds[c + 3] - o.bounds[c] + 2 * pad * h) / h / B) * B + 1, nx = dim(0), ny = dim(1), nz = dim(2), S = nx * ny, N = S * nz;
  const V = new Float32Array(N), F = o.cut ? new Float32Array(N) : V, K = new Uint8Array(N), act = [], reach = (3.47 + 2) * h * lip, cutF = o.cut || (() => -9), cutG = (x, y, z) => cutF(ox + x * h, oy + y * h, oz + z * h);
  for (let kb = 0; kb < nz; kb += B) for (let jb = 0; jb < ny; jb += B) for (let ib = 0; ib < nx; ib += B) {
    const d0 = f(ox + (ib + 2) * h, oy + (jb + 2) * h, oz + (kb + 2) * h), d = Math.max(d0, cutG(ib + 2, jb + 2, kb + 2)), ie = Math.min(nx, ib + B), je = Math.min(ny, jb + B), ke = Math.min(nz, kb + B);
    for (let k = kb; k < ke; k++) for (let j = jb; j < je; j++) { const q = j * nx + k * S; V.fill(d, ib + q, ie + q); if (o.cut) F.fill(d0, ib + q, ie + q); }
    if (Math.abs(d) < reach && ib < nx - 1 && jb < ny - 1 && kb < nz - 1) act.push(ib, jb, kb);
  }
  const ev = (i, j, k, q) => { const v = f(ox + i * h, oy + j * h, oz + k * h); F[q] = v === 0 ? 1e-6 : v; K[q] = 1; };
  for (let a = 0; a < act.length; a += 3) for (let k = act[a + 2]; k <= act[a + 2] + B; k += 2) for (let j = act[a + 1]; j <= act[a + 1] + B; j += 2) for (let i = act[a]; i <= act[a] + B; i += 2) { const q = i + j * nx + k * S; if (!K[q]) ev(i, j, k, q); }
  const near = 2.1 * h * lip;
  for (let a = 0; a < act.length; a += 3) for (let k = act[a + 2]; k <= act[a + 2] + B; k++) for (let j = act[a + 1]; j <= act[a + 1] + B; j++) for (let i = act[a]; i <= act[a] + B; i++) {
    const q = i + j * nx + k * S; if (K[q]) continue; const x = i & 1, y = j & 1 ? nx : 0, z = k & 1 ? S : 0;
    const v = (F[q - x - y - z] + F[q + x - y - z] + F[q - x + y - z] + F[q + x + y - z] + F[q - x - y + z] + F[q + x - y + z] + F[q - x + y + z] + F[q + x + y + z]) / 8;
    if (Math.abs(v) < near) ev(i, j, k, q); else { F[q] = v; K[q] = 1; }
  }
  if (o.cut) for (let a = 0; a < act.length; a += 3) for (let k = act[a + 2]; k <= act[a + 2] + B; k++) for (let j = act[a + 1]; j <= act[a + 1] + B; j++) for (let i = act[a]; i <= act[a] + B; i++) { const q = i + j * nx + k * S; V[q] = Math.max(F[q], cutG(i, j, k) || 1e-6); }
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) { const e = k < 1 || j < 1 || k > nz - 2 || j > ny - 2; for (let i = 0; i < nx; i++, q++) if ((e || i < 1 || i > nx - 2) && V[q] < 0.3 * h) V[q] = F[q] = 0.3 * h; }   // граница — снаружи: сетка замкнута
  // surface nets
  const map = new Int32Array(N).fill(-1), pos = [], kind = [], cells = [], co = [0, 1, nx, nx + 1, S, S + 1, S + nx, S + nx + 1], eA = [0, 0, 0, 1, 1, 2, 2, 3, 4, 4, 5, 6], eB = [1, 2, 4, 3, 5, 3, 6, 7, 5, 6, 7, 7];
  for (let a = 0; a < act.length; a += 3) for (let k = act[a + 2]; k < act[a + 2] + B; k++) for (let j = act[a + 1]; j < act[a + 1] + B; j++) for (let i = act[a]; i < act[a] + B; i++) {
    const q = i + j * nx + k * S; let m = 0; for (let c = 0; c < 8; c++) if (V[q + co[c]] < 0) m |= 1 << c; if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0, kd = 0, kn = 0; for (let e = 0; e < 12; e++) { const A = eA[e], C = eB[e]; if (((m >> A) & 1) === ((m >> C) & 1)) continue; const va = V[q + co[A]], vb = V[q + co[C]]; let t = va / (va - vb);
      if (o.cut) { const iA = va < 0, I0 = iA ? A : C, O0 = iA ? C : A, c = p => cutG(i + (p & 1), j + ((p >> 1) & 1), k + (p >> 2)), fi = F[q + co[I0]], fo = F[q + co[O0]], ci = c(I0), cu = c(O0), tF = fo > 0 ? fi / (fi - fo) : 2, tC = cu > 0 ? ci / (ci - cu) : 2, u = Math.min(tF, tC, 1), k1 = tF < tC ? 1 : 2; if (k1 === 1 && kn !== 1) { sx = sy = sz = n = 0; kn = 1; } kd |= k1; if (k1 === 2 && kn === 1) continue; t = iA ? u : 1 - u; } else kd = 1; t = clamp(t, 0.03, 0.97); sx += (A & 1) + ((C & 1) - (A & 1)) * t; sy += ((A >> 1) & 1) + (((C >> 1) & 1) - ((A >> 1) & 1)) * t; sz += (A >> 2) + ((C >> 2) - (A >> 2)) * t; n++; }
    map[q] = pos.length / 3; kind.push(kd); cells.push(q); pos.push(i + sx / n, j + sy / n, k + sz / n);
  }
  const idx = [], quad = (a, b, c, d, fl) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (kind[b] === 3 && kind[d] === 3 && !(kind[a] === 3 && kind[c] === 3)) [a, b, c, d] = [b, c, d, a]; if (fl) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (const q of cells) { const v0 = V[q] < 0; if (v0 !== V[q + 1] < 0) quad(map[q], map[q - nx], map[q - nx - S], map[q - S], !v0); if (v0 !== V[q + nx] < 0) quad(map[q], map[q - S], map[q - S - 1], map[q - 1], !v0); if (v0 !== V[q + S] < 0) quad(map[q], map[q - 1], map[q - 1 - nx], map[q - nx], !v0); }
  let n = pos.length / 3, I = new Uint32Array(idx); if (!n) console.warn('carve: пусто', o.name);
  let P = new Float32Array(pos);
  for (let s = 0; s < (o.smooth ?? 1); s++) { const A = new Float32Array(n * 3), C = new Float32Array(n); for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e] * 3, b = I[t + (e + 1) % 3] * 3, ka = kind[a / 3], kb = kind[b / 3]; if (ka === kb || ka === 2) { A[a] += P[b]; A[a + 1] += P[b + 1]; A[a + 2] += P[b + 2]; C[a / 3]++; } if (ka === kb || kb === 2) { A[b] += P[a]; A[b + 1] += P[a + 1]; A[b + 2] += P[a + 2]; C[b / 3]++; } } for (let v = 0; v < n; v++) if (C[v]) for (let c = 0; c < 3; c++) P[v * 3 + c] = mix(P[v * 3 + c], A[v * 3 + c] / C[v], 0.6); }
  // выборка сетки: трикубическая с градиентом (в единицах ячейки) и трилинейная
  const G = [0, 0, 0, 0], wx = [0, 0, 0, 0], wy = [0, 0, 0, 0], wz = [0, 0, 0, 0], ex = [0, 0, 0, 0], ey = [0, 0, 0, 0], ez = [0, 0, 0, 0];
  const W = (t, w, d) => { const a = t * t, b = a * t; w[0] = -0.5 * b + a - 0.5 * t; w[1] = 1.5 * b - 2.5 * a + 1; w[2] = -1.5 * b + 2 * a + 0.5 * t; w[3] = 0.5 * b - 0.5 * a; d[0] = -1.5 * a + 2 * t - 0.5; d[1] = 4.5 * a - 5 * t; d[2] = -4.5 * a + 4 * t + 0.5; d[3] = 1.5 * a - t; };
  const cub = (x, y, z) => {
    const i = clamp(x | 0, 1, nx - 3), j = clamp(y | 0, 1, ny - 3), k = clamp(z | 0, 1, nz - 3); W(x - i, wx, ex); W(y - j, wy, ey); W(z - k, wz, ez); let s = 0, gx = 0, gy = 0, gz = 0, q = i - 1 + (j - 1) * nx + (k - 1) * S;
    for (let c = 0; c < 4; c++, q += S - 4 * nx) { let r = 0, rx = 0, ry = 0; for (let b = 0; b < 4; b++, q += nx) { const v0 = F[q], v1 = F[q + 1], v2 = F[q + 2], v3 = F[q + 3], l = wx[0] * v0 + wx[1] * v1 + wx[2] * v2 + wx[3] * v3; r += wy[b] * l; ry += ey[b] * l; rx += wy[b] * (ex[0] * v0 + ex[1] * v1 + ex[2] * v2 + ex[3] * v3); } s += wz[c] * r; gx += wz[c] * rx; gy += wz[c] * ry; gz += ez[c] * r; }
    G[0] = gx; G[1] = gy; G[2] = gz; G[3] = s;
  };
  const lin = (x, y, z) => { x = clamp(x, 0, nx - 1.001); y = clamp(y, 0, ny - 1.001); z = clamp(z, 0, nz - 1.001); const i = x | 0, j = y | 0, k = z | 0, u = x - i, v = y - j, w = z - k, q = i + j * nx + k * S; const a = V[q] + (V[q + 1] - V[q]) * u, b = V[q + nx] + (V[q + nx + 1] - V[q + nx]) * u, c = V[q + S] + (V[q + S + 1] - V[q + S]) * u, d = V[q + S + nx] + (V[q + S + nx + 1] - V[q + S + nx]) * u, e = a + (b - a) * v; return e + (c + (d - c) * v - e) * w; };
  // точка на кромке: форма и срез обнуляются одновременно (шаг наименьшей длины)
  const Q = [0, 0, 0, 0], ct = (x, y, z) => { const c = cutG(x, y, z), e = 0.25; Q[0] = (cutG(x + e, y, z) - c) / e; Q[1] = (cutG(x, y + e, z) - c) / e; Q[2] = (cutG(x, y, z + e) - c) / e; Q[3] = c; };
  const solve = (v, from = v, far = 1.3) => {
    const q = v * 3, x0 = P[from * 3], y0 = P[from * 3 + 1], z0 = P[from * 3 + 2]; let x = x0, y = y0, z = z0;
    for (let pass = 0; pass < 2; pass++) {
      for (let it = 0; it < 4; it++) {
        let sx = 0, sy = 0, sz = 0; if (kind[v] & 1) cub(x, y, z); if (kind[v] & 2) ct(x, y, z); const a = Math.max(0.12 * h * h, G[0] * G[0] + G[1] * G[1] + G[2] * G[2]), d = Q[0] * Q[0] + Q[1] * Q[1] + Q[2] * Q[2] || 1;
        if (kind[v] === 3) { const b = G[0] * Q[0] + G[1] * Q[1] + G[2] * Q[2], D = a * d - b * b; if (D > 0.03 * a * d) { const l = (G[3] * d - Q[3] * b) / D, m = (Q[3] * a - G[3] * b) / D; sx = l * G[0] + m * Q[0]; sy = l * G[1] + m * Q[1]; sz = l * G[2] + m * Q[2]; } else { const m = Q[3] / d; sx = m * Q[0]; sy = m * Q[1]; sz = m * Q[2]; } }
        else { const s = kind[v] === 1 ? G[3] / a : Q[3] / d, R = kind[v] === 1 ? G : Q; sx = s * R[0]; sy = s * R[1]; sz = s * R[2]; }
        const l = Math.hypot(sx, sy, sz), w = l > 0.7 ? 0.7 / l : 1; x -= sx * w; y -= sy * w; z -= sz * w; if (l < 0.01) break;
      }
      if (kind[v] === 3) break; if (kind[v] === 1 ? cutG(x, y, z) < 0.08 * h : (cub(x, y, z), G[3] < 0.08 * h)) break; kind[v] = 3;
    }
    const l = Math.hypot(x - x0, y - y0, z - z0), w = l > far ? far / l : 1; P[q] = x0 + (x - x0) * w; P[q + 1] = y0 + (y - y0) * w; P[q + 2] = z0 + (z - z0) * w;
  };
  if (o.cut) { // ребро «стенка–срез» без кромки между ними срезало бы угол: ближайший к кромке конец переносится на неё
    for (let v = 0; v < n; v++) solve(v);
    for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3]; if (kind[a] + kind[b] !== 3 || kind[a] === 3 || kind[b] === 3) continue; const p = kind[a] === 1 ? a : b, r = p === a ? b : a; cub(P[r * 3], P[r * 3 + 1], P[r * 3 + 2]); const v = Math.abs(cutG(P[p * 3], P[p * 3 + 1], P[p * 3 + 2])) < Math.abs(G[3]) ? p : r; kind[v] = 3; solve(v, p, 2.4); }
  }
  const n0 = n, twin = new Map(), side = [];                                                            // двойники кромочных вершин для грани среза
  if (o.cut) {
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2], ks = (kind[a] | kind[b] | kind[c]) , p2 = kind[a] === 2 || kind[b] === 2 || kind[c] === 2, p1 = kind[a] === 1 || kind[b] === 1 || kind[c] === 1; if (!(ks & 2)) continue;
      let cutFace = p2; if (p1 === p2) { const A = a * 3, B0 = b * 3, C0 = c * 3, ux = P[B0] - P[A], uy = P[B0 + 1] - P[A + 1], uz = P[B0 + 2] - P[A + 2], vx = P[C0] - P[A], vy = P[C0 + 1] - P[A + 1], vz = P[C0 + 2] - P[A + 2], X = uy * vz - uz * vy, Y = uz * vx - ux * vz, Z = ux * vy - uy * vx; ct((P[A] + P[B0] + P[C0]) / 3, (P[A + 1] + P[B0 + 1] + P[C0 + 1]) / 3, (P[A + 2] + P[B0 + 2] + P[C0 + 2]) / 3); cutFace = X * Q[0] + Y * Q[1] + Z * Q[2] > 0.8 * Math.hypot(X, Y, Z) * Math.hypot(Q[0], Q[1], Q[2]); }
      if (cutFace) for (let e = 0; e < 3; e++) { const v = I[t + e]; if (kind[v] !== 2) { let w = twin.get(v); if (w === undefined) twin.set(v, w = n0 + twin.size); I[t + e] = w; } }
    }
    const A = Array.from(P); for (const [v, w] of twin) { A.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); kind[w] = 4; }
    if (o.rim) {
      const g = [], ek = new Map(), J = []; for (let v = 0; v < kind.length; v++) if (kind[v] === 2 || kind[v] === 4) { g[v] = o.rim(ox + A[v * 3] * h, oy + A[v * 3 + 1] * h, oz + A[v * 3 + 2] * h) || 1e-6; side[v] = g[v] > 0; }
      const mid = (a, b) => { const key = a < b ? a * 4194304 + b : b * 4194304 + a; let r = ek.get(key); if (!r) { const t = g[a] / (g[a] - g[b]), w = A.length / 3; for (const s of [true, false]) { for (let c = 0; c < 3; c++) A.push(mix(A[a * 3 + c], A[b * 3 + c], t)); kind.push(2); side[s ? w : w + 1] = s; } ek.set(key, r = [w, w + 1]); } return r; };
      for (let t = 0; t < I.length; t += 3) {
        const T = [I[t], I[t + 1], I[t + 2]]; if (g[T[0]] === undefined || g[T[1]] === undefined || g[T[2]] === undefined || (side[T[0]] === side[T[1]] && side[T[1]] === side[T[2]])) { J.push(...T); continue; }
        while (side[T[0]] === side[T[1]] || side[T[0]] === side[T[2]]) T.push(T.shift()); const [a, b, c] = T, s = side[a] ? 0 : 1, m = mid(a, b), k = mid(a, c); J.push(a, m[s], k[s], m[1 - s], b, c, m[1 - s], c, k[1 - s]);
      }
      I = new Uint32Array(J);
    }
    P = new Float32Array(A); n = P.length / 3;
  }
  if (n < 65536) I = new Uint16Array(I);
  const Nn = new Float32Array(n * 3), Cc = new Float32Array(n * 3), Uv = new Float32Array(n * 2), ao = { r: 1.6, k: 0.7, ...(o.ao || {}) }, tint = o.aoTint || [1, 1.2, 1.25];
  for (let v = 0; v < n; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (!o.cut) for (let it = 0; it < 2; it++) { cub(x, y, z); const g2 = Math.max(0.12 * h * h, G[0] * G[0] + G[1] * G[1] + G[2] * G[2]), s = clamp(G[3] / g2, -0.6 / Math.sqrt(g2), 0.6 / Math.sqrt(g2)); x -= G[0] * s; y -= G[1] * s; z -= G[2] * s; }
    const flat = kind[v] === 2 || kind[v] === 4, R = flat ? Q : G; if (flat) ct(x, y, z); else cub(x, y, z); const l = Math.hypot(R[0], R[1], R[2]) || 1; let a = R[0] / l, b = R[1] / l, c = R[2] / l; const gx = a, gy = b, gz = c, X = ox + x * h, Y = oy + y * h, Z = oz + z * h;
    if (o.bump) { const q = h * 0.4, b0 = o.bump(X, Y, Z), bx = (o.bump(X + q, Y, Z) - b0) / q, by = (o.bump(X, Y + q, Z) - b0) / q, bz = (o.bump(X, Y, Z + q) - b0) / q, dn = bx * a + by * b + bz * c; a -= bx - dn * a; b -= by - dn * b; c -= bz - dn * c; const m = Math.hypot(a, b, c) || 1; a /= m; b /= m; c /= m; }
    let occ = 0, w = 1, T = 0; for (let i = 1; i <= 5; i++) { const t = ao.r * i / 5, u = t / h; occ += w * clamp((t - lin(x + gx * u, y + gy * u, z + gz * u)) / t); T += w; w *= 0.8; } occ = 1 - ao.k * clamp(occ / T * 1.1);
    if (o.cavity && kind[v] === 1) { const q = 1.6, L = (lin(x + q, y, z) + lin(x - q, y, z) + lin(x, y + q, z) + lin(x, y - q, z) + lin(x, y, z + q) + lin(x, y, z - q) - 6 * lin(x, y, z)) / (q * h); occ *= clamp(1 + L * o.cavity * 0.6, 0.45, 1.2); }
    const C = o.color ? o.color(X, Y, Z, gx, gy, gz, flat, side[v]) : [1, 1, 1], q = v * 3;
    P[q] = X; P[q + 1] = Y; P[q + 2] = Z; Nn[q] = a; Nn[q + 1] = b; Nn[q + 2] = c; Cc[q] = C[0] * occ ** tint[0]; Cc[q + 1] = C[1] * occ ** tint[1]; Cc[q + 2] = C[2] * occ ** tint[2];
    if (o.uv) { const t = o.uv(X, Y, Z, gx, gy, gz, flat); Uv[v * 2] = t[0]; Uv[v * 2 + 1] = t[1]; }
  }
  const g = new THREE.BufferGeometry(), at = (k, a, s) => g.setAttribute(k, new THREE.BufferAttribute(a, s)); at('position', P, 3); at('normal', Nn, 3); at('color', Cc, 3); at('uv', Uv, 2); g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
}

// ───────────────────────── общие приёмы ─────────────────────────
const hexC = new Map(), hx = k => { let c = hexC.get(k); if (!c) hexC.set(k, c = hex(k)); return c; };   // цвета с кешем: вызываются на каждую вершину
/** Несколько morph targets сразу: first = [[волна, массив смещений]], fields = [[волна, fn(x,y,z)⇒[dx,dy,dz]]]. Ничтожные цели отбрасываются. → anim для ctx.add */
function animate(g, fields, first = []) {
  const p = g.attributes.position, T = [], A = [];
  for (const [wave, arr] of first) { T.push(new THREE.BufferAttribute(arr, 3)); A.push({ wave, morph: true }); }
  for (const [wave, fn, w] of fields) {
    const a = new Float32Array(p.count * 3); let m = 0;
    for (let i = 0; i < p.count; i++) { const d = fn(p.getX(i), p.getY(i), p.getZ(i)); for (let c = 0; c < 3; c++) { a[i * 3 + c] = d[c]; m = Math.max(m, Math.abs(d[c])); } }
    if (m > 0.012) { T.push(new THREE.BufferAttribute(a, 3)); A.push({ wave, morph: true, ...w }); }
  }
  g.morphAttributes.position = T; g.morphTargetsRelative = true; return A;
}
/** Базис клапана: A — ось тока, U — вправо в плоскости среза, W — от зрителя. */
function valveFrame(o, axis) { const A = norm(axis), U = norm(sub([1, 0, 0], mul(A, A[0]))), W = norm(cross(A, U)); return { o, A, U, W: W[2] > 0 ? mul(W, -1) : W, at: (r, th, h) => add(add(o, mul(A, h)), add(mul(U, r * Math.cos(th)), mul(W[2] > 0 ? mul(W, -1) : W, r * Math.sin(th)))) }; }
const slab = (p, n) => { const m = norm(n), d = dot(m, p); return (x, y, z) => x * m[0] + y * m[1] + z * m[2] - d; };
const V3 = f => p => f(p[0], p[1], p[2]);

// ───────── тонкие листки: сетка-лист {P,Q,C,H,T} → срез скаляром → оболочка с толщиной и второй формой Q
function gridSheet(nu, nv, fn) {
  const s = { P: [], Q: [], C: [], H: [], T: [] };
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const r = fn(i / nu, j / nv); s.P.push(r.p); s.Q.push(r.q || r.p); s.C.push(r.c || [1, 1, 1]); s.H.push(r.h); if (i && j) { const a = j * (nu + 1) + i, b = a - 1, c = a - nu - 1, d = c - 1; s.T.push([d, c, a], [d, a, b]); } }
  return s;
}
function clipSheet(s, g) {
  const G = s.P.map(g), o = { P: [], Q: [], C: [], H: [], T: [] }, m = new Map(), e = new Map();
  const v = i => { if (!m.has(i)) { m.set(i, o.P.length); for (const k of ['P', 'Q', 'C', 'H']) o[k].push(s[k][i]); } return m.get(i); };
  const x = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (!e.has(k)) { const t = clamp(G[a] / (G[a] - G[b]), 0.02, 0.98); e.set(k, o.P.length); o.P.push(lerp3(s.P[a], s.P[b], t)); o.Q.push(lerp3(s.Q[a], s.Q[b], t)); o.C.push(lerp3(s.C[a], s.C[b], t)); o.H.push(mix(s.H[a], s.H[b], t)); } return e.get(k); };
  for (const t of s.T) { const q = []; for (let i = 0; i < 3; i++) { const a = t[i], b = t[(i + 1) % 3]; if (G[a] <= 0) q.push(v(a)); if ((G[a] <= 0) !== (G[b] <= 0)) q.push(x(a, b)); } for (let i = 2; i < q.length; i++) o.T.push([q[0], q[i - 1], q[i]]); }
  return o;
}
/** Лист → замкнутая оболочка; H — толщина в вершине; limit(p) ограничивает вторую форму. → [geometry, смещения Q−P] */
function thicken(s, limit) {
  const n = s.P.length, NN = X => { const N = X.map(() => [0, 0, 0]); for (const [a, b, c] of s.T) { const w = cross(sub(X[b], X[a]), sub(X[c], X[a])); for (const i of [a, b, c]) N[i] = add(N[i], w); } return N.map(norm); };
  const Q = limit ? s.Q.map(limit) : s.Q, Np = NN(s.P), Nq = NN(Q), pos = new Float32Array(n * 6), mo = new Float32Array(n * 6), col = new Float32Array(n * 6), idx = [], ed = new Map();
  for (let i = 0; i < n; i++) for (const k of [0, 1]) { const h = (k ? -0.5 : 0.5) * s.H[i], q = (i + k * n) * 3; let b = add(Q[i], mul(Nq[i], h)); if (limit) b = limit(b); for (let c = 0; c < 3; c++) { pos[q + c] = s.P[i][c] + Np[i][c] * h; mo[q + c] = b[c] - pos[q + c]; col[q + c] = s.C[i][c]; } }
  for (const [a, b, c] of s.T) { idx.push(a, b, c, a + n, c + n, b + n); for (const [p, q] of [[a, b], [b, c], [c, a]]) { const k = p < q ? p * n + q : q * n + p; ed.has(k) ? ed.set(k, null) : ed.set(k, [p, q]); } }
  for (const e of ed.values()) if (e) { const [p, q] = e; idx.push(p, p + n, q, q, p + n, q + n); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return [prep(g), mo];
}
/** Склейка [geometry, смещения][] в одну пару. */
const mergeM = list => { list = list.filter(Boolean); let n = 0; for (const l of list) n += l[1].length; const o = new Float32Array(n); n = 0; for (const l of list) { l[0].morphAttributes = {}; o.set(l[1], n); n += l[1].length; } return [merge(list.map(l => l[0])), o]; };

/** Сосуд с открытыми просветами: ends = [начало, конец] — где показать кольцо среза и просвет. */
function pipe(path, r, o = {}) {
  const rf = typeof r === 'function' ? r : Array.isArray(r) ? t => { const k = r.length - 1, f = t * k, i = Math.min(k - 1, Math.floor(f)); return mix(r[i], r[i + 1], f - i); } : () => r;
  const list = [tube(path, rf, { raw: true, radial: 12, ...o })], E = o.ends || [0, 0], M = path.length;
  for (const k of [0, 1]) if (E[k]) {
    const p = k ? path[M - 1] : path[0], q = k ? path[M - 2] : path[1], t = o.dirs?.[k] || norm(sub(p, q)), R = rf(k), n = norm(cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), b = cross(t, n), N = 20, P = [], C = [], I = [];
    const wall = o.wallC || hx('#F0C9B8'), lum = o.lumC || hx('#5A0E12');
    [[1.0, 0.2, wall], [1.04, 0.86, wall], [1.0, 0.95, wall], [0.76, 0.96, wall], [0.7, 0.88, lum], [0.5, 0.84, mul(lum, 0.5)], [0.0, 0.84, mul(lum, 0.35)]].forEach(([s, d, c], j) => { for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2; P.push(...add(add(p, mul(t, d * R)), add(mul(n, Math.cos(a) * s * R), mul(b, Math.sin(a) * s * R)))); C.push(...c); if (i && j) { const A = j * (N + 1) + i; I.push(A, A - 1, A - N - 1, A - 1, A - N - 2, A - N - 1); } } });
    const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); e.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); e.setIndex(I); e.computeVertexNormals(); list.push(e);
  }
  return merge(list);
}
/** Самый длинный участок пути, где g ≤ 0 (с точной точкой на границе). */
function keepPath(path, g) {
  let best = [], cur = [];
  for (let i = 0; i < path.length; i++) { const a = g(path[i]); if (a <= 0) { if (!cur.length && i) { const b = g(path[i - 1]); cur.push(lerp3(path[i], path[i - 1], a / (a - b))); } cur.push(path[i]); } else if (cur.length) { const b = g(path[i - 1]); cur.push(lerp3(path[i - 1], path[i], b / (b - a))); if (cur.length > best.length) best = cur; cur = []; } }
  return cur.length > best.length ? cur : best;
}
/** Сглаживание пути с неподвижными концами. */
const relaxP = (p, k) => { for (let t = 0; t < k; t++) p = p.map((q, i) => i && i < p.length - 1 ? mul(add(add(p[i - 1], p[i + 1]), mul(q, 2)), 0.25) : q); return p; };
/** Округлые мышечные валики с узкими щелями: 0 в щели … 1 на гребне. */
const billow = (x, y, z) => { const a = Math.abs(noise(x, y, z)) * 2.4; return a > 1 ? 1 : a * (2 - a); };

// ═════════════════════════════════════════ РАЗРЕЗ ═════════════════════════════════════════
// Плоскость среза z=0, сердце за ней. Слева на экране — правые отделы (ПП, ПЖ), справа — левые (ЛП, ЛЖ).
// Артериальный конус ПЖ выходит вперёд из плоскости и несёт лёгочный ствол; его передняя стенка срезана поверхностью z=zcut(y).
const TRI = { o: [-3.5, 0.15, -0.95], A: norm([0.69, -0.72, 0]), rx: 1.55, rz: 1.5 }, MIT = { o: [4.6, 2.1, -0.95], A: [0, -1, 0], rx: 1.3, rz: 1.35 };
const AOV = { o: [1.75, 2.3, -0.45], A: norm([-0.27, 0.95, 0.12]), R: 1.05 }, PUV = { o: [-0.8, 4.25, 1.7], A: norm([0.33, 0.88, 0.34]), R: 1.0 };
const RVOT = [[-1.25, -0.6, -0.55], [-1.25, 0.4, -0.2], [-1.25, 1.4, 0.2], [-1.12, 2.7, 0.92], [-0.8, 4.25, 1.7], [-0.05, 5.5, 2.05], [1.1, 6.7, 1.6], [2.2, 7.35, 0.4], [2.7, 7.4, -0.8]];
const AORTA = [[1.95, 1.6, -0.52], [1.75, 2.3, -0.45], [1.3, 3.8, -0.3], [0.55, 5.4, -0.7], [0.05, 6.9, -1.35], [0.45, 8.2, -2.25], [1.8, 8.75, -3.3], [3.1, 7.9, -4.6], [3.5, 6.6, -5.4], [3.5, 5.2, -5.6]];
const CSO = [[-3.0, 1.2, -3.7], [-3.55, 1.1, -3.05], [-3.85, 1.1, -2.35]];                          // устье венечного синуса: основание треугольника Коха
const zcut = table([[0.3, 0], [1.4, 0.2], [2.7, 0.92], [4.25, 1.7], [5.0, 1.98], [5.6, 2.45], [6.3, 3.6]]);
const LVX = table([[-6, [4.4, -1.0]], [-3.2, [3.85, -1.05]], [-0.5, [3.45, -1.1]], [2, [3.4, -1.1]]]);     // ось ЛЖ: y → [x, z]

/** Отсечка по габаритам: дальше 1.2 от коробки возвращает расстояние до неё (нижняя оценка), не вычисляя форму. */
const boxed = (f, b) => {
  let X = NaN, Y = NaN, Z = NaN, D = 0;                                                       // последняя точка запоминается: составные стенки спрашивают одно и то же несколько раз
  return (x, y, z) => { if (x === X && y === Y && z === Z) return D; X = x; Y = y; Z = z; const a = Math.max(b[0] - x, x - b[3], 0), c = Math.max(b[1] - y, y - b[4], 0), e = Math.max(b[2] - z, z - b[5], 0), q = a * a + c * c + e * e; return D = q > 1.44 ? Math.sqrt(q) : f(x, y, z); };
};
/** Четыре поля стенки желудочков на общей редкой сетке: трикубическая выборка всех сразу, последняя точка запоминается. fill(x,y,z,out) — точное вычисление. */
function field4(fill, b, h) {
  const nx = Math.ceil((b[3] - b[0]) / h) + 1, ny = Math.ceil((b[4] - b[1]) / h) + 1, nz = Math.ceil((b[5] - b[2]) / h) + 1, S = nx * ny, V = new Float32Array(S * nz * 4), Q = [0, 0, 0, 0], wx = [0, 0, 0, 0], wy = [0, 0, 0, 0], wz = [0, 0, 0, 0];
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q += 4) { fill(b[0] + i * h, b[1] + j * h, b[2] + k * h, Q); V[q] = Q[0]; V[q + 1] = Q[1]; V[q + 2] = Q[2]; V[q + 3] = Q[3]; }
  const W = (t, w) => { const a = t * t, c = a * t; w[0] = -0.5 * c + a - 0.5 * t; w[1] = 1.5 * c - 2.5 * a + 1; w[2] = -1.5 * c + 2 * a + 0.5 * t; w[3] = 0.5 * c - 0.5 * a; };
  let X = NaN, Y = NaN, Z = NaN;
  const at = (x, y, z) => {
    if (x === X && y === Y && z === Z) return; X = x; Y = y; Z = z; const u = (x - b[0]) / h, v = (y - b[1]) / h, w = (z - b[2]) / h, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w);
    if (i < 1 || j < 1 || k < 1 || i > nx - 3 || j > ny - 3 || k > nz - 3) return fill(x, y, z, Q);
    W(u - i, wx); W(v - j, wy); W(w - k, wz); const x0 = wx[0], x1 = wx[1], x2 = wx[2], x3 = wx[3]; let q0 = 0, q1 = 0, q2 = 0, q3 = 0;
    for (let c = 0; c < 4; c++) for (let d = 0; d < 4; d++) { const t = wz[c] * wy[d], q = (i - 1 + (j - 1 + d) * nx + (k - 1 + c) * S) * 4; q0 += t * (x0 * V[q] + x1 * V[q + 4] + x2 * V[q + 8] + x3 * V[q + 12]); q1 += t * (x0 * V[q + 1] + x1 * V[q + 5] + x2 * V[q + 9] + x3 * V[q + 13]); q2 += t * (x0 * V[q + 2] + x1 * V[q + 6] + x2 * V[q + 10] + x3 * V[q + 14]); q3 += t * (x0 * V[q + 3] + x1 * V[q + 7] + x2 * V[q + 11] + x3 * V[q + 15]); }
    Q[0] = q0; Q[1] = q1; Q[2] = q2; Q[3] = q3;
  };
  return [0, 1, 2, 3].map(c => (x, y, z) => { at(x, y, z); return Q[c]; });
}
/** Радиусы протяжки монотонным сплайном — без «колец» в опорных точках. */
const radii = (...r) => { const f = table(r.map((v, i) => [i / (r.length - 1), v])); return t => f(t); };

function chambers() {
  const tri = slab(TRI.o, TRI.A), mit = slab(MIT.o, MIT.A), aov = slab(AOV.o, AOV.A), puv = slab(PUV.o, PUV.A);   // >0 — по току крови
  const lvot = capsule([2.6, 0.2, -0.7], AOV.o, 1.15, 1.02), lvFl = capsule([4.3, 0.6, -1.1], [4.6, 2.5, -0.95], 1.4, 1.3);
  const lvC0 = union(0.5, sweep([[3.4, 1.2, -1.1], [3.45, -0.5, -1.1], [3.85, -3.2, -1.05], [4.2, -5.0, -0.85], [4.35, -5.7, -0.7]], radii(1.9, 2.0, 1.58, 0.82, 0.36), { seg: 12 }), lvot, lvFl);
  const lv0 = sweep([[3.5, 2.6, -1.5], [3.5, 0.4, -1.5], [3.8, -2.6, -1.4], [4.2, -4.9, -1.0], [4.45, -5.95, -0.7]], radii(3.1, 3.16, 2.7, 1.66, 1.0), { seg: 14 });
  const lvCx = boxed(lvC0, [0.5, -6.2, -3.2, 6.1, 3.9, 1.1]), lvOx = (x, y, z, lc) => { const d = smax(lv0(x, y, z), y - 2.05, 1.1); if (y < 0.4 || d > 1.5) return d; const c = lc - mix(0.6, 0.38, smooth(0.8, 1.7, x)); return smin(d, Math.min(smax(c, Math.max(aov(x, y, z), x - 2.95), 0.05), smax(c, y - 2.09, 0.05)), 0.3); };
  const rvP = union(0.7, ellipsoid([-1.5, -2.35, -0.75], [4.35, 2.35, 2.35], [0, 0, -33]), capsule([-3.62, 0.3, -0.95], [-1.9, -1.6, -0.95], 1.5, 1.6), capsule([0.6, -4.3, -0.8], [2.35, -5.75, -0.8], 0.95, 0.42), capsule([-0.35, 0.4, -0.95], [0.75, -2.2, -1.0], 0.95, 1.1));
  const rvot = boxed(sweep(RVOT.slice(0, 6), radii(1.35, 1.25, 1.12, 1.02, 0.98, 1.0), { seg: 12, far: 1.5 }), [-2.7, -2, -2, 1, 6.6, 3.2]), memb = sphere([-0.3, 1.2, -0.55], 1.0);
  const vent = (x, y, z, o) => {
    const lc = lvCx(x, y, z), lo = lvOx(x, y, z, lc), p = rvP(x, y, z), t = rvot(x, y, z), m = memb(x, y, z);
    o[0] = lc; o[1] = lo; o[2] = smax(smin(smin(smax(p, -lo, 0.35), t, 0.6), m, 0.4), -lvot(x, y, z) + 0.2, 0.1);
    o[3] = smin(smax(smin(p, m, 0.4) - 0.44, -tri(x, y, z) - 0.25, 0.4), smax(t - 0.42, puv(x, y, z), 0.05), 0.3);
  };
  const [lvC, lvO, rvC, rvO] = field4(vent, [-6.4, -8.2, -5.9, 7.7, 5.4, 2.9], 0.19);
  const svcC = boxed(sweep([[-4.35, 8.8, -0.75], [-4.5, 6.8, -0.5], [-4.65, 4.8, -0.65]], [0.9, 0.95, 1.05], { seg: 8, far: 1 }), [-6, 3.6, -2, -3.2, 9, 0.7]), ivcC = boxed(sweep([[-6.05, -4.2, -3.0], [-6.1, -1.8, -2.8], [-5.35, 1.0, -1.85]], [1.02, 1.05, 1.08], { seg: 8, far: 1 }), [-7.4, -5, -4.3, -4.1, 2.3, -0.6]);
  const raC = boxed(union(0.55, ellipsoid([-5.1, 3.0, -1.35], [2.05, 2.45, 2.05]), sweep([[-4.6, 1.6, -1.25], [-3.5, 0.15, -0.95], [-3.2, -0.2, -0.95]], [1.75, 1.52, 1.5], { seg: 6, list: true }), sweep([[-4.4, 4.3, -0.9], [-3.3, 4.8, -0.4], [-2.55, 4.6, 0.0]], [1.15, 0.85, 0.5], { seg: 6 })), [-7.2, -1.9, -3.5, -1.7, 6, 0.8]);
  const csC = boxed(sweep(CSO, [0.33, 0.34, 0.36], { seg: 6, far: 1 }), [-4.4, 0.4, -3.9, -2.6, 1.9, -2.0]);
  const laB = union(0.6, ellipsoid([4.7, 4.3, -1.35], [2.05, 1.5, 2.1]), sweep([[3.8, 4.2, -2.4], [0.8, 3.75, -3.1], [-1.75, 3.25, -3.0]], [1.45, 1.25, 1.3], { seg: 8 }), capsule([4.6, 3.4, -1.1], [4.6, 1.85, -0.95], 1.42, 1.3));
  const laa = union(0.3, sweep([[6.1, 5.0, -1.2], [7.0, 5.5, -0.6], [7.25, 6.2, 0.0]], [0.8, 0.62, 0.42], { seg: 6 }), sphere([7.7, 5.4, -0.5], 0.4), sphere([6.5, 6.0, -0.3], 0.42));
  const pvC = boxed(union(0.2, [[[9.6, 6.0, -3.3], [7.4, 5.1, -2.7], [5.8, 4.7, -2.1]], [[9.6, 2.9, -4.1], [7.5, 3.5, -3.3], [5.6, 3.9, -2.4]], [[-8.6, 5.5, -5.0], [-4.7, 4.8, -4.4], [-1.2, 4.0, -3.6]], [[-8.6, 2.2, -5.1], [-4.7, 2.5, -4.6], [-1.2, 3.0, -3.7]]].map(p => sweep(p, [0.55, 0.6, 0.75], { seg: 8, far: 0.8 }))), [-8.6, 1.5, -5.8, 9.6, 6.7, -1.3]);
  const laC = boxed((x, y, z) => smin(laB(x, y, z), laa(x, y, z), 0.35), [-3.2, 0.5, -4.4, 8.2, 6.7, 0.8]);
  // синусы Вальсальвы — три выпячивания над клапаном
  const sinus = (v, k) => { const F = valveFrame(v.o, v.A); return union(0.12, [90, 210, 330].map(a => sphere(F.at(v.R * 0.62, a * Math.PI / 180, v.R * 0.6), v.R * k))); };
  const aoT = sweep(AORTA, [1.0, 1.02, 1.12, 1.12, 1.1, 1.05, 1.0, 0.95, 0.92, 0.92], { seg: 22, list: true, far: 1 }), aoSin = sinus(AOV, 0.74);
  const arch = union(0.1, sweep([[0.45, 8.2, -2.2], [0.1, 9.6, -2.0], [-0.35, 11.3, -1.8]], 0.52, { seg: 5, far: 1 }), sweep([[1.3, 8.7, -2.9], [1.25, 9.8, -2.85], [1.0, 11.3, -2.8]], 0.36, { seg: 5, far: 1 }), sweep([[2.2, 8.6, -3.6], [2.45, 9.8, -3.75], [2.9, 11.3, -4.0]], 0.42, { seg: 5, far: 1 }));
  const aoIn = boxed((x, y, z) => { let d = aoT(x, y, z); if (y < 5) d = smin(d, aoSin(x, y, z), 0.2); if (y > 7) d = smin(d, arch(x, y, z), 0.3); return d; }, [-1.6, 0.6, -6.7, 4.8, 11.2, 0.8]);
  const ptT = sweep(RVOT.slice(3), [1.0, 0.98, 1.05, 1.08, 1.02, 0.92], { seg: 16, list: true, far: 1 }), ptSin = sinus(PUV, 0.72);
  const ptB = union(0.2, sweep([[2.7, 7.4, -0.8], [2.1, 6.95, -2.6], [-0.4, 6.6, -3.6], [-4.4, 6.4, -4.1], [-8.4, 5.9, -4.6]], [0.85, 0.72, 0.7, 0.66, 0.6], { seg: 11, far: 1 }), sweep([[2.7, 7.4, -0.8], [4.6, 7.5, -2.3], [7.0, 7.0, -3.4], [9.6, 6.9, -4.0]], [0.85, 0.72, 0.66, 0.6], { seg: 10, far: 1 }));
  const ptIn = boxed((x, y, z) => { let d = ptT(x, y, z); if (z > 0) d = smin(d, ptSin(x, y, z), 0.2); return z < 1.5 ? smin(d, ptB(x, y, z), 0.35) : d; }, [-8.5, 1.7, -5.3, 9.6, 8.7, 3.2]);
  const puvL = (x, y, z) => (Math.hypot(x - PUV.o[0], y - PUV.o[1], z - PUV.o[2]) < 2.6 ? puv(x, y, z) : 2);
  return { tri, mit, aov, puv, lvC, lvO, rvC, rvO, rvot, puvL, raC, svcC, ivcC, csC, laC, pvC, aoIn, ptIn, lvot };
}

/** Сокращение желудочков: стенки сходятся к осям полостей, основание опускается к верхушке; плоскость среза остаётся плоской. */
function beatV(x, y, z) {
  const k = smooth(5.4, 1.9, y); if (k <= 0) return [0, 0, 0];
  const [xa] = LVX(y), sx = mix(1.0, 2.6, clamp(-y / 6)), r = Math.hypot(x - xa, z + 0.6), kl = mix(0.34, 0.07, smooth(1.0, 3.2, r)) * smooth(2.6, 0.6, y), w = smooth(sx - 0.7, sx + 0.5, x);
  const kr = 0.21 * smooth(2.4, 0.2, y) * smooth(-7, -4, x), zc = smooth(0, -1.2, z);
  return [w * (xa - x) * kl + (1 - w) * (sx - 0.3 - x) * kr, -0.5 * k * smooth(-5.6, 1.2, y) + (1 - w) * (y < 0 ? 0.05 * -y : 0) * k, zc * -z * mix(kr * 0.9, kl, w) * k];
}
/** Сокращение предсердий. */
function beatA(x, y, z) {
  const f = (cx, cy, cz, R) => { const d = Math.hypot(x - cx, y - cy, z - cz), w = Math.exp(-((d / R) ** 4)) * 0.14 * smooth(1.6, 3.0, y + (x < 0 ? 1.4 : 0)); return [(cx - x) * w, (cy - y) * w, smooth(0, -1, z) * (cz * 0.6 - z) * w]; };
  return x < -1.6 ? f(-5.0, 2.8, -1.2, 3.4) : f(4.6, 4.2, -1.2, 3.4);
}
const BEAT = [['ventricle', beatV], ['atria', beatA]];

// ходы крупных поверхностных сосудов (наводки, проецируются на эпикард)
const PDA = [[0.0, 0.5, -5.0], [0.55, -0.6, -5.2], [1.4, -2.6, -4.8], [2.5, -4.8, -3.8], [3.2, -6.2, -2.4]], OM1 = [[7.1, 2.2, -1.2], [7.2, 0.6, -1.5], [6.9, -1.6, -1.9], [6.1, -4.0, -2.0], [5.4, -5.8, -1.8]], OM2 = [[6.2, 2.05, -3.4], [6.2, 0.4, -3.9], [5.6, -1.9, -4.2], [4.9, -4.0, -3.7]];
const DIAG = [[7.2, -0.6, 0.6], [7.2, -1.0, -0.2], [7.0, -2.4, -0.8], [6.2, -4.6, -1.1], [5.7, -6.0, -1.0]], AMB = [[-5.4, -1.6, -1.2], [-4.5, -3.0, -1.6], [-2.6, -4.8, -1.7], [-0.4, -6.0, -1.7], [1.2, -6.6, -1.5]], PLV = [[0.3, 0.6, -4.8], [1.7, 0.85, -4.9], [2.9, 0.1, -5.0], [3.6, -1.6, -4.8], [4.0, -3.4, -4.2]];
const TRACKS = [PDA, OM1, OM2, DIAG, AMB, PLV];

export async function buildDetail(ctx, name) {
  const S = chambers(), { lvC, rvC, raC, laC, lvO, rvO, aoIn, ptIn, tri, mit, aov, puv } = S;
  ctx.set({ view: { az: -8, el: 8 } });
  const EX = { up: [0.4, 4.6, 0], pulm: [0.6, 5.6, 4.2], ra: [-4.6, 1.6, 0], la: [3.4, 3.0, -1.6], valv: [0, 0, 6.5], cond: [0, 0, 11], wall: [0, -3.2, -4.6], epi: [0, -3.2, -9.4], endo: [0, -3.2, 0] };
  const EXP = { aorta: EX.up, 'valve-aortic': EX.up, 'pulm-trunk': EX.pulm, 'valve-pulm': EX.pulm, svc: [-4.6, 5.0, 0], ivc: [-5.4, -2.6, -1.5], ra: EX.ra, la: EX.la, 'septum-ia': [-1.0, 2.4, -1.0], 'pulm-veins': [2.2, 3.0, -6.4], 'valve-mitral': EX.valv, 'valve-tricuspid': EX.valv, chordae: EX.valv, papillary: EX.valv, 'sa-node': EX.cond, 'av-node': EX.cond, his: EX.cond, lv: EX.endo, rv: EX.endo, 'septum-iv': EX.wall, myocardium: EX.wall, epicardium: EX.epi, 'coronary-l': EX.epi, 'coronary-r': EX.epi, 'coronary-sinus': EX.epi };
  const put = (id, g, o = {}, first) => { const anim = animate(g, BEAT, first); o = { explode: EXP[id.slice(6)], ...o }; if (o.anim) anim.push(...[].concat(o.anim)); ctx.add(id, g, { ...o, anim: anim.length ? anim : undefined }); };
  // ── палитра
  const C = { cut: hx('#96343A'), cutD: hx('#6F2026'), outer: hx('#A03E3C'), lv: hx('#CE5450'), lvD: hx('#8A2426'), lvL: hx('#F4A894'), rv: hx('#91556F'), rvD: hx('#47203A'), rvL: hx('#D0A3B8'), ra: hx('#94627F'), raL: hx('#D2AEC2'), la: hx('#CF5A50'), laL: hx('#F0A590'), ivory: hx('#E8D9C0'), fat: hx('#F2BE72'), fatD: hx('#D08F45') };
  // ── рельеф эндокарда: >0 — внутрь полости
  const relL = (x, y, z, d) => { if (d > 0.35 || d < -0.75) return 0; const sept = smooth(3.2, 2.0, x) * smooth(-2.6, -0.6, y), A = mix(0.05, 0.36, smooth(0.6, -3.4, y)) * (1 - 0.75 * sept) * smooth(1.4, 0.2, y), w = 0.3 * noise(x * 0.6, y * 0.6, z * 0.6 + 4); return A * (0.78 * billow(x * 1.35 + w, y * 0.4 + 3.1, z * 1.35 + w) + 0.3 * billow(x * 2.7, y * 0.9, z * 2.7 + 9)); };
  const relR = (x, y, z, d) => { if (d > 0.3 || d < -0.75) return 0; const a = 0.8 * x - 0.6 * y, b = 0.6 * x + 0.8 * y, A = 0.36 * smooth(0.9, -1.4, y) * smooth(-0.2, 1.2, tri(x, y, z)), w = 0.35 * noise(x * 0.5, y * 0.5 + 7, z * 0.5); return A * (0.8 * billow(b * 1.15 + w, a * 0.36 + 1.3, z * 1.15 - w) + 0.3 * billow(b * 2.4 + 5, a * 0.8, z * 2.4)); };
  const relA = (x, y, z, d) => {
    if (d > 0.3 || d < -0.6) return 0; const au = smooth(-3.9, -3.3, x) * smooth(3.6, 4.2, y), ph = Math.atan2(-(z + 1.35), x + 5.1) * 57.3, p = ph < -90 ? ph + 360 : ph, m = Math.max(au, smooth(106, 116, p) * smooth(0.9, 1.9, y) * smooth(5.3, 4.6, y)), cr = Math.exp(-(((p - 104) / 5.5) ** 2)) * smooth(0.7, 1.5, y) * smooth(5.4, 4.8, y);
    let h = 0.2 * cr; if (m > 0.01) { const t = au > 0.5 ? x * 1.9 + z * 0.8 : y * 1.55 + (p - 104) * 0.006 + 0.45 * noise(x * 0.7, y * 0.7, z * 0.7); h += m * 0.17 * Math.pow(Math.abs(Math.sin(Math.PI * t)), 0.75); } return h;
  };
  const lvT = (x, y, z) => { const d = lvC(x, y, z); return d + relL(x, y, z, d); }, rvT = (x, y, z) => { const d = rvC(x, y, z); return d + relR(x, y, z, d); };
  const raT = (x, y, z) => { const d = raC(x, y, z); return d + relA(x, y, z, d); };
  // ── тела, уступающие место друг другу
  const aoO = (x, y, z) => smax(aoIn(x, y, z) - 0.22, -aov(x, y, z), 0.03), ptO = (x, y, z) => smax(ptIn(x, y, z) - 0.2, -S.puvL(x, y, z), 0.03);
  const raO = (x, y, z) => smax(raC(x, y, z) - 0.25, tri(x, y, z), 0.05), laO = (x, y, z) => smax(laC(x, y, z) - 0.28, mit(x, y, z), 0.05);
  const vO = (x, y, z) => smin(lvO(x, y, z), rvO(x, y, z), 0.5);
  /** срез: основная плоскость, а для артериального конуса — поднимающаяся поверхность zcut */
  const cutZ = (x, y, z) => z, TL = 0.17, TR = 0.15, EP = 0.08;                                // толщина эндокардиальных слоёв и выступ эпикарда
  const cutV = (x, y, z) => { const t = smooth(0.7, 1.0, x + 0.12 * (y - 1)) ; return y < 0.3 ? z : z - zcut(y) * (1 - t); };
  const V = [-5.6, -7.4, -5.1, 7.1, 4.5, 2.2], H = 0.095;
  // ── волокна миокарда: v вдоль стенки (по длинной оси, к эпикарду — косо), u — глубина + дуга
  const fold = a => (a < -Math.PI / 2 ? -a : a);                                              // спереди азимут зеркален: на плоскости среза нет шва текстуры
  const fib = (x, y, z, nx, ny, nz, flat) => { if (flat) { const a = lvC(x, y, z), b = rvC(x, y, z), w = smooth(-0.25, 0.25, lvO(x, y, z) - b - 0.1); return [1.7 * mix(a, 1.15 - b, w), mix(-y, 0.8 * x - 0.6 * y, w)]; } const L = lvO(x, y, z) < rvC(x, y, z) + 0.1 && y < 2.4; if (L) { const [xa, za] = LVX(y), th = fold(Math.atan2(x - xa, -(z - za) + 1e-4)), al = 0.7 * smooth(-0.1, -1.2, z), a = th * 2.4, s = -y, c = Math.cos(al), q = Math.sin(al); return [a * c - s * q + lvC(x, y, z) * 1.5 * smooth(-0.9, -0.15, z), s * c + a * q]; } if (y > 0.6) return [x + rvC(x, y, z) * 1.5, y + z * 0.5]; const a = 0.8 * x - 0.6 * y, b = 0.6 * x + 0.8 * y, th = fold(Math.atan2(b + 2.6, -(z + 0.8) + 1e-4)); return [th * 2.2 + rvC(x, y, z) * 1.5 * smooth(-0.9, -0.15, z), a]; };
  const fascia = (x, y, z) => 0.012 * noise(x * 5, y * 1.6, z * 5);
  const sept = (x, y, z) => { const [xa] = LVX(y); return smax(smax((x - xa) * 0.85 - (z + 1.2) * 0.5 + 0.25, -(y + 5.75 + 0.45 * (x - 2.2)), 0.15), lvO(x, y, z) - 0.02 - 0.4 * smooth(0.2, 1.0, y), 0.1) + smooth(2.15, 2.4, y) * 0.8; };
  const others = (x, y, z) => Math.min(raO(x, y, z), laO(x, y, z), aoO(x, y, z), ptO(x, y, z)) - 0.03;
  const muscle = (x, y, z) => { const v = vO(x, y, z) + 0.1; if (v > 0.6) return v; const m = Math.min(lvC(x, y, z) - TL, rvC(x, y, z) - TR); return smax(v, -(y > -1.6 ? Math.min(m, others(x, y, z), y > 2.15 && x < 1 ? aoIn(x, y, z) - 0.75 : 9) : m) - 0.015, 0.05); };   // слои заходят друг под друга на 0.15 мм — на срезе нет щелей
  const fibr = (x, y, z) => (y < 1.2 ? 0 : 0.85 * smooth(0.5, 0.2, Math.min(Math.abs(aov(x, y, z)), Math.abs(mit(x, y, z)) + (z < -1.6 ? 1 : 0)))) * smooth(5.4, 4.6, x) * smooth(0.2, 0.7, x), cutC = (x, y, z) => { const n = 0.5 + 0.5 * fbm(x * 1.7, y * 1.7, z * 1.7, 2), d = Math.min(lvC(x, y, z), rvC(x, y, z)); return mixC(mixC(mixC(C.cut, C.cutD, 0.6 * n), hx('#B9605C'), 0.3 * smooth(0.5, 0.05, d)), C.ivory, fibr(x, y, z)); },
    muscleC = (x, y, z, nx, ny, nz, flat) => (flat ? cutC(x, y, z) : mixC(mixC(C.outer, C.cutD, 0.3 * (0.5 + 0.5 * fbm(x * 1.7, y * 1.7, z * 1.7, 2))), C.ivory, fibr(x, y, z)));
  await ctx.step('Миокард');
  put('heart.myocardium', carve((x, y, z) => { const d = muscle(x, y, z); return d > 0.6 ? d : smax(d, -sept(x, y, z) - 0.008, 0.04); }, { bounds: V, cell: H, cut: cutV, color: muscleC, uv: fib, bump: fascia, ao: { r: 1, k: 0.5 } }), { mat: 'heart', color: '#ffffff', uv: true, ts: 0.4, ta: 0.55, pin: [6.0, -1.2, 0] });
  await ctx.step('Перегородка');
  put('heart.septum-iv', carve((x, y, z) => { const d = sept(x, y, z); return d > 0.6 ? d : smax(d - 0.008, muscle(x, y, z), 0.04); }, { bounds: [-0.4, -6.9, -5.1, 4.6, 2.6, 0.4], cell: H, cut: cutV, color: (x, y, z, nx, ny, nz, flat) => mixC(muscleC(x, y, z, nx, ny, nz, flat), C.ivory, 0.85 * smooth(0.75, 1.25, y)), uv: fib, bump: fascia, ao: { r: 1, k: 0.4 } }), { mat: 'heart', color: '#ffffff', uv: true, ts: 0.4, ta: 0.55, pin: [1.75, -2.6, 0] });
  await ctx.step('Эндокард желудочков');
  const lineC = (f, base, dark, light, rim) => (x, y, z, nx, ny, nz, flat, edge) => { const d = f(x, y, z); if (flat) return edge ? rim : cutC(x, y, z); const n = 0.5 + 0.5 * noise(x * 1.3, y * 1.3, z * 1.3 + 3); return mixC(mixC(base, dark, smooth(-0.12, 0.12, d)), light, 0.7 * smooth(-0.1, -0.34, d) + 0.14 * n); };
  const vLim = (x, y, z) => smax(vO(x, y, z), -others(x, y, z), 0.05);
  const lineL = lineC(lvC, C.lv, C.lvD, C.lvL, hx('#EBB3A2')), lineR = lineC(rvC, C.rv, C.rvD, C.rvL, hx('#CFA2B4'));
  put('heart.lv', carve((x, y, z) => { const d = lvC(x, y, z); return d > 0.7 ? d : smax(smax(d - TL, -(d + relL(x, y, z, d)), 0.05), vLim(x, y, z), 0.05); }, { bounds: [0.6, -6.4, -3.5, 6.7, 2.6, 0.3], cell: 0.08, lip: 1.5, cut: cutZ, rim: (x, y, z) => { const d = lvC(x, y, z); return 0.045 - d - relL(x, y, z, d); }, uv: fib, color: (x, y, z, a, b, c, flat, edge) => mixC(lineL(x, y, z, a, b, c, flat, edge), hx('#F2B9AC'), flat ? 0 : 0.6 * smooth(0.9, 2.0, y - 0.25 * (x - 1.8))), ao: { r: 1.1, k: 0.75 }, cavity: 0.25 }), { mat: 'heart', color: '#ffffff', uv: true, ts: 0.4, ta: 0.3, tb: 0.05, rough: 0.34, cc: 0.4, pin: [4.6, -2.6, -2.3] });
  put('heart.rv', carve((x, y, z) => { const d = rvC(x, y, z); return d > 0.7 ? d : smax(smax(d - TR, -(d + relR(x, y, z, d)), 0.05), vLim(x, y, z), 0.05); }, { bounds: [-5.4, -6.5, -3.4, 2.8, 4.5, 2.2], cell: 0.085, lip: 1.5, cut: cutV, rim: (x, y, z) => { const d = rvC(x, y, z); return 0.045 - d - relR(x, y, z, d); }, uv: fib, color: lineR, ao: { r: 1.1, k: 0.7 }, cavity: 0.25 }), { mat: 'heart', color: '#ffffff', uv: true, ts: 0.4, ta: 0.3, tb: 0.05, rough: 0.38, cc: 0.3, pin: [-2.4, -2.0, -2.6] });
  await ctx.step('Предсердия');
  const atC = (f0, base, light, th, ch, out = () => C.outer) => (x, y, z, nx, ny, nz, flat, edge) => { const q = f0(x, y, z), d = ch(x, y, z) < 0.05 ? Math.min(q, 0) : q, c = flat && !edge ? 1 : 0, inn = smooth(th * 0.75, th * 0.35, d), n = 0.5 + 0.5 * noise(x * 1.1, y * 1.1, z * 1.1); return mixC(mixC(mixC(out(x, y, z), hx('#C4766A'), 0.35 * n), mixC(base, light, 0.75 * smooth(0.0, -0.2, d) + 0.2 * n), inn), mixC(C.cut, hx('#BC6664'), 0.25 + 0.2 * n), c); };
  const pvTrim = (x, y, z) => Math.max(x - 6.7, -3.5 - x), laW = (x, y, z) => { const d = laC(x, y, z); return smin(d - 0.28, smax(S.pvC(x, y, z) - 0.2, pvTrim(x, y, z), 0.02), 0.05); };
  const iaD = (x, y, z) => { const a = raC(x, y, z), b = laC(x, y, z); return smax(smax(-a, -b, 0.05), (a + b - 1.0) * 0.5, 0.08); };
  const iaOut = (x, y, z) => (1.0 - raC(x, y, z) - laC(x, y, z)) * 0.5 - 0.01;                    // где стенки предсердий уступают место перегородке
  const F0 = [-2.95, 3.0, -2.75], Fn = norm([-0.72, 0, 0.69]);
  const fossa = (x, y, z) => { const p = [x - F0[0], (y - F0[1]) / 1.3, z - F0[2]], w = dot(p, Fn), r = Math.sqrt(Math.max(0, dot(p, p) - w * w)); return Math.abs(w) > 0.9 ? 0 : 0.2 * smooth(0.62, 0.45, r) - 0.13 * Math.exp(-(((r - 0.76) / 0.15) ** 2)) * (y > 2.6 ? 1 : 0.45); };
  put('heart.ra', carve((x, y, z) => { const d = raC(x, y, z); return d > 0.8 ? d : smax(smax(smax(smax(d - 0.25, tri(x, y, z), 0.04), -Math.min(d + relA(x, y, z, d), S.svcC(x, y, z), S.ivcC(x, y, z), S.csC(x, y, z)), 0.06), -Math.min(aoO(x, y, z), ptO(x, y, z)) + 0.03, 0.04), iaOut(x, y, z), 0.04); }, { bounds: [-7.6, -1.6, -4, -1.2, 6.2, 0.3], cell: 0.085, lip: 1.4, cut: cutZ, rim: (x, y, z) => { const d = raC(x, y, z); return 0.045 - Math.min(d + relA(x, y, z, d), S.svcC(x, y, z), S.ivcC(x, y, z)); }, color: atC(raC, C.ra, C.raL, 0.25, (x, y, z) => Math.min(S.svcC(x, y, z), S.ivcC(x, y, z), S.csC(x, y, z))), ao: { r: 1.3, k: 0.65 }, cavity: 0.2 }), { mat: 'heart', color: '#ffffff', tex: 'organ', ts: 0.3, ta: 0.3, tb: 0.06, rough: 0.28, cc: 0.55, pin: [-5.0, 2.6, -3.2] });
  put('heart.la', carve((x, y, z) => { const d = laC(x, y, z), w = laW(x, y, z); return w > 0.6 ? w : smax(smax(smax(smax(w, mit(x, y, z), 0.04), -Math.min(d + (d > -0.4 ? 0.1 * smooth(6.1, 6.6, x) * smooth(4.6, 5, y) * Math.abs(Math.sin(4.4 * (x * 0.6 + y))) : 0), S.pvC(x, y, z)), 0.1), -Math.min(aoO(x, y, z), ptO(x, y, z), raC(x, y, z) - 0.02) + 0.03, 0.04), iaOut(x, y, z), 0.04); }, { bounds: [-3.8, 1.8, -5.6, 8.5, 7.0, 0.3], cell: 0.1, lip: 1.3, cut: cutZ, rim: (x, y, z) => 0.045 - Math.min(laC(x, y, z), S.pvC(x, y, z)), color: atC(laC, C.la, C.laL, 0.28, S.pvC, (x, y, z) => mixC(C.outer, hx('#CF3B38'), smooth(1.5, 0.1, -pvTrim(x, y, z)) * smooth(0.5, 0.15, S.pvC(x, y, z)))), ao: { r: 1.3, k: 0.6 }, cavity: 0.2 }), { mat: 'heart', color: '#ffffff', tex: 'organ', ts: 0.3, ta: 0.3, tb: 0.06, rough: 0.28, cc: 0.55, pin: [4.7, 4.4, -3.4] });
  put('heart.septum-ia', carve((x, y, z) => { const d = iaD(x, y, z); return d > 0.6 ? d : smax(d, -(raC(x, y, z) - fossa(x, y, z) - 0.02), 0.05); }, { bounds: [-5, 0.8, -5, -0.4, 5.2, -0.8], cell: 0.07, lip: 1.5, color: (x, y, z) => { const f = fossa(x, y, z); return mixC(mixC(hx('#A8648A'), C.raL, 0.4), hx('#E3B7B4'), smooth(0.03, 0.18, f)); }, ao: { r: 0.9, k: 0.7 }, cavity: 0.3 }), { mat: 'heart', color: '#ffffff', tex: 'organ', ts: 0.3, ta: 0.3, tb: 0.06, rough: 0.28, cc: 0.55, pin: F0 });
  await ctx.step('Крупные сосуды');
  const vesC = (f, out, inn, cut, th) => (x, y, z, nx, ny, nz, flat) => (flat ? cut : mixC(out, inn, smooth(th * 0.6, th * 0.3, f(x, y, z))));
  const red = [hx('#CF3B38'), hx('#E9A79B'), hx('#F6DCD0')], blue = [hx('#4C74B8'), hx('#A5B8E0'), hx('#D6E0F4')], blue2 = [hx('#446EAE'), hx('#93A8D6'), hx('#CBD8F0')];
  const aoEnd = (x, y, z) => Math.max(y - 10.5 + 0.12 * x, y < 7.2 && z < -4 ? 6.1 - y : -1), xEnd = (x, y, z) => Math.max(x - 8.6, -7.6 - x);
  put('heart.aorta', carve((x, y, z) => { const d = aoIn(x, y, z); return d > 0.8 ? d : smax(smax(d - 0.22, -d, 0.05), -aov(x, y, z), 0.03); }, { bounds: [-1.8, 1.6, -7, 5, 10.7, 0.3], cell: 0.11, cut: (x, y, z) => Math.max(z, aoEnd(x, y, z)), color: vesC(aoIn, ...red, 0.22), ao: { r: 1.2, k: 0.6 } }), { mat: 'artery', color: '#ffffff', uv: false, tex: 'vessel', ts: 0.25, ta: 0.16, tb: 0.12, pin: [0.2, 6.6, -0.1] });
  put('heart.pulm-trunk', carve((x, y, z) => { const d = ptIn(x, y, z); return d > 0.8 ? d : smax(smax(smax(d - 0.2, -d, 0.05), -S.puvL(x, y, z), 0.03), -aoO(x, y, z) + 0.03, 0.03); }, { bounds: [-7.8, 3.4, -5.6, 8.8, 8.8, 3.4], cell: 0.115, cut: (x, y, z) => Math.max(z - zcut(y), xEnd(x, y, z)), color: vesC(ptIn, ...blue, 0.2), ao: { r: 1.2, k: 0.6 } }), { mat: 'vein', color: '#ffffff', uv: false, tex: 'vessel', ts: 0.25, ta: 0.16, tb: 0.12, pin: [1.0, 6.7, 2.7] });
  for (const [id, f, lim, b, pin] of [['heart.svc', S.svcC, y => y - 8.3, [-6, 4, -2.4, -3, 8.5, 0.3], [-5.3, 7.2, -0.1]], ['heart.ivc', S.ivcC, y => -3.7 - y, [-7.5, -3.9, -4.5, -3.9, 2.3, 0], [-6.1, -2.6, -1.7]]])
    put(id, carve((x, y, z) => { const d = f(x, y, z); return d > 0.8 ? d : smax(smax(d - 0.18, -d, 0.05), 0.2 - vO(x, y, z), 0.05); }, { bounds: b, cell: 0.09, cut: (x, y, z) => { const c = Math.max(z, lim(y)); return y > 6.4 || y < -1 ? c : Math.max(c, 0.24 - raC(x, y, z)); }, color: vesC(f, ...blue2, 0.18), ao: { r: 1, k: 0.6 } }), { mat: 'vein', color: '#ffffff', uv: false, tex: 'vessel', ts: 0.25, ta: 0.16, tb: 0.12, pin });
  put('heart.pulm-veins', carve((x, y, z) => { const d = S.pvC(x, y, z); return d > 0.8 ? d : smax(smax(d - 0.2, -d, 0.05), -Math.min(laC(x, y, z) - 0.3, raC(x, y, z) - 0.28, ptO(x, y, z) - 0.03), 0.05); }, { bounds: [-7.8, 1.2, -6, 8.8, 7, -0.6], cell: 0.11, cut: (x, y, z) => Math.max(xEnd(x, y, z), -pvTrim(x, y, z) - 0.04), color: vesC(S.pvC, ...red, 0.2), ao: { r: 0.9, k: 0.6 } }), { mat: 'artery', color: '#ffffff', uv: false, tex: 'vessel', ts: 0.25, ta: 0.16, tb: 0.12, pin: [7.6, 5.2, -2.2] });
  await ctx.step('Эпикард и жир');
  const env = (x, y, z) => { const v = vO(x, y, z); return Math.min(smin(smin(v, smin(raO(x, y, z), laO(x, y, z), 0.8), 2.1), y < 4.8 ? aoO(x, y, z) : 9, 1.5), smin(lvO(x, y, z), rvO(x, y, z), 2.0)) + 0.13; };
  const skin0 = (x, y, z) => vO(x, y, z) - EP, bed = p => { const q = p.map(a => project(skin0, a, 0, 24)); let r = spline(q, 26); for (let k = 0; k < 2; k++) r = relaxP(r, 3).map(a => project(skin0, a, 0, 8)); return r; };
  const beds = TRACKS.map(bed), normal = p => { const e = 0.05, f = V3(skin0), c = f(p); return norm([f([p[0] + e, p[1], p[2]]) - c, f([p[0], p[1] + e, p[2]]) - c, f([p[0], p[1], p[2] + e]) - c]); };
  const track = (p, i) => { const N = p.map(normal), at = t => N[Math.round(t * (N.length - 1))]; return sweep(p, t => { const w = mix(0.62, 0.16, Math.pow(t, 0.8)) * (1 + 0.45 * noise(t * 5 + i * 3.7, i, 2)) * smooth(1.02, 0.86, t); return [Math.max(0.05, w), 0.24 * w + 0.1]; }, { raw: true, far: 0.7, n: at }); }, tracks = beds.map(track), fatV = (x, y, z) => { let d = 1; for (const t of tracks) d = Math.min(d, t(x, y, z)); return d; };
  const lump = (x, y, z) => 0.05 * noise(x * 1.6, y * 1.6, z * 1.6) + 0.03 * noise(x * 3.4, y * 3.4, z * 3.4);
  put('heart.epicardium', carve((x, y, z) => { const v = vO(x, y, z); return v > 0.8 || v < -0.6 ? Math.abs(v) - 0.1 : smax(smax(v - EP, -v - 0.12, 0.02), Math.max(y > -1.8 ? -others(x, y, z) : -1, (y > 1.6 ? 0.95 : 0.42) - aoIn(x, y, z), y > 0.8 ? 0.42 - lvC(x, y, z) : -1), 0.08); }, { bounds: [-5.8, -7.6, -5.3, 7.3, 4.5, 2.2], cell: 0.1, lip: 1.4, cut: cutV, rim: (x, y, z) => vO(x, y, z) - 0.015, color: (x, y, z, nx, ny, nz, flat, edge) => (flat ? (edge ? hx('#EFCB9C') : cutC(x, y, z)) : mixC(hx('#A93F3C'), hx('#CF8070'), 0.5 * (0.5 + 0.5 * fbm(x * 0.8, y * 0.8, z * 0.8, 3)))), uv: fib, bump: fascia, ao: { r: 1.4, k: 0.5 } }), { mat: 'heart', color: '#ffffff', uv: true, ts: 0.3, ta: 0.28, tb: 0.12, cc: 0.65, rough: 0.27, pin: [6.4, -2.4, -0.6] });
  put('heart.epicardium', carve((x, y, z) => { if (z > 1.4) return z - 0.6; if (y > 3 && z < -1.4) return Math.min(y - 2.5, -0.9 - z); const v0 = vO(x, y, z); if (v0 < -0.35 && y < 1.4) return -v0; const e = v0 < 0.6 && z < 0.4 ? smin(env(x, y, z), fatV(x, y, z), 0.3) : Math.min(env(x, y, z), Math.max(v0, z) - 0.3); return e > 0.6 ? e : smax(Math.max(e - lump(x, y, z), y > 3 && z < -1.4 ? 9 : -9), -Math.min(y < 2.5 && x > 0 ? lvC(x, y, z) - 0.5 : 9, y > 2.15 && x < 1 ? Math.min(smax(v0 - EP, 0.77 - aoIn(x, y, z), 0.05), rvC(x, y, z) - 0.19) : v0 - EP, others(x, y, z), S.svcC(x, y, z) - 0.21, S.ivcC(x, y, z) - 0.21, S.pvC(x, y, z) - 0.21), 0.1); }, { bounds: [-6.6, -7.2, -5.6, 7.5, 5.2, 1.2], cell: 0.115, lip: 1.2, cut: (x, y, z) => z - 0.6 * zcut(y) * smooth(1.1, 0.6, x) * smooth(-0.8, -0.2, x), color: (x, y, z) => mixC(C.fat, C.fatD, 0.6 * smooth(-0.3, 0.6, noise(x * 1.2, y * 1.2, z * 1.2))), ao: { r: 0.9, k: 0.6 } }), { mat: 'fat', color: '#ffffff', ts: 0.75, ta: 0.34, tb: 0.2 });
  await detailInner(ctx, S, put, C, { lvT, rvT, raT, vO });
  await detailVessels(ctx, S, put, C, { lvT, rvT, raT, vO, env, raO, laO, fatV, cutV, bed, normal });
}

const D2R = Math.PI / 180;
/** Кольцо АВ-клапана и точка на нём. */
const avFrame = v => { const A = v.A, W = [0, 0, -1], U = norm(cross(A, W)); const u = U[0] < 0 ? mul(U, -1) : U; return { ...v, U: u, W, ring: (th, k = 1, h = 0) => add(add(v.o, mul(A, h + 0.07 * Math.cos(2 * th))), add(mul(u, v.rx * k * Math.cos(th)), mul(W, v.rz * k * Math.sin(th)))) }; };
/** Створка АВ-клапана: диастола (открыта, свисает в желудочек) → систола (сомкнута куполом). coap(u) — точка линии смыкания. */
function avLeaflet(F, c, span, L, o) {
  const f = (u, v) => {                                                                        // u −1..1 поперёк, v 0..1 от кольца к краю
    const th = (c + u * span) * D2R, e = Math.abs(u), sc = o.scallops ? 1 - 0.2 * Math.pow(Math.abs(Math.sin(1.5 * Math.PI * u + (o.scallops % 2 ? Math.PI / 2 : 0))), 6) : 1, l = L * (1 - 0.7 * Math.pow(e, 2.8)) * sc;
    const root = F.ring(th, 1.03), inw = norm(sub(F.ring(th, 0.5), F.ring(th, 1))), rip = 0.07 * v * v * Math.sin(th * 9 + 1.3) + 0.03 * v * Math.sin(th * 17);
    const open = add(add(root, mul(F.A, l * (0.96 * v - 0.06 * Math.sin(Math.PI * v)))), mul(inw, l * (0.2 * Math.sin(Math.PI * Math.min(1, v * 0.75)) + (o.lean || 0) * v) + rip));
    const K = o.coap(u), w = clamp(v / 0.76), t = Math.pow(w, 0.92), bow = Math.sin(Math.PI * Math.pow(w, 0.8)) * 0.16 * L * (1 - e * e), lip = Math.max(0, v - 0.76) * l * 0.95;
    const shut = add(add(add(lerp3(root, K, t), mul(F.A, bow * 0.35 + 0.16 * w * w)), mul(F.A, lip)), mul(inw, -0.045 * smooth(0.6, 0.85, v)));
    return [open, shut];
  };
  return { f, sheet: gridSheet(o.nu || 34, 14, (a, b) => { const u = a * 2 - 1, [p, q] = f(u, b), e = Math.abs(u); return { p, q, c: mixC(mixC(hx('#D68672'), hx('#F4D0B8'), smooth(0.02, 0.5, b)), hx('#FFEAD6'), smooth(0.75, 0.95, b)), h: mix(0.11, 0.055, smooth(0, 0.35, b)) + 0.045 * smooth(0.72, 0.92, b) * (1 - 0.4 * e) }; }) };
}
/** Полулунная заслонка: диастола (сомкнута, «ласточкино гнездо») → систола (прижата к стенке). */
function cusp(F, R, wallF, c, H) {
  const dir = a => add(mul(F.U, Math.cos(a)), mul(F.W, Math.sin(a))), up = h => add(F.o, mul(F.A, h));
  const wallR = (a, h) => { let lo = R * 0.6, hi = R * 1.7; const d = dir(a), b = up(h); for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2, p = add(b, mul(d, m)); if (wallF(p[0], p[1], p[2]) < 0) lo = m; else hi = m; } return lo; };
  const nu = 30, att = Array.from({ length: nu + 1 }, (_, i) => { const u = i / nu * 2 - 1, e = Math.abs(u), a = (c + u * 59) * D2R, h = 0.05 + H * Math.pow(e, 2.3); return add(up(h), mul(dir(a), wallR(a, h) + 0.02)); });
  return gridSheet(nu, 14, (s, v) => {
    const u = s * 2 - 1, e = Math.abs(u), P0 = att[Math.round(s * nu)], a1 = (c + Math.sign(u) * 60) * D2R, rad = R * 1.0 * Math.pow(e, 0.9), h1 = H * (0.6 + 0.4 * Math.pow(e, 1.8));
    const P1 = add(add(up(h1), mul(dir(a1), rad)), mul(dir(c * D2R), 0.035)), bow = Math.pow(Math.sin(Math.PI * Math.pow(v, 0.8)), 0.9) * (1 - e * e);
    const p = add(lerp3(P0, P1, v), add(mul(F.A, -0.24 * R * bow), mul(dir(c * D2R), 0.1 * R * bow)));
    const a2 = (c + u * 55) * D2R, P2 = add(up(H * (0.93 + 0.07 * e) - 0.05 * (1 - e)), mul(dir(a2), R * (0.8 + 0.16 * e * e * e))), q = add(lerp3(P0, P2, v), mul(dir(a2), 0.07 * R * Math.sin(Math.PI * v)));
    return { p, q, c: mixC(mixC(hx('#D88B78'), hx('#F4CDB6'), smooth(0, 0.4, v)), hx('#FFE8D4'), smooth(0.8, 0.97, v)), h: mix(0.1, 0.05, smooth(0, 0.25, v)) + 0.075 * Math.exp(-((u / 0.13) ** 2) - (((1 - v) / 0.13) ** 2)) + 0.02 * smooth(0.85, 1, v) };
  });
}

async function detailInner(ctx, S, put, C, { lvT, rvT }) {
  await ctx.step('Клапаны');
  const front0 = p => p[2] + 0.02, lim = g => p => { const d = g(p); return d > 0 ? [p[0], p[1], p[2] - d] : p; };
  const tendon = { mat: 'ligament', color: '#ffffff', tex: 'organ', ts: 0.6, ta: 0.14, tb: 0.04, rough: 0.3, cc: 0.5, sheen: 0.4, sheenC: '#FFD9C0' };
  // ── полулунные
  for (const [id, v, f, rot, dz] of [['heart.valve-aortic', AOV, S.aoIn, 30, 0.43], ['heart.valve-pulm', PUV, S.ptIn, 30, 9]]) {
    const F = valveFrame(v.o, v.A), H = v.R * 1.12, n = mul(F.W, -1), fr = p => dot(sub(p, v.o), n) - dz, L = p => { const d = fr(p); return d > 0 ? add(p, mul(n, -d)) : p; };
    const [g, m] = mergeM([0, 120, 240].map(c => { const s = clipSheet(cusp(F, v.R, f, rot + c, H), fr); return s.T.length > 60 && thicken(s, L); }));
    put(id, g, { ...tendon, pin: F.at(v.R * 0.55, 60 * D2R, v.R * 0.5) }, [['semilunar', m]]);
  }
  // ── створчатые
  const M = avFrame(MIT), T = avFrame(TRI), chord = [], line = (a, b, bend) => u => add(lerp3(a, b, (u + 1) / 2), mul(bend, 1 - u * u));
  const mC = [118, 242].map(a => M.ring(a * D2R, 0.86, 0.12)), mK = line(mC[0], mC[1], add(mul(M.U, 0.62), mul(M.A, 0.12)));
  const ant = avLeaflet(M, 180, 62, 2.15, { coap: mK, lean: 0.02 }), post = avLeaflet(M, 0, 118, 1.35, { coap: u => mK(-u), scallops: 1, lean: 0.1, nu: 54 });
  const tc = T.ring(0, 0, 0.35), tk = (c, sp) => u => lerp3(tc, T.ring((c + Math.sign(u) * sp) * D2R, 0.9, 0.12), Math.pow(Math.abs(u), 0.9));
  const sep = avLeaflet(T, 12, 55, 1.45, { coap: tk(12, 55), lean: 0.12, scallops: 1 }), pos = avLeaflet(T, 105, 38, 1.6, { coap: tk(105, 38), lean: 0.12, scallops: 2 }), an = avLeaflet(T, 203, 60, 2.0, { coap: tk(203, 60), lean: 0.06 });
  const ringG = (F, a0, a1) => { const pts = []; for (let i = 0; i <= 60; i++) pts.push(F.ring(mix(a0, a1, i / 60) * D2R, 1.05, -0.02)); const p = keepPath(pts, front0), g = tube(p, 0.085, { raw: true, radial: 8, color: () => hx('#EAD8BE') }); return [g, new Float32Array(g.attributes.position.count * 3)]; };
  for (const [id, F, L, pin] of [['heart.valve-mitral', M, [ant, post]], ['heart.valve-tricuspid', T, [sep, pos, an]]]) {
    const [g, m] = mergeM([...L.map(l => thicken(clipSheet(l.sheet, front0), lim(front0))), ringG(F, -80, 260)]); const [pp] = L[0].f(id.endsWith('mitral') ? 0.25 : 0.2, 0.6);
    put(id, g, { ...tendon, pin: pp }, [['av', m]]);
  }
  await ctx.step('Сосочковые мышцы и хорды');
  // ── сосочковые мышцы: [путь основание→верхушка, радиусы]
  const LP = [[[[5.5, -3.55, -1.0], [5.1, -2.5, -1.05], [4.9, -1.45, -1.05]], [0.62, 0.46, 0.17]], [[[5.35, -3.3, -1.6], [5.0, -2.3, -1.65], [4.8, -1.35, -1.5]], [0.5, 0.36, 0.14]], [[[3.2, -4.1, -2.35], [3.45, -2.9, -2.2], [3.7, -1.75, -1.75]], [0.6, 0.46, 0.17]], [[[2.75, -3.6, -2.2], [3.0, -2.5, -2.15], [3.2, -1.55, -1.8]], [0.5, 0.36, 0.14]]];
  const RP = [[[[-0.75, -4.5, -1.0], [-1.15, -3.5, -1.0], [-1.5, -2.45, -1.0]], [0.6, 0.44, 0.17]], [[[-0.4, -4.3, -1.4], [-0.8, -3.35, -1.4], [-1.1, -2.5, -1.3]], [0.46, 0.34, 0.14]], [[[-3.0, -3.2, -2.6], [-2.85, -2.5, -2.25], [-2.7, -1.8, -1.85]], [0.46, 0.34, 0.14]], [[[0.75, -1.25, -1.25], [0.3, -1.15, -1.2], [-0.15, -0.95, -1.15]], [0.24, 0.17, 0.1]]];
  const bandP = [[1.6, -2.95, -0.75], [0.75, -3.4, -0.65], [-0.2, -4.0, -0.75], [-0.9, -4.45, -1.0]], band = sweep(bandP, [[0.42, 0.26], [0.25, 0.17], [0.25, 0.17], [0.42, 0.28]], { seg: 14, far: 1 });
  const strands = [[[2.9, -4.6, -1.4], [3.9, -4.3, -1.1], [5.0, -4.4, -1.2]], [[2.9, -3.7, -0.8], [3.6, -4.3, -0.65], [4.7, -4.5, -0.9]], [[2.6, -2.3, -1.2], [3.1, -3.3, -1.6], [3.3, -3.9, -2.1]]].map(p => sweep(p, radii(0.2, 0.05, 0.05, 0.18), { seg: 10, far: 0.8 }));
  const stR = [[[-2.4, -3.6, -1.0], [-1.7, -3.7, -0.9], [-1.0, -4.1, -1.0]], [[0.9, -4.0, -1.6], [0.3, -4.5, -1.4], [-0.3, -5.0, -1.2]], [[1.1, -2.0, -1.6], [0.2, -2.9, -1.9], [-0.9, -3.5, -2.4]]].map(p => sweep(p, radii(0.26, 0.09, 0.07, 0.24), { seg: 10, far: 0.8 }));
  const pap = P => P.map(([p, r]) => { const s = sweep(p, radii(...r), { seg: 10, far: 1 }); return (x, y, z) => { const d = s(x, y, z); return d > 0.5 || d < -0.4 ? d : d + 0.07 * (1 - billow(x * 3.2, y * 0.8, z * 3.2)) - 0.02; }; });
  const papC = (inC, tips) => (x, y, z) => { let t = 9; for (const q of tips) t = Math.min(t, dist(q, [x, y, z])); const n = 0.5 + 0.5 * noise(x * 3, y * 0.9, z * 3); return mixC(mixC(inC[0], inC[1], 0.7 * n), hx('#F4E3CD'), 0.9 * smooth(0.42, 0.12, t)); };
  const papG = (P, ex, cav, b, cc) => { const f = union(0.16, ...pap(P), ...ex); return carve((x, y, z) => { const d = f(x, y, z); return d > 0.6 ? d : smax(d, cav(x, y, z) - 0.14, 0.1); }, { bounds: b, cell: 0.062, lip: 1.4, cut: (x, y, z) => z + 0.03, color: papC(cc, P.map(p => p[0][2])), ao: { r: 0.9, k: 0.7 }, cavity: 0.2 }); };
  const muscleM = { mat: 'heart', color: '#ffffff', tex: 'fiber', ts: 0.6, ta: 0.4, tb: 0.15, uv: false, rough: 0.28, cc: 0.55 };
  put('heart.papillary', merge([papG(LP, strands, S.lvC, [2, -5.6, -3, 6.3, -0.9, 0.2], [hx('#C2453C'), hx('#E88672')]), papG(RP, [band, ...stR], S.rvC, [-3.8, -5.3, -3.2, 2.2, -0.5, 0.2], [hx('#A8566A'), hx('#D79AA8')])]), { ...muscleM, pin: [3.6, -2.6, -1.8] });
  // ── сухожильные хорды: веер от верхушек к краю створок; форма следует за створкой (волна av)
  const R = rng(11), cg = [], CC = hx('#F5E9D6'), fan = (tip, L, us, v0 = 0.98) => {
    const ok = us.map(u => { const [p, q] = L.f(u, v0); return { p, q, r: L.f(u, 0.66) }; }).filter(k => k.p[2] < -0.05); if (!ok.length) return;
    for (let i = 0; i < ok.length; i += 3) {
      const g = ok.slice(i, i + 3), mean = k => mul(g.reduce((a, b) => add(a, b[k]), [0, 0, 0]), 1 / g.length), j = [0, 0, 0].map(() => (R() - 0.5) * 0.09), t0 = add(tip, mul(j, 1.6)), JP = add(lerp3(t0, mean('p'), 0.52), j), JQ = add(lerp3(t0, mean('q'), 0.52), mul(j, 0.5));
      const mk = (a, b, a2, b2, r0, r1, sag) => { const N = 9, n = k => Array.from({ length: N + 1 }, (_, i) => { const t = i / N, w = Math.sin(Math.PI * t); return add(lerp3(k ? a2 : a, k ? b2 : b, t), mul(sag, k ? 0 : w)); }); const G = tube(n(0), t => mix(r0, r1, t) * (1 + 0.8 * Math.max(0, t - 0.88) / 0.12), { raw: true, radial: 6, color: () => CC }), Q = tube(n(1), t => mix(r0, r1, t), { raw: true, radial: 6 }), m = new Float32Array(G.attributes.position.array.length); for (let i = 0; i < m.length; i++) m[i] = Q.attributes.position.array[i] - G.attributes.position.array[i]; cg.push([G, m]); };
      const s = () => [(R() - 0.5) * 0.16, (R() - 0.5) * 0.06, (R() - 0.5) * 0.16];
      mk(t0, JP, t0, JQ, 0.034, 0.028, s()); for (const k of g) { mk(JP, k.p, JQ, k.q, 0.024, 0.017, s()); }
      if (g[1]) mk(JP, g[1].r[0], JQ, g[1].r[1], 0.022, 0.018, s());
    }
  };
  const span = (a, b, n) => Array.from({ length: n }, (_, i) => mix(a, b, i / (n - 1)));
  const tl = LP.map(p => p[0][2]), tr = RP.map(p => p[0][2]);
  fan(tl[0], post, span(-0.34, 0.12, 6)); fan(tl[1], post, span(0.14, 0.5, 6)); fan(tl[1], ant, span(-0.95, -0.55, 3)); fan(tl[2], ant, span(-0.72, -0.05, 6)); fan(tl[3], ant, span(0.0, 0.6, 6)); fan(tl[2], post, span(0.55, 0.96, 5));
  fan(tr[0], an, span(-0.4, 0.3, 6)); fan(tr[1], sep, span(-0.7, 0.1, 5)); fan(tr[1], pos, span(-0.6, 0.0, 3)); fan(tr[2], pos, span(-0.1, 0.9, 6)); fan(tr[2], an, span(-0.95, -0.45, 4)); fan(tr[3], sep, span(-0.5, 0.75, 6));
  const [g, m] = mergeM(cg); put('heart.chordae', g, { mat: 'tendon', color: '#ffffff', tex: null, rough: 0.3, cc: 0.5, pin: lerp3(tl[2], ant.f(-0.2, 1)[0], 0.55) }, [['av', m]]);
}

async function detailVessels(ctx, S, put, C, { lvT, rvT, raT, vO, env, raO, laO, fatV, cutV, bed, normal }) {
  await ctx.step('Венечные сосуды');
  const surf = (x, y, z) => smin(Math.min(vO(x, y, z) - 0.08, env(x, y, z), raO(x, y, z), laO(x, y, z)), fatV(x, y, z), 0.3), g0 = p => p[2];
  /** Сосуд по поверхности: точки-наводки проецируются на эпикард; всё перед плоскостью среза отсекается, на срезе — открытый просвет. */
  const relax = relaxP, base = (x, y, z) => Math.min(vO(x, y, z) - 0.08, env(x, y, z), raO(x, y, z), laO(x, y, z));
  const lay = (pts, r, o = {}) => {
    const rf = Array.isArray(r) ? r : [r, r], n = o.n || 40, off = mix(rf[0], rf[rf.length - 1], 0.4) * (o.lift ?? 0.45);
    let q; if (o.bed) { const b = bed(pts); q = b.map(p => project(surf, add(p, mul(normal(p), 0.4)), off, 8)); q = spline(relax(q, 4), n); } else { q = spline(pts.map(p => project(base, p, off, 24)), n).map(p => project(surf, p, off, 10)); for (let k = 0; k < 2; k++) q = relax(q, 6).map(p => project(surf, p, off, 3)); }
    q = relax(q, 3); if (o.tail) q = relax([...q, ...spline([q[q.length - 1], ...o.tail], 14).slice(1)], 3);
    const sm = keepPath(q, g0); if (sm.length < 3) return null; const cut = Math.abs(sm[0][2]) < 0.02;
    return pipe(sm, r, { radial: 10, ends: [cut && !o.blind ? 1 : 0, o.tail ? 1 : 0], dirs: [[0, 0, 1]], ...o });
  };
  const A = { color: '#ffffff', mat: 'artery', ta: 0.2, flow: { len: 5, speed: 1.099, width: 0.4, gain: 0.35 }, order: 1 }, red = hx('#D2342F'), redO = () => red;
  const seg = (o = {}) => ({ color: redO, wallC: hx('#F4C6B4'), lumC: hx('#8E1418'), ...o });
  const ost = t => mixC(hx('#2A0508'), red, smooth(0.02, 0.2, t));                            // устье в синусе аорты — тёмный просвет
  const lm = pipe(spline([[3.0, 3.02, -0.62], [3.12, 3.1, -0.4], [3.22, 3.22, -0.03]], 10), [0.24, 0.21], { radial: 12, ends: [0, 1], dirs: [null, [0, 0, 1]], color: ost, wallC: hx('#F4C6B4'), lumC: hx('#8E1418') });
  put('heart.coronary-l', merge([lm,
    lay([[7.0, 2.35, 0.5], [7.2, 2.3, -0.6], [6.7, 2.15, -2.4], [5.4, 1.95, -4.4], [3.7, 1.75, -5.2], [2.2, 1.5, -5.2]], [0.2, 0.18, 0.15, 0.1], seg({ n: 60 })),
    lay(OM1, [0.13, 0.11, 0.09, 0.05], seg({ n: 60, blind: 1 , bed: 1 })),
    lay([[7.0, 0.0, -1.7], [6.6, -1.6, -2.9], [5.9, -3.4, -3.1]], [0.08, 0.06, 0.035], seg({ blind: 1 })),
    lay(OM2, [0.11, 0.09, 0.07, 0.035], seg({ n: 56, blind: 1 , bed: 1 })),
    lay(DIAG, [0.12, 0.1, 0.08, 0.045], seg({ n: 50 , bed: 1 })),
    pipe(relax([[3.25, -6.32, 0.0], [3.25, -6.36, -0.25], [3.27, -6.55, -0.5], ...drape(surf, [[3.1, -6.95, -0.7], [3.3, -6.95, -1.4], [3.6, -6.6, -2.3], [3.8, -6.0, -2.9]], 0.05, 24)], 5), [0.12, 0.11, 0.08, 0.04], { radial: 10, ends: [1, 0], dirs: [[0, 0, 1]], ...seg() }),
  ]), { ...A, pin: [7.0, 2.2, -0.35] });
  const rca0 = pipe(spline([[0.42, 3.0, -0.75], [0.0, 3.05, -1.1], [-1.0, 3.15, -1.5], [-2.15, 3.3, -1.0], [-2.6, 3.36, -0.04]], 20), [0.24, 0.2], { radial: 12, ends: [0, 1], dirs: [null, [0, 0, 1]], ...seg(), color: ost });
  put('heart.coronary-r', merge([rca0,
    lay([[-5.5, -1.5, 0.6], [-5.4, -1.45, -0.6], [-4.8, -1.0, -1.9], [-3.7, -0.1, -3.2], [-1.8, 0.6, -4.1], [0.1, 0.6, -4.7]], [0.21, 0.19, 0.17, 0.14], seg({ n: 60 })),
    lay(PDA, [0.14, 0.12, 0.1, 0.045], seg({ n: 60, blind: 1 , bed: 1 })),
    lay(PLV, [0.11, 0.09, 0.07, 0.035], seg({ n: 50, blind: 1 , bed: 1 })),
    lay(AMB, [0.13, 0.11, 0.09, 0.045], seg({ n: 60, blind: 1 , bed: 1 })),
    lay([[-4.0, -0.6, -3.7], [-3.0, -2.4, -3.8], [-1.4, -3.9, -3.7]], [0.08, 0.06, 0.03], seg({ blind: 1 })),
  ]), { ...A, pin: [-5.55, -1.5, -0.2] });
  const vC = () => hx('#3E69AE'), v = (o = {}) => ({ color: vC, wallC: hx('#B9C8E6'), lumC: hx('#1B2C55'), ...o });
  put('heart.coronary-sinus', merge([
    lay([[7.0, 2.85, 0.5], [7.2, 2.8, -0.6], [6.7, 2.7, -2.4], [5.4, 2.55, -4.4], [3.7, 2.35, -5.2], [1.8, 2.0, -5.2], [0.2, 1.7, -4.9], [-1.4, 1.5, -4.4]], [0.2, 0.2, 0.23, 0.3, 0.38, 0.45, 0.48, 0.46, 0.4], v({ n: 90, radial: 14, lift: 0.1, tail: [[-2.7, 1.25, -3.85], [-3.25, 1.15, -3.45], [-3.6, 1.1, -3.05]] })),
    lay([[-0.35, 1.4, -5.0], [0.22, -0.5, -5.2], [1.08, -2.6, -4.8], [2.18, -4.8, -3.8], [2.95, -6.3, -2.4]], [0.2, 0.15, 0.12, 0.05], v({ n: 60, blind: 1 })),
    lay([[4.4, 2.3, -5.2], [4.9, 0.6, -5.2], [4.9, -1.4, -4.9], [4.6, -3.6, -4.2]], [0.17, 0.12, 0.09, 0.04], v({ n: 50, blind: 1 })),
    lay([[6.9, 2.7, -1.6], [6.9, 0.8, -2.2], [6.5, -1.4, -2.6], [5.8, -3.8, -2.6]], [0.13, 0.1, 0.08, 0.04], v({ n: 50, blind: 1 })),
    lay([[-5.3, -0.9, 0.5], [-5.6, -0.95, -0.7], [-5.0, -0.8, -2.5], [-3.7, 0.1, -4.0], [-2.0, 1.0, -4.5]], [0.12, 0.12, 0.14, 0.17], v({ n: 50 })),
  ]), { color: '#ffffff', mat: 'vein', ta: 0.2, order: 1, pin: [1.6, 1.9, -5.0] });

  // ── проводящая система: фаза импульса закодирована в uv.v, период полосы равен сердечному циклу (0.91 с)
  await ctx.step('Проводящая система');
  const PL = 10, glowC = mul(hx('#D3E657'), 0.6), wire = (path, r, f0, f1) => { const g = tube(path, r, { raw: true, radial: 7, color: () => glowC }), u = g.attributes.uv, L = u.getY(u.count - 1) || 1; for (let i = 0; i < u.count; i++) u.setY(i, (mix(f0, f1, clamp(u.getY(i) / L)) + 0.1) * PL); return g; };
  const node = (g, f) => { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setY(i, (f + 0.1) * PL); return g; };
  const glow = { mat: 'glow', color: '#ffffff', flow: { len: PL, speed: 1 / 0.91, width: 0.16, color: '#F4FF9A', gain: 1.5 }, order: 2 };
  const solveX = (f, y, x0, x1, val) => { for (let i = 0; i < 18; i++) { const m = (x0 + x1) / 2; if (f(m, y, -0.02) < val) x0 = m; else x1 = m; } return (x0 + x1) / 2; };
  const on = (f, pts, n, lift = 0.03) => { const p = drape(f, pts, -lift, n); return p.map((q, i) => i && i < p.length - 1 ? mul(add(add(p[i - 1], p[i + 1]), mul(q, 2)), 0.25) : q).map(q => q[2] > -0.03 ? [q[0], q[1], -0.03] : q); };
  // СА-узел — веретено в стенке у устья ВПВ
  const saY = [5.32, 4.95, 4.45, 4.0], saP = saY.map((y, i) => [solveX((x, yy, z) => -S.raC(x, yy, z), y, -7.6, -5.1, -0.13), y, -0.02]);
  const sa = tube(spline(saP, 16), t => 0.03 + 0.1 * Math.pow(Math.sin(Math.PI * clamp(t, 0.02, 0.98)), 0.8), { raw: true, radial: 14, color: () => glowC, wobble: 0.25 });
  const avP = project(raT, [-2.75, 1.25, -1.75], -0.03);
  const inter = [[[-5.9, 4.6, -0.3], [-5.0, 4.7, -2.6], [-3.8, 4.4, -2.9], [-3.0, 3.6, -2.2], [-2.6, 2.2, -1.6]], [[-6.2, 4.2, -0.5], [-5.4, 3.4, -3.2], [-4.2, 2.2, -3.2], [-3.2, 1.5, -2.4]], [[-6.6, 3.6, -0.4], [-6.6, 2.3, -2.4], [-5.3, 1.85, -3.1], [-3.9, 1.65, -2.9]]].map(p => wire(relax(on(raT, [...p, avP], 40, 0.05), 10), t => 0.024, 0.03, 0.1));
  put('heart.sa-node', merge([node(sa, 0.02), ...inter]), { ...glow, anim: { wave: 'conduct', glow: 0.35 }, pin: saP[1] });
  const avn = tube(spline([add(avP, [-0.3, 0.14, -0.1]), avP, add(avP, [0.32, -0.1, 0.12])], 20), t => 0.05 + 0.17 * Math.sin(Math.PI * clamp(t, 0.03, 0.97)), { raw: true, radial: 16, color: () => glowC, wobble: 0.3 });
  put('heart.av-node', node(avn, 0.1), { ...glow, anim: { wave: 'conduct', glow: 0.35, delay: 0.06 }, pin: avP });
  // пучок Гиса → ножки по обеим сторонам перегородки на срезе → волокна Пуркинье по эндокарду
  const onCut = p => [p[0], p[1], -cutV(p[0], p[1], 0)], crest = onCut([0.98, 0.95]), his = relax(spline([add(avP, [0.3, -0.1, 0.12]), [-1.6, 1.15, -1.35], [-0.5, 1.25, -1.2], [0.45, 1.2, -0.6], crest], 30).map((p, i) => { const w = smooth(1, 5, i) * smooth(27, 20, i); return w > 0 ? lerp3(p, project(rvT, p, -0.02), w) : p; }), 4);
  const LBB = [0.6, -0.2, -1.2, -2.3, -3.4, -4.3].map(y => [solveX((x, yy, z) => -S.lvC(x, yy, z), y, 0, 3.4, -0.12), y, 0.0]), RBB = [0.4, -0.3, -1.1, -2.0, -2.9].map(y => [solveX(S.rvC, y, -0.6, 2.6, 0.08), y]).map(onCut);
  const lvP = (x, y, z) => S.lvC(x, y, z) + mix(0.03, 0.24, smooth(0.6, -3.4, y)), rvPk = (x, y, z) => S.rvC(x, y, z) + 0.24 * smooth(0.9, -1.4, y);   // по гребням трабекул
  const pk = [], R = rng(5), lp = spline([crest, ...LBB], 50), rp = spline([crest, ...RBB], 40).map(onCut);
  const bandP = spline([RBB[4], [1.35, -3.0, -0.3], [0.7, -3.2, -0.42], [-0.2, -3.78, -0.5], [-0.95, -4.05, -0.62]], 20);
  // веер Пуркинье: азимут вокруг оси полости a0→a1, спуск y0→y1, проекция на трабекулы; ветвление на концах
  const fanP = (f, axis, y0, y1, a0, a1, r0, ph, depth) => {
    const pts = []; for (let i = 0; i <= 7; i++) { const t = i / 7, y = mix(y0, y1, t) + 0.16 * Math.sin(t * 7 + y0 * 3), [xa, za, rr] = axis(y), a = mix(a0, a1, Math.pow(t, 0.85)) * D2R; pts.push([xa + Math.cos(a) * rr, y, za - Math.sin(a) * rr]); }
    const p = relax(on(f, pts, 34, 0.02), 4); pk.push(wire(p, t => mix(r0, r0 * 0.45, t), ph, ph + 0.07));
    if (depth) for (const t of [0.35, 0.62, 0.85]) { const q = at34(p, t), y = q[1], [xa, za] = axis(y), a = Math.atan2(za - q[2], q[0] - xa) / D2R, d = R() < 0.5 ? 1 : -1; fanP(f, axis, y, y - 0.9 - R() * 0.7, a, a + (a1 > a0 ? 1 : -1) * (14 + 26 * R()) * (d > 0 ? 1 : 0.2), r0 * 0.6, ph + 0.05 * t, 0); }
  };
  const at34 = (p, t) => p[Math.round(t * (p.length - 1))], axL = y => { const [x, z] = LVX(y); return [x, z, mix(1.9, 0.9, clamp(-(y + 1) / 4.5))]; }, axR = y => [mix(-1.6, 1.0, clamp(-(y + 1) / 4.6)), -0.9, mix(2.4, 1.2, clamp(-(y + 1) / 4.6))];
  for (const [y0, y1, a0, a1] of [[0.0, -1.9, 148, 80], [-1.0, -3.2, 146, 60], [-2.0, -4.3, 144, 40], [-3.2, -5.1, 142, 60], [-4.2, -3.0, 120, 8]]) fanP(lvP, axL, y0, y1, a0, a1, 0.028, 0.2, 1);
  for (const [y0, y1, a0, a1] of [[-1.6, -2.6, 30, 95], [-2.4, -4.0, 25, 90], [-3.4, -5.0, 25, 120]]) fanP(rvPk, axR, y0, y1, a0, a1, 0.026, 0.21, 1);
  put('heart.his', merge([wire(his, t => mix(0.06, 0.055, t), 0.13, 0.16), wire(lp, t => mix(0.055, 0.022, t), 0.16, 0.21), wire(rp, t => mix(0.045, 0.034, t), 0.16, 0.2), wire(bandP, t => 0.034, 0.2, 0.23), ...pk]), { ...glow, anim: { wave: 'conductV', glow: 0.3 }, pin: [crest[0], crest[1], 0.08] });

  // ── кровоток: справа венозная кровь, слева артериальная. Приток через АВ-клапаны идёт, пока они открыты (волна atria), изгнание — в систолу (ventricle)
  const vb = '#4F78C8', ab = '#E5484D', fl = (id, pts, n, color, spread, speed, o = {}) => ctx.flow({ id, pts, n, color, spread, speed, size: 0.13, shape: 'rbc', wave: 'ventricle', glow: 0.4, ...o });
  const outR = [[-1.6, -1.6, -1.0], [-1.25, 0.2, -0.5], [-1.2, 1.7, 0.05], [-1.0, 3.0, 0.75], [-0.72, 4.4, 1.45], [0.0, 5.55, 1.95], [1.1, 6.7, 1.55], [2.2, 7.35, 0.4]];
  const inR = [[-4.2, 1.6, -1.2], [-3.5, 0.2, -0.95], [-2.7, -1.0, -0.95], [-1.6, -2.4, -1.0], [-1.2, -2.6, -1.0]];
  fl('heart.svc', [[-4.4, 8.4, -0.75], [-4.5, 6.6, -0.62], [-4.7, 4.6, -0.8], [-4.7, 3.0, -1.0], ...inR], 46, vb, 0.55, 9, { wave: 'atria' });
  fl('heart.ivc', [[-6.05, -3.9, -2.95], [-6.1, -1.8, -2.75], [-5.45, 0.7, -1.9], [-4.9, 1.8, -1.3], ...inR.slice(1)], 40, vb, 0.55, 8, { wave: 'atria' });
  fl('heart.pulm-trunk', [...outR, [2.7, 7.4, -0.9], [2.1, 6.95, -2.6], [-0.4, 6.6, -3.6], [-4.4, 6.4, -4.1], [-7.4, 6.0, -4.5]], 60, vb, 0.5, 8);
  fl('heart.pulm-trunk', [...outR, [2.8, 7.4, -0.8], [4.6, 7.5, -2.3], [7.0, 7.0, -3.4], [8.4, 6.9, -3.8]], 50, vb, 0.5, 8);
  const inL = [[4.5, 3.9, -1.3], [4.6, 2.3, -0.95], [4.55, 0.8, -1.0], [4.2, -1.4, -1.0], [3.7, -2.8, -1.05]];
  for (const p of [[[8.5, 5.6, -3.05], [7.2, 5.05, -2.65], [5.8, 4.6, -1.9]], [[8.5, 3.2, -3.7], [7.2, 3.6, -3.1], [5.6, 3.95, -2.0]], [[-7.4, 5.3, -4.85], [-4.7, 4.8, -4.4], [-1.2, 3.9, -3.5], [2.0, 3.95, -2.9]], [[-7.4, 2.35, -4.95], [-4.7, 2.5, -4.6], [-1.2, 3.1, -3.6], [2.0, 3.85, -2.9]]]) fl('heart.pulm-veins', [...p, ...inL], 26, ab, 0.38, 9, { wave: 'atria' });
  fl('heart.aorta', [[4.0, -3.6, -1.05], [3.3, -2.0, -0.95], [2.7, -0.2, -0.8], [2.1, 1.4, -0.6], [1.75, 2.4, -0.55], [1.3, 3.8, -0.5], [0.55, 5.4, -0.8], [0.05, 6.9, -1.4], [0.45, 8.2, -2.25], [1.8, 8.75, -3.3], [3.1, 7.9, -4.6], [3.5, 6.4, -5.4]], 90, ab, 0.55, 10);
}

// ═════════════════════════════════════════ ОБЩИЙ ОРГАНИЗМ ═════════════════════════════════════════
const HB = ORGANS.heart.base, HAx = norm(sub(ORGANS.heart.apex, HB)), HN = norm(cross(HAx, [0, 0, 1])), HM = cross(HAx, HN);
/** Координаты относительно длинной оси сердца: t — см от основания к верхушке, r — радиус, a — азимут. */
const axial = (x, y, z) => { const p = [x - HB[0], y - HB[1], z - HB[2]], t = dot(p, HAx), u = dot(p, HN), v = dot(p, HM); return [t, Math.hypot(u, v), Math.atan2(u - v, -u - v), u, v]; };   // шов азимута — снизу-сзади, на диафрагмальной поверхности
/** Систола желудочков: сужение к оси, спуск основания, лёгкое скручивание верхушки. */
function bodyBeatV(x, y, z) {
  const [t, , , u, v] = axial(x, y, z), w = smooth(3.2, 6.6, t) * smooth(134.2, 132.2, y), tw = -0.17 * smooth(6, 13, t), k = -0.13 * w, L = 0.62 * smooth(1.5, 5, t) * smooth(14.5, 6, t) * smooth(134.6, 132, y);
  const du = k * u + tw * w * -v * 0.9, dv = k * v + tw * w * u * 0.9; return [0, 1, 2].map(c => HN[c] * du + HM[c] * dv + HAx[c] * L);
}
/** Систола предсердий. */
function bodyBeatA(x, y, z) {
  const g = (c, R) => { const d = Math.hypot(x - c[0], y - c[1], z - c[2]), w = 0.13 * Math.exp(-((d / R) ** 4)); return [(c[0] - x) * w, (c[1] - y) * w, (c[2] - z) * w]; };
  const a = g([-2.2, 131.7, 1.9], 3.1), b = g([1.4, 132.4, -0.9], 3.3), s = smooth(5.5, 3.2, axial(x, y, z)[0]); return [0, 1, 2].map(c => (a[c] + b[c]) * s);
}

function heartBody() {
  const P = PATHS, pv = P.pulmVeins;
  const lv = union(0.6, sweep([[2.4, 131.2, 0.5], [4.1, 129.7, 1.9], [6.0, 127.9, 4.0], [7.0, 126.95, 5.2]], radii(2.5, 2.85, 2.3, 1.15), { seg: 14 }), ellipsoid([4.4, 129.9, 1.6], [2.1, 2.2, 2.4], [0, 0, -30]));
  const rv = union(0.9, ellipsoid([1.7, 128.95, 3.75], [4.5, 2.35, 2.35], [0, -18, -24]), capsule([-0.9, 129.9, 2.9], [0.6, 129.6, 3.9], 1.95, 2.15), sweep([[0.4, 130.6, 4.3], [1.3, 132.0, 4.65], [1.72, 132.9, 4.1], [1.85, 133.3, 3.75]], radii(1.95, 1.65, 1.4, 1.22), { seg: 10 }));
  const ra0 = union(0.7, ellipsoid([-2.55, 131.5, 1.5], [1.95, 2.55, 2.15]), capsule([-2.6, 132.9, 1.15], [-2.6, 134.0, 1.0], 1.35, 0.92), capsule([-2.3, 130.6, 1.0], [-2.2, 129.4, 1.0], 1.4, 1.2));
  const raa = union(0.25, sweep([[-2.7, 132.7, 2.7], [-1.7, 133.5, 3.7], [-0.5, 133.7, 4.0], [0.1, 133.5, 4.1]], [[1.0, 0.95], [1.0, 0.75], [0.75, 0.55], [0.4, 0.35]], { seg: 10, n: [0.3, 0.2, 1] }), sphere([-1.9, 134.0, 3.4], 0.5), sphere([-1.0, 134.2, 3.6], 0.42), sphere([-1.0, 132.95, 4.2], 0.42), sphere([-0.2, 133.0, 4.3], 0.3));
  const la = union(0.6, ellipsoid([0.55, 132.25, -1.3], [2.75, 1.65, 1.45], [0, 0, -4]), ellipsoid([2.4, 132.2, -0.6], [1.7, 1.5, 1.6]), ...pv.map(p => capsule(lerp3(p[0], p[1], 0.35), p[1], 0.68, 0.85)));
  const laa = union(0.22, sweep([[3.0, 132.7, -0.5], [4.0, 133.1, 0.8], [4.1, 133.2, 2.2], [3.6, 133.1, 3.2]], radii(0.95, 0.8, 0.66, 0.38), { seg: 10 }), sphere([4.5, 133.5, 1.4], 0.45), sphere([4.45, 132.8, 2.3], 0.42), sphere([3.9, 133.7, 2.5], 0.36));
  const root = union(0.2, capsule([0.4, 132.0, 1.45], [0.3, 132.9, 1.45], 1.35, 1.24), sphere([1.0, 133.0, 1.2], 0.82), sphere([0.2, 133.0, 2.3], 0.82), sphere([-0.5, 133.0, 1.1], 0.82));
  const dia = (x, y, z) => (y > 130.5 ? -1 : diaphragmY(x, z) + 0.12 - y);   // нижняя поверхность лежит на диафрагме
  const vent = (x, y, z) => smax(smin(lv(x, y, z), rv(x, y, z), 0.28), dia(x, y, z), 0.5), atr = (x, y, z) => smax(smin(smin(ra0(x, y, z), la(x, y, z), 0.3), Math.min(raa(x, y, z), laa(x, y, z)), 0.16), dia(x, y, z), 0.4);
  return { lv, rv, ra0, raa, la, laa, root, vent, atr, dia };
}

export async function build(ctx) {
  await ctx.step('Сердце');
  const S = heartBody(), F = [['ventricle', bodyBeatV], ['atria', bodyBeatA], ['breath', breathe]], B = [-5.6, 124.4, -4.0, 9.0, 135.2, 7.6];
  const put = (id, g, o = {}) => { const anim = animate(g, o.fields || F); delete o.fields; ctx.add(id, g, { ...o, anim }); };
  const all = (x, y, z) => { const v = S.vent(x, y, z), a = S.atr(x, y, z); return smin(smin(v, a, 0.2), S.root(x, y, z), 0.15); };
  const solid = (x, y, z) => all(x, y, z) - 0.035 * noise(x * 0.9, y * 0.9, z * 0.9);
  const env = (x, y, z) => { const v = smax(smin(S.lv(x, y, z), S.rv(x, y, z), 1.25), S.dia(x, y, z), 0.5), a = S.atr(x, y, z); return smin(smin(v, a, mix(1.8, 1.15, smooth(0, 2.5, x))), S.root(x, y, z), 1.2); };
  // волокна: к верхушке — вихрь; на предсердиях — вдоль камер
  const fib = (x, y, z) => { const [t, , a] = axial(x, y, z), th = a * 2.6; if (S.atr(x, y, z) < S.vent(x, y, z)) return [y * 0.8 + z * 0.4, x + z * 0.5]; return [th * 0.72 - t * 0.7, t * 0.72 + th * 0.7]; };
  const cR = hex('#B2443C'), cD = hex('#7E2A2C'), cL = hex('#CF7663'), cA = hex('#A24A52'), cAu = hex('#8E3A48'), cAo = hex('#D9A08C'), cF = hex('#E9B974');
  const paint = (x, y, z) => { const n = fbm(x * 0.7, y * 0.7, z * 0.7, 3), v = S.vent(x, y, z), a = Math.min(S.ra0(x, y, z), S.la(x, y, z)), u = Math.min(S.raa(x, y, z), S.laa(x, y, z)), r = S.root(x, y, z); let c = mixC(mixC(cR, cD, clamp(0.25 - n)), cL, 0.4 * clamp(n + 0.15)); c = mixC(c, cA, smooth(0.15, -0.1, a - v)); c = mixC(c, cAu, smooth(0.1, -0.1, u - Math.min(a, v)) * 0.8); c = mixC(c, cAo, smooth(0.06, -0.06, r - Math.min(a, u, v))); return mixC(c, cF, 0.55 * smooth(0.12, -0.12, env(x, y, z) + 0.12 - 0.05 * n)); };
  const crinkle = (x, y, z) => { const u = Math.min(S.raa(x, y, z), S.laa(x, y, z)), k = smooth(0.25, 0, u); return 0.015 * noise(x * 4, y * 1.5, z * 4) + (k > 0 ? k * 0.05 * Math.abs(noise(x * 2.6 + 3, y * 2.6, z * 2.6)) : 0); };
  put('heart', carve(solid, { bounds: B, cell: 0.14, color: paint, uv: fib, bump: crinkle, ao: { r: 1.6, k: 0.7 }, cavity: 0.35 }), { mat: 'heart', color: '#ffffff', uv: true, ts: 0.3, ta: 0.34, tb: 0.14, pin: project(solid, [3.4, 129.0, 7.0]) });
  // эпикардиальный жир — в бороздах, по ходу сосудов
  const lump = (x, y, z) => 0.05 * noise(x * 1.5, y * 1.5, z * 1.5) + 0.03 * noise(x * 3.3, y * 3.3, z * 3.3), surf0 = (x, y, z) => Math.min(all(x, y, z), env(x, y, z) + 0.1);
  await ctx.step('Венечные артерии');
  const LAD = [[2.75, 133.6, 3.5], [3.05, 133.2, 4.1], [3.45, 132.3, 4.7], [4.2, 130.9, 5.6], [5.4, 129.2, 6.4], [6.8, 127.5, 7.0], [7.9, 126.3, 6.4], [7.4, 125.7, 5.0], [6.4, 125.8, 3.8]], CX = [[2.7, 133.7, 3.2], [3.4, 133.4, 2.4], [4.3, 132.5, 1.6], [5.0, 131.8, 0.4], [4.8, 131.3, -1.4], [3.4, 130.6, -2.6], [1.8, 130.2, -2.8]], RC = [[0.3, 133.1, 3.4], [-0.5, 132.3, 4.6], [-1.5, 131.0, 5.0], [-2.4, 129.5, 4.4], [-2.6, 128.2, 2.8], [-1.7, 127.6, 1.0], [-0.2, 128.0, -0.6], [0.9, 128.4, -1.4]], PD = [[0.9, 128.4, -1.4], [2.2, 127.2, -0.3], [3.8, 126.4, 1.4], [5.4, 125.8, 3.2]];
  const R = p => drape(surf0, p, 0.02, 26), tr = [[R(LAD), 0.42, 0.2], [R(CX), 0.4, 0.3], [R(RC), 0.45, 0.4], [R(PD), 0.36, 0.2]].map(([p, a, b]) => sweep(p.map(q => project(surf0, q, -0.12)), t => mix(a, b, t), { raw: true, far: 0.8 }));
  const fat = (x, y, z) => { const v = all(x, y, z); if (v < -0.5) return -v - 0.12; if (v > 1.4) return v - 0.6; let e = env(x, y, z) + 0.13; for (const t of tr) e = smin(e, t(x, y, z), 0.3); return smax(e - lump(x, y, z), -v - 0.12, 0.13); };
  put('heart', carve(fat, { bounds: B, cell: 0.148, color: (x, y, z) => mixC(hex('#EDC07A'), hex('#CB8E48'), 0.6 * smooth(-0.3, 0.6, noise(x, y, z))), ao: { r: 0.8, k: 0.55 } }), { mat: 'fat', color: '#ffffff', ts: 0.6, tb: 0.45 });
  const surf = (x, y, z) => { let d = Math.min(all(x, y, z), env(x, y, z) + 0.08); for (const t of tr) d = smin(d, t(x, y, z), 0.25); return d; };
  const relax = (p, k) => { for (let t = 0; t < k; t++) p = p.map((q, i) => i && i < p.length - 1 ? mul(add(add(p[i - 1], p[i + 1]), mul(q, 2)), 0.25) : q); return p; };
  const lay = (pts, r, c, n = 44, lift = 0.5) => { const r0 = r[0]; let q = drape(surf, pts, r0 * lift, n); for (let k = 0; k < 2; k++) q = relax(q, 5).map(p => project(surf, p, r0 * lift, 3)); return tube(relax(q, 2), t => { const f = t * (r.length - 1), i = Math.min(r.length - 2, Math.floor(f)); return mix(r[i], r[i + 1], f - i); }, { raw: true, radial: 8, wobble: 0.12, color: () => c }); };
  const red = hex('#D8362F'), A = [
    tube(spline([[1.35, 133.0, 1.1], [2.1, 133.2, 1.8], [2.7, 133.3, 3.0]], 10), [0.2, 0.19], { raw: true, radial: 9, color: () => red }),
    lay(LAD, [0.17, 0.15, 0.13, 0.1, 0.055], red, 80), lay(CX, [0.16, 0.14, 0.12, 0.08], red, 56), lay(RC, [0.18, 0.17, 0.15, 0.13], red, 80), lay(PD, [0.12, 0.1, 0.05], red, 44),
    lay([[3.5, 132.0, 4.8], [4.9, 130.9, 5.0], [6.2, 129.5, 4.9], [7.2, 128.3, 5.0]], [0.11, 0.09, 0.045], red), lay([[4.3, 130.6, 5.7], [5.7, 129.7, 6.0], [7.0, 128.2, 6.2]], [0.09, 0.07, 0.04], red), lay([[5.3, 129.2, 6.4], [6.7, 128.5, 6.6], [7.8, 127.4, 6.2]], [0.075, 0.05, 0.035], red, 30),
    lay([[4.8, 131.9, 0.9], [6.0, 130.8, 1.6], [6.9, 129.3, 2.8], [7.6, 127.9, 4.0]], [0.11, 0.09, 0.045], red), lay([[4.9, 131.4, -0.9], [5.6, 130.0, -0.2], [6.2, 128.5, 1.2], [6.6, 127.2, 2.6]], [0.1, 0.08, 0.04], red), lay([[2.4, 130.3, -2.8], [3.4, 128.8, -1.7], [4.4, 127.5, -0.2]], [0.08, 0.06, 0.035], red),
    lay([[-2.3, 129.3, 4.4], [-0.8, 128.2, 5.4], [1.4, 127.2, 5.9], [3.4, 126.6, 6.0]], [0.11, 0.09, 0.045], red), lay([[-0.6, 132.2, 4.7], [0.5, 131.7, 6.0], [1.7, 131.3, 6.6]], [0.08, 0.06, 0.035], red, 30), lay([[-1.7, 130.7, 5.0], [-0.2, 130.0, 6.2], [1.5, 129.4, 6.6]], [0.075, 0.055, 0.03], red, 30), lay([[-0.2, 133.0, 4.2], [-1.4, 132.5, 3.9], [-2.9, 132.9, 2.6], [-3.4, 133.9, 1.4]], [0.07, 0.055, 0.035], red, 34),
  ];
  put('coronary', merge(A), { mat: 'artery', color: '#ffffff', ta: 0.2, pin: project(surf, [4.2, 130.9, 6.4], 0.12) });
  const blue = hex('#3C67AE'), off = (p, d) => p.map(q => add(q, d)), V = [
    lay([[7.0, 127.3, 6.9], [5.7, 129.25, 6.3], [4.5, 131.0, 5.5], [3.75, 132.3, 4.2], [4.3, 132.6, 1.8], [5.0, 132.2, 0.2], [4.6, 131.7, -1.6], [3.2, 131.0, -2.7], [1.4, 130.5, -2.7], [-0.4, 130.0, -1.8]], [0.05, 0.1, 0.12, 0.13, 0.15, 0.2, 0.3, 0.36, 0.34], blue, 100, 0.3),
    lay(off(PD, [-0.35, -0.1, -0.3]).reverse(), [0.05, 0.11, 0.15], blue, 40, 0.4), lay([[6.4, 128.0, 1.2], [5.0, 129.4, -1.2], [3.6, 130.7, -2.6]], [0.05, 0.1, 0.13], blue, 34, 0.4), lay([[2.2, 127.0, 5.8], [0.0, 128.4, 5.8], [-1.3, 130.0, 5.4], [-1.9, 130.7, 4.9]], [0.04, 0.07, 0.09], blue, 34, 0.4),
  ];
  put('heart', merge(V), { mat: 'vein', color: '#ffffff', ta: 0.2 });
  await ctx.step('Перикард');
  const sac = (x, y, z) => { let d = smin(smin(S.vent(x, y, z), S.atr(x, y, z), 2.2), S.root(x, y, z), 2) - 0.34; d = smin(d, capR(x, y, z), 1.6); d = smin(d, capB(x, y, z), 1.8); return smax(smax(d, diaphragmY(x, z) + 0.07 - y, 0.5), -4.75 - x, 0.5); };
  const capR = union(1.2, capsule([-0.2, 134.0, 1.9], [-0.9, 136.8, 2.1], 1.75, 1.5), capsule([1.8, 134.2, 2.9], [2.1, 136.0, 1.2], 1.6, 1.35), capsule([-2.6, 134.0, 1.0], [-2.6, 135.6, 1.2], 1.25, 1.15)), capB = capsule([-1.0, 127.9, 1.6], [5.2, 127.0, 3.0], 1.5, 1.5);
  put('pericardium', carve(sac, { bounds: [-6.4, 123.0, -4.4, 9.6, 138.8, 8.2], cell: 0.31, ao: { r: 1, k: 0.2 } }), { mat: 'membrane', color: '#D9C9B4', opacity: 0.2, order: 6, fields: [['ventricle', (x, y, z) => mul(bodyBeatV(x, y, z), 0.35)], ['breath', breathe]], pin: project(sac, [5.0, 131.6, 7.5]) });
}
