---
tags: [mnemo, decision]
numero: "0022"
estado: aceptada
fecha: 2026-10-23
---

# 0022 · Hilo principal de la app: la rama del último mensaje

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
En la app, editar un mensaje o pedir otra respuesta abre una rama en el árbol que arma `parent_message_uuid`, y la exportación no dice qué rama estaba a la vista. En la exportación actual hay 30 chats con ramas reales. Los chats anteriores a mayo de 2024 no tienen árbol: son lineales.

## Decisión
El hilo principal es el camino desde el mensaje más reciente (según `created_at`) hasta la raíz. Los demás mensajes se guardan con `in_main_thread = 0`. Si el chat no tiene árbol, todo es hilo principal. Es el mismo criterio que se usa para Claude Code.

## Consecuencias
- Casi siempre coincide con lo que se ve en la app, porque lo último que se escribe está en la rama activa.
- Puede fallar si se volvió a una rama vieja sin escribir nada en ella. Por eso queda pendiente para la etapa 2 que el visor permita elegir otra rama como principal.
- Hecho el 2026-10-24 en [[decisiones/0037 - Ramas de la app en el visor|0037]]: esta sigue siendo la rama automática, y se puede fijar otra.

## Alternativas descartadas
- **Hacerlo configurable ya:** necesita el visor, que llega en la etapa 2.
- **Tomar la rama más larga:** no tiene relación con la rama que se usaba.
