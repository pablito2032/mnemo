---
tags: [mnemo, decision]
numero: "0011"
estado: aceptada
fecha: 2026-10-23
---

# 0011 · El desarrollo sigue en Claude Code

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
La investigación, el plan y la documentación inicial se hicieron desde un chat de Claude que trabaja en la nube y solo copia archivos a la carpeta. Desde ahí no se puede ejecutar Node en Windows, instalar dependencias, probar la app, leer `%USERPROFILE%\.claude\projects` ni registrar el conector MCP en Claude Desktop.

## Decisión
Construir Mnemo con **Claude Code abierto en la carpeta del proyecto** (pestaña Code de Claude Desktop o `claude` en la terminal). El chat queda para ideas o investigación grande; el código y la documentación viven en la carpeta.

## Consecuencias
- Claude Code ejecuta y prueba en el Windows real y ve los errores reales.
- Menos consumo: edita archivos directo, sin copiarlos de ida y vuelta. Ambos usan los límites del plan Pro.
- La continuidad la da `CLAUDE.md` (se carga solo) más esta documentación.
- El repo git excluye `node_modules`, la base de datos y las exportaciones de Claude, que contienen todos los chats.

## Alternativas descartadas
Seguir en el chat: escribe código sin poder ejecutarlo en Windows.
