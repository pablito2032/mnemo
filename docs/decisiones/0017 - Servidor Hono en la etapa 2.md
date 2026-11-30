---
tags: [mnemo, decision]
numero: "0017"
estado: aceptada
fecha: 2026-10-23
---

# 0017 · El servidor Hono pasa a la etapa 2

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
La etapa 1 incluía un servidor local mínimo. Pero ya llegó la exportación oficial, y el criterio de "listo" de la etapa 1 son los chats de ambas fuentes en la base, sin duplicados. El servidor recién se necesita cuando haya un visor.

## Decisión
La etapa 1 termina con los dos importadores (Claude Code y exportación oficial). El servidor Hono arranca en la etapa 2, junto con la API y la interfaz del visor.

## Consecuencias
- La etapa 1 se enfoca en los datos: el importador de la exportación es el próximo paso.
- Hasta la etapa 2, la importación se prueba con la CLI (`npm run import`, `npm run stats`).

## Alternativas descartadas
Hacer ahora un servidor mínimo sin interfaz que lo use: no se podría validar contra nada real.
