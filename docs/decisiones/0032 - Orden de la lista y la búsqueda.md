---
tags: [mnemo, decision]
numero: "0032"
estado: aceptada
fecha: 2026-10-23
---

# 0032 · Orden de la lista y la búsqueda

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
La lista de chats iba siempre de la última actividad a la más vieja. La búsqueda solo tenía "Relevancia" y "Fecha" ([[decisiones/0027 - Búsqueda en el visor|0027]]). Pablo pidió ordenar también por tokens, por cantidad de mensajes o por otros criterios útiles.

Pablo eligió:
- **Criterios:** los cinco básicos (última actividad, creación, tokens, mensajes y título), más duración y proporción de diálogo. Descartó el uso de herramientas.
- **Control:** un menú "Ordenar por" con un botón para invertir el sentido (la opción recomendada).

## Decisión
- **Criterios** (`ListSort` en `src/core/api.ts`), cada uno con su sentido natural (`NATURAL_DIR`):

  | Criterio | Qué ordena | Sentido natural |
  | --- | --- | --- |
  | Última actividad (`updated`) | Fecha del último mensaje | De lo más nuevo a lo más viejo |
  | Creación (`created`) | Fecha del primer mensaje | De lo más nuevo a lo más viejo |
  | Tokens (`tokens`) | Tokens estimados del hilo principal | De mayor a menor |
  | Mensajes (`messages`) | Mensajes guardados, también los pasos y las ramas | De mayor a menor |
  | Título (`title`) | Título sin mayúsculas ni acentos (función `fold`, registrada en `openDb`, porque `NOCASE` de SQLite solo pliega ASCII) | De la A a la Z |
  | Duración (`duration`) | `julianday(updated_at) - julianday(created_at)` | De mayor a menor |
  | Proporción de diálogo (`dialog`) | Tokens del diálogo sobre los tokens del hilo principal | De mayor a menor |

- **Los chats sin el dato** (sin título, sin fechas o sin tokens) van siempre al final, en los dos sentidos. A igual valor, se desempata por id.
- **Columna nueva `dialog_token_estimate`** (migración `004_dialog_tokens.sql`): la llena para los chats que ya están y la calcula `upsertConversation` al importar. Así la proporción de diálogo no suma mensajes en cada consulta. La lista la devuelve como `dialogTokenEstimate`.
- **API:**
  - `GET /api/conversations` y `GET /api/search` aceptan `sort` y `dir=asc|desc`. Sin `dir`, cada criterio usa su sentido natural.
  - La búsqueda suma `relevance`, que es el orden por defecto y no usa `dir`.
  - `sort=recent` sigue funcionando como `updated`, para no romper las direcciones viejas.
- **Un solo orden para la lista y la búsqueda**, guardado en la dirección (`sort` y `dir`):
  - Sin orden elegido (`null`), la lista va por última actividad y la búsqueda por relevancia.
  - Elegir "Última actividad" en la lista o "Relevancia" en la búsqueda vuelve a `null`. Así, al pasar de la lista a la búsqueda vuelve la relevancia.
- **Control** (`web/src/components/SortControl.tsx`): reemplaza al viejo "Orden" de la búsqueda y está siempre visible.
  - Menú "Ordenar por", con la explicación de cada criterio al pasar el mouse.
  - Botón ↑/↓ que invierte el sentido y dice cuál es ("Los más nuevos primero", "De la A a la Z", "De mayor a menor"). Se desactiva con la relevancia.
- **Cada fila muestra el dato por el que se ordena** arriba a la derecha, en lugar de la fecha: creación, "~412.000 tok.", la duración ("45 min", "3 días") o "37 % diálogo". Con mensajes, la cantidad ya se ve abajo.

## Consecuencias
- Se encuentran los chats más grandes, los más largos en el tiempo y las charlas puras frente a las sesiones de trabajo. Con la base real, cada orden tarda unos pocos milisegundos.
- La base cambia: hay que reiniciar el servidor para que corra la migración. Es aditiva y no borra nada.
- La proporción de diálogo se mide en tokens, no en mensajes: un solo resultado de herramienta enorme pesa más que muchos mensajes cortos.
- "Mensajes" cuenta todo lo guardado (pasos y ramas incluidos), igual que el número que ya mostraba cada fila.

## Alternativas descartadas
- **Uso de herramientas** como criterio: Pablo no lo eligió. Se puede sumar con otra columna igual que la de diálogo.
- **El orden adentro del panel de filtros:** la cabecera quedaba más limpia, pero el orden quedaba escondido.
- **Botones excluyentes** como los de formato: con siete criterios no entran en la columna.
- **Calcular la proporción de diálogo en cada consulta** sumando los mensajes: evita la migración, pero recorre ~50.000 mensajes en cada pedido.
