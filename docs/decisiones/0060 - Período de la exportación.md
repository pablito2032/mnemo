---
tags: [mnemo, decision]
numero: "0060"
estado: aceptada
fecha: 2026-11-25
---

# 0060 · El período de la exportación se deduce del chat más viejo y se puede corregir

**Estado:** aceptada · **Fecha:** 2026-11-25 · Modifica [[decisiones/0023 - Chats faltantes marcados|0023]]

## Contexto
La [[decisiones/0023 - Chats faltantes marcados|decisión 0023]] supone que cada exportación es una foto completa de la cuenta. Pero el diálogo de exportación de claude.ai deja elegir el período: "todo", los últimos 30 o 90 días, o un rango con fecha de inicio y de fin. El soporte oficial no lo documenta, pero una guía de terceros (Guideflow) lo muestra. La exportación de 30 días del 2026-11-17 trajo 8 chats y marcó como faltantes 214 de los 222 de la app.

Lo que se averiguó:
- **El manifest no dice el período.** Solo trae `created_at` y las partes, igual en la completa y en la parcial.
- **Claude filtra por fecha de creación del chat, no por la última actividad.** Comparando las dos exportaciones reales: un chat creado el 2026-10-07 y usado por última vez el 2026-10-22 (26 días antes de exportar) no vino en la de 30 días. Los 8 que vinieron se crearon dentro del período, aunque varios se siguieron usando después.
- **ChatGPT y Gemini** (para más adelante): ChatGPT exporta la cuenta entera (Configuración → Controles de datos → Exportar), y Google Takeout elige por producto ("Mi actividad" → "Apps de Gemini"), no por fecha. Ninguno ofrece período.

## Decisión
- **Deducido por defecto:** el período empieza en la fecha de creación del chat más viejo que trae la exportación. Si no trae chats, empieza en la fecha de la exportación, así que no se marca nada.
- **Solo se marcan los chats creados desde el inicio del período.** Uno anterior no podía venir: su marca queda como estaba (no se marca ni se desmarca). Un chat sin fecha de creación cuenta como anterior. Uno que vino se desmarca siempre.
- **Corrección a mano**, con tres valores: `auto` (deducido), `all` (completa) o una fecha `AAAA-MM-DD` (desde el comienzo de ese día, en la hora de la PC):
  - Terminal: `npm run import -- claude-app --period auto|all|AAAA-MM-DD`.
  - Panel "Descargas": bajo la última importación, una línea dice el período ("Parcial (deducido): trae los chats creados desde el… N anteriores no se marcan como faltantes") y "Corregir el período" ofrece "Era completa" (con confirmación), una fecha con "Desde esa fecha" y, si se indicó a mano, "Deducirlo". Va por `POST /api/exports/period`.
- **Se guarda** en `app_exports` (migración 015: `period_start`, NULL si es completa, y `period_manual`). Al reimportar sin indicar nada, se respeta lo elegido a mano. Indicar el período relee la exportación aunque no haya cambiado.
- El resto de la 0023 sigue igual: los faltantes se conservan, solo la exportación más reciente marca y una parte de chats que falta no marca nada.

## Consecuencias
- Una exportación parcial ya no marca chats que no podía traer, sin preguntar nada: la vigilancia de Descargas sigue siendo automática.
- La regla sirve igual para exportaciones completas (el chat más viejo de la cuenta suele estar) y para ChatGPT y Gemini, que no tienen período.
- El error posible va para el lado seguro: un chat borrado en claude.ai que sea anterior al más viejo de la exportación no se marca. Si la exportación era completa, "Era completa" lo corrige.
- Si Claude un día filtrara por la última actividad, la deducción podría marcar de más un chat creado después del más viejo pero sin actividad en el período. Por eso se probó con las exportaciones reales.
- "Corregir el período" en el panel solo está para la última importación desde que arrancó el servidor. Para otra, se usa la terminal.
- En la base real: con un respaldo antes (`data/respaldos/mnemo-antes-periodo-2026-11-25.db`), se volvieron a cero las marcas de la app y se reimportó la del 17. Antes de esa exportación no había ninguna marca, porque todos los chats vinieron de la completa del 23-10. Queda período desde el 2026-10-23, 0 faltantes y 214 anteriores.

## Alternativas descartadas
- **Preguntar siempre al importar:** es más preciso, pero la vigilancia de Descargas dejaría de ser automática y quedaría esperando una respuesta.
- **Solo manual, con completa por defecto:** si uno se olvida de indicarlo, vuelve a pasar lo de los 214.
- **Deducir por la última actividad (`updated_at`):** no coincide con cómo filtra Claude. Habría marcado chats viejos que siguen vivos.
