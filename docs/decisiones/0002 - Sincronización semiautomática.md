---
tags: [mnemo, decision]
numero: 0002
estado: aceptada
fecha: 2026-10-23
---

# 0002 · Sincronización semiautomática para la app; automática para Claude Code

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
No hay API oficial para leer los chats de claude.ai. Sincronizar sola requeriría una extensión sobre la API interna, que choca con los términos de uso (acceso automatizado y extracción de datos) y se rompe cuando cambia la web. Ver [[02 - Investigación]].

## Decisión
La app de Claude se sincroniza con la exportación oficial: Pablo la pide y Mnemo vigila Descargas e importa el ZIP solo, sin duplicar. Claude Code se lee en vivo desde sus archivos locales, con interruptor para desactivarlo.

## Consecuencias
- Cero riesgo con los términos de uso.
- Estable: no depende de la web interna.
- Contra: los chats de la app se actualizan cuando Pablo pide la exportación, no al instante.

## Alternativas descartadas
Extensión de navegador con la API interna (descartada por términos y fragilidad; podría revisarse como experimento opcional).
