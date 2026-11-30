---
tags: [mnemo, decision]
numero: 0005
estado: aceptada
fecha: 2026-10-23
---

# 0005 · Resúmenes gratis con proveedor elegible

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
Pablo prefiere que todo sea gratis y poder elegir el modelo. Tiene plan Pro y una RTX 3060 de 12 GB con 16 GB de RAM.

## Decisión
Proveedores intercambiables: Claude Code en modo `claude -p` (usa la suscripción Pro), Ollama con modelos locales de 8 a 14B cuantizados, y APIs con nivel gratuito como Gemini. Local por defecto; aviso visible cuando los chats salen de la PC.

## Consecuencias
- Sin costo extra.
- `claude -p` da la mejor calidad, pero consume los límites del plan.
- Contra: hay que verificar cómo cuenta `claude -p` hoy y evitar que exista `ANTHROPIC_API_KEY`, que cobraría por API.

## Alternativas descartadas
Solo API de Anthropic (paga por token).
