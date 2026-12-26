// Пул воркеров, строящих геометрию; при недоступности Worker всё выполняется в основном потоке.
import { unpackItems } from './pack.js';
let url = null, pool = null, main = null, jobs = 0; const queue = [], pend = new Map();
function source() { if (!url) { const src = document.getElementById('geometry-src').textContent.replace(/<\\\/script/g, '</script').replace(/from 'three'/g, `from '${import.meta.resolve('three')}'`); url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); } return url; }
async function inMain(j) { main ||= import(source()); const M = await main, [r] = await M.runBuilder(j.mod, j.detail, j.onStep); return r; }
const wake = () => { for (const w of pool) if (w.ok && !w.job && queue.length) { const j = queue.shift(); w.job = j; w.postMessage({ job: j.n, mod: j.mod, detail: j.detail }); } };
function start() {
  pool = []; const n = Math.max(1, Math.min(7, (navigator.hardwareConcurrency || 4) - 1));
  const fail = w => { w.dead = true; w.ok = false; if (w.job) { queue.unshift(w.job); w.job = null; } if (pool.every(x => x.dead)) while (queue.length) { const j = queue.shift(); inMain(j).then(j.res, j.rej); } else wake(); };
  for (let i = 0; i < n; i++) { let w; try { w = new Worker(source(), { type: 'module' }); } catch { continue; } pool.push(w); w.onerror = () => fail(w); w.onmessage = e => { const d = e.data, j = w.job; if (d.ready) { w.ok = true; return wake(); } if (!j) return; if (d.step) return j.onStep?.(d.step); w.job = null; d.error ? j.rej(new Error(d.error)) : j.res(d.result); wake(); }; }
  if (!pool.length) pool.push({ dead: true });
}
/** Построить модуль; → {items, flows, meta} с готовыми BufferGeometry. */
export async function buildModule(mod, detail, onStep) {
  if (!pool) start(); const r = await new Promise((res, rej) => { const j = { n: ++jobs, mod, detail, onStep, res, rej }; if (pool.every(w => w.dead)) return inMain(j).then(res, rej); queue.push(j); wake(); });
  return { ...r, items: unpackItems(r.items) };
}
