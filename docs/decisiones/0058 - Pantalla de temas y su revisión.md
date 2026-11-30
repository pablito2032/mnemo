---
tags: [mnemo, decision]
numero: "0058"
estado: aceptada
fecha: 2026-11-24
---

# 0058 · Pantalla de temas y su revisión

**Estado:** aceptada · **Fecha:** 2026-11-24

Sigue a [[0057 - Temas automáticos con embeddings|0057]] (el motor) y usa las etiquetas de [[0039 - Etiquetas de los chats|0039]] con `origin = 'suggested'`.

## Contexto
El motor de la 0057 agrupa los 586 chats en 20 temas claros, pero solo se ve con `npm run topics`. Falta la pantalla para revisar las sugerencias, y decidir qué pasa con lo revisado cuando se vuelve a agrupar. Además, Gemma no da siempre el mismo nombre: en dos corridas salió "Hardware y componentes de PC" y "Hardware y componentes PC". Por eso, guardar los nombres es necesario, no un lujo.

## Decisión
Pablo eligió las ocho opciones recomendadas:

| Pregunta | Elección |
| --- | --- |
| Dónde va | **Vista aparte.** Un botón "Temas" en la cabecera reemplaza el área del chat; la lista sigue a la izquierda y el panel del paquete a la derecha. Tocar un chat lo abre y "← Temas" vuelve |
| Cómo se ve cada tema | **Tarjeta plegable.** La cabecera lleva el nombre (editable), la cantidad, los proyectos y las palabras clave. Adentro, los chats del más típico al menos, con el ajuste y la ficha "también: X" |
| Control de cantidad | **Deslizador de 5 a 60** ("más generales ↔ más finos"). Corta al instante con nombres provisorios (las palabras clave), y al soltar Gemma nombra solo los grupos nuevos |
| Volver a agrupar | **Lo aceptado queda fijo** y lo demás se reagrupa. Los chats nuevos cerca de un tema aceptado se sugieren para sumarlos. Un descartado no vuelve si el grupo tiene el 80 % de los chats en común |
| Qué es una sugerencia | **Vive solo en Temas.** Al aceptarla se crea la etiqueta, con sus chats en `origin = 'suggested'`. La lista y los filtros no se llenan de etiquetas sin revisar |
| Editar | **Menú ⋯** con "Unir con…" (los más parecidos primero) y "Descartar" (recuperable), **× por chat** con "mover a X" si tiene segundo tema, y **"Deshacer"** por unos segundos |
| Segundo tema | **Ficha "también: X"** para mover el chat o ponerle los dos temas, y un filtro "solo dudosos" |
| Paquete | **Botón "Paquete ▾"** con "Nuevo paquete con este tema" o "Sumar al abierto", aunque el tema no esté aceptado |

Una sola decisión sin pregunta, por ser lo obvio: agrupar no arranca solo. Hay un botón "Agrupar" con avance y "Cancelar".

### Cómo funciona

```mermaid
flowchart TD
  V[(embeddings<br/>guardados)] --> A[Árbol de Ward<br/>sin los chats de temas aceptados]
  A -->|corte en N| G[Grupos, cada uno<br/>con su firma]
  E[(topic_edits)] --> R[Revisión:<br/>sacar, sumar, unir, descartar]
  G --> R
  N[(topic_names)] --> R
  R --> P[Pantalla Temas]
  P -->|Aceptar| T[(tags con topic_at<br/>+ chats 'suggested')]
  T -->|salen del árbol| A
```

- **Firma de grupo.** Cada grupo del corte se identifica con un hash de sus chats. Como el árbol es jerárquico, al mover el deslizador la mayoría de los grupos siguen iguales. Así, sus nombres (tabla `topic_names`) y los cambios de la persona (tabla `topic_edits`) se mantienen sin recalcular nada. Los cambios de un grupo que no aparece en el corte quedan guardados por si vuelve.
- **Los cambios son filas.** Hay cinco tipos:
  - `remove` y `add`: sacar o sumar un chat a un grupo. Por grupo y chat vale el último. Mover es `add` en el destino y `remove` en el origen; "ponerle los dos" es solo `add`.
  - `merge`: unir dos grupos; queda el nombre del de destino.
  - `dismiss`: descartar un grupo, guardando los chats que tenía.
  - `reject`: no volver a sugerir un chat para un tema aceptado.

  Deshacer es borrar la fila. En un tema unido, sacar un chat lo saca de todos sus grupos.
- **Aceptar** crea la etiqueta, o usa la que ya existe con ese nombre, y le pone `topic_at`. Sus chats reciben la etiqueta como `suggested`, y los que ya la tenían quedan como estaban. Los chats aceptados salen del árbol, y la cantidad baja en tantos grupos como tenía el tema. Así **los demás temas quedan idénticos**: con Ward, sacar un grupo entero del corte no cambia las uniones de los otros por debajo de esa altura. Se probó con la base real: al aceptar "Hardware" quedaron los mismos 19.
- **Chats para sumar a un tema aceptado:** los que están más cerca del centro de ese tema que del de su propio grupo. Cada uno se sugiere solo para el tema aceptado más cercano, hasta 25 por tema. Sacar un chat de un tema aceptado lo marca como `reject` para que no vuelva a sugerirse ahí.
- **"Dejar de usar como tema"** le saca `topic_at` a la etiqueta: queda como etiqueta común y sus chats vuelven a agruparse.
- **Tandas:**
  - "group" calcula los vectores que faltan, rearma el árbol y nombra.
  - "names" solo nombra.

  Corre una por vez, con avance por `/api/events` (evento `topics`) y cancelable. Para nombrar se vuelve a mirar el corte después de cada tema: si cambia la cantidad a mitad de camino, la tanda sigue con los grupos nuevos. Si la persona renombra un tema mientras tanto, queda su nombre. Si Ollama no responde, la tanda se frena y lo dice.
- **Sin Ollama para abrir la pantalla:** el árbol se arma con los vectores guardados (los textos tardan 0,3 s y el árbol 0,4 s). Un chat cuyo texto cambió se agrupa con su vector viejo y cuenta como "pendiente" hasta volver a agrupar. La caché tiene dos niveles:
  - Los textos se releen al importar, al ocultar, al etiquetar o al terminar una tanda de resúmenes.
  - El árbol se rearma solo al aceptar o soltar un tema.
- **Cantidad:** ajuste `topic_count` de 2 a 60, con 20 de entrada. La interfaz arranca el deslizador en 5.

### Con la base real (copia)
| Paso | Tiempo |
| --- | --- |
| Abrir la pantalla en frío | 0,7–0,8 s |
| Abrir la pantalla otra vez | 0,06 s |
| Agrupar sin vectores nuevos | 1 s |
| Nombrar 20 temas | 14–23 s |
| Aceptar un tema | 0,43 s (antes de separar la caché, 2 s) |
| Cortar en 30 | 0,15 s |

### API
- `GET /api/topics`: las sugerencias, los aceptados con sus candidatos, los descartados, los chats sin tema y los vacíos, la cantidad, los pendientes y la tanda.
- `PUT /api/topics/count` cambia la cantidad y nombra lo que falte. `POST` y `DELETE /api/topics/jobs` arrancan y cancelan la tanda.
- Sobre las sugerencias: `PATCH /api/topics/suggestions/:firma` renombra, y `POST …/accept`, `…/merge` y `…/dismiss` aceptan, unen y descartan. `DELETE /api/topics/dismissed/:id` recupera un descartado.
- Sobre los chats: `POST /api/topics/chats/:id/remove` y `…/move` (con `keep` queda en los dos).
- Sobre los aceptados: `POST` y `DELETE /api/topics/accepted/:tagId/candidates/:id` suman o descartan una sugerencia. `DELETE …/chats/:id` saca un chat y `DELETE /api/topics/accepted/:tagId` deja de usar la etiqueta como tema.
- `POST /api/topics/undo`: cada acción devuelve `{ view, undo, message }`, y el visor manda el `undo` tal cual para deshacer.
- Un paquete desde un tema usa las rutas que ya existían: `POST /api/packs` con `conversationIds` y `POST /api/packs/:id/items`.

## Consecuencias
- Revisar los temas no ensucia las etiquetas: solo lo aceptado se vuelve etiqueta.
- Lo revisado se mantiene al mover la cantidad, al volver a agrupar y al reiniciar el servidor.
- Aceptar no desordena el resto de la pantalla.
- Si un chat nuevo hace que un grupo ya no sea exactamente el mismo, cambia su firma y pierde el nombre y los cambios guardados (salvo el descarte, que va por el 80 % en común). Es raro, porque al volver a agrupar casi todo lo nuevo cae en grupos chicos o en los temas aceptados, y se nombra solo de nuevo.
- La interfaz va en el paso siguiente.

## Alternativas descartadas
- **Panel lateral o fichas dentro de los filtros:** son más angostos y quedan incómodos para unir, renombrar y mover.
- **Sugerencias guardadas como etiquetas `suggested` desde el principio:** se mezclan con las de Pablo y cambian cada vez que se reagrupa.
- **Aceptar como etiqueta `manual`:** se pierde el dato de qué puso la app.
- **Reagrupar todo y emparejar con lo aceptado,** o agrupar solo lo que no tiene etiqueta: el primero obliga a revisar más cada vez, y el segundo nunca sugiere un chat nuevo para un tema existente.
- **Guardar los cambios por índice de tema en vez de por firma:** se pierden al mover la cantidad.
- **Selección múltiple o arrastrar y soltar:** más interfaz y más frágil de probar.
