---
tags: [mnemo, decision]
numero: 0040
estado: aceptada
fecha: 2026-10-24
---

# 0040 · Paquetes guardados, armados en un panel y entregados por link o archivo

**Estado:** aceptada · **Fecha:** 2026-10-24

## Contexto
La etapa 3 tiene que dejar abrir un chat nuevo en Claude Desktop con la memoria elegida. Por ahora el único modo de herencia posible es el completo ([[0003 - Cuatro modos de herencia|0003]]): los resúmenes llegan en la etapa 5 y el híbrido con el conector en la 6. Había que decidir:

- si los paquetes se guardan;
- qué se copia de cada chat;
- dónde se arman en el visor;
- cómo se entrega un paquete grande.

Pablo eligió las cuatro opciones recomendadas.

## Decisión
1. **Paquetes guardados con nombre.** Usan las tablas `packs`, `pack_items` y `launches` (migración `008_packs.sql`). Los chats van por fuente e id externo, como las etiquetas, así que sobreviven a reimportar con `--force`. Cada chat lleva su `mode`, que hoy siempre es `full`. Con cada entrega se guarda el registro de cuándo se abrió el chat, por qué canal y con cuántos tokens. Ese registro queda aunque se borre el paquete.
2. **Qué se copia de cada chat, configurable por paquete:**
   - **Diálogo** (por defecto): solo el texto.
   - **+ Herramientas:** las llamadas en una línea con `campo: valor` y recortadas a 300 caracteres, y los resultados y comandos recortados a 600.
   - **Todo:** suma los razonamientos y las herramientas enteras.

   El texto pegado va entre `<texto_pegado>` y ya no lleva las marcas invisibles. Cuando una persona escribe varios mensajes seguidos, su nombre aparece una sola vez.
3. **Cadenas de sesiones** ([[0036 - Cadenas de sesiones de Claude Code|0036]]): si el paquete tiene una sesión y otra que la continúa, la vieja no se suma, porque la nueva ya la trae copiada. El panel muestra "va dentro de …".
4. **Panel a la derecha.** "+ Paquete" en el encabezado del chat. Si no hay paquete elegido, arma uno con el nombre del chat. Con el panel abierto, cada fila de la lista y de la búsqueda tiene un botón + / ✓. En el panel:
   - los chats, para ordenarlos con ↑ ↓ y sacarlos con ×;
   - "Sumar los chats de una etiqueta" (sin ocultos ni continuadas; un oculto se puede sumar igual, a mano);
   - las opciones de contenido y destino (Claude o Claude Code);
   - el modelo y el margen del medidor;
   - una nota de lo que se quiere hacer, que va al final del texto;
   - el medidor, los botones de entrega y "Ver texto".

   El paquete elegido y si el panel está abierto se recuerdan en el navegador.
5. **Medidor:** tokens estimados (caracteres / 4; desde el 2026-10-25, un ajuste con 2,3 por defecto, ver [[decisiones/0043 - Caracteres por token configurables|0043]]) contra el límite menos el margen. El margen es del 20 % por defecto y se puede cambiar. Los límites vienen precargados (1 millón, 500 mil, 200 mil) y también se puede poner otro a mano. El color es verde hasta el 75 %, amarillo hasta el 100 % y rojo después. Además avisa si el texto entra en el link de 14.000 caracteres.
6. **Entrega** con `POST /api/packs/:id/launch`:
   - **Link:** `claude://claude.ai/new?q=…`, o `claude://code/new?q=…` para Claude Code, con el texto entero. Solo se ofrece si entra.
   - **Archivo:** guarda `Mnemo - <paquete> - AAAA-MM-DD HHMM.md` en `data/paquetes/` (o en `MNEMO_PACKS_DIR`) y abre el Explorador con el archivo marcado (`explorer /select,`). Además abre el chat nuevo con un mensaje corto: "Te adjunto…" en Desktop, o la ruta para que Claude Code lo lea solo.
   - **Copiar:** copia el texto entero al portapapeles.

## Consecuencias
- Ya se puede abrir un chat nuevo con memoria: es el criterio de "listo" de la etapa 3.
- El MCP de la etapa 6 ya tiene paquetes guardados para leer.
- La estimación de tokens es gruesa: el español y el código pueden dar más de 1 token cada 4 caracteres. El margen lo cubre; un conteo exacto necesitaría la API, que cuesta plata. *Medido el 2026-10-25: en español da unos 2,3 caracteres por token; ver [[decisiones/0043 - Caracteres por token configurables|0043]].*
- Un paquete de chats largos de Claude Code se pasa del contexto enseguida: con 5 sesiones grandes, "Todo" llega a 7 millones de tokens. Hasta los resúmenes de la etapa 5, la salida es usar "Diálogo" o elegir menos chats.
- La carpeta de los paquetes solo se cambia con una variable de entorno. Una pantalla de ajustes queda pendiente.

## Alternativas descartadas
- Selección temporal, que se vacía al abrir el chat: había que rearmarla cada vez y el MCP no tendría qué leer.
- Una pantalla aparte para armar paquetes: no se ve el chat mientras se arma.
- Descarga del navegador para el .md: se acumula en Descargas y no abre el chat solo.
- Abrir el link `claude://` desde el servidor: la línea de comandos de Windows corta en unos 32 mil caracteres, y `cmd` complica escapar `&` y `%`. Lo abre el navegador; la primera vez pide permiso.
