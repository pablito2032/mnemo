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
- **Sesiones hijas:** si `session.parent_id` no es nulo, se importan igual y sus mensajes quedan con `isSidechain: true`. La fase 2 decidirá si se ocultan o se filtran.
- **Mapeo de partes:** `text` → `text`; `reasoning` → `thinking`; `tool` → `tool_use` y `tool_result`; `synthetic` e `ignored` → `meta`; `file` → `image` u `other`; `step-start`, `step-finish`, `snapshot`, `patch`, `agent` y `retry` se ignoran; lo desconocido → `other`.
- **Metadata:** se guardan `models`, `providers`, `opencodeVersion`, `slug`, `agent`, `model`, `parentId`, `cost` y `archivedAt`.
- **Etiqueta visible:** “OpenCode”, con ícono y color propios en la lista, los filtros y los paquetes.
- **La fase 2 queda para otra sesión:** lectura automática mientras corre `npm start` (vigilar el DB y su WAL), ajuste para prenderla/apagarla, filtro de subagentes y manejo de sesiones archivadas o borradas.

## Consecuencias
- Las sesiones viejas de OpenCode se pueden traer con un comando y quedan en la misma base, la búsqueda, los temas y los paquetes que las demás fuentes.
- La importación es incremental: una sesión sin cambios no se vuelve a leer.
- El esquema de OpenCode puede cambiar entre versiones; el parser concentra ese riesgo en `src/importers/opencode/parse.ts`.
- Mientras no exista la fase 2, hay que correr el comando a mano para ver sesiones nuevas.
- Las sesiones hijas aparecen como chats aparte hasta que se defina su tratamiento.
- Si el DB está bloqueado o le falta el `-shm`, la lectura puede fallar; la fase 2 debería usar `db.backup()` a un temporal como respaldo.

## Alternativas descartadas
- **Leer los archivos JSON de OpenCode:** no existen como fuente estable; el DB es la fuente real.
- **Copiar el DB antes de leerlo siempre:** más lento y con riesgo de leer una copia vieja; se deja como fallback para la fase 2.
- **Hacer la importación en vivo en esta misma sesión:** el usuario pidió cerrar primero la fase 1 y dejar la fase 2 documentada para retomarla.
- **Ignorar las sesiones hijas:** se perderían los subagentes; se importan marcadas para decidir después.
