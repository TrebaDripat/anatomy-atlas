# 3D Атлас анатомии человека

Откройте `index.html` в браузере с WebGL 2 (Chrome, Edge, Firefox, Safari). Сборка не нужна; интернет нужен для Three.js (unpkg.com) и шрифтов IBM Plex.

## Управление
Левая кнопка — вращение, колесо — масштаб, правая — сдвиг. Клик — описание, двойной клик — детальный разрез.
Клавиши: `/` поиск, `I` изолировать, `X` рентген, `C` связи, `F` приблизить, `D` разрез, `M` метки, `A` анимации, `Esc` назад.
Прямые ссылки: `index.html#heart`, `#brain`, `#lung`, `#kidney`, `#stomach`, `#spine`, `#eye` или ID любой структуры из `src/ids.js`.

## Устройство
- `src/ids.js` — реестр структур; `src/text/` — карточки; `src/landmarks.js` — единые координаты тела (см).
- `src/kernel.js` — SDF-ядро; `src/materials.js`, `src/viewer.js` — материалы и сцена; `src/app.js`, `style.css`, `shell.html` — интерфейс.
- Модули геометрии: `skeleton-*`, `muscles-*`, `skin`, `heart`, `vessels`, `brain`, `nerves`, `resp`, `digest`, `glands`.

## Разработка
- `node dev/build.mjs` — собрать `index.html`.
- `node dev/serve.mjs` — локальный сервер на 127.0.0.1:5181; стенд модулей: `/dev/harness.html?mods=heart`.
- `node dev/check.mjs <модуль> [разрез]`, `node dev/audit.mjs`, `node dev/poke.mjs`, `node dev/breath.mjs`, `node dev/check-text.mjs` — проверки геометрии, сопряжения, выхода за кожу и карточек.

Атлас учебный и не заменяет консультацию врача.
