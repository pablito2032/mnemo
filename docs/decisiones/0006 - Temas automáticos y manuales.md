---
tags: [mnemo, decision]
numero: 0006
estado: aceptada
fecha: 2026-10-23
---

# 0006 · Temas sugeridos automáticamente y editables

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
El caso de uso principal es elegir temas que un chat nuevo recuerde, sin mezclar con otros.

## Decisión
Mnemo agrupa los chats por tema con embeddings locales (Ollama) y Pablo puede corregir, renombrar, unir o crear temas a mano. Cada asignación guarda si la hizo la app o Pablo.

## Consecuencias
- Arranca útil sin trabajo manual.
- Las correcciones manuales no se pisan al reagrupar.

## Alternativas descartadas
Solo etiquetas manuales (mucho trabajo inicial); solo automático (sin control).
