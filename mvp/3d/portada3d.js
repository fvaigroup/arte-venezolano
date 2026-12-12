/*!
 * portada3d.js — Portada 3D: una platabanda de barrio caraqueño en tiempo real.
 * Seis gaveras guardan las obras del Drop; los zamuros se posan donde vas ganando; atrás, el barrio y el Ávila.
 * Todo es procedural: sin modelos, sin imágenes externas, sin addons. Requiere three.js r160 (núcleo, módulo ES).
 *
 *   import { createPortada } from './3d/portada3d.js';
 *   const pt = await createPortada(canvas, { lots, onSelect, onArtClick, onBackground });
 *   pt.setProgress(0..1) · pt.anchor(n) · pt.focus(n,{shiftX,shiftY}) · pt.flip('front'|'back') · pt.release()
 *   pt.zoomBy(f) · pt.setLeading([n..]) · pt.bidOn(n) · pt.setMood('tarde'|'noche') · pt.setSound(bool)
 *   pt.pause() · pt.resume() · pt.resize() · pt.dispose()
 *
 * El rancho por dentro (descenso): debajo de la platabanda hay cuatro pisos vistos en corte, como casa de muñecas
 * (pared de fondo, dos laterales, piso y techo; sin pared frontal). El corte pasa por z = 1,2.
 *   d = 0 azotea (la toma final de la portada, idéntica a antes) · 1 Piso 3 · 2 Piso 2 · 3 Piso 1 · 4 Planta baja
 *   Entre dos enteros la cámara se acerca al corte, cruza la losa nervada (pasa por el cuadro como una franja en corte y la luz baja un instante:
 *   concreto, anime y cabillas en corte) y se aleja hasta encuadrar el cuarto de abajo. setProgress(0..1) sigue
 *   mandando en la azotea; setDescenso manda debajo (llama setProgress(1) antes de bajar).
 *   pt.setDescenso(d)                      d continuo en [0, 4]; se suaviza solo (directo con prefers-reduced-motion)
 *   pt.setPisoContenido(piso, items)       piso: 1..4 o 'p3'|'p2'|'p1'|'pb'; items: [{ img, w?, h?, id?, marco? }]
 *       img: canvas, <img> (aunque no haya cargado) o URL; h en metros (por defecto 0,7; hojas 0,594); w sale de la
 *       proporción de la imagen. P3 cuelga una obra por artista; P2 alterna colgadas y recostadas en un tablón;
 *       P1 pega hojas con tirro (si no le pasas nada pone 4 pictogramas propios); PB pega afiches en la pared.
 *       También: createPortada(canvas, { …, pisos: { p3: [...], p2: [...], p1: [...], pb: [...] } }).
 *   opts.onPisoSelect(piso, id, i)         clic/toque en una obra colgada de un piso (piso 1..4); las hojas de P1 y
 *                                          los afiches de PB son decorado y no responden
 *   pt.anchorPiso(piso, i) → { x, y, visible }   borde inferior de la obra i en fracción de pantalla (para tickets HTML)
 *   pt.setEncuadre({ x, y })               corre el cuarto en pantalla (fracción del ancho/alto; + = derecha/arriba)
 *                                          para dejar sitio al texto HTML. Por defecto 0,0 en escritorio y y = 0,2 en
 *                                          celular vertical. null vuelve al valor por defecto.
 *   pt.pisosListos                         promesa: los pisos se arman en segundo plano después de la azotea
 */
import * as THREE from 'three';

/* ================================================================ utilidades */
const TAU = Math.PI * 2, DEG = Math.PI / 180;
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let R = mulberry32(1);
const semilla = s => { R = mulberry32(s); };
// corre fn con su propio azar sin tocar la secuencia global (los zamuros y la ropa siguen igual que sin los pisos)
const aislado = fn => { const prev = R; try { return fn(); } finally { R = prev; } };
const rr = (a, b) => a + (b - a) * R();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeIO = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const amort = (k, dt) => 1 - Math.exp(-k * dt);
function cvs(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; }
const pausa = () => new Promise(r => setTimeout(r, 0));

// ruido de valor (con período opcional para que la textura empate)
function h2(x, y, s) { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function vn(x, y, P, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  let x0 = xi, x1 = xi + 1, y0 = yi, y1 = yi + 1;
  if (P) { x0 = ((x0 % P) + P) % P; x1 = ((x1 % P) + P) % P; y0 = ((y0 % P) + P) % P; y1 = ((y1 % P) + P) % P; }
  const a = h2(x0, y0, s), b = h2(x1, y0, s), c = h2(x0, y1, s), d = h2(x1, y1, s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x, y, oct, P, s) { let v = 0, a = .5, f = 1, n = 0; for (let o = 0; o < oct; o++) { v += a * vn(x * f, y * f, P ? P * f : 0, s + o * 17); n += a; a *= .5; f *= 2; } return v / n; }
function campo(w, h, P, oct, s) { const F = new Float32Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) F[j * w + i] = fbm(i / w * P, j / h * P, oct, P, s); return { F, w, h }; }
function mues(c, u, v) {
  const W = c.w, H = c.h, x = (u - Math.floor(u)) * W - .5, y = (v - Math.floor(v)) * H - .5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const xa = (x0 + W) % W, xb = (x0 + 1 + W) % W, ya = (y0 + H) % H, yb = (y0 + 1 + H) % H, F = c.F;
  const a = F[ya * W + xa], b = F[ya * W + xb], d = F[yb * W + xa], e = F[yb * W + xb];
  return a + (b - a) * fx + (d - a) * fy + (a - b - d + e) * fx * fy;
}
function normalDe(H, w, h, k) {
  const [c, x] = cvs(w, h); const img = x.createImageData(w, h), o = img.data;
  for (let j = 0; j < h; j++) {
    const jm = ((j - 1 + h) % h) * w, j0 = j * w, jp = ((j + 1) % h) * w;
    for (let i = 0; i < w; i++) {
      const im = (i - 1 + w) % w, ip = (i + 1) % w;
      const dx = (H[jm + ip] + 2 * H[j0 + ip] + H[jp + ip]) - (H[jm + im] + 2 * H[j0 + im] + H[jp + im]);
      const dy = (H[jp + im] + 2 * H[jp + i] + H[jp + ip]) - (H[jm + im] + 2 * H[jm + i] + H[jm + ip]);
      const nx = -dx * k, ny = dy * k, l = 1 / Math.sqrt(nx * nx + ny * ny + 1), q = (j0 + i) * 4;
      o[q] = (nx * l * .5 + .5) * 255; o[q + 1] = (ny * l * .5 + .5) * 255; o[q + 2] = (l * .5 + .5) * 255; o[q + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0); return c;
}
function alturaDeCanvas(c, canal = 0) { const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data; const H = new Float32Array(c.width * c.height); for (let i = 0; i < H.length; i++) H[i] = d[i * 4 + canal] / 255; return H; }
function imgCanvas(w, h, data) { const [c, x] = cvs(w, h); x.putImageData(new ImageData(data, w, h), 0, 0); return c; }
let ANISO = 4;
function texDe(c, { srgb = true, rep = [1, 1], wrap = true } = {}) {
  const t = c instanceof THREE.Texture ? c : new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) { t.wrapS = t.wrapT = THREE.RepeatWrapping; } else { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; }
  t.repeat.set(rep[0], rep[1]); t.anisotropy = ANISO; t.needsUpdate = true; return t;
}

/* --------------------------------------------------------------- geometría */
function wbox(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1]); }
  return g;
}
function uvEsc(g, su, sv, ou = 0, ov = 0) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su + ou, uv.getY(i) * sv + ov); return g; }
function merge(geos, conColor = false) {
  let n = 0; const ps = geos.map(g => { const q = g.index ? g.toNonIndexed() : g; if (q !== g) g.dispose(); n += q.attributes.position.count; return q; });
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), C = conColor ? new Float32Array(n * 3).fill(1) : null; let o = 0;
  for (const q of ps) {
    const c = q.attributes.position.count;
    P.set(q.attributes.position.array, o * 3);
    if (q.attributes.normal) N.set(q.attributes.normal.array, o * 3);
    if (q.attributes.uv) U.set(q.attributes.uv.array, o * 2);
    if (C && q.attributes.color) C.set(q.attributes.color.array, o * 3);
    o += c; q.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  if (C) g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.computeBoundingSphere(); return g;
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
function colocar(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  _m4.compose(_v1.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), typeof s === 'number' ? _v2.set(s, s, s) : _v2.set(s[0], s[1], s[2]));
  g.applyMatrix4(_m4); return g;
}
function pintarColor(g, fn) { const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = fn(p.getX(i), p.getY(i), p.getZ(i), i); c[i * 3] = k[0]; c[i * 3 + 1] = k[1]; c[i * 3 + 2] = k[2]; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }
// tubo de radio variable a lo largo de una curva
function tubo(curve, seg, rad, rfn) {
  const fr = curve.computeFrenetFrames(seg, false), P = [], N = [], U = [], I = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, p = curve.getPointAt(t), r = rfn(t);
    for (let j = 0; j <= rad; j++) {
      const a = j / rad * TAU, cx = Math.cos(a), sy = Math.sin(a);
      const nx = cx * fr.normals[i].x + sy * fr.binormals[i].x, ny = cx * fr.normals[i].y + sy * fr.binormals[i].y, nz = cx * fr.normals[i].z + sy * fr.binormals[i].z;
      P.push(p.x + r * nx, p.y + r * ny, p.z + r * nz); N.push(nx, ny, nz); U.push(t, j / rad);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) { const a = i * (rad + 1) + j, b = a + rad + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
  g.computeVertexNormals(); return g;
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z), V2 = (x, y) => new THREE.Vector2(x, y);
function rectRedondo(w, h, r) { const s = new THREE.Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; }
function rectRedondoPath(w, h, r) { const s = new THREE.Path(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.quadraticCurveTo(x, y, x, y + r); s.lineTo(x, y + h - r); s.quadraticCurveTo(x, y + h, x + r, y + h); s.lineTo(x + w - r, y + h); s.quadraticCurveTo(x + w, y + h, x + w, y + h - r); s.lineTo(x + w, y + r); s.quadraticCurveTo(x + w, y, x + w - r, y); s.lineTo(x + r, y); return s; }

/* ================================================================= texturas */
// Bloque rojo de arcilla sin frisar: 1024 px = 1,2 m × 1,2 m (6 hiladas de 20 cm, 4 bloques de 30 cm)
function texBloque() {
  const W = 1024, H = 1024, BW = 256, CH = H / 6;
  const nA = campo(64, 64, 8, 4, 101), nB = campo(256, 256, 64, 2, 102), nC = campo(128, 128, 16, 3, 103), nD = campo(64, 64, 4, 4, 104);
  const blk = []; for (let k = 0; k < 24; k++) blk.push({ t: rr(-1, 1), q: R() < .17, w: R() < .12, g: rr(.7, 1.3) });
  const A = new Uint8ClampedArray(W * H * 4), Ro = new Uint8ClampedArray(W * H * 4), Hh = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    const r = Math.floor(j / CH), yy = j - r * CH, off = (r % 2) * BW / 2;
    for (let i = 0; i < W; i++) {
      const u = i / W, v = j / H, X = (i + off) % W, c = Math.floor(X / BW), xx = X - c * BW, b = blk[r * 4 + c];
      const jit = (mues(nC, u * 2, v * 2) - .5) * 8, sq = mues(nA, u, v), fine = mues(nB, u, v), gr = R();
      const dx = Math.min(xx, BW - xx), dy = Math.min(yy, CH - yy);
      const jn = 6 + jit, jv = 5 + jit * .6, over = sq > .55 ? (sq - .55) * 46 : 0;
      let cr, cg, cb, h, ro; const k = (j * W + i) * 4;
      if (dy < jn || dx < jv) {
        const g = 126 + fine * 44 + (gr - .5) * 24; cr = g + 5; cg = g + 1; cb = g - 8; h = .34 + fine * .16 + (gr - .5) * .05; ro = .96;
        if (dy < jn && over > 0) { h += .3 * Math.min(1, over / 8); cr += 10; cg += 10; cb += 10; }
      } else if (dy < jn + over) {
        const g = 138 + fine * 40 + (gr - .5) * 26; cr = g + 6; cg = g + 2; cb = g - 6; h = .66 + (1 - (dy - jn) / Math.max(1, over)) * .12 + fine * .06; ro = .94;
      } else {
        const e = Math.min(dx - jv, dy - jn - over), bev = sstep(0, 6, e);
        const groove = Math.pow(.5 + .5 * Math.cos((yy / CH) * TAU * 8), 10);
        const mot = mues(nC, u * 3 + c * .37, v * 3);
        let br = 148, bg = 72, bb = 54; if (b.q) { br = 112; bg = 52; bb = 40; } if (b.w) { br = 168; bg = 96; bb = 70; }
        const t = 1 + b.t * .07, m = .86 + mot * .28;
        cr = br * t * m + (gr - .5) * 18; cg = bg * t * m + (gr - .5) * 12; cb = bb * t * m + (gr - .5) * 10;
        const gd = 1 - .14 * groove; cr *= gd; cg *= gd; cb *= gd;
        h = .5 + .12 * bev - .045 * groove + (fine - .5) * .06 + (gr - .5) * .02; ro = .76 + fine * .16;
        const chp = mues(nB, u * 2.3, v * 2.3);
        if (e < 9 && chp > .68) { h -= .12 * (1 - e / 9); cr *= 1.1; cg *= 1.18; cb *= 1.2; }
        const sp = mues(nD, u, v) * .65 + mues(nA, u * 3, v * 3) * .35;
        if (sp > .6) { const a = Math.min(.75, (sp - .6) * 6), g = 150 + fine * 30; cr = lerp(cr, g + 4, a); cg = lerp(cg, g, a); cb = lerp(cb, g - 6, a); h += .03 * a; ro = lerp(ro, .93, a); }
        // hollín y polvo: más oscuro abajo del bloque
        const sucio = (yy / CH) * .08 * b.g; cr *= 1 - sucio; cg *= 1 - sucio; cb *= 1 - sucio;
      }
      A[k] = cr; A[k + 1] = cg; A[k + 2] = cb; A[k + 3] = 255;
      const rv = ro * 255; Ro[k] = rv; Ro[k + 1] = rv; Ro[k + 2] = rv; Ro[k + 3] = 255; Hh[j * W + i] = h;
    }
  }
  return { map: imgCanvas(W, H, A), rough: imgCanvas(W, H, Ro), normal: normalDe(Hh, W, H, 2.4) };
}
// Tope del muro: los bloques vistos desde arriba con sus huecos. 1024×128 = 1,2 m × 0,15 m
function texBloqueTope() {
  const W = 1024, H = 128, BW = 256;
  const n = campo(128, 128, 8, 3, 111), nB = campo(128, 128, 32, 2, 112);
  const A = new Uint8ClampedArray(W * H * 4), Ro = new Uint8ClampedArray(W * H * 4), Hh = new Float32Array(W * H);
  const celdas = [[20, 82], [97, 159], [174, 236]], filas = [[15, 57], [71, 113]];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const c = Math.floor(i / BW), xx = i - c * BW, u = i / W, v = j / H * .125, k = (j * W + i) * 4, gr = R();
    const cap = mues(n, u * 2, v * 2), fine = mues(nB, u, v);
    let cr = 158, cg = 68, cb = 46, h = .6, ro = .85;
    const m = .85 + fine * .3; cr *= m; cg *= m; cb *= m; cr += (gr - .5) * 16; cg += (gr - .5) * 10; cb += (gr - .5) * 8;
    if (xx < 6 || xx > BW - 6) { const g = 135 + fine * 40; cr = g + 4; cg = g; cb = g - 6; h = .5; ro = .95; }
    else {
      let hueco = 0, borde = 99;
      for (const [a, b] of celdas) for (const [p, q] of filas) if (xx >= a && xx <= b && j >= p && j <= q) { hueco = 1; borde = Math.min(xx - a, b - xx, j - p, q - j); }
      if (hueco) { const d = Math.min(1, borde / 14); cr = lerp(95, 26, d); cg = lerp(40, 12, d); cb = lerp(28, 9, d); h = .6 - .6 * Math.min(1, borde / 4); ro = .95; }
    }
    if (cap > .57) { const a = Math.min(1, (cap - .57) * 9), g = 140 + fine * 36 + (gr - .5) * 20; cr = lerp(cr, g + 5, a); cg = lerp(cg, g, a); cb = lerp(cb, g - 7, a); h = lerp(h, .7 + fine * .1, a); ro = lerp(ro, .95, a); }
    A[k] = cr; A[k + 1] = cg; A[k + 2] = cb; A[k + 3] = 255; const rv = ro * 255; Ro[k] = rv; Ro[k + 1] = rv; Ro[k + 2] = rv; Ro[k + 3] = 255; Hh[j * W + i] = h;
  }
  return { map: imgCanvas(W, H, A), rough: imgCanvas(W, H, Ro), normal: normalDe(Hh, W, H, 2.2) };
}
// Losa de concreto vaciado: manchas de agua empozada, grietas, remiendos, impermeabilizante gastado
function texLosa(W) {
  const nA = campo(128, 128, 5, 5, 201), nB = campo(512, 512, 96, 2, 202), nC = campo(256, 256, 20, 3, 203), nD = campo(128, 128, 10, 3, 204);
  const A = new Uint8ClampedArray(W * W * 4), Ro = new Uint8ClampedArray(W * W * 4), Hc = new Uint8ClampedArray(W * W * 4);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / W, big = mues(nA, u, v), mid = mues(nC, u, v), fine = mues(nB, u, v), gr = R(), k = (j * W + i) * 4;
    let g = 120 + (big - .5) * 58 + (mid - .5) * 30 + (fine - .5) * 22 + (gr - .5) * 20; const pb = gr > .985 ? 1 : 0; if (pb) g += 24;
    const moho = mues(nD, u, v), hum = moho > .58 ? (moho - .58) * 1.6 : 0;
    A[k] = (g + 3) * (1 - hum); A[k + 1] = (g + 1) * (1 - hum * .9); A[k + 2] = (g - 5) * (1 - hum * .8); A[k + 3] = 255;
    const hh = 128 + (fine - .5) * 70 + (gr - .5) * 36 + (mid - .5) * 30 + pb * 50; Hc[k] = Hc[k + 1] = Hc[k + 2] = hh; Hc[k + 3] = 255;
    const rv = 228 + gr * 22 - hum * 90; Ro[k] = Ro[k + 1] = Ro[k + 2] = rv; Ro[k + 3] = 255;
  }
  const ca = imgCanvas(W, W, A), cr = imgCanvas(W, W, Ro), ch = imgCanvas(W, W, Hc);
  const xa = ca.getContext('2d'), xr = cr.getContext('2d'), xh = ch.getContext('2d'), s = W / 2048;
  const mancha = (cx, cy, rad) => { const p = new Path2D(), n = 28, f = rr(0, 9); for (let q = 0; q <= n; q++) { const a = q / n * TAU, r = rad * (1 + .28 * Math.sin(a * 3 + f) + .14 * Math.sin(a * 7 + f * 2) + rr(-.05, .05)); q ? p.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * .8) : p.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * .8); } p.closePath(); return p; };
  // charcos secos
  for (let q = 0; q < 11; q++) {
    const cx = rr(0, W), cy = rr(0, W), rad = rr(70, 300) * s, p = mancha(cx, cy, rad);
    const g = xa.createRadialGradient(cx, cy, 0, cx, cy, rad * 1.2); g.addColorStop(0, 'rgba(38,36,32,.30)'); g.addColorStop(.8, 'rgba(38,36,32,.16)'); g.addColorStop(1, 'rgba(38,36,32,.04)');
    xa.fillStyle = g; xa.fill(p); xa.strokeStyle = 'rgba(30,28,24,.38)'; xa.lineWidth = rr(2, 5) * s; xa.stroke(p);
    const p2 = mancha(cx + rr(-20, 20), cy + rr(-20, 20), rad * .6); xa.strokeStyle = 'rgba(30,28,24,.2)'; xa.lineWidth = 2 * s; xa.stroke(p2);
    xr.fillStyle = 'rgba(150,150,150,.55)'; xr.fill(p);
  }
  // remiendos de cemento nuevo
  for (let q = 0; q < 6; q++) {
    const cx = rr(0, W), cy = rr(0, W), w = rr(90, 300) * s, h = rr(60, 200) * s, a = rr(-.3, .3);
    for (const [x, col, lw] of [[xa, 'rgba(176,171,160,.55)', 'rgba(60,58,52,.5)'], [xr, 'rgba(175,175,175,.7)', null], [xh, 'rgba(165,165,165,.6)', 'rgba(0,0,0,.8)']]) {
      x.save(); x.translate(cx, cy); x.rotate(a); x.fillStyle = col; x.beginPath(); x.moveTo(-w / 2, -h / 2); x.lineTo(w / 2 + rr(-10, 10), -h / 2 + rr(-8, 8)); x.lineTo(w / 2, h / 2); x.lineTo(-w / 2 + rr(-10, 10), h / 2); x.closePath(); x.fill(); if (lw) { x.strokeStyle = lw; x.lineWidth = 2 * s; x.stroke(); } x.restore();
    }
  }
  // impermeabilizante rojo gastado
  for (let q = 0; q < 2; q++) {
    const [t, tx] = cvs(W, W), cx = rr(.2, .8) * W, cy = rr(.3, .9) * W; tx.fillStyle = 'rgb(146,66,46)'; tx.fill(mancha(cx, cy, rr(260, 460) * s));
    tx.globalCompositeOperation = 'destination-out'; for (let z = 0; z < 2600; z++) { tx.beginPath(); tx.arc(rr(0, W), rr(0, W), rr(2, 26) * s, 0, TAU); tx.fill(); }
    xa.globalAlpha = .17; xa.drawImage(t, 0, 0); xa.globalAlpha = 1; xr.globalAlpha = .5; xr.filter = 'grayscale(1) brightness(1.1)'; xr.drawImage(t, 0, 0); xr.filter = 'none'; xr.globalAlpha = 1;
  }
  // grietas
  const grieta = (x, y, len, ang, w) => {
    const pts = [[x, y]]; for (let d = 0; d < len; d += 5 * s) { ang += rr(-.38, .38); x += Math.cos(ang) * 5 * s; y += Math.sin(ang) * 5 * s; pts.push([x, y]); if (R() < .025 && w > .8) grieta(x, y, len * .4, ang + (R() < .5 ? -1 : 1) * rr(.5, 1.1), w * .6); }
    for (const [cx, col, lw] of [[xa, 'rgba(30,28,25,.5)', w], [xh, 'rgba(0,0,0,.8)', w + 1], [xr, 'rgba(255,255,255,1)', w]]) { cx.strokeStyle = col; cx.lineWidth = lw * s; cx.lineJoin = 'round'; cx.beginPath(); pts.forEach((p, i) => i ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1])); cx.stroke(); }
  };
  for (let q = 0; q < 9; q++) grieta(rr(0, W), rr(0, W), rr(150, 600) * s, rr(0, TAU), rr(.8, 1.7));
  // tierra y moho en los bordes
  for (const [x0, y0, x1, y1] of [[0, 0, 0, 160], [0, W, 0, W - 160], [0, 0, 160, 0], [W, 0, W - 160, 0]]) { const g = xa.createLinearGradient(x0 * s / s, y0, x1 * s / s, y1); g.addColorStop(0, 'rgba(52,46,36,.5)'); g.addColorStop(1, 'rgba(52,46,36,0)'); xa.fillStyle = g; xa.fillRect(0, 0, W, W); }
  for (let q = 0; q < 700; q++) { const e = R() < .5, x = e ? rr(0, W) : (R() < .5 ? rr(0, 90) : W - rr(0, 90)) * 1, y = e ? (R() < .5 ? rr(0, 90 * s) : W - rr(0, 90 * s)) : rr(0, W); xa.fillStyle = `rgba(${R() < .5 ? '18,20,16' : '70,58,40'},${rr(.08, .3)})`; xa.beginPath(); xa.arc(x, y, rr(2, 14) * s, 0, TAU); xa.fill(); }
  // hojitas secas
  for (let q = 0; q < 60; q++) { const x = rr(0, W), y = rr(0, W); xa.save(); xa.translate(x, y); xa.rotate(rr(0, TAU)); xa.fillStyle = `rgba(${rr(90, 130) | 0},${rr(60, 85) | 0},${rr(30, 45) | 0},.85)`; xa.beginPath(); xa.ellipse(0, 0, 7 * s, 3 * s, 0, 0, TAU); xa.fill(); xa.restore(); }
  return { map: ca, rough: cr, normal: normalDe(alturaDeCanvas(ch), W, W, 1.7) };
}
function texConcreto(seed0 = 301) {
  const W = 512, nA = campo(128, 128, 6, 4, seed0), nB = campo(256, 256, 48, 2, seed0 + 1);
  const A = new Uint8ClampedArray(W * W * 4), Ro = new Uint8ClampedArray(W * W * 4), Hh = new Float32Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / W, big = mues(nA, u, v), fine = mues(nB, u, v), gr = R(), k = (j * W + i) * 4;
    let g = 132 + (big - .5) * 44 + (fine - .5) * 30 + (gr - .5) * 22, h = .5 + (fine - .5) * .3 + (gr - .5) * .15;
    if (gr > .991) { g -= 45; h -= .45; }
    const tabla = Math.pow(Math.abs(Math.sin(v * Math.PI * 4 + big * .4)), 40); g -= tabla * 14; h -= tabla * .06;
    A[k] = g + 2; A[k + 1] = g; A[k + 2] = g - 4; A[k + 3] = 255; const rv = 230 + gr * 25; Ro[k] = Ro[k + 1] = Ro[k + 2] = rv; Ro[k + 3] = 255; Hh[j * W + i] = h;
  }
  return { map: imgCanvas(W, W, A), rough: imgCanvas(W, W, Ro), normal: normalDe(Hh, W, W, 1.4) };
}
function texMadera() {
  const W = 512, H = 128, n = campo(64, 64, 4, 4, 401), nB = campo(256, 256, 64, 2, 402);
  const A = new Uint8ClampedArray(W * H * 4), Hh = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / H, k = (j * W + i) * 4, w = mues(n, u * .5, v * 2), f = mues(nB, u, v * .25);
    const veta = .5 + .5 * Math.sin((v * 9 + w * 5 + f * .6) * TAU), gr = R();
    let g = 108 + veta * 30 + (f - .5) * 30 + (gr - .5) * 14;
    A[k] = g * 1.02; A[k + 1] = g * .9; A[k + 2] = g * .76; A[k + 3] = 255; Hh[j * W + i] = .5 + veta * .15 + (gr - .5) * .05;
  }
  const c = imgCanvas(W, H, A), x = c.getContext('2d');
  for (let q = 0; q < 14; q++) { x.fillStyle = `rgba(${R() < .5 ? '235,232,225' : '60,55,48'},${rr(.15, .5)})`; x.beginPath(); x.arc(rr(0, W), rr(0, H), rr(1, 5), 0, TAU); x.fill(); }
  return { map: c, normal: normalDe(Hh, W, H, 2) };
}
// Cabilla: estrías transversales y óxido. u a lo largo (15 cm por mosaico), v alrededor
function texOxido() {
  const W = 256, H = 64, n = campo(64, 64, 8, 3, 501);
  const A = new Uint8ClampedArray(W * H * 4), Hh = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / H, k = (j * W + i) * 4, nn = mues(n, u, v), gr = R();
    const costilla = Math.pow(.5 + .5 * Math.cos(TAU * (u * 18 + v * .5)), 6) * (Math.abs(v - .5) > .08 && Math.abs(v - .0) > .06 && Math.abs(v - 1) > .06 ? 1 : 0);
    const long = Math.exp(-Math.pow((v - .5) / .03, 2)) + Math.exp(-Math.pow(Math.min(v, 1 - v) / .03, 2));
    const t = nn; let r = lerp(70, 150, t) + (gr - .5) * 30, g = lerp(38, 72, t) + (gr - .5) * 16, b = lerp(26, 34, t);
    if (gr > .97) { r *= .6; g *= .6; b *= .6; }
    A[k] = r; A[k + 1] = g; A[k + 2] = b; A[k + 3] = 255; Hh[j * W + i] = .4 + costilla * .4 + long * .3 + (gr - .5) * .1;
  }
  return { map: imgCanvas(W, H, A), normal: normalDe(Hh, W, H, 2.5) };
}
// Tinaco: plástico negro con polvo arriba y chorreados. u alrededor, v a lo alto
function texTinaco() {
  const W = 256, H = 512, n = campo(64, 128, 8, 4, 601), nB = campo(128, 128, 32, 2, 602);
  const A = new Uint8ClampedArray(W * H * 4), Ro = new Uint8ClampedArray(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = 1 - j / H, k = (j * W + i) * 4, nn = mues(n, u, v), f = mues(nB, u * 2, v * 4), gr = R();
    const chorreo = Math.pow(mues(n, u * 3, .1), 3) * sstep(.3, .9, v) * 1.6;
    const polvo = clamp(sstep(.8, .95, v) * (.5 + nn) + chorreo * .5 + sstep(.12, 0, v) * .6 * nn, 0, 1);
    let g = 18 + (f - .5) * 8 + (gr - .5) * 5;
    A[k] = lerp(g, 104 + nn * 20, polvo * .75); A[k + 1] = lerp(g, 94 + nn * 18, polvo * .75); A[k + 2] = lerp(g, 82 + nn * 14, polvo * .75); A[k + 3] = 255;
    const rv = lerp(120, 240, polvo) + (gr - .5) * 20; Ro[k] = Ro[k + 1] = Ro[k + 2] = rv; Ro[k + 3] = 255;
  }
  return { map: imgCanvas(W, H, A), rough: imgCanvas(W, H, Ro) };
}
// Plástico de gavera: rayones, rozaduras, mugre. Blanco para multiplicar por el color del lote. 512 px = 25 cm
function texPlastico() {
  const W = 512, n = campo(128, 128, 8, 4, 701), nB = campo(128, 128, 32, 2, 702);
  const A = new Uint8ClampedArray(W * W * 4), Ro = new Uint8ClampedArray(W * W * 4), Hc = new Uint8ClampedArray(W * W * 4);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / W, k = (j * W + i) * 4, nn = mues(n, u, v), f = mues(nB, u, v), gr = R();
    const mugre = nn > .6 ? Math.min(1, (nn - .6) * 4) : 0;
    let g = 200 + (f - .5) * 22 + (gr - .5) * 8; g = lerp(g, 105, mugre * .75);
    A[k] = g; A[k + 1] = g; A[k + 2] = g; A[k + 3] = 255; const rv = lerp(105, 225, mugre) + (gr - .5) * 10; Ro[k] = Ro[k + 1] = Ro[k + 2] = rv; Ro[k + 3] = 255;
    Hc[k] = Hc[k + 1] = Hc[k + 2] = 128 + (f - .5) * 10; Hc[k + 3] = 255;
  }
  const ca = imgCanvas(W, W, A), cr = imgCanvas(W, W, Ro), ch = imgCanvas(W, W, Hc), xa = ca.getContext('2d'), xr = cr.getContext('2d'), xh = ch.getContext('2d');
  for (let q = 0; q < 420; q++) {
    const x = rr(0, W), y = rr(0, W), a = rr(0, TAU), l = rr(6, 60), w = rr(.6, 1.6);
    const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l;
    for (const [c, col] of [[xa, `rgba(255,255,255,${rr(.25, .6)})`], [xr, 'rgba(200,200,200,.8)'], [xh, 'rgba(0,0,0,.6)']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke(); }
  }
  for (let q = 0; q < 50; q++) { const x = rr(0, W), y = rr(0, W); const g = xa.createRadialGradient(x, y, 0, x, y, rr(10, 40)); g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(1, 'rgba(255,255,255,0)'); xa.fillStyle = g; xa.fillRect(0, 0, W, W); }
  return { map: ca, rough: cr, normal: normalDe(alturaDeCanvas(ch), W, W, 1.2) };
}
// Atlas de plumas de zamuro (Coragyps atratus). 4×2 celdas de 256×512. raíz abajo, punta arriba.
// 0,1 primarias (base blanquecina, puntas en "dedos") · 2 secundaria · 3 cobertera · 4 timonera · 5 contorno · 6 collar · 7 cobertera menor
function texPlumas() {
  const W = 1024, H = 1024, CW = 256, CHh = 512;
  const [ca, xa] = cvs(W, H), [ch, xh] = cvs(W, H); xh.fillStyle = '#000'; xh.fillRect(0, 0, W, H);
  const tipos = [
    { wo: t => t < .5 ? .22 * (1 - .2 * t) : .2 * Math.max(.4, 1 - (t - .5) * 1.5), wi: t => t < .58 ? .5 * (1 - .18 * t) : .45 * Math.max(.42, 1 - (t - .58) * 1.6), tip: .92, curva: .05, blanca: true },
    { wo: t => t < .45 ? .24 * (1 - .2 * t) : .22 * Math.max(.4, 1 - (t - .45) * 1.4), wi: t => t < .52 ? .52 * (1 - .2 * t) : .47 * Math.max(.42, 1 - (t - .52) * 1.5), tip: .9, curva: .07, blanca: true },
    { wo: t => .3, wi: t => .56, tip: .86, curva: .03 },
    { wo: t => .46 * Math.pow(Math.sin(Math.PI * (.12 + .5 * t)), .5), wi: t => .52 * Math.pow(Math.sin(Math.PI * (.12 + .5 * t)), .5), tip: .72, curva: .02 },
    { wo: t => .4, wi: t => .48, tip: .94, curva: .01 },
    { wo: t => .7 * Math.pow(Math.sin(Math.PI * (.1 + .45 * t)), .6), wi: t => .7 * Math.pow(Math.sin(Math.PI * (.1 + .45 * t)), .6), tip: .62, curva: 0, suave: true },
    { wo: t => .34 * Math.pow(Math.sin(Math.PI * (.05 + .5 * t)), .8), wi: t => .34 * Math.pow(Math.sin(Math.PI * (.05 + .5 * t)), .8), tip: .55, curva: 0, suave: true },
    { wo: t => .6 * Math.pow(Math.sin(Math.PI * (.15 + .5 * t)), .5), wi: t => .6 * Math.pow(Math.sin(Math.PI * (.15 + .5 * t)), .5), tip: .65, curva: 0 },
  ];
  tipos.forEach((T, idx) => {
    const cx0 = (idx % 4) * CW, cy0 = Math.floor(idx / 4) * CHh, L = CHh * .95, yb = cy0 + CHh * .975, x0 = cx0 + CW / 2, hw = CW / 2 * .96;
    const Y = t => yb - t * L, XR = t => x0 + T.curva * CW * t * t;
    const ancho = (f, t) => { let w = f(t); if (t > T.tip) w *= Math.sqrt(Math.max(0, 1 - Math.pow((t - T.tip) / (1 - T.tip), 2))); if (t < .04) w *= t / .04; return w * hw; };
    const path = new Path2D(); const n = 90;
    for (let q = 0; q <= n; q++) { const t = q / n; const x = XR(t) - ancho(T.wo, t), y = Y(t); q ? path.lineTo(x, y) : path.moveTo(x, y); }
    for (let q = n; q >= 0; q--) { const t = q / n; path.lineTo(XR(t) + ancho(T.wi, t), Y(t)); }
    path.closePath();
    xa.save(); xa.clip(path);
    const g = xa.createLinearGradient(0, yb, 0, yb - L);
    if (T.blanca) { g.addColorStop(0, '#b3aea4'); g.addColorStop(.3, '#a7a197'); g.addColorStop(.48, '#4a4642'); g.addColorStop(.62, '#181614'); g.addColorStop(1, '#121110'); }
    else if (T.suave) { g.addColorStop(0, '#3b3835'); g.addColorStop(.3, '#1a1817'); g.addColorStop(1, '#141312'); }
    else { g.addColorStop(0, '#2a2725'); g.addColorStop(.15, '#171514'); g.addColorStop(1, '#131211'); }
    xa.fillStyle = g; xa.fillRect(cx0, cy0, CW, CHh);
    // barbas
    for (let t = .02; t < 1; t += .0045) {
      const xr = XR(t), y = Y(t), lado = R() < .5 ? -1 : 1, wv = ancho(lado < 0 ? T.wo : T.wi, t), dy = wv * .55;
      xa.strokeStyle = R() < .5 ? `rgba(70,64,60,${rr(.06, .2)})` : `rgba(0,0,0,${rr(.15, .35)})`; xa.lineWidth = rr(.6, 1.4);
      xa.beginPath(); xa.moveTo(xr, y); xa.quadraticCurveTo(xr + lado * wv * .5, y - dy * .3, xr + lado * wv * 1.05, y - dy); xa.stroke();
      xh.strokeStyle = `rgba(255,255,255,${rr(.08, .2)})`; xh.lineWidth = 1; xh.beginPath(); xh.moveTo(xr, y); xh.lineTo(xr + lado * wv, y - dy); xh.stroke();
    }
    // brillo azulado/verdoso muy sutil de la pluma negra
    const sh = xa.createLinearGradient(cx0, 0, cx0 + CW, 0); sh.addColorStop(0, 'rgba(60,70,80,0)'); sh.addColorStop(.5, 'rgba(70,75,90,.10)'); sh.addColorStop(1, 'rgba(60,70,80,0)'); xa.fillStyle = sh; xa.fillRect(cx0, cy0, CW, CHh);
    // plumón en la base
    for (let q = 0; q < 160; q++) { const t = rr(0, .12), x = XR(t) + rr(-1, 1) * ancho(T.wi, t), y = Y(t); xa.strokeStyle = `rgba(110,104,98,${rr(.2, .5)})`; xa.lineWidth = .8; xa.beginPath(); xa.moveTo(x, y); xa.lineTo(x + rr(-8, 8), y + rr(-10, 4)); xa.stroke(); }
    xa.restore();
    xh.save(); xh.clip(path); xh.fillStyle = 'rgba(120,120,120,.85)'; xh.fill(path); xh.restore();
    // raquis
    xa.strokeStyle = T.blanca ? '#bdb6aa' : '#3d3936'; xh.strokeStyle = '#fff';
    for (const [c, k] of [[xa, 1], [xh, 1.6]]) { c.lineCap = 'round'; for (let q = 0; q < 24; q++) { const t0 = q / 24, t1 = (q + 1) / 24; c.lineWidth = (3.2 * (1 - t0) + .8) * k; if (T.blanca && c === xa) c.strokeStyle = t0 < .5 ? '#cfc8bb' : '#2e2a27'; c.beginPath(); c.moveTo(XR(t0), Y(t0)); c.lineTo(XR(t1), Y(t1)); c.stroke(); } }
    // hendiduras en el vano (pluma gastada)
    xa.save(); xa.globalCompositeOperation = 'destination-out';
    for (let q = 0; q < (T.suave ? 10 : 5); q++) { const t = rr(.25, .9), lado = R() < .5 ? -1 : 1, wv = ancho(lado < 0 ? T.wo : T.wi, t); const xr = XR(t) + lado * wv * rr(.25, .5); xa.lineWidth = rr(1.5, 3.5); xa.beginPath(); xa.moveTo(xr, Y(t)); xa.lineTo(XR(t) + lado * wv * 1.2, Y(t) - wv * .7); xa.stroke(); }
    xa.restore();
  });
  return { map: ca, normal: normalDe(alturaDeCanvas(ch), W, H, 1.6) };
}
// Piel desnuda y arrugada de cabeza y cuello, gris oscuro
function texPiel() {
  const W = 256, nA = campo(64, 64, 4, 3, 801), nB = campo(64, 64, 16, 2, 802);
  const A = new Uint8ClampedArray(W * W * 4), Hh = new Float32Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / W, k = (j * W + i) * 4, n = mues(nA, u, v), f = mues(nB, u, v), gr = R();
    const w1 = Math.sin((u * 26 + n * 5 + f * 1.5) * TAU), crease = Math.pow(1 - Math.abs(w1), 6);
    const w2 = Math.sin((u * 70 + n * 11 + v * 4) * TAU), fino = Math.pow(1 - Math.abs(w2), 8);
    const pap = gr > .965 ? 1 : 0;
    let g = 62 + (n - .5) * 26 - crease * 26 - fino * 8 + pap * 10 + (gr - .5) * 6;
    A[k] = g * 1.02; A[k + 1] = g * .98; A[k + 2] = g * .98; A[k + 3] = 255;
    Hh[j * W + i] = .5 - crease * .32 - fino * .1 + pap * .12 + (gr - .5) * .03;
  }
  return { map: imgCanvas(W, W, A), normal: normalDe(Hh, W, W, 3) };
}
function texRopa(tipo) {
  const [c, x] = cvs(256, 320), nA = campo(64, 64, 8, 3, 900 + tipo.length);
  const tela = (r, g, b, var_ = 14) => { const d = x.getImageData(0, 0, 256, 320), o = d.data; for (let j = 0; j < 320; j++) for (let i = 0; i < 256; i++) { const k = (j * 256 + i) * 4; if (!o[k + 3]) continue; const n = mues(nA, i / 256, j / 320), gr = R(), tr = ((i + j) % 3 === 0 ? -5 : 0); o[k] = clamp(r + (n - .5) * var_ * 2 + (gr - .5) * 8 + tr, 0, 255); o[k + 1] = clamp(g + (n - .5) * var_ * 2 + (gr - .5) * 8 + tr, 0, 255); o[k + 2] = clamp(b + (n - .5) * var_ * 2 + (gr - .5) * 8 + tr, 0, 255); } x.putImageData(d, 0, 0); };
  x.fillStyle = '#fff';
  if (tipo === 'franela') { // colgada al revés por el ruedo, como se tiende aquí
    x.beginPath(); x.moveTo(40, 0); x.lineTo(216, 0); x.lineTo(214, 205); x.lineTo(256, 228); x.lineTo(240, 292); x.lineTo(196, 268); x.lineTo(160, 300); x.quadraticCurveTo(128, 270, 96, 300); x.lineTo(60, 268); x.lineTo(16, 292); x.lineTo(0, 228); x.lineTo(42, 205); x.closePath(); x.fill();
    tela(168, 52, 48); x.strokeStyle = 'rgba(0,0,0,.12)'; x.lineWidth = 2; x.beginPath(); x.moveTo(40, 8); x.lineTo(216, 8); x.stroke();
    return { c, w: .56, h: .7 };
  }
  if (tipo === 'jean') {
    x.beginPath(); x.moveTo(30, 0); x.lineTo(226, 0); x.lineTo(236, 320); x.lineTo(140, 320); x.lineTo(128, 112); x.lineTo(116, 320); x.lineTo(20, 320); x.closePath(); x.fill();
    tela(58, 78, 112, 18); x.strokeStyle = 'rgba(255,255,255,.08)'; x.lineWidth = 1; for (let q = -320; q < 256; q += 4) { x.beginPath(); x.moveTo(q, 0); x.lineTo(q + 320, 320); x.stroke(); }
    x.strokeStyle = 'rgba(200,150,80,.45)'; x.lineWidth = 2; x.beginPath(); x.moveTo(30, 16); x.lineTo(226, 16); x.moveTo(128, 18); x.lineTo(128, 112); x.stroke();
    x.fillStyle = 'rgba(255,255,255,.07)'; x.fillRect(20, 300, 96, 20); x.fillRect(140, 300, 96, 20);
    return { c, w: .5, h: .98 };
  }
  if (tipo === 'toalla') {
    x.fillRect(0, 0, 256, 300); tela(226, 196, 70, 10);
    const cols = ['rgba(40,90,150,.8)', 'rgba(250,250,240,.8)', 'rgba(200,60,50,.7)']; cols.forEach((cc, q) => { x.fillStyle = cc; x.fillRect(0, 50 + q * 22, 256, 14); x.fillRect(0, 210 + q * 22, 256, 14); });
    x.strokeStyle = 'rgba(226,196,70,1)'; for (let q = 2; q < 256; q += 5) { x.beginPath(); x.moveTo(q, 300); x.lineTo(q + rr(-2, 2), 318); x.stroke(); }
    return { c, w: .6, h: .95 };
  }
  if (tipo === 'sabana') {
    x.fillRect(0, 0, 256, 320); tela(222, 200, 205, 10);
    for (let q = 0; q < 70; q++) { const cx = rr(0, 256), cy = rr(0, 320), r = rr(5, 12); x.fillStyle = `rgba(${R() < .5 ? '190,90,120' : '120,150,110'},.45)`; for (let p = 0; p < 5; p++) { x.beginPath(); x.arc(cx + Math.cos(p * 1.256) * r, cy + Math.sin(p * 1.256) * r, r * .6, 0, TAU); x.fill(); } }
    return { c, w: 1.1, h: .9 };
  }
  // camisa blanca de niño
  x.beginPath(); x.moveTo(50, 0); x.lineTo(206, 0); x.lineTo(206, 200); x.lineTo(250, 220); x.lineTo(236, 270); x.lineTo(190, 252); x.lineTo(160, 290); x.quadraticCurveTo(128, 260, 96, 290); x.lineTo(66, 252); x.lineTo(20, 270); x.lineTo(6, 220); x.lineTo(50, 200); x.closePath(); x.fill();
  tela(222, 222, 214, 8); return { c, w: .4, h: .5 };
}
// Fachadas del barrio: mosaico de 3 m × 3 m (un piso): bloque o friso, viga y columna de concreto, ventana con reja
function texFachada(pintada) {
  const W = 256, [c, x] = cvs(W, W), n = campo(64, 64, 4, 3, pintada ? 1001 : 1002), img = x.createImageData(W, W), o = img.data;
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const k = (j * W + i) * 4, nn = mues(n, i / W, j / W), gr = R(); let r, g, b;
    if (pintada) { const s = 226 + (nn - .5) * 40 + (gr - .5) * 10 - sstep(160, 256, j) * 30; r = s; g = s * .98; b = s * .94; }
    else { const row = Math.floor(j / 17), off = (row % 2) * 13, col = Math.floor((i + off) / 26), jx = (i + off) % 26, jy = j % 17; const bh = h2(col, row, 7); if (jx < 2 || jy < 2) { r = g = b = 132 + nn * 30; } else { const t = .78 + bh * .3 + (nn - .5) * .3; r = 146 * t; g = 74 * t; b = 58 * t; } r += (gr - .5) * 14; g += (gr - .5) * 10; b += (gr - .5) * 8; }
    o[k] = r; o[k + 1] = g; o[k + 2] = b; o[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  // viga y columna
  x.fillStyle = pintada ? 'rgba(205,200,190,1)' : 'rgba(146,143,136,1)'; x.fillRect(0, 0, W, 22); x.fillRect(0, 0, 18, W);
  x.fillStyle = 'rgba(0,0,0,.12)'; x.fillRect(0, 22, W, 3);
  // ventana
  const wx = 92, wy = 74, ww = 96, wh = 86;
  x.fillStyle = pintada ? '#d8d2c6' : '#9b9890'; x.fillRect(wx - 5, wy - 5, ww + 10, wh + 12);
  const gl = x.createLinearGradient(0, wy, 0, wy + wh); gl.addColorStop(0, '#3a4048'); gl.addColorStop(.5, '#1a1d21'); gl.addColorStop(1, '#25282b'); x.fillStyle = gl; x.fillRect(wx, wy, ww, wh);
  x.fillStyle = 'rgba(160,150,130,.35)'; x.fillRect(wx + 4, wy + 4, ww * .45, wh - 8);
  x.strokeStyle = pintada ? '#f1ede6' : '#1c1c1c'; x.lineWidth = 3; for (let q = wx + 8; q < wx + ww; q += 13) { x.beginPath(); x.moveTo(q, wy); x.lineTo(q, wy + wh); x.stroke(); } x.beginPath(); x.moveTo(wx, wy + wh * .33); x.lineTo(wx + ww, wy + wh * .33); x.moveTo(wx, wy + wh * .66); x.lineTo(wx + ww, wy + wh * .66); x.stroke();
  x.fillStyle = 'rgba(180,175,165,1)'; x.fillRect(wx - 8, wy + wh + 6, ww + 16, 5);
  // chorreado bajo la ventana
  for (let q = 0; q < 14; q++) { const xx = wx + rr(0, ww), g2 = x.createLinearGradient(0, wy + wh + 10, 0, wy + wh + 80); g2.addColorStop(0, 'rgba(30,25,20,.35)'); g2.addColorStop(1, 'rgba(30,25,20,0)'); x.fillStyle = g2; x.fillRect(xx, wy + wh + 10, rr(2, 6), 70); }
  return c;
}
function texHojas() {
  const [c, x] = cvs(256, 256); x.fillStyle = '#6a6a6a'; x.fillRect(0, 0, 256, 256);
  for (let q = 0; q < 2600; q++) { const v = rr(40, 255) | 0; x.fillStyle = `rgba(${v},${v},${v},${rr(.3, .8)})`; x.beginPath(); x.ellipse(rr(0, 256), rr(0, 256), rr(1.5, 4), rr(1, 2.5), rr(0, 3), 0, TAU); x.fill(); }
  return c;
}
function texZinc() {
  const W = 256, n = campo(64, 64, 6, 4, 1101), A = new Uint8ClampedArray(W * W * 4), Hh = new Float32Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / W, k = (j * W + i) * 4, nn = mues(n, u, v), gr = R(), corr = .5 + .5 * Math.sin(u * TAU * 16);
    const oxi = nn > .52 ? Math.min(1, (nn - .52) * 4) : 0; let r = lerp(150, 112, oxi), g = lerp(150, 64, oxi), b = lerp(146, 40, oxi);
    const sh = .8 + corr * .3; A[k] = r * sh + (gr - .5) * 14; A[k + 1] = g * sh + (gr - .5) * 12; A[k + 2] = b * sh + (gr - .5) * 10; A[k + 3] = 255; Hh[j * W + i] = corr;
  }
  return { map: imgCanvas(W, W, A), normal: normalDe(Hh, W, W, 3) };
}
function texLata() {
  const [c, x] = cvs(256, 128); x.fillStyle = '#b9b7b2'; x.fillRect(0, 0, 256, 128);
  x.fillStyle = 'rgba(170,52,44,.75)'; x.fillRect(0, 34, 256, 54); x.fillStyle = 'rgba(235,228,210,.7)'; x.fillRect(0, 54, 256, 10);
  for (let q = 0; q < 90; q++) { x.fillStyle = `rgba(${R() < .6 ? '110,60,30' : '230,225,215'},${rr(.2, .6)})`; x.beginPath(); x.arc(rr(0, 256), rr(0, 128), rr(1, 7), 0, TAU); x.fill(); }
  return c;
}

/* ================================================ texturas del rancho por dentro */
// Techo visto desde abajo: nervios de concreto cada 50 cm y bloques de techo de arcilla sin frisar. 512 px = 1 m
function texTecho() {
  const W = 512, n = campo(128, 128, 6, 4, 1201), nB = campo(256, 256, 48, 2, 1202), nC = campo(64, 64, 3, 3, 1203);
  const A = new Uint8ClampedArray(W * W * 4), Hh = new Float32Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / W, k = (j * W + i) * 4, X = i % 256, nn = mues(n, u, v), f = mues(nB, u, v), gr = R();
    let r, g, b, h;
    if (X < 52) { const t = 116 + (nn - .5) * 40 + (f - .5) * 26 + (gr - .5) * 18 - Math.pow(Math.abs(Math.sin((v * 7 + nn * .3) * Math.PI)), 40) * 16; r = t + 2; g = t; b = t - 5; h = .64 + (f - .5) * .1; }
    else {
      const fila = Math.floor(j / 128), jy = j % 128, jx = X - 52, bh = h2(fila, Math.floor(i / 256), 31);
      if (jy < 3 || jy > 125 || jx < 3 || jx > 201) { const t = 128 + (f - .5) * 30; r = t + 3; g = t; b = t - 6; h = .45; }
      else { const tt = .8 + bh * .3 + (nn - .5) * .25, gro = Math.pow(.5 + .5 * Math.cos(jx / 204 * TAU * 3), 18), s = 1 - .1 * gro; r = 148 * tt * s; g = 80 * tt * s; b = 58 * tt * s; h = .55 - .03 * gro + (f - .5) * .06; }
      r += (gr - .5) * 16; g += (gr - .5) * 10; b += (gr - .5) * 8;
    }
    const hum = mues(nC, u, v); if (hum > .6) { const a = Math.min(.5, (hum - .6) * 3); r *= 1 - a; g *= 1 - a * .9; b *= 1 - a * .8; }
    A[k] = r; A[k + 1] = g; A[k + 2] = b; A[k + 3] = 255; Hh[j * W + i] = h;
  }
  return { map: imgCanvas(W, W, A), normal: normalDe(Hh, W, W, 1.1) };
}
// Pisos: cemento pulido, granito de los de antes o cerámica barata de 25 cm. 512 px = 1 m
function texPiso(tipo) {
  const W = 512, n = campo(128, 128, 5, 4, 1301), nB = campo(256, 256, 40, 2, 1302);
  const A = new Uint8ClampedArray(W * W * 4), Ro = new Uint8ClampedArray(W * W * 4);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / W, k = (j * W + i) * 4, nn = mues(n, u, v), f = mues(nB, u, v), gr = R();
    let r, g, b, ro;
    if (tipo === 'cemento') { const t = 116 + (nn - .5) * 50 + (f - .5) * 16 + (gr - .5) * 10; r = t - 3; g = t + 2; b = t - 2; ro = .38 + (1 - nn) * .32 + (gr - .5) * .05; }
    else if (tipo === 'granito') {
      const L = W / 3, tx = i % L, ty = j % L, t = 170 + (nn - .5) * 22 + (gr - .5) * 14; r = t; g = t - 5; b = t - 12; ro = .3 + nn * .2;
      const c = h2(i >> 1, j >> 1, 77); if (c > .8) { const q = h2(i >> 1, j >> 1, 78); if (q < .45) { r = g = b = 50 + q * 70; } else if (q < .7) { r = 236; g = 232; b = 224; } else if (q < .86) { r = 150; g = 78; b = 58; } else { r = 104; g = 110; b = 98; } }
      if (tx < 2 || ty < 2) { r = g = b = 112; ro = .8; }
    } else {
      const L = 128, tx = i % L, ty = j % L, hb = h2(Math.floor(i / L), Math.floor(j / L), 91), t = .9 + hb * .14 + (f - .5) * .12;
      r = 198 * t; g = 174 * t; b = 140 * t;
      ro = .32 + (nn > .58 ? (nn - .58) * 1.6 : 0);
      if (tx < 3 || ty < 3) { const t2 = 92 + nn * 40; r = t2; g = t2 - 4; b = t2 - 10; ro = .95; }
    }
    const m = Math.pow(nn, 3) * .28; r *= 1 - m; g *= 1 - m; b *= 1 - m;
    A[k] = r; A[k + 1] = g; A[k + 2] = b; A[k + 3] = 255; const rv = clamp(ro, 0, 1) * 255; Ro[k] = Ro[k + 1] = Ro[k + 2] = rv; Ro[k + 3] = 255;
  }
  const ca = imgCanvas(W, W, A), cr = imgCanvas(W, W, Ro), xa = ca.getContext('2d'), xr = cr.getContext('2d');
  if (tipo !== 'granito') for (let q = 0; q < 4; q++) {
    let x = rr(0, W), y = rr(0, W), a = rr(0, TAU); const pts = [[x, y]]; for (let d = 0; d < rr(80, 260); d += 4) { a += rr(-.4, .4); x += Math.cos(a) * 4; y += Math.sin(a) * 4; pts.push([x, y]); }
    for (const [c, col] of [[xa, 'rgba(30,28,25,.45)'], [xr, 'rgba(255,255,255,.9)']]) { c.strokeStyle = col; c.lineWidth = 1.2; c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.stroke(); }
  }
  for (let q = 0; q < 6; q++) { const x = rr(0, W), y = rr(0, W), rad = rr(20, 70), g = xa.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, 'rgba(40,34,26,.22)'); g.addColorStop(1, 'rgba(40,34,26,0)'); xa.fillStyle = g; xa.fillRect(0, 0, W, W); }
  return { map: ca, rough: cr };
}
// Pared del fondo frisada y pintada a medias con pintura de caucho desteñida. 1024×512 = la pared entera
function texFriso(pint, sd) {
  const W = 1024, H = 512, n = campo(128, 64, 8, 4, sd), nB = campo(256, 128, 48, 2, sd + 1), nC = campo(64, 32, 4, 3, sd + 2), nD = campo(128, 64, 14, 3, sd + 3);
  const A = new Uint8ClampedArray(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = i / W, vv = 1 - j / H, k = (j * W + i) * 4, nn = mues(n, u, j / H), f = mues(nB, u, j / H), gr = R();
    const t = 168 + (nn - .5) * 30 + (f - .5) * 22 + (gr - .5) * 16; let r = t + 3, g = t + 1, b = t - 5;
    const tope = .8 + (mues(nC, u, .3) - .5) * .16 - .34 * sstep(.6, .97, u), pel = mues(nD, u, j / H);
    if (vv < tope && pel < .73) {
      const k2 = .84 + nn * .26 + (f - .5) * .08, des = .16 + (1 - vv) * .06 + (u > .5 ? .05 : 0);
      r = lerp(pint[0] * k2, 226, des); g = lerp(pint[1] * k2, 224, des); b = lerp(pint[2] * k2, 214, des);
      if (vv > tope - .012) { r *= .93; g *= .93; b *= .93; }
    } else if (vv < tope && pel < .745) { r *= .9; g *= .9; b *= .9; }
    const z = sstep(.14, 0, vv); r *= 1 - .28 * z * (.5 + nn); g *= 1 - .3 * z * (.5 + nn); b *= 1 - .32 * z * (.5 + nn);
    if (vv < .09 && f > .62) { const a = (f - .62) * 3; r = lerp(r, 214, a); g = lerp(g, 210, a); b = lerp(b, 200, a); }
    A[k] = r; A[k + 1] = g; A[k + 2] = b; A[k + 3] = 255;
  }
  const c = imgCanvas(W, H, A), x = c.getContext('2d');
  for (let q = 0; q < 26; q++) { const xx = rr(0, W), y = rr(.05, .5) * H, l = rr(30, 160), g = x.createLinearGradient(0, y, 0, y + l); g.addColorStop(0, 'rgba(60,50,40,.22)'); g.addColorStop(1, 'rgba(60,50,40,0)'); x.fillStyle = g; x.fillRect(xx, y, rr(1.5, 4), l); }
  for (let q = 0; q < 3; q++) { const xx = rr(.2, .7) * W, y = rr(.2, .45) * H, w = rr(60, 130), h = rr(70, 150); x.fillStyle = 'rgba(255,250,240,.07)'; x.fillRect(xx, y, w, h); x.fillStyle = 'rgba(30,25,20,.5)'; x.beginPath(); x.arc(xx + w / 2, y - 6, 2.2, 0, TAU); x.fill(); }
  return c;
}
// Losa nervada en corte: loseta de 5 cm, nervios de 10 cm con cabillas cada 50 cm, bloques de anime y friso abajo. 1024×128 = 2 m × 25 cm
function texCorteLosa() {
  const W = 1024, H = 128, n = campo(256, 32, 16, 3, 1401), A = new Uint8ClampedArray(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / H, k = (j * W + i) * 4, X = i % 256, nn = mues(n, u, v), gr = R();
    let r, g, b;
    const concreto = () => { let t = 104 + (nn - .5) * 30 + (gr - .5) * 26; const c = h2(i >> 1, j >> 1, 5); if (c > .8) t += (h2(i >> 1, j >> 1, 6) - .5) * 50; r = t + 3; g = t + 1; b = t - 4; };
    if (j < 25) concreto();
    else if (j >= 119) { const t = 150 + (nn - .5) * 18 + (gr - .5) * 10; r = t + 2; g = t; b = t - 5; }
    else if (X < 52) concreto();
    else { const borde = Math.min(X - 52, 256 - X, j - 25, 119 - j), t = 196 + (nn - .5) * 24 + (gr - .5) * 26 - (borde < 3 ? 46 : 0) - (h2(i >> 1, j >> 1, 9) > .88 ? 26 : 0); r = t; g = t - 3; b = t - 10; }
    A[k] = r; A[k + 1] = g; A[k + 2] = b; A[k + 3] = 255;
  }
  const c = imgCanvas(W, H, A), x = c.getContext('2d');
  const cab = (cx, cy, rad) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad + 4); g.addColorStop(0, '#6b4129'); g.addColorStop(rad / (rad + 4) * .8, '#4a2c1b'); g.addColorStop(rad / (rad + 4), '#22140d'); g.addColorStop(1, 'rgba(110,60,30,0)'); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, rad + 4, 0, TAU); x.fill(); };
  for (let q = 0; q < 4; q++) { const cx = q * 256 + 26; cab(cx, 102, 6.5); cab(cx, 36, 5); }
  for (let q = 0; q < W; q += 77) cab(q + 30, 13, 2.4);
  x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(0, 0, W, 2); x.fillRect(0, H - 2, W, 2);
  return c;
}
// Pared de bloque en corte vertical: 15 cm de espesor, hiladas de 20 cm, celdas huecas. 128×512 = 15 cm × 1,2 m
function texCorteMuro() {
  const W = 128, H = 512, CH = H / 6, A = new Uint8ClampedArray(W * H * 4), n = campo(32, 128, 4, 3, 1451);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = i / W, jy = j % CH, k = (j * W + i) * 4, gr = R(), nn = mues(n, u, j / H); let r, g, b;
    if (jy < 7) { const t = 132 + (gr - .5) * 30; r = t + 4; g = t; b = t - 7; }
    else if (((u > .14 && u < .45) || (u > .55 && u < .86)) && jy > 18 && jy < CH - 12) { const t = 52 + (gr - .5) * 12; r = t + 16; g = t + 2; b = t - 4; }
    else { const t = .8 + nn * .35; r = 150 * t + (gr - .5) * 20; g = 74 * t + (gr - .5) * 12; b = 55 * t + (gr - .5) * 10; }
    A[k] = r; A[k + 1] = g; A[k + 2] = b; A[k + 3] = 255;
  }
  return imgCanvas(W, H, A);
}
// Tela estampada de cortina (la puerta de tela)
function texCortina() {
  const [c, x] = cvs(256, 512); x.fillStyle = '#7d2a33'; x.fillRect(0, 0, 256, 512);
  for (let q = 0; q < 60; q++) { const cx = rr(0, 256), cy = rr(0, 512), r = rr(8, 16); x.fillStyle = `rgba(${R() < .5 ? '232,190,90' : '236,226,206'},.7)`; for (let p = 0; p < 5; p++) { x.beginPath(); x.arc(cx + Math.cos(p * 1.256) * r, cy + Math.sin(p * 1.256) * r, r * .55, 0, TAU); x.fill(); } x.fillStyle = '#3d6b3a'; x.beginPath(); x.ellipse(cx + r * 1.5, cy + r, r * .7, r * .3, .6, 0, TAU); x.fill(); }
  const d = x.getImageData(0, 0, 256, 512), o = d.data; for (let i = 0; i < o.length; i += 4) { const t = ((i / 4) % 256 + Math.floor(i / 4 / 256)) % 3 === 0 ? -8 : 0, gr = (R() - .5) * 12; o[i] += t + gr; o[i + 1] += t + gr; o[i + 2] += t + gr; }
  x.putImageData(d, 0, 0);
  const g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(30,20,10,.25)'); x.fillStyle = g; x.fillRect(0, 0, 256, 512);
  return c;
}
// Calendario de la bodega: foto arriba y cuadrícula de días abajo (sin texto legible)
function texCalendario() {
  const [c, x] = cvs(256, 384); x.fillStyle = '#f1ece1'; x.fillRect(0, 0, 256, 384);
  const g = x.createLinearGradient(0, 14, 0, 190); g.addColorStop(0, '#5f9bd1'); g.addColorStop(.55, '#cfe1ea'); g.addColorStop(.56, '#2f6f8f'); g.addColorStop(1, '#1f4d63'); x.fillStyle = g; x.fillRect(14, 14, 228, 176);
  x.fillStyle = '#2f5a2a'; x.beginPath(); x.moveTo(14, 110); x.quadraticCurveTo(80, 50, 150, 98); x.quadraticCurveTo(200, 70, 242, 96); x.lineTo(242, 118); x.lineTo(14, 118); x.fill();
  x.fillStyle = '#e8d6a8'; x.fillRect(14, 160, 228, 30);
  x.fillStyle = '#c8342b'; x.fillRect(14, 198, 228, 22);
  x.strokeStyle = 'rgba(40,40,40,.45)'; x.lineWidth = 1; for (let a = 0; a <= 7; a++) { x.beginPath(); x.moveTo(14 + a * 228 / 7, 226); x.lineTo(14 + a * 228 / 7, 370); x.stroke(); } for (let b = 0; b <= 5; b++) { x.beginPath(); x.moveTo(14, 226 + b * 144 / 5); x.lineTo(242, 226 + b * 144 / 5); x.stroke(); }
  x.fillStyle = 'rgba(30,30,30,.55)'; for (let a = 0; a < 7; a++) for (let b = 0; b < 5; b++) x.fillRect(18 + a * 228 / 7, 230 + b * 144 / 5, 7, 5);
  x.strokeStyle = '#c8342b'; x.lineWidth = 3; x.beginPath(); x.arc(14 + 4.5 * 228 / 7, 226 + 2.5 * 144 / 5, 14, 0, TAU); x.stroke();
  return c;
}
// Hojas de "cómo comprar": pictogramas a marcador sobre papel (el texto de cada paso va en HTML)
function texHoja(i) {
  const [c, x] = cvs(512, 724), n = campo(64, 96, 4, 3, 1500 + i); x.fillStyle = '#efe9dc'; x.fillRect(0, 0, 512, 724);
  const d = x.getImageData(0, 0, 512, 724), o = d.data; for (let p = 0; p < 512 * 724; p++) { const nn = mues(n, (p % 512) / 512, Math.floor(p / 512) / 724), g = (nn - .5) * 18 + (R() - .5) * 6; o[p * 4] += g; o[p * 4 + 1] += g; o[p * 4 + 2] += g - 4; } x.putImageData(d, 0, 0);
  x.strokeStyle = 'rgba(0,0,0,.06)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, 362); x.lineTo(512, 366); x.stroke();
  x.lineCap = x.lineJoin = 'round'; const neg = '#1d1b1a', roj = '#c8342b';
  x.fillStyle = roj; x.beginPath(); x.arc(92, 96, 46, 0, TAU); x.fill();
  x.fillStyle = '#efe9dc'; for (let q = 0; q <= i; q++) { x.beginPath(); x.arc(92 + (q - i / 2) * 20, 96, 6.5, 0, TAU); x.fill(); }
  x.strokeStyle = neg; x.lineWidth = 16; x.save(); x.translate(256, 410);
  if (i === 0) { x.beginPath(); x.moveTo(-150, 0); x.quadraticCurveTo(0, -130, 150, 0); x.quadraticCurveTo(0, 130, -150, 0); x.stroke(); x.beginPath(); x.arc(0, 0, 52, 0, TAU); x.stroke(); x.fillStyle = neg; x.beginPath(); x.arc(0, 0, 20, 0, TAU); x.fill(); }
  else if (i === 1) { x.beginPath(); x.arc(-10, -80, 70, 0, TAU); x.stroke(); x.beginPath(); x.moveTo(-10, -10); x.lineTo(-10, 170); x.stroke(); x.strokeStyle = roj; x.beginPath(); x.moveTo(90, -150); x.lineTo(120, -190); x.moveTo(110, -110); x.lineTo(160, -125); x.stroke(); }
  else if (i === 2) { x.strokeRect(-150, -100, 300, 190); x.fillStyle = neg; x.fillRect(-150, -60, 300, 34); x.strokeStyle = roj; x.lineWidth = 18; x.beginPath(); x.moveTo(30, 40); x.lineTo(70, 75); x.lineTo(140, -10); x.stroke(); }
  else { x.beginPath(); x.moveTo(-130, -40); x.lineTo(0, -110); x.lineTo(130, -40); x.lineTo(130, 110); x.lineTo(-130, 110); x.closePath(); x.stroke(); x.beginPath(); x.moveTo(-130, -40); x.lineTo(0, 30); x.lineTo(130, -40); x.moveTo(0, 30); x.lineTo(0, 110); x.stroke(); x.fillStyle = roj; x.beginPath(); x.moveTo(0, -12); x.bezierCurveTo(-40, -50, -70, 0, 0, 40); x.bezierCurveTo(70, 0, 40, -50, 0, -12); x.fill(); }
  x.restore();
  return c;
}
// Santamaría: láminas horizontales corrugadas, pintura gris verdosa gastada, óxido y algún rayón de spray. 512 px = 1 m
function texSantamaria() {
  const W = 1024, H = 256, n = campo(128, 32, 8, 4, 1601), A = new Uint8ClampedArray(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = j / H, k = (j * W + i) * 4, nn = mues(n, u, v), gr = R(), s = (j % 31) / 31, perfil = .72 + .38 * Math.sin(s * Math.PI) - (s < .07 ? .3 : 0);
    const oxi = nn > .6 ? Math.min(1, (nn - .6) * 4) * sstep(.2, 1, v) : 0;
    A[k] = lerp(112, 120, oxi) * perfil + (gr - .5) * 12; A[k + 1] = lerp(122, 66, oxi) * perfil + (gr - .5) * 10; A[k + 2] = lerp(112, 40, oxi) * perfil + (gr - .5) * 8; A[k + 3] = 255;
  }
  const c = imgCanvas(W, H, A), x = c.getContext('2d'); x.lineCap = x.lineJoin = 'round';
  for (let q = 0; q < 4; q++) { x.strokeStyle = ['rgba(20,20,20,.7)', 'rgba(200,50,40,.65)', 'rgba(240,240,235,.55)', 'rgba(30,90,160,.6)'][q]; x.lineWidth = rr(3, 6); x.beginPath(); let px = rr(80, 900), py = rr(60, 200); x.moveTo(px, py); for (let p = 0; p < 7; p++) { px += rr(-18, 30); py += rr(-26, 26); x.quadraticCurveTo(px + rr(-12, 12), py + rr(-20, 20), px, py); } x.stroke(); }
  return c;
}
// Silla plástica blanca de las de toda la vida (asiento, espaldar ranurado, brazos y patas abiertas)
function geoSilla() {
  const P = [];
  P.push(colocar(new THREE.BoxGeometry(.46, .035, .44), 0, .44, 0));
  for (let k = -5; k <= 5; k++) { const a = k * .125; P.push(colocar(new THREE.BoxGeometry(.046, .36, .018), Math.sin(a) * .34, .67, -.22 + (1 - Math.cos(a)) * .34, -.16, a, 0)); }
  for (const [yy, hh] of [[.865, .05], [.5, .035]]) for (let k = -5; k <= 5; k++) { const a = k * .125; P.push(colocar(new THREE.BoxGeometry(.047, hh, .03), Math.sin(a) * .345, yy, -.235 + (yy > .7 ? -.03 : .02) + (1 - Math.cos(a)) * .345, -.16, a, 0)); }
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.push(colocar(new THREE.BoxGeometry(.034, .46, .034), sx * .215, .215, sz * .19, -sz * .1, 0, sx * .1));
  for (const sx of [-1, 1]) { P.push(colocar(new THREE.BoxGeometry(.05, .03, .36), sx * .24, .63, -.03)); P.push(colocar(new THREE.BoxGeometry(.034, .18, .034), sx * .24, .53, .13)); }
  return merge(P);
}

/* ===================================================================== cielo */
const CIELO_VS = `varying vec3 vDir; void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vDir = wp.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const CIELO_FS = `
uniform vec3 uSun; uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uGnd; uniform vec3 uSunC; uniform vec3 uHaze; uniform vec3 uNubeL; uniform vec3 uNubeS; uniform float uNoche; uniform float uNubes; uniform float uDisco;
varying vec3 vDir;
float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float ns(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f); return mix(mix(hs(i),hs(i+vec2(1.,0.)),u.x), mix(hs(i+vec2(0.,1.)),hs(i+vec2(1.,1.)),u.x), u.y); }
float fb(vec2 p){ float v=0., a=.5; for(int i=0;i<5;i++){ v+=a*ns(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return v; }
void main(){
  vec3 d = normalize(vDir); float h = d.y; float hp = max(h, 0.0);
  vec3 col = mix(uHor, uZen, pow(hp, 0.45));
  col = mix(col, uGnd, smoothstep(0.0, -0.10, h));
  float s = max(dot(d, uSun), 0.0);
  col += uSunC * (0.16 * pow(s, 5.0) + 0.55 * pow(s, 60.0));
  col += uSunC * smoothstep(0.99955, 0.99975, s) * uDisco;
  col = mix(col, uHaze, exp(-abs(h) * 16.0) * 0.6);
  if (h > 0.0) {
    vec2 p = d.xz / (h + 0.10) * 1.3;
    float n = fb(p + vec2(3.1, 1.7));
    float c = smoothstep(0.56, 0.82, n) * smoothstep(0.0, 0.2, h) * uNubes;
    float lado = clamp(dot(normalize(d.xz + 1e-4), normalize(uSun.xz + 1e-4)) * 0.5 + 0.5, 0.0, 1.0);
    vec3 cc = mix(uNubeS, uNubeL, clamp(lado * 0.7 + (n - 0.5) * 1.2, 0.0, 1.0));
    col = mix(col, cc, c);
  }
  if (uNoche > 0.0) {
    vec3 q = d * 380.0; vec3 iq = floor(q);
    float st = step(0.9982, fract(sin(dot(iq, vec3(12.9898, 78.233, 37.719))) * 43758.5453));
    float tw = fract(sin(dot(iq, vec3(4.1, 7.7, 1.3))) * 9876.5);
    col += vec3(0.9, 0.95, 1.0) * st * (0.4 + tw) * uNoche * smoothstep(0.08, 0.35, h) * 1.4;
    col += vec3(1.0, 0.42, 0.14) * 0.05 * uNoche * exp(-max(h, 0.0) * 9.0);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const ANIMO = {
  tarde: {
    sol: [-0.62, 0.36, 0.42], zen: ['#3870bd', 1.1], hor: ['#ecc9a0', 1.2], gnd: ['#5e5046', .45], solC: ['#ffd29a', 1.6], haze: ['#eccaa4', 1.05], nubeL: ['#fff1de', 1.7], nubeS: ['#8d8590', .75], nubes: 1, disco: 28, noche: 0,
    luz: ['#ffd3a3', 3.4], hemi: ['#c6d6ea', '#7a5e48', .35], expo: 1.0, niebla: '#d9c2a6', aviH: ['#bfb3a6', .6], bombillo: 0, ventanas: 0,
  },
  noche: {
    sol: [0.45, 0.62, -0.35], zen: ['#050a1a', 1], hor: ['#1d2234', 1], gnd: ['#08080b', 1], solC: ['#b8c8ff', .08], haze: ['#2a2430', 1], nubeL: ['#3a3440', .5], nubeS: ['#0c0d14', .6], nubes: .55, disco: 6, noche: 1,
    luz: ['#9fb3ff', .5], hemi: ['#3b4a70', '#2a2018', .26], expo: 1.2, niebla: '#151823', aviH: ['#141a26', .72], bombillo: 1, ventanas: 1,
  },
};
function colorDe([hex, k]) { return new THREE.Color(hex).multiplyScalar(k); }

/* ============================================================ terreno/barrio */
function alturaT(x, z) {
  const d = -z;
  let h = lerp(-8.6, -17, sstep(-6, 70, d)) + 70 * sstep(90, 700, d);
  h += (fbm(x * .006 + 3, d * .006 + 5, 3, 0, 77) - .5) * 34 * sstep(30, 220, d);
  h += .00009 * x * x * sstep(0, 160, d);
  h -= 14 * sstep(620, 950, d);
  return h;
}

/* ================================================================== ZAMURO */
// Escala real: ~62 cm de pico a cola, ~1,5 m de envergadura. Marco del ave: +z al frente, +y arriba, +x a su izquierda.
const AL = { h: .12, a: .16, m: .09 }; // húmero, antebrazo, mano
function plumasAla() {
  const F = [];
  for (let k = 0; k < 10; k++) F.push({ seg: 2, t: .12 + .88 * k / 9, len: lerp(.23, .31, Math.min(1, k / 6)) - (k > 7 ? (k - 7) * .018 : 0), wid: .07, cell: k % 2, layer: .0011 * k, fold: -93 + k * .5, off: lerp(-78, -6, Math.pow(k / 9, 1.1)), cam: .6 });
  for (let k = 0; k < 13; k++) F.push({ seg: 1, t: k / 12, len: .2 - k * .002, wid: .064, cell: 2, layer: .013 + .0007 * k, fold: -95 + k * .3, off: -88 - k * .7, cam: .4 });
  for (let k = 0; k < 7; k++) F.push({ seg: 0, t: k / 6, len: .17 - k * .003, wid: .062, cell: 2, layer: .022 + .001 * k, fold: -97, off: -100 - k * 2, cam: .3 });
  for (let k = 0; k < 12; k++) F.push({ seg: 1, t: k / 11, len: .1, wid: .052, cell: 3, layer: .027, fold: -94, off: -96, cam: .5, fwd: .004 });
  for (let k = 0; k < 7; k++) F.push({ seg: 2, t: k / 6, len: .095, wid: .046, cell: 3, layer: .027, fold: -93, off: lerp(-82, -40, k / 6), cam: .5, fwd: .004 });
  for (let k = 0; k < 10; k++) F.push({ seg: 1, t: k / 9, len: .062, wid: .044, cell: 7, layer: .032, fold: -92, off: -102, cam: .6, fwd: .014 });
  for (let k = 0; k < 16; k++) { const seg = k < 4 ? 0 : k < 12 ? 1 : 2; const t = seg === 0 ? k / 4 : seg === 1 ? (k - 4) / 8 : (k - 12) / 4; F.push({ seg, t, len: .048, wid: .04, cell: 7, layer: .037, fold: -90, off: -112, cam: .6, fwd: .024 }); }
  for (let k = 0; k < 6; k++) F.push({ seg: 0, t: k / 5, len: .11, wid: .05, cell: 3, layer: .034, fold: -96, off: -122, cam: .4, fwd: .01 });
  return F;
}
const PLUMAS_ALA = plumasAla();
const celdaUV = c => { const cx = c % 4, cy = Math.floor(c / 4); return [cx / 4 + .004, (cx + 1) / 4 - .004, 1 - (cy + 1) * .5 + .006, 1 - cy * .5 - .004]; };

const anchoZ = z => .066 * (1 - .5 * sstep(-.1, -1, z)) * (1 + .1 * sstep(.1, .7, z)), altoZ = (z, y) => .084 * (1 - .45 * sstep(-.15, -1, z)) * (y < 0 ? 1.08 : 1);
function geoCuerpoZamuro() {
  const g = new THREE.SphereGeometry(1, 30, 22), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setXYZ(i, x * anchoZ(z), y * altoZ(z, y), z * .19); }
  g.computeVertexNormals(); return g;
}
function superficie(u) { // u: dirección unitaria → punto y normal sobre el cuerpo
  const a = anchoZ(u.z), b = altoZ(u.z, u.y);
  return [V3(u.x * a, u.y * b, u.z * .19), V3(u.x / a, u.y / b, u.z / .19).normalize()];
}
function aUnidad(q) { let zu = clamp(q.z / .19, -1, 1), u = V3(); for (let it = 0; it < 3; it++) { u.set(q.x / anchoZ(zu), q.y / altoZ(zu, q.y), q.z / .19).normalize(); zu = u.z; } return u; }
function geoPlumasCuerpo() {
  const P = [], N = [], U = [], I = []; let v0 = 0; const RW = 4;
  // carta que se ciñe al cuerpo: cada fila se reproyecta sobre la superficie
  const carta = (u0, flujo, len, wid, cell, lift, base = .002) => {
    let [p, n] = superficie(u0); const [u1, u2, va, vb] = celdaUV(cell);
    for (let r = 0; r < RW; r++) {
      const q = r / (RW - 1), dir = flujo.clone().addScaledVector(n, -n.dot(flujo)).normalize(), side = n.clone().cross(dir).normalize();
      const c = p.clone().addScaledVector(n, base + lift * q * q);
      for (let s2 = 0; s2 < 2; s2++) { const pp = c.clone().addScaledVector(side, (s2 ? .5 : -.5) * wid * (1 - .25 * q)); P.push(pp.x, pp.y, pp.z); N.push(n.x, n.y, n.z); U.push(s2 ? u2 : u1, va + (vb - va) * q); }
      if (r < RW - 1) { const sig = p.clone().addScaledVector(dir, len / (RW - 1)); [p, n] = superficie(aUnidad(sig)); }
    }
    for (let r = 0; r < RW - 1; r++) { const a = v0 + r * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } v0 += RW * 2;
  };
  const tras = V3(0, 0, -1);
  const lista = []; for (let k = 0; k < 430; k++) { const z = rr(-.86, .97), a = rr(0, TAU), r = Math.sqrt(1 - z * z); lista.push(V3(Math.cos(a) * r, Math.sin(a) * r, z)); }
  lista.sort((a, b) => a.z - b.z).forEach((u, k) => { const arriba = u.y > .2; carta(u, tras, (arriba ? rr(.06, .08) : rr(.045, .065)), rr(.042, .054), 5, .008, .0015 + k * .00001); });
  for (let k = 0; k < 40; k++) { const a = rr(-.4, Math.PI + .4), z = rr(.8, .93), r = Math.sqrt(1 - z * z); carta(V3(Math.cos(a) * r, Math.sin(a) * r, z), V3(0, .5, -1).normalize(), rr(.045, .06), rr(.028, .036), 6, .012, .004); }
  for (let k = 0; k < 22; k++) { const s = k % 2 ? 1 : -1, z = rr(-.3, .6), a = Math.PI / 2 - s * rr(.45, .95), r = Math.sqrt(1 - z * z); carta(V3(Math.cos(a) * r, Math.sin(a) * r, z), V3(s * .12, 0, -1).normalize(), rr(.09, .12), .055, 3, .006, .005); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
}
function geoCabeza() {
  const g = new THREE.SphereGeometry(1, 26, 18), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const f = 1 - .5 * sstep(-.1, 1, z); p.setXYZ(i, x * .0175 * f, y * .02 * f + (z > 0 ? -.003 * z : 0), z * .034 + .014); }
  g.computeVertexNormals(); return g;
}
function geoPico() {
  const sup = tubo(new THREE.CatmullRomCurve3([V3(0, .004, .036), V3(0, .006, .052), V3(0, .002, .065), V3(0, -.006, .073), V3(0, -.0125, .0715)]), 16, 10, t => lerp(.0118, .0019, Math.pow(t, .75)));
  colocar(sup, 0, 0, 0, 0, 0, 0, [.78, 1, 1]);
  pintarColor(sup, (x, y, z) => { const t = sstep(.056, .068, z) * (y < .0 || z > .07 ? 1 : .75); return [lerp(.06, .62, t), lerp(.06, .58, t), lerp(.065, .48, t)]; });
  const inf = tubo(new THREE.CatmullRomCurve3([V3(0, -.006, .035), V3(0, -.0085, .052), V3(0, -.0095, .064)]), 10, 8, t => lerp(.0085, .0022, t));
  colocar(inf, 0, 0, 0, 0, 0, 0, [.75, 1, 1]);
  pintarColor(inf, (x, y, z) => { const t = sstep(.054, .064, z); return [lerp(.06, .55, t), lerp(.06, .52, t), lerp(.065, .44, t)]; });
  const nar = []; for (const s of [-1, 1]) { const n = new THREE.SphereGeometry(1, 10, 6); colocar(n, s * .0074, .005, .048, 0, 0, 0, [.0022, .0032, .0075]); pintarColor(n, () => [.01, .01, .01]); nar.push(n); }
  return merge([sup, inf, ...nar], true);
}
function geoPatas() {
  const parts = [];
  for (const s of [-1, 1]) {
    const ta = tubo(new THREE.CatmullRomCurve3([V3(s * .03, -.035, .0), V3(s * .034, -.09, .02), V3(s * .037, -.137, .032)]), 10, 8, t => lerp(.0078, .0058, t)); parts.push(ta);
    const pie = V3(s * .037, -.138, .032);
    for (const [ang, L] of [[-24, .045], [0, .052], [22, .043], [180, .026]]) {
      const a = ang * DEG, d = V3(Math.sin(a) * (ang === 180 ? 0 : 1) * s, 0, Math.cos(a));
      const c = new THREE.CatmullRomCurve3([pie.clone(), pie.clone().addScaledVector(d, L * .5).add(V3(0, -.003, 0)), pie.clone().addScaledVector(d, L).add(V3(0, -.008, 0)), pie.clone().addScaledVector(d, L * 1.12).add(V3(0, -.016, 0))]);
      const g = tubo(c, 10, 6, t => t < .82 ? lerp(.0048, .003, t) : lerp(.0028, .0006, (t - .82) / .18));
      pintarColor(g, (x, y, z, i) => { const t = Math.floor(i / 7) / 10; return t > .85 ? [.05, .05, .05] : [1, 1, 1]; }); parts.push(g);
    }
  }
  for (const g of parts) if (!g.attributes.color) pintarColor(g, () => [1, 1, 1]);
  return merge(parts, true);
}
function geoAlaDinamica() {
  const n = PLUMAS_ALA.length, g = new THREE.BufferGeometry(), P = new Float32Array(n * 8 * 3), U = new Float32Array(n * 8 * 2), I = [];
  PLUMAS_ALA.forEach((f, k) => { const [u0, u1, va, vb] = celdaUV(f.cell); for (let r = 0; r < 4; r++) for (let s = 0; s < 2; s++) { const i = k * 8 + r * 2 + s; U[i * 2] = s ? u1 : u0; U[i * 2 + 1] = va + (vb - va) * r / 3; } for (let r = 0; r < 3; r++) { const a = k * 8 + r * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } });
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 24), 3)); g.setIndex(I);
  g.boundingSphere = new THREE.Sphere(V3(0, 0, 0), 1); return g;
}
function geoColaDinamica() {
  const n = 12, g = new THREE.BufferGeometry(), P = new Float32Array(n * 6 * 3), U = new Float32Array(n * 6 * 2), I = [], [u0, u1, va, vb] = celdaUV(4);
  for (let k = 0; k < n; k++) { for (let r = 0; r < 3; r++) for (let s = 0; s < 2; s++) { const i = k * 6 + r * 2 + s; U[i * 2] = s ? u1 : u0; U[i * 2 + 1] = va + (vb - va) * r / 2; } for (let r = 0; r < 2; r++) { const a = k * 6 + r * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 18), 3)); g.setIndex(I);
  g.boundingSphere = new THREE.Sphere(V3(0, 0, 0), .5); return g;
}
function geoCuelloDinamico(seg = 10, rad = 10) {
  const g = new THREE.BufferGeometry(), U = [], I = [];
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= rad; j++) U.push(j / rad * 2, i / seg);
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) { const a = i * (rad + 1) + j, b = a + rad + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((seg + 1) * (rad + 1) * 3), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
  g.userData = { seg, rad }; g.boundingSphere = new THREE.Sphere(V3(0, 0, 0), .5); return g;
}

class Zamuro {
  constructor(sh) {
    this.sh = sh;
    this.root = new THREE.Group(); this.pg = new THREE.Group(); this.pg.rotation.order = 'ZXY'; this.root.add(this.pg);
    const m = (geo, mat) => { const x = new THREE.Mesh(geo, mat); x.castShadow = true; x.receiveShadow = true; return x; };
    this.pg.add(m(sh.cuerpo, sh.mCuerpo), m(sh.plumasCuerpo, sh.mPluma));
    this.alas = [1, -1].map(s => { const geo = geoAlaDinamica(); const me = m(geo, sh.mPluma); me.frustumCulled = false; this.pg.add(me); return { s, geo, me }; });
    this.colaGeo = geoColaDinamica(); const cola = m(this.colaGeo, sh.mPluma); cola.frustumCulled = false; this.pg.add(cola);
    this.cuelloGeo = geoCuelloDinamico(); const cu = m(this.cuelloGeo, sh.mPiel); cu.frustumCulled = false; this.pg.add(cu);
    this.cabeza = new THREE.Group(); this.cabeza.rotation.order = 'YXZ'; this.pg.add(this.cabeza);
    this.cabeza.add(m(sh.cabeza, sh.mPiel), m(sh.pico, sh.mPico), m(sh.ojos, sh.mOjo));
    this.patas = m(sh.patas, sh.mPata); this.root.add(this.patas);
    this.P = { sg: 0, flap: 0, dih: .1, bodyP: -.75, roll: 0, fan: .1, tailP: .18, hy: 0, hp: 0, cuello: 0, legs: 1, droop: 0 };
    this.estado = 'oculto'; this.root.visible = false; this.fase = rr(0, 10); this.t = 0;
    this.hd = { y: 0, p: 0, ty: 0, tp: 0, next: 0 }; this.sol = { on: 0, next: rr(14, 40), until: 0 };
    this.plegado = 0; this.vel = V3(0, 0, 0); this.yawRate = 0; this.yaw = 0; this.perch = null; this.vuelo = null; this.aleteo = 0; this.fl = 0;
  }
  ponerEn(perch) { this.estado = 'posado'; this.perch = perch; this.vuelo = null; this.root.visible = true; this.root.position.copy(perch.pos).y += AL_ALT; this.yaw = perch.yaw; this.plegado = 0; this.aplicarPose(0); }
  volar(puntos, modo, perch, dur) {
    const curva = new THREE.CatmullRomCurve3(puntos, false, 'centripetal'); const len = curva.getLength();
    this.vuelo = { curva, len, t: 0, dur: dur || clamp(len / (modo === 'irse' ? 8 : 5.2), 1.8, 7), modo }; this.perch = perch || null; this.estado = 'vuelo'; this.root.visible = true;
    this.prev = puntos[0].clone(); this.yaw = this.root.rotation.y;
  }
  update(dt, quieto) {
    this.t += dt; const P = this.P, t = this.t;
    if (this.estado === 'oculto') return;
    if (this.estado === 'pose') { this.aplicarPose(dt); return; }
    if (this.estado === 'posado') {
      this.root.position.copy(this.perch.pos).y += AL_ALT;
      this.plegado = Math.max(0, this.plegado - dt * 1.3);
      let sg = this.plegado > 0 ? easeIO(this.plegado) : 0;
      // mirar alrededor, a ratos abrir las alas al sol
      if (!quieto) {
        if (t > this.hd.next) { this.hd.ty = rr(-1.1, 1.1) * (R() < .3 ? .3 : 1); this.hd.tp = rr(-.35, .2); this.hd.next = t + rr(.8, 3.5); }
        if (this.perch.sol !== false && t > this.sol.next && !this.sol.on) { this.sol.on = 1; this.sol.until = t + rr(3, 6); }
        if (this.sol.on && t > this.sol.until) { this.sol.on = 0; this.sol.next = t + rr(18, 45); }
      } else { this.hd.ty = 0; this.hd.tp = 0; this.sol.on = 0; }
      this.hd.y += (this.hd.ty - this.hd.y) * amort(9, dt); this.hd.p += (this.hd.tp - this.hd.p) * amort(9, dt);
      this.fl += ((this.sol.on ? 1 : 0) - this.fl) * amort(3, dt);
      sg = Math.max(sg, this.fl * .86);
      Object.assign(P, { sg, flap: this.plegado > .3 ? Math.sin(t * 9) * .25 * this.plegado : 0, dih: lerp(.12, -.05, this.fl), bodyP: lerp(-.75, -1.1, this.fl) + (quieto ? 0 : Math.sin(t * 1.7 + this.fase) * .01), roll: 0, fan: lerp(.12, .5, this.fl), tailP: .18, hy: this.hd.y, hp: this.hd.p, cuello: 0, legs: 1, droop: this.fl });
      this.root.rotation.y = this.perch.yaw;
      this.aplicarPose(dt); return;
    }
    if (this.estado === 'planeo') {
      const pl = this.planeo; if (!quieto) pl.a += pl.w * dt;
      const a = pl.a, pos = V3(pl.c.x + Math.cos(a) * pl.r, pl.c.y + Math.sin(a * .37 + this.fase) * 3, pl.c.z + Math.sin(a) * pl.r);
      const vel = V3(-Math.sin(a) * pl.r * pl.w, 0, Math.cos(a) * pl.r * pl.w);
      this.root.position.copy(pos); this.root.rotation.y = Math.atan2(vel.x, vel.z);
      const flapOn = !quieto && (Math.sin(t * .23 + this.fase * 3) > .93);
      this.aleteo += ((flapOn ? 1 : 0) - this.aleteo) * amort(3, dt); this.fase2 = (this.fase2 || 0) + dt * TAU * 3.2;
      Object.assign(P, { sg: 1 - .15 * this.aleteo * Math.max(0, -Math.sin(this.fase2)), flap: this.aleteo * .55 * Math.sin(this.fase2), dih: .1 + Math.sin(t * 1.3 + this.fase) * .03, bodyP: .04, roll: -Math.sign(pl.w) * .32, fan: .45, tailP: .02, hy: Math.sign(pl.w) * .25, hp: .25, cuello: 1, legs: 0, droop: 0 });
      this.aplicarPose(dt); return;
    }
    // en vuelo siguiendo una curva
    const v = this.vuelo; v.t += dt; const tau = clamp(v.t / v.dur, 0, 1);
    const u = v.modo === 'irse' ? tau * tau : v.modo === 'llegar' ? 1 - Math.pow(1 - tau, 2) : easeIO(tau);
    const pos = v.curva.getPointAt(clamp(u, 0, 1));
    const vel = pos.clone().sub(this.prev).divideScalar(Math.max(dt, 1e-3)); this.prev.copy(pos);
    this.root.position.copy(pos);
    const vh = Math.hypot(vel.x, vel.z), sp = vel.length();
    if (vh > .25) { const ny = Math.atan2(vel.x, vel.z); let dy = ny - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.yawRate += (dy / Math.max(dt, 1e-3) - this.yawRate) * amort(6, dt); this.yaw += dy * amort(10, dt); }
    let yaw = this.yaw;
    const llegando = v.modo !== 'irse' ? sstep(.72, 1, tau) : 0, saliendo = v.modo !== 'llegar' ? 1 - sstep(0, .22, tau) : 0;
    if (llegando > 0 && this.perch) { let dy = this.perch.yaw - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); yaw += dy * sstep(.8, 1, tau); }
    this.root.rotation.y = yaw;
    const sube = Math.atan2(vel.y, Math.max(vh, .1));
    const aleta = Math.max(saliendo, llegando * .8, sube > .15 ? .8 : .25, sp < 3 ? .7 : 0);
    this.aleteo += (aleta - this.aleteo) * amort(5, dt);
    const frec = lerp(3.4, 2.4, llegando); this.fase2 = (this.fase2 || 0) + dt * TAU * frec;
    const amp = lerp(.6, .85, Math.max(saliendo, llegando)) * this.aleteo;
    Object.assign(P, {
      sg: lerp(1 - .28 * this.aleteo * Math.max(0, -Math.sin(this.fase2)), 1, llegando * .5) * (saliendo > .9 ? lerp(1, .5, (saliendo - .9) * 10) : 1),
      flap: amp * Math.sin(this.fase2), dih: .1, bodyP: -clamp(sube, -.4, .5) * .6 - llegando * .75 - saliendo * .3, roll: clamp(-this.yawRate * .25, -.7, .7) * (1 - llegando),
      fan: lerp(.35, .7, Math.max(llegando, saliendo)), tailP: lerp(.05, .35, llegando), hy: 0, hp: .1, cuello: 1 - llegando * .6, legs: Math.max(llegando > .3 ? sstep(.3, .8, llegando) : 0, saliendo), droop: 0,
    });
    this.aplicarPose(dt);
    if (tau >= 1) {
      if (v.modo === 'irse') { this.estado = 'oculto'; this.root.visible = false; this.vuelo = null; this.onIdo && this.onIdo(); }
      else { this.estado = 'posado'; this.vuelo = null; this.plegado = 1; this.hd.next = this.t + .8; }
    }
  }
  aplicarPose() {
    const P = this.P;
    this.pg.rotation.set(P.bodyP, 0, P.roll);
    for (const al of this.alas) this.ala(al, P);
    this.colaUpd(P);
    // cuello y cabeza
    const ext = P.cuello, cab = V3(0, lerp(.02, .035, ext), lerp(.2, .245, ext));
    this.cabeza.position.copy(cab);
    this.cabeza.rotation.set(-P.bodyP * .85 + P.hp + lerp(.25, 0, ext), P.hy, 0);
    this.cuelloUpd(V3(0, .035, .14), V3(0, .05, lerp(.17, .21, ext)), cab.clone().add(V3(0, -.004, -.006)));
    this.patas.visible = P.legs > .02; this.patas.rotation.x = lerp(-1.4, 0, P.legs); this.patas.position.set(0, lerp(.03, 0, P.legs), lerp(-.07, 0, P.legs));
  }
  ala(al, P) {
    const s = al.s, sg = P.sg, pos = al.geo.attributes.position.array;
    const d = [lerp(-100, 9, sg) * DEG, lerp(70, 5, sg) * DEG, lerp(-102, -9, sg) * DEG];
    const J = [[0, 0]]; [AL.h, AL.a, AL.m].forEach((L, i) => J.push([J[i][0] + L * Math.cos(d[i]), J[i][1] + L * Math.sin(d[i])]));
    const roll = lerp(-1.4, P.dih, sstep(0, .7, sg)) + P.flap - P.droop * .25, cr = Math.cos(roll), sr = Math.sin(roll);
    const psi = s * lerp(.1, 0, sg), cy = Math.cos(psi), sy = Math.sin(psi);
    const ox = s * lerp(.07, .045, sg), oy = lerp(.03, .05, sg), oz = lerp(.08, .05, sg);
    PLUMAS_ALA.forEach((f, k) => {
      const A = J[f.seg], B = J[f.seg + 1], bx = A[0] + (B[0] - A[0]) * f.t, by = A[1] + (B[1] - A[1]) * f.t, bd = d[f.seg];
      const fwd = f.fwd || 0, rx = bx + Math.cos(bd + Math.PI / 2) * fwd, ry = by + Math.sin(bd + Math.PI / 2) * fwd;
      const ang = lerp(f.fold * DEG, bd + f.off * DEG, sg), dx = Math.cos(ang), dy = Math.sin(ang), px = -dy, py = dx;
      const L = f.len * (f.seg === 2 && f.cell < 2 ? lerp(.96, 1, sg) : 1), W = f.wid * (f.cell < 2 ? lerp(.8, 1, sg) : 1);
      for (let r = 0; r < 4; r++) {
        const q = r / 3, cx = rx + dx * L * (q - .08), cyy = ry + dy * L * (q - .08);
        const H = f.layer * lerp(.6, .35, sg) + f.cam * L * .07 * Math.sin(Math.PI * q) - P.flap * .05 * q * q * L * (f.seg === 2 ? 1.6 : .6) - P.droop * .04 * q;
        for (let ss = 0; ss < 2; ss++) {
          const X = cx + px * W * (ss ? .5 : -.5), Y = cyy + py * W * (ss ? .5 : -.5);
          let xb = s * (X * cr - H * sr), yb = X * sr + H * cr, zb = Y;
          const xr = xb * cy + zb * sy, zr = -xb * sy + zb * cy;
          const i = (k * 8 + r * 2 + ss) * 3; pos[i] = xr + ox; pos[i + 1] = yb + oy; pos[i + 2] = zr + oz;
        }
      }
    });
    al.geo.attributes.position.needsUpdate = true; al.geo.computeVertexNormals();
  }
  colaUpd(P) {
    const pos = this.colaGeo.attributes.position.array, tp = P.tailP, back = V3(0, -Math.sin(tp), -Math.cos(tp)), side = V3(1, 0, 0), nrm = V3(0, Math.cos(tp), -Math.sin(tp));
    for (let k = 0; k < 12; k++) {
      const a = (k - 5.5) / 5.5 * P.fan, dir = side.clone().multiplyScalar(Math.sin(a)).addScaledVector(back, Math.cos(a)), wd = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(back, -Math.sin(a));
      const L = .175 - Math.abs(k - 5.5) * .002, root = V3(0, -.004, -.13).addScaledVector(nrm, .0018 * (6 - Math.abs(k - 5.5)));
      for (let r = 0; r < 3; r++) for (let s = 0; s < 2; s++) { const q = r / 2, p = root.clone().addScaledVector(dir, L * q).addScaledVector(wd, (s ? .5 : -.5) * .05).addScaledVector(nrm, .006 * Math.sin(Math.PI * q)); const i = (k * 6 + r * 2 + s) * 3; pos[i] = p.x; pos[i + 1] = p.y; pos[i + 2] = p.z; }
    }
    this.colaGeo.attributes.position.needsUpdate = true; this.colaGeo.computeVertexNormals();
  }
  cuelloUpd(a, b, c) {
    const g = this.cuelloGeo, { seg, rad } = g.userData, pos = g.attributes.position.array, X = V3(1, 0, 0);
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, it = 1 - t, p = V3(it * it * a.x + 2 * it * t * b.x + t * t * c.x, it * it * a.y + 2 * it * t * b.y + t * t * c.y, it * it * a.z + 2 * it * t * b.z + t * t * c.z);
      const T = V3(2 * it * (b.x - a.x) + 2 * t * (c.x - b.x), 2 * it * (b.y - a.y) + 2 * t * (c.y - b.y), 2 * it * (b.z - a.z) + 2 * t * (c.z - b.z)).normalize();
      const N = X.clone().cross(T).normalize(), B = T.clone().cross(N), r = lerp(.03, .0135, Math.pow(t, .8)) * (1 + .08 * Math.sin(t * 19));
      for (let j = 0; j <= rad; j++) { const an = j / rad * TAU, k = (i * (rad + 1) + j) * 3; pos[k] = p.x + r * (Math.cos(an) * N.x * .9 + Math.sin(an) * B.x); pos[k + 1] = p.y + r * (Math.cos(an) * N.y * .9 + Math.sin(an) * B.y); pos[k + 2] = p.z + r * (Math.cos(an) * N.z * .9 + Math.sin(an) * B.z); }
    }
    g.attributes.position.needsUpdate = true; g.computeVertexNormals();
  }
}
const AL_ALT = .14; // altura del centro del cuerpo sobre la percha

/* ============================================================= createPortada */
export async function createPortada(canvas, opts = {}) {
  semilla(20261210);
  const lotsIn = (opts.lots || []).slice().sort((a, b) => a.n - b.n);
  const cb = { sel: opts.onSelect || (() => { }), art: opts.onArtClick || (() => { }), bg: opts.onBackground || (() => { }), piso: opts.onPisoSelect || (() => { }) };
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let reducido = !!(mq && mq.matches);
  const onMQ = e => { reducido = e.matches; }; mq && mq.addEventListener && mq.addEventListener('change', onMQ);
  const getHidden = (Object.getOwnPropertyDescriptor(Document.prototype, 'hidden') || {}).get;
  const tabOculta = () => { try { return getHidden ? getHidden.call(document) : false; } catch (e) { return false; } };
  const vw = () => canvas.clientWidth || window.innerWidth, vh = () => canvas.clientHeight || window.innerHeight;
  const chico = Math.min(window.innerWidth, window.innerHeight) < 700;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, chico ? 1.5 : 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, vw() / vh(), .05, 9500); scene.add(camera);

  /* ---------------------------------------------------------- materiales */
  const tb = texBloque(); await pausa();
  const ttp = texBloqueTope(), tl = texLosa(chico ? 1024 : 2048); await pausa();
  const tc = texConcreto(), tc2 = texConcreto(331), tm = texMadera(), to = texOxido(); await pausa();
  const tt = texTinaco(), tp = texPlastico(), tz = texZinc(); await pausa();
  const rep = (c, r, srgb = true) => texDe(c, { srgb, rep: r });
  const M = {};
  const rB = [1 / 1.2, 1 / 1.2];
  M.bloque = new THREE.MeshStandardMaterial({ map: rep(tb.map, rB), normalMap: rep(tb.normal, rB, false), roughnessMap: rep(tb.rough, rB, false), roughness: 1, normalScale: V2(1.1, 1.1) });
  M.tope = new THREE.MeshStandardMaterial({ map: rep(ttp.map, [1 / 1.2, 1 / .15]), normalMap: rep(ttp.normal, [1 / 1.2, 1 / .15], false), roughnessMap: rep(ttp.rough, [1 / 1.2, 1 / .15], false), roughness: 1 });
  const tSuelto = rep(tb.map, [.25 - 16 / 1024, 1 / 6 - 16 / 1024]); tSuelto.offset.set(.25 + 8 / 1024, 5 / 6 + 8 / 1024);
  const nSuelto = rep(tb.normal, [.25 - 16 / 1024, 1 / 6 - 16 / 1024], false); nSuelto.offset.copy(tSuelto.offset);
  M.bloqueSuelto = new THREE.MeshStandardMaterial({ map: tSuelto, normalMap: nSuelto, roughness: .85 });
  M.losa = new THREE.MeshStandardMaterial({ map: texDe(tl.map, { wrap: false }), normalMap: texDe(tl.normal, { srgb: false, wrap: false }), roughnessMap: texDe(tl.rough, { srgb: false, wrap: false }), roughness: 1 });
  const rC = [1 / .6, 1 / .6];
  M.concreto = new THREE.MeshStandardMaterial({ map: rep(tc.map, rC), normalMap: rep(tc.normal, rC, false), roughnessMap: rep(tc.rough, rC, false), roughness: 1 });
  M.bloqueGris = new THREE.MeshStandardMaterial({ map: rep(tc2.map, [1 / .4, 1 / .4]), normalMap: rep(tc2.normal, [1 / .4, 1 / .4], false), roughness: .95, color: '#a4a39f' });
  M.madera = new THREE.MeshStandardMaterial({ map: rep(tm.map, [1, 1 / .25]), normalMap: rep(tm.normal, [1, 1 / .25], false), roughness: .9 });
  M.oxido = new THREE.MeshStandardMaterial({ map: rep(to.map, [1, 1]), normalMap: rep(to.normal, [1, 1], false), roughness: .82, metalness: .35 });
  M.tinaco = new THREE.MeshStandardMaterial({ map: texDe(tt.map, { rep: [3, 1] }), roughnessMap: texDe(tt.rough, { srgb: false, rep: [3, 1] }), roughness: 1 });
  M.pvc = new THREE.MeshStandardMaterial({ color: '#8f918e', roughness: .5 });
  M.pvcN = new THREE.MeshStandardMaterial({ color: '#c46a2a', roughness: .55 });
  M.cable = new THREE.MeshStandardMaterial({ color: '#111111', roughness: .55 });
  M.alambre = new THREE.MeshStandardMaterial({ color: '#8d8a83', roughness: .35, metalness: .85 });
  M.tubo = new THREE.MeshStandardMaterial({ color: '#7d756c', roughness: .55, metalness: .7, map: rep(to.map, [1, 1]) });
  M.lata = new THREE.MeshStandardMaterial({ map: texDe(texLata(), { wrap: true }), metalness: .7, roughness: .42 });
  M.pet = new THREE.MeshPhysicalMaterial({ color: '#d5ece6', roughness: .1, metalness: 0, transparent: true, opacity: .4, depthWrite: false });
  M.tobo = new THREE.MeshStandardMaterial({ color: '#2d63a8', roughness: .5 });
  M.zinc = new THREE.MeshStandardMaterial({ map: rep(tz.map, [1, 1]), normalMap: rep(tz.normal, [1, 1], false), roughness: .55, metalness: .5 });
  M.estuco = c => new THREE.MeshStandardMaterial({ color: c, map: rep(tc.map, rC), normalMap: rep(tc.normal, rC, false), roughness: .95 });
  M.vidrio = new THREE.MeshStandardMaterial({ color: '#1b1f24', roughness: .15, metalness: .2 });
  M.reja = new THREE.MeshStandardMaterial({ color: '#191919', roughness: .6, metalness: .5 });
  M.rejaB = new THREE.MeshStandardMaterial({ color: '#e8e4dc', roughness: .6, metalness: .2 });
  const plas = { map: rep(tp.map, [4, 4]), normalMap: rep(tp.normal, [4, 4], false), roughnessMap: rep(tp.rough, [4, 4], false) };

  /* ----------------------------------------------- acumulador de geometría */
  const lote = new Map();
  const add = (geo, mat, ...tr) => { if (tr.length) colocar(geo, ...tr); if (!lote.has(mat)) lote.set(mat, []); lote.get(mat).push(geo); return geo; };
  const volcar = (sombra = true, recibe = true, padre = scene) => { const out = []; for (const [mat, geos] of lote) { const me = new THREE.Mesh(merge(geos, !!mat.vertexColors), mat); me.castShadow = sombra; me.receiveShadow = recibe; padre.add(me); out.push(me); } lote.clear(); return out; };

  /* ================================================================ la platabanda */
  const X0 = -4.6, X1 = 4.6, Z0 = -3.0, Z1 = 5.4, PH = 1.0, PT = .15;
  const losaTecho = (() => { const g = new THREE.BoxGeometry(X1 - X0, .2, Z1 - Z0); const losa = new THREE.Mesh(g, [M.concreto, M.concreto, M.losa, M.concreto, M.concreto, M.concreto]); losa.position.set(0, -.1, (Z0 + Z1) / 2); losa.receiveShadow = true; scene.add(losa); return losa; })();
  // muros (parapetos) de bloque y columnas con cabillas
  const tMugre = (() => { const [c, x] = cvs(512, 256); x.fillStyle = '#000'; x.fillRect(0, 0, 512, 256); for (let q = 0; q < 70; q++) { const xx = rr(0, 512), w = rr(3, 18), l = rr(30, 220), g = x.createLinearGradient(0, 0, 0, l); g.addColorStop(0, `rgba(255,255,255,${rr(.25, .6)})`); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(xx, 0, w, l); }
    const g2 = x.createLinearGradient(0, 256, 0, 190); g2.addColorStop(0, 'rgba(255,255,255,.55)'); g2.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g2; x.fillRect(0, 150, 512, 106); return texDe(c, { srgb: false, rep: [1, 1] }); })();
  const mMugre = new THREE.MeshBasicMaterial({ color: '#1c140e', alphaMap: tMugre, transparent: true, opacity: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: false });
  const muro = (x, z, len, h, rotY) => {
    add(wbox(len, h, PT), M.bloque, x, h / 2, z, 0, rotY, 0);
    { const dg = new THREE.Mesh(new THREE.PlaneGeometry(len, h), mMugre); dg.position.set(x + Math.sin(rotY) * (PT / 2 + .003), h / 2, z + Math.cos(rotY) * (PT / 2 + .003)); dg.rotation.y = rotY; dg.renderOrder = 1; scene.add(dg); }
    const top = new THREE.PlaneGeometry(len, PT); uvEsc(top, len, PT); add(top, M.tope, x, h + .002, z, -Math.PI / 2, rotY, 0);
  };
  const zM = Z0 + PT / 2;
  muro(-2.25, zM, 4.3, PH, 0); muro(2.25, zM, 4.3, PH, 0);
  muro(X0 + PT / 2, -.85, 4.0, PH, Math.PI / 2); muro(X0 + PT / 2, 3.35, 3.9, PH, Math.PI / 2);
  muro(X1 - PT / 2, -.85, 4.0, .6, -Math.PI / 2); muro(X1 - PT / 2, 3.35, 3.9, .6, -Math.PI / 2);
  const columnas = [[-4.5, -2.9], [0, -2.9], [4.5, -2.9], [-4.5, 1.25], [4.5, 1.25]];
  const puntas = [];
  semilla(4242);
  columnas.forEach(([cx, cz], ci) => {
    const hc = ci === 2 || ci === 4 ? .72 : 1.16; add(wbox(.22, hc, .22), M.concreto, cx, hc / 2, cz);
    for (const [ox, oz] of [[-.065, -.065], [.065, -.065], [-.065, .065], [.065, .065]]) {
      const L = rr(.45, 1.05), dobla = R() < .3, bx = rr(-1, 1), bz = rr(-1, 1), p0 = V3(cx + ox, hc - .05, cz + oz);
      const pts = [p0, p0.clone().add(V3(0, L * .35, 0)), p0.clone().add(V3(bx * .02, L * .7, bz * .02)), dobla ? p0.clone().add(V3(bx * .22, L * .85, bz * .22)) : p0.clone().add(V3(bx * .05, L, bz * .05))];
      const c = new THREE.CatmullRomCurve3(pts), g = new THREE.TubeGeometry(c, 18, .0068, 6, false); uvEsc(g, c.getLength() / .15, 1); add(g, M.oxido);
      if (!dobla) puntas.push(pts[3]);
      // amarre de alambre
      const am = new THREE.TorusGeometry(.012, .0012, 4, 10); add(am, M.alambre, p0.x, hc + .04, p0.z, Math.PI / 2, 0, 0);
    }
  });
  // potes en las puntas de las cabillas: latas y botellas viejas
  puntas.forEach((p, i) => {
    if (i % 3 === 1) { const g = new THREE.CylinderGeometry(.033, .034, .12, 18); add(g, M.lata, p.x, p.y - .02, p.z, Math.PI + rr(-.15, .15), rr(0, TAU), rr(-.1, .1)); }
    else if (i % 5 === 0) {
      const pr = [V2(.001, 0), V2(.012, 0), V2(.013, .03), V2(.03, .07), V2(.034, .1), V2(.034, .24), V2(.032, .26), V2(.001, .262)];
      const g = new THREE.LatheGeometry(pr, 16); add(g, M.pet, p.x, p.y + .06, p.z, Math.PI, 0, rr(-.1, .1));
    }
  });
  // tinaco negro sobre bloques
  const TX = -3.5, TZ = -1.75;
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) add(wbox(.4, .2, .4), M.bloqueGris, TX - .21 + a * .42, .1 + c * .2, TZ - .21 + b * .42, 0, rr(-.05, .05), 0);
  {
    const pr = [V2(0, 0), V2(.48, 0), V2(.53, .015), V2(.55, .05)];
    for (let y = .07; y <= 1.07; y += .018) { const rib = Math.pow(Math.abs(Math.cos((y - .07) / .125 * Math.PI)), 10); pr.push(V2(.55 + .016 * rib, y)); }
    for (let a = 1; a <= 10; a++) { const t = a / 10; pr.push(V2(.55 - .3 * Math.pow(t, 1.6), 1.07 + .2 * Math.sin(t * Math.PI / 2))); }
    pr.push(V2(.24, 1.29));
    const g = new THREE.LatheGeometry(pr, 56); const me = new THREE.Mesh(g, M.tinaco); me.position.set(TX, .4, TZ); me.castShadow = me.receiveShadow = true; scene.add(me);
    const tp1 = [V2(0, .07), V2(.2, .07), V2(.23, .06)]; for (let y = .055; y >= 0; y -= .006) pr.length && tp1.push(V2(.25 + .006 * (Math.round(y / .006) % 2), y)); tp1.push(V2(.22, 0));
    const tapa = new THREE.Mesh(new THREE.LatheGeometry(tp1, 40), M.tinaco); tapa.position.set(TX, .4 + 1.27, TZ); tapa.castShadow = true; scene.add(tapa);
    // tubería de PVC del tinaco al borde
    const path = new THREE.CurvePath(); const pa = [V3(TX + .45, .55, TZ + .3), V3(TX + .62, .55, TZ + .3), V3(TX + .62, .04, TZ + .3), V3(TX + .62, .04, TZ + 1.4), V3(X0 + .3, .04, TZ + 1.4)];
    for (let i = 0; i < pa.length - 1; i++) path.add(new THREE.LineCurve3(pa[i], pa[i + 1]));
    add(new THREE.TubeGeometry(path, 40, .017, 8, false), M.pvc);
    add(new THREE.CylinderGeometry(.03, .03, .06, 12), M.pvcN, TX + .62, .55, TZ + .3); add(new THREE.CylinderGeometry(.028, .028, .05, 12), M.pvcN, TX + .62, .04, TZ + 1.4, Math.PI / 2, 0, 0);
  }
  // tobo azul
  { const pr = [V2(0, .005), V2(.13, 0), V2(.135, .01), V2(.16, .28), V2(.168, .285), V2(.165, .3), V2(.152, .29), V2(.125, .02), V2(0, .02)]; add(new THREE.LatheGeometry(pr, 28), M.tobo, -2.55, 0, -2.25, 0, 0, .02); }
  // pila de bloques rojos para el piso que viene
  semilla(77);
  for (let c = 0; c < 4; c++) for (let a = 0; a < (c < 3 ? 3 : 1); a++) add(new THREE.BoxGeometry(.3, .2, .15), M.bloqueSuelto, 3.45 + a * .155 * (c % 2 ? 1 : 1), .1 + c * .2, -2.3 + (c % 2) * .02, 0, Math.PI / 2 + rr(-.06, .06), 0);
  for (let a = 0; a < 3; a++) add(new THREE.BoxGeometry(.3, .2, .15), M.bloqueSuelto, 3.95, .1 + a * .2, -1.95 + a * .01, 0, rr(-.05, .05), 0);
  // tendedero: dos tubos y alambre con ropa
  const T1 = V3(4.15, 0, 2.6), T2 = V3(3.2, 0, -2.25), TH = 1.86;
  for (const p of [T1, T2]) { add(new THREE.CylinderGeometry(.022, .024, TH + .05, 10), M.tubo, p.x, (TH + .05) / 2, p.z); add(new THREE.CylinderGeometry(.06, .07, .05, 12), M.concreto, p.x, .025, p.z); }
  const alambre = (y0, dz) => { const pts = []; for (let i = 0; i <= 20; i++) { const t = i / 20; const p = T1.clone().lerp(T2, t); p.y = y0 - .09 * Math.sin(t * Math.PI); p.x += dz; pts.push(p); } return new THREE.CatmullRomCurve3(pts); };
  const cuerda = alambre(TH - .03, 0), cuerda2 = alambre(TH - .2, .0);
  add(new THREE.TubeGeometry(cuerda, 60, .0022, 5, false), M.alambre); add(new THREE.TubeGeometry(cuerda2, 60, .0022, 5, false), M.alambre);
  volcar(true, true);

  // ropa tendida (vértices animados por el viento)
  const ropa = [];
  {
    const piezas = [['sabana', .13], ['jean', .36], ['franela', .52], ['toalla', .66], ['camisa', .8]];
    const dirW = T2.clone().sub(T1).setY(0).normalize(), nrm = V3(-dirW.z, 0, dirW.x);
    piezas.forEach(([tipo, t], i) => {
      const r = texRopa(tipo), tx = texDe(r.c, { wrap: false });
      const mat = new THREE.MeshStandardMaterial({ map: tx, alphaTest: .5, side: THREE.DoubleSide, roughness: .95 });
      const g = new THREE.PlaneGeometry(r.w, r.h, 10, 12); g.translate(0, -r.h / 2, 0);
      const me = new THREE.Mesh(g, mat); me.castShadow = me.receiveShadow = true;
      const c = cuerda.getPointAt(t); me.position.copy(c).add(V3(0, .005, 0)); me.lookAt(c.clone().add(nrm)); scene.add(me);
      ropa.push({ me, g, base: Float32Array.from(g.attributes.position.array), h: r.h, ph: i * 1.7, k: tipo === 'sabana' ? .7 : 1 });
      // ganchos
      for (const s of [-.42, .42]) { const gch = new THREE.Mesh(new THREE.BoxGeometry(.012, .06, .02), new THREE.MeshStandardMaterial({ color: ['#c8342b', '#2b7bc8', '#e0c23a'][i % 3], roughness: .5 })); gch.position.copy(cuerda.getPointAt(clamp(t + s * r.w / cuerda.getLength(), 0, 1))).add(V3(0, -.015, 0)); gch.castShadow = true; scene.add(gch); }
    });
  }

  /* ------------------------------------------------ poste, cables y bombillos */
  const POSTE = V3(-6.3, 0, -1.2);
  add(tubo(new THREE.LineCurve3(V3(POSTE.x, -9.5, POSTE.z), V3(POSTE.x, 4.6, POSTE.z)), 4, 10, t => lerp(.14, .09, t)), M.concreto);
  add(wbox(1.2, .1, .1), M.madera, POSTE.x, 4.35, POSTE.z, 0, .3, 0);
  const cat = (a, b, sag, n = 30) => { const pts = []; for (let i = 0; i <= n; i++) { const t = i / n, p = a.clone().lerp(b, t); p.y -= sag * 4 * t * (1 - t); pts.push(p); } return new THREE.CatmullRomCurve3(pts); };
  const cables = [[V3(-6.8, 4.35, -1.4), V3(-40, 2, -70), 1.6], [V3(-5.8, 4.35, -1.0), V3(30, 3, -90), 2.2], [V3(-6.3, 4.3, -1.2), V3(-4.5, 1.6, -2.9), .25], [V3(-6.5, 4.2, -1.3), V3(-60, 1, 30), 1.8], [V3(-6.1, 4.4, -1.1), V3(70, 6, -40), 2.6]];
  cables.forEach(([a, b, s]) => add(new THREE.TubeGeometry(cat(a, b, s), 60, .009, 5, false), M.cable));
  // cable de bombillos sobre las gaveras
  const cableB = cat(V3(-4.5, 2.05, -2.6), V3(T2.x, TH - .02, T2.z), .35);
  add(new THREE.TubeGeometry(cableB, 50, .005, 5, false), M.cable);
  const bombillos = [];
  const mVidrioB = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffb45c', emissiveIntensity: 0, roughness: .2 });
  for (const t of [.36, .66]) {
    const p = cableB.getPointAt(t);
    add(new THREE.CylinderGeometry(.003, .003, .22, 4), M.cable, p.x, p.y - .11, p.z);
    add(new THREE.CylinderGeometry(.018, .02, .05, 12), M.cable, p.x, p.y - .24, p.z);
    const b = new THREE.Mesh(new THREE.SphereGeometry(.032, 16, 12), mVidrioB); b.position.set(p.x, p.y - .29, p.z); scene.add(b);
    bombillos.push(b.position.clone());
  }
  volcar(true, true);

  /* ============================================================ casas vecinas */
  semilla(9090);
  const vecinas = [];
  const casa = (cx, cz, w, d, pisos, pintada, techo) => {
    const y0 = alturaT(cx, cz) - 1.5, H = pisos * 2.8 + 1.5, top = y0 + H, matPared = pintada ? M.estuco(pintada) : M.bloque;
    add(wbox(w, H, d), matPared, cx, y0 + H / 2, cz);
    for (const [ex, ez] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(wbox(.26, H + .05, .26), M.concreto, cx + ex * (w / 2 - .1), y0 + H / 2, cz + ez * (d / 2 - .1));
    for (let p = 1; p <= pisos; p++) { const y = y0 + 1.5 + p * 2.8 - .12; add(wbox(w + .06, .26, d + .06), M.concreto, cx, y, cz); }
    for (let p = 0; p < pisos; p++) {
      const nv = w > 6 ? 2 : 1; for (let q = 0; q < nv; q++) {
        const wx = cx + (nv === 1 ? rr(-.8, .8) : (q ? 1 : -1) * w * .23), wy = y0 + 1.5 + p * 2.8 + 1.35, wz = cz + d / 2 + .005;
        add(wbox(1.1, 1.0, .04), M.vidrio, wx, wy, wz - .03);
        const mr = R() < .5 ? M.reja : M.rejaB; for (let k = -4; k <= 4; k++) add(wbox(.018, 1.02, .018), mr, wx + k * .125, wy, wz + .01); for (const yy of [-.3, .3]) add(wbox(1.12, .02, .02), mr, wx, wy + yy, wz + .01);
        add(wbox(1.25, .05, .1), M.concreto, wx, wy - .55, wz);
      }
    }
    if (techo === 'zinc') { add(wbox(w + .5, .03, d + .5), M.zinc, cx, top + .35, cz, .1, 0, 0); for (let k = 0; k < 6; k++) add(new THREE.BoxGeometry(.35, .2, .15), M.bloqueSuelto, cx + rr(-w / 2, w / 2), top + .55, cz + rr(-d / 2, d / 2), 0, rr(0, 3), 0); }
    else {
      add(wbox(w, .7, .15), M.bloque, cx, top + .35, cz + d / 2 - .075); add(wbox(.15, .7, d), M.bloque, cx - w / 2 + .075, top + .35, cz);
      if (techo === 'tinaco') { const g = new THREE.CylinderGeometry(.5, .52, 1.15, 24); add(g, M.tinaco, cx + w * .25, top + .6, cz - d * .2); }
      for (let k = 0; k < 4; k++) { const p0 = V3(cx + (k % 2 ? 1 : -1) * (w / 2 - .1), top, cz + (k < 2 ? 1 : -1) * (d / 2 - .1)); const c = new THREE.CatmullRomCurve3([p0, p0.clone().add(V3(0, .5, 0)), p0.clone().add(V3(rr(-.1, .1), .9, rr(-.1, .1)))]); add(new THREE.TubeGeometry(c, 8, .008, 5, false), M.oxido); }
    }
    vecinas.push({ cx, cz, w, d });
  };
  casa(-13.5, -4, 8, 9, 4, null, 'tinaco'); casa(-12, -16, 7, 8, 3, '#d9c7a1', 'losa'); casa(-23, -12, 7, 7, 4, null, 'zinc');
  casa(12.5, -5, 7, 8, 3, '#b9cfc4', 'tinaco'); casa(13, -17, 8, 7, 4, null, 'losa'); casa(23, -9, 6, 8, 3, '#e2b8a0', 'zinc');
  casa(-4, -15, 7, 7, 2, null, 'zinc'); casa(5, -17, 8, 7, 3, '#cfd3d8', 'losa'); casa(-1, -28, 9, 8, 3, null, 'tinaco'); casa(14, -32, 7, 8, 4, '#d6c08a', 'zinc'); casa(-15, -33, 8, 8, 4, null, 'losa');
  casa(-30, -24, 8, 8, 3, '#c9a9a0', 'tinaco'); casa(28, -26, 8, 8, 4, null, 'losa');
  volcar(false, false);

  /* ============================================================ el barrio lejano */
  const niebla = new THREE.Fog('#d9c2a6', 25, 1050); scene.fog = niebla;
  const mBarrio = [];
  const conUV = (mat, esTecho) => {
    mat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      #ifdef USE_MAP
        vec3 scB = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vec3 lpB = (position + 0.5) * scB; vec3 anB = abs(normal);
        vec2 qB = anB.x > .5 ? vec2(lpB.z, lpB.y) : (anB.z > .5 ? vec2(lpB.x, lpB.y) : vec2(lpB.x, lpB.z));
        float hhB = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        vMapUv = qB / ${esTecho ? '6.0' : '3.0'} + vec2(floor(hhB * 2.0) * 0.5, 0.0);
        vAOB = ${esTecho ? '0.92' : 'mix(0.42, 1.0, smoothstep(3.0, 7.5, lpB.y)) * mix(1.0, 0.8, step(0.5, anB.y) * 0.0)'};
      #endif`).replace('void main() {', 'varying float vAOB;\nvoid main() {');
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'varying float vAOB;\nvoid main() {').replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= vAOB;');
    };
    mat.customProgramCacheKey = () => 'barrio' + (esTecho ? 't' : 'f');
    return mat;
  };
  const tfR = texDe(texFachada(false)), tfP = texDe(texFachada(true));
  const mFachR = conUV(new THREE.MeshStandardMaterial({ map: tfR, roughness: .92 }), false), mFachP = conUV(new THREE.MeshStandardMaterial({ map: tfP, roughness: .9 }), false);
  const mTecho = conUV(new THREE.MeshStandardMaterial({ map: rep(tc.map, [1, 1]), roughness: .95, color: '#b5afa5' }), true);
  const geoCasa = new THREE.BoxGeometry(1, 1, 1);
  const lejos = { r: [], p: [], zinc: [], tin: [], arb: [], ven: [], luz: [] };
  semilla(5150);
  const paso = chico ? 9.5 : 7.8;
  for (let d = 30; d < 700; d += paso) for (let x = -620; x < 620; x += paso) {
    const px = x + rr(-2.5, 2.5), pd = d + rr(-2.5, 2.5);
    if (pd < 40 && Math.abs(px) < 36) continue;
    const veg = fbm(px * .01, pd * .01, 3, 0, 88), queb = Math.abs(px - 40 * Math.sin(pd * .012) - 60) < 10 && pd < 380;
    if (veg > .63 - pd * .00006 || queb || (pd > 560 && R() < (pd - 560) / 160)) { if (R() < .55) lejos.arb.push([px, pd]); continue; }
    if (R() < .06) continue;
    const w = rr(4.5, 8.5), dd = rr(5, 9), pisos = R() < .25 ? 1 : R() < .6 ? 2 : R() < .85 ? 3 : 4, y0 = alturaT(px, -pd), H = pisos * 2.9 + 4;
    const item = { x: px, z: -pd, w, d: dd, H, y: y0 - 4 + H / 2, yaw: rr(-.16, .16), pisos, top: y0 + pisos * 2.9 };
    if (R() < .45) { item.c = new THREE.Color().setHSL(rr(0, 1), rr(.15, .4), rr(.55, .75)); if (R() < .3) item.c.setHSL(rr(.08, .15), .5, .72); lejos.p.push(item); } else { item.c = new THREE.Color().setScalar(rr(.7, .98)); lejos.r.push(item); }
    if (R() < .35) lejos.zinc.push(item); else if (R() < .45) lejos.tin.push(item);
    if (R() < .3) lejos.ven.push(item);
    if (R() < .08) lejos.luz.push(item);
  }
  const mt = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = V3(1, 1, 1), ps = V3(), ejeY = V3(0, 1, 0);
  const instanciar = (items, geo, mat, fn) => { const im = new THREE.InstancedMesh(geo, mat, items.length); items.forEach((it, i) => { const r = fn(it, i); mt.compose(ps.set(r[0], r[1], r[2]), qt.setFromAxisAngle(ejeY, r[3] || 0), sc.set(r[4], r[5], r[6])); im.setMatrixAt(i, mt); if (r[7]) im.setColorAt(i, r[7]); }); im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; scene.add(im); return im; };
  for (const [items, mF] of [[lejos.r, mFachR], [lejos.p, mFachP]]) instanciar(items, geoCasa, [mF, mF, mTecho, mTecho, mF, mF], it => [it.x, it.y, it.z, it.yaw, it.w, it.H, it.d, it.c]);
  instanciar(lejos.zinc, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map: rep(tz.map, [1, 1]), roughness: .6, metalness: .4 }), it => [it.x, it.top + .45, it.z, it.yaw, it.w + .5, .08, it.d + .5, new THREE.Color().setScalar(rr(.6, 1.1))]);
  instanciar(lejos.tin, new THREE.CylinderGeometry(.55, .55, 1.2, 10), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .6 }), it => [it.x + it.w * .2, it.top + .6, it.z - it.d * .2, 0, 1, 1, 1, new THREE.Color(R() < .7 ? '#1a1a1a' : '#2a5c9a')]);
  {
    const ga = new THREE.SphereGeometry(1, 12, 8), p = ga.attributes.position; for (let i = 0; i < p.count; i++) { const v = V3(p.getX(i), p.getY(i), p.getZ(i)); const k = 1 + (fbm(v.x * 1.6 + v.z * .9 + 5, v.y * 1.6 - v.z * .7 + 5, 3, 0, 9) - .5) * .9; v.multiplyScalar(k); p.setXYZ(i, v.x, v.y * .78, v.z); } ga.computeVertexNormals();
    instanciar(lejos.arb, ga, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .95, map: texDe(texHojas(), { rep: [3, 2] }) }), ([x, d]) => { const s = rr(2.5, 6.5); return [x, alturaT(x, -d) + s * .6, -d, rr(0, 6), s, s, s, new THREE.Color().setHSL(rr(.18, .28), rr(.25, .42), rr(.1, .2))]; });
  }
  // ventanas encendidas de noche
  const mVent = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb868').multiplyScalar(2.2), fog: true, toneMapped: true });
  const vent = instanciar(lejos.ven.concat(lejos.ven.slice(0, Math.floor(lejos.ven.length * .5))), new THREE.PlaneGeometry(1, .85), mVent, (it, i) => { const fl = Math.floor(rr(0, it.pisos)), ox = rr(-.3, .3) * it.w, cy = Math.cos(it.yaw), sy = Math.sin(it.yaw); return [it.x + ox * cy + (it.d / 2 + .06) * sy, it.top - (fl + .55) * 2.9, it.z - ox * sy + (it.d / 2 + .06) * cy, it.yaw, 1, 1, 1, new THREE.Color().setScalar(rr(.4, 1.2))]; });
  vent.visible = false;
  // faroles (puntos de sodio)
  const lzP = []; lejos.luz.forEach(it => lzP.push(it.x + rr(-4, 4), it.top - rr(2, 6), it.z + it.d / 2 + 1)); for (let q = 0; q < 160; q++) { const x = rr(-500, 500), d = rr(60, 650); lzP.push(x, alturaT(x, -d) + 5, -d); }
  const gLz = new THREE.BufferGeometry(); gLz.setAttribute('position', new THREE.Float32BufferAttribute(lzP, 3));
  const faroles = new THREE.Points(gLz, new THREE.PointsMaterial({ color: new THREE.Color('#ffa24a').multiplyScalar(3), size: chico ? 2.2 : 3, sizeAttenuation: false, fog: false })); faroles.visible = false; scene.add(faroles);
  // terreno
  {
    const g = new THREE.PlaneGeometry(2000, 960, 160, 96); g.rotateX(-Math.PI / 2); g.translate(0, 0, -480 - 6);
    const p = g.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, alturaT(x, z) - .6); const veg = fbm(x * .01, -z * .01, 3, 0, 88), t = sstep(.5, .66, veg); const c = new THREE.Color().setRGB(lerp(.2, .07, t), lerp(.17, .11, t), lerp(.12, .05, t)); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
  }
  // El Ávila
  const avU = { uHaze: { value: new THREE.Color() }, uK: { value: .6 } };
  {
    const g = new THREE.PlaneGeometry(30000, 5200, 300, 52); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), zz = p.getZ(i);
      const cresta = 1850 + 420 * (fbm(x * .00035 + 2, 1.3, 4, 0, 55) - .5) + 330 * Math.exp(-Math.pow((x + 1900) / 650, 2)) + 300 * Math.exp(-Math.pow((x + 600) / 560, 2)) - 700 * sstep(6000, 14000, Math.abs(x));
      const perfil = Math.pow(1 - sstep(0, 2600, Math.abs(zz)), zz > 0 ? 1.15 : 1.4), cana = (fbm(x * .003, zz * .0015, 4, 0, 56) - .5) * 260 * perfil;
      p.setY(i, cresta * perfil + cana - 160);
      const t = clamp(.35 + (fbm(x * .002, zz * .002, 3, 0, 57) - .5) * 1.6 + (fbm(x * .01, zz * .01, 2, 0, 58) - .5) * .6, 0, 1); col[i * 3] = lerp(.035, .13, t); col[i * 3 + 1] = lerp(.07, .12, t); col[i * 3 + 2] = lerp(.03, .07, t);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, fog: false });
    mat.onBeforeCompile = sh => { sh.uniforms.uHaze = avU.uHaze; sh.uniforms.uK = avU.uK; sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform vec3 uHaze; uniform float uK;\nvoid main() {').replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, uK);'); };
    const av = new THREE.Mesh(g, mat); av.position.set(600, 0, -7000); scene.add(av);
  }
  await pausa();

  /* ======================================================= cielo, luces, ambiente */
  const cieloU = { uSun: { value: V3(0, 1, 0) }, uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGnd: { value: new THREE.Color() }, uSunC: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() }, uNubeL: { value: new THREE.Color() }, uNubeS: { value: new THREE.Color() }, uNoche: { value: 0 }, uNubes: { value: 1 }, uDisco: { value: 28 } };
  const cieloMat = new THREE.ShaderMaterial({ uniforms: cieloU, vertexShader: CIELO_VS, fragmentShader: CIELO_FS, side: THREE.BackSide, depthWrite: false, fog: false });
  const cielo = new THREE.Mesh(new THREE.SphereGeometry(8800, 48, 24), cieloMat); cielo.renderOrder = -10; cielo.frustumCulled = false; scene.add(cielo);
  const sol = new THREE.DirectionalLight('#ffffff', 3); sol.castShadow = true;
  sol.shadow.mapSize.set(chico ? 1024 : 2048, chico ? 1024 : 2048);
  Object.assign(sol.shadow.camera, { left: -6.5, right: 6.5, top: 6.5, bottom: -6.5, near: 1, far: 40 }); sol.shadow.bias = -.0004; sol.shadow.normalBias = .025; sol.shadow.radius = 3;
  sol.target.position.set(0, 0, -.5); scene.add(sol, sol.target);
  const hemi = new THREE.HemisphereLight('#c6d6ea', '#7a5e48', .35); scene.add(hemi);
  const foco = new THREE.SpotLight('#ffb35e', 0, 9, 1.15, .9, 1.6); foco.position.copy(bombillos[0]).y -= .04; foco.target.position.set(-.2, .4, -2.5); foco.castShadow = true; foco.shadow.autoUpdate = false; foco.shadow.mapSize.set(1024, 1024); foco.shadow.bias = -.0006; scene.add(foco, foco.target);
  const foco2 = new THREE.PointLight('#ffb35e', 0, 7, 1.6); foco2.position.copy(bombillos[1]).y -= .04; scene.add(foco2);
  const luzObra = new THREE.PointLight('#fff6ea', 0, 2.2, 2); camera.add(luzObra); luzObra.position.set(.25, .35, .1);
  // bombillo del cuarto donde está la cámara al bajar por el rancho (una sola luz que se muda de piso; apagada en la azotea)
  const bombillo = new THREE.PointLight('#ffb766', 0, 9, 1.7); bombillo.position.set(0, -60, 0); scene.add(bombillo);
  let hemiBase = .35, expoBase = 1, bombBase = 0, mezclarPisos = null;
  // entorno PBR generado del propio cielo
  const pmrem = new THREE.PMREMGenerator(renderer);
  const ponerCielo = (A, t = 1) => {
    const s = V3(...A.sol).normalize(); cieloU.uSun.value.copy(s);
    for (const [k, v] of [['uZen', 'zen'], ['uHor', 'hor'], ['uGnd', 'gnd'], ['uSunC', 'solC'], ['uHaze', 'haze'], ['uNubeL', 'nubeL'], ['uNubeS', 'nubeS']]) cieloU[k].value.copy(colorDe(A[v]));
    cieloU.uNoche.value = A.noche; cieloU.uNubes.value = A.nubes; cieloU.uDisco.value = A.disco;
  };
  const envDe = A => { ponerCielo(A); const es = new THREE.Scene(); const c2 = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), cieloMat); es.add(c2); const rt = pmrem.fromScene(es, .03, .1, 200); c2.geometry.dispose(); return rt; };
  const envT = envDe(ANIMO.tarde), envN = envDe(ANIMO.noche); pmrem.dispose();
  scene.environment = envT.texture;
  const mezclar = (k) => { // 0 tarde, 1 noche
    const A = ANIMO.tarde, B = ANIMO.noche, cl = (a, b) => colorDe(a).lerp(colorDe(b), k);
    cieloU.uSun.value.copy(V3(...A.sol).normalize().lerp(V3(...B.sol).normalize(), k).normalize());
    for (const [u, v] of [['uZen', 'zen'], ['uHor', 'hor'], ['uGnd', 'gnd'], ['uSunC', 'solC'], ['uHaze', 'haze'], ['uNubeL', 'nubeL'], ['uNubeS', 'nubeS']]) cieloU[u].value.copy(cl(A[v], B[v]));
    cieloU.uNoche.value = k; cieloU.uNubes.value = lerp(A.nubes, B.nubes, k); cieloU.uDisco.value = lerp(A.disco, B.disco, k);
    sol.color.set(A.luz[0]).lerp(new THREE.Color(B.luz[0]), k); sol.intensity = lerp(A.luz[1], B.luz[1], k);
    sol.position.copy(cieloU.uSun.value).multiplyScalar(22).add(sol.target.position);
    hemi.color.set(A.hemi[0]).lerp(new THREE.Color(B.hemi[0]), k); hemi.groundColor.set(A.hemi[1]).lerp(new THREE.Color(B.hemi[1]), k); hemi.intensity = hemiBase = lerp(A.hemi[2], B.hemi[2], k);
    renderer.toneMappingExposure = expoBase = lerp(A.expo, B.expo, k);
    niebla.color.set(A.niebla).lerp(new THREE.Color(B.niebla), k);
    avU.uHaze.value.copy(colorDe(A.aviH).lerp(colorDe(B.aviH), k)); avU.uK.value = lerp(.46, .78, k);
    const bb = sstep(.3, 1, k); foco.intensity = 4.2 * bb; foco2.intensity = 2.4 * bb; mVidrioB.emissiveIntensity = 7 * bb; foco.shadow.autoUpdate = bb > .05; if (bb > .05) foco.shadow.needsUpdate = true;
    vent.visible = faroles.visible = k > .35; mVent.color.set('#ffb868').multiplyScalar(2.4 * sstep(.35, 1, k));
    scene.environment = k < .5 ? envT.texture : envN.texture;
    bombBase = lerp(1.1, 4.2, sstep(.2, 1, k)); if (mezclarPisos) mezclarPisos(k);
  };
  let animo = 0, animoObj = 0, animoHecho = 0; mezclar(0);

  /* ========================================================== gaveras y obras */
  const geoGav = (() => {
    const L = .5, Wd = .33, Hh = .3, parts = [];
    const anillo = (ow, od, iw, idp, r1, r2, h, y) => { const s = rectRedondo(ow, od, r1); s.holes.push(rectRedondoPath(iw, idp, r2)); const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelThickness: .002, bevelSize: .002, bevelSegments: 1, curveSegments: 4 }); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; };
    parts.push(anillo(L, Wd, L - .034, Wd - .034, .028, .016, .026, Hh - .028), anillo(L - .006, Wd - .006, L - .024, Wd - .024, .024, .012, .013, .14), anillo(L - .01, Wd - .01, L - .028, Wd - .028, .022, .01, .02, .002));
    for (const ex of [-1, 1]) for (const ez of [-1, 1]) parts.push(colocar(wbox(.03, Hh - .04, .03), ex * (L / 2 - .018), Hh / 2, ez * (Wd / 2 - .018)));
    for (const ez of [-1, 1]) { for (let k = 1; k <= 10; k++) parts.push(colocar(wbox(.011, Hh - .05, .008), -L / 2 + .035 + k * (L - .07) / 11, Hh / 2, ez * (Wd / 2 - .006))); for (const y of [.075, .215]) parts.push(colocar(wbox(L - .04, .009, .008), 0, y, ez * (Wd / 2 - .006))); }
    for (const ex of [-1, 1]) {
      for (let k = 1; k <= 5; k++) parts.push(colocar(wbox(.008, .17, .011), ex * (L / 2 - .006), .105, -Wd / 2 + .03 + k * (Wd - .06) / 6));
      parts.push(colocar(wbox(.008, .012, Wd - .03), ex * (L / 2 - .006), .196, 0));
      for (const ez of [-1, 1]) parts.push(colocar(wbox(.008, .06, .075), ex * (L / 2 - .006), .228, ez * .118));
    }
    for (let k = 0; k <= 7; k++) parts.push(colocar(wbox(L - .03, .01, .008), 0, .012, -Wd / 2 + .02 + k * (Wd - .04) / 7));
    for (let k = 0; k <= 11; k++) parts.push(colocar(wbox(.008, .01, Wd - .03), -L / 2 + .02 + k * (L - .04) / 11, .012, 0));
    const g = merge(parts);
    pintarColor(g, (x, y, z) => { const arriba = sstep(0, -Wd / 2, z), abajo = sstep(.02, Wd / 2, z), n = h2(Math.round(x * 60), Math.round(y * 60) + Math.round(z * 60) * 31, 5); const k = 1 + .16 * arriba - .22 * abajo * (.5 + n) - .05 * n; return [k * 1.02, k, k * .98]; });
    return g;
  })();
  const S = .27, DEP = .022; // obra de 27 × 27 cm
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const obras = [];
  const texDeImg = (img) => { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANISO; t.needsUpdate = true; return t; };
  const tiraBorde = (img, lado) => {
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, f = .025;
    const [c, x] = lado === 'x' ? cvs(32, 256) : cvs(256, 32);
    try { if (lado === 'x') x.drawImage(img, W * (1 - f), 0, W * f, H, 0, 0, 32, 256); else x.drawImage(img, 0, 0, W, H * f, 0, 0, 256, 32); } catch (e) { x.fillStyle = '#e8e0d0'; x.fillRect(0, 0, 256, 256); }
    x.fillStyle = 'rgba(0,0,0,.12)'; x.fillRect(0, 0, 256, 256); return texDeImg(c);
  };
  semilla(606);
  lotsIn.forEach(l => {
    const grupo = new THREE.Group(); scene.add(grupo);
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(l.color || '#FF5500'), roughness: 1, vertexColors: true, ...plas });
    const caja = new THREE.Mesh(geoGav, mat); caja.rotation.x = Math.PI / 2; caja.position.set(0, .165, -.15); caja.castShadow = caja.receiveShadow = true; grupo.add(caja);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(.52, .4, .32), hitMat); hit.position.set(0, .19, 0); hit.userData.lot = l.n; grupo.add(hit);
    const tf = texDeImg(l.front), tb2 = texDeImg(l.back), tx = tiraBorde(l.front, 'x'), ty = tiraBorde(l.front, 'y');
    const mF = new THREE.MeshStandardMaterial({ map: tf, roughness: .62, emissive: '#ffffff', emissiveMap: tf, emissiveIntensity: .05 });
    const mB = new THREE.MeshStandardMaterial({ map: tb2, roughness: .85, emissive: '#ffffff', emissiveMap: tb2, emissiveIntensity: 0 });
    const mX = new THREE.MeshStandardMaterial({ map: tx, roughness: .7 }), mY = new THREE.MeshStandardMaterial({ map: ty, roughness: .7 });
    const cuadro = new THREE.Mesh(new THREE.BoxGeometry(S, S, DEP), [mX, mX, mY, mY, mF, mB]); cuadro.castShadow = cuadro.receiveShadow = true; cuadro.userData.lot = l.n;
    const pivote = new THREE.Group(); pivote.add(cuadro); scene.add(pivote);
    const slot = new THREE.Object3D(); slot.position.set(rr(-.03, .03), .016 + S / 2 * Math.cos(8 * DEG), .015); slot.rotation.x = -8 * DEG; grupo.add(slot);
    obras.push({ n: l.n, grupo, caja, hit, cuadro, pivote, slot, mF, mB, a: 0, aObj: 0, flip: 0, flipObj: 0, zoom: 1, pan: V2(0, 0), shift: V2(0, 0), lado: 'front' });
  });
  const obraDe = n => obras.find(o => o.n === n);

  // soportes: tablas sobre bloques de concreto (una variante por disposición)
  const soportes = { ancho: new THREE.Group(), alto: new THREE.Group() }; scene.add(soportes.ancho, soportes.alto);
  semilla(31);
  const XS = [-1.55, -.99, -.43, .43, .99, 1.55], ZF = -2.5;
  for (const gx of [-1, 1]) {
    add(wbox(1.78, .028, .34), M.madera, gx * .99, .414, ZF, 0, rr(-.01, .01), 0);
    for (const k of [-1, 0, 1]) for (let c = 0; c < 2; c++) add(wbox(.4, .2, .15), M.bloqueGris, gx * .99 + k * .72, .1 + c * .2, ZF + rr(-.03, .03), 0, Math.PI / 2 + rr(-.05, .05), 0);
  }
  volcar(true, true, soportes.ancho);
  add(wbox(1.75, .028, .34), M.madera, 0, .214, -2.33, 0, 0, 0); for (const k of [-.75, 0, .75]) add(wbox(.4, .2, .15), M.bloqueGris, k, .1, -2.33, 0, Math.PI / 2, 0);
  add(wbox(1.8, .03, .34), M.madera, 0, .94, -2.68, 0, 0, 0); for (const k of [-.88, .88]) for (let c = 0; c < 5; c++) add(wbox(.4, .19, .15), M.bloqueGris, k, .095 + c * .19, -2.68, 0, Math.PI / 2 + rr(-.04, .04), 0);
  for (let c = 0; c < 4; c++) add(wbox(.4, .19, .15), M.bloqueGris, 0, .1 + .095 + c * .19, -2.72, 0, Math.PI / 2, 0);
  volcar(true, true, soportes.alto);

  let disp = '';
  const camPos = { ancho: { fov: 40, p0: [V3(.8, 1.66, 4.4), V3(-.3, 1.12, -3.6)], p1t: V3(0, .6, -2.5), p1d: V3(0, .19, 1).normalize(), fit: [3.95, 1.15] }, alto: { fov: 58, p0: [V3(.55, 1.62, 3.3), V3(-.15, 1.3, -3.5)], p1t: V3(0, .78, -2.5), p1d: V3(0, .1, 1).normalize(), fit: [2.0, 1.9] } };
  const p1Pos = V3();
  const maquetar = () => {
    const asp = vw() / vh(), nuevo = asp >= 1.1 ? 'ancho' : 'alto';
    const C = camPos[nuevo]; camera.fov = C.fov; camera.aspect = asp; camera.updateProjectionMatrix();
    const vf = C.fov * DEG / 2, hf = Math.atan(Math.tan(vf) * asp), dist = Math.max(C.fit[0] / 2 / Math.tan(hf), C.fit[1] / 2 / Math.tan(vf)) + .15;
    p1Pos.copy(C.p1t).addScaledVector(C.p1d, dist);
    if (nuevo === disp) return; disp = nuevo;
    soportes.ancho.visible = nuevo === 'ancho'; soportes.alto.visible = nuevo === 'alto';
    obras.forEach(o => {
      const i = o.n - 1; semilla(100 + o.n);
      if (nuevo === 'ancho') { o.grupo.position.set(XS[i], .428, ZF + rr(-.02, .02)); }
      else { const fila = i < 3 ? 0 : 1, col = i % 3; o.grupo.position.set((col - 1) * .56, fila ? .228 : .955, fila ? -2.33 : -2.68); }
      const C2 = camPos[nuevo]; const cam = C2.p1t.clone().addScaledVector(C2.p1d, 3.4);
      o.grupo.rotation.y = Math.atan2(cam.x - o.grupo.position.x, cam.z - o.grupo.position.z) * .55 + rr(-.035, .035);
      o.grupo.updateMatrixWorld(true);
    });
    zamuros.forEach(z => { if (z.perch && z.perch.lot) { z.perch = perchDe(z.perch.lot, z.perch.tipo); if (z.estado === 'posado') z.ponerEn(z.perch); } });
  };

  /* ================================================================= zamuros */
  const tpl = texPlumas(), tpi = texPiel(); await pausa();
  const sh = {
    mPluma: new THREE.MeshStandardMaterial({ map: texDe(tpl.map, { wrap: false }), normalMap: texDe(tpl.normal, { srgb: false, wrap: false }), normalScale: V2(1.5, 1.5), roughness: .68, envMapIntensity: .65, metalness: 0, side: THREE.DoubleSide, alphaTest: .5, alphaToCoverage: true }),
    mPiel: new THREE.MeshStandardMaterial({ map: texDe(tpi.map), normalMap: texDe(tpi.normal, { srgb: false }), roughness: .58, normalScale: V2(1.3, 1.3) }),
    mCuerpo: new THREE.MeshStandardMaterial({ color: '#13110f', roughness: .92 }),
    mPico: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .38 }),
    mOjo: new THREE.MeshPhysicalMaterial({ color: '#1c100a', roughness: .1, clearcoat: 1, clearcoatRoughness: .05 }),
    mPata: new THREE.MeshStandardMaterial({ vertexColors: true, color: '#b9b4aa', roughness: .75, normalMap: texDe(tpi.normal, { srgb: false }) }),
    cuerpo: geoCuerpoZamuro(), plumasCuerpo: geoPlumasCuerpo(), cabeza: geoCabeza(), pico: geoPico(), patas: geoPatas(),
    ojos: merge([colocar(new THREE.SphereGeometry(.0038, 12, 8), .0122, .008, .029), colocar(new THREE.SphereGeometry(.0038, 12, 8), -.0122, .008, .029)]),
  };
  const zamuros = [];
  const nuevoZamuro = () => { const z = new Zamuro(sh); scene.add(z.root); zamuros.push(z); return z; };
  const perchDe = (n, tipo) => {
    const o = obraDe(n); if (!o) return null; o.grupo.updateMatrixWorld(true);
    if (tipo === 'muro') {
      const w = o.grupo.localToWorld(V3(.2, 0, 0)), alto = disp === 'alto';
      if (alto) { const top = o.grupo.localToWorld(V3(.17, .335, -.05)); return { pos: top, yaw: rr(-.6, .6), lot: n, tipo, sol: false }; }
      return { pos: V3(clamp(w.x, -4.3, 4.3) + (Math.abs(w.x) < .2 ? .22 : 0), PH + .004, zM), yaw: rr(-.5, .5), lot: n, tipo };
    }
    const p = o.grupo.localToWorld(V3(rr(-.07, .07), .336, .1)); return { pos: p, yaw: o.grupo.rotation.y + rr(-.45, .45), lot: n, tipo };
  };
  const mios = new Map(); // lote → zamuro
  let errante = null;
  const llegarA = (z, perch, desde) => {
    const E = perch.pos.clone().add(V3(0, AL_ALT, 0)), lado = R() < .5 ? -1 : 1;
    const S0 = desde ? desde.clone() : E.clone().add(V3(lado * rr(10, 16), rr(7, 10), rr(-14, -9)));
    const pts = [S0, E.clone().add(V3(lado * 1.8, 2.2, -3.2)), E.clone().add(V3(lado * .25, .45, -.75)), E];
    if (desde) pts.splice(1, 0, desde.clone().lerp(E, .5).add(V3(0, 1.8, -1)));
    z.volar(pts, desde ? 'mover' : 'llegar', perch);
    if (reducido) z.ponerEn(perch);
  };
  const irse = (z) => {
    const E = z.root.position.clone(), lado = E.x > 0 ? 1 : -1;
    z.volar([E, E.clone().add(V3(lado * .4, .5, .25)), E.clone().add(V3(lado * 2.4, 1.8, -.8)), E.clone().add(V3(lado * 9, 7, -9)), E.clone().add(V3(lado * 70, 60, -45))], 'irse', null);
    z.onIdo = () => { scene.remove(z.root); zamuros.splice(zamuros.indexOf(z), 1); z.alas.forEach(a => a.geo.dispose()); z.colaGeo.dispose(); z.cuelloGeo.dispose(); };
    if (reducido) { z.estado = 'oculto'; z.root.visible = false; z.onIdo(); }
  };
  // zamuros planeando alto sobre el barrio
  semilla(3131);
  const planeadores = [[-90, 60, -170, 32], [-60, 75, -190, 26], [40, 52, -140, 22], [110, 95, -260, 38], [20, 30, -70, 16]].map(([x, y, z, r], i) => { const zz = nuevoZamuro(); zz.estado = 'planeo'; zz.root.visible = true; zz.planeo = { c: V3(x, y, z), r, a: rr(0, TAU), w: (i % 2 ? 1 : -1) * 10 / r }; return zz; });

  /* ======================================================= el rancho por dentro */
  // Debajo de la platabanda: Piso 3, Piso 2, Piso 1 y Planta baja, cada uno visto en corte (casa de muñecas):
  // pared de fondo, dos laterales, piso y techo; sin pared frontal. El corte pasa por z = RZF.
  const RX = 3.1, RW = .15, RZF = 1.2, RZB = -2.85, RH = 2.35, RT = .25, NP = 4, RD = RZF - RZB;
  const yPiso = k => -.2 - RH - (k - 1) * (RH + RT);               // k: 1 = Piso 3 … 4 = Planta baja (nivel del piso terminado)
  const TIRA = [[RX - .85, RX], [RX - 1.75, RX - .9]];               // franjas de escalera junto a la pared derecha
  const HUECO = { 1: [0, RZB, RZB + 2.2], 2: [1, RZB, RZB + 2.2], 3: [0, RZB, RZB + 2.2] }; // hueco en el piso de k: [franja, z0, z1]
  const ESCALERA = { 2: 0, 3: 1, 4: 0 };                             // piso k → franja de su escalera (sube hacia el fondo)
  const PISO_DE = { p3: 1, p2: 2, p1: 3, pb: 4 };
  const numPiso = p => typeof p === 'number' ? p : PISO_DE[String(p).toLowerCase()] || 0;
  const CFG = {
    1: { piso: 'cemento', techo: 'B', friso: [104, 172, 158], arte: { x: [-1.8, 2.95], yc: 1.42, modo: 'colgar' } },
    2: { piso: 'granito', techo: 'T', friso: [96, 136, 178], arte: { x: [-1.8, 1.2], yc: 1.72, modo: 'mixto' } },
    3: { piso: 'ceramica', techo: 'B', friso: [212, 148, 118], arte: { x: [-1.75, 1.15], yc: 1.5, modo: 'hojas' } },
    4: { piso: 'cemento', techo: 'T', friso: null, arte: { x: [-1.5, .1], yc: 1.64, modo: 'afiche', z: RZB - RW * .4 + .004 } }, // pegado en la santamaría
  };
  // caja con UV en metros del mundo (bloque, concreto y pisos empatan entre piezas); uvT = [u0, su, v0, sv] reescala
  const cajaM = (x0, x1, y0, y1, z0, z1, uvT) => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const p = g.attributes.position, nr = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const nx = nr.getX(i), ny = nr.getY(i), nz = nr.getZ(i), x = p.getX(i), y = p.getY(i), z = p.getZ(i); let u, v;
      if (Math.abs(nx) > .5) { u = -z * Math.sign(nx); v = y; } else if (Math.abs(ny) > .5) { u = x; v = -z * Math.sign(ny); } else { u = x * Math.sign(nz); v = y; }
      if (uvT) { u = (u - uvT[0]) / uvT[1]; v = (v - uvT[2]) / uvT[3]; }
      uv.setXY(i, u, v);
    }
    return g;
  };
  const conHueco = (x0, x1, z0, z1, h, fn) => {
    if (!h) return fn(x0, x1, z0, z1);
    const [ta, hz0, hz1] = h, [hx0, hx1] = TIRA[ta];
    fn(x0, hx0, z0, z1); if (hx1 < x1 - 1e-4) fn(hx1, x1, z0, z1);
    if (hz0 > z0 + 1e-4) fn(hx0, hx1, z0, hz0); if (hz1 < z1 - 1e-4) fn(hx0, hx1, hz1, z1);
  };
  const muroH = (a0, a1, y0, y1, h, fn) => { // muro con un vano h = [a0, a1, y0, y1]
    if (!h) return fn(a0, a1, y0, y1);
    fn(a0, h[0], y0, y1); fn(h[1], a1, y0, y1); if (h[2] > y0 + 1e-4) fn(h[0], h[1], y0, h[2]); if (h[3] < y1 - 1e-4) fn(h[0], h[1], h[3], y1);
  };
  const lineaTubo = (pts, r, mat) => { const cp = new THREE.CurvePath(); for (let i = 0; i < pts.length - 1; i++) cp.add(new THREE.LineCurve3(pts[i], pts[i + 1])); add(new THREE.TubeGeometry(cp, pts.length * 6, r, 5, false), mat); };

  // La losa de la platabanda partida en el corte: al bajar se quita la parte de adelante (la que tapa el cuarto).
  // La parte de atrás conserva exactamente las UV de la losa original, así la azotea se ve igual.
  const losaAtras = (() => {
    const full = losaTecho.geometry, fp = full.attributes.position, fu = full.attributes.uv, cz = (Z0 + Z1) / 2;
    const g = new THREE.BoxGeometry(X1 - X0, .2, RZF - Z0), p = g.attributes.position, uv = g.attributes.uv, dz = (Z0 + RZF) / 2 - cz;
    for (let f = 0; f < 6; f++) {
      const ax = f < 2 ? [2, 1] : f < 4 ? [0, 2] : [0, 1], i0 = f * 4;
      const P = (attr, i, dzz) => [attr.getComponent(i, ax[0]) + (ax[0] === 2 ? dzz : 0), attr.getComponent(i, ax[1]) + (ax[1] === 2 ? dzz : 0)];
      const [a0, b0] = P(fp, i0, 0), [a1, b1] = P(fp, i0 + 1, 0), [a2, b2] = P(fp, i0 + 2, 0), det = (a1 - a0) * (b2 - b0) - (a2 - a0) * (b1 - b0);
      const sol = (q0, q1, q2) => { const k1 = ((q1 - q0) * (b2 - b0) - (q2 - q0) * (b1 - b0)) / det, k2 = ((a1 - a0) * (q2 - q0) - (a2 - a0) * (q1 - q0)) / det; return (a, b) => q0 + k1 * (a - a0) + k2 * (b - b0); };
      const su = sol(fu.getX(i0), fu.getX(i0 + 1), fu.getX(i0 + 2)), sv = sol(fu.getY(i0), fu.getY(i0 + 1), fu.getY(i0 + 2));
      for (let q = 0; q < 4; q++) { const [a, b] = P(p, i0 + q, dz); uv.setXY(i0 + q, su(a, b), sv(a, b)); }
    }
    const m = new THREE.Mesh(g, losaTecho.material); m.position.set(0, -.1, (Z0 + RZF) / 2); m.receiveShadow = true; m.visible = false; scene.add(m); return m;
  })();
  const mFantasma = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); // no se ve: solo proyecta sombra

  const pisos = [];                // pisos[k] = { k, y0, y1, grupo, arte, hits, bulbo, items }
  const contenido = {};            // obras/afiches por piso (se aplican cuando el piso existe)
  const mBulbo = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffb45c', emissiveIntensity: 2, roughness: .2 });
  const mFarol = new THREE.MeshStandardMaterial({ color: '#ffe2b0', emissive: '#ffa64a', emissiveIntensity: 0, roughness: .3 });
  const mHalo = new THREE.MeshBasicMaterial({ color: '#ffad5c', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const mCalle = new THREE.MeshStandardMaterial({ color: '#6c6860', roughness: .95, emissive: '#ff9a40', emissiveIntensity: 0 });
  let RM = null, mEdge = null, hojasDef = null;
  const env = .4;
  const est = o => new THREE.MeshStandardMaterial({ envMapIntensity: env, ...o });
  mezclarPisos = k => {
    mBulbo.emissiveIntensity = lerp(3, 8, sstep(.2, 1, k));
    mFarol.emissiveIntensity = 9 * sstep(.3, 1, k); mHalo.opacity = .55 * sstep(.3, 1, k); mCalle.emissiveIntensity = .35 * sstep(.3, 1, k);
  };
  mezclarPisos(animo);

  const texArte = (img, alListo) => {
    const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANISO;
    const listo = im => { t.image = im; t.needsUpdate = true; alListo && alListo(im); };
    if (typeof img === 'string') { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => listo(im); im.src = img; }
    else if (img && img.tagName === 'IMG' && !img.complete) img.addEventListener('load', () => listo(img), { once: true });
    else if (img) listo(img);
    return t;
  };
  const tamImg = img => { const w = img && (img.naturalWidth || img.width), h = img && (img.naturalHeight || img.height); return w && h ? w / h : 0; };
  const quitarArte = P => {
    for (const o of P.arte.children.slice()) { P.arte.remove(o); o.traverse(q => { if (q.geometry) q.geometry.dispose(); const ms = q.material ? (Array.isArray(q.material) ? q.material : [q.material]) : []; ms.forEach(m => { if (m.userData.propia) { m.map && m.map.dispose(); m.dispose(); } }); }); }
    P.hits.length = 0;
  };
  // cuelga, recuesta o pega las obras/afiches del piso en su pared
  const ponerArte = (k, items) => aislado(() => ponerArte_(k, items));
  const ponerArte_ = (k, items) => {
    const P = pisos[k]; if (!P) return; quitarArte(P); semilla(880 + k);
    const C = CFG[k].arte, y0 = P.y0;
    let lista = (items || []).filter(it => it && it.img);
    if (C.modo === 'hojas' && !lista.length) lista = hojasDef.map((c, i) => ({ img: c, w: .42, h: .594, id: 'paso-' + (i + 1) }));
    if (!lista.length) return;
    const dims = lista.map(it => { const a = tamImg(it.img) || (it.w && it.h ? it.w / it.h : .8); const h = it.h || (C.modo === 'hojas' ? .594 : C.modo === 'afiche' ? .6 : .7); return [it.w || h * a, h]; });
    const gap = C.modo === 'hojas' ? .2 : .24, total = dims.reduce((s, d) => s + d[0], 0) + gap * (lista.length - 1), esc = Math.min(1, (C.x[1] - C.x[0]) / total);
    let x = (C.x[0] + C.x[1]) / 2 - total * esc / 2;
    lista.forEach((it, i) => {
      const [w0, h0] = dims[i], w = w0 * esc, h = h0 * esc, cx = x + w / 2; x += w + gap * esc;
      const tex = texArte(it.img), g = new THREE.Group(); let hit;
      if (C.modo === 'hojas' || C.modo === 'afiche') {
        const geo = new THREE.PlaneGeometry(w, h, 1, 6), pp = geo.attributes.position; for (let q = 0; q < pp.count; q++) { const yy = pp.getY(q) / h + .5; pp.setZ(q, .012 * Math.pow(1 - yy, 3)); } geo.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: .9, envMapIntensity: env }); mat.userData.propia = true;
        hit = new THREE.Mesh(geo, mat); g.add(hit);
        for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) { const t = new THREE.Mesh(new THREE.BoxGeometry(.085, .028, .002), RM.tirro); t.position.set(sx * (w / 2 - .01), sy * (h / 2 - .01), .004); t.rotation.z = sx * sy * .7 + rr(-.15, .15); g.add(t); }
        g.position.set(cx, y0 + C.yc, C.z ?? RZB + .014); g.rotation.z = rr(-.035, .035);
      } else {
        const dep = .032, mF = new THREE.MeshStandardMaterial({ map: tex, roughness: .7, envMapIntensity: env }); mF.userData.propia = true;
        hit = new THREE.Mesh(new THREE.BoxGeometry(w, h, dep), [mEdge, mEdge, mEdge, mEdge, mF, mEdge]); g.add(hit);
        const marco = it.marco ?? (k === 1 ? (i % 2 === 0) : false);
        if (marco) { const f = .045; for (const [mx, my, mw, mh] of [[0, h / 2 + f / 2, w + 2 * f, f], [0, -h / 2 - f / 2, w + 2 * f, f], [-w / 2 - f / 2, 0, f, h], [w / 2 + f / 2, 0, f, h]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(mw, mh, dep + .016), RM.marco); m.position.set(mx, my, .006); m.castShadow = m.receiveShadow = true; g.add(m); } }
        const recostada = C.modo === 'mixto' && i % 2 === 1;
        if (recostada) { const a = .2, base = k === 2 ? .43 : 0; g.rotation.x = -a; g.position.set(cx, y0 + base + h / 2 * Math.cos(a) + .005, RZB + .02 + dep / 2 + h / 2 * Math.sin(a)); g.rotation.z = rr(-.01, .01); }
        else { g.position.set(cx, y0 + C.yc + (C.modo === 'mixto' ? .02 : 0), RZB + .012 + dep / 2 + .006); g.rotation.z = rr(-.012, .012); }
      }
      hit.castShadow = hit.receiveShadow = true; hit.userData = { piso: k, id: it.id ?? i, i, deco: C.modo === 'hojas' || C.modo === 'afiche' }; // hojas y afiches son decorado: no se tocan
      P.hits.push(hit); P.arte.add(g);
    });
    P.arte.updateMatrixWorld(true);
  };

  const construirPiso = (k) => aislado(() => construirPiso_(k));
  const construirPiso_ = (k) => {
    const C = CFG[k], y0 = yPiso(k), y1 = y0 + RH, grupo = new THREE.Group(); grupo.visible = false; scene.add(grupo);
    const P = { k, y0, y1, grupo, arte: new THREE.Group(), hits: [], bulbo: V3() }; grupo.add(P.arte);
    semilla(4400 + k * 37);
    const tPi = RM.pisos[C.piso];
    const mPiso = est({ map: texDe(tPi.map), roughnessMap: texDe(tPi.rough, { srgb: false }), roughness: 1 });
    // piso, losa de abajo y su corte (la losa nervada con cabillas)
    conHueco(-RX, RX, RZB, RZF, HUECO[k], (a, b, c, d) => add(cajaM(a, b, y0 - .01, y0, c, d), mPiso));
    if (k < NP) conHueco(-RX - RW, RX + RW, RZB - RW, RZF, HUECO[k], (a, b, c, d) => add(cajaM(a, b, y0 - RT, y0 - .01, c, d), RM.conc));
    else add(cajaM(-RX - RW - 1.5, RX + RW + 1.5, y0 - 2.6, y0 - .01, RZB - RW, RZF), RM.tierra);
    add(cajaM(-RX - RW, RX + RW, y0 - RT, y0, RZF, RZF + .004, [0, 2, y0 - RT, RT]), RM.corte);
    if (k === 1) add(cajaM(X0, X1, -.2, 0, RZF, RZF + .004, [0, 2, -.2, .2]), RM.corte);
    // techo (la cara de abajo de la losa de arriba)
    conHueco(-RX, RX, RZB, RZF, k > 1 ? HUECO[k - 1] : null, (a, b, c, d) => add(cajaM(a, b, y1 - .012, y1, c, d), C.techo === 'B' ? RM.techoB : RM.techoT));
    // paredes: izquierda con ventana y reja, derecha lisa, fondo frisado con la puerta de tela (en planta baja: santamaría)
    const ven = k < NP ? [RZB + 1.45, RZB + 2.85, y0 + 1.0, y0 + 2.05] : null;
    muroH(RZB - RW, RZF, y0, y1, ven, (a, b, c, d) => add(cajaM(-RX - RW, -RX, c, d, a, b), RM.bloque));
    add(cajaM(RX, RX + RW, y0, y1, RZB - RW, RZF), RM.bloque);
    for (const [a, b] of [[-RX - RW, -RX], [RX, RX + RW]]) add(cajaM(a, b, y0, y1, RZF, RZF + .004, [a, RW, 0, 1.2]), RM.corteMuro);
    const pue = [-2.8, -2.0, y0, y0 + 2.02];
    if (k < NP) {
      muroH(-RX - RW, RX + RW, y0, y1, pue, (a, b, c, d) => add(cajaM(a, b, c, d, RZB - RW, RZB), RM.bloque));
      const mF = est({ map: texDe(texFriso(C.friso, 1500 + k * 10), { wrap: false }), roughness: .93 });
      muroH(-RX, RX, y0, y1, pue, (a, b, c, d) => add(cajaM(a, b, c, d, RZB, RZB + .008, [-RX, 2 * RX, y0, RH]), mF));
      // pasillo oscuro detrás de la puerta, barra y cortina
      const [px0, px1, , py1] = pue, zp = RZB - RW;
      add(cajaM(px0 - .3, px1 + .3, y0, y1, zp - 1.5, zp - 1.4), RM.oscuro); add(cajaM(px0 - .3, px0 - .2, y0, y1, zp - 1.4, zp), RM.oscuro); add(cajaM(px1 + .2, px1 + .3, y0, y1, zp - 1.4, zp), RM.oscuro);
      add(cajaM(px0 - .3, px1 + .3, y0 - .02, y0, zp - 1.4, zp), RM.oscuro); add(cajaM(px0 - .3, px1 + .3, py1, py1 + .02, zp - 1.4, zp), RM.oscuro);
      add(new THREE.CylinderGeometry(.008, .008, px1 - px0 + .24, 6), M.tubo, (px0 + px1) / 2, py1 + .05, RZB + .04, 0, 0, Math.PI / 2);
      const cw = .66, ch = 2.0, gc = new THREE.PlaneGeometry(cw, ch, 24, 8), pc = gc.attributes.position;
      for (let q = 0; q < pc.count; q++) { const xx = pc.getX(q), yy = pc.getY(q), t = (ch / 2 - yy) / ch; pc.setXYZ(q, xx * (1 - .25 * t * t), yy, .035 * Math.sin((xx / cw + .5) * TAU * 4.5) * (1 - .4 * t) + .04 * t * t); }
      gc.computeVertexNormals(); const cort = new THREE.Mesh(gc, RM.cortina); cort.position.set(px0 + cw / 2 - .02, py1 + .04 - ch / 2, RZB + .06); cort.castShadow = cort.receiveShadow = true; grupo.add(cort);
    } else {
      // planta baja: santamaría a medio subir hacia la calle, con su caja arriba
      const sa = [-2.6, 1.9, y0, y0 + 2.15];
      muroH(-RX - RW, RX + RW, y0, y1, sa, (a, b, c, d) => add(cajaM(a, b, c, d, RZB - RW, RZB), RM.bloque));
      const ys = y0 + 1.18;
      add(cajaM(sa[0], sa[1], ys, sa[3], RZB - RW * .6, RZB - RW * .4, [sa[0], sa[1] - sa[0], ys, sa[3] - ys]), RM.santa);
      add(cajaM(sa[0] - .05, sa[1] + .05, ys - .05, ys, RZB - RW * .7, RZB - RW * .3), M.reja);
      add(cajaM(sa[0] - .08, sa[1] + .08, sa[3], sa[3] + .32, RZB, RZB + .36), RM.santa);
      for (const sx of [sa[0] - .03, sa[1] + .03]) add(cajaM(sx - .03, sx + .03, y0, sa[3], RZB - RW, RZB - RW + .06), M.reja);
      // la calle, la acera y la casa de enfrente con su poste de luz
      const zc = RZB - RW;
      add(cajaM(-9, 9, y0 - .2, y0 - .02, zc - 7.5, zc), mCalle);
      add(cajaM(-9, 9, y0 - .02, y0 + .12, zc - 1.2, zc), RM.conc);
      add(cajaM(-9, 9, y0, y0 + 6.5, zc - 7.9, zc - 7.5), RM.bloque);
      add(cajaM(-2.2, -1.2, y0 + .02, y0 + 2.1, zc - 7.5, zc - 7.46), RM.oscuro); add(cajaM(1.0, 2.4, y0 + 1.1, y0 + 2.1, zc - 7.5, zc - 7.46), RM.oscuro);
      for (let q = -8; q <= 8; q += 4) add(cajaM(q - .13, q + .13, y0, y0 + 6.5, zc - 7.5, zc - 7.36), RM.conc);
      const fx = -.4, fz = zc - 5.6;
      add(new THREE.CylinderGeometry(.07, .1, 5.2, 10), RM.conc, fx, y0 + 2.6, fz);
      lineaTubo([V3(fx, y0 + 5.0, fz), V3(fx + .2, y0 + 5.25, fz + .2), V3(fx + .9, y0 + 5.3, fz + .9)], .035, M.tubo);
      add(cajaM(fx + .78, fx + 1.12, y0 + 5.2, y0 + 5.3, fz + .78, fz + 1.12), M.reja);
      add(new THREE.SphereGeometry(.09, 12, 8), mFarol, fx + .95, y0 + 5.17, fz + .95, 0, 0, 0, [1, .5, 1]);
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), mHalo); halo.position.set(fx + .95, y0 + 5.1, fz + 1.1); grupo.add(halo);
      const [hc, hx] = cvs(128, 128), gg = hx.createRadialGradient(64, 64, 0, 64, 64, 64); gg.addColorStop(0, 'rgba(255,255,255,1)'); gg.addColorStop(.2, 'rgba(255,255,255,.45)'); gg.addColorStop(1, 'rgba(255,255,255,0)'); hx.fillStyle = gg; hx.fillRect(0, 0, 128, 128); mHalo.map = texDe(hc, { wrap: false }); mHalo.needsUpdate = true;
      const [lc, lx] = cvs(256, 256), lg = lx.createRadialGradient(128, 110, 0, 128, 110, 128); lg.addColorStop(0, 'rgba(255,255,255,1)'); lg.addColorStop(1, 'rgba(0,0,0,1)'); lx.fillStyle = lg; lx.fillRect(0, 0, 256, 256); mCalle.emissiveMap = texDe(lc, { wrap: false }); mCalle.needsUpdate = true;
      { const gu = mCalle; gu.map = rep(tc.map, [1, 1]); }
    }
    // escalera de concreto sin baranda (sube hacia el fondo y entra por el hueco de la losa de arriba)
    if (ESCALERA[k] != null) {
      const [xa, xb] = TIRA[ESCALERA[k]], n = 15, r = (RH + RT) / n, tr = .19, zLow = RZB + .05 + n * tr;
      for (let i = 0; i < n; i++) { const zt1 = zLow - i * tr, yt = y0 + (i + 1) * r; add(cajaM(xa, xb, Math.max(y0, yt - r - .12), yt, zt1 - tr, zt1), RM.conc); }
      const L = Math.hypot(n * tr, RH + RT), ang = Math.atan2(RH + RT, n * tr), lg = cajaM(xa, xb, -.07, .07, -L / 2, L / 2);
      add(lg, RM.conc, 0, y0 + (RH + RT) / 2 - .17, zLow - n * tr / 2, ang, 0, 0);
    }
    // bombillo colgando con su cable a la vista, cable al interruptor
    const bx = -.55, bz = -.75, by = y1 - .52;
    P.bulbo.set(bx, by - .03, bz);
    lineaTubo([V3(-RX + .012, y0 + 1.25, -.2), V3(-RX + .012, y1 - .03, -.2), V3(bx, y1 - .03, -.2), V3(bx, y1 - .03, bz), V3(bx, by + .07, bz)], .0045, M.cable);
    add(new THREE.CylinderGeometry(.018, .02, .055, 12), M.cable, bx, by + .045, bz);
    add(new THREE.SphereGeometry(.033, 16, 12), mBulbo, bx, by, bz);
    add(cajaM(-RX, -RX + .03, y0 + 1.17, y0 + 1.3, -.25, -.15), RM.plastico);
    // matas, silla, tobo, calendario y gaveras: lo de cada piso
    const silla = (x, z, ry) => add(RM.silla.clone(), RM.plastico, x, y0, z, 0, ry, 0);
    const mata = (x, z, s = 1) => {
      add(new THREE.LatheGeometry([V2(0, 0), V2(.1, 0), V2(.13, .2), V2(.14, .21), V2(0, .21)].map(v => v.multiplyScalar(s)), 16), RM.pote, x, y0, z);
      for (let q = 0; q < 9; q++) { const g = new THREE.ConeGeometry(.024 * s, .46 * s, 5); g.translate(0, .23 * s, 0); colocar(g, 0, 0, 0, 0, 0, 0, [1, 1, .4]); add(g, RM.hoja, x, y0 + .19 * s, z, rr(.25, .75), q / 9 * TAU + rr(-.2, .2), 0); }
    };
    const tobo = (x, z) => add(new THREE.LatheGeometry([V2(0, .005), V2(.13, 0), V2(.135, .01), V2(.16, .28), V2(.168, .285), V2(.165, .3), V2(.152, .29), V2(.125, .02), V2(0, .02)], 24), M.tobo, x, y0, z);
    if (k < NP) { const cal = new THREE.Mesh(new THREE.PlaneGeometry(.3, .45), RM.calendario); cal.position.set(-RX + .01, y0 + 1.6, RZB + .75); cal.rotation.y = Math.PI / 2; cal.castShadow = cal.receiveShadow = true; grupo.add(cal); }
    if (k === 1) { silla(-2.15, -1.55, .7); mata(-RX + .3, RZB + 1.25); mata(-RX + .32, RZF - .45, .8); tobo(-1.55, RZB + .35); }
    if (k === 2) {
      for (const bxx of [-1.6, -.3, 1.0]) for (let c = 0; c < 2; c++) add(wbox(.4, .2, .15), M.bloqueGris, bxx, y0 + .1 + c * .2, RZB + .2, 0, Math.PI / 2 + rr(-.05, .05), 0);
      add(wbox(3.0, .03, .3), M.madera, -.3, y0 + .415, RZB + .2, 0, rr(-.01, .01), 0);
      silla(-2.2, -1.2, .6); mata(-RX + .3, RZB + 1.2, .9); tobo(-RX + .35, RZF - .6);
    }
    if (k === 3) {
      add(cajaM(-1.9, -.7, y0 + .72, y0 + .76, -.9, -.2), M.madera); for (const [lx, lz] of [[-1.85, -.85], [-.75, -.85], [-1.85, -.25], [-.75, -.25]]) add(cajaM(lx - .025, lx + .025, y0, y0 + .72, lz - .025, lz + .025), M.madera);
      silla(-1.3, .05, Math.PI + .2); silla(-.15, -.4, -1.2); mata(-RX + .3, RZB + 1.2, 1.1);
    }
    if (k === 4) {
      const colores = ['#b3261e', '#2c6e3a', '#d9a520', '#b3261e', '#1f5a9e'];
      for (let q = 0; q < 5; q++) { const m = new THREE.Mesh(geoGav, new THREE.MeshStandardMaterial({ color: colores[q], roughness: 1, vertexColors: true, envMapIntensity: env, ...plas })); m.position.set(-2.55 + (q > 2 ? .55 : 0), y0 + (q % 3) * .3 + .001, RZB + .5 + (q > 2 ? .1 : 0)); m.rotation.y = rr(-.08, .08) + (q > 2 ? .3 : 0); if (q > 2) m.position.y = y0 + (q - 3) * .3 + .001; m.castShadow = m.receiveShadow = true; grupo.add(m); }
      silla(1.15, -1.75, -.5); tobo(-.9, RZB + .45); mata(-RX + .35, RZF - .5, 1.2);
    }
    volcar(true, true, grupo);
    // pared fantasma en el corte: no se dibuja, solo le da sombra al cuarto (el sol entra por la ventana, no por el corte)
    const fant = new THREE.Mesh(cajaM(-RX - RW - .6, RX + RW + .6, y0 - RT, y1 + .02, RZF + .02, RZF + .14), mFantasma); fant.castShadow = true; grupo.add(fant);
    pisos[k] = P;
    ponerArte(k, contenido[k]);
    return P;
  };
  const pisosListos = (async () => {
    await new Promise(r => setTimeout(r, 300));
    let Rp = mulberry32(7070); const paso = fn => { const prev = R; R = Rp; try { return fn(); } finally { Rp = R; R = prev; } };
    const tTe = paso(texTecho); await pausa();
    const pisosT = paso(() => ({ cemento: texPiso('cemento'), granito: texPiso('granito'), ceramica: texPiso('ceramica') })); await pausa();
    const [tCo, tCm, tSa] = paso(() => [texCorteLosa(), texCorteMuro(), texSantamaria()]); await pausa();
    paso(() => { RM = {
      pisos: pisosT,
      bloque: Object.assign(M.bloque.clone(), { envMapIntensity: env }), conc: Object.assign(M.concreto.clone(), { envMapIntensity: env }),
      techoB: est({ map: texDe(tTe.map), normalMap: texDe(tTe.normal, { srgb: false }), roughness: .95 }),
      techoT: est({ map: rep(tc.map, [1 / .6, 1 / .6]), normalMap: rep(tc.normal, [1 / .6, 1 / .6], false), roughness: .95, color: '#c2bcb1' }),
      corte: est({ map: texDe(tCo), roughness: .95 }), corteMuro: est({ map: texDe(tCm), roughness: .95 }),
      tierra: est({ color: '#4a3a2c', roughness: 1, map: rep(tc.map, [1, 1]) }), oscuro: est({ color: '#17130f', roughness: 1, envMapIntensity: .1 }),
      cortina: est({ map: texDe(texCortina(), { wrap: false }), roughness: .95, side: THREE.DoubleSide }),
      calendario: est({ map: texDe(texCalendario(), { wrap: false }), roughness: .85 }),
      santa: est({ map: texDe(tSa, { wrap: false }), roughness: .6, metalness: .35 }),
      plastico: est({ color: '#c9c1ad', roughness: .8 }), pote: est({ color: '#9c4a2c', roughness: .8 }), hoja: est({ color: '#5d7a3c', roughness: .7 }),
      tirro: est({ color: '#d8c9a0', roughness: .9, transparent: true, opacity: .88 }), marco: M.madera,
      silla: geoSilla(),
    };
    mEdge = est({ color: '#e6dfcf', roughness: .9 });
    hojasDef = [0, 1, 2, 3].map(texHoja); });
    for (let k = 1; k <= NP; k++) { construirPiso(k); await pausa(); }
    // compila los sombreadores ahora (con los pisos a la vista un instante) para que el primer descenso no dé tirones
    try { const vis = pisos.map(P => P && P.grupo.visible); pisos.forEach(P => P && (P.grupo.visible = true)); if (renderer.compileAsync && renderer.extensions.has('KHR_parallel_shader_compile')) await renderer.compileAsync(scene, camera); else renderer.compile(scene, camera); pisos.forEach((P, i) => P && (P.grupo.visible = vis[i])); } catch (e) { }
    return true;
  })();

  /* ================================================================ cámara */
  let prog = 0, progObj = 0, enfocada = null, mx = 0, my = 0, pmx = 0, pmy = 0;
  const camTgt = V3();
  // Descenso: d = 0 azotea (la toma final de la portada), 1 Piso 3, 2 Piso 2, 3 Piso 1, 4 Planta baja.
  // Entre dos enteros la cámara se acerca al corte, cruza la losa (que llena la pantalla un instante) y se aleja al cuarto de abajo.
  let desc = 0, descObj = 0, lenteOn = false; const encuadre = { x: null, y: null };
  const _pS = V3(), _pE = V3(), _dS = V3(), _dE = V3(), _dM = V3(0, 0, -1), _dd = V3();
  const fovPiso = () => disp === 'ancho' ? 58 : 90; // celular: lente vertical amplia; en horizontal sigue siendo ~55°
  const lentePiso = () => [encuadre.x ?? 0, encuadre.y ?? (disp === 'ancho' ? 0 : .2)];
  // Toma de cada piso: dentro del corte, de frente y un poco desde arriba. En pantalla ancha la cámara se acerca hasta que
  // el cuadro no se sale del cuarto (ni vecinos ni otros pisos): solo fondo, dos laterales, piso y techo, y en el borde
  // el corte de la losa. En celular vertical no cabe todo: se aleja lo justo para que las dos laterales asomen al fondo.
  const posePiso = (k, pos, dir) => {
    const fov = fovPiso(), [lx, ly] = lentePiso(), tV = Math.tan(fov * DEG / 2), tH = tV * camera.aspect, y0 = yPiso(k), ojo = 1.42;
    // si el cuarto va corrido (texto HTML al lado), la cámara también se corre un poco hacia ese lado para que la pared
    // lateral del lado contrario al texto no quede cortada por el borde
    let dist, cx = clamp(lx * 2, -.45, .45);
    if (disp === 'ancho') {
      const b = RX + RW * .6, dv = (RH - ojo + RT * .55) / (tV * (1 + 2 * Math.abs(ly))), dh = Math.min((b + cx) / (tH * (1 + 2 * lx)), (b - cx) / (tH * (1 - 2 * lx)));
      dist = clamp(Math.min(dv, dh), 1.2, 6);
    } else { cx = 0; dist = Math.max(RX * 1.04 / tH - RD, 1.6); }
    pos.set(cx, y0 + ojo, RZF + dist); dir.set(cx * .6, y0 + 1.1, RZB).sub(pos).normalize();
    return fov;
  };
  const herm = (p0, p1, m0, m1, u) => { const u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * p1 + (u3 - u2) * m1; };
  const poseDescenso = (d, C) => {
    const k = Math.min(Math.floor(d), NP - 1), t = d - k;
    let fS, lS = [0, 0];
    if (k === 0) { _pS.copy(camera.position); _dS.copy(camTgt).sub(camera.position).normalize(); fS = C.fov; }
    else { fS = posePiso(k, _pS, _dS); lS = lentePiso(); }
    const fE = posePiso(k + 1, _pE, _dE), lE = lentePiso(), e = easeIO(t), fov = lerp(fS, fE, e);
    const grosor = k === 0 ? .2 : RT, ym = k === 0 ? -.1 : yPiso(k) - RT / 2, zm = RZF + 2.4 * grosor / Math.tan(lerp(fS, fE, .5) * DEG / 2); // la losa pasa como una franja (corte de sección), no llena la pantalla
    const vm = (_pE.y - _pS.y) * 1.4;
    let y, z;
    if (t < .5) { const u = t / .5; y = herm(_pS.y, ym, 0, vm * .5, u); z = herm(_pS.z, zm, 0, 0, u); _dd.copy(_dS).lerp(_dM, sstep(0, 1, u)); }
    else { const u = (t - .5) / .5; y = herm(ym, _pE.y, vm * .5, 0, u); z = herm(zm, _pE.z, 0, 0, u); _dd.copy(_dM).lerp(_dE, sstep(0, 1, u)); }
    const q = sstep(0, 1, Math.abs(2 * t - 1));
    camera.position.set(lerp(_pS.x, _pE.x, e) + .05 * (1 - q), y, z); camTgt.copy(camera.position).add(_dd.normalize());
    const l = t < .5 ? lS : lE; // sin corrimiento de lente al cruzar la losa
    return { fov, lx: l[0] * q, ly: l[1] * q };
  };
  const ponerCamara = (dt) => {
    const C = camPos[disp], t = easeIO(clamp(prog, 0, 1));
    camera.position.copy(C.p0[0]).lerp(p1Pos, t); camTgt.copy(C.p0[1]).lerp(C.p1t, t);
    const L = desc > 1e-4 ? poseDescenso(desc, C) : null;
    if (!reducido && !enfocada) { pmx += (mx - pmx) * amort(2.5, dt); pmy += (my - pmy) * amort(2.5, dt); }
    camera.position.x += pmx * .06; camera.position.y += -pmy * .03;
    camera.lookAt(camTgt);
    if (L) { camera.fov = L.fov; camera.updateProjectionMatrix(); const e = camera.projectionMatrix.elements; e[8] = -2 * L.lx; e[9] = -2 * L.ly; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); lenteOn = true; }
    else if (lenteOn) { camera.fov = C.fov; camera.updateProjectionMatrix(); lenteOn = false; }
    camera.updateMatrixWorld(true);
  };
  // estado de los pisos según el descenso: qué se ve, hacia dónde apunta la sombra del sol, el bombillo y la luz de ambiente
  const actualizarPisos = () => {
    const d = desc, fD = sstep(0, .6, d);
    losaTecho.visible = d <= 1e-4; losaAtras.visible = d > 1e-4;
    for (let k = 1; k <= NP; k++) { const P = pisos[k]; if (P) P.grupo.visible = d > 1e-4 && Math.abs(d - k) < 1.6; }
    const kk = Math.min(NP - 1, Math.floor(d)), t = d - kk, cy = q => q === 0 ? 0 : yPiso(q) + RH / 2;
    sol.target.position.set(0, lerp(cy(kk), cy(kk + 1), t), lerp(-.5, (RZB + RZF) / 2, fD));
    sol.position.copy(cieloU.uSun.value).multiplyScalar(22).add(sol.target.position);
    const cruce = d > 1e-4 && d < NP ? Math.pow(1 - Math.abs(2 * (d - Math.floor(d)) - 1), 2) : 0; // oscurece un instante al cruzar la losa
    hemi.intensity = hemiBase * lerp(1, .55, fD); renderer.toneMappingExposure = expoBase * lerp(1, 1.12, fD) * (1 - .38 * cruce);
    const Pb = pisos[clamp(Math.round(d), 1, NP)];
    if (Pb) bombillo.position.copy(Pb.bulbo); bombillo.intensity = Pb ? bombBase * sstep(.2, .7, d) : 0;
  };
  const vis = (d) => { const h = 2 * d * Math.tan(camera.fov * DEG / 2); return [h * camera.aspect, h]; };
  const _fq = new THREE.Quaternion(), _fp = V3(), _rq = new THREE.Quaternion(), _rp = V3(), _rs = V3(), _flipQ = new THREE.Quaternion();
  const distFoco = () => { const mn = Math.min(1, camera.aspect); return S / (.65 * 2 * Math.tan(camera.fov * DEG / 2) * mn); };
  const ponerObra = (o) => {
    o.slot.updateMatrixWorld(true); o.slot.matrixWorld.decompose(_rp, _rq, _rs);
    const a = o.a;
    if (a <= 0.0001) { o.pivote.position.copy(_rp); o.pivote.quaternion.copy(_rq); }
    else {
      const d = distFoco() / o.zoom, [w, h] = vis(d);
      const right = V3(1, 0, 0).applyQuaternion(camera.quaternion), up = V3(0, 1, 0).applyQuaternion(camera.quaternion), fwd = V3(0, 0, -1).applyQuaternion(camera.quaternion);
      _fp.copy(camera.position).addScaledVector(fwd, d).addScaledVector(right, (o.shift.x + o.pan.x) * w).addScaledVector(up, (-o.shift.y + o.pan.y) * h);
      _fq.copy(camera.quaternion);
      const e = easeIO(a), salida = o.grupo.localToWorld(V3(0, .2, .55)).add(V3(0, .15, 0));
      const p0 = _rp, p2 = _fp, it = 1 - e;
      o.pivote.position.set(it * it * p0.x + 2 * it * e * salida.x + e * e * p2.x, it * it * p0.y + 2 * it * e * salida.y + e * e * p2.y, it * it * p0.z + 2 * it * e * salida.z + e * e * p2.z);
      o.pivote.quaternion.copy(_rq).slerp(_fq, sstep(.1, .9, e));
    }
    o.cuadro.rotation.y = easeIO(o.flip) * Math.PI;
    o.cuadro.position.z = -Math.sin(o.flip * Math.PI) * .04;
  };

  /* ============================================================= sonido */
  let audio = null;
  const sonido = (on) => {
    if (on && !audio) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const ctx = new AC(), master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
      const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + .02 * w) / 1.02; d[i] = b * 3.5; }
      const fuente = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
      const viento = fuente(), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = .6; const gv = ctx.createGain(); gv.gain.value = .5; viento.connect(bp).connect(gv).connect(master);
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = .09; lg.gain.value = 260; lfo.connect(lg).connect(bp.frequency); lfo.start();
      const lfo2 = ctx.createOscillator(), lg2 = ctx.createGain(); lfo2.frequency.value = .13; lg2.gain.value = .25; lfo2.connect(lg2).connect(gv.gain); lfo2.start();
      const ciudad = fuente(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180; const gc = ctx.createGain(); gc.gain.value = .55; ciudad.connect(lp).connect(gc).connect(master);
      const grillo = ctx.createOscillator(), gg = ctx.createGain(), am = ctx.createOscillator(), ag = ctx.createGain(); grillo.frequency.value = 4400; am.type = 'square'; am.frequency.value = 18; ag.gain.value = .5; am.connect(ag).connect(gg.gain); gg.gain.value = 0; const gN = ctx.createGain(); gN.gain.value = 0; grillo.connect(gg).connect(gN).connect(master); grillo.start(); am.start();
      audio = { ctx, master, gN, gv };
    }
    if (!audio) return;
    if (on) audio.ctx.resume && audio.ctx.resume();
    audio.master.gain.setTargetAtTime(on ? .35 : 0, audio.ctx.currentTime, .4);
    audio.on = on;
  };

  /* ============================================================ entradas */
  const ray = new THREE.Raycaster(), ndc = V2();
  const tirar = (cx, cy) => { const r = canvas.getBoundingClientRect(); ndc.set((cx - r.left) / r.width * 2 - 1, -(cy - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, camera); };
  const arteEn = (cx, cy) => { if (desc < .5) return null; const objs = []; pisos.forEach(P => P && P.grupo.visible && objs.push(...P.hits)); if (!objs.length) return null; tirar(cx, cy); const h = ray.intersectObjects(objs, false)[0]; return h && !h.object.userData.deco ? h.object.userData : null; };
  const loteEn = (cx, cy) => { if (desc > .3) return null; tirar(cx, cy); const objs = obras.map(o => o.hit).concat(obras.map(o => o.cuadro)); const h = ray.intersectObjects(objs, false)[0]; return h ? h.object.userData.lot : null; };
  const obraEnfocadaEn = (cx, cy) => { if (!enfocada) return false; tirar(cx, cy); return ray.intersectObject(enfocada.cuadro, false).length > 0; };
  const punteros = new Map(); let toque = null, pinza = null;
  const onDown = e => {
    punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (punteros.size === 1) toque = { x: e.clientX, y: e.clientY, t: performance.now(), mov: false, lx: e.clientX, ly: e.clientY };
    else { if (toque) toque.mov = true; if (enfocada && punteros.size === 2) { const [a, b] = [...punteros.values()]; pinza = { d: Math.hypot(a.x - b.x, a.y - b.y), z: enfocada.zoom }; } }
    if (enfocada) { try { canvas.setPointerCapture(e.pointerId); } catch (er) { } }
  };
  const onMove = e => {
    mx = e.clientX / window.innerWidth * 2 - 1; my = e.clientY / window.innerHeight * 2 - 1;
    const p = punteros.get(e.pointerId);
    if (!p) { if (e.pointerType === 'mouse') canvas.style.cursor = (enfocada ? obraEnfocadaEn(e.clientX, e.clientY) : (loteEn(e.clientX, e.clientY) != null || arteEn(e.clientX, e.clientY) != null)) ? 'pointer' : ''; return; }
    p.x = e.clientX; p.y = e.clientY;
    if (toque && Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 6) toque.mov = true;
    if (enfocada && punteros.size === 2 && pinza) { const [a, b] = [...punteros.values()]; enfocada.zoom = clamp(pinza.z * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinza.d), 1, 3); }
    else if (enfocada && toque && toque.mov && punteros.size === 1) { const h = vh(); enfocada.pan.x += (e.clientX - toque.lx) / h / camera.aspect; enfocada.pan.y -= (e.clientY - toque.ly) / h; limitarPan(enfocada); }
    if (toque) { toque.lx = e.clientX; toque.ly = e.clientY; }
  };
  const onUp = e => {
    const habia = punteros.has(e.pointerId); punteros.delete(e.pointerId); if (punteros.size < 2) pinza = null;
    if (!habia || !toque || punteros.size) { if (!punteros.size) toque = null; return; }
    const click = !toque.mov && performance.now() - toque.t < 800; toque = null; if (!click) return;
    if (enfocada) { if (obraEnfocadaEn(e.clientX, e.clientY)) cb.art(enfocada.n); else cb.bg(); }
    else { const n = loteEn(e.clientX, e.clientY); if (n != null) cb.sel(n); else { const a = arteEn(e.clientX, e.clientY); if (a) cb.piso(a.piso, a.id, a.i); } }
  };
  const onCancel = e => { punteros.delete(e.pointerId); if (!punteros.size) { toque = null; pinza = null; } };
  const onWheel = e => { if (!enfocada) return; e.preventDefault(); enfocada.zoom = clamp(enfocada.zoom * Math.exp(-e.deltaY * .0015), 1, 3); limitarPan(enfocada); };
  const limitarPan = o => { const m = .08 + (o.zoom - 1) * .35; o.pan.x = clamp(o.pan.x, -m, m); o.pan.y = clamp(o.pan.y, -m, m); };
  canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onCancel); canvas.addEventListener('wheel', onWheel, { passive: false });
  const onResize = () => api.resize(); window.addEventListener('resize', onResize);
  const onVis = () => { if (!tabOculta()) ultimo = performance.now(); }; document.addEventListener('visibilitychange', onVis);

  /* ============================================================== cortina */
  const cortina = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#0b0b0b', transparent: true, opacity: 0, depthWrite: false, fog: false }));
  cortina.renderOrder = 5; camera.add(cortina); cortina.visible = false;

  /* =============================================================== bucle */
  let corriendo = false, raf = 0, ultimo = performance.now(), tiempo = 0;
  const paso1 = (dt) => {
    tiempo += dt;
    const k = reducido ? 1 : amort(3.2, dt);
    prog += (progObj - prog) * k; if (Math.abs(progObj - prog) < 1e-4) prog = progObj;
    desc += (descObj - desc) * (reducido ? 1 : amort(2.6, dt)); if (Math.abs(descObj - desc) < 1e-4) desc = descObj;
    animo += (animoObj - animo) * (reducido ? 1 : amort(2.2, dt)); if (Math.abs(animoObj - animo) < 1e-3) animo = animoObj; if (animo !== animoHecho) { mezclar(animo); animoHecho = animo; }
    ponerCamara(dt); actualizarPisos();
    let aMax = 0;
    for (const o of obras) {
      const vA = reducido ? 1 : dt / .85, vF = reducido ? 1 : dt / .7;
      o.a = o.aObj > o.a ? Math.min(o.aObj, o.a + vA) : Math.max(o.aObj, o.a - vA);
      o.flip = o.flipObj > o.flip ? Math.min(o.flipObj, o.flip + vF) : Math.max(o.flipObj, o.flip - vF);
      if (o.aObj === 0 && o.a === 0) { o.zoom = 1; o.pan.set(0, 0); }
      ponerObra(o); aMax = Math.max(aMax, o.a);
      o.mF.emissiveIntensity = lerp(.05 + animo * .08, .02, o.a); o.mB.emissiveIntensity = lerp(0, .02, o.a);
      o.cuadro.receiveShadow = o.a < .5;
    }
    const d = distFoco(); cortina.position.set(0, 0, -(d / (enfocada ? enfocada.zoom : 1)) - .03); const [w, h] = vis(-cortina.position.z); cortina.scale.set(w * 1.2, h * 1.2, 1);
    cortina.material.opacity = easeIO(aMax) * .5; cortina.visible = aMax > .001; luzObra.intensity = easeIO(aMax) * lerp(.9, 1.6, animo);
    const quieto = reducido;
    for (const z of zamuros.slice()) z.update(dt, quieto);
    if (!quieto) {
      for (const r of ropa) {
        const p = r.g.attributes.position.array, b = r.base;
        for (let i = 0; i < p.length; i += 3) { const y = b[i + 1], q = clamp(-y / r.h, 0, 1), x = b[i]; const w = (Math.sin(tiempo * 2.1 + x * 3 + r.ph) + .5 * Math.sin(tiempo * 3.7 + y * 5 + r.ph * 2) + .3 * Math.sin(tiempo * .7 + r.ph)) * .07 * r.k; p[i + 2] = b[i + 2] + Math.pow(q, 1.3) * (w + .06 * r.k); p[i] = b[i] + Math.pow(q, 2) * Math.sin(tiempo * 1.3 + r.ph) * .02; p[i + 1] = b[i + 1] + Math.pow(q, 2) * .02 * Math.abs(w); }
        r.g.attributes.position.needsUpdate = true; r.g.computeVertexNormals();
      }
    }
    if (audio && audio.on) { audio.gN.gain.setTargetAtTime(animo * .05, audio.ctx.currentTime, .5); audio.gv.gain.setTargetAtTime(lerp(.5, .25, animo), audio.ctx.currentTime, .5); }
  };
  // Calidad adaptable: si el equipo no llega a ~25 fps se baja la resolución interna (hasta 0.6 px por px CSS);
  // si sobra, se sube de nuevo hasta el tope. Así una integrada modesta no se queda en 5 fps.
  let calidad = 1; const gov = { n: 0, t: 0, ok: 0 };
  const prMax = () => Math.min(window.devicePixelRatio || 1, Math.min(vw(), vh()) < 700 ? 1.5 : 1.75);
  const PR_MIN = .6;
  // con una obra enfocada se garantiza al menos 1 px por px CSS: el detalle (firma, grapas, etiqueta) tiene que leerse
  const aplicarPR = () => { const w = vw(), h = vh(); if (!w || !h) return; let pr = Math.max(Math.min(PR_MIN, prMax()), prMax() * calidad); if (enfocada) pr = Math.max(pr, Math.min(1, prMax())); renderer.setPixelRatio(pr); renderer.setSize(w, h, false); };
  const gobernar = (ms) => {
    if (ms > 400 || enfocada) { gov.n = gov.t = 0; return; } // pausa, pestaña oculta o tirón aislado
    gov.n++; gov.t += ms; if (gov.t < 1500 || gov.n < 12) return;
    const prom = gov.t / gov.n; gov.n = gov.t = 0;
    if (prom > 40 && prMax() * calidad > PR_MIN + .01) { calidad = Math.max(PR_MIN / prMax(), calidad * (prom > 80 ? .7 : .82)); gov.ok = 0; aplicarPR(); }
    else if (prom < 21 && calidad < 1) { if (++gov.ok >= 3) { calidad = Math.min(1, calidad * 1.15); gov.ok = 0; aplicarPR(); } }
    else gov.ok = 0;
  };
  const cuadroLoop = (ahora) => {
    if (!corriendo) return; raf = requestAnimationFrame(cuadroLoop);
    if (tabOculta()) { ultimo = ahora; gov.n = gov.t = 0; return; }
    const ms = Math.max(0, ahora - ultimo), dt = Math.min(.1, ms / 1000); ultimo = ahora;
    paso1(dt); renderer.render(scene, camera); gobernar(ms);
  };

  /* ================================================================= API */
  const api = {
    setProgress(p) { progObj = clamp(+p || 0, 0, 1); if (reducido) prog = progObj; },
    setDescenso(d) { descObj = clamp(+d || 0, 0, NP); if (reducido) desc = descObj; },
    setPisoContenido(piso, items) { const k = numPiso(piso); if (!(k >= 1 && k <= NP)) return; contenido[k] = items || []; if (pisos[k]) ponerArte(k, contenido[k]); },
    setEncuadre(o = {}) { encuadre.x = o.x ?? null; encuadre.y = o.y ?? null; },
    anchorPiso(piso, i) {
      const P = pisos[numPiso(piso)], h = P && P.hits[i]; if (!h) return { x: 0, y: 0, visible: false };
      const g = h.parent, b = new THREE.Box3().setFromObject(h), p = V3((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2).project(camera);
      const x = (p.x + 1) / 2, y = (1 - p.y) / 2; return { x, y, visible: P.grupo.visible && Math.abs(desc - P.k) < .25 && p.z > -1 && p.z < 1 && x > -.02 && x < 1.02 && y > -.02 && y < 1.02 && !!g };
    },
    pisosListos,
    anchor(n) {
      const o = obraDe(n); if (!o) return { x: 0, y: 0, visible: false };
      if (desc > .3) return { x: 0, y: 0, visible: false };
      const p = o.grupo.localToWorld(V3(0, -.035, .15)).project(camera);
      const x = (p.x + 1) / 2, y = (1 - p.y) / 2, dentro = p.z > -1 && p.z < 1 && x > -.02 && x < 1.02 && y > -.02 && y < 1.02;
      return { x, y, visible: dentro && !obras.some(q => q.a > .01) };
    },
    focus(n, op = {}) {
      const o = obraDe(n); if (!o) return;
      obras.forEach(q => { if (q !== o) { q.aObj = 0; q.flipObj = 0; q.lado = 'front'; } });
      const asp = vw() / vh();
      o.shift.set(op.shiftX ?? 0, op.shiftY ?? (asp < 1.1 ? -.1 : 0));
      if (enfocada !== o) { o.zoom = 1; o.pan.set(0, 0); }
      o.aObj = 1; enfocada = o; if (reducido) o.a = 1; aplicarPR();
      canvas.style.touchAction = 'none';
    },
    flip(side) { if (!enfocada) return; enfocada.lado = side === 'back' ? 'back' : 'front'; enfocada.flipObj = enfocada.lado === 'back' ? 1 : 0; enfocada.zoom = 1; enfocada.pan.set(0, 0); if (reducido) enfocada.flip = enfocada.flipObj; },
    release() { obras.forEach(o => { o.aObj = 0; o.flipObj = 0; o.lado = 'front'; if (reducido) { o.a = 0; o.flip = 0; } }); enfocada = null; aplicarPR(); canvas.style.touchAction = ''; },
    zoomBy(f) { if (!enfocada) return; enfocada.zoom = clamp(enfocada.zoom * (+f || 1), 1, 3); limitarPan(enfocada); },
    setLeading(ns) {
      const quiero = new Set((ns || []).map(Number).filter(n => obraDe(n)));
      for (const [n, z] of [...mios]) if (!quiero.has(n)) { mios.delete(n); irse(z); }
      for (const n of quiero) if (!mios.has(n)) {
        const z = nuevoZamuro(); mios.set(n, z); llegarA(z, perchDe(n, 'gavera'));
        if (errante && errante.perch && errante.perch.lot === n && errante.perch.tipo === 'gavera') { const p = perchDe(n, 'muro'); llegarA(errante, p, errante.root.position.clone()); }
      }
    },
    bidOn(n) {
      if (!obraDe(n)) return;
      const tipo = mios.has(n) ? 'muro' : 'gavera', p = perchDe(n, tipo);
      if (!errante) { errante = nuevoZamuro(); llegarA(errante, p); return; }
      if (errante.perch && errante.perch.lot === n && errante.perch.tipo === tipo && errante.estado === 'posado') return;
      llegarA(errante, p, errante.root.position.clone());
    },
    setMood(m) { animoObj = m === 'noche' ? 1 : 0; if (reducido) { animo = animoObj; } },
    setSound(on) { sonido(!!on); },
    pause() { corriendo = false; cancelAnimationFrame(raf); },
    resume() { if (corriendo) return; corriendo = true; ultimo = performance.now(); gov.n = gov.t = 0; raf = requestAnimationFrame(cuadroLoop); },
    resize() { const w = vw(), h = vh(); if (!w || !h) return; aplicarPR(); maquetar(); },
    dispose() {
      api.pause(); canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointercancel', onCancel); canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onVis); mq && mq.removeEventListener && mq.removeEventListener('change', onMQ);
      if (audio) { try { audio.ctx.close(); } catch (e) { } audio = null; }
      const tx = new Set(); scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; ms.forEach(m => { for (const k in m) if (m[k] && m[k].isTexture) tx.add(m[k]); m.dispose(); }); });
      tx.forEach(t => t.dispose()); envT.dispose(); envN.dispose(); renderer.dispose();
    },
    // solo para pruebas: avanza la simulación sin depender del reloj y dibuja un cuadro
    _step(seg = 1, fps = 30) { const n = Math.max(1, Math.round(seg * fps)); for (let i = 0; i < n; i++) paso1(1 / fps); renderer.render(scene, camera); },
    _interno: null,
    _info() { return { calidad: +calidad.toFixed(2), pr: +renderer.getPixelRatio().toFixed(2), disp, prog, desc: +desc.toFixed(3), animo, zamuros: zamuros.map(z => z.estado), mios: [...mios.keys()], enfocada: enfocada && enfocada.n, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; },
  };
  // zamuro errante: arranca posado sobre el tinaco
  errante = nuevoZamuro(); errante.ponerEn({ pos: V3(TX + .06, .4 + 1.34, TZ + .04), yaw: .5, lot: 0, tipo: 'tinaco' });
  api._interno = { scene, camera, renderer, zamuros, nuevoZamuro, obras, pisos };
  if (opts.pisos) for (const [p, items] of Object.entries(opts.pisos)) { const k = numPiso(isNaN(+p) ? p : +p); if (k >= 1 && k <= NP) contenido[k] = items || []; }
  api.resize();
  ponerCamara(0); paso1(0); renderer.render(scene, camera);
  api.resume();
  return api;
}
