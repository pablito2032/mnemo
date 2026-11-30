---
tags: [mnemo, decision]
numero: 0001
estado: aceptada
fecha: 2026-10-23
---

# 0001 · TypeScript en todo el proyecto

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
Pablo no tenía preferencia de lenguaje y pidió usar la mejor opción. Hacen falta servidor local, interfaz web, conector MCP y quizá una extensión de navegador.

## Decisión
Usar TypeScript sobre Node.js LTS para todo: Hono (servidor), React + Vite + Tailwind (interfaz), SQLite con better-sqlite3, FTS5 y sqlite-vec (datos), SDK oficial de MCP (conector). Tauri para empaquetar en la etapa 7.

> **Actualización 2026-10-25:** el empaquetado con Tauri queda en suspenso. Mnemo se distribuye por el repositorio, con una guía, y la app de escritorio se decide al terminar ([[decisiones/0042 - Distribución por el repositorio|0042]]). El resto del stack sigue igual.

## Consecuencias
- Un solo lenguaje para todas las piezas.
- El SDK de MCP en TypeScript tiene soporte de primera.
- Se puede empaquetar como app de escritorio sin reescribir.
- Contra: better-sqlite3 compila un módulo nativo; en Windows suele venir precompilado, si falla hay que instalar herramientas de compilación.

## Alternativas descartadas
Python + FastAPI (bueno para IA, pero suma un segundo lenguaje para la interfaz); Electron (más pesado que Tauri).
