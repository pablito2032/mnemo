---
tags: [mnemo, decision]
numero: "0025"
estado: aceptada
fecha: 2026-10-23
---

# 0025 · Búsqueda de texto completo

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
El criterio de "listo" de la etapa 2 es encontrar cualquier chat en segundos. La base ya tenía `messages_fts` (FTS5, sin distinguir acentos), pero faltaba la ruta de la API, una forma segura de pasarle a FTS5 lo que escribe la persona, y buscar también por título.

## Decisión
- **`GET /api/search?q=…`** devuelve **un resultado por chat**, no por mensaje. Cada resultado trae:
  - Los datos del chat.
  - `matches`: cuántos mensajes coinciden.
  - `titleHighlight`: el título con las coincidencias marcadas, si el título coincidió.
  - `hit`: el mensaje que mejor coincide, con `seq`, `kind` y un fragmento, para que el visor salte a ese mensaje.
- **Las coincidencias se marcan con `` y ``** (caracteres de uso privado de Unicode), exportados como `MATCH_START` y `MATCH_END`. Así el visor resalta sin insertar HTML ni confundirse con texto real del chat.
- **Cómo se interpreta lo que se escribe** (`toFtsQuery`):
  - Cada palabra suelta busca por prefijo (`deci` encuentra "decisión").
  - Lo que va entre comillas busca la frase exacta.
  - Todas las partes tienen que estar.
  - Todo se pasa entre comillas a FTS5: `NOT`, `OR`, `NEAR`, paréntesis o asteriscos no rompen la consulta ni cambian su sentido.
- **Búsqueda por título:** la migración `003_title_search.sql` crea `conversations_fts`, que se mantiene con triggers y se llena al aplicar la migración.
- **Orden configurable** con `sort`:
  - `relevance` (por defecto): primero los chats que coinciden en el título y después por bm25 del mejor mensaje.
  - `recent`: por fecha.
- **Mismos filtros que la lista** (`source`, `project`, `from`, `to`, `missing`, `limit`, `offset`), más `thread=main|all` y `kinds`.
- **Por defecto busca en todos los tipos de mensaje**, incluidas las herramientas: sirve para encontrar un comando o un error. Con `kinds=text` se busca solo en el diálogo. El visor va a ofrecer los dos modos.
- **El fragmento se calcula solo para los resultados de la página.** Calcularlo para todas las coincidencias tardaba 0,7 s con "sqlite" y 2,5 s con "el". Así, con la base real, la mayoría de las búsquedas tardan 4 a 80 ms; la peor ("el", 388 chats y 50 por página) tarda 0,3 s.

## Consecuencias
- Ya se puede buscar en todos los chats, desde la API.
- Con el orden por defecto, el mejor mensaje de un chat de Claude Code suele ser un resultado de herramienta. Si molesta, el visor puede pedir `kinds=text` por defecto.
- Los chats sin título (`title` nulo) solo se encuentran por sus mensajes.

## Alternativas descartadas
- **Un resultado por mensaje:** un chat con 40 coincidencias taparía al resto.
- **Pasar la consulta a FTS5 tal cual:** una comilla o un paréntesis suelto daría error, y la sintaxis de FTS5 no es intuitiva.
- **Buscar títulos con `LIKE`:** no ignora acentos igual que FTS5 y no da relevancia.
- **Búsqueda por significado (embeddings):** queda para la etapa 7, con Ollama.
