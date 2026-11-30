---
tags: [mnemo, decision]
numero: "0064"
estado: aceptada
fecha: 2026-11-26
---

# 0064 · El grafo de temas en la app: varios temas a la vez, ajustes en la base y nombres sin choques

**Estado:** aceptada · **Fecha:** 2026-11-26

## Contexto
La [[decisiones/0063 - Grafo de temas al estilo Obsidian|0063]] aprobó el grafo con un prototipo (`prototipos/grafo/`) y dejó cuatro cosas abiertas para la versión de la app: cómo elegir **varios temas a la vez**, qué ajustes se guardan, cómo evitar que los nombres se pisen con el zoom cerca y si el panel del chat tiene acciones. Pablo eligió la opción recomendada en las cuatro.

## Decisión
- **Dónde:** pestaña **"Lista / Grafo"** en la cabecera de Temas (`#/temas`). Comparte el deslizador de cantidad: al moverlo, el grafo se vuelve a pedir con `?count=N`. La pestaña elegida se recuerda en el navegador (`localStorage`). Al abrir un chat con doble clic (o "Abrir el chat") se va con "← Temas", y al volver el grafo queda igual: posiciones, cámara, temas elegidos y búsqueda se guardan en memoria del módulo.
- **Servidor:** `GET /api/topics/graph[?count=N]` devuelve los temas (sugeridos con su firma, aceptados como `tag:<id>`) y cada chat con vector con su tema (`-1` sin tema), su "también: X", su proyecto y sus **10 vecinos** más parecidos (coseno), además del parecido mínimo de arranque.
  - Entran los chats de los temas aceptados y los sin tema. Los de un tema descartado también entran, como sin tema.
  - Los vecinos se calculan con los vectores guardados (`src/topics/graph.ts`, cada par una sola vez) y quedan en caché en el servicio de temas junto a los vectores: se rehacen cuando se releen los chats (la misma invalidación que la vista), no al aceptar un tema ni al mover el deslizador. Con la base real tardan 0,46 s la primera vez y 0,1 s después.
- **Varios temas:** **casillas + Ctrl+clic.** Cada tema de "Grupos" tiene una casilla que lo muestra u oculta, con "Ver todos" y "Ninguno". Un clic en el nombre (o "Solo") deja únicamente ese tema y Ctrl+clic lo suma o lo saca. Arriba a la izquierda, una ficha dice "Solo: X" o "3 de 15 temas", con ✕ para volver a todos. "Sin tema" también es un grupo elegible. Con un filtro, la fuerza al centro sube y la cámara sigue al grupo, como en el prototipo.
- **Ajustes guardados en la base:** ajuste `graph_settings` (un JSON) con `GET/PUT /api/topics/graph/settings`. El PUT mezcla lo que llega con lo guardado, lleva los números a su rango e ignora lo que no sirve; con `null` vuelve a los de fábrica ("Restablecer todos los ajustes"). Se guardan los deslizadores, los interruptores, el color de las líneas y **qué temas tienen color, por su firma**. **No** se guardan los temas elegidos, la búsqueda ni la cámara: arrancan de cero cada vez que se abre la app.
  - Colores: los 8 temas más grandes de entrada. Al tocar un círculo se guarda la foto completa (quién tiene color y quién no), para que sacarle el color a uno no se lo pase a otro. En otro corte, los temas nuevos ocupan los lugares libres (`web/src/graph/colors.ts`).
  - El parecido mínimo se guarda como `null` mientras no se toque: así sigue al valor de arranque si cambian los chats. Un enlace "Volver al de arranque" lo restablece. El rango pasó a 0–0,99 (el prototipo tenía 0,30–0,95), porque otros modelos de embeddings dan parecidos más bajos.
- **Nombres sin choques, elegible:** interruptor **"Evitar que se pisen"** en "Nodos y selección", prendido de entrada. Los nombres se ubican por prioridad (el chat señalado, los temas, sus conexiones, lo buscado y después los chats con más conexiones), y se saltea el que taparía a uno ya ubicado (`web/src/graph/labels.ts`, con una grilla para que sea rápido). Al acercarse entran más. Los nombres se dibujan en píxeles de pantalla, así no cambian de tamaño con el zoom.
- **Panel del chat:** solo para mirar y abrir (tema, "también", proyecto, conexiones con %, "Abrir el chat"). Las acciones siguen en la pestaña Lista.
- **Dependencia:** `d3` 7 entero (ISC, gratis), incluido en la app sin CDN: se usan `d3-force`, `d3-zoom`, `d3-drag` y `d3-selection`. La animación al centrar un chat se hizo a mano con `requestAnimationFrame`, para no depender de `d3-transition`.
- **Modo claro y oscuro:** los colores del canvas son variables CSS (`--g-*` en `.topic-graph`, `web/src/styles.css`) que el motor relee al cambiar el modo.

## Consecuencias
- El grafo usa los mismos vectores y temas que la lista y se actualiza con cada acción, tanda o importación.
- El paquete de la interfaz crece (837 KB sin comprimir, 256 KB comprimido). Es una app local, así que no se dividió en partes.
- El motor está separado de React (`web/src/graph/engine.ts`): React maneja los paneles y el motor la física, el dibujo y el mouse.
- Queda abierto: acciones desde el panel del chat (sumar al paquete, sacar del tema), si hacen falta.

## Alternativas descartadas
- **Solo Ctrl+clic, sin casillas:** el gesto queda escondido.
- **Un modo "Elegir varios…" con "Aplicar":** más pasos, y el grafo no cambia hasta aplicar.
- **Nombrar solo los nodos grandes:** con zoom muy cerca se siguen pisando, y los chicos nunca se nombran.
- **Guardar también la selección de temas:** confunde encontrarse el grafo filtrado, y con otro corte la selección queda a medias.
- **Con el centro de la pantalla fuera de la transformación (como el prototipo):** d3-zoom acerca alrededor del mouse tomando la esquina como origen, y el grafo se corría con cada ruedita hasta salir de la vista. Ahora la transformación es la de d3, con el origen arriba a la izquierda.
