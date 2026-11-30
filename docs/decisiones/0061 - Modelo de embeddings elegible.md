---
tags: [mnemo, decision]
numero: "0061"
estado: aceptada
fecha: 2026-11-26
---

# 0061 · El modelo de embeddings se elige en la pantalla Temas y cambia al terminar sus vectores

**Estado:** aceptada · **Fecha:** 2026-11-26 · Amplía [[decisiones/0057 - Temas automáticos con embeddings|0057]]

## Contexto
Los temas usaban siempre `qwen3-embedding:4b` (`DEFAULT_EMBED_MODEL`). Pablo quiere poder elegirlo, con el aviso de que hay que recalcular los vectores: unos 2 minutos con unos 600 chats en esta PC. Los vectores ya se guardaban por modelo (`embeddings`, clave fuente + id externo + modelo). En cambio, los nombres, las uniones y los descartes de los temas sugeridos van atados a la firma de cada grupo ([[decisiones/0058 - Pantalla de temas y su revisión|0058]]). Con otro modelo los grupos salen distintos, así que esas ediciones se pierden en buena parte. Los temas aceptados no, porque son etiquetas.

## Decisión
Las cuatro respuestas de Pablo, todas las recomendadas:
- **Dónde:** en la pantalla Temas, un menú "Modelo: qwen3-embedding:4b ▾" al lado de "Agrupar" (`web/src/components/EmbedModelMenu.tsx`). No se arma un panel de ajustes general.
- **Cuándo cambia:** al terminar el cálculo. Elegir otro modelo y tocar "Cambiar y agrupar" arranca la tanda de agrupar con `{ kind: "group", model }`. Mientras corre, se siguen viendo los temas de ahora. Cuando terminan los vectores, se guarda el ajuste `embed_model` y recién ahí se reagrupa y se nombra. Si se cancela o falla (por ejemplo, el modelo no está bajado), queda el anterior. La tanda lleva `model` para que el aviso diga "Calculando vectores con X" y "Listo: ahora los temas usan X".
- **Qué ofrece:** los modelos de embeddings bajados en Ollama, que se reconocen por la capacidad `embedding` de `/api/show` (si una versión vieja no la informa, por el nombre). También una lista corta de recomendados para bajar (`RECOMMENDED_EMBED_MODELS`: qwen3-embedding 4b, 8b y 0.6b, embeddinggemma, bge-m3 y nomic-embed-text), con tamaño, una nota y el comando `ollama pull` para copiar. Y un campo "Otro" para escribir cualquier nombre. El modelo en uso aparece siempre, aunque Ollama esté cerrado.
- **Vectores del anterior:** se guardan (unos 6 MB por modelo), así que volver no recalcula nada. El menú muestra cuántos hay de cada uno y deja borrar los de otros modelos con una confirmación en dos clics. Los del modelo en uso o los que se están calculando no se borran.

Antes de cambiar, el menú avisa cuántos vectores faltan (los chats con texto menos los guardados de ese modelo) y qué se pierde de los temas sugeridos.

API: `GET /api/topics/models` (`EmbedModels`), `DELETE /api/topics/vectors?model=…`, y `model` en `POST /api/topics/jobs`. `npm run topics` usa el modelo elegido si no se pasa `--embed-model`.

## Consecuencias
- Se puede probar otro modelo sin perder el de ahora, y volver es instantáneo.
- La pantalla nunca queda vacía en el medio del cambio.
- Cambiar de modelo puede perder los nombres editados, las uniones y los descartes de los temas sugeridos. Está avisado y no se intenta trasladarlos.
- Los tamaños de los recomendados están escritos a mano y son aproximados.

## Alternativas descartadas
- **Panel de ajustes general:** más trabajo, y cambia la cabecera. Se puede hacer en la revisión final del diseño.
- **Cambiar en el momento:** la pantalla quedaba vacía hasta tocar "Agrupar".
- **Solo los instalados, o un campo libre:** sin los recomendados hay que saber qué bajar, y con el campo libre solo no hay aviso si falta el modelo.
- **Borrar los vectores al cambiar:** volver al anterior recalculaba todo, por ahorrar unos pocos MB.
