import fs from 'node:fs'; import { IDS } from '../src/ids.js';
const LISTS = {
  bones: e => !e.parent && (e.sys === 'bone' || e.sys === 'skin'), muscles: e => !e.parent && e.sys === 'muscle',
  cardio: e => (!e.parent && e.sys === 'cardio') || e.parent === 'heart', resp: e => (!e.parent && ['resp', 'urinary', 'endolymph'].includes(e.sys)) || e.parent === 'lung' || e.parent === 'kidney',
  neuro: e => (!e.parent && e.sys === 'neuro') || e.parent === 'brain' || e.parent === 'spine', digest: e => (!e.parent && e.sys === 'digest') || e.parent === 'stomach' || e.parent === 'eye',
};
const F = ['loc', 'sum', 'facts', 'build', 'func', 'blood', 'nerve', 'rel', 'clin', 'links'], only = process.argv[2]; let total = 0;
for (const k in LISTS) {
  if (only && k !== only) continue; const files = fs.readdirSync(new URL('../src/text/', import.meta.url)).filter(f => new RegExp(`^${k}-\\d+\\.js$`).test(f)).sort(), all = {};
  for (const f of files) { const { T } = await import('../src/text/' + f); for (const id in T) { if (all[id]) console.log('ДУБЛЬ', id, f); all[id] = T[id]; } }
  const need = Object.values(IDS).filter(LISTS[k]).map(e => e.id), miss = need.filter(i => !all[i]); let w = 0;
  for (const id in all) { const e = all[id]; if (!need.includes(id)) console.log('ЛИШНИЙ/НЕИЗВЕСТНЫЙ ID', id); for (const f of F) if (!e[f] || !e[f].length) console.log('пусто', id, f); for (const l of e.links || []) if (!IDS[l]) console.log('нет такого ID в links:', id, '→', l); const n = JSON.stringify(e).split(/\s+/).length; w += n; if (n < 140) console.log('мало текста', id, n); }
  total += w; console.log(`${k}: файлов ${files.length}, карточек ${Object.keys(all).length}/${need.length}, слов ${w}, не хватает: ${miss.join(', ') || '—'}`);
}
console.log('слов всего', total);
