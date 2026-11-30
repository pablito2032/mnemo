---
tags: [mnemo, decision]
numero: 0056
estado: aceptada
fecha: 2026-11-20
---

# 0056 · Avance de los resúmenes en el panel y limpieza de paquetes

**Estado:** aceptada · **Fecha:** 2026-11-20

Dos pedidos de Pablo al probar el modo híbrido ([[0054 - Modo híbrido en el paquete|0054]]). Amplía [[0048 - Resúmenes en la interfaz y los paquetes|0048]] (la tanda en la cabecera) y [[0040 - Paquetes en modo completo|0040]] (borrar paquetes).

## Contexto
- **Avance:** desde el aviso ámbar del panel del paquete ("Resumirlo…") se arranca una tanda de resúmenes, pero el avance solo se veía en el botón de la cabecera de la lista. En el panel, el aviso desaparecía y no quedaba claro si estaba resumiendo. Hay una sola tanda por vez para toda la app.
- **Limpieza:** los paquetes se borraban de a uno, abriendo cada uno y tocando "Borrar paquete" al final del panel. Con el uso la lista se alarga. Además, cada vez que un paquete se abre "como archivo" queda un .md en `data/paquetes`, que nadie borraba.

## Decisión
Pablo eligió las cuatro opciones recomendadas.

```mermaid
flowchart LR
  T[Tanda de resúmenes<br/>una sola, en el servidor] -->|/api/events| C[Botón de la cabecera]
  T -->|si toca chats del paquete| P[Barra en el panel]
  T --> F[Fila de cada chat:<br/>resumiendo · en cola]
  P -->|Cancelar con confirmación| T
  P <-->|Cerrar aviso compartido| C
```

1. **Avance en los dos lugares.** Si la tanda incluye chats del paquete abierto, donde estaba el aviso ámbar aparece un recuadro con "Resumiendo 2 de 5" (y "N de este paquete" si hay otros chats), el modo y el modelo, una barra, y "Ahora: <chat> · tramo 3 de 7". En las filas, el chat que se está resumiendo dice "resumiendo · tramo 3 de 7" con un punto que titila, y los que esperan dicen "en cola". Al terminar queda el resultado (resumidos, al día, con error, por qué se frenó) hasta tocar "Cerrar aviso". Cerrarlo ahí lo cierra también en la cabecera, y al revés. El aviso ámbar sigue para los chats que la tanda no incluye.
2. **Cancelar desde el panel, con confirmación.** El botón "Cancelar" pregunta antes. Si la tanda tiene chats que no son de este paquete, avisa que la cancela entera. Lo ya resumido queda guardado, igual que desde la cabecera.
3. **Lista con casillas.** Un botón "Paquetes…" junto al selector abre una lista con nombre, cantidad de chats ("vacío" si no tiene), último uso ("nunca" si no se abrió) y cuántos .md suyos siguen en la carpeta. Cada paquete tiene su botón "Borrar", y con casillas se borran varios juntos. El atajo "Marcar los vacíos y sin usar hace +30 días" marca los que no tienen chats y los que no se abrieron hace más de 30 días (si nunca se abrieron, cuenta la última vez que se cambiaron). Tocar el nombre abre ese paquete en el panel.
4. **Los .md, preguntando.** La confirmación (también la de "Borrar paquete" al final del panel, que ahora usa el mismo diálogo) tiene la casilla "Borrar también sus N archivos .md", marcada de entrada. Se desmarca si un chat todavía lee el archivo (Claude Code en la terminal lo lee por su ruta).

### Cómo se hace
- `PackSummary.lastUsedAt`: la fecha del último uso del paquete, sacada de `launches`. No hace falta una migración.
- `GET /api/packs?files=1` suma `files`: los .md de cada paquete que siguen existiendo.
- `POST /api/packs/delete` con `{ ids, deleteFiles }`, y `DELETE /api/packs/:id?files=1`. Los dos devuelven `PackDeleteResult` (la lista que queda, los borrados y los archivos que no se pudieron borrar).
- `src/packs/cleanup.ts` solo borra archivos que se llamen `Mnemo - ….md` y estén en la carpeta de los paquetes actual: un registro viejo que apunte a otro lado nunca borra nada. Tampoco borra un .md que figure en un paquete que queda. Los paquetes se borran primero; si un archivo está abierto, se informa y el paquete igual queda borrado.
- Los registros de `launches` quedan, sin paquete, como hasta ahora.
- En la interfaz: `PackManager.tsx`, `PackJobProgress.tsx`, `web/src/cleanup.ts` (criterios y textos) y, en `web/src/summaries.ts`, `useVisibleJob`, `dismissJob` y `jobItemState`.

## Consecuencias
- Se ve qué está haciendo la tanda sin salir del panel, y se puede frenar ahí.
- La lista se limpia en pocos clics, y la carpeta de los paquetes ya no crece sin control.
- El atajo de 30 días es fijo. Si hace falta, se vuelve un ajuste.
- Los .md que quedaron de paquetes borrados antes de este cambio (o en otra carpeta) no se ven en la lista: se borran a mano.

## Alternativas descartadas
- **Avance solo junto al aviso o solo en las filas:** uno no dice qué chat va, y el otro no muestra el total de un vistazo.
- **Cancelar solo desde la cabecera, o sin preguntar:** obliga a ir arriba, o cancela de un clic una tanda que puede tener chats de otros lados.
- **Solo un botón de borrar por fila:** con muchos paquetes se hace lento.
- **Archivar:** es más seguro, pero suma una columna, una migración y otra sección. Con la confirmación y la lista alcanza por ahora.
- **Dejar o borrar siempre los .md:** dejarlos llena la carpeta, y borrarlos siempre puede romper un chat de la terminal que todavía los lee.
