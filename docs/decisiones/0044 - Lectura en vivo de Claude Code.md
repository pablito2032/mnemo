---
tags: [mnemo, decision]
numero: 0044
estado: aceptada
fecha: 2026-10-30
---

# 0044 · Lectura en vivo de Claude Code

**Estado:** aceptada · **Fecha:** 2026-10-30

## Contexto
La etapa 4 pide no tener que importar nada a mano. Las sesiones de Claude Code son archivos `.jsonl` en `~/.claude/projects` que crecen mientras se trabaja, así que se pueden leer apenas cambian. Había que decidir dónde corre la vigilancia, cómo arranca y cómo se entera la interfaz. El plan técnico preveía chokidar.

## Decisión
Pablo eligió las tres primeras; la cuarta y la quinta son técnicas.

1. **Corre dentro de `npm start`** (`src/sync/claude-code-live.ts`). Funciona mientras el servidor está abierto. Al arrancar se pone al día con una importación completa, que saltea los archivos sin cambios por tamaño y fecha.
2. **Prendida por defecto.** El ajuste `live_claude_code` de `settings` se cambia con `PUT /api/settings` y con el botón "En vivo" de la cabecera.
3. **Aviso en vivo a la interfaz.** `GET /api/events` manda por Server-Sent Events el estado (`status`) y los chats importados (`sync`). La lista y la búsqueda vuelven a pedir lo que tienen cargado, sin atenuarse ni volver al principio. El chat abierto se recarga si es uno de los que cambiaron.
4. **`fs.watch` recursivo de Node en lugar de chokidar.** En Node 24 funciona en Windows, no suma dependencias y alcanza para mirar archivos que crecen.
5. **Cuándo se importa:** cada archivo espera 1,5 s de silencio, con un tope de 10 s, para que una sesión que se escribe sin parar se vea avanzar igual. Solo cuentan `<carpeta>/<id>.jsonl`. Un cambio en una carpeta de proyecto, o un aviso sin nombre de archivo, revisa todo. Lo de las subcarpetas de cada sesión (`tool-results`, `subagents`) se ignora. Si falta la carpeta o falla el vigilante, se muestra el error y se vuelve a probar cada 30 s.

## Consecuencias
- Claude Code queda al día sin importar a mano, y `npm run import -- claude-code` sigue andando igual.
- Con el servidor cerrado no se actualiza nada; se pone al día al volver a abrirlo.
- La importación inicial corre antes de que el servidor escuche: si hay mucho cambiado, tarda más en arrancar.
- Las pruebas de interfaz usan una carpeta de Claude Code propia (`CLAUDE_CONFIG_DIR`), porque si no importarían las sesiones reales de la PC en la base de demostración.
- Una sesión borrada del disco sigue en la base.
- El refresco pide hasta 200 filas, el tope de la API: con más cargadas, la lista se acorta a 200.
- Queda por decidir si Descargas se vigila también con `fs.watch`.

## Alternativas descartadas
- **Proceso aparte (`npm run watch`):** actualiza con el visor cerrado, pero son dos procesos escribiendo en la misma base y el interruptor de la interfaz no lo controla.
- **Apagada por defecto:** más predecible, pero fácil de olvidar en una app que existe para reunir todo.
- **Solo un aviso "Recargar", o nada:** no mueve la pantalla, pero deja una acción manual, justo lo que esta etapa quiere sacar.
- **chokidar:** suma una dependencia para resolver casos que acá no aparecen.
