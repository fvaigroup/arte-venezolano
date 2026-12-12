// Genera los fondos fijos del plan B (sin WebGL o equipos de gama baja): fotos de las escenas 3D reales,
// en versión escritorio y celular. Uso: node herramientas/fondo3d.mjs  (Node 22+ y Chrome o Edge)
// Salida:
//   mvp/3d/fondo-escritorio.jpg y mvp/3d/fondo-movil.jpg   → la casa de los artistas (#artistas)
//   mvp/3d/portada-escritorio.jpg y mvp/3d/portada-movil.jpg → la platabanda del inicio (#inicio), toma amplia (p = 0)
//   mvp/3d/rancho-{p3,p2,p1,pb}-{escritorio,movil}.jpg → los cuatro pisos del rancho por dentro (el descenso del inicio)
// Solo algunas tomas: node herramientas/fondo3d.mjs rancho   (filtra por el nombre del archivo)
// Tarda varios minutos: Chrome sin pantalla dibuja el 3D por software (swiftshader). Con GPU=1 usa la tarjeta de video.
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
// GPU=1 usa la tarjeta de video del equipo (mucho más rápido); por defecto, swiftshader (funciona en cualquier máquina)
const angulo = process.env.GPU ? ['--use-angle=default', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const chrome = spawn(nav, ['--headless=new', ...angulo, '--hide-scrollbars',
  '--remote-debugging-port=0', `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });

// listo: expresión que es verdadera cuando la escena terminó de cargar; preparar: deja la escena quieta para la foto
const CASA = { hash: '#artistas', canvas: 'pb-canvas', listo: "document.body&&document.body.classList.contains('con3d')", preparar: 'new Promise(r=>setTimeout(r,2500))' };
const PORTADA = {
  hash: '#inicio', canvas: 'pt-canvas', calidad: 70, // calidad 70: la foto de escritorio queda por debajo de 200 KB
  listo: "document.body&&document.body.classList.contains('pt-con3d')&&window.__prueba&&!!__prueba.portada._prueba.api()",
  // toma amplia (p = 0), a resolución completa aunque el regulador de calidad la haya bajado, y unos segundos de simulación
  preparar: `(async()=>{scrollTo(0,0);await new Promise(r=>setTimeout(r,800));const a=__prueba.portada._prueba.api();a.pause();a.setProgress(0);a.setVivo&&(a.setVivo('gato',false),a.setVivo('moto',false),a.setVivo('respira',false));a.setMood('tarde',true);a.setFecha&&a.setFecha(false);a.setUrgentes&&a.setUrgentes([]);
    a.resize();const R=a._interno.renderer;R.setPixelRatio(1);R.setSize(innerWidth,innerHeight,false);a._step(3);await new Promise(r=>setTimeout(r,1500));})()`,
};
// En las fotos no salen el gato ni la moto (aparecen a ratos; la foto debe salir igual cada vez), la luz es siempre de tarde
// (no la de la hora de Caracas), la cámara no respira y el calendario de la pared va sin fecha (la foto no se queda en un día).
// Cada piso del rancho: la página baja sola hasta ese piso (mismo encuadre que el 3D: en escritorio el cuarto va corrido a la
// derecha para dejar sitio a la tarjeta), y la escena se deja quieta en el cuarto. Calidad 68 (cada foto queda por debajo de 200 KB).
const PISO = k => ({
  hash: '#inicio', canvas: 'pt-canvas', calidad: 68,
  listo: PORTADA.listo,
  preparar: `(async()=>{const P=__prueba.portada._prueba,a=P.api();await a.pisosListos;a.setVivo&&(a.setVivo('gato',false),a.setVivo('moto',false),a.setVivo('respira',false));a.setMood('tarde',true);a.setFecha&&a.setFecha(false);a.setUrgentes&&a.setUrgentes([]);P.irNivel(${k},true);await new Promise(r=>setTimeout(r,900));
    __prueba.portada.actualizar();a.pause();a.resize();const R=a._interno.renderer;R.setPixelRatio(1);R.setSize(innerWidth,innerHeight,false);a._step(6);await new Promise(r=>setTimeout(r,1500));})()`,
});
const RANCHO = ['p3', 'p2', 'p1', 'pb'].flatMap((n, i) => [
  { archivo: `rancho-${n}-escritorio.jpg`, width: 1600, height: 900, mobile: false, ...PISO(i + 1) },
  { archivo: `rancho-${n}-movil.jpg`, width: 720, height: 1280, mobile: true, ...PISO(i + 1) },
]);
const filtro = process.argv[2] || '';
const TOMAS = [
  { archivo: 'fondo-escritorio.jpg', width: 1600, height: 900, mobile: false, ...CASA },
  { archivo: 'fondo-movil.jpg', width: 720, height: 1280, mobile: true, ...CASA },
  { archivo: 'portada-escritorio.jpg', width: 1600, height: 900, mobile: false, ...PORTADA },
  { archivo: 'portada-movil.jpg', width: 720, height: 1280, mobile: true, ...PORTADA },
  ...RANCHO,
].filter(t => t.archivo.includes(filtro));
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
    await cdp('Page.navigate', { url: base + t.hash });
    let ok = false;
    for (let i = 0; i < 3000 && !ok; i++) { await sleep(200); ok = await evalua(t.listo); }
    if (!ok) throw new Error('El 3D no cargó en el navegador sin pantalla (' + t.archivo + ')');
    // Solo la escena: se oculta todo el HTML encima del canvas
    await evalua(`(()=>{const s=document.createElement('style');s.textContent='body>*:not(#${t.canvas}){visibility:hidden!important}#${t.canvas}{opacity:1!important;transition:none!important;transform:none!important}html{scrollbar-gutter:auto!important}';document.head.appendChild(s);})()`);
    await evalua(t.preparar);
    const y = await evalua('scrollY') || 0; // el recorte va en coordenadas del documento: la parte visible
    const r = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: t.calidad || 72, clip: { x: 0, y, width: t.width, height: t.height, scale: 1 } });
    const buf = Buffer.from(r.result.data, 'base64');
    writeFileSync(join(MVP, '3d', t.archivo), buf);
    console.log(`✓ mvp/3d/${t.archivo} (${Math.round(buf.length / 1024)} KB)`);
    ws.close();
    await fetch(`http://127.0.0.1:${puerto}/json/close/${pagina.id}`).catch(() => { }); // una escena 3D a la vez
  }
} finally { chrome.kill(); srv.close(); }
