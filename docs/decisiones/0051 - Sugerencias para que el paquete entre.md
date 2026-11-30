---
tags: [mnemo, decision]
numero: 0051
estado: aceptada
fecha: 2026-11-19
---

# 0051 · Sugerencias para que el paquete entre

**Estado:** aceptada · **Fecha:** 2026-11-19

Cierra lo que quedó pendiente del medidor ([[0040 - Paquetes en modo completo|0040]]) con los resúmenes de [[0047 - Diseño de los resúmenes|0047]] y [[0048 - Resúmenes en la interfaz y los paquetes|0048]].

## Contexto
Desde la etapa 3, cuando el paquete no entra en el contexto, el medidor se pone rojo y solo dice "sacá chats, pasá a Diálogo o resumí". No dice cuáles ni cuánto se ahorra, y hay que probar a mano. Con los resúmenes ya se puede saber cuánto ocuparía cada chat resumido.

## Decisión
Pablo eligió las opciones recomendadas en las cuatro preguntas:

1. **Dónde:** un recuadro "Para que entre: sobran ~N tokens" debajo del medidor, solo cuando no entra (contando los resúmenes que faltan como si estuvieran).
2. **Qué sugiere**, el que más ahorra primero, con lo que ahorra cada uno:
   - Pasar a "Diálogo" (si el paquete no va así), con lo que ahorran entre todos los chats que van completos.
   - Pasar cada chat completo a "Resumen" o "Solo lo útil", con "~antes → ~después" y "(estimado)" si todavía no tiene el resumen. No se sugiere si ahorra menos de 500 tokens.
   - Sacar chats, solo si resumiendo todo igual no entra.
   Se ven 5, con "Ver N más".
3. **Con un clic:** cada sugerencia tiene "Aplicar", y "Aplicar lo justo para que entre" aplica la combinación más corta: en cada paso, lo que más ahorra contando lo ya elegido (después de pasar a "Diálogo", resumir ahorra menos). Si hay que sacar un chat que el plan resumía, solo sale. Se deshace cambiando el modo en la fila.
4. **Modo elegible:** "Resumir con: Resumen | Solo lo útil" dentro del recuadro, con Resumen por defecto; se recuerda en el navegador.
5. **Resúmenes que faltan:** aplicar no lanza nada. Aparece el aviso de siempre con su botón para resumir, y el medidor suma la línea "Con los resúmenes que faltan: ~N tokens (y entra / y todavía no entra)".

**Cómo se calcula:**
- El servidor manda en cada chat (`PackItem.fit`) lo que ocuparía resumido y "solo lo útil": con el resumen guardado si existe (aunque esté viejo, porque es el que se usaría), o estimado con 3.000 y 4.000 caracteres más el encabezado, sin pasar del chat completo. Los primeros resúmenes con Gemma 4 promediaron 2.200 y 3.600 caracteres.
- Lo que ocuparía con "Diálogo" se calcula solo cuando el paquete no entra, para no armar el texto de más.
- La combinación la arma el visor (`web/src/fit.ts`, función pura con pruebas). `POST /api/packs/:id/fit` aplica todo de una vez, en una transacción: `{ content?, modes?, remove? }`.

## Consecuencias
- Se ve qué hacer y cuánto ahorra cada cosa, y con un clic entra.
- Los ahorros de los chats sin resumen son estimados: el resumen real puede salir más largo o más corto. Cuando existe, se usa el de verdad.
- El cambio de "Diálogo" es para todo el paquete, no por chat (así está el modelo desde [[0040 - Paquetes en modo completo|0040]]).

## Alternativas descartadas
- **Marcas en cada fila** o las dos cosas: hay que recorrer la lista para ver qué conviene, o se repite la información.
- **Solo informativas**, o un clic sin el "lo justo": más pasos para el caso común.
- **Siempre Resumen**, o los dos modos por chat: menos flexible, o más cargado.
- **Abrir el diálogo de resumir al aplicar:** salta un diálogo cada vez; el aviso con su botón ya existe.
- **Calcular la combinación en el servidor:** el modo elegido cambia en el visor sin pedir nada; el servidor solo da los tamaños.
