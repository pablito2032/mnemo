---
tags: [mnemo, decision]
numero: 0003
estado: aceptada
fecha: 2026-10-23
---

# 0003 · Cuatro modos de herencia elegibles por chat

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
Pablo quiere poder elegir cómo hereda cada chat según cuántos y qué tan largos sean los seleccionados.

## Decisión
Cada chat dentro de un paquete elige entre: completo, resumen, solo lo útil e híbrido (resumen + texto completo bajo demanda por MCP). El híbrido es el recomendado por defecto cuando el conector esté disponible.

## Consecuencias
- Flexibilidad total para mezclar chats largos y cortos.
- El medidor de contexto guía la elección.
- Contra: los modos resumen, solo lo útil e híbrido requieren generar resúmenes (etapa 5).

## Alternativas descartadas
Un único modo global por paquete (más simple, menos flexible).
