---
tags: [mnemo, decision]
numero: "0066"
estado: aceptada
fecha: 2026-11-27
---

# 0066 · Revisión del diseño (primera parte): barra de arriba, inicio, íconos de la fuente y logo

**Estado:** aceptada · **Fecha:** 2026-11-27

## Contexto
Empieza la revisión final del diseño, que se había dejado para cuando estuviera todo lo que la interfaz tiene que mostrar, antes de escribir el README para publicar ([[decisiones/0042 - Distribución por el repositorio|0042]]). Se sacaron capturas de cada pantalla con la base real, en claro, en oscuro y a 1280×720, y aparecieron cinco cosas:
- La cabecera de la lista tenía "Mnemo" y seis botones chicos en dos renglones, con "Paquete" solo abajo. "En vivo" y "Descargas" aparecían un momento después de cargar y movían todo.
- Sin chat abierto, el área grande decía solo "Elegí un chat de la lista": es lo primero que ve quien instala Mnemo.
- Cada fila de la lista llevaba una insignia verde "Claude Code" o celeste "App". Como casi todo es de Claude Code, se repetía y llamaba más la atención que el título.
- No había logo ni ícono: la pestaña del navegador mostraba el genérico.
- En el panel del paquete, el selector quedaba cortado ("Elegí ur"). Este era un error y se arregló sin preguntar.

Pablo eligió la opción recomendada en las cuatro preguntas.

## Decisión
- **Barra de arriba a todo el ancho** (`web/src/components/TopBar.tsx`):
  - A la izquierda, el logo y "Mnemo", que llevan al inicio.
  - Después, "Inicio", "Temas", "Paquete" y, mientras corre una tanda, la de resúmenes.
  - A la derecha, agrupados, los estados "En vivo", "Descargas" y "Conector", con su punto de color.
  - Los botones son livianos, sin borde (`barStyles.ts`: `barButton`, `barPopover`, `dotClass`). Los menús de la derecha se abren hacia la izquierda.
  - Mientras cargan, "En vivo", "Descargas" y "Conector" muestran un punto gris en su lugar, así la barra no salta.
  - La lista arranca directo con la búsqueda.
- **Inicio** (`HomeScreen.tsx`), en lugar del "Elegí un chat":
  - El logo, el nombre y una frase.
  - Los números: chats en total, de Claude Code, de la app y tokens guardados. Salen de `/api/stats` y se actualizan cuando entran chats.
  - Los paquetes recientes: un clic abre el panel con ese paquete, y está "+ Nuevo paquete".
  - El acceso a Temas.
  - El estado de la importación: la lectura en vivo con la última sesión importada, Descargas con la última exportación, y los faltantes si hay.
  - El estado del conector.
  - Con la base vacía, los primeros pasos para traer los chats.
- **La fuente en la lista, como ícono:** un ícono gris chico (terminal para Claude Code, burbuja para la app), con el nombre al pasar el mouse y para el lector de pantalla (`SourceIcon`). Si el chat no tiene proyecto, al lado va "App" en texto. En el chat abierto y en el paquete sigue la insignia de color.
- **Logo:** uno simple en SVG, índigo. Se propusieron tres en `prototipos/logo/opciones.html`: A (constelación de tres chats), B (la M como un camino de nodos) y C (burbuja con renglones). **Pablo eligió la B** y pidió nodos también al pie de las patas. Quedó la M con cinco nodos: arriba y abajo blancos, y el del medio celeste. Va en `Logo.tsx` y en `web/public/favicon.svg`, y se lee bien a 16 px.
- **Selector del paquete:** pasa a su propio renglón, a todo el ancho del panel.

## Consecuencias
- La lista gana alto, y los estados de lo que corre solo quedan juntos y a la vista.
- Quien abre Mnemo por primera vez ve qué tiene y cómo empezar. Quien ya lo usa tiene a mano sus paquetes.
- Cambiar el logo es tocar `Logo.tsx` y `favicon.svg`.
- Sigue la revisión: los controles del encabezado del chat (cuatro renglones de opciones), las pantallas Temas y Paquete, y los diálogos.

## Alternativas descartadas
- **Ordenar la cabecera dentro de la lista, en dos renglones fijos:** cambiaba menos, pero seguía robándole alto a la lista.
- **Dejar la cabecera como estaba y solo reservar el lugar:** no resolvía el desorden.
- **Un inicio simple (logo y atajos):** no aprovechaba el lugar para mostrar el estado.
- **Abrir el último chat leído:** el que llega por primera vez ve igual la pantalla vacía.
- **Insignia solo en los chats de la app:** "sin nada" quería decir Claude Code sin que se notara.
- **Solo el nombre, sin logo, o dejarlo para después:** la pestaña y el README necesitan uno.
- **Logos A (constelación) y C (burbuja):** la A habla del grafo pero no de Mnemo, y la C se parece a otras apps de mensajes.
