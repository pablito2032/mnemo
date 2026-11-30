---
tags: [mnemo, decision]
numero: "0010"
estado: aceptada
fecha: 2026-10-23
---

# 0010 · Ollama como servidor de modelos local, sin atarse a él

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
Pablo no tiene Ollama instalado. Había probado LM Studio y no lo convenció. Mnemo necesita un servidor local para resúmenes (etapa 5) y embeddings de temas (etapa 7).

## Decisión
Usar **Ollama** como servidor local recomendado. Además, el proveedor local de Mnemo habla con **cualquier servidor compatible con la API de OpenAI** (LM Studio, llama.cpp, etc.), configurable por URL.

## Consecuencias
- Ollama corre en segundo plano y arranca con Windows: Mnemo no depende de tener una ventana abierta.
- API simple para chat y embeddings; descarga de modelos con un comando (`ollama pull`), que Mnemo puede disparar desde su interfaz.
- Sin dependencia de un único programa: se puede cambiar de servidor desde la configuración.
- Si conviven Ollama y LM Studio con modelos cargados a la vez, compiten por los 12 GB de la placa de video.

## Alternativas descartadas
LM Studio como opción principal: pensado para usarse con su interfaz abierta y a Pablo no lo convenció. Sigue siendo compatible.
