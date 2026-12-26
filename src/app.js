// Приложение: реестр структур, слои, инспектор, поиск, препарирование, метки, переходы «тело ↔ разрез».
import * as THREE from 'three';
import { IDS, SYSTEMS, DETAILS } from './ids.js';
import { BODY_MODULES, DETAIL_MODULES } from './modules.js';
import { createViewer } from './viewer.js';
import { buildModule } from './builder.js';
import { clamp } from './kernel.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ENT = { '&': 38, '<': 60, '>': 62, '"': 34 };
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${ENT[c]};`);
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const icon = n => `<svg class="i"><use href="#i-${n}"/></svg>`;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const dur = s => (REDUCED ? 0 : s);

// ───────── ANATOMY_DATA: единый реестр. id → {ru, lat, sys, pair, parent, detail, card (карточка), nodes (3D-узлы текущей сцены)}
const ANATOMY_DATA = {}, CARDS = typeof TEXTS === 'undefined' ? {} : TEXTS;
for (const id in IDS) ANATOMY_DATA[id] = { ...IDS[id], card: CARDS[id] || null, nodes: [] };
const D = ANATOMY_DATA, partsOf = d => Object.values(D).filter(e => e.parent === d);

const S = { mode: 'body', sel: null, hover: null, iso: false, xray: false, links: false, pins: true, anim: !REDUCED, hidden: new Set(), clip: { axis: null, pos: 0.5, flip: false }, explode: 0, hist: [], preset: 'all', layers: Object.fromEntries(Object.keys(SYSTEMS).map(k => [k, { on: true, op: 1 }])) };
const PRESETS = {
  all:     { ru: 'Весь организм',   l: { skin: 0.2, bone: 1, muscle: 0.12, cardio: 1, resp: 1, neuro: 1, digest: 1, urinary: 1, endolymph: 1 } },
  organs:  { ru: 'Скелет и органы', l: { skin: 0.16, bone: 1, resp: 1, digest: 1, urinary: 1, cardio: 1, endolymph: 1 } },
  vessels: { ru: 'Сосуды и нервы',  l: { skin: 0.16, bone: 0.14, cardio: 1, neuro: 1, endolymph: 0.9 } },
  bones:   { ru: 'Только скелет',   l: { bone: 1 } },
  muscles: { ru: 'Мышцы',           l: { bone: 1, muscle: 1, cardio: 1 } },
  skin:    { ru: 'Внешний вид',     l: { skin: 1 } },
};
const VIEWS = [['front', 'Спереди', { az: 0, el: 3 }], ['back', 'Сзади', { az: 180, el: 3 }], ['side', 'Сбоку', { az: 90, el: 3 }], null,
  ['head', 'Голова', { az: 24, el: 5, target: [0, 163.5, 0], r: 15.5 }], ['chest', 'Грудная клетка', { az: 12, el: 5, target: [0, 132, -1], r: 21 }], ['belly', 'Живот', { az: 10, el: 5, target: [0, 110, 0], r: 19 }], ['pelvis', 'Таз', { az: 14, el: 8, target: [0, 93.5, -1], r: 18 }], null, ['reset', 'Сброс', null]];
const PINS_BODY = ['frontal', 'mandible', 'clavicle:L', 'sternum', 'humerus:R', 'radius:R', 'ulna:R', 'hip-bone:R', 'sacrum', 'femur:R', 'patella:R', 'tibia:R', 'fibula:R', 'vert-l#L3', 'm-deltoid:L', 'm-pec-major:L', 'm-biceps:L', 'm-rectus-abd:L', 'm-ext-oblique:R', 'm-rectus-fem:L', 'm-vastus-lat:R', 'm-gastrocnemius:L', 'm-tib-ant:L', 'm-latissimus:L', 'm-glut-max:L', 'm-trapezius:R', 'heart', 'aorta-arch', 'aorta-abd', 'ivc', 'carotid:L', 'jugular-v:R', 'femoral-a:L', 'femoral-v:R', 'saphenous-v:L', 'brachial-a:L', 'trachea', 'larynx', 'lung-r-sup', 'lung-r-inf', 'lung-l-sup', 'cerebrum:R', 'cerebellum', 'spinal-cord', 'plexus-brachial:R', 'n-median:R', 'n-ulnar:R', 'n-femoral:R', 'n-sciatic:L', 'n-tibial:R', 'liver-r', 'stomach', 'gallbladder', 'pancreas', 'spleen', 'colon-trans', 'jejunum', 'colon-asc', 'colon-desc', 'kidney-r', 'kidney-l', 'bladder', 'thyroid', 'thymus', 'ln-axillary:R', 'ln-inguinal:R'];
const SHORT = { heart: 'сердце', brain: 'мозг', lung: 'лёгкое', kidney: 'почка', stomach: 'желудок', spine: 'позвоночник', eye: 'глаз' };

// ───────── сцена
function fatal(t) { const e = $('#load .err'); e.hidden = false; e.textContent = t; }
const stage = $('#stage'); let V;
try { V = createViewer(stage); } catch (e) { fatal('Не удалось запустить WebGL 2. Включите аппаратное ускорение в настройках браузера или откройте атлас в другом браузере.\n' + e.message); throw e; }

// ───────── построение интерфейса
$('.presets').innerHTML = Object.entries(PRESETS).map(([k, p]) => `<button class="btn" data-preset="${k}">${p.ru}</button>`).join('');
$('#layers .rows').innerHTML = Object.entries(SYSTEMS).map(([k, s]) => `<div class="layer" data-sys="${k}" style="--c:${s.color}"><button class="eye" aria-label="Показать или скрыть: ${s.ru}"></button><div class="mid"><button class="nm" title="${s.lat}">${s.ru}</button><input type="range" min="0" max="100" aria-label="Непрозрачность: ${s.ru}" style="--c:${s.color}"></div><output></output></div>`).join('');
$('#axis').innerHTML = [['', 'Нет', ''], ['x', 'X<small>сагитт.</small>', 'Сагиттальный срез: правая и левая половины'], ['y', 'Y<small>аксиал.</small>', 'Аксиальный (горизонтальный) срез: верх и низ'], ['z', 'Z<small>корон.</small>', 'Корональный (фронтальный) срез: перед и зад']].map(([k, t, h]) => `<button data-ax="${k}" title="${h || 'Убрать сечение'}">${t}</button>`).join('') + '<button data-flip title="Показать другую половину" aria-label="Перевернуть срез" style="flex:0 0 34px">⇄</button>';
$('#tgl').innerHTML = [['pins', 'Метки структур', 'M'], ['anim', 'Физиологические анимации', 'A'], ['links', 'Режим связей', 'C']].map(([k, t, b]) => `<button class="tgl" data-t="${k}"><i></i>${t}<kbd>${b}</kbd></button>`).join('');
$('#views').innerHTML = VIEWS.map(v => (v ? `<button data-v="${v[0]}">${v[1]}</button>` : '<hr>')).join('');
const fillR = r => r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min)) * 100 + '%');

function drawLayers() {
  for (const el of $$('.layer')) {
    const l = S.layers[el.dataset.sys], r = $('input', el), eye = $('.eye', el);
    el.classList.toggle('off', !l.on); eye.innerHTML = icon(l.on ? 'eye' : 'off'); eye.setAttribute('aria-pressed', l.on);
    r.value = Math.round(l.op * 100); r.disabled = !l.on; fillR(r); $('output', el).textContent = l.on ? Math.round(l.op * 100) + ' %' : 'скрыта';
  }
  for (const b of $$('[data-preset]')) b.setAttribute('aria-pressed', S.preset === b.dataset.preset);
}
function applyPreset(k) {
  S.preset = k; for (const s in S.layers) { const o = PRESETS[k].l[s]; S.layers[s].on = o != null; if (o != null) S.layers[s].op = o; }
  S.iso = S.xray = false; drawLayers(); drawHead(); refresh();
}
$('.presets').onclick = e => { const b = e.target.closest('[data-preset]'); if (b) applyPreset(b.dataset.preset); };
$('#layers .rows').addEventListener('click', e => { const el = e.target.closest('.layer'); if (!el || e.target.matches('input')) return; const l = S.layers[el.dataset.sys]; l.on = !l.on; if (l.on && l.op < 0.05) l.op = 1; S.preset = null; drawLayers(); refresh(); });
$('#layers .rows').addEventListener('input', e => { const l = S.layers[e.target.closest('.layer').dataset.sys]; l.op = e.target.value / 100; S.preset = null; drawLayers(); refresh(); });

function drawParts() {
  const body = S.mode === 'body'; $('#layers').hidden = !body; $('#parts').hidden = body; $('#back').hidden = body; if (body) return;
  $('#parts .rows').innerHTML = partsOf(S.mode).filter(e => e.nodes.length).map(e => `<div class="prow${S.hidden.has(e.id) ? ' off' : ''}${S.sel?.id === e.id ? ' sel' : ''}" data-id="${e.id}"><button aria-label="Показать или скрыть: ${esc(e.ru)}">${icon(S.hidden.has(e.id) ? 'off' : 'eye')}</button><button class="nm">${esc(e.ru)}<span lang="la">${esc(e.lat)}</span></button></div>`).join('');
}
$('#parts').addEventListener('click', e => {
  if (e.target.closest('#showall')) { S.hidden.clear(); S.iso = false; drawParts(); drawHead(); return refresh(); }
  const r = e.target.closest('.prow'); if (!r) return; const id = r.dataset.id; if (e.target.closest('.nm')) return select({ id }, { fly: true });
  if (S.hidden.has(id)) S.hidden.delete(id); else S.hidden.add(id); drawParts(); refresh();
});
$('#parts').addEventListener('pointerover', e => { const r = e.target.closest('.prow'); setHover(r ? D[r.dataset.id].nodes[0] : null, null); });
$('#parts').addEventListener('pointerleave', () => setHover(null));

// ───────── срез, разнос, переключатели
const AX = { x: 'Сагиттальный срез', y: 'Аксиальный срез', z: 'Корональный срез' };
function drawTools() {
  const c = S.clip, f = $('[data-flip]'), d = $('#depth'), x = $('#explode');
  for (const b of $$('[data-ax]')) b.setAttribute('aria-pressed', (c.axis || '') === b.dataset.ax);
  f.disabled = !c.axis; f.setAttribute('aria-pressed', !!(c.axis && c.flip)); d.disabled = !c.axis; d.value = c.pos * 1000; fillR(d);
  $('#axname').textContent = c.axis ? AX[c.axis] : 'Глубина среза';
  $('#axpos').textContent = c.axis && V.clip ? `${c.axis.toUpperCase()} = ${V.clip.world.toFixed(1).replace('.', ',').replace('-', '−')}${S.mode === 'body' ? ' см' : ''}` : '—';
  x.value = S.explode * 100; fillR(x); $('#expv').textContent = Math.round(S.explode * 100) + ' %';
  for (const b of $$('.tgl')) b.setAttribute('aria-pressed', !!S[b.dataset.t]);
}
function applyClip() { const c = S.clip; V.setClip(c.axis, c.pos, c.flip); drawTools(); }
/** Развернуть камеру к плоскости среза, если она смотрит на неё с невидимой стороны. */
function faceCut() {
  const { az, el } = V.view(), a = S.clip.axis, ok = { x: az > 25 && az < 155, z: Math.abs(az) < 65, y: el > 28 }[a];
  if (!ok) V.fly({ x: { az: 62, el: 6 }, z: { az: 18, el: 6 }, y: { az, el: 48 } }[a], dur(0.9));
}
$('#axis').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if ('flip' in b.dataset) S.clip.flip = !S.clip.flip;
  else { const a = b.dataset.ax || null; if (a && a !== S.clip.axis) { S.clip.pos = S.mode === 'body' ? { x: 0.5, y: 0.66, z: 0.55 }[a] : 0.5; S.clip.flip = false; } S.clip.axis = a; if (a) faceCut(); }
  applyClip();
};
$('#depth').oninput = e => { S.clip.pos = e.target.value / 1000; applyClip(); };
$('#explode').oninput = e => { S.explode = e.target.value / 100; V.explodeT = S.explode; drawTools(); refresh(); frameRow(); };
/** В общем организме системы расходятся в ряд — камера отъезжает так, чтобы ряд помещался целиком. */
function frameRow() { if (S.mode === 'body') V.fly({ target: [0, 88, 0], dist: V.fitRect(44 + V.rowHalf() * S.explode, 93) }, dur(0.45)); }
$('#tgl').onclick = e => { const b = e.target.closest('.tgl'); if (b) toggle(b.dataset.t); };
function toggle(k) {
  S[k] = !S[k];
  if (k === 'anim') V.animate = S.anim;
  if (k === 'links' && S.links) { S.iso = S.xray = false; if (!S.sel) toast('Выберите структуру: подсветятся соседние и функционально связанные'); }
  if (k === 'iso' && S.iso) S.xray = S.links = false;
  if (k === 'xray' && S.xray) S.iso = S.links = false;
  drawTools(); drawHead(); refresh();
}

// ───────── видимость и подсветка узлов
let dirtyPins = true;
const matchSel = (n, s) => s && n.id === s.id && (!s.side || n.side === s.side);
const linksOf = id => new Set((D[id]?.card?.links || []).filter(l => D[l]));
function refresh() {
  const s = S.sel, link = S.links && s ? linksOf(s.id) : null, body = S.mode === 'body';
  for (const n of V.nodes.values()) {
    const l = S.layers[n.sys], me = matchSel(n, s), near = link?.has(n.id); let op = body ? (l.on ? l.op : 0) : S.hidden.has(n.id) ? 0 : 1, hi = 0;
    if (S.iso && s) op = me ? 1 : 0;
    else if (S.xray && s) op = me ? 1 : Math.min(op, n.id === 'skin' ? 0.12 : 0.09);
    else if (link) op = me || near ? 1 : Math.min(op, 0.08);
    if (body && l.on && (n.sys === 'muscle' || n.sys === 'bone') && !S.iso && !S.xray && !link) op += (1 - op) * clamp(S.explode * 1.6); // в ряду систем призрачные слои становятся плотными
    if (me) { op = 1; hi = !s.part || n.part === s.part ? 0.62 : 0.2; } else if (near) hi = 0.3;
    if (S.hover === n) hi = Math.max(hi, 0.42);
    if (n.opT !== op) dirtyPins = true; n.opT = op; n.hiT = hi;
  }
  if (body) V.setColumns(Object.keys(S.layers).filter(k => S.layers[k].on && S.layers[k].op > 0.02));
}

// ───────── наведение, клик, двойной клик
const tip = $('#tip'); let ptr = null, down = null, lastPick = 0;
const sideRu = s => (s === 'L' ? 'левая сторона' : s === 'R' ? 'правая сторона' : '');
function setHover(n, at) {
  if (S.hover !== n) {
    S.hover = n; refresh(); stage.classList.toggle('over', !!n);
    if (n) { const e = D[n.id]; tip.style.setProperty('--c', SYSTEMS[e.sys].color); tip.innerHTML = `<b>${esc(n.part ? `${n.part} — ${e.ru}` : e.ru)}</b><span class="mono" lang="la">${esc(n.partLat || e.lat)}</span><small>${esc(SYSTEMS[e.sys].ru)}${n.side ? ', ' + sideRu(n.side) : ''}</small>`; }
  }
  tip.classList.toggle('on', !!(n && at));
  if (n && at) { const r = tip.getBoundingClientRect(); tip.style.transform = `translate(${Math.min(innerWidth - r.width - 8, at[0] + 16)}px,${at[1] + 18 + r.height > innerHeight ? at[1] - r.height - 12 : at[1] + 18}px)`; }
}
stage.addEventListener('pointermove', e => { ptr = e.pointerType === 'mouse' ? [e.clientX, e.clientY] : null; if (down) { down.d = Math.max(down.d, Math.hypot(e.clientX - down.x, e.clientY - down.y)); if (down.d > 5) { overview = false; setHover(null); } } });
stage.addEventListener('pointerleave', () => { ptr = null; setHover(null); });
stage.addEventListener('wheel', () => { overview = false; }, { passive: true });
stage.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, d: 0, b: e.button }; document.body.classList.remove('menu'); });
addEventListener('pointerup', e => {
  const d = down; down = null; if (!d || d.b || d.d > 5 || !stage.contains(e.target)) return;
  const n = V.pick(e.clientX, e.clientY); if (n) select({ id: n.id, side: n.side, part: n.part }); else if (S.sel && !S.iso) select(null);
});
stage.addEventListener('dblclick', e => { const n = V.pick(e.clientX, e.clientY); if (!n) return; const d = S.mode === 'body' && D[n.id].detail; if (d) openDetail(d); else flyTo({ id: n.id, side: n.side, part: n.part }); });
V.tick.push(() => { const t = performance.now(); if (ptr && !down && calm() && t - lastPick > 40) { lastPick = t; setHover(V.lookup(ptr[0], ptr[1]), ptr); } });

// ───────── выбор и перелёт
const nodesOf = s => (D[s.id]?.nodes || []).filter(n => (!s.side || n.side === s.side) && (!s.part || n.part === s.part));
function select(s, { fly = false, push = true, reveal = false } = {}) {
  if (s && D[s.id].pair && !s.side && S.mode === 'body') { const c = V.camera.position, a = D[s.id].nodes.slice().sort((p, q) => c.distanceToSquared(p.center) - c.distanceToSquared(q.center)); if (a.length) s.side = a[0].side; }
  if (push && S.sel && s && S.sel.id !== s.id) S.hist.push({ ...S.sel });
  S.sel = s && { id: s.id, side: s.side || null, part: s.part || null }; if (!s) S.iso = S.xray = false;
  const was = document.body.classList.contains('insp'); document.body.classList.toggle('insp', !!s); insets(); if (overview && was !== !!s && !fly) { const c = insC; insC = { ...insT }; V.setInsets(insC); const v = S.mode === 'body' ? { target: [0, 88, 0], dist: V.fitDist(93) } : detailFit(V.view().az, V.view().el); insC = c; V.setInsets(insC); V.fly(v, dur(0.5)); } drawHead(); drawCard(); drawParts(); drawTools(); refresh();
  if (s && fly) flyTo(S.sel); if (s && reveal) revealIfHidden(S.sel);
  if (s && S.mode === 'body' && D[s.id].detail) prefetch(D[s.id].detail).catch(() => {});
}
/** Если структура закрыта соседними — включить «Рентген», чтобы поиск всегда приводил к видимому результату. */
function revealIfHidden(s) {
  setTimeout(() => {
    if (S.sel?.id !== s.id || S.iso || S.xray || S.links) return; const ns = nodesOf(s); if (!ns.length) return;
    const seen = ns.some(n => { const p = V.screen(n.pin.clone().add(n.off)), h = V.pick(p[0], p[1]); return h && h.id === s.id; });
    if (!seen) { S.xray = true; drawHead(); refresh(); toast('Структура закрыта соседними, включён режим «Рентген»'); }
  }, REDUCED ? 60 : 1200);
}
function flyTo(s) {
  overview = false;
  let ns = nodesOf(s); if (!ns.length) ns = D[s.id].nodes; if (!ns.length) return;
  const b = new THREE.Box3(); for (const n of ns) b.union(n.box.clone().translate(n.off));
  const c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length() / 2; let { az, el } = V.view();
  if (S.mode === 'body') { // подлёт с той стороны, где структура ближе к поверхности
    const p = ns[0].pin, axX = Math.abs(c.x) > 16 && c.y > 64 ? c.x : c.y < 84 ? Math.sign(c.x) * 8.9 : 0, axZ = c.y > 152 ? -0.5 : c.y > 84 ? -3 : -0.8;
    let t = Math.atan2(p.x - axX, p.z - axZ) * 180 / Math.PI; const back = Math.abs(t) > (r > 14 ? 115 : 100);
    t = back ? (r > 14 ? 155 * Math.sign(t || 1) : t) : t * (r > 14 ? 0.35 : 0.6);
    if (Math.abs((((t - az) % 360) + 540) % 360 - 180) > 55) az = t; el = clamp(el, -8, 22);
  }
  V.fly({ target: c.toArray(), dist: V.fitDist(Math.max(r * 1.4, S.mode === 'body' ? 6.5 : V.radius * 0.24)), az, el }, dur(1.15));
}

// ───────── инспектор
const sysC = id => SYSTEMS[D[id].sys].color, chip = id => `<button class="chip" data-go="${id}" style="--c:${sysC(id)}">${esc(D[id].ru)}</button>`;
function drawHead() {
  const s = S.sel; if (!s) return; const e = D[s.id], both = S.mode === 'body' && e.pair && new Set(e.nodes.map(n => n.side)).size > 1, n = s.part && nodesOf(s)[0], det = S.mode === 'body' ? e.detail : null;
  $('#right header').innerHTML = `<div class="sysline" style="--c:${SYSTEMS[e.sys].color}">${esc(SYSTEMS[e.sys].ru)} система<span class="sp"></span>
    <button class="ib" data-a="prev" title="К предыдущей структуре" aria-label="К предыдущей структуре" ${S.hist.length ? '' : 'disabled'}>${icon('back')}</button><button class="ib" data-a="fly" title="Приблизить (F)" aria-label="Приблизить">${icon('target')}</button><button class="ib" data-a="close" title="Закрыть (Esc)" aria-label="Закрыть описание">${icon('close')}</button></div>
    <h2 class="t">${esc(e.ru)}</h2><div class="lat" lang="la">${esc(e.lat)}</div>
    ${s.part ? `<div class="inst">Выбрано: <b>${esc(s.part)}</b>${n?.partLat ? ` <span class="mono" lang="la">${esc(n.partLat)}</span>` : ''}</div>` : ''}
    ${both ? `<div class="seg sides" role="group" aria-label="Сторона тела"><button data-side="R" aria-pressed="${s.side === 'R'}">Правая</button><button data-side="L" aria-pressed="${s.side === 'L'}">Левая</button><button data-side="" aria-pressed="${!s.side}">Обе</button></div>` : ''}
    <div class="acts">${det ? `<button class="btn pri" data-a="detail">${icon('cut')}Детальный разрез: ${esc(SHORT[det])}</button>` : ''}<button class="btn" data-a="iso" aria-pressed="${S.iso}" title="Оставить только выбранную структуру (I)">Изолировать</button><button class="btn" data-a="xray" aria-pressed="${S.xray}" title="Остальные структуры полупрозрачные (X)">Рентген</button><button class="btn" data-a="links" aria-pressed="${S.links}" title="Соседние и функционально связанные (C)">Связи</button></div>`;
}
function drawCard() {
  const s = S.sel, c = $('#card'); if (!s) return; const e = D[s.id], t = e.card;
  const list = a => { a = [].concat(a); return a.length > 1 ? `<ul>${a.map(x => `<li>${md(x)}</li>`).join('')}</ul>` : `<p>${md(a[0])}</p>`; }, sec = (h, a) => (a?.length ? `<h3>${h}</h3>${list(a)}` : '');
  const parts = e.detail ? partsOf(e.detail) : [], own = [...new Map(e.nodes.filter(n => n.part && (!s.side || n.side === s.side)).map(n => [n.part, n])).values()], H = [];
  if (t) {
    H.push(`<p class="sum">${md(t.sum)}</p>`); if (t.facts?.length) H.push(`<dl class="facts">${t.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`); H.push(sec('Расположение', t.loc));
  } else H.push('<p class="sum">Описание этой структуры не загружено.</p>');
  if (parts.length) H.push(`<h3>Мелкие части в детальном разрезе</h3><div class="plist">${parts.map(p => `<button data-go="${p.id}"><div>${esc(p.ru)}<span lang="la">${esc(p.lat)}</span></div>${icon('next')}</button>`).join('')}</div>`);
  if (own.length > 1) H.push(`<h3>Отдельные элементы модели</h3><div class="chips">${own.map(n => `<button class="chip" data-part="${esc(n.part)}" style="--c:${sysC(s.id)}">${esc(n.part)}</button>`).join('')}</div>`);
  if (t) { H.push(sec('Строение', t.build), sec('Функции и физиология', t.func), sec('Кровоснабжение', t.blood), sec('Иннервация', t.nerve), sec('Анатомические связи', t.rel), sec('Клиническое значение и варианты строения', t.clin)); const l = (t.links || []).filter(x => D[x]); if (l.length) H.push(`<h3>Связанные структуры</h3><div class="chips">${l.map(chip).join('')}</div>`); }
  if (e.parent) H.push(`<h3>Орган в общем организме</h3><div class="chips">${DETAILS[e.parent].of.slice(0, 5).map(chip).join('')}</div>`);
  c.innerHTML = H.join(''); c.scrollTop = 0;
}
$('#right').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a;
  if (b.dataset.go) return go(b.dataset.go);
  if (b.dataset.part) { S.sel.part = S.sel.part === b.dataset.part ? null : b.dataset.part; drawHead(); refresh(); return flyTo(S.sel); }
  if ('side' in b.dataset) { S.sel.side = b.dataset.side || null; S.sel.part = null; drawHead(); refresh(); return flyTo(S.sel); }
  if (a === 'close') select(null); else if (a === 'fly') flyTo(S.sel); else if (a === 'detail') openDetail(D[S.sel.id].detail);
  else if (a === 'prev') { const p = S.hist.pop(); if (p) go(p.id, { side: p.side, part: p.part, push: false }); } else if (a) toggle(a);
});
/** Перейти к любой структуре атласа, при необходимости сменив сцену. */
async function go(id, { side = null, part = null, push = true } = {}) {
  const m = D[id].parent || 'body'; if (S.mode !== m) { if (m === 'body') await closeDetail(true); else await openDetail(m, true); if (S.mode !== m) return; }
  S.hidden.delete(id); select({ id, side, part }, { fly: true, push, reveal: true });
}

// ───────── живой поиск по русским и латинским названиям, синонимам и подписанным элементам
const nrm = s => s.toLowerCase().replace(/ё/g, 'е'), hits = $('#hits'), q = $('#q'); let cur = 0, found = [], extra = [];
const INDEX = Object.values(D).map(e => ({ e, ru: nrm(e.ru), lat: nrm(e.lat), al: nrm(e.alias + ' ' + (e.parent ? SHORT[e.parent] : '')) }));
function score(words, ru, lat, al) {
  let s = 0; const f = (x, k) => (x.startsWith(k) ? 9 : x.includes(' ' + k) ? 7 : x.includes(k) ? 4 : 0);
  for (const k of words) { const b = Math.max(f(ru, k), f(lat, k) * 0.95, f(' ' + al, k) * 0.7); if (!b) return 0; s += b + (ru.split(/[\s,()]+/).includes(k) ? 1.5 : 0); } // целое слово важнее части return s + 3 / (1 + ru.length / 12);
}
function search(t) {
  const w = nrm(t).trim().split(/\s+/).filter(Boolean); if (!w.length) return [];
  const a = INDEX.map(i => ({ id: i.e.id, ru: i.e.ru, lat: i.e.lat, s: score(w, i.ru, i.lat, i.al) + (i.e.parent ? 0 : 0.6) })), b = extra.map(x => ({ ...x, s: score(w, nrm(x.ru), nrm(x.lat), '') - 0.4 }));
  return [...a, ...b].filter(x => x.s > 0.7).sort((x, y) => y.s - x.s).slice(0, 40);
}
function drawHits() {
  const w = nrm(q.value).trim().split(/\s+/).filter(Boolean), mark = s => { const n = nrm(s), k = w.find(x => n.includes(x)); if (!k) return esc(s); const i = n.indexOf(k); return esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + k.length)) + '</mark>' + esc(s.slice(i + k.length)); };
  hits.hidden = !q.value.trim();
  hits.innerHTML = found.length ? found.map((h, i) => `<button class="hit" role="option" data-i="${i}" aria-selected="${i === cur}" style="--c:${sysC(h.id)}"><b>${mark(h.ru)}</b><small>${D[h.id].parent ? 'разрез: ' + SHORT[D[h.id].parent] : ''}</small><em lang="la">${mark(h.lat)}</em></button>`).join('') : '<div class="none">Ничего не найдено. Попробуйте латинское название или часть слова.</div>';
  $('[aria-selected=true]', hits)?.scrollIntoView({ block: 'nearest' });
}
function pickHit(i) { const h = found[i]; if (!h) return; q.value = ''; hits.hidden = true; q.blur(); go(h.id, { side: h.side, part: h.part }); }
q.oninput = () => { found = search(q.value); cur = 0; drawHits(); }; q.onfocus = () => q.value && drawHits();
q.onkeydown = e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cur = clamp(cur + (e.key === 'ArrowDown' ? 1 : -1), 0, Math.max(0, found.length - 1)); drawHits(); }
  else if (e.key === 'Enter') pickHit(cur); else if (e.key === 'Escape') { q.value = ''; hits.hidden = true; q.blur(); e.stopPropagation(); }
};
hits.onclick = e => { const b = e.target.closest('.hit'); if (b) pickHit(+b.dataset.i); };
addEventListener('pointerdown', e => { if (!e.target.closest('#search')) hits.hidden = true; });

// ───────── ракурсы и клавиатура
const detailFit = (az, el) => V.fitView(az, el, innerWidth > 1100 ? 150 : 12, 14);
function home(d = 1.2) {
  overview = true;
  if (S.mode === 'body') return V.fly({ az: 0, el: 3, target: [0, 88, 0], dist: V.fitDist(93) }, dur(d));
  const m = V.model?.meta?.view || {}; V.fly(detailFit(m.az ?? 0, m.el ?? 6), dur(d));
}
function view(k) {
  if (k === 'reset') { S.clip = { axis: null, pos: 0.5, flip: false }; S.explode = V.explodeT = 0; S.iso = S.xray = S.links = false; S.hidden.clear(); if (S.sel) select(null); if (S.mode === 'body') applyPreset('all'); applyClip(); drawParts(); refresh(); return home(); }
  const v = VIEWS.find(x => x && x[0] === k)[2]; overview = !v.target;
  if (S.mode !== 'body') { if (v.target) return closeDetail().then(() => view(k)); return V.fly(detailFit(v.az, v.el), dur(1)); }
  V.fly(v.target ? { az: v.az, el: v.el, target: v.target, dist: V.fitDist(v.r) } : { ...v, target: [0, 88, 0], dist: V.fitDist(93) }, dur(1.1));
}
$('#views').onclick = e => { const b = e.target.closest('[data-v]'); if (b) view(b.dataset.v); };
const KEYS = { m: 'pins', ь: 'pins', a: 'anim', ф: 'anim', c: 'links', с: 'links', i: 'iso', ш: 'iso', x: 'xray', ч: 'xray', f: 'fly', а: 'fly', d: 'detail', в: 'detail' };
addEventListener('keydown', e => {
  if (e.target.matches?.('input[type=search]') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); return q.focus(); }
  if (e.key === 'Escape') { if (S.iso || S.xray) { S.iso = S.xray = false; drawHead(); refresh(); } else if (S.sel) select(null); else if (S.mode !== 'body') closeDetail(); return; }
  const a = KEYS[e.key.toLowerCase()]; if (!a) return; if (['pins', 'anim', 'links'].includes(a)) return toggle(a); if (!S.sel) return;
  if (a === 'fly') flyTo(S.sel); else if (a === 'detail') { if (S.mode === 'body' && D[S.sel.id].detail) openDetail(D[S.sel.id].detail); } else toggle(a);
});
$('#menu').onclick = () => document.body.classList.toggle('menu');

// ───────── метки-выноски: две колонки по сторонам модели, линии к якорям, скрытие закрытых соседями
const pinBox = $('#pins'), svg = $('svg', pinBox), v3 = new THREE.Vector3(), clean = s => s.replace(/\s*\(.*\)/, ''); let pins = [], scan = false, idle = 0, lastCam = '';
const calm = () => idle > 0.12; // камера и состав сцены не меняются
function buildPins() {
  for (const p of pins) p.el.remove(); svg.innerHTML = '';
  const body = S.mode === 'body', src = body ? PINS_BODY.map(k => V.nodes.get(k)).filter(Boolean) : partsOf(S.mode).map(e => e.nodes[0]).filter(Boolean);
  pins = src.map((n, i) => {
    const el = document.createElement('button'), g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); el.className = 'pin'; el.tabIndex = -1; el.textContent = clean(D[n.id].ru) + (n.part && body ? ', ' + n.part : ''); pinBox.append(el); g.innerHTML = '<line/><line/><circle r="2.5"/>'; svg.append(g);
    el.onclick = () => select({ id: n.id, side: n.side, part: body ? n.part : null }, { fly: true }); el.onpointerenter = () => setHover(n); el.onpointerleave = () => setHover(null);
    return { n, el, g, w: el.offsetWidth, seen: body ? 0 : 1, a: 0, pr: i, L: g.children, hide: true };
  });
}
function layoutPins(dt) {
  const { W, H, ins } = V.size(), show = S.pins && !!V.root; pinBox.style.display = show ? '' : 'none';
  const cam = V.camera.position.toArray().map(x => x.toFixed(1)).join() + V.explode.toFixed(2) + [W, H, ins.l | 0, ins.r | 0, V.clip?.pos]; if (cam !== lastCam || dirtyPins) { lastCam = cam; dirtyPins = false; idle = 0; scan = true; } else idle += dt; if (!show) return;
  const top = 62, bot = H - ins.b - 16, cx = ins.l + (W - ins.l - ins.r) / 2, inside = s => s[0] > ins.l && s[0] < W - ins.r && s[1] > 0 && s[1] < H;
  let xL = 1e9, xR = -1e9; const act = [];
  for (const p of pins) {
    v3.copy(p.n.pin).add(p.n.off); p.s = V.screen(v3); p.on = p.n.op > 0.3 && p.s[2] && !(V.clip && V.clipPlane.distanceToPoint(v3) < -0.3); p.hide = true;
    if (p.on && inside(p.s) && p.s[1] < bot + 20 && (p.seen || S.hover === p.n)) { act.push(p); xL = Math.min(xL, p.s[0]); xR = Math.max(xR, p.s[0]); }
  }
  // когда камера остановилась, видимость всех якорей проверяется одним обращением к карте ID
  if (scan && idle > 0.3) { scan = false; for (const p of pins) if (p.on && inside(p.s)) { const near = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]; p.seen = near.some(([a, b]) => V.lookup(p.s[0] + a, p.s[1] + b)?.id === p.n.id) ? 1 : 0; } }
  const lim = Math.min(Math.floor((bot - top) / 21), W < 480 ? 6 : W - ins.l - ins.r < 620 ? 9 : 22), mid = act.length && S.mode !== 'body' ? (xL + xR) / 2 : cx, cols = [[], []];
  for (const p of act.sort((a, b) => a.pr - b.pr)) { let c = p.s[0] < mid ? 0 : 1; if (cols[c].length >= lim) c = 1 - c; if (cols[c].length >= lim) continue; p.hide = false; cols[c].push(p); }
  const half = Math.max(120, Math.min((W - ins.l - ins.r) / 2 - 8, Math.max(cx - xL, xR - cx) + 90));
  cols.forEach((col, c) => {
    col.sort((a, b) => a.s[1] - b.s[1]); const n = col.length; if (!n) return; const y = col.map(p => p.s[1]);
    for (let it = 0; it < 24; it++) { for (let i = 1; i < n; i++) { const o = 21 - (y[i] - y[i - 1]); if (o > 0) { y[i] += o / 2; y[i - 1] -= o / 2; } } y[0] = Math.max(top, y[0]); y[n - 1] = Math.min(bot, y[n - 1]); }
    for (let i = 1; i < n; i++) y[i] = Math.max(y[i], y[i - 1] + 20.5);
    col.forEach((p, i) => { const ex = c ? Math.min(W - ins.r - p.w - 10, cx + half) : Math.max(ins.l + p.w + 10, cx - half), same = p.init && p.c === c, k = Math.min(1, dt * 14); p.x = same ? p.x + (ex - p.x) * k : ex; p.y = same ? p.y + (y[i] - p.y) * k : y[i]; p.c = c; p.init = true; });
  });
  for (const p of pins) {
    const vis = !p.hide, hot = S.hover === p.n || matchSel(p.n, S.sel); p.a += ((vis ? 1 : 0) - p.a) * Math.min(1, dt * 10);
    if ((!vis && p.a < 0.02) || p.x == null) { if (p.shown !== false) { p.shown = false; p.el.style.visibility = 'hidden'; p.g.style.display = 'none'; p.init = false; } continue; }
    if (p.shown !== true) { p.shown = true; p.el.style.visibility = ''; p.g.style.display = ''; }
    p.el.style.opacity = p.g.style.opacity = p.a.toFixed(2); p.el.style.transform = `translate(${(p.c ? p.x : p.x - p.w).toFixed(1)}px,${(p.y - 9).toFixed(1)}px)`;
    const kx = p.c ? p.x - 14 : p.x + 14, set = (l, a, b, c, d) => { l.setAttribute('x1', a); l.setAttribute('y1', b); l.setAttribute('x2', c); l.setAttribute('y2', d); };
    const over = p.c ? p.s[0] > p.x - 4 : p.s[0] < p.x + 4; // якорь под самой подписью — линия не нужна
    if (p.over !== over) { p.over = over; p.L[0].style.display = p.L[1].style.display = over ? 'none' : ''; }
    set(p.L[0], p.x, p.y, kx, p.y); set(p.L[1], kx, p.y, p.s[0], p.s[1]); p.L[2].setAttribute('cx', p.s[0]); p.L[2].setAttribute('cy', p.s[1]);
    if (p.hot !== hot) { p.hot = hot; p.el.classList.toggle('hot', !!hot); p.g.classList.toggle('hot', !!hot); }
  }
}
V.tick.push(layoutPins);

// ───────── переходы «тело ↔ разрез». GPU-ресурсы прежней сцены освобождаются в V.setModel → disposeModel
let bodyModel = null, bodyState = null, busyOn = null; const cache = {};
const wait = ms => new Promise(r => setTimeout(r, ms)), fade = on => { $('#fade').classList.toggle('on', on); return wait(REDUCED ? 0 : 230); };
function busy(t) { const b = $('#busy'); b.hidden = !t; if (t) $('span', b).textContent = t; }
function prefetch(d) { return (cache[d] ||= buildModule(DETAIL_MODULES[d], d, t => { if (busyOn === d && !$('#busy').hidden) busy(DETAILS[d].ru + ': ' + t); }).catch(e => { delete cache[d]; throw e; })); }
function showModel(m) {
  V.setModel(m); for (const id in D) D[id].nodes = []; for (const n of V.nodes.values()) { D[n.id].nodes.push(n); n.op = 0; }
  S.clip = { axis: null, pos: 0.5, flip: false }; S.explode = V.explode = V.explodeT = 0; V.animate = S.anim; S.hover = null; tip.classList.remove('on'); buildPins(); drawParts(); applyClip(); title();
}
function title() {
  const b = S.mode === 'body', d = DETAILS[S.mode]; $('#ttl').textContent = b ? '3D Атлас анатомии человека' : d.ru; $('#ttl2').textContent = b ? `9 систем, ${Object.values(D).filter(e => !e.parent).length} структур` : d.lat; document.title = (b ? '' : d.ru + ' — ') + '3D Атлас анатомии человека';
  try { history.replaceState(null, '', b ? location.pathname + location.search : '#' + S.mode); } catch { /* file:// */ }
}
async function openDetail(d, quiet) {
  if (S.mode === d || busyOn) return; const from = S.sel, was = S.mode; busyOn = d; const t = setTimeout(() => busy(DETAILS[d].ru + ': построение модели'), 180); let m;
  try { m = await prefetch(d); } catch (e) { toast('Не удалось построить разрез: ' + e.message.split('\n')[0]); console.error(e); return; } finally { clearTimeout(t); busyOn = null; busy(null); }
  if (was === 'body') bodyState = { view: V.view(), sel: from, clip: { ...S.clip }, explode: S.explode };
  await fade(true); S.mode = d; S.hidden.clear(); S.iso = S.xray = S.links = false; if (!quiet) { S.sel = null; document.body.classList.remove('insp'); }
  snapInsets(); showModel(m); refresh(); home(0); const v = V.view(); V.fly({ dist: v.dist * 1.35, az: v.az - 24 }, 0); V.fly(v, dur(1.5)); fade(false);
}
async function closeDetail(quiet) {
  if (S.mode === 'body') return; await fade(true); S.mode = 'body'; S.iso = S.xray = S.links = false; S.hidden.clear(); const b = bodyState; if (!quiet) { S.sel = null; document.body.classList.remove('insp'); }
  snapInsets(); showModel(bodyModel); refresh();
  if (b) { V.fly(b.view, 0); S.clip = b.clip; S.explode = V.explode = V.explodeT = b.explode; applyClip(); if (!quiet && b.sel) select(b.sel, { push: false }); } else home(0);
  fade(false);
}
$('#back').onclick = () => closeDetail();

// ───────── окно, уведомления, цикл отрисовки
let tt; function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 3600); }
let insT = { l: 0, r: 0, t: 0, b: 0 }, insC = { ...insT }, overview = false; // overview — камера стоит на общем виде и её никто не двигал
function snapInsets() { insets(); insC = { ...insT }; V.setInsets(insC); }
function insets() {
  const w = innerWidth, insp = document.body.classList.contains('insp'), mob = w <= 760, l = mob || (w <= 1020 && insp) ? 0 : $('#left').offsetWidth + 24, r = !mob && insp ? $('#right').offsetWidth + 24 : 0;
  insT = { l, r, t: 52, b: mob && insp ? innerHeight * 0.56 : 44 }; document.documentElement.style.setProperty('--shift', (l - r) / 2 + 'px');
}
V.tick.push(dt => { let ch = false; for (const k in insT) { const d = insT[k] - insC[k]; if (d) { insC[k] = Math.abs(d) > 0.4 ? insC[k] + d * Math.min(1, dt * 10) : insT[k]; ch = true; } } if (ch) V.setInsets(insC); });
new ResizeObserver(() => { V.resize(); insets(); insC = { ...insT }; V.setInsets(insC); }).observe(stage);
let prev = performance.now(), slow = 0, acc = 0, fr = 0, warm = 0;
function frame(t) {
  requestAnimationFrame(frame); const ms = t - prev; prev = t; if (!V.root || document.hidden) return; V.update(Math.min(0.05, ms / 1000)); V.render(); acc += ms; fr++;
  if (acc > 1000) { // счётчик и автоматическое снижение качества на слабых видеокартах
    const f = Math.round(fr * 1000 / acc); $('#hud').textContent = `${f} кадр/с   ${(V.renderer.info.render.triangles / 1e6).toFixed(1).replace('.', ',')} млн треуг.${S.anim ? '   ЧСС 66   ЧД 14' : ''}`;
    if (++warm > 3) { slow = f < 24 ? slow + 1 : 0; if (slow > 3 && V.quality > 0) { V.setQuality(V.quality - 1); slow = -4; } } acc = fr = 0;
  }
}

// ───────── запуск
async function boot() {
  drawLayers(); drawTools(); title(); insets(); insC = { ...insT }; V.setInsets(insC); requestAnimationFrame(frame);
  const bar = $('#load .bar i'), [st, pc] = $$('#load .st span'), N = BODY_MODULES.length, bad = [], t0 = performance.now(); let done = 0;
  const res = await Promise.all(BODY_MODULES.map(m => buildModule(m, null, s => { st.textContent = s; }).catch(e => { console.error(m, e); bad.push(m); return null; }).finally(() => { done++; bar.style.width = (done / N) * 100 + '%'; pc.textContent = `${done}/${N}`; })));
  const model = { items: [], flows: [], meta: { floor: 0 }, body: true }; for (const r of res) if (r) { model.items.push(...r.items); model.flows.push(...r.flows); }
  if (!model.items.length) return fatal('Не удалось построить модель. Проверьте подключение к интернету: библиотека Three.js загружается с unpkg.com.');
  bodyModel = model; showModel(model); applyPreset('all'); home(0); const v = V.view(); V.fly({ az: -38, dist: v.dist * 1.25 }, 0); V.fly(v, dur(2.2));
  const seen = new Set(); for (const n of V.nodes.values()) if (n.part && !seen.has(n.id + n.part)) { seen.add(n.id + n.part); extra.push({ id: n.id, part: n.part, ru: `${n.part} — ${D[n.id].ru}`, lat: n.partLat || D[n.id].lat }); }
  if (bad.length) toast('Часть систем не построилась: ' + bad.join(', '));
  V.update(0.001); V.render(); $('#load').classList.add('done'); setTimeout(() => $('#load').remove(), 700); window.ATLAS.ready = Math.round(performance.now() - t0);
}
window.ANATOMY_DATA = ANATOMY_DATA;
window.ATLAS = { V, S, D, select, go, openDetail, closeDetail, applyPreset, view, toggle, search, applyClip };
const byHash = () => { const h = decodeURIComponent(location.hash.slice(1)); if (DETAILS[h]) openDetail(h); else if (D[h]) go(h); else if (!h && S.mode !== 'body') closeDetail(); };
/** На машинах с запасом памяти разрезы готовятся заранее, по одному, чтобы открываться мгновенно. */
async function warmUp() { if ((navigator.deviceMemory || 4) < 8 || (navigator.hardwareConcurrency || 4) < 6) return; await wait(4000); for (const d in DETAILS) { while (busyOn || document.hidden) await wait(1000); await prefetch(d).catch(() => {}); await wait(400); } }
boot().then(() => { byHash(); addEventListener('hashchange', byHash); warmUp(); });
