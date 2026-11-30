---
tags: [mnemo, decision]
numero: "0063"
estado: aceptada
fecha: 2026-11-26
---

# 0063 · El "mapa de temas" es un grafo de chats al estilo de Obsidian, en una pestaña de Temas

**Estado:** aceptada (en la app desde la [[decisiones/0064 - Grafo de temas en la app|0064]]) · **Fecha:** 2026-11-26

## Contexto
La etapa 7 incluye un mapa de temas ([[04 - Etapas]]). Se propusieron cuatro formas: un mapa 2D de chats con vista de temas, burbujas de temas, el árbol de Ward y un mosaico. Pablo eligió la primera, y se armó una página de prueba con los 603 chats reales: proyección con UMAP y PCA, zonas por tema, nombres en el mapa y la vista de burbujas.

**No lo convenció.** Pidió algo como la vista de grafo de Obsidian (o como Graphify): nodos que se mueven y se arrastran, que al elegir uno se vean sus conexiones, y que los nodos crezcan según cuántas conexiones tienen. Se armó una segunda prueba con ese estilo y, después de dos rondas de cambios, quedó aprobada.

La referencia es `prototipos/grafo/`:
- `template.html` es la página.
- `generar.mjs` la arma con una copia de la base y escribe `grafo.html`, excluida de git porque lleva los títulos.
- Se regenera con `node prototipos/grafo/generar.mjs`.

## Decisión
**Qué es el grafo:**
- **Nodos:** cada chat es un nodo. El tamaño crece con la raíz de la cantidad de conexiones.
- **Conexiones:** cada chat se une con sus `k` chats más parecidos (coseno entre los vectores de los temas, [[decisiones/0057 - Temas automáticos con embeddings|0057]]) que pasen un parecido mínimo, sin repetir pares.
  - El mínimo arranca en el percentil 15 del parecido del tercer vecino: así casi todos los chats tienen al menos una conexión. Con la base real dio 0,81 y 1.189 conexiones.
- **Física:** grafo de fuerzas con d3-force, dibujado en `<canvas>`.
  - Fuerzas: repulsión, líneas cuya fuerza crece con el parecido, fuerza al centro y choque entre nodos.
  - Para que no haya saltos: mucha fricción (`velocityDecay` 0,65 por defecto), enfriamiento lento (`alphaDecay` 0,012), cada ajuste reactiva la física apenas (alpha 0,12), y al arrastrar el resto acompaña despacio (`alphaTarget` 0,08).
- **Interacción:**
  - Pasar el mouse resalta el nodo y sus conexiones y apaga el resto.
  - Un clic abre un panel con el chat, su tema, el "también: X" y las conexiones con el % de parecido. Un clic en una conexión centra ese chat con animación.
  - Doble clic abre el chat en el visor.
  - Arrastrar mueve un nodo; la ruedita hace zoom y el fondo se arrastra.
  - Los nombres de los chats aparecen desde un nivel de zoom. Con el zoom lejos, solo se nombra el chat señalado.
- **Panel de ajustes**, como el de Obsidian, con un botón "?" en cada ajuste que despliega qué es y qué pasa al subirlo o bajarlo:
  - **Filtros:** buscar por título, "Temas como nodos" (un nodo por tema unido a sus chats con línea punteada, como las etiquetas de Obsidian) y mostrar u ocultar los chats sin conexión.
  - **Conexiones:** vecinos por chat (1 a 10, 3 por defecto) y parecido mínimo.
  - **Grupos:** color por tema, con hasta 8 colores (los 8 temas más grandes de entrada) porque con más no se distinguen. Al pasar el mouse por un tema se iluminan sus chats. Con **"Solo"** (o un clic en el nombre) se ve únicamente ese tema: aparece un aviso con ✕, la cámara sigue al grupo mientras se acomoda, y la fuerza al centro sube para que sus partes sueltas se junten.
  - **Nodos y selección:** tamaño, opacidad de lo que se apaga (0 a 1, 0,12 por defecto) y desde qué zoom se ven los nombres.
  - **Líneas:** grosor, largo, intensidad y color (con "Restablecer").
  - **Fuerzas y movimiento:** al centro, repulsión, fuerza de las líneas, suavidad y "Reacomodar".
- **Dónde va:** una pestaña **"Lista / Grafo"** dentro de la pantalla Temas ([[decisiones/0059 - Interfaz de la pantalla Temas|0059]]).
- **Pedido para la versión de la app:** además de "Solo" con un tema, elegir **varios temas a la vez** (un grupo de temas) y ver solo esos.

## Consecuencias
- Se ve cómo se tocan los temas, qué chats quedan entre dos y cuáles están sueltos. En la base real, los dos temas de Kiosco se mezclan en el centro, y Finanzas y Arcade quedan como grupos bien armados.
- Se suma la dependencia `d3-force` (o `d3` entero, si hace falta el zoom), ISC y gratis, incluida en la app sin CDN.
- Los vecinos se calculan con los vectores guardados; con 603 chats tardan 1,1 s. En la app conviene calcularlos en el servidor y guardarlos en caché junto al árbol.
- Con el zoom cerca, los nombres de los chats se pisan. En la app hay que reducirlo (por ejemplo, nombrar solo los nodos más grandes o evitar los choques).

## Alternativas descartadas
- **Mapa 2D con UMAP y vista de burbujas** (primera prueba, con `umap-js`): separaba bien los temas, pero era estático y a Pablo no le convenció. Comparado con PCA, UMAP separaba mucho mejor: PCA amontonaba los temas de proyectos.
- **Árbol de temas y mosaico:** no muestran cómo se relacionan los chats.
- **Colorear los 15 o más temas a la vez:** los tonos no se distinguen; se limitó a 8 con color elegible.
- **Pantalla aparte:** se prefirió la pestaña dentro de Temas, que comparte el deslizador y las acciones.
