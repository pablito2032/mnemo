---
tags: [mnemo, decision]
numero: "0039"
estado: aceptada
fecha: 2026-10-24
---

# 0039 · Etiquetas de los chats, que son también los temas de la etapa 7

**Estado:** aceptada · **Fecha:** 2026-10-24

## Contexto
Pablo quiere agrupar chats poniéndoles etiquetas a mano y después filtrar por ellas. El plan ya preveía temas para la etapa 7: la app los sugiere y uno los corrige (tablas `topics` / `conversation_topics` en [[03 - Plan técnico]]). La etapa 3 (paquetes) se beneficia de poder elegir chats por grupo.

## Decisión
Pablo eligió las opciones recomendadas:

1. **Hacerlas ahora**, antes de los paquetes, junto con ocultar ([[decisiones/0038 - Ocultar chats|0038]]).
2. **Etiquetas y temas son lo mismo.** Hay una sola tabla de etiquetas. Ahora las pone Pablo. En la etapa 7 la app va a sugerir más, marcadas como sugeridas (`origin = 'suggested'`), para aceptarlas o sacarlas. Las tablas `topics` / `conversation_topics` del plan pasan a ser `tags` / `conversation_tags`.

Cómo funciona:
- `tags`: id, nombre y `name_key` único, que es el nombre sin mayúsculas ni acentos. Así "Diseño" y "diseno" son la misma etiqueta. Los nombres se guardan sin espacios de más y con hasta 40 letras.
- `conversation_tags`: etiqueta, `(source, external_id)` del chat (sobrevive a reimportar), `origin` (`manual` o `suggested`) y fecha. Al poner a mano una sugerida, pasa a manual. Borrar una etiqueta la saca de todos sus chats.
- La API suma `tags` en cada fila, ordenadas por nombre, y estas rutas:
  - `GET /api/tags`: cada etiqueta con su cantidad de chats, sin contar los ocultos ni las continuadas.
  - `POST /api/tags` `{ name }`: crea la etiqueta o devuelve la que ya existe.
  - `PATCH /api/tags/:id` `{ name }`: renombra. Si choca con otra etiqueta, responde 409.
  - `DELETE /api/tags/:id`: borra.
  - `PUT` y `DELETE /api/conversations/:id/tags/:tagId`: pone o saca la etiqueta de un chat.
- Filtros `tags=<id>,<id>` (los chats que tienen **todas**, como se combinan los demás filtros) y `untagged=true` (sin ninguna etiqueta), en la lista y en la búsqueda. En la dirección del visor van como `tags=3,7` o `tags=none`.
- Visor:
  - En el chat, "Etiquetas:" con las fichas (× para sacar) y "+ Etiqueta". Ese botón abre un cuadro que sugiere las existentes (sin mayúsculas ni acentos) y ofrece "Crear …" si el nombre es nuevo.
  - En la lista, las etiquetas van debajo de cada fila.
  - En el panel de filtros, una ficha por etiqueta con su cantidad, más "Sin etiqueta". "Editar" deja renombrarlas o borrarlas (pide confirmar).
  - Renombrar o borrar se ve enseguida en la lista y en el chat abierto, sin recargar.

## Consecuencias
- Desde la etapa 3, un paquete se puede armar eligiendo una etiqueta.
- La etapa 7 no necesita otro concepto: sus temas automáticos entran como etiquetas sugeridas.
- Las etiquetas no tienen color propio. Quedan grises hasta la revisión final del diseño.
- No se puede etiquetar ni ocultar varios chats a la vez. Queda como pendiente.

## Alternativas descartadas
- **Dejarlas para la etapa 7, junto con los temas automáticos:** la etapa 3 no podría armar paquetes por grupo.
- **Etiquetas y temas por separado:** serían dos conceptos casi iguales en la interfaz.
- **Filtrar por "alguna de las etiquetas" en vez de "todas":** los demás filtros se suman entre sí. Elegir varias etiquetas sirve más para acotar. Si hace falta, se puede sumar un selector.
