---
tags: [mnemo, decision]
numero: "0037"
estado: aceptada
fecha: 2026-10-24
---

# 0037 · Ramas de la app en el visor: flechas por versión y rama principal fijable

**Estado:** aceptada · **Fecha:** 2026-10-24

## Contexto
[[decisiones/0022 - Hilo principal de la app|La decisión 0022]] toma como hilo principal la rama del último mensaje y deja pendiente poder elegir otra. En la base real hay 30 chats de la app con ramas. 24 son chicos, con una bifurcación de 2 o 3 versiones, casi siempre por editar el mensaje propio. 7 tienen entre 9 y 21 ramas (los de juegos en Unity y el del negocio familiar). En Claude Code casi no hay ramas: 15 mensajes sueltos en 8 sesiones, la mayoría avisos o un rewind.

La base no guardaba el árbol: solo `in_main_thread` por mensaje.

## Decisión
Pablo eligió las tres opciones recomendadas:

1. **Ver y fijar.** Se puede recorrer cualquier rama (va en la dirección como `rama=<nodo final>`). Un botón "Usar esta rama como principal" la guarda. Lo fijado cambia `in_main_thread` y los tokens del chat, así que vale para la búsqueda "solo diálogo" y para los paquetes de la etapa 3. Otro botón vuelve a la automática (la del último mensaje).
2. **Flechas en cada bifurcación**, como en la app de Claude: en el mensaje que tiene versiones aparece "‹ 2 / 3 ›". Elegir una versión sigue por la rama más reciente que sale de ella. La pantalla queda en el mismo lugar al cambiar.
3. **Solo la app.** Claude Code queda como estaba.

Cómo funciona:
- `messages` suma `node_id` (uuid del mensaje de la exportación, compartido por todos sus bloques) y `parent_node_id`. Los chats viejos sin árbol se encadenan en orden. Si un mensaje no dejó bloques, sus hijos cuelgan del ancestro anterior.
- La tabla `branch_choices` guarda la rama fijada por `(source, external_id)`. La importación la vuelve a aplicar cada vez que reemplaza los mensajes.
- La API suma `?leaf=<nodo>` en el chat y en sus pasos, `branches` en la respuesta (árbol, rama que se ve, principal, automática, cantidad, fijada) y `PUT /api/conversations/:id/branch` con `{ "leaf": "<nodo>" | null }`. Es PUT con JSON para que otra página no pueda mandarlo sin permiso del navegador.
- Las funciones del árbol son puras y viven en `src/core/branches.ts`: las usan el servidor y el visor.
- Si el mejor resultado de una búsqueda está en otra rama, el visor abre esa rama.

## Consecuencias
- El visor muestra cualquier versión, y los paquetes van a poder usar la rama que Pablo elija.
- Hizo falta reimportar la app con `--force` para llenar los nodos (216 chats actualizados, sin cambios en el hilo principal).
- En los chats con 20 ramas hay que ir bifurcación por bifurcación; no hay lista de ramas.
- La lista de la izquierda no se refresca al fijar una rama: los tokens nuevos se ven al recargar.

## Alternativas descartadas
- **Solo ver, sin fijar:** más simple, pero los paquetes usarían siempre la rama del último mensaje.
- **Lista de ramas arriba (o las dos):** rápida en los chats grandes, pero no muestra dónde se separan. Queda como mejora posible.
- **Las ramas de Claude Code también:** su hilo se arma con reglas más complejas (compactaciones, respuestas en partes) para muy poco uso.
