// node dev/audit.mjs [фильтр] — воксельный аудит сопряжения: пересечения структур, выход за кожу, сосуды/нервы сквозь кость.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'; import { fileURLToPath } from 'node:url';
const S = 0.35, NX = 260, NY = 512, NZ = 130, X0 = -45.5, Y0 = -1, Z0 = -20; // сетка 0.35 см
if (!isMainThread) {
  const { makeCtx } = await import('../src/ctx.js'), M = await import(`../src/${workerData}.js`), c = makeCtx(); await M.build(c); const out = [];
  for (const it of c.items) {
    const P = it.geometry.attributes.position.array, I = it.geometry.index?.array, n = I ? I.length : P.length / 3, col = new Map(), closed = !it.o.double;
    if (closed) for (let t = 0; t < n; t += 3) { // чётность вдоль оси Z в центре каждого столбца
      const [a, b, d] = [0, 1, 2].map(e => (I ? I[t + e] : t + e) * 3), ax = P[a], ay = P[a + 1], bx = P[b], by = P[b + 1], dx = P[d], dy = P[d + 1], den = (by - dy) * (ax - dx) + (dx - bx) * (ay - dy); if (Math.abs(den) < 1e-12) continue;
      const i0 = Math.ceil((Math.min(ax, bx, dx) - X0) / S - 0.5), i1 = Math.floor((Math.max(ax, bx, dx) - X0) / S - 0.5), j0 = Math.ceil((Math.min(ay, by, dy) - Y0) / S - 0.5), j1 = Math.floor((Math.max(ay, by, dy) - Y0) / S - 0.5);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = X0 + (i + 0.5) * S + 1.3e-5, y = Y0 + (j + 0.5) * S + 0.7e-5, u = ((by - dy) * (x - dx) + (dx - bx) * (y - dy)) / den, v = ((dy - ay) * (x - dx) + (ax - dx) * (y - dy)) / den; if (u < 0 || v < 0 || u + v > 1) continue; const k = j * NX + i, z = u * P[a + 2] + v * P[b + 2] + (1 - u - v) * P[d + 2]; (col.get(k) || col.set(k, []).get(k)).push(z); }
    }
    const vox = []; for (const [k, z] of col) { if (z.length % 2) continue; z.sort((p, q) => p - q); for (let q = 0; q < z.length; q += 2) for (let s = Math.ceil((z[q] - Z0) / S - 0.5); s <= Math.floor((z[q + 1] - Z0) / S - 0.5); s++) if (s >= 0 && s < NZ) vox.push(k * NZ + s); }
    const step = Math.max(1, (P.length / 3 / 4000) | 0), pts = []; for (let i = 0; i < P.length / 3; i += step) pts.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    out.push({ key: it.id + (it.side ? ':' + it.side : ''), id: it.id, part: it.part, thin: /artery|vein|nerve|lymph/.test(it.o.mat || ''), soft: (it.o.opacity ?? 1) < 0.7 || ['membrane', 'fluid', 'glass'].includes(it.o.mat), vox: Uint32Array.from(vox), pts: Float32Array.from(pts) });
  }
  parentPort.postMessage(out);
} else {
  const { BODY_MODULES } = await import('../src/modules.js'), { IDS } = await import('../src/ids.js'), F = process.argv[2] && new RegExp(process.argv[2]), t0 = performance.now();
  const all = (await Promise.all(BODY_MODULES.map(m => new Promise((r, j) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: m }); w.on('message', d => r(d.map(x => ({ ...x, m })))); w.on('error', j); })))).flat();
  const own = new Map(), vol = {}, pair = {}, skin = new Set(), bone = new Set();
  for (const a of all) { if (a.id === 'skin') { for (const v of a.vox) skin.add(v); continue; } if (a.soft) continue; for (const v of a.vox) { if (IDS[a.id].sys === 'bone' && !/^(joint|disc|cart|symph)/.test(a.id)) bone.add(v); const o = own.get(v); if (!o) own.set(v, [a.key]); else if (!o.includes(a.key)) o.push(a.key); } }
  for (const o of own.values()) { for (const k of o) vol[k] = (vol[k] || 0) + 1; if (o.length > 1) for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) { const k = [o[i], o[j]].sort().join(' × '); pair[k] = (pair[k] || 0) + 1; } }
  const cc = S ** 3, rows = Object.entries(pair).map(([k, n]) => { const [a, b] = k.split(' × '); return { k, n, f: n / Math.min(vol[a], vol[b]) }; }).filter(r => (!F || F.test(r.k)) && r.n * cc > 0.4 && r.f > 0.04).sort((a, b) => b.n * b.f - a.n * a.f);
  console.log(`Пересечения объёмов (см³ и доля меньшей структуры), всего ${rows.length}:`); for (const r of rows.slice(0, F ? 80 : 45)) console.log(`  ${(r.n * cc).toFixed(1).padStart(6)} см³ ${(r.f * 100).toFixed(0).padStart(3)}%  ${r.k}`);
  const at = (p, i) => { const x = Math.floor((p[i] - X0) / S), y = Math.floor((p[i + 1] - Y0) / S), z = Math.floor((p[i + 2] - Z0) / S); return (y * NX + x) * NZ + z; }, near = (set, v) => { for (const d of [0, 1, -1, NZ, -NZ, NX * NZ, -NX * NZ]) if (set.has(v + d)) return true; return false; };
  const outS = {}, inB = {}; for (const a of all) { if (a.id === 'skin') continue; let o = 0, b = 0, w = null, wb = null; const n = a.pts.length / 3; for (let i = 0; i < a.pts.length; i += 3) { const v = at(a.pts, i); if (!near(skin, v)) { o++; w ||= [...a.pts.slice(i, i + 3)].map(x => +x.toFixed(1)); } if (a.thin && bone.has(v) && [1, -1, NZ, -NZ, NX * NZ, -NX * NZ].every(d => bone.has(v + d))) { b++; wb ||= [...a.pts.slice(i, i + 3)].map(x => +x.toFixed(1)); } } if (o / n > 0.004) { const q = outS[a.key] ||= [0, 0, w]; q[0] += o; q[1] += n; } if (b / n > 0.01) { const q = inB[a.key] ||= [0, 0, wb]; q[0] += b; q[1] += n; } }
  const show = (t, m) => { const r = Object.entries(m).filter(([k]) => !F || F.test(k)).sort((a, b) => b[1][0] / b[1][1] - a[1][0] / a[1][1]); console.log(`${t}: ${r.length}`); for (const [k, [o, n, w]] of r.slice(0, 40)) console.log(`  ${((o / n) * 100).toFixed(1).padStart(5)}% ${k} напр. ${w}`); };
  show('За кожей (доля вершин, допуск 0.35 см)', outS); show('Сосуды/нервы внутри кости глубже 0.35 см', inB); console.log(((performance.now() - t0) / 1000).toFixed(1) + ' с'); process.exit(0);
}
