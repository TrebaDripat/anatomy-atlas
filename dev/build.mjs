// Сборка единого index.html: node dev/build.mjs. Геометрия — отдельный текстовый блок, исполняется в Web Workers.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), SRC = path.join(ROOT, 'src'), read = f => fs.readFileSync(path.join(SRC, f), 'utf8');
const { BODY_MODULES, DETAIL_MODULES } = await import('../src/modules.js'), V = '0.186.1';
const vn = f => '__' + f.replace(/\.js$/, '').replace(/[^\w]/g, '_');
/** Склеивает модули: каждый становится IIFE, возвращающим свои экспорты; внешние импорты поднимаются наверх. */
function bundle(entries) {
  const done = new Map(), ext = new Set(), out = [];
  const visit = f => {
    if (done.has(f)) return; done.set(f, 1); let s = read(f); const ex = [];
    s = s.replace(/^import\s+(\*\s+as\s+\w+|\{[^}]*\})\s+from\s+['"]([^'"]+)['"];?/gm, (m, what, from) => {
      if (!from.startsWith('.')) { ext.add(`import ${what.replace(/\s+/g, ' ')} from '${from}';`); return ''; }
      const g = path.posix.normalize(path.posix.join(path.posix.dirname(f), from)); visit(g); return `const ${what.replace(/\s+as\s+/g, ': ').replace(/\s+/g, ' ')} = ${vn(g)};`;
    });
    if (/^import\s/m.test(s)) throw new Error('Неразобранный import в ' + f);
    s = s.replace(/^export\s+(async\s+function|function|const|let|class)\s+([\w$]+)/gm, (m, k, n) => { ex.push(n); return `${k} ${n}`; }).replace(/^export\s+\{([^}]*)\};?/gm, (m, l) => { ex.push(...l.split(',').map(x => x.trim()).filter(Boolean)); return ''; });
    if (/^export\s/m.test(s)) throw new Error('Неразобранный export в ' + f);
    out.push(`// ═════════ ${f} ═════════\nconst ${vn(f)} = (() => {\n${s.trim()}\nreturn { ${ex.join(', ')} };\n})();`);
  };
  entries.forEach(visit); return [...ext].join('\n') + '\n' + out.join('\n\n');
}
const have = m => fs.existsSync(path.join(SRC, m + '.js')), mods = [...new Set([...BODY_MODULES, ...Object.values(DETAIL_MODULES)])].filter(have), missing = [...new Set([...BODY_MODULES, ...Object.values(DETAIL_MODULES)])].filter(m => !have(m)); if (missing.length) console.warn('Нет модулей:', missing.join(', '));
const geo = bundle(['ctx.js', ...mods.map(m => m + '.js'), 'pack.js']) + `\nconst BUILDERS = { ${mods.map(m => `'${m}': ${vn(m + '.js')}`).join(', ')} };\n` + read('worker-tail.js');
const texts = fs.existsSync(path.join(SRC, 'text')) ? fs.readdirSync(path.join(SRC, 'text')).filter(f => f.endsWith('.js')).sort() : [], T = [];
for (const f of texts) T.push(`// ── ${f}\nObject.assign(TEXTS, ${read('text/' + f).replace(/^[\s\S]*?export const T = /, '').trim().replace(/;$/, '')});`);
const main = bundle(['app.js']), esc = s => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>3D Атлас анатомии человека</title>
<meta name="description" content="Интерактивный образовательный 3D-атлас анатомии человека: девять систем организма, срезы, разнесённый вид и детальные разрезы семи органов.">
<meta name="theme-color" content="#06090F">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%230E1520'/%3E%3Cg fill='none' stroke='%2338BDF8' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='16' cy='7' r='3.4'/%3E%3Cpath d='M16 12v12M10 15c4-2 8-2 12 0M10 19.500c4-2 8-2 12 0M12 28c0-3 2-4 4-4s4 1 4 4'/%3E%3C/g%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<style>
${read('style.css').trim()}
</style>
<script type="importmap">{"imports":{"three":"https://unpkg.com/three@${V}/build/three.module.js","three/addons/":"https://unpkg.com/three@${V}/examples/jsm/"}}</script>
</head>
<body>
${read('shell.html').trim()}

<!-- Процедурная геометрия всех систем и разрезов. Запускается в Web Workers (при недоступности — в основном потоке). -->
<script type="text/plain" id="geometry-src">
${esc(geo)}
</script>

<!-- Справочные карточки структур -->
<script>
const TEXTS = {};
${esc(T.join('\n'))}
</script>

<script>
// Если библиотека Three.js не загрузилась (нет сети, CDN недоступен), модуль ниже не запустится — объясняем это пользователю
setTimeout(() => { const e = document.querySelector('#load .err'); if (!window.ATLAS && e) { e.hidden = false; e.textContent = 'Не удалось загрузить библиотеку Three.js с unpkg.com. Проверьте подключение к интернету и обновите страницу.'; } }, 12000);
</script>

<!-- Приложение -->
<script type="module">
${esc(main)}
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(ROOT, 'index.html'), html); console.log('index.html', (html.length / 1024 | 0) + ' тыс. символов;', 'модулей', mods.length + ';', 'файлов текста', texts.length);
