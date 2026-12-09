# platabanda (web)

Código de la web de Platabanda, casa de subastas de arte emergente venezolano (negocio de Ricardo y Cristhian; respaldo tecnológico F&V AI Group).
El material de negocio (decisiones, ideas, marca, artistas) está en `brain-ricardo\platabanda\`.

Todavía no es un repositorio git.

## Contenido
| Ruta | Qué es |
|---|---|
| `mvp/index.html` | MVP 2D navegable (2026-12-09), en un solo archivo. Se abre con doble clic. Datos de ejemplo; nada se guarda |
| `PRODUCT.md` | Guía del producto para Claude Code: qué es, marca, reglas de subasta y alcance |
| `referencias/concepto-3d-gemini.html` | Prototipo 3D original de Cristhian con Gemini (Three.js). Referencia de marca para la Fase 2 |
| `referencias/2026-12-08-mvp-bastidor.html` | Primer MVP del 8-dic (nombre provisional "Bastidor": precio fijo, subasta y encargo) |

## Qué hace el MVP
- Drop #01 con cuenta regresiva y 6 lotes en "gaveras" con ticket de lote.
- Registro de postor: nombre y WhatsApp, y paleta anónima POSTOR #XX.
- Pujas con incremento por tramo ($25 / $50 / $100), cierre escalonado cada 2 min y cierre extendido de 2 min si alguien puja al final.
- Ficha del lote con reverso de certificado (papel factura y tinta roja) y verificación por código (PLT-01-L01).
- Cómo funciona, 10% La Guaira (sin montos ni beneficiarios mientras está en definición) y calculadora de precio mínimo para artistas.
- Venta a precio fijo de los lotes que cierran sin pujas, y página de encargos.
- Panel interno: economía del Drop con el reparto 55/35/10, encargos recibidos y estados de custodia del pago.

## Siguiente paso
Elegir el stack y convertir el MVP en la web real. Propuesta: Next.js + Supabase (pujas en tiempo real, registro, panel) en Vercel, con DNS en Cloudflare. Pendiente de decisión (ver `brain-ricardo\platabanda\ideas-y-pendientes.md`, P6).
