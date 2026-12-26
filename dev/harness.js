// Стенд модулей. URL: /dev/harness.html?mods=heart,resp  (общий организм) или ?detail=heart&mods=heart
// window.H.shot(имя, {az,el,target,dist,fit:'id',hide:[],solo:[],op:{sys|id:0..1},clip:['x',0.5,flip],explode,time,size:[w,h]}) → сохраняет dev/shots/<имя>.png
import * as THREE from 'three'; import { createViewer } from '/src/viewer.js'; import { makeCtx } from '/src/ctx.js'; import { IDS } from '/src/ids.js';
const q = new URLSearchParams(location.search), S = document.getElementById('s'), errs = []; addEventListener('error', e => errs.push(e.message)); addEventListener('unhandledrejection', e => errs.push(String(e.reason?.stack || e.reason)));
const ce = console.error; console.error = (...a) => { errs.push(a.map(String).join(' ').slice(0, 1500)); ce(...a); };
const H = window.H = { ready: false, errs, stats: {} }, V = H.V = createViewer(document.getElementById('v'), { pixelRatio: 1 }); H.THREE = THREE;
H.wait = async () => { const t = performance.now(); while (!H.ready && !errs.length && performance.now() - t < 60000) await fetch('/__ping'); return H.ready; };
const detail = q.get('detail'), mods = (q.get('mods') || '').split(',').filter(Boolean), t0 = performance.now(), all = { items: [], flows: [], meta: {}, body: !detail };
try {
  for (const m of mods) { const c = makeCtx(l => { S.textContent = m + ': ' + l; }), t = performance.now(), M = await import(`/src/${m}.js`); await (detail ? M.buildDetail : M.build)(c, detail); all.items.push(...c.items); all.flows.push(...c.flows); Object.assign(all.meta, c.meta); H.stats[m] = { ms: Math.round(performance.now() - t), items: c.items.length, tris: c.items.reduce((s, i) => s + (i.geometry.index ? i.geometry.index.count : i.geometry.attributes.position.count) / 3, 0) | 0 }; }
  V.setModel(all); H.stats.total = Math.round(performance.now() - t0); H.stats.ids = [...new Set(all.items.map(i => i.id))]; if (detail) H.stats.missing = Object.keys(IDS).filter(i => IDS[i].parent === detail && !H.stats.ids.includes(i));
  const v = all.meta.view || {}; V.fly({ az: 0, el: 4, target: V.center.toArray(), dist: V.fitDist(V.radius), ...v }, 0); H.ready = true; S.textContent = 'ready ' + H.stats.total + ' ms';
} catch (e) { errs.push(e.stack); S.textContent = e.stack; }
const match = (n, k) => n.id === k || n.sys === k || n.key === k || n.id + ':' + n.side === k;
H.apply = (o = {}) => {
  for (const n of V.nodes.values()) { let op = n.id === 'skin' && !o.skin ? 0 : 1; if (o.solo?.length) op = o.solo.some(k => match(n, k)) ? 1 : 0; if (o.hide?.some(k => match(n, k))) op = 0; for (const k in o.op || {}) if (match(n, k)) op = o.op[k]; n.op = n.opT = op; n.hi = n.hiT = o.hi?.some(k => match(n, k)) ? 1 : 0; }
  V.setClip(...(o.clip || [null])); V.explode = V.explodeT = o.explode || 0; V.animate = o.time != null; if (o.time != null) V.time = o.time;
  const to = { az: 0, el: 4, ...o }; if (o.fit) { const b = new THREE.Box3(); for (const n of V.nodes.values()) if ([].concat(o.fit).some(k => match(n, k))) b.union(n.box); to.target = b.getCenter(new THREE.Vector3()).toArray(); to.dist = o.dist || V.fitDist(b.getSize(new THREE.Vector3()).length() / 2 * (o.zoom || 1)); } else { to.target = o.target || V.center.toArray(); to.dist = o.dist || V.fitDist(V.radius * (o.zoom || 1)); }
  V.fly({ az: to.az, el: to.el, target: to.target, dist: to.dist }, 0);
};
H.shot = async (name, o = {}) => { const [w, h] = o.size || [1100, 1100]; V.resize(w, h); H.apply(o); V.update(0); V.render(); V.render(); const blob = await new Promise(r => V.renderer.domElement.toBlob(r, 'image/png')); await fetch('/__shot/' + name, { method: 'POST', body: blob }); return 'dev/shots/' + name + '.png'; };
/** Контактный лист: H.sheet(имя, [{…опции}, …], cols, ячейка) — несколько ракурсов в одном PNG (экономит просмотры). */
H.sheet = async (name, list, cols = 2, cell = 760) => { const c = document.createElement('canvas'), rows = Math.ceil(list.length / cols); c.width = cols * cell; c.height = rows * cell; const g = c.getContext('2d'); for (let i = 0; i < list.length; i++) { V.resize(cell, cell); H.apply(list[i]); V.update(0); V.render(); V.render(); g.drawImage(V.renderer.domElement, (i % cols) * cell, Math.floor(i / cols) * cell); } const blob = await new Promise(r => c.toBlob(r, 'image/png')); await fetch('/__shot/' + name, { method: 'POST', body: blob }); return 'dev/shots/' + name + '.png'; };
if (q.get('live')) { let p = performance.now(); (function f(t) { requestAnimationFrame(f); V.update(Math.min(0.05, (t - p) / 1000)); p = t; V.render(); })(p); }
