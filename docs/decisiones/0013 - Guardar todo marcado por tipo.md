---
tags: [mnemo, decision]
numero: "0013"
estado: aceptada
fecha: 2026-10-23
---

# 0013 · Guardar todo el contenido de las sesiones, marcado por tipo

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
Una sesión de Claude Code tiene mucho más que el diálogo: razonamiento (`thinking`), llamadas a herramientas y sus resultados, contenido inyectado por la app, comandos, resúmenes de compactación y ramas abandonadas por rewinds. En las 179 sesiones locales, los resultados y llamadas de herramientas son el ~65 % del texto.

## Decisión
Se guarda todo. Cada mensaje lleva:
- `kind`: `text`, `thinking`, `tool_use`, `tool_result`, `image`, `meta`, `compact_summary`, `command`, `system` u `other`.
- `in_main_thread`: falso si quedó en una rama abandonada.
- `is_sidechain`: verdadero si lo generó un subagente.

El visor y los paquetes muestran solo `text` por defecto; el resto queda como opción configurable. De las imágenes se guarda solo un marcador (`[imagen image/png]`), no el binario.

## Consecuencias
- No se pierde nada: los paquetes pueden incluir qué archivos se tocaron o qué comandos se corrieron sin reimportar.
- La base pesa más (~90 MB con 179 sesiones, 34.000 mensajes).
- La búsqueda de texto completo indexa todo; el visor tendrá que filtrar por `kind`.

## Alternativas descartadas
- Solo el diálogo: base chica, pero perder las herramientas obliga a reimportar si después hacen falta.
- Diálogo más una línea por herramienta: punto medio, pero descarta los resultados completos.
