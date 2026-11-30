---
tags: [mnemo, decision]
numero: "0034"
estado: aceptada
fecha: 2026-10-24
---

# 0034 · Títulos de Claude Code sin etiquetas

**Estado:** aceptada · **Fecha:** 2026-10-24

## Contexto
Cuando una sesión de Claude Code no tiene nombre ni `ai-title`, el título sale del primer mensaje de texto del usuario. Ese mensaje a veces trae etiquetas que agrega Claude Code, y esas etiquetas quedaban en la lista y al ordenar por título ([[decisiones/0032 - Orden de la lista y la búsqueda|0032]]):

- `<pasted_content id="…">`: texto pegado por el usuario.
- `<bash-input>…</bash-input>`: un comando de consola escrito con `!`. Su salida llega aparte, en `<bash-stdout>` y `<bash-stderr>`.
- `<task-notification>`: un aviso automático de una tarea en segundo plano. No lo escribió el usuario.

Además, 87 sesiones no tenían título. Todo lo que escribió el usuario era un comando con argumentos (`/implement 005-stock-y-depositos`), y esos comandos se salteaban.

## Decisión
Limpiar el título **al importar** (`pickTitle` en `src/importers/claude-code/parse.ts`). Se recorren los mensajes del usuario del hilo principal, en orden, y gana el primero que sirve:

| Mensaje | Título |
| --- | --- |
| Texto con `<pasted_content>` | El contenido, sin la etiqueta |
| `<bash-input>cmd</bash-input>` | `! cmd` |
| `<task-notification>`, `<bash-stdout>`, `<bash-stderr>` | Se saltea |
| Comando con argumentos | `/nombre argumentos` |
| Comando sin argumentos (`/clear`, `/retomar`) | Se saltea |
| Otro texto | Tal cual |

El orden de prioridad no cambia: nombre puesto a mano > `custom-title` > `ai-title` > primer mensaje.

## Consecuencias
- Ya no quedan títulos con etiquetas, y las 87 sesiones sin título ahora muestran su comando.
- El título queda limpio en la base, así que también salen bien la búsqueda por título (`conversations_fts`) y el orden.
- Para corregir lo que ya estaba importado hay que correr `npm run import -- claude-code --force`. El título entra en el hash, así que la sesión se actualiza.
- Los mensajes no cambian: dentro del chat, el texto pegado sigue mostrando la etiqueta `<pasted_content>`.

## Alternativas descartadas
- **Limpiar al mostrar:** no toca la base, pero habría que repetir la limpieza en la lista, la búsqueda por título y el orden, y el índice FTS seguiría con las etiquetas.
- **Usar el primer texto aunque haya un comando antes:** en las sesiones que arrancan con `/implement …`, ese texto suele ser una aclaración posterior o un aviso. El comando describe mejor la sesión.
