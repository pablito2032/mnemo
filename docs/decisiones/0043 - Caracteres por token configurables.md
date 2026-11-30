---
tags: [mnemo, decision]
numero: 0043
estado: aceptada
fecha: 2026-10-25
---

# 0043 · Caracteres por token configurables

**Estado:** aceptada · **Fecha:** 2026-10-25

## Contexto
Mnemo estimaba los tokens como caracteres / 4 ([[decisiones/0040 - Paquetes en modo completo|0040]]): la regla habitual para el inglés. Pablo la comparó con `/context` en Claude Code en la terminal (2026-10-25):

| | Messages en `/context` |
| --- | --- |
| Sesión nueva con solo "hola" | 9.8k |
| Sesión que leyó un paquete de 2 chats | 29.5k |

- **El paquete ocupó** unos 19.700 tokens.
- **Mnemo estimó** 10.717. Se quedaba corto 1,8 veces.
- **El .md** tiene 42.865 caracteres en 580 líneas. Si se descuentan los números de línea que suma Claude Code al leer (unos 1.200 tokens), da **unos 2,3 caracteres por token**. La causa principal es el español: acentos y palabras largas parten en más tokens que el inglés.

Con 4, el medidor decía "entra holgado" en paquetes que en realidad ocupan casi el doble.

## Decisión
Pablo eligió la opción recomendada: **un ajuste general "Caracteres por token", 2,3 por defecto**.

- **Dónde se guarda:** tabla `settings` (clave y valor, migración 010), clave `chars_per_token`. Acepta de 1 a 8 y redondea a dos decimales. `estimateTokens(text, charsPerToken)` en `src/core/tokens.ts` lo recibe siempre.
- **Qué cambia:** el medidor de todos los paquetes y también los tokens guardados de cada mensaje, documento y chat (lista, orden y estadísticas), para que todo cuente igual.
- **Recálculo:** `settings.tokens_estimated_with` guarda con qué valor se calcularon los tokens de la base. Al abrirla, `syncTokenEstimates` (`src/db/settings.ts`) los recalcula si no coincide. Lo hace en tandas de 2.000 filas, con el mismo cálculo que al importar, y suma por chat el hilo principal, igual que `applyMainThread`. Las bases de antes quedan marcadas con 4 y se ponen al día solas. La base real (53.292 mensajes) tardó unos 8 segundos.
- **API:** `GET` y `PUT /api/settings` con `{ charsPerToken }`. `PackDetail.charsPerToken` lo trae para el panel.
- **Interfaz:**
  - Campo "Caracteres por token: [2,3] (general)" debajo del modelo y el margen, en el panel del paquete. Acepta coma o punto, y la ayuda explica cómo medirlo.
  - Al cambiarlo se vuelve a pedir el paquete, la lista y la búsqueda (`tokensVersion` en `web/src/packs.ts`).

## Consecuencias
- El medidor queda cerca de lo real para chats en español, y se puede recalibrar con otra prueba de `/context` si cambia el modelo o la forma de escribir.
- Los tokens de la lista suben 1,74 veces (4 / 2,3): de 22,0 a 38,3 millones en la base de Pablo.
- Es un valor único para todo. Los chats en inglés o con mucho código quedan sobrestimados (más seguro que lo contrario).
- Cambiar el valor reescribe los tokens de toda la base. Tarda unos segundos, pero se hace pocas veces.
- Los tokens registrados en `launches` no se recalculan: son lo que se estimó en ese momento.
- Las pruebas: `test/settings.test.ts` (valor por defecto, recálculo, base vieja que se pone al día, API) y un tramo en `e2e/paquetes.spec.ts`.

## Alternativas descartadas
- **Fijo en 2,3:** más simple, pero si cambia el tokenizador de Claude o entran chats en inglés, hay que tocar el código.
- **Estimar según el texto** (más tokens por carácter en español y código, menos en inglés): con una sola medición, en español, no hay datos para calibrar las otras.
- **Contador oficial de tokens de Anthropic:** es exacto y gratis, pero pide una API key, y la regla es no sumar servicios sin preguntar. Queda como opción si hace falta más precisión.
