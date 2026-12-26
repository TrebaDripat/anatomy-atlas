// Поверхностные сосуды, нервы и лимфатика не должны просвечивать сквозь кожу: вершины ближе margin к настоящей поверхности кожи утапливаются внутрь.
import { gradient } from './kernel.js';
import { bodySDF } from './landmarks.js';
import { skinSDF } from './skin.js';
/** Обёртка контекста: каждая добавляемая геометрия проверяется по skinSDF. */
export function tucked(ctx, margin = 0.14) {
  const f = skinSDF();
  return { ...ctx, add(id, g, o) {
    const p = g.attributes.position; let moved = 0;
    for (let i = 0; i < p.count; i++) {
      const m = p.getX(i) < 0 ? -1 : 1; let x = p.getX(i) * m, y = p.getY(i), z = p.getZ(i); // skinSDF описывает левую половину тела if (bodySDF(x, y, z) < -1.4) continue;
      let d = f(x, y, z); if (d < -margin) continue;
      for (let k = 0; k < 3 && d > -margin; k++) { const n = gradient(f, x, y, z, 0.06), s = Math.min(0.5, (d + margin) / Math.max(0.5, n[3])); x -= n[0] * s; y -= n[1] * s; z -= n[2] * s; d = f(x, y, z); }
      p.setXYZ(i, x * m, y, z); moved++;
    }
    if (moved) p.needsUpdate = true; ctx.add(id, g, o);
  } };
}
