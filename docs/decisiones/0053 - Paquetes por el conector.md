---
tags: [mnemo, decision]
numero: 0053
estado: aceptada
fecha: 2026-11-20
---

# 0053 · Paquetes por el conector

**Estado:** aceptada · **Fecha:** 2026-11-20

Segundo paso de la etapa 6 ([[04 - Etapas#6. Conector MCP y modo híbrido]]). Sigue a [[0052 - Conector MCP por stdio|0052]] y usa los paquetes de [[0040 - Paquetes en modo completo|0040]] con los modos de [[0047 - Diseño de los resúmenes|0047]].

## Contexto
El conector ya buscaba y traía chats sueltos. Faltaba que Claude pudiera traer un paquete armado en la app, sin pegar el .md. Es la base del modo híbrido: un paquete con resúmenes y Claude que trae el detalle con `get_chat`.

El .md del paquete está escrito como si la persona le hablara a Claude ("Te paso 3 chats…", "Lo que quiero ahora"). Por el conector es Claude quien lo pide, en medio de un chat que ya tiene su propio pedido.

## Decisión
Dos herramientas nuevas, `list_packs` y `get_pack`, en `src/mcp/tools.ts`. Pablo eligió las opciones recomendadas en las cuatro preguntas:

1. **Contenido:** lo que dice el paquete. Se respeta lo elegido en el panel (Diálogo, herramientas abreviadas o Todo) y el modo de cada chat (completo, Resumen o Solo lo útil). Si a un chat le falta el resumen, va completo, igual que en el .md. Las sesiones que otra del paquete ya copia van una sola vez ([[0036 - Cadenas de sesiones de Claude Code|0036]]).
2. **Ocultos:** no van, con aviso ("1 chat del paquete está oculto en Mnemo y no se comparte por el conector"). Se sacan antes de numerar, así no quedan huecos. Si la sesión que continúa a otra está oculta, la vieja vuelve a entrar.
3. **Páginas:** por chats enteros, con el tope de `mcp_page_tokens` (8.000 por defecto). Un chat que solo no entra en una página va como **referencia**: su título, datos, id y "es parte del paquete, pero ocupa ~N tokens y no entra en una respuesta: traelo con get_chat id=X si hace falta" (la primera versión decía solo "ocupa ~N tokens: leelo con get_chat…", y en la prueba de Pablo Claude entendió que el chat "no vino en el paquete"). Si el paquete no es "Diálogo", aclara que `get_chat` trae solo el diálogo. El final de cada página dice cuántos chats faltan y desde qué `from` seguir.
4. **Voz:** cabecera neutra ("Paquete X · id N", cuántos chats y tokens, qué va de cada uno) y la nota como "Nota del paquete", aclarando que se escribió para abrir un chat nuevo y que manda lo que la persona pida ahora. No van "Te paso…" ni "Lo que quiero ahora".

Además:
- Cada chat lleva su id en la línea de datos (el .md no lo lleva), para poder pedirlo con `get_chat`.
- `list_packs` da por paquete el id, el nombre, los chats que salen, los tokens aproximados, cuántos van resumidos, cuántos ocultos quedan afuera y la fecha del último cambio. Arma cada paquete para contarlo (20 ms con los 3 paquetes de la base real).
- Las instrucciones del servidor dicen que, si la persona nombra un paquete o pide su memoria de un tema, empiece por `list_packs`.
- `packEntries`, `includedIn` y `renderCached` (de `src/db/packs.ts`), y `CONTENT_LABEL` y `day` (de `src/packs/render.ts`) pasaron a exportarse para armar el paquete igual que el .md.

## Consecuencias
- Un paquete se trae desde cualquier chat de Claude Code (y de Desktop cuando se pruebe) sin pegar nada.
- Los chats grandes no llenan el contexto: Claude ve que existen y decide si los lee. Es casi el modo híbrido. Falta que el paquete pueda marcar chats como "híbrido" (resumen y referencia a la vez).
- Con un paquete en "Todo", un chat que va como referencia solo se puede leer en modo diálogo (ver el pendiente del modo elegible en `get_chat`).
- La nota del paquete no está pensada para el conector: puede no tener sentido fuera de un chat nuevo. Por eso va como dato y no como pedido.

## Alternativas descartadas
- **Siempre solo el diálogo:** más liviano, pero ignora cómo se armó el paquete.
- **Que Claude elija el contenido:** un parámetro más para adivinar.
- **Entregar los ocultos:** si se sumaron al paquete se querían compartir, pero rompe la regla de [[0052 - Conector MCP por stdio|0052]], según la cual un oculto nunca sale por el conector.
- **Cortar los chats grandes entre páginas:** llega todo, pero Claude puede tener que pedir muchas páginas de algo que no necesita.
- **El mismo texto que el .md:** "Lo que quiero ahora" puede chocar con lo que se pide en el chat actual.
