---
tags: [mnemo, decision]
numero: 0009
estado: aceptada
fecha: 2026-10-23
---

# 0009 · Documentación completa en Markdown, legible en Obsidian

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
Pablo quiere que absolutamente todo quede documentado en la carpeta y verlo con Obsidian.

## Decisión
Toda la documentación vive en `docs/`, que se abre como bóveda de Obsidian. Estructura: notas numeradas (inicio, idea, investigación, plan, etapas, pendientes), `decisiones/` (una nota por decisión) y `bitacora/` (una nota por sesión). Se usan wikilinks, propiedades YAML y diagramas Mermaid. `CLAUDE.md` en la raíz obliga a mantenerla al día en cada sesión.

## Consecuencias
- La bóveda es solo `docs/` para que Obsidian no indexe los miles de archivos de `node_modules`.
- El plan en Claude Docs queda como referencia; la fuente de verdad es `docs/`.

## Alternativas descartadas
Abrir toda la carpeta como bóveda (se llenaría de READMEs de dependencias).
