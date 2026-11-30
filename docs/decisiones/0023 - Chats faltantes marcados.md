---
tags: [mnemo, decision]
numero: "0023"
estado: aceptada
fecha: 2026-10-23
---

# 0023 · Los chats que faltan en una exportación nueva se conservan marcados

**Estado:** aceptada · **Fecha:** 2026-10-23 · Modificada por [[decisiones/0060 - Período de la exportación|0060]]: una exportación puede ser parcial y solo marca los chats creados dentro de su período

## Contexto
Cada exportación es una foto completa de la cuenta. Hay que decidir qué hacer cuando un chat que estaba en una exportación anterior no aparece en la nueva, por ejemplo porque se borró en claude.ai.

## Decisión
- **Se conserva y se marca** con la columna `missing_from_latest_export = 1`, para que el visor lo muestre distinto. Si vuelve a aparecer, se desmarca.
- **Registro de exportaciones:** cada exportación importada queda en `app_exports` con su carpeta, una huella de sus archivos y la fecha del manifest. Si una exportación ya se importó y no cambió, se saltea.
- **Solo la exportación más reciente** marca faltantes y actualiza proyectos. Si se importa una más vieja, solo suma los chats que no estaban, sin pisar los que ya existen.
- **Partes faltantes:** si el manifest menciona una parte de `conversations` que no está en la carpeta, no se marca nada y se avisa.

## Consecuencias
- Mnemo nunca pierde un chat porque se haya borrado en claude.ai.
- Una descarga incompleta no deja chats marcados por error.

## Alternativas descartadas
- **Borrar los chats faltantes:** se perdería justo lo que Mnemo tiene que conservar.
- **Guardar la marca en la metadata:** habría que reescribir el chat entero para cambiarla, y no se podría filtrar rápido.
