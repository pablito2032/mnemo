---
tags: [mnemo, decision]
numero: "0036"
estado: aceptada
fecha: 2026-10-24
---

# 0036 · Cadenas de sesiones de Claude Code

**Estado:** aceptada · **Fecha:** 2026-10-24

## Contexto
Cuando una sesión de Claude Code se continúa en otra (por ejemplo, al mandarla a segundo plano), el JSONL de la vieja termina con una entrada `continued-in` que apunta a la nueva. El parser ya la guardaba en `metadata.continuedIn`.

Al revisar la base real apareció algo que no estaba previsto: **la sesión nueva copia entera a la vieja**, con los mismos ids de mensaje (`uuid`), y recién después sigue con lo propio. En esta PC:

| Vieja → nueva | Mensajes de la vieja | Copiados en la nueva |
| --- | --- | --- |
| Profe app para Android | 336 | 336, en las posiciones 0 a 335 |
| Carpetas de material de clase | 265 | 265, en las posiciones 0 a 264 |

También hay una tercera: la sesión anterior de mnemo sigue en la de hoy, y entra al reimportar.

Las compactaciones (`isCompactSummary`) no arman cadenas: quedan dentro de la misma sesión.

Mostrar las dos sesiones completas duplicaba todo en la lista y en la búsqueda.

## Decisión
Pablo eligió las dos opciones recomendadas:

1. **En la lista y la búsqueda se ve solo la última sesión de la cadena.** La vieja se oculta de entrada. Un filtro nuevo, **"Continuadas: Ocultar / Mostrar / Solo"**, la deja ver, y queda en la dirección (`continued=show|only`).
   - La sesión vieja se oculta solo si la que la continúa está en la base; si no, es la única copia y se muestra.
   - El conteo de cada carpeta en el filtro de proyecto tampoco cuenta las sesiones continuadas.
   - Las filas llevan la marca "continúa otra" (la nueva) o "sigue en otra" (la vieja, cuando se muestra).
2. **Dentro de la sesión nueva, lo copiado va en un tramo plegado:** "Historia de la sesión anterior: N mensajes de diálogo, copiados al continuarla". Al abrirlo trae el enlace a la sesión anterior, y después del tramo sigue "Acá empieza esta sesión".
   - Si el resultado de la búsqueda cae en lo copiado, el tramo se abre solo.
   - Con el tramo cerrado, sus pasos no se piden aunque el modo sea "Abiertos".
   - La sesión vieja muestra un aviso "Esta sesión sigue en otra" con el enlace "Abrir la continuación".

Cómo está hecho:

- **Migración `005_session_chains.sql`:** columna generada `continued_in` (virtual, sale de `metadata`) con índice `(source, continued_in)`. No hace falta reimportar, y el enlace se resuelve al consultar, porque la sesión vieja puede importarse antes que la nueva.
- **`src/db/queries.ts`:**
  - `NEXT_ID` y `PREVIOUS_ID` dan `continuedInId` y `continuesId` en cada fila.
  - El filtro `continued` usa la misma condición.
  - `getConversation` suma `previous` (con `copiedUntilSeq`) y `next`.
- **`copiedUntilSeq`:** es la última posición de la sesión nueva con un `external_id` que también está en la vieja. Se verificó en la base real que lo copiado es un prefijo exacto.
- **API:** `continued=true|false` en `/api/conversations` y `/api/search`. Sin el parámetro devuelve todas, igual que `missing`. El visor manda `continued=false` de entrada.

## Consecuencias
- Sin duplicados en la búsqueda y la lista; la historia completa sigue a mano en la sesión nueva.
- Los tokens y la cantidad de mensajes de la sesión nueva incluyen lo copiado.
- La API sin parámetros sigue devolviendo las dos sesiones: quien la use desde afuera (por ejemplo, el conector MCP de la etapa 6) tiene que pasar `continued=false`.
- Etapa 3: un paquete que incluya la sesión nueva ya trae la vieja; no hace falta sumar las dos.

## Alternativas descartadas
- **Mostrar todas, con marca:** no esconde nada, pero la búsqueda trae el mismo texto dos veces.
- **Todo seguido con un separador:** la sesión nueva arrancaría con cientos de mensajes que ya se vieron.
- **Cortar la copia al importar:** la base no duplica nada, pero la sesión nueva sola queda sin contexto y depende de que la vieja siga en la base.
- **Guardar el enlace resuelto como columna al importar:** obliga a enlazar después de cada importación (el orden de los archivos no está garantizado) y a reimportar. La columna generada evita las dos cosas.
