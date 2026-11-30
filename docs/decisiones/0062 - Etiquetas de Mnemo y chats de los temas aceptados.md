---
tags: [mnemo, decision]
numero: "0062"
estado: aceptada
fecha: 2026-11-26
---

# 0062 · Las etiquetas que puso Mnemo van punteadas, y los temas aceptados muestran sus chats

**Estado:** aceptada · **Fecha:** 2026-11-26 · Amplía [[decisiones/0058 - Pantalla de temas y su revisión|0058]] y [[decisiones/0059 - Interfaz de la pantalla Temas|0059]]

## Contexto
Al aceptar un tema, sus chats reciben la etiqueta con `origin = 'suggested'` ([[decisiones/0039 - Etiquetas de los chats|0039]]). Pero la lista y el chat no lo mostraban: `TagRef` traía solo id y nombre. Además, la pantalla Temas no listaba los chats de un tema aceptado, así que no había cómo sacar uno, aunque la ruta `DELETE /api/topics/accepted/:tagId/chats/:id` ya existía.

## Decisión
- **Origen en las etiquetas del chat:** un tipo nuevo, `ConversationTag` (extiende `TagRef` con `origin: "manual" | "suggested"`), es el que llevan `ConversationSummary.tags` y las respuestas de `/api/conversations/:id/tags/:tagId`. `Tag` (la lista con la cuenta de chats) sigue sin `origin`, porque ahí no tiene sentido.
- **Borde punteado** en la lista y en el chat para las de Mnemo, con la explicación al pasar el mouse. En el chat, un clic en el nombre la confirma: la pone a mano (`PUT`), lo que pasa `origin` a `manual`, y el borde se vuelve sólido.
- **Chats de cada aceptado:** `AcceptedTopic.chats` trae id, título, `origin` y el ajuste (coseno con el centro del tema; null si al chat le falta el vector), del más típico al menos. La tarjeta los muestra plegados ("▸ Chats del tema (N)"), con la barrita de ajuste, la marca "Mnemo" punteada y una × que lo saca (le quita la etiqueta y no se vuelve a sugerir para ese tema), con "Deshacer".

## Consecuencias
- Se distingue de un vistazo lo que decidió la persona de lo que propuso Mnemo, y se confirma con un clic.
- Los chats que menos encajan en un tema aceptado quedan abajo, que es donde se buscan para sacarlos.

## Alternativas descartadas
- **Sumar `origin` a `TagRef` mismo:** obligaba a inventar un origen para `Tag` y para `createTag`, que no lo tienen.
- **Confirmar con un botón aparte (✓):** sumaba otro control a cada etiqueta; el clic en el nombre alcanza y se explica en el título.
