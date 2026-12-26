// Контекст сборщика геометрии. Одинаков для воркера и основного потока: возвращает только данные, без материалов.
import { IDS } from './ids.js';
// MessageChannel вместо setTimeout: таймеры фоновых вкладок браузер замедляет до 1 с
const waiting = [], node = typeof setImmediate === 'function', ch = node ? null : new MessageChannel(); if (ch) ch.port1.onmessage = () => waiting.shift()?.();
const tick = () => new Promise(r => { if (node) return setImmediate(r); waiting.push(r); ch.port2.postMessage(0); });
/** Нулевые нормали (полюса LatheGeometry, вырожденные треугольники) дают NaN в шейдере — восстанавливаем их по соседям. */
function healNormals(g) {
  const n = g.attributes.normal; if (!n) return g.computeVertexNormals(); const bad = new Set(); for (let i = 0; i < n.count; i++) if (!(n.getX(i) ** 2 + n.getY(i) ** 2 + n.getZ(i) ** 2 > 0.01)) bad.add(i); if (!bad.size) return;
  const acc = new Map(), I = g.index?.array, c = I ? I.length : n.count; for (let t = 0; t < c; t += 3) { const v = [0, 1, 2].map(e => (I ? I[t + e] : t + e)); for (const a of v) if (bad.has(a)) { const s = acc.get(a) || [0, 0, 0]; for (const b of v) if (!bad.has(b)) { s[0] += n.getX(b); s[1] += n.getY(b); s[2] += n.getZ(b); } acc.set(a, s); } }
  for (const i of bad) { const s = acc.get(i) || [0, 1, 0], l = Math.hypot(...s); if (l > 1e-6) n.setXYZ(i, s[0] / l, s[1] / l, s[2] / l); else n.setXYZ(i, 0, 1, 0); }
}
export function makeCtx(onStep) {
  const items = [], flows = [], meta = {};
  return {
    items, flows, meta,
    /** Зарегистрировать геометрию структуры. Повторный вызов с тем же id/side/part добавляет меш к той же структуре. */
    add(id, geometry, o = {}) {
      if (!IDS[id]) throw new Error('Неизвестный ID структуры: ' + id);
      if (!geometry?.attributes?.position?.count) { console.warn('Пустая геометрия', id, o.part || ''); return; }
      healNormals(geometry); items.push({ id, side: o.side || null, part: o.part || null, partLat: o.partLat || null, geometry, o });
    },
    /** Поток частиц вдоль пути: {id, pts, n, speed см/с, size см, color, spread см, shape:'rbc'|'dot', wave?} */
    flow(f) { flows.push(f); },
    /** Метаданные сцены: {view:{az,el,dist,target}, radius, title…}. */
    set(m) { Object.assign(meta, m); },
    /** Отчёт о прогрессе; await обязателен между тяжёлыми участками. */
    async step(label) { onStep?.(label); await tick(); },
  };
}
