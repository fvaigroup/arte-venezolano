/*!
 * platabanda3d.js — Casa de barrio venezolana en 3D (Petare) para Platabanda.
 * La cámara baja piso por piso con el scroll: azotea → piso 3 → piso 2 → piso 1 → pie de calle.
 * Todo es procedural (sin modelos ni imágenes externas). Requiere three.js r160 (módulo ES).
 *
 *   import { createPlatabanda } from './platabanda3d.js';
 *   const pb = await createPlatabanda(canvas, { artworks, onBark });
 *   pb.setProgress(p)   // p de 0 (azotea) a 4 (pie de calle), con decimales
 */
import * as THREE from 'three';

/* ------------------------------------------------------------------ utilidades */
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const R = mulberry32(20261209);
const rr = (a, b) => a + (b - a) * R();
const pick = (arr) => arr[Math.floor(R() * arr.length)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function cvs(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, { srgb = true, rep = 1, wrap = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); }
  t.anisotropy = 4;
  return t;
}
function normalFromHeight(hc, strength) {
  const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, x] = cvs(w, h); const img = x.createImageData(w, h), o = img.data;
  const H = (i, j) => src[(((j + h) % h) * w + ((i + w) % w)) * 4] / 255;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (H(i + 1, j - 1) + 2 * H(i + 1, j) + H(i + 1, j + 1)) - (H(i - 1, j - 1) + 2 * H(i - 1, j) + H(i - 1, j + 1));
    const dy = (H(i - 1, j + 1) + 2 * H(i, j + 1) + H(i + 1, j + 1)) - (H(i - 1, j - 1) + 2 * H(i, j - 1) + H(i + 1, j - 1));
    let nx = -dx * strength, ny = dy * strength, nz = 1; const l = 1 / Math.hypot(nx, ny, nz);
    const k = (j * w + i) * 4; o[k] = (nx * l * .5 + .5) * 255; o[k + 1] = (ny * l * .5 + .5) * 255; o[k + 2] = (nz * l * .5 + .5) * 255; o[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); return c;
}
function speckle(x, w, h, n, dark, light, size = 2) {
  for (let i = 0; i < n; i++) { x.fillStyle = R() > .5 ? dark : light; x.fillRect(R() * w, R() * h, size, size); }
}

/* --------------------------------------------------- caja con UV en metros */
function wbox(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d); const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1]); }
  return g;
}
function M4(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}

/* Junta geometrías estáticas por material: pocas llamadas de dibujo. */
class Batch {
  constructor() { this.m = new Map(); }
  add(geo, mat, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (matrix) g.applyMatrix4(matrix);
    if (!this.m.has(mat)) this.m.set(mat, []);
    this.m.get(mat).push(g);
  }
  build(parent, { cast = true, receive = true } = {}) {
    for (const [mat, list] of this.m) {
      let n = 0; for (const g of list) n += g.attributes.position.count;
      const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2); let o = 0;
      for (const g of list) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); U.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; g.dispose(); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = cast; mesh.receiveShadow = receive; parent.add(mesh);
    }
    this.m.clear();
  }
}

/* Muro con ventanas (huecos) y puertas (muescas que tocan el piso). Coordenadas en metros. */
function wallGeo(x0, x1, y0, y1, openings = [], depth = 0.15) {
  const s = new THREE.Shape();
  const doors = openings.filter(o => o.y0 <= y0 + 1e-3).sort((a, b) => a.x0 - b.x0);
  s.moveTo(x0, y0);
  for (const d of doors) { s.lineTo(d.x0, y0); s.lineTo(d.x0, d.y1); s.lineTo(d.x1, d.y1); s.lineTo(d.x1, y0); }
  s.lineTo(x1, y0); s.lineTo(x1, y1); s.lineTo(x0, y1); s.lineTo(x0, y0);
  for (const o of openings) {
    if (o.y0 <= y0 + 1e-3) continue;
    const p = new THREE.Path(); p.moveTo(o.x0, o.y0); p.lineTo(o.x1, o.y0); p.lineTo(o.x1, o.y1); p.lineTo(o.x0, o.y1); p.lineTo(o.x0, o.y0); s.holes.push(p);
  }
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
}

/* ================================================================== texturas */
function makeTextures(fontFamily) {
  const T = {};
  /* Bloque de arcilla sin frisar: 4 bloques de 30 cm × 6 hiladas de 20 cm = 1,2 m */
  {
    const S = 512, [c, x] = cvs(S, S), [h, hx] = cvs(S, S);
    x.fillStyle = '#8a8277'; x.fillRect(0, 0, S, S); hx.fillStyle = '#2a2a2a'; hx.fillRect(0, 0, S, S);
    const cols = 4, rows = 6, bw = S / cols, bh = S / rows, m = 6;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let q = -1; q <= cols; q++) {
        const bx = q * bw + off + m / 2, by = r * bh + m / 2, w = bw - m, hh = bh - m;
        const hue = rr(8, 19), sat = rr(48, 66), lig = rr(32, 45);
        x.fillStyle = `hsl(${hue},${sat}%,${lig}%)`; x.fillRect(bx, by, w, hh);
        const g = x.createLinearGradient(0, by, 0, by + hh); g.addColorStop(0, 'rgba(255,220,190,.10)'); g.addColorStop(1, 'rgba(30,10,0,.18)'); x.fillStyle = g; x.fillRect(bx, by, w, hh);
        hx.fillStyle = '#c8c8c8'; hx.fillRect(bx, by, w, hh);
        for (let s = 1; s <= 3; s++) { const y = by + hh * s / 4; x.fillStyle = 'rgba(45,15,5,.28)'; x.fillRect(bx + 4, y - 1.5, w - 8, 3); hx.fillStyle = '#8a8a8a'; hx.fillRect(bx + 4, y - 1.5, w - 8, 3); }
        if (R() > .55) { // rebaba de cemento
          const mx = bx + R() * w, my = by + (R() > .5 ? 0 : hh); x.fillStyle = 'rgba(150,145,136,.85)'; x.beginPath(); x.ellipse(mx, my, rr(8, 22), rr(3, 7), 0, 0, 7); x.fill();
          hx.fillStyle = '#e6e6e6'; hx.beginPath(); hx.ellipse(mx, my, 8, 4, 0, 0, 7); hx.fill();
        }
      }
    }
    speckle(x, S, S, 9000, 'rgba(20,8,2,.10)', 'rgba(255,230,210,.06)');
    speckle(hx, S, S, 5000, 'rgba(90,90,90,.35)', 'rgba(240,240,240,.25)');
    T.brick = tex(c, { rep: 1 / 1.2 }); T.brickN = tex(normalFromHeight(h, 2.4), { srgb: false, rep: 1 / 1.2 });
  }
  /* Concreto vaciado con marcas de encofrado (2 m) */
  {
    const S = 512, [c, x] = cvs(S, S);
    x.fillStyle = '#8f8a82'; x.fillRect(0, 0, S, S);
    for (let p = 0; p < 8; p++) { const t = rr(-10, 10); x.fillStyle = `rgba(${120 + t},${116 + t},${110 + t},.55)`; x.fillRect(0, p * 64, S, 62); x.fillStyle = 'rgba(40,38,35,.25)'; x.fillRect(0, p * 64 + 62, S, 2); }
    for (let i = 0; i < 40; i++) { const sx = R() * S, len = rr(40, 220); const g = x.createLinearGradient(0, 0, 0, len); g.addColorStop(0, 'rgba(50,45,40,.22)'); g.addColorStop(1, 'rgba(50,45,40,0)'); x.fillStyle = g; x.fillRect(sx, R() * S, rr(3, 10), len); }
    speckle(x, S, S, 14000, 'rgba(40,40,40,.2)', 'rgba(200,196,188,.15)', 1.6);
    T.concrete = tex(c, { rep: 1 / 2 });
  }
  /* Friso (para pintar con color) con manchas de humedad (2 m) */
  {
    const S = 512, [c, x] = cvs(S, S);
    x.fillStyle = '#efefef'; x.fillRect(0, 0, S, S);
    speckle(x, S, S, 22000, 'rgba(0,0,0,.05)', 'rgba(255,255,255,.2)', 2);
    for (let i = 0; i < 14; i++) { const sx = R() * S, sy = R() * S * .6, len = rr(60, 200); const g = x.createLinearGradient(0, sy, 0, sy + len); g.addColorStop(0, 'rgba(70,60,50,.18)'); g.addColorStop(1, 'rgba(70,60,50,0)'); x.fillStyle = g; x.fillRect(sx, sy, rr(4, 18), len); }
    const g = x.createLinearGradient(0, S * .82, 0, S); g.addColorStop(0, 'rgba(60,50,40,0)'); g.addColorStop(1, 'rgba(60,50,40,.18)'); x.fillStyle = g; x.fillRect(0, S * .82, S, S * .18);
    T.plaster = tex(c, { rep: 1 / 2 });
  }
  /* Asfalto (4 m) y acera (1 m con juntas) */
  {
    const S = 512, [c, x] = cvs(S, S); x.fillStyle = '#3b3a39'; x.fillRect(0, 0, S, S);
    speckle(x, S, S, 30000, 'rgba(0,0,0,.25)', 'rgba(170,165,160,.18)', 2);
    x.strokeStyle = 'rgba(15,15,15,.5)'; x.lineWidth = 1.5; for (let i = 0; i < 6; i++) { x.beginPath(); let px = R() * S, py = R() * S; x.moveTo(px, py); for (let k = 0; k < 8; k++) { px += rr(-30, 30); py += rr(-30, 30); x.lineTo(px, py); } x.stroke(); }
    T.asphalt = tex(c, { rep: 1 / 4 });
    const [c2, x2] = cvs(256, 256); x2.fillStyle = '#a49e94'; x2.fillRect(0, 0, 256, 256); speckle(x2, 256, 256, 8000, 'rgba(0,0,0,.12)', 'rgba(255,255,255,.12)', 2);
    x2.fillStyle = 'rgba(40,38,35,.45)'; x2.fillRect(0, 0, 256, 3); x2.fillRect(0, 0, 3, 256);
    T.sidewalk = tex(c2, { rep: 1 });
  }
  /* Santamaría (persiana metálica), 1 m */
  {
    const [c, x] = cvs(256, 256); x.fillStyle = '#8d9396'; x.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) { const g = x.createLinearGradient(0, y, 0, y + 16); g.addColorStop(0, '#b8bec1'); g.addColorStop(.5, '#7d8487'); g.addColorStop(1, '#5d6467'); x.fillStyle = g; x.fillRect(0, y, 256, 16); }
    for (let i = 0; i < 30; i++) { x.fillStyle = `rgba(${rr(120, 160)},${rr(60, 80)},30,.35)`; x.beginPath(); x.ellipse(R() * 256, R() * 256, rr(3, 14), rr(2, 6), 0, 0, 7); x.fill(); }
    T.shutter = tex(c, { rep: 1 });
  }
  /* Fachada genérica para el cerro (se tiñe por instancia) */
  {
    const [c, x] = cvs(256, 256); x.fillStyle = '#f4f1ec'; x.fillRect(0, 0, 256, 256);
    x.fillStyle = 'rgba(0,0,0,.06)'; for (let y = 0; y < 256; y += 10) x.fillRect(0, y, 256, 1);
    const win = (wx, wy, ww, wh) => { x.fillStyle = '#1d1a18'; x.fillRect(wx, wy, ww, wh); x.fillStyle = 'rgba(160,190,200,.35)'; x.fillRect(wx + 3, wy + 3, ww - 6, wh * .45); x.strokeStyle = '#0d0d0d'; x.lineWidth = 2; for (let i = wx + 6; i < wx + ww; i += 8) { x.beginPath(); x.moveTo(i, wy); x.lineTo(i, wy + wh); x.stroke(); } };
    win(30, 40, 70, 60); win(150, 40, 70, 60); win(30, 150, 70, 60); x.fillStyle = '#2b2522'; x.fillRect(160, 150, 50, 106);
    x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, 0, 256, 8);
    T.facade = tex(c, { wrap: false });
  }
  /* Letrero pintado a mano de la bodega */
  {
    const [c, x] = cvs(1024, 200); x.fillStyle = '#efe6d2'; x.fillRect(0, 0, 1024, 200);
    x.fillStyle = 'rgba(0,0,0,.06)'; speckle(x, 1024, 200, 3000, 'rgba(0,0,0,.06)', 'rgba(255,255,255,.2)', 2);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `900 120px Anton, Impact, "Arial Black", sans-serif`;
    x.lineWidth = 10; x.strokeStyle = '#111'; x.strokeText('VÍVERES', 512, 92); x.fillStyle = '#d62828'; x.fillText('VÍVERES', 512, 92);
    x.font = `700 34px "JetBrains Mono", monospace`; x.fillStyle = '#111'; x.fillText('CHARCUTERÍA · REFRESCOS · HAY HIELO', 512, 172);
    T.sign = tex(c, { wrap: false });
  }
  /* Cartoncito "HAY HIELO" */
  {
    const [c, x] = cvs(256, 160); x.fillStyle = '#c9a77a'; x.fillRect(0, 0, 256, 160); speckle(x, 256, 160, 1200, 'rgba(0,0,0,.08)', 'rgba(255,255,255,.12)', 2);
    x.fillStyle = '#1a1a1a'; x.font = `700 54px "Permanent Marker", ${fontFamily}, "Comic Sans MS", cursive`; x.textAlign = 'center'; x.fillText('HAY', 128, 66); x.fillText('HIELO', 128, 132);
    T.hielo = tex(c, { wrap: false });
  }
  /* Número de casa pintado */
  {
    const [c, x] = cvs(256, 256); x.clearRect(0, 0, 256, 256); x.fillStyle = '#1a1a1a'; x.font = `700 150px "Permanent Marker", ${fontFamily}, cursive`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('14', 128, 140);
    T.number = tex(c, { wrap: false });
  }
  /* Cielo de tarde caraqueña */
  {
    const [c, x] = cvs(2, 512); const g = x.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#4f86bd'); g.addColorStop(.42, '#93b8d2'); g.addColorStop(.7, '#e9c9a4'); g.addColorStop(1, '#f1b98a');
    x.fillStyle = g; x.fillRect(0, 0, 2, 512); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; T.sky = t;
  }
  /* Charco (hueco con agua) */
  {
    const [c, x] = cvs(256, 256); const g = x.createRadialGradient(128, 128, 20, 128, 128, 126); g.addColorStop(0, 'rgba(20,24,28,.9)'); g.addColorStop(.7, 'rgba(25,25,25,.7)'); g.addColorStop(1, 'rgba(25,25,25,0)');
    x.fillStyle = g; x.beginPath(); x.ellipse(128, 128, 126, 90, 0, 0, 7); x.fill(); T.puddle = tex(c, { wrap: false });
  }
  return T;
}

function signatureTexture(name, color, fontFamily) {
  const [c, x] = cvs(1024, 256); x.clearRect(0, 0, 1024, 256);
  x.font = `700 170px "Permanent Marker", ${fontFamily}, "Brush Script MT", cursive`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.save(); x.translate(512, 128); x.rotate(-0.06);
  x.lineWidth = 16; x.strokeStyle = 'rgba(234,229,220,.9)'; x.strokeText(name, 0, 0);
  x.fillStyle = color; x.fillText(name, 0, 0); x.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ================================================================ materiales */
function makeMaterials(T) {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  return {
    brick: std({ map: T.brick, normalMap: T.brickN, normalScale: new THREE.Vector2(1.1, 1.1), roughness: .93 }),
    concrete: std({ map: T.concrete, roughness: .95 }),
    plasterRaw: std({ map: T.plaster, color: '#b9b4ab', roughness: .97 }),
    paintCream: std({ map: T.plaster, color: '#eadfc9', roughness: .9 }),
    paintAgua: std({ map: T.plaster, color: '#7fc4b4', roughness: .9 }),
    paintRosa: std({ map: T.plaster, color: '#d9958a', roughness: .9 }),
    paintAmarillo: std({ map: T.plaster, color: '#e6c066', roughness: .9 }),
    zocalo: std({ map: T.plaster, color: '#9E3B2B', roughness: .85 }),
    iron: std({ color: '#151515', roughness: .55, metalness: .45 }),
    doorGreen: std({ color: '#2f5d50', roughness: .6, metalness: .3 }),
    alum: std({ color: '#b9bec1', roughness: .35, metalness: .7 }),
    louver: std({ color: '#7f9aa3', roughness: .15, metalness: .3, emissive: '#1a2a30', emissiveIntensity: .3 }),
    interior: std({ color: '#1c1512', roughness: 1 }),
    rebar: std({ color: '#6a3b27', roughness: .6, metalness: .55 }),
    tank: std({ color: '#1b1c1e', roughness: .42 }),
    tankBlue: std({ color: '#2b6cb0', roughness: .45 }),
    pvc: std({ color: '#c9c9c4', roughness: .5 }),
    asphalt: std({ map: T.asphalt, roughness: .96 }),
    sidewalk: std({ map: T.sidewalk, roughness: .95 }),
    curb: std({ map: T.plaster, color: '#d8b54b', roughness: .8 }),
    shutter: std({ map: T.shutter, roughness: .45, metalness: .6 }),
    white: std({ color: '#f2f0ea', roughness: .55 }),
    black: std({ color: '#0f0f0f', roughness: .6 }),
    wood: std({ color: '#9c6f44', roughness: .8 }),
    plant: std({ color: '#3f7d3a', roughness: .9 }),
    plantDark: std({ color: '#2d5e2b', roughness: .9 }),
    bucket: std({ color: '#e9e4d8', roughness: .6 }),
    hill: std({ color: '#5f6b3e', roughness: 1 }),
    cable: std({ color: '#121212', roughness: .7 }),
    sign: std({ map: T.sign, roughness: .85 }),
    hielo: std({ map: T.hielo, roughness: .95 }),
    number: new THREE.MeshStandardMaterial({ map: T.number, transparent: true, roughness: .9 }),
    puddle: new THREE.MeshStandardMaterial({ map: T.puddle, transparent: true, roughness: .05, metalness: .2, depthWrite: false }),
  };
}

/* ================================================================ ventanas */
function addWindow(B, M, x0, x1, y0, y1, zFront, opt = {}) {
  const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  B.add(new THREE.BoxGeometry(w, h, .04), M.interior, M4(cx, cy, zFront - .32));
  // marco de aluminio
  B.add(new THREE.BoxGeometry(w, .04, .06), M.alum, M4(cx, y0 + .02, zFront - .1));
  B.add(new THREE.BoxGeometry(w, .04, .06), M.alum, M4(cx, y1 - .02, zFront - .1));
  B.add(new THREE.BoxGeometry(.04, h, .06), M.alum, M4(x0 + .02, cy, zFront - .1));
  B.add(new THREE.BoxGeometry(.04, h, .06), M.alum, M4(x1 - .02, cy, zFront - .1));
  B.add(new THREE.BoxGeometry(.03, h, .05), M.alum, M4(cx, cy, zFront - .1));
  // romanillas de vidrio
  const n = Math.round(h / .13);
  for (let i = 0; i < n; i++) B.add(new THREE.BoxGeometry(w - .08, .012, .11), M.louver, M4(cx, y0 + .08 + i * (h - .12) / n, zFront - .1, opt.closed ? .15 : .75));
  // reja
  const zr = zFront + .07;
  for (let bx = x0 + .06; bx < x1 - .03; bx += .11) B.add(new THREE.BoxGeometry(.018, h + .1, .018), M.iron, M4(bx, cy, zr));
  for (const yy of [y0 - .03, cy, y1 + .03]) B.add(new THREE.BoxGeometry(w + .08, .025, .025), M.iron, M4(cx, yy, zr));
  if (opt.fancy) for (let k = 0; k < 3; k++) { const g = new THREE.TorusGeometry(.12, .009, 5, 18); B.add(g, M.iron, M4(x0 + w * (k + 1) / 4, cy + h * .25, zr)); }
  // repisa
  B.add(wbox(w + .16, .06, .14), M.concrete, M4(cx, y0 - .04, zFront + .03));
}

/* ================================================================ personajes */
function makeZamuro(soaring = false) {
  const black = new THREE.MeshStandardMaterial({ color: '#141414', roughness: .5, metalness: .15 });
  const skin = new THREE.MeshStandardMaterial({ color: '#4c4846', roughness: .9 });
  const beakM = new THREE.MeshStandardMaterial({ color: '#d3cbbf', roughness: .6 });
  const legM = new THREE.MeshStandardMaterial({ color: '#b9b1a5', roughness: .8 });
  const wingM = new THREE.MeshStandardMaterial({ color: '#161616', roughness: .55, metalness: .15, side: THREE.DoubleSide });
  const tipM = new THREE.MeshStandardMaterial({ color: '#d8d4cc', roughness: .8, side: THREE.DoubleSide });

  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const torso = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), black); torso.scale.set(.19, .2, .34); body.add(torso);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(.2, .025, .22), black); tail.position.set(0, -.04, -.36); tail.rotation.x = .25; body.add(tail);
  const neck = new THREE.Group(); neck.position.set(0, .1, .27); body.add(neck);
  const ruff = new THREE.Mesh(new THREE.SphereGeometry(.09, 12, 8), black); ruff.scale.set(1, .8, .9); neck.add(ruff);
  const head = new THREE.Group(); head.position.set(0, .07, .08); neck.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(.065, 14, 10), skin); skull.scale.set(.9, .9, 1.25); head.add(skull);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(.026, .1, 8), beakM); beak.rotation.x = Math.PI / 2 + .35; beak.position.set(0, -.012, .1); head.add(beak);
  const hook = new THREE.Mesh(new THREE.SphereGeometry(.016, 8, 6), beakM); hook.position.set(0, -.03, .14); head.add(hook);
  for (const s of [-1, 1]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(.011, 6, 6), new THREE.MeshBasicMaterial({ color: '#2a1a12' })); eye.position.set(s * .045, .015, .035); head.add(eye); }

  const ws = new THREE.Shape();
  ws.moveTo(0, .07); ws.lineTo(.28, .12); ws.lineTo(.6, .11); ws.lineTo(.86, .06);
  ws.lineTo(.98, .03); ws.lineTo(.9, .0); ws.lineTo(1.0, -.03); ws.lineTo(.9, -.05); ws.lineTo(.97, -.08); ws.lineTo(.86, -.09); ws.lineTo(.9, -.12); ws.lineTo(.78, -.12);
  ws.lineTo(.55, -.16); ws.lineTo(.3, -.17); ws.lineTo(0, -.1); ws.lineTo(0, .07);
  const wgeo = new THREE.ShapeGeometry(ws); wgeo.rotateX(Math.PI / 2); wgeo.scale(.85, 1, .95);
  const tgeo = new THREE.PlaneGeometry(.14, .14); tgeo.rotateX(-Math.PI / 2);
  const wings = [];
  for (const s of [1, -1]) {
    const piv = new THREE.Group(); piv.position.set(s * .12, .07, .06); body.add(piv);
    const w = new THREE.Mesh(wgeo, wingM); w.scale.x = s; piv.add(w);
    const tip = new THREE.Mesh(tgeo, tipM); tip.position.set(s * .7, .004, -.02); piv.add(tip);
    w.castShadow = true; wings.push({ piv, s, tip });
  }
  if (!soaring) {
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, .16, 6), legM); leg.position.set(s * .06, -.19, .02); body.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(.06, .015, .09), legM); foot.position.set(s * .06, -.27, .05); body.add(foot);
    }
  }
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  /* s: 0 alas recogidas, 1 alas abiertas */
  function setWings(s) {
    for (const w of wings) {
      w.piv.rotation.set(THREE.MathUtils.lerp(.15, -.05, s), w.s * THREE.MathUtils.lerp(1.42, .05, s), w.s * THREE.MathUtils.lerp(-.35, .12, s));
      w.tip.visible = s > .5;
    }
  }
  setWings(soaring ? 1 : 0);
  return { root, body, neck, head, setWings };
}

function makeDog() {
  const coat = new THREE.MeshStandardMaterial({ color: '#b5864f', roughness: .85 });
  const dark = new THREE.MeshStandardMaterial({ color: '#6e4a2a', roughness: .85 });
  const nose = new THREE.MeshStandardMaterial({ color: '#111', roughness: .4 });
  const mouth = new THREE.MeshStandardMaterial({ color: '#7a2b2b', roughness: .7 });
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.13, .38, 5, 12), coat); torso.rotation.x = Math.PI / 2; torso.position.y = .42; body.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(.14, 12, 10), coat); chest.position.set(0, .45, .2); body.add(chest);
  const legs = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const piv = new THREE.Group(); piv.position.set(sx * .085, .36, sz * .2); body.add(piv);
    const l = new THREE.Mesh(new THREE.CylinderGeometry(.038, .032, .36, 8), coat); l.position.y = -.18; piv.add(l);
    const p = new THREE.Mesh(new THREE.SphereGeometry(.042, 8, 6), dark); p.position.set(0, -.36, .015); piv.add(p);
    legs.push(piv);
  }
  const headG = new THREE.Group(); headG.position.set(0, .6, .33); body.add(headG);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(.12, 14, 12), coat); skull.scale.set(1, .95, 1.05); headG.add(skull);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(.1, .075, .14), coat); snout.position.set(0, -.015, .14); headG.add(snout);
  const nos = new THREE.Mesh(new THREE.SphereGeometry(.026, 8, 6), nose); nos.position.set(0, .015, .215); headG.add(nos);
  const jaw = new THREE.Group(); jaw.position.set(0, -.05, .08); headG.add(jaw);
  const jawM = new THREE.Mesh(new THREE.BoxGeometry(.088, .03, .13), coat); jawM.position.set(0, -.005, .065); jaw.add(jawM);
  const inside = new THREE.Mesh(new THREE.BoxGeometry(.075, .012, .11), mouth); inside.position.set(0, .012, .06); jaw.add(inside);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(.05, .13, 4), dark); ear.position.set(s * .085, .06, -.01); ear.rotation.set(.2, 0, s * 2.6); ear.scale.z = .45; headG.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(.016, 6, 6), nose); eye.position.set(s * .055, .035, .09); headG.add(eye);
  }
  const tailP = new THREE.Group(); tailP.position.set(0, .5, -.36); body.add(tailP);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(.018, .03, .26, 6), coat); tail.position.y = .12; tailP.add(tail); tailP.rotation.x = -.7;
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return { root, body, headG, jaw, tailP, legs };
}

function makeKid({ shirt, shorts, skin, hair = '#1b1410', shoes = '#f1f1f1', tank = false }) {
  const m = (c, r = .8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const Sk = m(skin, .7), Sh = m(shirt), So = m(shorts), Hr = m(hair, .9), Fo = m(shoes, .6);
  const root = new THREE.Group(), hips = new THREE.Group(); hips.position.y = .6; root.add(hips);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.13, .2, 4, 10), Sh); torso.scale.z = .7; torso.position.y = .24; hips.add(torso);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(.04, .045, .07, 8), Sk); neck.position.y = .44; hips.add(neck);
  const head = new THREE.Group(); head.position.y = .58; hips.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(.125, 16, 12), Sk); skull.scale.set(.95, 1.02, .98); head.add(skull);
  const hairM = new THREE.Mesh(new THREE.SphereGeometry(.132, 16, 10, 0, Math.PI * 2, 0, Math.PI * .5), Hr); hairM.position.y = .012; hairM.rotation.x = -.18; head.add(hairM);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.014, 6, 6), m('#120c08', .4)); e.position.set(s * .045, .015, .112); head.add(e); }
  const arms = [], legs = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * .17, .38, 0); hips.add(sh);
    if (!tank) { const sl = new THREE.Mesh(new THREE.CapsuleGeometry(.048, .06, 3, 8), Sh); sl.position.y = -.05; sh.add(sl); }
    const ar = new THREE.Mesh(new THREE.CapsuleGeometry(.036, .26, 3, 8), Sk); ar.position.y = -.17; sh.add(ar);
    arms.push(sh);
    const hp = new THREE.Group(); hp.position.set(s * .075, .02, 0); hips.add(hp);
    const sht = new THREE.Mesh(new THREE.CylinderGeometry(.068, .06, .2, 8), So); sht.position.y = -.07; hp.add(sht);
    const lg = new THREE.Mesh(new THREE.CapsuleGeometry(.042, .3, 3, 8), Sk); lg.position.y = -.33; hp.add(lg);
    const sho = new THREE.Mesh(new THREE.BoxGeometry(.085, .06, .17), Fo); sho.position.set(0, -.56, .035); hp.add(sho);
    legs.push(hp);
  }
  const shorts2 = new THREE.Mesh(new THREE.CylinderGeometry(.13, .12, .12, 10), So); shorts2.scale.z = .75; shorts2.position.y = .02; hips.add(shorts2);
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return { root, hips, head, arms, legs };
}

function makeKite() {
  const g = new THREE.Group();
  const cols = ['#FF5500', '#EAE5DC', '#D62828', '#6EE7F5', '#FF5500', '#EAE5DC'];
  const pts = []; for (let i = 0; i < 6; i++) { const a = Math.PI / 2 + i * Math.PI / 3; pts.push(new THREE.Vector2(Math.cos(a) * .62, Math.sin(a) * .85)); }
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Shape([new THREE.Vector2(0, 0), pts[i], pts[(i + 1) % 6]]);
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshStandardMaterial({ color: cols[i], side: THREE.DoubleSide, roughness: .7, emissive: cols[i], emissiveIntensity: .12 }));
    g.add(mesh);
  }
  const stick = new THREE.MeshBasicMaterial({ color: '#3b2a1a' });
  for (let i = 0; i < 3; i++) { const a = pts[i], b = pts[i + 3]; const len = a.distanceTo(b); const st = new THREE.Mesh(new THREE.BoxGeometry(.02, len, .02), stick); st.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, .01); st.rotation.z = Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2; g.add(st); }
  // cola con lacitos
  const bows = [];
  const bowGeo = new THREE.PlaneGeometry(.16, .07);
  for (let i = 0; i < 12; i++) { const b = new THREE.Mesh(bowGeo, new THREE.MeshStandardMaterial({ color: i % 2 ? '#D62828' : '#EAE5DC', side: THREE.DoubleSide })); g.add(b); bows.push(b); }
  const tailGeo = new THREE.BufferGeometry().setFromPoints(new Array(13).fill(0).map(() => new THREE.Vector3()));
  const tailLine = new THREE.Line(tailGeo, new THREE.LineBasicMaterial({ color: '#2a2a2a' })); g.add(tailLine);
  return { g, bows, tailLine, bottom: pts[3] };
}

function makeGavera(color, artTex) {
  const g = new THREE.Group();
  const pm = new THREE.MeshStandardMaterial({ color, roughness: .5 });
  const cw = .56, ch = .3, cd = .4;
  const add = (geo, x, y, z) => { const m = new THREE.Mesh(geo, pm); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); };
  add(new THREE.BoxGeometry(cw, .03, cd), 0, .015, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.BoxGeometry(.04, ch, .04), sx * (cw / 2 - .02), ch / 2, sz * (cd / 2 - .02));
  for (const yy of [.1, .2, ch - .015]) { add(new THREE.BoxGeometry(cw, .025, .02), 0, yy, cd / 2 - .01); add(new THREE.BoxGeometry(cw, .025, .02), 0, yy, -cd / 2 + .01); add(new THREE.BoxGeometry(.02, .025, cd), cw / 2 - .01, yy, 0); add(new THREE.BoxGeometry(.02, .025, cd), -cw / 2 + .01, yy, 0); }
  const edge = new THREE.MeshStandardMaterial({ color: '#9c6f44', roughness: .8 });
  const front = new THREE.MeshStandardMaterial({ map: artTex, roughness: .55 });
  const art = new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .035), [edge, edge, edge, edge, front, edge]);
  art.position.set(0, .3, -.02); art.rotation.x = -.13; art.castShadow = true; g.add(art);
  return g;
}

/* ================================================================== escena */
export async function createPlatabanda(canvas, opts = {}) {
  const fontFamily = opts.fontFamily || 'cursive';
  const small = Math.min(innerWidth, innerHeight) < 700;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 1.75));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.02;

  const scene = new THREE.Scene();
  const T = makeTextures(fontFamily), M = makeMaterials(T);
  scene.background = T.sky;
  scene.fog = new THREE.Fog('#e6cdb0', 26, 125);

  const camera = new THREE.PerspectiveCamera(45, 1, .1, 400);

  /* luces: tarde caraqueña */
  scene.add(new THREE.HemisphereLight('#d8e6ff', '#a07657', 1.05));
  const sun = new THREE.DirectionalLight('#ffd7aa', 2.6);
  sun.position.set(-20, 26, 16); sun.target.position.set(0, 6, 2);
  sun.castShadow = true; sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -14, near: 1, far: 90 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight('#a9c2ff', .45); fill.position.set(18, 8, 10); scene.add(fill);

  const B = new Batch();

  /* ---------------------------------------------------------- la casa */
  const LV = [0, 3, 6, 9, 12];               // niveles: PB, P1, P2, P3, azotea
  // losas con volado y vigas
  for (let k = 1; k <= 4; k++) {
    const y = LV[k];
    B.add(wbox(8.7, .2, 7.95), M.concrete, M4(0, y - .1, -3.27));
    B.add(wbox(8.3, .34, .34), M.concrete, M4(0, y - .37, .02));
    B.add(wbox(.34, .34, 7.2), M.concrete, M4(-4, y - .37, -3.5));
    B.add(wbox(.34, .34, 7.2), M.concrete, M4(4, y - .37, -3.5));
  }
  // columnas
  for (const x of [-4, 0, 4]) for (const z of [0, -7]) B.add(wbox(.3, 12.55, .3), M.concrete, M4(x, 12.55 / 2, z));
  for (const x of [-4, 0, 4]) B.add(wbox(.3, .55, .3), M.concrete, M4(x, 12.27, -3.5));

  // muros delanteros por piso
  const bays = [[-3.85, -.15], [.15, 3.85]];
  const zf = .05; // cara del muro
  const front = [
    // PB: bodega (izq) y puerta + ventana (der)
    { mats: [M.paintCream, M.paintCream], open: [[{ x0: -3.45, x1: -.55, y0: 0, y1: 2.35 }], [{ x0: .55, x1: 1.45, y0: 0, y1: 2.1 }, { x0: 2.2, x1: 3.4, y0: 1.0, y1: 2.05 }]] },
    { mats: [M.paintAgua, M.plasterRaw], open: [[{ x0: -2.6, x1: -1.4, y0: 1.0, y1: 2.1 }], [{ x0: 1.4, x1: 2.6, y0: 1.0, y1: 2.1 }]] },
    { mats: [M.brick, M.brick], open: [[{ x0: -2.6, x1: -1.4, y0: 1.0, y1: 2.1 }], [{ x0: 1.4, x1: 2.6, y0: 1.0, y1: 2.1 }]] },
    { mats: [M.brick, M.brick], open: [[{ x0: -2.7, x1: -1.3, y0: 1.0, y1: 2.15 }], [{ x0: 1.5, x1: 2.5, y0: 1.2, y1: 2.15 }]] },
  ];
  for (let k = 0; k < 4; k++) {
    const y0 = LV[k], y1 = LV[k + 1] - .54;
    for (let b = 0; b < 2; b++) {
      const [x0, x1] = bays[b];
      const ops = front[k].open[b].map(o => ({ x0: o.x0, x1: o.x1, y0: y0 + o.y0, y1: y0 + o.y1 }));
      B.add(wallGeo(x0, x1, y0, y1, ops, .15), front[k].mats[b], M4(0, 0, zf - .15));
      for (const o of ops) if (o.y0 > y0 + .01) addWindow(B, M, o.x0, o.x1, o.y0, o.y1, zf, { fancy: k === 1 && b === 0, closed: k === 3 });
    }
  }
  // zócalo rojo en PB
  B.add(wbox(.35, .85, .03), M.zocalo, M4(-3.67, .43, zf + .01));
  B.add(wbox(.38, .85, .03), M.zocalo, M4(-.34, .43, zf + .01));
  B.add(wbox(.38, .85, .03), M.zocalo, M4(.34, .43, zf + .01));
  B.add(wbox(2.4, .85, .03), M.zocalo, M4(2.65, .43, zf + .01));
  // laterales y fondo
  {
    const side = (x, rot, mat, y0, y1, ops = []) => { const g = wallGeo(-7, 0, y0, y1, ops, .15); g.rotateY(rot); B.add(g, mat, M4(x, 0, 0)); };
    side(4.15, -Math.PI / 2, M.brick, 0, 12, [{ x0: -4.2, x1: -3.4, y0: 7.2, y1: 8 }, { x0: -2.3, x1: -1.5, y0: 4.2, y1: 5 }]);
    side(-4.0, -Math.PI / 2, M.brick, 0, 12);
    B.add(wbox(8, 12, .15), M.brick, M4(0, 6, -7));
  }
  // ventanitas laterales (rejas)
  for (const [yy, zz] of [[7.6, -3.8], [4.6, -1.9]]) {
    B.add(new THREE.BoxGeometry(.04, .8, .8), M.interior, M4(4.0, yy, zz));
    for (let i = -3; i <= 3; i++) B.add(new THREE.BoxGeometry(.02, .86, .02), M.iron, M4(4.25, yy, zz + i * .11));
  }

  /* ----- PB: bodega con santamaría a medio subir */
  B.add(new THREE.BoxGeometry(2.9, 2.35, .05), M.interior, M4(-2, 1.175, -1.6));
  B.add(new THREE.BoxGeometry(2.9, .9, 1.6), M.interior, M4(-2, 2.3, -.85));
  for (const yy of [.5, 1.05, 1.6]) {
    B.add(new THREE.BoxGeometry(2.6, .04, .35), M.wood, M4(-2, yy, -1.4));
    for (let i = 0; i < 11; i++) { const c = pick(['#d62828', '#f2c230', '#2b6cb0', '#3f8f4a', '#eae5dc', '#ff7a1a']); const geo = new THREE.BoxGeometry(rr(.12, .18), rr(.16, .3), .16); B.add(geo, new THREE.MeshStandardMaterial({ color: c, roughness: .6 }), M4(-3.15 + i * .23, yy + .12, -1.4)); }
  }
  B.add(wbox(2.2, .95, .5), M.white, M4(-2, .475, -.35));                          // mostrador
  B.add(wbox(2.95, 1.0, .06), M.shutter, M4(-2, 1.85, zf - .02));                 // santamaría (parte baja)
  B.add(new THREE.CylinderGeometry(.13, .13, 3.0, 14), M.shutter, M4(-2, 2.38, zf + .02, 0, 0, Math.PI / 2)); // rollo
  B.add(new THREE.PlaneGeometry(3.1, .54), M.sign, M4(-2, 2.63, .2));
  B.add(new THREE.PlaneGeometry(.38, .24), M.hielo, M4(-1.0, 1.62, zf + .03, 0, 0, .06));
  // puerta metálica de la casa
  B.add(wbox(.9, 2.1, .05), M.doorGreen, M4(1.0, 1.05, -.02));
  for (let i = 0; i < 6; i++) B.add(new THREE.BoxGeometry(.018, 1.0, .018), M.iron, M4(.65 + i * .14, 1.5, .03));
  B.add(new THREE.PlaneGeometry(.42, .42), M.number, M4(1.75, 2.35, zf + .012));

  /* ----- Escalera externa (lado derecho), un tramo por piso en zigzag */
  for (let k = 0; k < 4; k++) {
    const y0 = LV[k], y1 = LV[k + 1], up = k % 2 === 0; // PB→P1 sube hacia el frente
    const zA = up ? -6.6 : -1.2, zB = up ? -1.2 : -6.6; const n = 15;
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n; const z = zA + (zB - zA) * t; const y = y0 + (y1 - y0) * (i + 1) / n;
      B.add(wbox(1.0, .18, Math.abs(zB - zA) / n + .02), M.concrete, M4(4.75, y - .09, z));
    }
    const len = Math.hypot(zB - zA, y1 - y0), ang = Math.atan2(y1 - y0, zB - zA);
    B.add(wbox(1.0, .14, len), M.concrete, M4(4.75, (y0 + y1) / 2 - .22, (zA + zB) / 2, -ang));
    // baranda de cabilla
    B.add(new THREE.CylinderGeometry(.018, .018, len, 6), M.iron, M4(5.22, (y0 + y1) / 2 + .9, (zA + zB) / 2, Math.PI / 2 - ang));
    for (let i = 0; i <= 5; i++) { const t = i / 5; B.add(new THREE.CylinderGeometry(.015, .015, .9, 6), M.iron, M4(5.22, y0 + (y1 - y0) * t + .45, zA + (zB - zA) * t)); }
  }
  for (let k = 1; k <= 4; k++) B.add(wbox(1.0, .16, 1.3), M.concrete, M4(4.75, LV[k] - .08, k % 2 ? -.55 : -7.1));

  /* ----- Azotea (la platabanda) */
  const roofY = 12;
  B.add(wallGeo(-4.15, 1.3, roofY, roofY + .6, [], .15), M.brick, M4(0, 0, .52 - .15));          // pretil incompleto
  { const g = wallGeo(-7, .5, roofY, roofY + .6, [], .15); g.rotateY(-Math.PI / 2); B.add(g, M.brick, M4(-4.2, 0, 0)); }
  for (let i = 0; i < 3; i++) B.add(wbox(.3, .2, .15), M.brick, M4(1.5 + i * .32, roofY + .1, .45, 0, rr(-.1, .1), 0)); // bloques sueltos del pretil
  // pila de bloques para el próximo piso
  for (let l = 0; l < 4; l++) for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) B.add(wbox(.3, .2, .15), M.brick, M4(1.0 + a * .31 + (l % 2) * .05, roofY + .1 + l * .2, -5.4 + b * .16));
  // cabillas con potes
  const stubs = [];
  for (const x of [-4, 0, 4]) for (const z of [0, -3.5, -7]) stubs.push([x, z]);
  for (const [x, z] of stubs) {
    for (const [ox, oz] of [[-.08, -.08], [.08, -.08], [-.08, .08], [.08, .08]]) {
      const L = rr(.8, 1.25), tx = rr(-.12, .12), tz = rr(-.12, .12);
      B.add(new THREE.CylinderGeometry(.016, .016, L, 5), M.rebar, M4(x + ox, roofY + .55 + L / 2, z + oz, tz, 0, -tx));
      if (R() > .55) { const c = pick(['#d8e4e6', '#7fb3c9', '#3f8f4a', '#f2f0ea']); B.add(new THREE.CylinderGeometry(.04, .04, .14, 8), new THREE.MeshStandardMaterial({ color: c, roughness: .3, transparent: true, opacity: .9 }), M4(x + ox - tx * L * .9, roofY + .55 + L - .03, z + oz + tz * L * .9)); }
    }
  }
  // tinaco negro sobre base de bloques
  {
    B.add(wbox(1.5, .4, 1.5), M.brick, M4(-2.3, roofY + .2, -4.6));
    const prof = [[0, 0], [.55, 0], [.6, .05]];
    for (let i = 0; i < 9; i++) { prof.push([i % 2 ? .62 : .6, .1 + i * .14]); }
    prof.push([.58, 1.32], [.36, 1.42], [.31, 1.45], [0, 1.45]);
    const lathe = new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0], p[1])), 28);
    B.add(lathe, M.tank, M4(-2.3, roofY + .4, -4.6));
    B.add(new THREE.CylinderGeometry(.33, .33, .09, 24), M.tank, M4(-2.3, roofY + .4 + 1.49, -4.6));
    B.add(new THREE.CylinderGeometry(.03, .03, 1.2, 8), M.pvc, M4(-1.65, roofY + .6, -4.6, 0, 0, 0));
    B.add(new THREE.CylinderGeometry(.03, .03, 2.0, 8), M.pvc, M4(-1.65, roofY + .2, -3.6, Math.PI / 2, 0, 0));
  }
  // antena de TV vieja y parabólica
  {
    B.add(new THREE.CylinderGeometry(.02, .02, 2.6, 6), M.alum, M4(-3.6, roofY + 1.3, -6.4));
    for (let i = 0; i < 6; i++) B.add(new THREE.CylinderGeometry(.008, .008, 1.1 - i * .12, 5), M.alum, M4(-3.6, roofY + 2.0 + i * .1, -6.4, 0, 0, Math.PI / 2));
    const dish = new THREE.SphereGeometry(.4, 20, 10, 0, Math.PI * 2, 0, .9); dish.scale(1, .35, 1);
    B.add(dish, M.white, M4(-3.5, roofY + 1.0, -2.2, -.9, .6, 0));
    B.add(new THREE.CylinderGeometry(.025, .025, .9, 6), M.alum, M4(-3.6, roofY + .55, -2.3));
  }
  // matas en potes de pintura (pisos 1 y 2)
  for (const [x, y, z] of [[-3.3, 3, .45], [3.4, 6, .45], [-.7, 3, .45]]) {
    B.add(new THREE.CylinderGeometry(.15, .13, .3, 12), M.bucket, M4(x, y + .15, z));
    for (let i = 0; i < 5; i++) B.add(new THREE.SphereGeometry(rr(.09, .15), 8, 6), i % 2 ? M.plant : M.plantDark, M4(x + rr(-.1, .1), y + .38 + rr(0, .2), z + rr(-.08, .08)));
  }
  // aire acondicionado split
  B.add(wbox(.8, .55, .3), M.white, M4(-2.0, 6.75, .35));
  B.add(new THREE.TorusGeometry(.17, .025, 6, 18), M.alum, M4(-2.15, 6.75, .51));
  B.add(new THREE.CylinderGeometry(.012, .012, 1.0, 5), M.pvc, M4(-1.5, 7.2, .3, 0, 0, .9));

  /* ----- Calle */
  B.add(new THREE.PlaneGeometry(90, 13).rotateX(-Math.PI / 2), M.asphalt, M4(0, -.15, 9.1));
  const sw = new THREE.BoxGeometry(90, .15, 2.6); { const uv = sw.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 90, uv.getY(i) * 2.6); }
  B.add(sw, M.sidewalk, M4(0, -.075, 1.3));
  B.add(wbox(90, .16, .12), M.curb, M4(0, -.07, 2.6));
  B.add(sw, M.sidewalk, M4(0, -.075, 16.9));
  { const p = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.2), M.puddle); p.rotation.x = -Math.PI / 2; p.position.set(2.4, -.145, 8.6); p.receiveShadow = true; scene.add(p); }

  // poste y cables
  B.add(new THREE.CylinderGeometry(.1, .16, 9.5, 10), M.concrete, M4(-6.6, 4.75, 2.1));
  B.add(wbox(1.8, .1, .1), M.wood, M4(-6.6, 8.9, 2.1));
  const cables = [
    [[-7.4, 8.95, 2.1], [-4.1, 5.6, .3]], [[-5.8, 8.95, 2.1], [-3.7, 8.6, .3]], [[-6.6, 8.6, 2.1], [4.2, 6.5, .4]],
    [[-7.4, 8.95, 2.1], [-30, 9.5, 2.4]], [[-5.8, 8.95, 2.1], [30, 9.2, 2.6]], [[-6.6, 8.2, 2.1], [-1.9, 2.95, .2]],
    [[-5.8, 8.95, 2.1], [-12, 6.5, -.5]],
  ];
  for (const [a, b] of cables) {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), mid = A.clone().lerp(Bv, .5); mid.y -= A.distanceTo(Bv) * .07;
    const curve = new THREE.QuadraticBezierCurve3(A, mid, Bv);
    B.add(new THREE.TubeGeometry(curve, 24, .014, 4), M.cable);
  }
  // silla plástica blanca
  {
    const c = new THREE.MeshStandardMaterial({ color: '#f4f4f0', roughness: .45 });
    B.add(wbox(.45, .04, .45), c, M4(.0, .45, 1.2));
    B.add(wbox(.45, .45, .04), c, M4(.0, .7, .98, -.15));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.add(new THREE.CylinderGeometry(.02, .025, .45, 6), c, M4(sx * .2, .225, 1.2 + sz * .2));
  }
  // moto parada
  {
    const moto = new THREE.Group(); const red = new THREE.MeshStandardMaterial({ color: '#b3262e', roughness: .35, metalness: .3 });
    const tire = new THREE.MeshStandardMaterial({ color: '#141414', roughness: .8 });
    for (const z of [-.62, .62]) { const w = new THREE.Mesh(new THREE.TorusGeometry(.27, .075, 8, 20), tire); w.rotation.y = Math.PI / 2; w.position.set(0, .34, z); moto.add(w); }
    const tank = new THREE.Mesh(new THREE.BoxGeometry(.28, .22, .5), red); tank.position.set(0, .72, .18); moto.add(tank);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(.26, .1, .6), M.black); seat.position.set(0, .78, -.3); moto.add(seat);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(.12, .35, 1.0), M.alum); frame.position.set(0, .5, 0); moto.add(frame);
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, .7, 6), M.alum); fork.position.set(0, .62, .55); fork.rotation.x = -.35; moto.add(fork);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, .7, 6), M.black); bar.position.set(0, .98, .45); bar.rotation.z = Math.PI / 2; moto.add(bar);
    moto.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
    moto.position.set(-4.3, -.15, 3.7); moto.rotation.y = -1.25; moto.rotation.z = .1; scene.add(moto);
  }

  B.add(new THREE.PlaneGeometry(120, 30).rotateX(-Math.PI / 2), M.plasterRaw, M4(0, -.16, -15));
  /* ----- Vecinos */
  function neighbor(x0, x1, h, paint, zFront, opts2 = {}) {
    const w = x1 - x0, cx = (x0 + x1) / 2, d = 7.4;
    B.add(wbox(w, h, d), paint, M4(cx, h / 2, zFront - d / 2));
    const floors = Math.round(h / 3);
    for (let f = 0; f < floors; f++) {
      B.add(wbox(w + .3, .22, .5), M.concrete, M4(cx, (f + 1) * 3 - .11, zFront + .05));
      for (let i = 0; i < Math.max(1, Math.floor(w / 3)); i++) {
        const wx = x0 + 1.2 + i * 3; if (wx + 1 > x1) break;
        addWindow(B, M, wx, wx + 1.1, f * 3 + 1.0, f * 3 + 2.0, zFront + .001, { closed: R() > .5 });
      }
    }
    if (opts2.tank) { B.add(new THREE.CylinderGeometry(.55, .5, 1.1, 20), M.tankBlue, M4(cx - 1, h + .55, zFront - 3)); }
    if (opts2.stubs) for (let i = 0; i < 3; i++) { const sx = x0 + .3 + i * (w - .6) / 2; B.add(wbox(.3, .6, .3), M.concrete, M4(sx, h + .3, zFront - .2)); for (let k = 0; k < 4; k++) B.add(new THREE.CylinderGeometry(.016, .016, 1.0, 5), M.rebar, M4(sx + (k % 2 - .5) * .14, h + 1.1, zFront - .2 + (k > 1 ? .07 : -.07), rr(-.1, .1), 0, rr(-.1, .1))); }
    B.add(wbox(w, .5, .15), paint, M4(cx, h + .25, zFront - .1));
  }
  neighbor(-12.6, -4.2, 6, M.paintRosa, -.3, { tank: true });
  neighbor(5.4, 12.8, 3, M.paintAmarillo, -.2, { stubs: true });
  neighbor(-21, -12.8, 9, M.brick, -1.2, { tank: true });
  neighbor(12.9, 20.5, 6, M.paintAgua, -.8, { tank: true });
  neighbor(-29, -21.2, 6, M.paintAmarillo, -.6, { stubs: true });
  neighbor(20.6, 28, 9, M.brick, -1.5, { tank: true });
  neighbor(-9, 2, 6, M.brick, -9.5, { tank: true, stubs: true });
  neighbor(4, 14, 9, M.paintRosa, -10.5, { tank: true });

  B.build(scene);

  /* ----- Firmas de los artistas sobre las vigas (como pide la identidad) */
  const sigs = [['Sans', '#111111', 9], ['Cuarzo', '#D62828', 6], ['Invitados', '#111111', 3]];
  for (const [n, c, y] of sigs) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, .6), new THREE.MeshStandardMaterial({ map: signatureTexture(n, c, fontFamily), transparent: true, roughness: .8 }));
    m.position.set(-1.9, y - .26, .2); scene.add(m);
  }

  /* ----- El cerro: casitas apiladas detrás */
  {
    const hillGeo = new THREE.PlaneGeometry(260, 140, 40, 20); hillGeo.rotateX(-Math.PI / 2);
    const pos = hillGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) { const z = pos.getZ(i) - 80, x = pos.getX(i); pos.setY(i, Math.max(-.3, (-20 - z) * .36) + (Math.sin(x * .05) * 3 + Math.cos(x * .13 + z * .07) * 1.5) * clamp((-z - 12) / 20, 0, 1)); pos.setZ(i, z); }
    hillGeo.computeVertexNormals();
    const hill = new THREE.Mesh(hillGeo, M.hill); hill.receiveShadow = true; scene.add(hill);
    const hy = (x, z) => Math.max(-.3, (-20 - z) * .36) + (Math.sin(x * .05) * 3 + Math.cos(x * .13 + z * .07) * 1.5) * clamp((-z - 12) / 20, 0, 1);

    const tints = ['#a5583e', '#9b4f37', '#b0644a', '#8f4a33', '#a85d42', '#a5583e', '#9b4f37', '#c99b8f', '#d2b97a', '#8fb8ac', '#d8cfbf', '#a9b7c9', '#b88aa0', '#a5583e'];
    const facMat = new THREE.MeshStandardMaterial({ map: T.facade, roughness: .9 });
    const boxG = new THREE.BoxGeometry(1, 1, 1);
    const N = small ? 420 : 760;
    const roofMat = new THREE.MeshStandardMaterial({ map: T.concrete, roughness: .95 });
    const inst = new THREE.InstancedMesh(boxG, [facMat, facMat, roofMat, roofMat, facMat, facMat], N);
    const tankInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(.5, .45, 1, 10), new THREE.MeshStandardMaterial({ color: '#1d1d1f', roughness: .5 }), N);
    const dummy = new THREE.Object3D(); let n = 0, tn = 0; const col = new THREE.Color();
    for (let row = 0; row < 26 && n < N; row++) {
      const z = -19 - row * 4.4 - rr(0, 1.5);
      for (let x = -75; x < 75 && n < N; x += rr(5, 8.5)) {
        if (z > -24 && x > -26 && x < 26) continue;
        const w = rr(4.5, 7.5), h = 3 * Math.floor(rr(1, 3.99)), d = rr(4, 6);
        const base = hy(x, z) - .6;
        dummy.position.set(x, base + h / 2, z); dummy.rotation.set(0, rr(-.12, .12), 0); dummy.scale.set(w, h, d); dummy.updateMatrix();
        inst.setMatrixAt(n, dummy.matrix); col.set(pick(tints)); inst.setColorAt(n, col); n++;
        if (R() > .55 && tn < N) { dummy.position.set(x + rr(-1.5, 1.5), base + h + .5, z + rr(-1, 1)); dummy.rotation.set(0, 0, 0); dummy.scale.set(1.1, 1.1, 1.1); dummy.updateMatrix(); tankInst.setMatrixAt(tn++, dummy.matrix); }
      }
    }
    inst.count = n; tankInst.count = tn; inst.castShadow = false; inst.receiveShadow = true;
    scene.add(inst, tankInst);
  }

  /* ----- Obras en gaveras, una pareja por piso */
  const artTex = (opts.artworks || []).map(a => { const t = new THREE.Texture(a.image); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return { t, color: a.color }; });
  const gaveraSpots = [[-2.9, 9], [2.0, 9], [2.1, 6], [-.9, 6], [-2.4, 3], [2.4, 3]];
  gaveraSpots.forEach(([x, y], i) => {
    const a = artTex[i]; if (!a) return;
    const g = makeGavera(a.color, a.t); g.position.set(x, y, .38); g.rotation.y = rr(-.15, .15); scene.add(g);
  });

  /* ---------------------------------------------------------- personajes */
  // ropa tendida en la azotea
  const clothes = [];
  {
    const A = new THREE.Vector3(.08, 13.35, -3.5), Bc = new THREE.Vector3(3.92, 13.35, -3.5);
    const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(A, new THREE.Vector3(2, 13.15, -3.5), Bc), 16, .008, 4), M.cable); scene.add(line);
    const shirt = new THREE.Shape(); shirt.moveTo(-.18, 0); shirt.lineTo(-.34, -.12); shirt.lineTo(-.26, -.22); shirt.lineTo(-.18, -.16); shirt.lineTo(-.18, -.6); shirt.lineTo(.18, -.6); shirt.lineTo(.18, -.16); shirt.lineTo(.26, -.22); shirt.lineTo(.34, -.12); shirt.lineTo(.18, 0); shirt.lineTo(-.18, 0);
    const pants = new THREE.Shape(); pants.moveTo(-.17, 0); pants.lineTo(.17, 0); pants.lineTo(.19, -.75); pants.lineTo(.04, -.75); pants.lineTo(0, -.25); pants.lineTo(-.04, -.75); pants.lineTo(-.19, -.75); pants.lineTo(-.17, 0);
    const items = [[shirt, '#7b1e2b', .55], [new THREE.Shape([new THREE.Vector2(-.3, 0), new THREE.Vector2(.3, 0), new THREE.Vector2(.3, -.55), new THREE.Vector2(-.3, -.55)]), '#f2c230', 1.25], [pants, '#3d5a80', 1.95], [shirt, '#f4f1ea', 2.6], [shirt, '#ff5500', 3.25]];
    for (const [shape, c, x] of items) {
      const piv = new THREE.Group(); piv.position.set(x + .1, 13.3 - Math.sin(Math.PI * (x / 3.84)) * .19, -3.5); scene.add(piv);
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide, roughness: .9 })); m.castShadow = true; piv.add(m);
      clothes.push({ piv, ph: R() * 6 });
    }
  }

  // zamuros
  const z1 = makeZamuro(); z1.root.position.set(.75, 12.6 + .27, .45); z1.root.rotation.y = 1.1; z1.body.rotation.x = -.45; scene.add(z1.root);
  const z2 = makeZamuro(); z2.root.position.set(-2.3, 12.4 + 1.54 + .27, -4.6); z2.root.rotation.y = 2.4; z2.body.rotation.x = -.4; scene.add(z2.root);
  const soar = [makeZamuro(true), makeZamuro(true), makeZamuro(true)];
  soar.forEach(s => { s.root.scale.setScalar(1.3); scene.add(s.root); });

  // perro en el borde de la platabanda
  const dog = makeDog(); dog.root.position.set(2.75, 12, .02); dog.root.rotation.y = .15; scene.add(dog.root);

  // niños jugando caimanera
  const skins = ['#8d5a3b', '#c68a5e', '#5c3a24', '#e0ac7e', '#a86f48'];
  const kids = [
    makeKid({ shirt: '#7b1e2b', shorts: '#f1f1f1', skin: skins[0] }),
    makeKid({ shirt: '#f2c230', shorts: '#2b4c8c', skin: skins[1], shoes: '#222' }),
    makeKid({ shirt: '#f4f1ea', shorts: '#c0392b', skin: skins[2], tank: true }),
  ];
  const kidBase = [new THREE.Vector3(-2.2, -.15, 6.2), new THREE.Vector3(2.9, -.15, 7.4), new THREE.Vector3(.2, -.15, 10.3)];
  kids.forEach((k, i) => { k.root.position.copy(kidBase[i]); scene.add(k.root); });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(.11, 16, 12), new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: .5, emissive: '#f4f1ea', emissiveIntensity: .05 }));
  ball.castShadow = true; scene.add(ball);
  // arquito de piedras
  for (const x of [-.9, .9]) { const s = new THREE.Mesh(new THREE.DodecahedronGeometry(.16, 0), M.concrete); s.position.set(.2 + x, -.06, 11.6); s.castShadow = true; scene.add(s); }

  // niño del papagayo y el papagayo
  const kiteKid = makeKid({ shirt: '#ff5500', shorts: '#3d5a80', skin: skins[3], hair: '#2b1d14' });
  kiteKid.root.position.set(9.4, 3, -3.4); kiteKid.root.rotation.y = Math.atan2(4 - 9.4, -17 + 3.4); scene.add(kiteKid.root);
  const kite = makeKite(); scene.add(kite.g);
  const kiteHome = new THREE.Vector3(4, 19, -17);
  const stringGeo = new THREE.BufferGeometry().setFromPoints(new Array(40).fill(0).map(() => new THREE.Vector3()));
  const string = new THREE.Line(stringGeo, new THREE.LineBasicMaterial({ color: '#1c1c1c', transparent: true, opacity: .8 })); scene.add(string);

  /* ---------------------------------------------------------- cámara y scroll */
  const STOPS = [
    { p: [7.0, 15.6, 11.2], t: [-1.2, 12.9, -2.8], side: -1 },   // azotea
    { p: [5.6, 10.6, 10.5], t: [-.8, 10.2, 0], side: 1 },     // piso 3
    { p: [-5.6, 7.6, 10.5], t: [.8, 7.2, 0], side: -1 },      // piso 2
    { p: [5.6, 4.6, 10.5], t: [-.8, 4.2, 0], side: 1 },       // piso 1
    { p: [4.6, 1.7, 16.4], t: [-4.6, 2.6, 2.2], side: 1 },  // pie de calle
  ];
  let target = 0, cur = 0, px = 0, py = 0, tpx = 0, tpy = 0;
  addEventListener('pointermove', e => { tpx = e.clientX / innerWidth * 2 - 1; tpy = e.clientY / innerHeight * 2 - 1; }, { passive: true });
  const vA = new THREE.Vector3(), vB = new THREE.Vector3(), tA = new THREE.Vector3(), tB = new THREE.Vector3();
  let aspect = 1, layoutShift = 0;

  function placeCamera() {
    const i = clamp(Math.floor(cur), 0, STOPS.length - 2), u = smooth(.12, .88, cur - i);
    const a = STOPS[i], b = STOPS[i + 1];
    vA.fromArray(a.p); vB.fromArray(b.p); tA.fromArray(a.t); tB.fromArray(b.t);
    const pos = vA.lerp(vB, u), tgt = tA.lerp(tB, u);
    pos.z += Math.sin(Math.PI * u) * 3.2; // se abre un poco al cambiar de piso
    // en pantallas angostas el contenido va abajo: centramos la casa y alejamos
    if (aspect < 1) {
      const dir = pos.clone().sub(tgt); const k = 1 + (1 - aspect) * 1.05; pos.copy(tgt).add(dir.multiplyScalar(k));
      tgt.y -= 1.2;
    }
    pos.x += px * .5; pos.y += -py * .3;
    camera.position.copy(pos); camera.lookAt(tgt);
  }

  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false); aspect = w / h; camera.aspect = aspect; camera.fov = aspect < 1 ? 58 : 45; camera.updateProjectionMatrix();
  }
  resize(); addEventListener('resize', resize);

  /* ---------------------------------------------------------- animación */
  const clock = new THREE.Clock();
  let barkT = 2.2, barkCount = 0, barkPhase = -1;
  const headWorld = new THREE.Vector3();
  const kp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const hand = new THREE.Vector3(), kiteAnchor = new THREE.Vector3(), ctrl = new THREE.Vector3();
  let z1Spread = 0, z1Next = 5, z1Hold = 0;

  function update(dt, t) {
    const sp = reduce ? 0 : 1;
    cur += (target - cur) * Math.min(1, dt * 4.5);
    px += (tpx - px) * Math.min(1, dt * 2); py += (tpy - py) * Math.min(1, dt * 2);
    placeCamera();

    // ropa al viento
    for (const c of clothes) c.piv.rotation.x = (Math.sin(t * 2.1 + c.ph) * .18 + Math.sin(t * 5.3 + c.ph) * .05) * sp - .08;

    // zamuro posado: mira a los lados y a ratos abre las alas al sol
    z1.head.rotation.y = Math.sin(t * .7) * .6 * sp + (Math.sin(t * 2.9) > .97 ? .5 : 0) * sp;
    z1.neck.rotation.x = Math.sin(t * .5) * .12 * sp;
    if (sp) { if (t > z1Next && z1Hold === 0) { z1Hold = t + 3.2; } if (z1Hold && t > z1Hold) { z1Hold = 0; z1Next = t + rr(6, 10); } }
    z1Spread += ((z1Hold ? 1 : 0) - z1Spread) * Math.min(1, dt * 2.2); z1.setWings(z1Spread);
    z2.head.rotation.y = Math.sin(t * .45 + 2) * .8 * sp;
    // zamuros planeando en círculos
    soar.forEach((s, i) => {
      const a = t * .16 * (sp || .0001) + i * 2.1, r = 9 + i * 3.5;
      s.root.position.set(-1 + Math.cos(a) * r, 24 + i * 2.2 + Math.sin(t * .4 + i) * .5, -9 + Math.sin(a) * r * .7);
      s.root.rotation.set(0, -a + Math.PI, 0); s.body.rotation.z = -.35; s.setWings(1);
    });

    // perro: mueve la cola y ladra en ráfagas
    dog.tailP.rotation.z = Math.sin(t * 14) * .5 * sp;
    if (sp) {
      barkT -= dt;
      if (barkT <= 0 && barkPhase < 0) { barkPhase = 0; barkCount = 2 + Math.floor(R() * 2); }
      if (barkPhase >= 0) {
        barkPhase += dt;
        const k = barkPhase / .32, i = Math.floor(k), f = k - i;
        if (i < barkCount) {
          const e = Math.sin(Math.PI * clamp(f * 1.4, 0, 1));
          dog.jaw.rotation.x = .6 * e; dog.headG.rotation.x = -.3 * e; dog.body.position.y = .04 * e;
          dog.legs[0].rotation.x = dog.legs[1].rotation.x = -.25 * e;
          if (f < dt / .32 + 1e-3 && opts.onBark) { dog.headG.getWorldPosition(headWorld); headWorld.project(camera); opts.onBark({ x: (headWorld.x * .5 + .5), y: (-headWorld.y * .5 + .5), visible: headWorld.z < 1 && Math.abs(headWorld.x) < 1.1 && Math.abs(headWorld.y) < 1.1 }); }
        } else { barkPhase = -1; barkT = rr(2.6, 4.6); dog.jaw.rotation.x = 0; dog.headG.rotation.x = 0; dog.body.position.y = 0; }
      }
    }

    // caimanera: la pelota pasa de un niño al otro
    for (let i = 0; i < 3; i++) { kp[i].copy(kidBase[i]); kp[i].x += Math.sin(t * .6 + i * 2) * .5 * sp; kp[i].z += Math.cos(t * .5 + i) * .3 * sp; }
    const PASS = 1.25, cyc = (t * sp) / PASS, idx = Math.floor(cyc) % 3, f = cyc - Math.floor(cyc);
    const from = kp[idx], to = kp[(idx + 1) % 3];
    ball.position.lerpVectors(from, to, f); ball.position.y = -.04 + Math.sin(Math.PI * f) * .7;
    ball.rotation.x += dt * 9 * sp;
    kids.forEach((k, i) => {
      k.root.position.copy(kp[i]);
      const dx = ball.position.x - kp[i].x, dz = ball.position.z - kp[i].z; k.root.rotation.y = Math.atan2(dx, dz);
      const isKicker = i === idx, isRecv = i === (idx + 1) % 3;
      const run = Math.sin(t * 9 + i) * .35 * sp;
      k.legs[0].rotation.x = run; k.legs[1].rotation.x = -run; k.arms[0].rotation.x = -run * .8; k.arms[1].rotation.x = run * .8;
      if (isKicker && f < .28) { const e = Math.sin(Math.PI * f / .28); k.legs[1].rotation.x = -1.1 * e + .5 * (1 - e); k.arms[0].rotation.x = .8 * e; }
      if (isRecv && f > .78) { const e = (f - .78) / .22; k.legs[0].rotation.x = -.5 * Math.sin(Math.PI * e); }
      k.hips.position.y = .6 + Math.abs(Math.sin(t * 9 + i)) * .03 * sp;
      k.arms[0].rotation.z = -.15; k.arms[1].rotation.z = .15;
    });

    // papagayo
    const kx = Math.sin(t * .35) * 1.4 * sp, ky = Math.sin(t * .6) * .9 * sp;
    kite.g.position.set(kiteHome.x + kx, kiteHome.y + ky, kiteHome.z);
    kite.g.lookAt(kiteKid.root.position.x, kite.g.position.y - 6, kiteKid.root.position.z); kite.g.rotateZ(Math.sin(t * 1.3) * .2 * sp);
    kiteKid.arms[1].rotation.x = -2.5 + Math.sin(t * 1.3) * .15 * sp; kiteKid.arms[1].rotation.z = .2;
    kiteKid.arms[0].rotation.x = -1.2; kiteKid.head.rotation.x = -.55;
    kiteKid.arms[1].children[kiteKid.arms[1].children.length - 1].getWorldPosition(hand); hand.y -= .12;
    kite.g.localToWorld(kiteAnchor.set(0, -.2, 0));
    ctrl.lerpVectors(hand, kiteAnchor, .5); ctrl.y -= 2.2;
    const sa = stringGeo.attributes.position;
    for (let i = 0; i < 40; i++) { const s = i / 39, a = (1 - s) * (1 - s), b = 2 * (1 - s) * s, c = s * s; sa.setXYZ(i, a * hand.x + b * ctrl.x + c * kiteAnchor.x, a * hand.y + b * ctrl.y + c * kiteAnchor.y, a * hand.z + b * ctrl.z + c * kiteAnchor.z); }
    sa.needsUpdate = true; stringGeo.computeBoundingSphere();
    // cola del papagayo
    const tl = kite.tailLine.geometry.attributes.position;
    for (let i = 0; i < 13; i++) { const yy = kite.bottom.y - i * .28, xx = Math.sin(t * 2.2 - i * .5) * .12 * i * .25 * sp + i * .05; tl.setXYZ(i, xx, yy, Math.sin(t * 1.7 - i * .4) * .06 * i * .2); if (i > 0) { const b = kite.bows[i - 1]; b.position.set(xx, yy, 0); b.rotation.z = Math.sin(t * 3 + i) * .4 * sp; } }
    tl.needsUpdate = true;
  }

  let running = true, rafId = 0, last = performance.now();
  function frame(now) {
    rafId = requestAnimationFrame(frame);
    if (!running) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    update(dt, clock.getElapsedTime());
    renderer.render(scene, camera);
  }
  update(0, 0); renderer.render(scene, camera);
  rafId = requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => { running = !document.hidden; last = performance.now(); });

  return {
    setProgress(p) { target = clamp(p, 0, STOPS.length - 1); },
    jump(p) { target = cur = clamp(p, 0, STOPS.length - 1); },
    stops: STOPS.length,
    renderOnce(t = 0) { update(0, t); renderer.render(scene, camera); },
    dispose() { cancelAnimationFrame(rafId); renderer.dispose(); },
  };
}
