# Platabanda 3D: descenso por la casa (prototipo, 2026-12-09)

Recorrido 3D con el scroll: azotea (hero) → piso 3 Sans → piso 2 Cuarzo → piso 1 Invitados → pie de calle.
El 3D va de fondo y todo el contenido es HTML (regla de PRODUCT.md: obras, artistas y reglas indexables).

| Archivo | Qué es |
|---|---|
| `index.html` | Página de demo: secciones por piso, lotes de ejemplo del MVP, reloj, indicador de pisos |
| `platabanda3d.js` | Motor de la escena (Three.js r160). `createPlatabanda(canvas, { artworks, onBark })` y `setProgress(0..4)` |
| `vendor/three.module.min.js` | Three.js r160 (sin CDN) |

Se abre con un servidor local (no con doble clic, porque usa módulos): `npx serve .` dentro de esta carpeta.
Todo es procedural: casa de bloque rojo con columnas y vigas, rejas, romanillas, escalera externa, tinaco,
cabillas con potes, ropa tendida, zamuros (uno abre las alas al sol, tres planean), perro que ladra,
niño con papagayo en la platabanda del vecino, bodega con santamaría y "HAY HIELO", moto, poste con cables
y niños jugando caimanera. Las obras van en gaveras sobre el volado de cada piso y la firma del artista va sobre la viga.

Pendiente: Zamuro realista (la identidad pide plumaje detallado): requiere un modelo GLB hecho por un diseñador 3D.
