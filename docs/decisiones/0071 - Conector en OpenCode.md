---
tags: [mnemo, decision]
numero: 0071
estado: aceptada
fecha: 2026-12-18
---

# 0071 · Conector en OpenCode

**Estado:** aceptada · **Fecha:** 2026-12-18 · Sigue a [[0055 - Botón Conector en la app|0055]] y a [[0070 - Sesiones de OpenCode|0070]]

## Contexto
El botón "Conector" solo registraba Mnemo en Claude Code y Claude Desktop. En OpenCode no había nada: la config global (`~/.config/opencode/opencode.json`) no tenía a `mnemo`, así que una sesión de OpenCode no veía ninguna herramienta de Mnemo y respondía que no había ninguna disponible. El servidor MCP en sí es genérico por stdio ([[0052 - Conector MCP por stdio|0052]]): verificado a mano, responde `initialize` y lista las cuatro herramientas.

## Decisión
OpenCode es el tercer cliente del botón "Conector", con registro global:
- **Archivo:** `opencode.json` global de OpenCode (`OPENCODE_CONFIG` si está fijada; si no, `OPENCODE_CONFIG_DIR` o `~/.config/opencode/`, prefiriendo el `.json` existente y después el `.jsonc`).
- **Bloque:** en `mcp.mnemo`, `{ "type": "local", "command": ["node", "<ruta src/mcp/index.ts>"], "enabled": true }`, como pide el formato de OpenCode. Se suma la clave sin tocar el resto (otros servidores MCP quedan igual).
- **Respaldo y escritura:** como en Desktop — copia en `data/respaldos/opencode-AAAA-MM-DD-HHMMSS.json` (últimos 10) y escritura atómica; al desconectar se borra solo `mnemo` (y `mcp` si queda vacío). Un JSON roto no se toca.
- **Estado:** se lee el archivo (conectado / no conectado / apunta a otra carpeta / deshabilitado con `"enabled": false`) y se detecta si el comando `opencode` está en el PATH o si existe la config. Como Desktop, anota `opencode_config_changed_at` y cruza con el inicio del proceso `opencode` más viejo para decir "falta reiniciar": las sesiones ya abiertas no ven el cambio hasta salir y volver a entrar.
- **API:** `POST /api/connector/opencode/connect|disconnect`; el tipo `ConnectorClientId` suma `"opencode"`.

## Consecuencias
- Una sesión de OpenCode puede buscar chats y traer paquetes de Mnemo sin tener `npm start` abierto: el cliente arranca el servidor MCP por stdio y ese lee la misma base.
- El registro quedó hecho en esta PC (verificado con `opencode mcp list`: `mnemo connected`, y una búsqueda real desde una sesión). No hace falta reiniciar Mnemo para que OpenCode lo use; sí reiniciar el `npm start` viejo para que el botón de la interfaz conozca al cliente nuevo.
- Sigue sin haber registro por proyecto: es global, como se pidió.

## Alternativas descartadas
- **Editar la config a mano una sola vez:** funciona hoy, pero no queda en el producto; en otra PC habría que repetirlo y no habría estado en la interfaz.
- **Registro por proyecto** (`opencode.json` en cada carpeta): repetitivo y solo tiene sentido si no se quiere Mnemo en todos lados.
