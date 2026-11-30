---
tags: [mnemo, decision]
numero: "0033"
estado: aceptada
fecha: 2026-10-23
---

# 0033 · Fragmentos de búsqueda limpios

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
Cada resultado de la búsqueda muestra un fragmento del mensaje que mejor coincide ([[decisiones/0027 - Búsqueda en el visor|0027]]). FTS5 lo arma con `snippet()` sobre el texto tal como está guardado. Por eso el diálogo traía los símbolos de Markdown (`**`, ` ``` `, `#`, `|`) y las herramientas, el JSON escapado (`{"returncode":0,"stdout":"","stderr":""}`, `\"`, `\n`). Dentro del chat abierto eso no pasa, porque se muestra con formato ([[decisiones/0030 - Formato Markdown en los mensajes|0030]], [[decisiones/0031 - Pasos plegados en el visor|0031]]).

## Decisión
Limpiar el fragmento **en el visor, al mostrarlo** (`cleanSnippet` en `web/src/snippet.ts`, usado por `SearchResults.tsx`), según el tipo de mensaje:

| Tipo | Qué se hace |
| --- | --- |
| Diálogo, razonamiento, resumen de compactación, contenido adjunto | `stripMarkdown`: saca encabezados, viñetas, casillas, citas, cercos de código, comillas invertidas, `**`, `~~`, líneas horizontales y separadores de tabla. Las filas de tabla quedan como `a · b` y los enlaces e imágenes, con su texto. La cursiva con `*` se saca solo si los dos asteriscos están en la misma línea (así `src/*.ts` y `2 * 3` quedan como están). Los `_` no se tocan, por los nombres como `my_var` o `__init__`. |
| Llamada a herramienta, resultado de herramienta, otros | Si parece JSON, `jsonToText` lo pasa a `campo: valor · campo: valor`: desescapa los textos y omite los campos vacíos o `null`. Si no parece JSON (las salidas de Claude Code), queda tal cual. |
| Comando, sistema | Tal cual. |

Detalles:
- **Las marcas de resaltado se respetan.** `MATCH_START`/`MATCH_END` siempre rodean palabras y la limpieza solo saca símbolos, así que el resaltado sobrevive. Si una marca queda entre la barra y la letra de un escape (`\n` + `npm` es la palabra `nnpm` para FTS5), se pone después del carácter desescapado.
- **JSON cortado.** El fragmento puede empezar o terminar en cualquier punto, así que no sirve `JSON.parse`. `jsonToText` recorre el texto carácter por carácter. Si arranca cortado ("…"), supone que empieza dentro de un texto, porque los valores son lo largo del JSON.
- **Cuándo es JSON.** Si el fragmento es el principio del texto, es JSON cuando arranca con `{`, `[` o `"`. Si está cortado, cuando trae algo que solo aparece en JSON (`":`, `","`, `\"`, `\n` escapado).

## Consecuencias
- Los fragmentos se leen como texto, igual que el chat abierto.
- El servidor y la API no cambian: `snippet` sigue trayendo el texto crudo, y otro cliente puede limpiarlo a su manera.
- Es una heurística. Un fragmento cortado que arranca fuera de un texto JSON (por ejemplo, en un número) puede quedar algo desprolijo. Un resultado de herramienta que no es JSON pero trae `":` se trataría como JSON.

## Alternativas descartadas
- **Guardar una versión en texto plano y buscar sobre ella:** obliga a una migración y a reindexar todo, y el chat abierto tendría que resaltar sobre otro texto distinto del que muestra.
- **Limpiar en el servidor, con SQL o al armar la respuesta:** se puede, pero la limpieza es solo de presentación, y en el visor queda junto a `splitMarked` y a sus pruebas.
- **Renderizar el fragmento con el Markdown completo:** un fragmento cortado suele tener bloques sin cerrar y se vería roto. Además, en una línea de tres renglones el formato no aporta.
