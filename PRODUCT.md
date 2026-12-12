# PRODUCT.md: Platabanda

Guía para quien programe la web (personas o Claude Code). Leer antes de cambiar algo.
Fuente de verdad del negocio: `brain-ricardo\platabanda\decisiones.md`. Lo que no esté ahí es propuesta, no regla.

## Qué es
Casa de subastas online de arte emergente venezolano, organizada por **Drops**: eventos con fecha de cierre y pocos lotes curados. Las obras sin pujas quedan a la venta a precio fijo (su precio base) y se aceptan encargos a medida (anticipo de 50% en custodia).
Dueños: Ricardo Freites (finanzas, producto, tecnología vía F&V AI Group) y Cristhian Vargas (marca, marketing, curaduría).
Artistas fundadores: Sans (Gabriel) y Cuarzo (Diana).
Nombre: Platabanda (decidido 2026-12-09). Existe una galería con ese nombre en Caracas; no usar su logo, textos ni referencias.

## Marca (identidad v1.1, en `brain-ricardo\platabanda\02-marca\identidad-visual-v1.1.md`)
- Concepto: obra gris venezolana (bloque rojo sin frisar, concreto, cabillas, gaveras plásticas), con referencias a fanzines y afiches. Nada de lujo.
- Colores: asfalto `#0B0B0B`, papel factura `#EAE5DC`, rojo sello `#D62828` / bloque `#9E3B2B`, naranja gavera `#FF5500`, cian en vivo `#6EE7F5` (solo para indicadores EN VIVO).
- Tipografías: Anton (títulos, cifras de puja), JetBrains Mono (relojes, montos, POSTOR #, tickets), Space Grotesk (texto).
- Objetos: la obra dentro de una gavera; tickets de talonario para lotes, comprobantes y certificados; isotipo El Zamuro (arte final pendiente con diseñador).

## Reglas de la subasta (propuestas en el MVP; confirmar antes de producción)
- Registro de postor con nombre y WhatsApp; hacia afuera solo se ve POSTOR #XX.
- Incremento mínimo: $25 si la puja actual es menor de $500, $50 entre $500 y $999, y $100 desde $1.000.
- Cierre escalonado: un lote cada 2 minutos. Cierre extendido: una puja en los últimos 2 min deja el lote con 2 min más.
- Reparto aprobado (2026-12-11), 45/45/10: de cada venta (martillo, precio fijo o encargo), 45% al artista, 45% a la plataforma y 10% a donaciones (programa actual: La Guaira). **Sin prima ni cargos extra al comprador.**
- Pago en 48 h a Platabanda, que custodia el dinero hasta que el comprador confirma la entrega. Si el ganador no paga, el lote pasa al segundo postor.
- Estados de un lote: En subasta → Adjudicado · esperando pago → Pago verificado (en custodia) → Entregado → Pagado al artista (o No pagó · pasa al 2.º postor). Sin pujas al cierre → A la venta (precio fijo) → Vendido a precio fijo.
- Métodos de pago: Pago Móvil, transferencia nacional, Zelle, USDT y transferencia internacional. Se verifican a mano al inicio.
- Envíos solo nacionales al inicio (Caracas, Valencia, Maracay; el resto se cotiza).
- Certificado: código único `PLT-<drop>-L<lote>`, verificable en `/verificar`.

## No hacer
- No prometer envíos internacionales ni "escrow".
- No publicar montos, lugares ni beneficiarios del 10% La Guaira hasta que esté definido.
- No usar nombres de eventos, colectivos o marcas reales sin permiso.
- No meter todo el contenido dentro de un canvas 3D: obras, artistas y reglas deben ser HTML indexable.
- No guardar datos de postores en el navegador; van al backend con acceso restringido.

## Alcance
- Fase 1 (Drop #01): web 2D rápida y para móvil con Drop, lotes, registro, pujas en tiempo real, panel interno, certificado verificable y páginas de reglas.
- Fase 2: recorrido 3D opcional (edificio por pisos, basado en `referencias/concepto-3d-gemini.html`) con texturas livianas precargadas, cargado solo si el usuario entra.
