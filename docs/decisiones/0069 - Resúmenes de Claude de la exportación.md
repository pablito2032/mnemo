---
tags: [mnemo, decision]
numero: 0069
estado: aceptada
fecha: 2026-12-01
---

# 0069 · Resúmenes de Claude de la exportación

**Estado:** aceptada · **Fecha:** 2026-12-01

## Contexto
La exportación de la app trae, en algunos chats, un resumen que hizo Claude (`summary`, que empieza con "Conversation overview"). Desde la [[decisiones/0019 - Conversión de la exportación|0019]] se guardaba en `metadata.claudeSummary` para usarlo más adelante como resumen gratis, pero no se usaba. En la base real lo tienen 12 de los 222 chats de la app. Ninguno tenía un resumen propio, y dos pasan de los 200.000 tokens. Vienen en inglés y miden entre 1.900 y 4.900 caracteres.

## Decisión
Pablo eligió que entre solo al importar y que el idioma se cambie con un botón para traducir.
- **Entra solo al importar:** si un chat de la app trae el resumen de Claude y no tiene un "Resumen" propio, se guarda como su "Resumen" con el proveedor `claude`, el modelo `claude.ai` y el idioma "inglés" (`adoptClaudeSummaries`, al final de `importClaudeApp`, solo en los chats nuevos o actualizados). La migración 016 lo hizo con los que ya estaban en la base.
- **No pisa lo tuyo:** un resumen hecho con Ollama, `claude -p`, el proveedor compatible con OpenAI o escrito a mano no se toca. Uno de Claude corregido a mano tampoco.
- **Se renueva:** si el chat cambió en una exportación nueva, el de Claude se reemplaza por el que trae esa exportación.
- **Resumir lo reemplaza:** pedir el resumen del chat genera uno propio aunque el de Claude esté al día, sin marcar "Regenerar" (`keepsSummary`). Si se corrigió a mano, se respeta como cualquier otro.
- **Se usa como cualquier resumen:** en el paquete, en las sugerencias de "Para que entre" y por el conector.
- **Traducir:** cuando el idioma del resumen no es el de los resúmenes (el ajuste general, "español"), el panel muestra "Traducir al español". Abre el diálogo de "Resumir" en modo traducción, con el mismo selector de proveedores y sus pros y contras, sin estimación ni "Regenerar". Es una sola llamada (`POST /api/conversations/:id/summaries/:mode/translate`) que responde al terminar. Guarda el texto traducido, el idioma nuevo y el modelo en `translated_by` (columna nueva de la migración 016), y deja el proveedor como estaba.
- En el panel se lee "Hecho por Claude (vino en la exportación)", con una línea que aclara que no gastó nada y que resumir el chat lo reemplaza. Si se tradujo, también dice "traducido con <modelo>".

## Consecuencias
- 12 chats tienen resumen sin gastar nada, entre ellos dos de más de 200.000 tokens que antes iban completos.
- El resumen de Claude no sigue las secciones de Mnemo (Objetivo, Recorrido, Conclusiones): es un párrafo corrido.
- Al renovarse con una exportación nueva, se pierde la traducción y vuelve el botón.
- Si se borra el resumen de Claude, vuelve recién cuando el chat cambie en una exportación nueva.
- El idioma se da por "inglés" sin detectarlo: en esta cuenta lo están todos.
- No se probó todavía una traducción real con Ollama; está probada con un modelo falso en las pruebas y en Edge.

## Alternativas descartadas
- **Botón manual "Usar el de Claude":** obliga a ir chat por chat, y las sugerencias no lo tendrían en cuenta hasta usarlo.
- **Un ajuste entre automático y manual:** suma un ajuste para 12 chats.
- **Usarlo solo al armar el paquete, sin guardarlo:** no se vería ni se podría editar en "Resúmenes".
- **Usarlo tal cual, sin traducir:** Claude lo entiende igual, pero Pablo quiere poder leerlo en español.
- **Traducirlo siempre al usarlo:** una llamada al modelo por chat cada vez, y la traducción puede perder detalle.
