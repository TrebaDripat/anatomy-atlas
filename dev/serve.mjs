// Локальный сервер разработки (только 127.0.0.1). GET — файлы проекта, POST /__shot/<имя> — сохранить PNG из браузера в dev/shots.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = 5181;
const TYPE = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.md': 'text/plain' };
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/__ping') return void setTimeout(() => { res.writeHead(200, { 'Cache-Control': 'no-store' }); res.end('ok'); }, 200);
  if (req.method === 'POST' && url.startsWith('/__shot/')) {
    const name = path.basename(url).replace(/[^\w.-]/g, '_'), ch = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > 3e7) req.destroy(); else ch.push(c); });
    req.on('end', () => { fs.writeFileSync(path.join(ROOT, 'dev/shots', name + '.png'), Buffer.concat(ch)); res.end('ok'); }); return;
  }
  const file = path.normalize(path.join(ROOT, url === '/' ? 'index.html' : url));
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'Content-Type': (TYPE[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'Cache-Control': 'no-store' }); fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log('http://127.0.0.1:' + PORT));
