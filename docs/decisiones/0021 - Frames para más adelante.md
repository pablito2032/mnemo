---
tags: [mnemo, decision]
numero: "0021"
estado: aceptada
fecha: 2026-10-23
---

# 0021 · Los artefactos publicados (frames) quedan para más adelante

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
`frames-000.zip` (46 MB) trae los artefactos publicados en claude.ai con todas sus versiones; en esta cuenta son 17.
- La mayoría son HTML con todo el runtime incluido (por ejemplo, un `app.js` de 4 MB).
- Cuatro son documentos: un `page.md` con su `comments.json`.
- Ninguno dice de qué chat salió.

Los artefactos creados dentro de un chat ya quedan guardados como `tool_use` (`artifacts`, `create_file`).

## Decisión
Por ahora no se importan, y el importador ni siquiera abre ese ZIP.

## Consecuencias
- La importación es más rápida y la base no crece con código de runtime.
- Queda en [[05 - Pendientes]]: los `page.md` son baratos de importar más adelante, porque son texto chico y útil para los paquetes.

## Alternativas descartadas
- **Importar solo los `page.md` ahora:** es poco trabajo, pero no hacía falta para cerrar la etapa 1.
- **Importar todo:** suma mucho peso con contenido que no se relaciona con los chats.
