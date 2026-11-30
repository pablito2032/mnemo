---
tags: [mnemo, decision]
numero: "0012"
estado: aceptada
fecha: 2026-10-23
---

# 0012 · Un solo paquete npm, carpetas por capa

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
Mnemo va a tener servidor, interfaz web, conector MCP e importadores. Se puede organizar como un solo paquete o como monorepo con workspaces.

## Decisión
Un solo `package.json`. El código vive en `src/` separado por capa (`core`, `db`, `importers`, `server`, `mcp`), con `src/cli.ts` para probar sin interfaz. La interfaz va en `web/` (Vite) a partir de la etapa 2. Estructura completa en [[03 - Plan técnico#Estructura del código]].

## Consecuencias
- Arranque simple, una sola instalación y un solo `tsconfig`.
- Las carpetas se crean recién cuando se usan.
- Si algún día se publica el conector MCP por separado, habrá que extraerlo a su propio paquete.

## Alternativas descartadas
Monorepo con workspaces (`core`, `server`, `web`, `mcp`): límites más claros, pero más configuración sin beneficio real por ahora.
