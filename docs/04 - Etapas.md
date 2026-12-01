---
tags: [mnemo, roadmap]
actualizado: 2026-11-30
---

# Etapas

Siete etapas, cada una usable por sí sola. Desde la etapa 3 ya se pueden armar chats con memoria.

| # | Etapa | Estado | Listo cuando |
| --- | --- | --- | --- |
| 0 | Preparación: plan y documentación | ✅ Hecha | Plan aprobado y documentado |
| 1 | Base e importación | ✅ Hecha | Mis chats de ambas fuentes están en la base sin duplicados |
| 2 | Visor y búsqueda | ✅ Hecha | Encuentro cualquier chat en segundos |
| 3 | Paquetes, medidor y entrega | ✅ Hecha | Abro un chat nuevo en Desktop con la memoria elegida |
| 4 | Sincronización | ✅ Hecha | No tengo que importar nada a mano |
| 5 | Resúmenes | ✅ Hecha | Un paquete de 10 chats largos entra holgado en el medidor |
| 6 | Conector MCP y modo híbrido | ✅ Hecha | Un chat nuevo recupera el detalle de uno viejo sin que pegue nada |
| 7 | Temas, pulido y publicación | En curso | Elijo memoria por tema en vez de chat por chat, y cualquiera puede clonar el repo y usarlo siguiendo la guía |

## Detalle

### 1. Base e importación
Base SQLite, importador de la exportación oficial y lector de sesiones de Claude Code. El servidor local pasó a la etapa 2 ([[decisiones/0017 - Servidor Hono en la etapa 2|decisión 0017]]).

Avance (2026-10-23):
- [x] Repo git y `.gitignore`
- [x] Estructura del proyecto ([[03 - Plan técnico#Estructura del código]])
- [x] Base SQLite con migraciones y búsqueda FTS5
- [x] Lector de Claude Code: 179 sesiones reales, sin duplicados, con reimportación incremental
- [x] Exportación oficial descargada en `data/exportaciones/2026-10-23/`
- [x] Importador de la exportación oficial: 216 chats y 15.631 mensajes, más 2 proyectos, leídos directo de los ZIP ([[decisiones/0018 - Leer los ZIP con fflate|0018]] a [[decisiones/0023 - Chats faltantes marcados|0023]])

Etapa terminada el 2026-10-23: 395 chats en total (179 de Claude Code y 216 de la app).

### 2. Visor y búsqueda
Servidor local (Hono) que sirve la API y la interfaz; lista de chats con filtros por fuente, fecha y proyecto; lectura con código resaltado; búsqueda de texto completo.

Avance (2026-10-23):
- [x] Servidor Hono en `127.0.0.1:4170` con chequeo de Host; API de estadísticas, lista con filtros y detalle de un chat ([[decisiones/0024 - API local del visor|0024]])
- [x] Búsqueda de texto completo en mensajes y títulos, un resultado por chat ([[decisiones/0025 - Búsqueda de texto completo|0025]])
- [x] Interfaz del visor en `web/` (React + Vite + Tailwind): lista paginada y lectura del diálogo, servida por el servidor ([[decisiones/0026 - Interfaz del visor|0026]])
- [x] Búsqueda en el visor, con resaltado, salto al mensaje y estado en la dirección ([[decisiones/0027 - Búsqueda en el visor|0027]])
- [x] Filtros de la lista y de la búsqueda (fuente, proyecto, fechas, faltantes), en la dirección ([[decisiones/0028 - Filtros del visor|0028]])
- [x] Pruebas de interfaz con Playwright y Edge sobre una base de demostración ([[decisiones/0029 - Pruebas de interfaz con Playwright y Edge|0029]])
- [x] Texto con formato Markdown y código coloreado, con el resaltado de búsqueda adentro y selector de formato ([[decisiones/0030 - Formato Markdown en los mensajes|0030]])
- [x] Razonamientos y herramientas en el visor: tramos plegados entre el diálogo, con selector Ocultos / Plegados / Abiertos y salto exacto desde la búsqueda ([[decisiones/0031 - Pasos plegados en el visor|0031]])
- [x] Orden de la lista y la búsqueda: última actividad, creación, tokens, mensajes, título, duración y proporción de diálogo, con sentido invertible ([[decisiones/0032 - Orden de la lista y la búsqueda|0032]])
- [x] Fragmentos de la búsqueda limpios: sin símbolos de Markdown y con el JSON de las herramientas como "campo: valor" ([[decisiones/0033 - Fragmentos de búsqueda limpios|0033]])
- [x] Títulos de Claude Code sin etiquetas, y con el comando cuando es lo único que escribió el usuario (2026-10-24, [[decisiones/0034 - Títulos de Claude Code sin etiquetas|0034]])
- [x] Dentro del chat: texto pegado en un recuadro, avisos de tareas y `!` fuera del diálogo (2026-10-24, [[decisiones/0035 - Etiquetas de Claude Code dentro del chat|0035]])
- [x] Cadenas de sesiones de Claude Code: solo la última en la lista, historia copiada plegada y filtro "Continuadas" (2026-10-24, [[decisiones/0036 - Cadenas de sesiones de Claude Code|0036]])
- [x] Ramas de la app: flechas ‹ › en cada bifurcación y rama principal fijable (2026-10-24, [[decisiones/0037 - Ramas de la app en el visor|0037]])
- [x] Ocultar chats, con filtro "Ocultos" y aviso en la búsqueda (2026-10-24, [[decisiones/0038 - Ocultar chats|0038]])
- [x] Etiquetas a mano: ponerlas desde el chat, verlas en la lista, filtrar por ellas y renombrarlas o borrarlas (2026-10-24, [[decisiones/0039 - Etiquetas de los chats|0039]])

A tener en cuenta:
- ~~Elegir otra rama como principal en un chat con ramas~~: hecho, con flechas por versión y botón para fijarla (2026-10-24, [[decisiones/0037 - Ramas de la app en el visor|0037]]).
- ~~Mostrar distinto los chats que ya no están en la última exportación~~: hecho, en gris y con la etiqueta "faltante" ([[decisiones/0023 - Chats faltantes marcados|0023]]).
- ~~Mostrar las cadenas de sesiones de Claude Code (`metadata.continuedIn`)~~: hecho, la lista muestra solo la última y la nueva pliega lo copiado (2026-10-24, [[decisiones/0036 - Cadenas de sesiones de Claude Code|0036]]).

Etapa terminada el 2026-10-24: 417 chats (201 de Claude Code y 216 de la app), con búsqueda de 47 ms sobre la base real. Las mejoras opcionales que quedaron (lista de ramas, rewinds de Claude Code, contador sin filtrar, `c++`, selección múltiple, etc.) siguen en [[05 - Pendientes]].

### 3. Paquetes, medidor y entrega
Selección de chats, conteo de tokens, modo completo, canales de link precargado y archivo .md.

Hecha el 2026-10-25: abro un chat nuevo en Desktop, o en Claude Code en la terminal, con la memoria elegida. Quedan para más adelante sugerir qué chats sacar cuando el paquete no entra (hecho en la etapa 5, [[decisiones/0051 - Sugerencias para que el paquete entre|0051]]) y unificar el nombre del botón del archivo.

Avance:
- [x] Paquetes guardados con nombre (`packs`, `pack_items`, `launches`) y su API ([[decisiones/0040 - Paquetes en modo completo|0040]])
- [x] Texto en modo completo: diálogo, más las herramientas abreviadas, o todo; sin duplicar las sesiones de una cadena
- [x] Panel del paquete a la derecha: sumar desde el chat, desde cada fila o por etiqueta; ordenar y sacar chats
- [x] Medidor de contexto con límites precargados o uno a mano, margen configurable y aviso del límite del link
- [x] Entrega por link `claude://`, por archivo .md (carpeta, Explorador y chat nuevo) o copiando; registro de cada entrega
- [x] Claude Code en la terminal como tercer destino, con carpeta elegible, y el .md copiado al portapapeles ([[decisiones/0041 - Claude Code en la terminal|0041]])
- [x] Probar la entrega con Claude Desktop y Claude Code de verdad: el link y la terminal andan; con `--add-dir` la terminal ya no muestra el aviso de permiso, y Ctrl+V pega el .md en Desktop (2026-10-25)
- [x] Ajustar la estimación de tokens: caracteres por token configurables, 2,3 por defecto, medido con `/context` ([[decisiones/0043 - Caracteres por token configurables|0043]]) (2026-10-25)

### 4. Sincronización
Vigilancia de Descargas para importar la exportación sola; lectura en vivo de Claude Code con interruptor.

- [x] Lectura en vivo de Claude Code, con interruptor y avisos a la interfaz ([[decisiones/0044 - Lectura en vivo de Claude Code|0044]])
- [x] Vigilar Descargas e importar la exportación sola, esperando a que lleguen todas sus partes ([[decisiones/0045 - Vigilancia de Descargas|0045]])
- [x] Probarla con una exportación real pedida en claude.ai (2026-11-17)

### 5. Resúmenes
Proveedores intercambiables (Claude Code, Ollama, API gratuita), modos resumen y solo lo útil, caché por hash. Diseño en [[decisiones/0047 - Diseño de los resúmenes|0047]]: el proveedor se elige en cada tanda, los resúmenes se generan al pedirlo, los chats largos van por partes y los resúmenes se pueden editar.

Hecha el 2026-11-19: los chats largos se resumen con Ollama, `claude -p` o un servicio compatible con OpenAI, y cuando el paquete no entra el panel sugiere qué resumir, pasar a "Diálogo" o sacar, y lo aplica con un clic. Falta armar de verdad un paquete de 10 chats largos resumidos para confirmar el criterio con datos reales.

Avance:
- [x] Resumidor por tramos con caché por hash, Ollama con Gemma 4 12B y `npm run summarize` ([[decisiones/0047 - Diseño de los resúmenes|0047]]) (2026-11-17)
- [x] Resúmenes en la app: tandas en el servidor, diálogo de proveedor, resúmenes editables y modo por chat en el paquete ([[decisiones/0048 - Resúmenes en la interfaz y los paquetes|0048]]) (2026-11-17)
- [x] Proveedor `claude -p` con el plan ([[decisiones/0049 - Proveedor claude -p|0049]]) (2026-11-19)
- [x] Proveedor compatible con OpenAI: Gemini, OpenRouter, LM Studio ([[decisiones/0050 - Proveedor compatible con OpenAI|0050]]) (2026-11-19)
- [x] Sugerencias para que el paquete entre, aplicables con un clic ([[decisiones/0051 - Sugerencias para que el paquete entre|0051]]) (2026-11-19)

### 6. Conector MCP y modo híbrido
Servidor MCP registrado en Claude Desktop y Claude Code; Claude trae paquetes y chats completos bajo demanda.

Hecha el 2026-11-20: Claude Code y Claude Desktop traen chats y paquetes por el conector, que se conecta desde el botón "Conector" de la app. En Desktop, un chat nuevo trajo un paquete con un chat resumido en modo híbrido y preguntó antes de traer el chat entero.

Avance:
- [x] Conector por stdio con `search_chats` (sin ocultos ni continuadas) y `get_chat` (diálogo en páginas de hasta 8.000 tokens), registrado y probado en Claude Code ([[decisiones/0052 - Conector MCP por stdio|0052]]) (2026-11-20)
- [x] Probarlo en Claude Desktop: trajo el "Paquete nuevo (2)" después de reabrirlo (2026-11-20)
- [x] Botón "Conector" en la cabecera para registrarlo y sacarlo en Code y Desktop, con respaldo del archivo de Desktop y aviso de reinicio ([[decisiones/0055 - Botón Conector en la app|0055]]) (2026-11-20)
- [x] Tope por respuesta editable en el mismo panel ([[decisiones/0055 - Botón Conector en la app|0055]]) (2026-11-20)
- [x] Traer paquetes por el conector: `list_packs` y `get_pack`, con el contenido y los modos del paquete, sin ocultos y en páginas de chats enteros; el chat que no entra va como referencia a `get_chat` ([[decisiones/0053 - Paquetes por el conector|0053]]) (2026-11-20)
- [x] Modo híbrido: casilla "+ entero" en los chats resumidos; el resumen lleva la línea para traer el chat entero con `get_chat` (condicional en el .md, directa por el conector, preguntando antes), el medidor cuenta lo que viaja y las sugerencias lo ofrecen ([[decisiones/0054 - Modo híbrido en el paquete|0054]]) (2026-11-20)
- [x] Probar el híbrido de punta a punta: un chat nuevo que recupera el detalle de uno viejo resumido (criterio de la etapa). Probado en Desktop, que preguntó antes de traer el chat entero (2026-11-20)

### 7. Temas, pulido y publicación
Agrupamiento automático por tema (entran como etiquetas sugeridas, [[decisiones/0039 - Etiquetas de los chats|0039]]), mapa de temas, revisión final del diseño, y publicación del repositorio con una guía para clonarlo, instalarlo y usarlo ([[decisiones/0042 - Distribución por el repositorio|0042]]).

Temas:
- [x] Motor de temas: vectores con `qwen3-embedding:4b`, árbol de Ward con la cantidad ajustable, palabras clave y nombres con Gemma; `npm run topics` ([[decisiones/0057 - Temas automáticos con embeddings|0057]]) (2026-11-24)
- [x] Pantalla "Temas", parte del servidor: revisión por firma de grupo, aceptar como etiqueta sugerida, unir, sacar, mover, descartar con deshacer, tandas de agrupar y nombrar, `/api/topics` ([[decisiones/0058 - Pantalla de temas y su revisión|0058]]) (2026-11-24)
- [x] Pantalla "Temas", interfaz: vista aparte con tarjetas, deslizador, aviso con "Deshacer", "Paquete ▾" y pruebas en Edge ([[decisiones/0059 - Interfaz de la pantalla Temas|0059]]) (2026-11-24)
- [x] Mostrar en la lista y en el chat las etiquetas sugeridas por Mnemo con borde punteado, y los chats de cada tema aceptado ([[decisiones/0062 - Etiquetas de Mnemo y chats de los temas aceptados|0062]]) (2026-11-26)
- [x] Modelo de embeddings elegible, con el aviso de que se recalculan los vectores ([[decisiones/0061 - Modelo de embeddings elegible|0061]]) (2026-11-26)
- [x] Diseño del mapa de temas: grafo de chats al estilo de Obsidian, aprobado con un prototipo ([[decisiones/0063 - Grafo de temas al estilo Obsidian|0063]]) (2026-11-26)
- [x] Grafo de temas en la app: pestaña "Lista / Grafo" en Temas, con elegir varios temas a la vez, ajustes guardados en la base y nombres sin choques ([[decisiones/0064 - Grafo de temas en la app|0064]]) (2026-11-26)
- [x] Probar el grafo con uso real: anda bien; se sumaron las líneas con el color de los temas ([[decisiones/0065 - Líneas del color de los temas|0065]]) (2026-11-27)
- [x] Armar un paquete por tema (criterio de la etapa): "Paquete ▾" en cada tema ([[decisiones/0059 - Interfaz de la pantalla Temas|0059]]) (2026-11-24)

Revisión final del diseño:
- [x] Primera parte: barra de arriba, inicio con resumen, ícono de la fuente en la lista, logo provisorio y selector del paquete ([[decisiones/0066 - Revisión del diseño, barra de arriba e inicio|0066]]) (2026-11-27)
- [x] Logo: la M de nodos, con nodos al pie de las patas ([[decisiones/0066 - Revisión del diseño, barra de arriba e inicio|0066]]) (2026-11-27)
- [x] Segunda parte: encabezado del chat, Temas, panel del paquete y diálogos ([[decisiones/0067 - Revisión del diseño, chat, Temas, paquete y diálogos|0067]]) (2026-11-27)

Para publicar el repo:
- [x] Guía de instalación y uso en el README, en español y en inglés, con capturas de una base de demo ([[decisiones/0068 - Publicación del repositorio|0068]]) (2026-11-27)
- [x] Licencia MIT; README también en inglés ([[decisiones/0068 - Publicación del repositorio|0068]]) (2026-11-27)
- [x] Revisar el historial de git y `docs/` por datos personales: se limpiaron rutas, proyectos y títulos, y se publica un repo nuevo sin historial ([[decisiones/0068 - Publicación del repositorio|0068]]) (2026-11-27)
- [x] Avisar que la terminal, el Explorador, el portapapeles y el registro de Descargas son solo de Windows (en el README) (2026-11-27)
- [x] Probar una instalación desde cero en una carpeta limpia: anda; el aviso de `allow-scripts` no afecta (2026-11-27)
- [x] Privacidad del mail en GitHub, privado renombrado a `mnemo-archivo` y copia limpia en `mnemo-publico` (2026-11-30)
- [x] Publicar: primer commit y push de `mnemo-publico` a `pablito2032/mnemo`, y pasar la carpeta de trabajo (pasos en la [[decisiones/0068 - Publicación del repositorio|0068]]) (2026-11-30)
- [x] Volver a registrar el conector con la ruta de `mnemo-publico` (2026-11-30)
- [ ] Después: decidir si se agrega también la app de escritorio (Tauri, con inicio junto a Windows y la base en `%APPDATA%\Mnemo`)
