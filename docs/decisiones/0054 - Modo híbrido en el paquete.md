---
tags: [mnemo, decision]
numero: 0054
estado: aceptada
fecha: 2026-11-20
---

# 0054 · Modo híbrido en el paquete

**Estado:** aceptada · **Fecha:** 2026-11-20

Tercer paso de la etapa 6 ([[04 - Etapas#6. Conector MCP y modo híbrido]]). Completa el modo híbrido que el [[03 - Plan técnico#Modos de herencia|plan técnico]] marcaba como recomendado, sobre los resúmenes de [[0047 - Diseño de los resúmenes|0047]] y [[0048 - Resúmenes en la interfaz y los paquetes|0048]] y los paquetes por el conector de [[0053 - Paquetes por el conector|0053]].

## Contexto
Un chat del paquete podía ir completo, en "Resumen" o en "Solo lo útil". Faltaba el híbrido: el resumen y, además, la forma de traer el chat entero si hace falta, para que el paquete sea liviano sin perder nada.

Por el conector, cada chat de `get_pack` ya llevaba su id, así que Claude podía traerlo con `get_chat` aunque nada se lo dijera. El híbrido agrega dos cosas: la invitación explícita en ese chat y la referencia en el .md, que hasta ahora no llevaba id. El .md puede abrirse donde no está el conector (la app sin configurar, la nube), pero Claude Code en la terminal sí lo tiene, porque está registrado con `--scope user` ([[0052 - Conector MCP por stdio|0052]]).

La base aceptaba `'hybrid'` en `pack_items.mode` desde la migración 008, pero nunca se usó.

## Decisión
Pablo eligió las opciones recomendadas en las cuatro preguntas:

1. **Cómo se elige:** el híbrido es una **casilla aparte** del modo, "+ entero", que aparece en la fila del panel solo si el chat va en "Resumen" o "Solo lo útil". Así sirve con los dos tipos de resumen. Se guarda en la columna nueva `pack_items.on_demand` (migración 012). El valor `'hybrid'` del CHECK queda sin usar y sale del tipo `PackMode`. La casilla se guarda aunque el chat pase a "Completo" (y vuelve si se lo resume otra vez), pero solo cuenta cuando va resumido.
2. **Sin resumen:** va **completo y avisado**, como "Resumen" y "Solo lo útil" (aparece "Resumir los que faltan"). Sin resumen no hay referencia: el chat entero ya está. Si es muy grande, `get_pack` igual lo manda como referencia (0053).
3. **En el .md:** el resumen y una **línea condicional** al final: "*Esto es un resumen. Si tenés el conector de Mnemo y hace falta un detalle que no está acá, el chat entero (~N tokens) se trae con get_chat id=X: preguntame antes de traerlo.*" Por el conector, la línea es directa ("Si hace falta un detalle…", "preguntá antes"). En los dos casos pide preguntar antes de traerlo, como prefirió Pablo en la prueba de 0053. La descripción de `get_pack` lo repite.
4. **En el medidor:** cuenta **lo que viaja**, es decir el resumen y la línea (unos 80 tokens con la base real). La fila muestra al lado de la casilla lo que ocupa el chat entero ("+ entero ~11.796"), que no cuenta en el medidor. Las sugerencias de "Para que entre" ([[0051 - Sugerencias para que el paquete entre|0051]]) tienen su propia casilla "+ entero", prendida por defecto y recordada en el navegador: cada chat que sugieren resumir va también como híbrido, con la línea sumada a lo que ocupa.

Detalles:
- El tamaño del chat entero es `dialogTokenEstimate`, porque `get_chat` trae el diálogo.
- `PackItem` suma `onDemand` (la casilla) y `onDemandTokens` (el chat entero, solo si va como híbrido de verdad). `PackItemFit` suma `reference` (lo que agrega la línea).
- La API acepta `onDemand` en `PUT /api/packs/:id/items/:id/mode` y en cada modo de `POST /api/packs/:id/fit`. Si falta, la casilla queda como estaba.
- `list_packs` cuenta los híbridos: "3 resumidos · 2 con el chat entero a mano".

## Consecuencias
- Un paquete con chats largos puede ir en resúmenes sin perder el detalle: Claude lo trae cuando hace falta, preguntando antes.
- En el .md la línea cuesta unos 80 tokens por chat aunque no haya conector. Si se abre en la app sin el conector, Claude puede decir que no tiene la herramienta: lo dice la misma línea ("si tenés el conector…").
- El tamaño del chat entero es una estimación del diálogo con los caracteres por token del ajuste general ([[0043 - Caracteres por token configurables|0043]]).
- Queda un valor sin usar en el CHECK de `pack_items.mode`. Sacarlo obligaría a rehacer la tabla, y no molesta.

## Alternativas descartadas
- **Cuarta opción "Híbrido" en el select:** sin migración, pero siempre con "Resumen" y nunca con "Solo lo útil".
- **Cinco opciones en el select** (cada resumen con y sin el entero): un control largo, y rehacer la tabla para cambiar el CHECK.
- **Sin resumen, solo la referencia:** ocupa poco, pero Claude no sabe de qué trata el chat, y en un .md sin conector no sirve.
- **Línea solo si el destino es la terminal:** más limpio, pero Desktop con el conector se la perdería.
- **Reservar el chat entero en el medidor:** le quita el sentido al híbrido para que el paquete entre.
