---
tags: [mnemo, decision]
numero: 0055
estado: aceptada
fecha: 2026-11-20
---

# 0055 · Botón "Conector" en la app

**Estado:** aceptada · **Fecha:** 2026-11-20

Sigue a [[0052 - Conector MCP por stdio|0052]], que dejó el registro por comandos y el botón para más adelante en la etapa 6 ([[04 - Etapas#6. Conector MCP y modo híbrido]]).

## Contexto
Hasta ahora el conector se registraba a mano: `claude mcp add --scope user …` para Claude Code y un bloque JSON en `claude_desktop_config.json` para Desktop. El tope por respuesta (`mcp_page_tokens`) solo se cambiaba en la base. Para usar Mnemo sin terminal (y para publicarlo) hace falta hacerlo desde la interfaz.

Lo que se vio en esta PC antes de decidir:
- Claude Code guarda el registro en `~/.claude.json` (`mcpServers.mnemo`, en el alcance de usuario). `claude mcp get mnemo` también lo dice, pero tarda unos segundos porque prueba la conexión.
- `claude_desktop_config.json` de Desktop no tenía `mcpServers`, pero sí preferencias que Desktop escribe solo (Cowork, carpetas permitidas). Hay que **sumar** la clave sin pisar el resto, y si Desktop está abierto puede reescribir el archivo con lo que tiene en memoria.
- Desktop está instalado desde la Tienda (`C:\Program Files\WindowsApps\Claude_…`), pero usa el `%APPDATA%\Claude` de siempre. La carpeta virtualizada del paquete (`%LOCALAPPDATA%\Packages\Claude_…\LocalCache\Roaming\Claude`) existe pero está vacía.
- Claude Code y Desktop corren los dos como `claude.exe`; se distinguen por la ruta.

## Decisión
Pablo eligió las opciones recomendadas en las cuatro preguntas:

1. **Dónde:** un botón "Conector" en la cabecera, junto a "En vivo" y "Descargas", con el mismo patrón. El punto es verde si está conectado en algún cliente, ámbar si un "mnemo" apunta a otra carpeta y hueco si no está en ninguno. Abre un panel con una fila por cliente (estado y Conectar / Desconectar) y abajo el **tope por respuesta**, que se guarda al salir del campo o con Enter, de 1.000 a 20.000. El conector lo lee en cada llamada: no hace falta reiniciar.
2. **Cómo se detecta:** se leen los archivos, que es instantáneo (~250 ms con la revisión de Desktop abierto), y se escribe con lo oficial:
   - Claude Code: el estado sale de `~/.claude.json` (o del de `CLAUDE_CONFIG_DIR`). Para conectar se usa `claude mcp add --scope user mnemo -- node <ruta>` y para desconectar, `claude mcp remove mnemo --scope user`.
   - Desktop: se lee y se edita su JSON. Se busca en `MNEMO_CLAUDE_DESKTOP_DIR`, en `%APPDATA%\Claude` y en la carpeta virtualizada de la Tienda; se usa la primera que tenga el archivo.
   - Hay tres estados: **Conectado**, **No conectado** y **Apunta a otra carpeta** (si se movió el repo). En este último caso el botón dice "Reconectar" y reemplaza el registro.
   - Si no está el CLI o no está la carpeta de Desktop, dice **No instalado**, sin botón, y muestra el comando o el bloque para copiar a mano.
3. **Desconectar y respaldo:** cada fila tiene "Desconectar". En Desktop se saca solo la clave `mnemo` de `mcpServers`, y también `mcpServers` si queda vacío. Antes de cada escritura, el archivo se copia a `data/respaldos/claude_desktop_config-AAAA-MM-DD-HHMMSS.json` (quedan los últimos 10) y se escribe de forma atómica (archivo temporal y `rename`). El aviso dice dónde quedó el respaldo. Un JSON roto no se toca: se avisa para revisarlo a mano.
4. **Reinicio:** queda un aviso en la fila hasta que se cierra:
   - Claude Code: hay que salir con `exit` y volver a entrar, o reconectarlo en `/mcp`; `/clear` no alcanza (lo que pasó en la prueba del 2026-11-20).
   - Desktop: hay que cerrarlo del todo, también desde la bandeja, y volver a abrirlo.
   - Si Desktop está abierto (un `claude.exe` bajo `WindowsApps\Claude_` o `AnthropicClaude`), antes de tocar nada se advierte que conviene cerrarlo, porque al cerrarse podría escribir la configuración sin el cambio. Después se pide mirar que el estado siga igual.

**Agregado el mismo día, después de la primera prueba:** Pablo conectó Desktop con el botón, pero cerró solo la ventana. Desktop siguió en la bandeja y, al pedirle el paquete, no tenía el conector y ofreció buscar "Mnemo" como página web o como app. El aviso no alcanzó. Ahora el panel lo detecta:
- Mnemo anota cuándo cambió la configuración de Desktop (ajuste `desktop_config_changed_at`). Si no hay hora anotada, usa la del respaldo más nuevo.
- Junto con la revisión de procesos, se toma la hora de inicio del `claude.exe` de Desktop más viejo.
- Si Desktop arrancó antes del último cambio, la fila dice "Conectado, falta reiniciar" en ámbar (el punto del botón también) y explica cómo salir desde la bandeja: "Cerrar la ventana no alcanza".

Además:
- Desktop se registra con `node` y la ruta con barras invertidas; Claude Code, con barras normales, como se hizo a mano. Para comparar, las rutas se normalizan (barras y mayúsculas).
- API: `GET /api/connector`, `POST /api/connector/:cliente/connect|disconnect` y `mcpPageTokens` en `GET/PUT /api/settings`.
- El código está en `src/connector/index.ts`, con las rutas y el CLI inyectables para las pruebas. Las pruebas de interfaz usan un Desktop falso en la carpeta temporal y no revisan los procesos (`MNEMO_NO_DESKTOP_CHECK`).

## Consecuencias
- Se conecta y desconecta sin terminal ni editar JSON, con respaldo y sin pisar las preferencias de Desktop.
- Si Desktop está abierto mientras se cambia, puede perderse el cambio. La app lo advierte, pero no lo impide.
- Se depende de dos formatos que no son una API pública (`~/.claude.json` para leer y `claude_desktop_config.json`). El de Desktop está documentado para MCP; si cambia el de Claude Code, la fila diría "No conectado" aunque esté, y conectar igual andaría por el CLI.
- La revisión de si Desktop está abierto llama a PowerShell (unos cientos de ms) cada vez que se abre el panel.

## Alternativas descartadas
- **Pantalla de ajustes nueva:** ordena para el futuro, pero es más trabajo ahora y el estado queda menos a la vista. Se puede mover ahí cuando exista.
- **Detectar solo con `claude mcp get`:** es más fiel (prueba la conexión), pero tarda unos segundos cada vez que se abre el panel.
- **Sin detección:** no se sabría si ya estaba conectado.
- **Desconectar restaurando el respaldo:** pisaría lo que Desktop cambió en el medio.
- **Respaldo al lado del original:** ensucia la carpeta de Desktop.
- **Aviso simple de reinicio o ninguno:** en la prueba con Claude Code, no saber que `/clear` no reinicia el conector llevó a una respuesta armada a mano.
- **`process.execPath` en vez de `node`:** cambiaría con cada versión instalada con nvm; `node` es lo que ya andaba.
