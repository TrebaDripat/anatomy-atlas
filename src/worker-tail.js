/** Собирает один модуль: общий организм (detail = null) или разрез органа. */
export async function runBuilder(mod, detail, onStep) {
  const c = __ctx.makeCtx(onStep), M = BUILDERS[mod]; await (detail ? M.buildDetail(c, detail) : M.build(c));
  const [items, transfer] = __pack.packItems(c.items); return [{ items, flows: c.flows, meta: c.meta }, transfer];
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async e => { const { job, mod, detail } = e.data; try { const [r, t] = await runBuilder(mod, detail, s => self.postMessage({ job, step: s })); self.postMessage({ job, result: r }, t); } catch (err) { self.postMessage({ job, error: String(err?.stack || err) }); } };
  self.postMessage({ ready: true });
}
