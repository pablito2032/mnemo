---
tags: [mnemo, decision]
numero: "0019"
estado: aceptada
fecha: 2026-10-23
---

# 0019 · Cómo se convierte la exportación al formato común

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
En `conversations.json`, cada mensaje trae un campo `text` y una lista de bloques `content[]`. El campo `text` repite el texto con relleno ("This block is not supported on your current device yet.") donde había herramientas. Además hay:
- adjuntos con su texto ya extraído;
- archivos de los que solo viene el nombre;
- bloques que inyecta la app;
- un `summary` que genera Claude, presente en 12 de los 224 chats.

## Decisión
- **Texto:** se arma desde los bloques. El campo `text` se usa solo si el mensaje no trae bloques.
- **Un mensaje por bloque**, con `externalId` = `uuid:índice`, igual que en Claude Code ([[decisiones/0013 - Guardar todo marcado por tipo|0013]]):

  | Bloque | Se guarda como |
  | --- | --- |
  | `text`, `thinking`, `tool_use`, `tool_result` | su mismo tipo |
  | `image` | `image`, un marcador con el nombre del archivo |
  | `document`, `injected_prompt_block` | `meta` |
  | `token_budget` | se descarta |
  | cualquier bloque desconocido | `other`, en JSON |

- **Adjuntos:** cada adjunto con texto extraído entra como mensaje `meta` del usuario (`[adjunto: nombre]` y el contenido), antes del texto del mensaje.
- **`metadata`:**
  - `claudeSummary`: el resumen de Claude, para usarlo como resumen gratis en la etapa 5.
  - `files`: los nombres de los archivos subidos.
  - La cantidad de razonamientos recortados u ocultos.
- **`light_metadata`** (mail, teléfono, IP de cada ingreso) no se lee nunca.
- **Hash:** el de una conversación pasa a incluir la metadata. Así, si solo cambia ella (por ejemplo, porque aparece el resumen), igual se guarda. Esto vale también para Claude Code.

### Razonamientos ocultos
Cuando el razonamiento está oculto (`thinking_hidden`), el bloque trae `thinking` vacío y solo conserva las `summaries`: las líneas cortas que la app muestra mientras piensa. En ese caso se guardan esas líneas, una por renglón, como `thinking`.

### Qué no se guarda y por qué
No se guarda ningún bloque que quede sin texto después de convertirlo. Conciliación con la exportación del 2026-10-23:

| Origen | En la exportación | Guardados | No guardados | Motivo |
| --- | --- | --- | --- | --- |
| `tool_use` | 4.603 | 4.603 | 0 | — |
| `tool_result` | 4.596 | 4.587 | 9 | Resultado vacío: 5 sin contenido y 4 de `ToolSearch` con texto vacío |
| `text` | 4.419 | 4.332 | 87 | 45 vacíos y 42 con solo espacios |
| `thinking` | 2.161 | 1.825 | 336 | Sin texto ni resúmenes |
| adjuntos | 243 | 242 | 1 | Un PDF cuyo texto extraído es solo saltos de línea |
| `token_budget` | 38 | 0 | 38 | Control interno, sin texto (descarte intencional) |
| `injected_prompt_block` | 23 | 23 | 0 | — |
| `document` | 15 | 15 | 0 | — |
| `image` | 4 | 4 | 0 | — |
| mensaje sin bloques | 12 | 0 | 12 | `text` vacío. 4 de ellos forman el único chat que no es vacío por no tener mensajes |
| **Total** | **16.114** | **15.631** | **483** | |

De los 1.825 razonamientos guardados, 679 vienen de sus resúmenes. Una primera versión del importador los descartaba; se corrigió antes del primer commit.

## Consecuencias
- El visor y los paquetes tratan igual las dos fuentes.
- No se pierde texto: lo que no se guarda no tiene contenido.
- Las imágenes y los binarios originales no vienen en la exportación: de ellos solo queda el nombre.

## Alternativas descartadas
- **Usar el campo `text`:** es más simple, pero mete el relleno y pierde las herramientas.
