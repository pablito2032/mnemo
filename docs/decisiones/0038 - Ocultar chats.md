---
tags: [mnemo, decision]
numero: "0038"
estado: aceptada
fecha: 2026-10-24
---

# 0038 · Ocultar chats

**Estado:** aceptada · **Fecha:** 2026-10-24

## Contexto
Hay chats que Pablo no quiere ver, porque no le sirven o porque molestan en la lista. No se pueden borrar: la próxima importación los traería de nuevo, y Mnemo guarda copia de todo ([[decisiones/0023 - Chats faltantes marcados|0023]]).

## Decisión
Pablo eligió las opciones recomendadas:

1. **Hacerlo ahora**, en la etapa 2, junto con las etiquetas ([[decisiones/0039 - Etiquetas de los chats|0039]]).
2. **Oculto en todos lados.** Un chat oculto no aparece en la lista ni en la búsqueda. El filtro "Ocultos: Ocultar / Mostrar / Solo" vale para las dos y va en la dirección (`hidden=show|only`). Al final de los resultados de una búsqueda, un aviso dice cuántos ocultos coinciden ("Hay 2 chats ocultos que coinciden. Mostrar ocultos"), para que no se pierdan.

Cómo funciona:
- La tabla `hidden_conversations` guarda los ocultos por `(source, external_id)`, como `branch_choices` ([[decisiones/0037 - Ramas de la app en el visor|0037]]). Así sobreviven a reimportar con `--force`.
- La API suma `hidden=true|false` a los filtros de `/api/conversations` y `/api/search` (sin el parámetro, trae todos), `hidden` en cada fila y `PUT /api/conversations/:id/hidden` con `{ "hidden": true | false }`.
- En el chat, el botón "Ocultar chat" va a la derecha de las etiquetas. Un chat oculto muestra arriba "Ocultaste este chat…" con "Volver a mostrarlo".
- Después de ocultar, la fila queda en la lista, marcada "oculto", hasta recargar. Así se ve que funcionó y se puede deshacer.
- Las cuentas de las etiquetas no incluyen los ocultos ni las sesiones continuadas, igual que la lista de entrada.

## Consecuencias
- Los chats que molestan desaparecen sin perder nada.
- La etapa 3 tiene que decidir si un paquete puede incluir chats ocultos. Lo natural es que sí, si se eligen a mano.
- El conector MCP (etapa 6) tiene que pedir `hidden=false`, igual que `continued=false`.

## Alternativas descartadas
- **Ocultarlos solo de la lista y dejarlos en la búsqueda:** los chats que molestan volverían a aparecer al buscar.
- **Borrarlos de la base:** la próxima importación los traería de vuelta. Habría que guardar una lista negra, que es lo mismo que ocultarlos pero sin poder verlos.
- **Guardar el oculto como columna de `conversations`:** se perdería si un día se rearma la fila. Por id externo es como ya se guarda la rama fijada.
