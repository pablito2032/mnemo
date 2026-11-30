---
tags: [mnemo, decision]
numero: 0048
estado: aceptada
fecha: 2026-11-17
---

# 0048 · Resúmenes en la interfaz y los paquetes

**Estado:** aceptada · **Fecha:** 2026-11-17

Lleva a la app el diseño de [[0047 - Diseño de los resúmenes|0047]].

## Contexto
El resumidor ya andaba desde la terminal. Faltaba decidir cómo se piden los resúmenes desde la app, cómo se sigue una tanda que tarda minutos y qué pasa en un paquete con un chat en modo resumen que todavía no tiene resumen.

## Decisión
1. **Tandas en el servidor, de a una.** `POST /api/summaries/jobs` arranca una tanda y responde enseguida. El avance llega por los avisos en vivo (`/api/events`, evento `summaries`). Una segunda tanda mientras corre otra da 409: un modelo local usa toda la placa de video, y en paralelo cada una solo tardaría más. Se puede cancelar, y lo ya resumido queda guardado.
2. **El proveedor se elige en un diálogo antes de cada tanda.** Muestra los tres proveedores con sus pros y contras, el modelo (en Ollama, los que están bajados), el idioma (es un ajuste general) y "Regenerar también los que están al día", que avisa que pisa los corregidos a mano. Viene marcado el primer proveedor disponible, pero hay que confirmarlo con "Resumir". Los que todavía no están (`claude -p` y el compatible con OpenAI) se ven deshabilitados, con el motivo.
3. **En el chat:** una línea "Resúmenes" con "Resumen" y "Solo lo útil", cada uno con su estado ("no hay", "listo", "editado" o "quedó viejo"). Al tocarlo se ve el resumen con quién lo hizo y cuándo, y se puede editar (en Markdown), copiar o borrar. Si no hay, se puede pedir o escribir a mano: uno escrito a mano queda como `provider = 'manual'`.
4. **En el paquete:** cada chat elige "Completo", "Resumen" o "Solo lo útil" en su fila. Si no tiene resumen, **va completo**, avisado en la fila y con un botón "Resumir los que faltan" por modo, que abre el mismo diálogo con el modo fijo. Si el resumen quedó viejo, va igual, y se ofrece regenerarlo, salvo que esté corregido a mano.
5. **En el texto del paquete:** un chat resumido lleva "· Resumen" o "· Solo lo útil" en su línea de datos. Los títulos del resumen bajan un nivel ("### Objetivo"), sin tocar los `#` de los bloques de código. La introducción avisa cuáles van resumidos.
6. **La tanda en la cabecera:** al lado de "Descargas", un botón "Resumiendo 2/5" con un panel que muestra el chat en curso, el tramo, el resultado y los errores, y permite cancelar. Al terminar queda "Resúmenes" hasta que se cierra el aviso.

## Consecuencias
- El paquete nunca se rompe por un resumen que falta: va completo, y el medidor lo muestra.
- Ollama queda por defecto en la práctica (es el único disponible hoy), sin dejar de preguntar.
- Las pruebas de interfaz usan un Ollama falso que levanta `e2e/server.ts` (con `OLLAMA_HOST`): ninguna prueba toca el Ollama de la PC.
- Pendiente: los proveedores `claude -p` y compatible con OpenAI; sugerir qué chats resumir cuando el paquete no entra.

## Alternativas descartadas
- **Resumir dentro del pedido HTTP:** un chat largo tarda minutos y el navegador lo cortaría.
- **Varias tandas a la vez:** con un modelo local solo tardan más.
- **No dejar abrir un paquete con chats sin resumen:** obliga a esperar; mejor que vaya completo y avisado.
- **Ningún proveedor marcado en el diálogo:** un clic más cada vez, sin ganar nada, porque igual hay que confirmar.
