# platabanda (web)

Código de la web de Platabanda, casa de subastas de arte emergente venezolano (negocio de Ricardo y Cristhian; respaldo tecnológico F&V AI Group).
El material de negocio (decisiones, ideas, marca, artistas) está en `brain-ricardo\platabanda\`.

## Contenido
| Ruta | Qué es |
|---|---|
| `mvp/index.html` | MVP 2D navegable (2026-12-09), en un solo archivo. Se abre con doble clic. Datos de ejemplo; nada se guarda |
| `mvp/og.jpg`, `mvp/favicon.svg` | Vista previa para WhatsApp (1200x630, JPEG < 300 KB para WhatsApp) y favicon del Zamuro. Se generan con `herramientas/marca.mjs` |
| `mvp/3d/` | Escenas 3D (Three.js r160 en `three.module.min.js`, sin CDN). **Inicio:** `portada3d.js` (la platabanda con las gaveras y el zamuro; al seguir bajando, la cámara atraviesa la losa y recorre el rancho por dentro, en corte: Piso 3 artistas destacados, Piso 2 precio fijo, Piso 1 cómo comprar, Planta baja próximo Drop). La escena tiene vida: bombillos que se mecen y parpadean, cortina y ropa con viento, polvo en el rayo de sol, ventilador en P2, hojas de P1 que aletean, el zamuro del tanque que sale a dar vueltas, papagayo, un gato en la pared, una moto en la calle de PB (suena solo con SONIDO activado) y, de noche, lucecitas que titilan y un televisor en el cerro. Todo queda quieto con "reducir movimiento" del sistema; cada grupo se puede apagar con `pt.setVivo(grupo, false)`. La escena también sigue la subasta y el reloj: cada puja hace destellar el bombillo y rebotar la gavera de esa obra (`pt.bidOn(n)`); a un lote con 2 minutos o menos para cerrar le cae una luz roja que respira, y los pisos se tiñen un poco (`pt.setUrgentes([n])`, lo llama la página cada segundo); el calendario de la pared marca el día de hoy en Caracas (`pt.setFecha`); la cámara respira en los pisos y al bajar; con el ratón, la obra de una gavera o de P3/P2 se ladea y se ilumina (mano solo en las que llevan a otra página). El botón LUZ arranca en AUTO (mañana 5:30–11:59, tarde 12:00–18:29 y noche, según la hora de Caracas) y luego pasa a mañana, tarde y noche fijas; la elección se guarda en el navegador (`localStorage` `pt-luz`). **Próximo Drop:** la constante `PROXIMO_DROP` de `mvp/index.html` (junto a los datos) va en `null` mientras la fecha no esté confirmada, y entonces el afiche de PB dice "FECHA POR ANUNCIAR". Con una fecha (`'AAAA-MM-DD'`, día de Caracas) el afiche cuenta "FALTAN N DÍAS" y ese día la santamaría sube sola (`pt.setSantamaria(1)`). Para probarlo sin tocar el código: `__prueba.portada._prueba.drop('AAAA-MM-DD')` en la consola (solo en memoria). Las fotos fijas se generan siempre de tarde, sin fecha en el calendario y con la cámara quieta. **Artistas:** `platabanda3d.js` (la casa piso por piso; copia exacta de `referencias/platabanda-3d`, no se edita). Sin WebGL, o en celulares de ≤4 núcleos / ≤2 GB, se muestran fotos fijas de las escenas (`portada-*.jpg`, `fondo-*.jpg` y `rancho-p3|p2|p1|pb-escritorio|movil.jpg`, un cuarto por piso; `node herramientas/fondo3d.mjs` las regenera, y `node herramientas/fondo3d.mjs rancho` solo las del rancho; con `GPU=1` delante usa la tarjeta de video y tarda segundos en vez de minutos). Para probar: `?3d=1` fuerza el 3D y `?3d=0` las fotos fijas. `portada-hero.jpg` es la foto que se ve al abrir: **imagen hecha con IA, provisional** (aprobada por ahora); hay que cambiarla por una foto real de una platabanda, y lleva el nombre "PLATABANDA" pintado dentro de la imagen, así que si cambia el nombre hay que cambiar la foto. `prueba-portada.html` es una página de prueba del motor de la portada |
| `referencias/platabanda-3d/` | Prototipo 3D aprobado (fuente del motor) |
| `herramientas/marca.mjs` | Aplica la marca: regenera título, meta etiquetas, favicon y og.jpg desde el objeto `MARCA` |

## Demo pública (Vercel)
- Proyecto de Vercel `arte-venezolano` (equipo FV AI GROUP), conectado a este repo, con **Root Directory = `mvp`**: la raíz del sitio sirve `mvp/index.html` sin duplicar código.
- Cada push a una rama genera un preview; la rama `demo-publica` tiene una URL fija: `arte-venezolano-git-demo-publica-fv-ai-group.vercel.app`.
- `#panel` (economía interna) no está en el menú, pero funciona si se entra directo.

## Cambiar el nombre comercial
1. Edita el objeto `MARCA` al inicio de `mvp/index.html` (nombre, tagline, Zamuro y URL pública).
2. Corre `node herramientas/marca.mjs` (Node 22+ y Chrome o Edge instalados).
3. Commit y push.
| `PRODUCT.md` | Guía del producto para Claude Code: qué es, marca, reglas de subasta y alcance |
| `referencias/concepto-3d-gemini.html` | Prototipo 3D original de Cristhian con Gemini (Three.js). Referencia de marca para la Fase 2 |
| `referencias/2026-12-08-mvp-bastidor.html` | Primer MVP del 8-dic (nombre provisional "Bastidor": precio fijo, subasta y encargo) |

## Qué hace el MVP
- Drop #01 con cuenta regresiva y 6 lotes en "gaveras" con ticket de lote.
- Registro de postor: nombre y WhatsApp, y paleta anónima POSTOR #XX.
- Pujas con incremento por tramo ($25 / $50 / $100), cierre escalonado cada 2 min y cierre extendido de 2 min si alguien puja al final.
- Ficha del lote con reverso de certificado (papel factura y tinta roja) y verificación por código (PLT-01-L01).
- Cómo comprar, Donaciones (10% de cada venta; programa actual La Guaira, sin montos ni beneficiarios mientras está en definición) y Vende tu obra, con la calculadora de precio mínimo para artistas.
- Venta a precio fijo de los lotes que cierran sin pujas, y página de encargos.
- Panel interno: economía del Drop con el reparto 45/45/10 (artista/plataforma/donaciones), encargos recibidos y estados de custodia del pago.

## Siguiente paso
Elegir el stack y convertir el MVP en la web real. Propuesta: Next.js + Supabase (pujas en tiempo real, registro, panel) en Vercel, con DNS en Cloudflare. Pendiente de decisión (ver `brain-ricardo\platabanda\ideas-y-pendientes.md`, P6).
