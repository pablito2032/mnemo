---
tags: [mnemo, decision]
numero: "0031"
estado: aceptada
fecha: 2026-10-23
---

# 0031 · Pasos plegados en el visor

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
El visor mostraba solo el diálogo ([[decisiones/0026 - Interfaz del visor|0026]]). Los otros tipos de mensaje ([[decisiones/0013 - Guardar todo marcado por tipo|0013]]) pesan mucho más que el diálogo. En el hilo principal de la base real hay unas 18.500 llamadas a herramientas con sus resultados (~72 MB de texto), 2.600 razonamientos, 620 textos agregados, 614 avisos, 322 comandos y 17 resúmenes de compactación, contra ~6,7 MB de diálogo. El chat más pesado tiene 9.733 pasos y 14 MB. Además, la búsqueda en "Todo" encontraba coincidencias en esos pasos y el salto caía en el diálogo más cercano.

Pablo eligió las opciones recomendadas:
- **Cómo se ven:** un selector con los pasos plegados por defecto.
- **Salidas largas:** recortadas, con "Ver todo".

## Decisión
- **"Paso"** es todo mensaje que no es diálogo: razonamientos, llamadas y resultados de herramientas, imágenes, textos agregados, comandos, avisos, resúmenes de compactación y bloques desconocidos.
- **Tramos:** los pasos seguidos entre dos mensajes de diálogo del hilo principal forman un tramo.
- **Índice liviano:** `GET /api/conversations/:id/steps` (`getStepRuns` en `src/db/queries.ts`) devuelve cada tramo sin texto:
  - primera y última posición (`firstSeq`, `lastSeq`) y cantidad de pasos;
  - llamadas por herramienta, la más usada primero (los resultados no se cuentan aparte);
  - cantidad de cada uno de los otros tipos;
  - tokens estimados.

  Para el chat más pesado son 1.091 tramos en 141 kB.
- **Texto al abrir:** `GET /api/conversations/:id` acepta `fromSeq` y `toSeq`, y cada tramo pide sus pasos al abrirse. Si hay más de 5 tramos por abrir a la vez (el modo "Abiertos"), se piden todos los pasos del chat en un solo pedido y se reparten. El texto queda guardado mientras el chat siga abierto.
- **Selector "Pasos"** en la cabecera del chat, recordado en el navegador (`mnemo.steps`). La función `useStoredChoice` sirve para este selector y para el de formato.
  - **Ocultos:** solo el diálogo, como antes.
  - **Plegados** (por defecto): una línea por tramo, por ejemplo "Razonamiento · 5 herramientas (Bash ×3, Read ×2) · ~5.286 tokens". Se abre con un clic.
  - **Abiertos:** todos los tramos abiertos. Igual se pueden cerrar de a uno.
- **Cómo se ve cada paso** (`web/src/components/Steps.tsx`):
  - Título según el tipo y, en las herramientas, su nombre.
  - Las entradas y salidas que son un objeto JSON se muestran campo por campo, con los textos tal cual: los saltos de línea de un comando o de un archivo se leen mejor que escapados.
  - Los textos de más de 20 líneas o 3.000 caracteres se recortan, con "Ver todo (N líneas más)".
  - Los razonamientos van en cursiva y sin formato Markdown.
  - Las llamadas y sus resultados se muestran en el orden guardado, sin emparejarlos.
- **Búsqueda:**
  - Las coincidencias se resaltan también en los pasos abiertos (incluso en los nombres de los campos JSON) y entran en la barra para recorrerlas, que ahora cuenta "a la vista".
  - Si una coincidencia está en la parte recortada de un texto, ese texto se muestra entero solo.
  - Un resultado que cae en un paso abre su tramo, espera a que llegue el texto y salta a la coincidencia exacta.
  - Si los pasos están ocultos, avisa que hay que elegir "Plegados" o "Abiertos". Si el resultado está en otra rama, avisa y deja el mensaje más cercano.
- **Si no llega el índice de pasos** (por ejemplo, con un servidor viejo que no tiene la ruta), el chat se abre igual con su diálogo, sin el selector "Pasos" y con un aviso que sugiere reiniciar `npm start`. Se agregó el mismo día, después de que un servidor sin reiniciar dejara todos los chats con "Ruta no encontrada".
- **Encabezados:** si un tramo corta una respuesta de Claude en dos, la segunda parte no repite el encabezado "Claude".

## Consecuencias
- Se ve qué hizo Claude entre mensaje y mensaje sin cargar decenas de MB: abrir un tramo tarda unos 85 ms.
- Con la base real, abrir el chat más pesado tarda 1,1 s con los pasos ocultos o plegados, y 1,6 s con todo abierto.
- Las llamadas en paralelo de Claude Code quedan agrupadas (varias llamadas y después sus resultados), así que una llamada no siempre queda pegada a su resultado.
- Las salidas grandes que Claude Code guarda aparte (`tool-results/`) siguen mostrando solo la referencia.

## Alternativas descartadas
- **Siempre plegados, sin selector:** más simple, pero no deja volver a ver solo el diálogo.
- **Ocultos por defecto:** igual que la opción elegida pero menos a la vista. Pablo prefirió verlos plegados.
- **Herramientas solo con el nombre** y la salida en otro clic: un clic más para cada herramienta.
- **Salidas enteras** en una caja con desplazamiento: con archivos de 170 kB, la página se vuelve pesada.
- **Mandar el índice con el texto** de cada paso: para el chat más pesado eran 14 MB en cada apertura.
