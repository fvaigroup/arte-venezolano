// Aplica la configuración de MARCA (definida una sola vez en mvp/index.html) a:
//   1) el título y las meta etiquetas Open Graph / Twitter del <head> (vista previa de WhatsApp),
//   2) mvp/favicon.svg (El Zamuro),
//   3) mvp/og.jpg (imagen de vista previa 1200x630, renderizada con Chrome sin ventana).
// Uso: node herramientas/marca.mjs        (sin dependencias; requiere Node 22+ y Chrome o Edge)
import { readFileSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(RAIZ, 'mvp', 'index.html');
let html = readFileSync(HTML, 'utf8');

// 1) Leer MARCA
const m = html.match(/\/\*MARCA-INICIO\*\/([\s\S]*?)\/\*MARCA-FIN\*\//);
if (!m) throw new Error('No encontré el bloque MARCA en mvp/index.html');
const win = {};
new Function('window', m[1])(win);
const MARCA = win.MARCA;
const at = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const url = MARCA.url.endsWith('/') ? MARCA.url : MARCA.url + '/';

// 2) Meta etiquetas (estáticas: WhatsApp no ejecuta JavaScript)
const titulo = `${MARCA.nombre} · Drop #01 (prototipo)`;
const desc = `${MARCA.tagline}. Prototipo: obras, precios y pujas son de ejemplo.`;
const meta = `<!--META-INICIO (generado por herramientas/marca.mjs a partir de MARCA; no editar a mano)-->
<title>${at(titulo)}</title>
<meta name="description" content="${at(desc)}">
<meta name="theme-color" content="#0B0B0B">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:locale" content="es_VE">
<meta property="og:site_name" content="${at(MARCA.nombre)}">
<meta property="og:title" content="${at(titulo)}">
<meta property="og:description" content="${at(desc)}">
<meta property="og:url" content="${at(url)}">
<meta property="og:image" content="${at(url)}og.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${at(MARCA.nombre)}: una obra de ejemplo dentro de una gavera naranja, con ticket de lote y sello rojo">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${at(titulo)}">
<meta name="twitter:description" content="${at(desc)}">
<meta name="twitter:image" content="${at(url)}og.jpg">
<!--META-FIN-->`;
html = html.replace(/<!--META-INICIO[\s\S]*?<!--META-FIN-->/, meta);
writeFileSync(HTML, html);
console.log('✓ meta etiquetas');

// 3) Favicon: Zamuro en papel sobre asfalto
writeFileSync(join(RAIZ, 'mvp', 'favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#0B0B0B"/><g fill="#EAE5DC" transform="translate(4 2) scale(.875)">${MARCA.zamuro}</g></svg>\n`);
console.log('✓ favicon.svg');

// 4) Imagen de vista previa 1200x630
const og = `<!DOCTYPE html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Anton&family=JetBrains+Mono:wght@600;700&family=Space+Grotesk:wght@500&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box}html,body{margin:0;width:1200px;height:630px;overflow:hidden;background:#0B0B0B;color:#EAE5DC}
.cinta{position:absolute;left:0;right:0;top:0;height:22px;background:repeating-linear-gradient(-45deg,#D62828 0 14px,#0B0B0B 14px 28px)}
.izq{position:absolute;left:64px;top:110px;width:600px}
.logo{display:flex;align-items:center;gap:18px}
.logo svg{width:86px;height:86px;fill:#EAE5DC;flex:none}
.nom{font:400 112px/0.95 Anton,Impact,sans-serif;letter-spacing:.02em;white-space:nowrap}
.tag{font:600 25px/1.3 "JetBrains Mono",monospace;letter-spacing:.02em;margin-top:22px;text-transform:uppercase}
.rl{height:8px;background:#D62828;width:180px;margin:28px 0 26px}
.chips{display:flex;gap:12px}
.chip{font:700 22px/1 "JetBrains Mono",monospace;padding:10px 14px;border-radius:4px}
.c1{background:#D62828;color:#EAE5DC}.c2{background:#FF5500;color:#0B0B0B}
.nota{position:absolute;left:64px;bottom:44px;font:600 19px "JetBrains Mono",monospace;color:rgba(234,229,220,.75)}
.der{position:absolute;right:64px;top:70px;width:410px}
.gavera{position:relative;padding:20px;border-radius:10px;background:#FF5500;box-shadow:inset 0 -14px 0 rgba(0,0,0,.18)}
.gavera::before{content:"";position:absolute;inset:0;border-radius:10px;background:repeating-linear-gradient(90deg,transparent 0 18%,rgba(0,0,0,.16) 18% 20%)}
canvas{display:block;width:370px;height:370px;position:relative;box-shadow:0 10px 22px rgba(0,0,0,.45)}
.ticket{background:#EAE5DC;color:#0B0B0B;margin:14px 14px 0;padding:10px 14px;border-radius:4px;font:700 17px "JetBrains Mono",monospace;display:flex;justify-content:space-between}
.sello{position:absolute;right:-26px;top:-26px;width:132px;height:132px;border:6px solid #D62828;border-radius:50%;color:#D62828;display:grid;place-items:center;text-align:center;font:700 15px/1.25 "JetBrains Mono",monospace;transform:rotate(-14deg);background:rgba(11,11,11,.0)}
.grano{position:absolute;left:0;top:0;width:1200px!important;height:630px!important;opacity:.035;box-shadow:none!important;pointer-events:none}
</style></head><body>
<div class="cinta"></div>
<div class="izq">
  <div class="logo"><svg viewBox="0 0 64 64">${MARCA.zamuro}</svg><div class="nom" id="nom">${at(MARCA.nombre.toUpperCase())}</div></div>
  <div class="tag">${at(MARCA.tagline)}</div>
  <div class="rl"></div>
  <div class="chips"><span class="chip c1">DROP #01</span><span class="chip c2">LOTE #01</span></div>
</div>
<div class="nota">PROTOTIPO · OBRAS Y PRECIOS DE EJEMPLO</div>
<div class="der"><div class="gavera"><canvas id="c" width="740" height="740"></canvas></div>
  <div class="ticket"><span>SANS · LOS TECHOS DEL DIABLO</span><span style="color:#D62828">●</span></div>
  <div class="sello">OBRA<br>ORIGINAL</div></div>
<canvas class="grano" id="g" width="1200" height="630"></canvas>
<script>
// Ajusta el nombre al ancho disponible si es largo
const n=document.getElementById('nom');document.fonts.ready.then(()=>{let s=112;while(n.scrollWidth>500&&s>40){s-=4;n.style.fontSize=s+'px';}});
// Obra de ejemplo: mismo estilo "sans_barrio" que usa el MVP para el lote #01
const c=document.getElementById('c'),x=c.getContext('2d');x.scale(740/1024,740/1024);
const g=x.createLinearGradient(0,0,0,440);g.addColorStop(0,'#1D4ED8');g.addColorStop(1,'#6EE7F5');x.fillStyle=g;x.fillRect(0,0,1024,1024);
x.fillStyle='#15803D';x.beginPath();x.moveTo(0,420);x.lineTo(280,220);x.lineTo(620,290);x.lineTo(1024,190);x.lineTo(1024,520);x.lineTo(0,520);x.fill();
const p=['#C2410C','#EA580C','#FACC15','#2563EB','#DC2626','#F4F4F0','#0D9488'];
for(let r=0;r<6;r++)for(let q=0;q<8;q++){const bx=q*144+(r%2)*36-20,by=370+r*104;x.fillStyle=p[(r*7+q*3)%p.length];x.fillRect(bx,by,128,116);x.strokeStyle='#0B0B0B';x.lineWidth=6;x.strokeRect(bx,by,128,116);x.fillStyle='#0B0B0B';x.fillRect(bx+24,by+28,28,36);x.fillRect(bx+72,by+28,28,36);}
let s=0;for(const ch of 'sans_barrio')s+=ch.charCodeAt(0);const rnd=()=>{s=(s*9301+49297)%233280;return s/233280};
for(let b=0;b<160;b++){x.save();x.translate(rnd()*1024,rnd()*1024);x.rotate((rnd()-.5)*.8);x.fillStyle=rnd()>.5?'rgba(255,255,255,.07)':'rgba(0,0,0,.08)';x.fillRect(-25,-6,50,12);x.restore();}
x.fillStyle='rgba(255,255,255,.92)';x.font='italic 700 52px Georgia,serif';x.textAlign='right';x.fillText('Sans 25',980,985);
// Grano de fotocopia sutil
const gg=document.getElementById('g').getContext('2d');const im=gg.createImageData(1200,630);for(let i=0;i<im.data.length;i+=4){const v=Math.random()*255;im.data[i]=im.data[i+1]=im.data[i+2]=v;im.data[i+3]=255;}gg.putImageData(im,0,0);
</script></body></html>`;
const tmp = mkdtempSync(join(tmpdir(), 'og-'));
const ogHtml = join(tmp, 'og.html');
writeFileSync(ogHtml, og);
const navegadores = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
];
const nav = navegadores.find(existsSync);
if (!nav) { console.log('✗ No encontré Chrome/Edge: og.jpg no se regeneró'); process.exit(1); }
// Captura exacta de 1200x630 con el protocolo DevTools (Node 22+ trae WebSocket)
const perfil = join(tmp, 'perfil');
const chrome = spawn(nav, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=0',
  `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });
try {
  const archivoPuerto = join(perfil, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(archivoPuerto); i++) await sleep(100);
  await sleep(200);
  const puerto = readFileSync(archivoPuerto, 'utf8').split('\n')[0].trim();
  const pagina = await (await fetch(`http://127.0.0.1:${puerto}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = mal; });
  let id = 0; const pend = new Map(); const eventos = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } else eventos.push(m.method); };
  const cdp = (method, params = {}) => new Promise(ok => { const i = ++id; pend.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: pathToFileURL(ogHtml).href });
  for (let i = 0; i < 100 && !eventos.includes('Page.loadEventFired'); i++) await sleep(100);
  await cdp('Runtime.evaluate', { expression: 'document.fonts.ready.then(()=>new Promise(r=>setTimeout(r,300)))', awaitPromise: true });
  const r = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 80, clip: { x: 0, y: 0, width: 1200, height: 630, scale: 1 } });
  writeFileSync(join(RAIZ, 'mvp', 'og.jpg'), Buffer.from(r.result.data, 'base64'));
  ws.close();
  console.log('✓ og.jpg');
} finally { chrome.kill(); }
