---
tags: [mnemo, decision]
numero: "0027"
estado: aceptada
fecha: 2026-10-23
---

# 0027 · Búsqueda en el visor

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
La API ya busca ([[decisiones/0025 - Búsqueda de texto completo|0025]]) y devuelve un resultado por chat con el mejor mensaje marcado. Faltaba decidir cómo se usa desde el visor ([[decisiones/0026 - Interfaz del visor|0026]]):
- Dónde se guarda el estado de la búsqueda.
- Cómo se resaltan las coincidencias dentro del chat abierto, si la API solo marca un fragmento por chat.
- Qué significa "buscar en: diálogo / todo".
- Qué hacer cuando el mejor mensaje no está entre lo que muestra el visor.

## Decisión
- **Todo el estado en la dirección.** Amplía el `#/chat/id` de 0026: `#/chat/12?m=45&q=texto&scope=all&sort=recent`. Los valores por defecto (`scope=dialog`, `sort=relevance`) no se escriben, y las direcciones viejas siguen andando (`web/src/route.ts`).
  - Abrir un chat suma una entrada al historial; tipear en la búsqueda la reemplaza, para que Atrás no recorra letra por letra.
- **Busca mientras se escribe**, con 250 ms de espera desde la última tecla. Ctrl+K o `/` llevan al cuadro, y Esc lo borra.
- **Diálogo / Todo:**
  - "Diálogo" pide `thread=main&kinds=text`, lo mismo que se ve al leer.
  - "Todo" pide `thread=all` sin filtrar tipos: suma razonamientos, herramientas, adjuntos, otras ramas y rewinds.
  - Por defecto, "Diálogo".
- **El resaltado del chat abierto se hace en el navegador** (`web/src/highlight.ts`), imitando a FTS5: cada palabra por prefijo, lo que va entre comillas como frase exacta, y sin distinguir acentos ni mayúsculas.
  - El texto se "pliega" carácter por carácter para que las posiciones coincidan con el original.
  - Una barra fija arriba del diálogo dice "Coincidencia N de M" y las recorre con ↑ ↓ o F3 / Mayús+F3.
- **Salto al mensaje:**
  - Al abrir un resultado, el visor va al mensaje `hit.seq` y elige la primera coincidencia dentro de él.
  - Si ese mensaje no está entre lo que se muestra (es un razonamiento, una herramienta u otra rama), va al diálogo anterior más cercano y avisa.
- **Lista paginada compartida** (`web/src/usePaged.ts`): la usan la lista de chats y los resultados. Si cambia lo buscado, los resultados viejos quedan atenuados hasta que llega la primera página nueva.
- Mientras se busca, la lista de chats queda montada y oculta, así conserva el scroll al volver.

## Consecuencias
- Una búsqueda se puede recargar, compartir dentro de la PC y deshacer con Atrás.
- El servidor no cambia: no hay que pedir todas las coincidencias de un chat a la API.
- Hay dos implementaciones de la misma regla de búsqueda: `toFtsQuery` en el servidor y `buildMatcher` en el visor. Si cambia una, hay que cambiar la otra. Con datos reales coincidieron en 250 de 250 resultados (10 búsquedas), y los tests de `test/web-search.test.ts` cubren los casos.
- Resaltar el chat con más diálogo (1.295 mensajes) tarda unos 25 ms.
- Pendiente: cuando el visor muestre razonamientos y herramientas, el salto va a poder caer en el mensaje exacto.

## Alternativas descartadas
- **Una ruta de la API con las posiciones de todas las coincidencias de un chat:** más precisa, pero suma una consulta por chat abierto. El resaltado en el navegador alcanza y responde al instante.
- **Guardar la búsqueda solo en el estado de React:** se perdía al recargar y Atrás no la recuperaba.
- **Buscar al apretar Enter:** con búsquedas de 4 a 80 ms, esperar no aporta nada.
- **Mostrar los resultados mezclados en la lista de chats:** confunde qué es lista y qué es resultado, y pierde el scroll de la lista.
