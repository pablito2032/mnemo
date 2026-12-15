---
tags: [mnemo, decision]
numero: 0070
estado: aceptada
fecha: 2026-12-10
---

# 0070 · Sesiones de OpenCode

**Estado:** aceptada · **Fecha:** 2026-12-10

## Contexto
OpenCode guarda sus sesiones en `C:\Users\Pablo\.local\share\opencode\opencode.db`, una base SQLite con WAL y las tablas `session`, `message`, `part` y `project` (versión 1.19.6). Los mensajes traen partes de texto, razonamiento, herramientas, archivos y pasos internos; las sesiones hijas se enlazan con `session.parent_id`. Mnemo ya tenía un adaptador por fuente (`claude-app` y `claude-code`), pero no leía nada de OpenCode.

## Decisión
Se suma OpenCode como tercera fuente, en dos fases. Esta sesión hizo la **fase 1: importación manual y por CLI**.
- **Se lee el DB directo, en solo lectura**, con `better-sqlite3` y `readonly: true`. No se copia ni se modifica el archivo de OpenCode.
- **Ruta:** `MNEMO_OPENCODE_DB` si está definida; si no, `XDG_DATA_HOME/opencode/opencode.db` o `~/.local/share/opencode/opencode.db` (en Windows, `%USERPROFILE%\.local\share\opencode\opencode.db`).
- **Comando:** `npm run import -- opencode [--force] [--dir <ruta opencode.db>]`. Sin `--force`, saltea las sesiones cuyo `time_updated` no cambió.
- **Sesiones hijas:** si `session.parent_id` no es nulo, se importan igual y sus mensajes quedan con `isSidechain: true`. La fase 2 las oculta por defecto con el filtro “Subagentes”.
- **Mapeo de partes:** `text` → `text`; `reasoning` → `thinking`; `tool` → `tool_use` y `tool_result`; `synthetic` e `ignored` → `meta`; `file` → `image` u `other`; `step-start`, `step-finish`, `snapshot`, `patch`, `agent` y `retry` se ignoran; lo desconocido → `other`.
- **Metadata:** se guardan `models`, `providers`, `opencodeVersion`, `slug`, `agent`, `model`, `parentId`, `cost` y `archivedAt`.
- **Etiqueta visible:** “OpenCode”, con ícono y color propios en la lista, los filtros y los paquetes.
### Esquemas: el viejo (1.19) y el nuevo (2.5)
El 2026-12-14 se vio que OpenCode ya no escribe en `session`/`message`/`part`: las sesiones nuevas viven en `session_v2`/`session_message`/`session_part`, y el vigilante miraba solo la tabla vieja, así que lo de ese día no entraba. El lector ahora junta los dos esquemas por id de sesión (el nuevo pisa al viejo donde hay dato, y `time_updated` es el máximo de los dos); por mensaje valen primero las partes viejas y después las nuevas. En el esquema nuevo el rol va en `type`, el modelo en `data.model.{id,providerID}`, el texto del usuario en `data.text` (sin parte), las compactaciones en `data.summary` (se guardan como `compact_summary`) y las herramientas usan `name` con la salida en `state.content`.

### Fase 2 · lectura en vivo (hecha el mismo día)
- **Servicio `OpencodeLive`** (`src/sync/opencode-live.ts`), parecido al de Claude Code: mira la carpeta del DB con `fs.watch`, filtra `opencode.db`, `-wal` y `-shm`, espera 800 ms de silencio (tope 5 s), y además compara `MAX(time_updated)` cada 4 s como respaldo. Corre dentro de `npm start`.
- **Ajuste propio `liveOpencode`**, separado de `liveClaudeCode`: sin valor, arranca prendido solo si existe la base; `"1"` y `"0"` lo fuerzan. Se prende y apaga desde un interruptor “OpenCode” en la cabecera y desde `PUT /api/settings`.
- **Estado y avisos:** `GET /api/live/opencode` y el evento SSE `"opencode"` informan `enabled`, `watching`, `error`, `lastSyncAt` y `dbPath`. Los chats importados llegan por el evento `"sync"` de siempre.
- **Si la lectura falla** por bloqueo, WAL o `-shm`, `importOpencodeResilient` reintenta sobre una copia temporal: primero `db.backup()`; si no, copia el DB con sus `-wal`/`-shm` y hace `wal_checkpoint(TRUNCATE)` solo en la copia. Nunca escribe en la base de OpenCode.
- **Subagentes:** nuevo filtro “Subagentes” (`sidechain`), oculto por defecto en la lista, la búsqueda, los contadores de proyecto, las etiquetas y el conector MCP; se puede ver “con” o “solo”. El chat padre sigue abriendo igual.
- **Archivadas:** las sesiones con `time_archived` se saltean por defecto (contador `archived` en el reporte y en el CLI); `includeArchived` las trae.

## Consecuencias
- Las sesiones de OpenCode entran solas mientras el visor está abierto y quedan en la misma base, la búsqueda, los temas y los paquetes que las demás fuentes.
- La importación es incremental: una sesión sin cambios no se vuelve a leer.
- El esquema de OpenCode puede cambiar entre versiones; el parser concentra ese riesgo en `src/importers/opencode/parse.ts`.
- Los subagentes ya no ensucian la lista ni los resultados por defecto, pero no se pierden: están detrás del filtro.
- La lectura en vivo no toca el archivo de OpenCode y tolera bloqueos con una copia temporal; si la copia también falla, el error se ve en el interruptor y se reintenta.
- `workDirsFor` no necesitó cambios: las carpetas de OpenCode ya entraban por `listProjectFolders` para los paquetes.

## Alternativas descartadas
- **Leer los archivos JSON de OpenCode:** no existen como fuente estable; el DB es la fuente real.
- **Copiar el DB antes de leerlo siempre:** más lento y con riesgo de leer una copia vieja; se usa solo como fallback.
- **Hacer la importación en vivo en la misma sesión que la fase 1:** el usuario pidió cerrar primero la fase 1 y retomar la fase 2 aparte.
- **Ignorar las sesiones hijas:** se perderían los subagentes; se importan marcadas y se ocultan con el filtro.
- **Reusar el interruptor de Claude Code:** el usuario pidió uno aparte, porque las dos fuentes pueden estar instaladas o no por separado.
