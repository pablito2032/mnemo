---
tags: [mnemo, decision]
numero: "0020"
estado: aceptada
fecha: 2026-10-23
---

# 0020 · Proyectos de claude.ai en tablas propias

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
A diferencia de lo que decía la investigación inicial, la exportación sí incluye los proyectos: nombre, descripción, instrucciones (`prompt_template`) y documentos de conocimiento con su contenido. Lo que no trae es ningún campo que diga qué chats pertenecen a cada proyecto.

## Decisión
Se guardan en las tablas `projects` y `project_docs` (migración `002_claude_app.sql`), con una estimación de tokens por documento. Cada vez que se importa la exportación más reciente, los proyectos se actualizan y sus documentos se reemplazan.

## Consecuencias
- Las instrucciones y los documentos de un proyecto se pueden sumar a un paquete de memoria.
- No se puede filtrar chats por proyecto. Si más adelante hace falta, habría que asignarlos a mano o por tema.

## Alternativas descartadas
- **Dejarlos para más adelante:** pesan poco y su contenido sirve para los paquetes.
- **Guardarlos en la metadata de otra tabla:** no hay a qué colgarlos.
