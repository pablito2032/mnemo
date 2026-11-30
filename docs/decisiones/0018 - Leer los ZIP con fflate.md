---
tags: [mnemo, decision]
numero: "0018"
estado: aceptada
fecha: 2026-10-23
---

# 0018 · Leer los ZIP de la exportación con fflate

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
La exportación oficial de Claude llega como un manifest y un ZIP por categoría y parte: `conversations-000.zip`, `projects-000.zip`, `frames-000.zip` y `light_metadata-000.zip`. Node no trae una forma de leer ZIP.

## Decisión
Los ZIP se leen en memoria con [fflate](https://github.com/101arrowz/fflate) 0.8, sin descomprimir a disco:
- Un filtro descomprime solo `conversations.json` y `projects/*.json`. Los ZIP de `frames` y `light_metadata` ni se abren.
- El usuario guarda los ZIP tal como llegan en `data/exportaciones/AAAA-MM-DD/`.
- También se acepta el formato viejo: un ZIP, o una carpeta con `conversations.json` y `projects.json` sueltos.

## Consecuencias
- No hay que descomprimir a mano ni quedan copias de los chats fuera de `data/`.
- fflate es JS puro, sin dependencias ni scripts de instalación, así que no le afecta el bloqueo `allow-scripts` de npm 11.
- `conversations.json` (59 MB) se carga entero en memoria y la importación tarda unos 4 s. Si una cuenta llegara a varios GB, habría que pasar a leerlo por streaming.

## Alternativas descartadas
- **Descomprimir a mano:** no suma dependencias, pero agrega un paso cada vez y deja los chats sueltos en disco.
- **`yauzl` o `adm-zip`:** son más pesadas o tienen una API por callbacks, y no aportan nada para este uso.
