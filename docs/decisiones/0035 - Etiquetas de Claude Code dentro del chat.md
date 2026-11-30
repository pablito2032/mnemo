---
tags: [mnemo, decision]
numero: "0035"
estado: aceptada
fecha: 2026-10-24
---

# 0035 · Etiquetas de Claude Code dentro del chat

**Estado:** aceptada · **Fecha:** 2026-10-24

## Contexto
[[decisiones/0034 - Títulos de Claude Code sin etiquetas|0034]] limpió los títulos, pero los mensajes seguían iguales. En la base real, dentro del diálogo del usuario había:

- 97 mensajes con `<pasted_content id="…">…</pasted_content id="…">` (el cierre también lleva el id). En 30 de ellos hay texto escrito alrededor de lo pegado.
- 50 avisos `<task-notification>` de tareas en segundo plano, que se veían como mensajes tuyos.
- 10 mensajes de un `!`: 5 con `<bash-input>` y 5 con la salida (`<bash-stdout>`, `<bash-stderr>`).

Las etiquetas del texto pegado, además, entraban al índice FTS: buscar "content", "pasted" o "id" traía esos mensajes.

## Decisión
Al importar (`src/importers/claude-code/parse.ts`):

| Mensaje del usuario | Tipo | Texto |
| --- | --- | --- |
| Empieza con `<task-notification>` | `system` (aviso) | Tal cual |
| Empieza con `<bash-input>`, `<bash-stdout>` o `<bash-stderr>` | `command` | Tal cual |
| Texto con `<pasted_content>` | `text` | Las etiquetas pasan a dos caracteres de control: `\u000e` abre y `\u000f` cierra |

Pablo eligió la marca invisible en vez de guardar las etiquetas tal cual. El código común está en `src/core/pasted.ts` (`markPasted`, `unmarkPasted`, `splitPasted`):

- El visor parte el mensaje en lo escrito y lo pegado, y muestra lo pegado en un recuadro "Texto pegado", en todos los formatos. El resaltado y el salto de la búsqueda funcionan adentro del recuadro.
- Los fragmentos de la búsqueda y el título sacan las marcas.
- Los avisos y los `!` dejan de ser diálogo: se ven en los tramos plegados como "Aviso" y "Comando" ([[decisiones/0031 - Pasos plegados en el visor|0031]]).

## Consecuencias
- El FTS no indexa las etiquetas: el tokenizer `unicode61` toma los caracteres de control como separadores.
- Los paquetes de la etapa 3 tienen que pasar el texto por `unmarkPasted`, o usar `splitPasted` si quieren marcar lo pegado.
- Lo guardado ya no es idéntico al JSONL. Solo se pierde el id del texto pegado, que no significa nada.
- Cambian los tokens de diálogo de las sesiones con avisos o `!`, y por lo tanto la proporción de diálogo ([[decisiones/0032 - Orden de la lista y la búsqueda|0032]]).
- Para corregir lo que ya estaba importado hay que correr `npm run import -- claude-code --force` (hecho el 2026-10-24).

## Alternativas descartadas
- **Guardar las etiquetas tal cual y limpiarlas al mostrar:** la base quedaba idéntica al original, pero la búsqueda daba falsos resultados por las palabras de la etiqueta. Además, los fragmentos y los paquetes tenían que limpiarlas por su cuenta.
- **Convertir lo pegado en una cita Markdown (`> `):** en la base quedaban prefijos que ensucian los paquetes y el texto copiado, y una cita del propio usuario no se distingue de lo pegado.
- **Pasar los avisos a `meta`:** `meta` es contenido que agrega la app (skills, adjuntos). Un aviso de tarea es un aviso, así que va como `system`.
