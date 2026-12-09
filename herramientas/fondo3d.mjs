// Genera el fondo fijo del plan B (sin WebGL o equipos de gama baja): una foto de la escena 3D real
// en la azotea, en versión escritorio y celular. Uso: node herramientas/fondo3d.mjs  (Node 22+ y Chrome o Edge)
// Salida: mvp/3d/fondo-escritorio.jpg y mvp/3d/fondo-movil.jpg
import { readFileSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs';
import { join, dirname, resolve, extname, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MVP = join(RAIZ, 'mvp');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.css': 'text/css' };

// Servidor local mínimo (los módulos ES no cargan desde file://)
const srv = createServer((req, res) => {
  const ruta = normalize(join(MVP, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  const f = ruta.endsWith('\\') || ruta.endsWith('/') ? join(ruta, 'index.html') : ruta;
  if (!f.startsWith(MVP) || !existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TIPOS[extname(f)] || 'application/octet-stream' }).end(readFileSync(f));
});
await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}/?3d=1`;

const nav = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!nav) { console.log('✗ No encontré Chrome/Edge'); process.exit(1); }
const perfil = join(mkdtempSync(join(tmpdir(), 'fondo3d-')), 'perfil');
const chrome = spawn(nav, ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars',
  '--remote-debugging-port=0', `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });

const TOMAS = [
  { archivo: 'fondo-escritorio.jpg', width: 1600, height: 900, mobile: false },
  { archivo: 'fondo-movil.jpg', width: 720, height: 1280, mobile: true },
];
try {
  const archivoPuerto = join(perfil, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(archivoPuerto); i++) await sleep(100);
  await sleep(200);
  const puerto = readFileSync(archivoPuerto, 'utf8').split('\n')[0].trim();
  for (const t of TOMAS) {
    const pagina = await (await fetch(`http://127.0.0.1:${puerto}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(pagina.webSocketDebuggerUrl);
    await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = mal; });
    let id = 0; const pend = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
    const cdp = (method, params = {}) => new Promise(ok => { const i = ++id; pend.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
    const evalua = async expr => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
    await cdp('Emulation.setDeviceMetricsOverride', { width: t.width, height: t.height, deviceScaleFactor: 1, mobile: t.mobile });
    await cdp('Page.navigate', { url: base });
    let ok = false;
    for (let i = 0; i < 600 && !ok; i++) { await sleep(200); ok = await evalua("document.body&&document.body.classList.contains('con3d')"); }
    if (!ok) throw new Error('El 3D no cargó en el navegador sin pantalla (' + t.archivo + ')');
    // Solo la escena: se oculta todo el HTML encima del canvas
    await evalua(`(()=>{const s=document.createElement('style');s.textContent='body>*:not(#pb-canvas){visibility:hidden!important}';document.head.appendChild(s);return new Promise(r=>setTimeout(r,2500));})()`);
    const r = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 72, clip: { x: 0, y: 0, width: t.width, height: t.height, scale: 1 } });
    const buf = Buffer.from(r.result.data, 'base64');
    writeFileSync(join(MVP, '3d', t.archivo), buf);
    console.log(`✓ mvp/3d/${t.archivo} (${Math.round(buf.length / 1024)} KB)`);
    ws.close();
  }
} finally { chrome.kill(); srv.close(); }
