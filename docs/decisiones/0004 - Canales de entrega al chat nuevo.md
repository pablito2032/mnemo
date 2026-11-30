---
tags: [mnemo, decision]
numero: 0004
estado: aceptada
fecha: 2026-10-23
---

# 0004 · Tres canales de entrega, elegidos según el tamaño

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
El chat nuevo tiene que quedar en la cuenta de Claude (visible en web y celular). El link `claude://claude.ai/new?q=...` corta el texto en ~14.000 caracteres.

## Decisión
Usar link precargado para contextos chicos, archivo .md para medianos o grandes y conector MCP para cualquier tamaño y para el modo híbrido. Para Claude Code, el mismo MCP o `claude://code/new?q=...`.

## Consecuencias
- Todo por vías oficiales.
- El chat queda en la cuenta de Pablo.
- Contra: con el archivo .md hay que arrastrarlo a mano.

## Alternativas descartadas
Inyectar el contexto con una extensión de navegador (frágil).
