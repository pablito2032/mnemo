---
tags: [mnemo, tecnico]
actualizado: 2026-12-01
---

# Plan técnico

Copia local y fuente principal del plan. El documento original en Claude Docs ([enlace](https://claude.ai/artifact/3LsE4PVDkEaSPKrDPw1VDQ)) queda como referencia histórica; **los cambios se hacen acá**.

## Arquitectura

TypeScript en todas las piezas. Un servidor local importa, guarda y sirve la interfaz web; un conector MCP permite que Claude Desktop y Claude Code lean los paquetes. Ambos comparten la misma base SQLite.

```mermaid
flowchart LR
    A["Exportación de la app<br/><small>ZIP en Descargas</small>"] --> I["Importadores<br/><small>formato común</small>"]
    C["Claude Code<br/><small>sesiones JSONL locales</small>"] --> I
    D["OpenCode<br/><small>sesiones en SQLite</small>"] --> I
    I --> DB[("Base SQLite<br/><small>chats, resúmenes, etiquetas</small>")]
    R["Resumidor<br/><small>claude -p · Ollama · API</small>"] -- guarda resúmenes --> DB
    DB --> UI["Interfaz web<br/><small>buscar y armar paquetes</small>"]
    DB --> MCP["Conector MCP<br/><small>paquetes bajo demanda</small>"]
    UI -- "link o .md" --> CL["Claude Desktop / Code<br/><small>chat nuevo con memoria</small>"]
    MCP -- MCP --> CL
```

## Stack

| Pieza | Tecnología | Por qué |
| --- | --- | --- |
| Lenguaje | TypeScript sobre Node.js LTS | Un solo lenguaje para servidor, interfaz y conector |
| Servidor local | Hono + @hono/node-server | Liviano, rápido; solo en 127.0.0.1 con chequeo de Host ([[decisiones/0024 - API local del visor\|0024]]) |
| Interfaz | React 19 + Vite 8 + Tailwind 4 | Web moderna en el navegador; después se empaqueta ([[decisiones/0026 - Interfaz del visor\|0026]]) |
| Grafo de temas | d3 7 (`d3-force`, `d3-zoom`, `d3-drag`, `d3-selection`) dibujado en `<canvas>` | Física suave y zoom como el grafo de Obsidian, gratis (ISC) e incluido en la app sin CDN ([[decisiones/0063 - Grafo de temas al estilo Obsidian\|0063]], [[decisiones/0064 - Grafo de temas en la app\|0064]]) |
| Formato de mensajes | unified + remark-gfm + rehype-highlight (highlight.js) + hast-util-to-jsx-runtime | Markdown y código coloreado como componentes de React, con caché y resaltado de búsqueda sobre el árbol ([[decisiones/0030 - Formato Markdown en los mensajes\|0030]]) |
| Base de datos | SQLite (better-sqlite3) + FTS5 + sqlite-vec | Un archivo, sin instalar nada; búsqueda por texto y por significado |
| Conector | SDK oficial de MCP para TypeScript v2 (`@modelcontextprotocol/server`) + zod 4, por stdio | Soporte de primera en Claude Desktop, Claude Code y OpenCode; los tres levantan servidores locales por stdio ([[decisiones/0052 - Conector MCP por stdio\|0052]], [[decisiones/0071 - Conector en OpenCode\|0071]]) |
| Vigilancia de carpetas | `fs.watch` recursivo de Node | Detecta los cambios de Claude Code sin sumar dependencias ([[decisiones/0044 - Lectura en vivo de Claude Code\|0044]]). En Descargas, sin recursión y con una mirada por minuto ([[decisiones/0045 - Vigilancia de Descargas\|0045]]). En OpenCode, sin recursión, sobre `opencode.db`, `-wal` y `-shm`, con `MAX(time_updated)` cada 4 s como respaldo ([[decisiones/0070 - Sesiones de OpenCode\|0070]]) |
| Resúmenes | `claude -p` (plan Pro), Ollama con Gemma 4 12B, y un proveedor compatible con OpenAI (Gemini con nivel gratuito, OpenRouter, LM Studio) | Gratis; el proveedor se elige en cada tanda ([[decisiones/0047 - Diseño de los resúmenes\|0047]]) |
| Modelo local | 8 a 14B cuantizado (Qwen3, Gemma 3…), se elige probando | Entra en los 12 GB de la 3060 |
| Embeddings | Ollama con `qwen3-embedding:4b` (2,5 GB, multilingüe) y agrupamiento de Ward propio, sin dependencias | Temas automáticos sin costo, siempre iguales y con la cantidad ajustable al instante ([[decisiones/0057 - Temas automáticos con embeddings\|0057]]) |
| Distribución (etapa 7) | Repositorio público con guía; app de escritorio con Tauri en suspenso | Costo cero y poco trabajo; la app se decide al terminar ([[decisiones/0042 - Distribución por el repositorio\|0042]]) |
| Ejecución y tipos | Node 24 corre `.ts` nativo; `tsc --noEmit` (TypeScript 7) solo chequea | Nada que compilar para correr |
| Tests | Vitest | Rápido, entiende TypeScript sin configuración |
| Pruebas de interfaz | Playwright con el Edge de Windows | Sin descargar navegadores; base de demostración ([[decisiones/0029 - Pruebas de interfaz con Playwright y Edge\|0029]]) |
| Lectura de ZIP | fflate | JS puro, sin dependencias; lee la exportación sin descomprimir a disco ([[decisiones/0018 - Leer los ZIP con fflate\|0018]]) |

Detalle del porqué en [[decisiones/0001 - Stack TypeScript]] y [[decisiones/0015 - TypeScript nativo de Node y Vitest]].

## Estructura del código

Un solo paquete npm ([[decisiones/0012 - Un solo paquete|decisión 0012]]). Las carpetas se crean recién cuando se usan.

```
mnemo/
├─ src/
│  ├─ core/              tipos comunes, contrato de la API (api.ts), árbol de ramas (branches.ts), configuración, hash, tokens, limpieza de los fragmentos de búsqueda (snippet.ts, la usan el visor y el conector)
│  ├─ db/
│  │  ├─ connection.ts   abre SQLite (WAL) y corre migraciones (PRAGMA user_version)
│  │  ├─ migrations/     NNN_nombre.sql, en orden
│  │  ├─ queries.ts      lecturas para el visor
│  │  ├─ repository.ts   escrituras sin duplicados, estadísticas
│  │  ├─ settings.ts     ajustes generales (`settings`): caracteres por token con recálculo de los tokens guardados, lectura en vivo de Claude Code y de OpenCode, vigilancia de Descargas (prendida y mover o copiar), idioma de los resúmenes, último modelo de Ollama, tope por página del conector MCP y ajustes del grafo de temas
│  │  ├─ packs.ts        paquetes: lecturas, escrituras, texto armado con caché (buildPack) y registro de entregas
│  │  ├─ summaries.ts    resúmenes guardados: leer (con "quedó viejo"), guardar, editar a mano y borrar
│  │  ├─ embeddings.ts   vectores de los chats por modelo (temas)
│  │  └─ topics.ts       revisión de los temas: nombres por firma de grupo, cambios de la persona y etiquetas aceptadas como tema ([[decisiones/0058 - Pantalla de temas y su revisión|0058]])
│  ├─ importers/         un adaptador por fuente → formato común
│  │  ├─ claude-code/    locate.ts · parse.ts · index.ts
│  │  ├─ claude-app/     locate.ts (ZIP y manifest) · parse.ts · projects.ts · index.ts
│  │  └─ opencode/       locate.ts (ruta del DB) · parse.ts (sesiones, mensajes y partes) · index.ts (importación en solo lectura, salteo de archivadas y copia temporal si la base está bloqueada; [[decisiones/0070 - Sesiones de OpenCode|0070]])
│  ├─ server/            app.ts (rutas de la API, incluido el índice de pasos /api/conversations/:id/steps, ?leaf= para otra rama, PUT /api/conversations/:id/branch para fijarla, PUT …/hidden para ocultar, /api/tags y …/tags/:tagId para las etiquetas, /api/packs para los paquetes con …/text y …/launch (?files=1 suma cuántos .md siguen en la carpeta; POST /api/packs/delete y DELETE /api/packs/:id?files=1 borran uno o varios, con sus .md si se pide), /api/settings (con el tope por respuesta del conector), /api/connector y …/:cliente/connect|disconnect para registrar el conector, /api/live y /api/live/opencode, /api/exports y …/import-now para la exportación en Descargas, /api/events para los avisos en vivo, /api/summaries/providers, /api/summaries/jobs, /api/summaries/estimate y /api/summaries/openai para las tandas de resúmenes, la estimación y la configuración del proveedor compatible con OpenAI, /api/conversations/:id/summaries y …/:mode para verlos, corregirlos y borrarlos, …/:mode/translate para traducirlos, PUT /api/packs/:id/items/:id/mode para el modo de cada chat, /api/topics (con ?count=N corta sin guardar) con …/count, …/jobs, …/suggestions/:firma (renombrar, accept, merge, dismiss), …/chats/:id/remove|move, …/accepted/:tagId (candidates, chats), …/dismissed/:id, …/undo, …/models y …/vectors?model= (modelo de embeddings, [[decisiones/0061 - Modelo de embeddings elegible|0061]]), …/graph (?count=N) y …/graph/settings (GET y PUT; null los restablece) del grafo ([[decisiones/0064 - Grafo de temas en la app|0064]]), para la pantalla Temas, e interfaz armada) · index.ts (arranque en 127.0.0.1:4170)
│  ├─ sync/              claude-code-live.ts (lectura en vivo de Claude Code: vigila las sesiones y avisa qué chats importó) · opencode-live.ts (lectura en vivo de OpenCode: DB, `-wal` y `-shm`, con estado propio; [[decisiones/0070 - Sesiones de OpenCode|0070]]) · export-watch.ts, export-files.ts y downloads-dir.ts (vigilancia de Descargas: reconoce la exportación por su manifest, la mueve o la copia a data/exportaciones y la importa)
│  ├─ packs/             render.ts (texto del paquete en Markdown, sin base) · deliver.ts (link claude://, .md en data/paquetes o MNEMO_PACKS_DIR, Explorador, portapapeles y Claude Code en la terminal) · cleanup.ts (borrar paquetes y sus .md, solo los de Mnemo en la carpeta de los paquetes; [[decisiones/0056 - Avance en el panel y limpieza de paquetes|0056]])
│  ├─ summaries/         resúmenes (etapa 5): types.ts (contrato de los proveedores) · ollama.ts · claude-code.ts (`claude -p`: ejecutable, sesión, llamada y errores) · openai.ts (compatible con OpenAI) · prompts.ts (instrucciones por modo) · chunk.ts (tramos) · summarize.ts (de punta a punta, con caché por hash) · translate.ts (traducir un resumen guardado) · jobs.ts (tandas de a una, cancelables, con avisos) · providers.ts (estado de cada proveedor y armado del de una tanda)
│  ├─ mcp/               conector (etapa 6, [[decisiones/0052 - Conector MCP por stdio|0052]]): tools.ts (search_chats, get_chat, list_packs y get_pack como funciones puras sobre la base, con páginas por tokens; [[decisiones/0053 - Paquetes por el conector|0053]]) · server.ts (McpServer con las herramientas, sin transporte) · index.ts (stdio; npm run mcp)
│  ├─ connector/         index.ts: registro del conector en Claude Code (lee ~/.claude.json, escribe con claude mcp add/remove --scope user), en Claude Desktop (edita solo la clave mnemo de claude_desktop_config.json) y en OpenCode (edita solo mcp.mnemo del opencode.json global), con respaldo en data/respaldos y escritura atómica, y si el cliente arrancó antes del último cambio ([[decisiones/0055 - Botón Conector en la app|0055]], [[decisiones/0071 - Conector en OpenCode|0071]])
│  ├─ topics/            temas automáticos (etapa 7, [[decisiones/0057 - Temas automáticos con embeddings|0057]]): text.ts (qué se lee de cada chat, sin frases repetidas ni comandos) · embed.ts (/api/embed de Ollama, modelos de embeddings bajados y recomendados) · cluster.ts (árbol de Ward, corte, centros y segundo tema) · keywords.ts (TF-IDF de clase) · name.ts (nombre con Gemma) · index.ts (de punta a punta) · review.ts (el corte con los cambios de la persona aplicados: sacar, sumar, unir y descartar por firma de grupo, segundo tema y chats sugeridos para los temas aceptados; función pura) · service.ts (árbol con los vectores guardados, en una caché de dos niveles; tandas de agrupar y nombrar con avisos; acciones con su deshacer; [[decisiones/0058 - Pantalla de temas y su revisión|0058]]; también el grafo, con los vecinos en caché junto a los vectores) · graph.ts (los k vecinos más parecidos de cada chat y el parecido mínimo de arranque, [[decisiones/0064 - Grafo de temas en la app|0064]])
│  └─ cli.ts             npm run import -- claude-code|claude-app|opencode · npm run stats · npm run summarize -- <id> · npm run topics
├─ web/                  visor: React + Vite + Tailwind; tsconfig y vite.config propios. La barra de arriba es components/TopBar.tsx (con barStyles.ts), el inicio HomeScreen.tsx y el logo Logo.tsx con public/favicon.svg ([[decisiones/0066 - Revisión del diseño, barra de arriba e inicio|0066]]). En src/graph/ está el grafo de temas: engine.ts (física, dibujo en canvas, zoom y mouse, sin React) · labels.ts (nombres sin choques) · colors.ts (hasta 8 colores por firma de tema); los paneles van en components/TopicGraphView.tsx ([[decisiones/0064 - Grafo de temas en la app|0064]])
│  └─ src/               App.tsx · api.ts · route.ts · tags.ts (etiquetas compartidas) · packs.ts (paquete elegido, compartido) · live.ts (avisos en vivo y tandas de resúmenes y de temas, compartidos) · summaries.ts (nombres, pros y contras de los proveedores) · meter.ts (medidor) · fit.ts (sugerencias para que el paquete entre) · format.ts · highlight.ts · markdown.ts · steps.ts · components/ (entre ellos ResizeHandle.tsx: ancho de los paneles, recordado en localStorage; SummarySection.tsx, SummarizeDialog.tsx, OpenAiConfig.tsx y SummaryJobButton.tsx: resúmenes del chat, elección y configuración del proveedor y tanda en la cabecera; FitAdvisor.tsx: sugerencias bajo el medidor; ConnectorButton.tsx: el conector en la cabecera, con el tope por respuesta; TopicsScreen.tsx y TopicsButton.tsx: la pantalla Temas y su botón, ruta #/temas; EmbedModelMenu.tsx: el menú "Modelo ▾" de Temas)
├─ dist/web/             interfaz armada (npm run build; ignorada por git)
├─ test/                 Vitest; fixtures inventados, nunca chats reales
├─ e2e/                  Playwright: seed.ts (base de demostración) · server.ts · visor.spec.ts (puerto 4180, en paralelo) · organizar.spec.ts y paquetes.spec.ts (cambian la base: otra copia de la demo en el 4181, de a una) · resumenes.spec.ts (otra copia en el 4184; los resúmenes van a un Ollama falso que levanta server.ts, y Claude Code figura como no instalado) · vivo.spec.ts (otra copia en el 4182, con su propia carpeta de Claude Code) · descargas.spec.ts (otra copia en el 4183, con su propia carpeta de Descargas)
├─ prototipos/           prototipos de diseño (grafo de temas, logo): solo en la PC, fuera del repo público ([[decisiones/0068 - Publicación del repositorio|0068]])
├─ data/                 mnemo.db (ignorada por git; ver decisión 0014)
└─ docs/
```

**Comandos:** `npm run dev` (servidor con recarga; `npm start` sin recarga, puerto en `MNEMO_PORT`), `npm run dev:web` (interfaz en http://127.0.0.1:5173, junto con `npm run dev`), `npm run build` (arma la interfaz en `dist/web/`, que sirve `npm start`), `npm run import -- claude-code [--force] [--dir <carpeta>]`, `npm run import -- claude-app [--force] [--dir <carpeta de la exportación>]`, `npm run stats`, `npm run summarize -- <id del chat> [--mode summary|useful] [--provider ollama|claude-code] [--model <modelo>] [--ctx 32768] [--force]` (resume con Ollama o con `claude -p` y muestra el resultado), `npm test`, `npm run test:e2e` (arma la interfaz y corre Playwright; informe con `npm run test:e2e:report`), `npm run typecheck`.

## Modelo de datos

Todo vive en un único archivo SQLite local. Cada fuente se convierte a un formato común al importar: sumar otra IA es escribir un adaptador nuevo.

| Tabla | Qué guarda |
| --- | --- |
| `conversations` | Un chat: fuente, id original, título, fechas, proyecto o carpeta, tokens del hilo principal y, aparte, los del diálogo (`dialog_token_estimate`, para ordenar por proporción de diálogo; ver [[decisiones/0032 - Orden de la lista y la búsqueda\|0032]]), hash del contenido (incluye la metadata), archivo de origen (ruta, fecha y tamaño, para saltear sin leer), `metadata` JSON propio de la fuente, `continued_in` (columna generada desde `metadata.continuedIn`, con índice, para las cadenas de sesiones de Claude Code; ver [[decisiones/0036 - Cadenas de sesiones de Claude Code\|0036]]) y `missing_from_latest_export` (el chat ya no está en la última exportación; ver [[decisiones/0023 - Chats faltantes marcados\|0023]]) |
| `projects` / `project_docs` | Proyectos de claude.ai: nombre, descripción, instrucciones y documentos de conocimiento con tokens estimados. No se relacionan con los chats ([[decisiones/0020 - Proyectos en tablas propias\|0020]]) |
| `app_exports` | Exportaciones importadas: carpeta, huella de los archivos, fecha del manifest y período (`period_start`, NULL si es completa, y `period_manual`; ver [[decisiones/0060 - Período de la exportación\|0060]]). Sirve para saltear una ya leída, saber cuál es la más reciente y qué chats podía traer |
| `messages` | Cada mensaje: orden, rol, `kind` (texto, thinking, herramienta…), texto, herramienta, fecha, si está en el hilo principal, si es de un subagente, tokens, y en la app `node_id` / `parent_node_id` (el mensaje de la exportación y su padre, para recorrer las ramas; ver [[decisiones/0037 - Ramas de la app en el visor\|0037]]); índice de texto completo `messages_fts` (FTS5, sin distinguir acentos). Ver [[decisiones/0013 - Guardar todo marcado por tipo]] |
| `branch_choices` | Rama fijada como principal en un chat de la app, por fuente e id externo; la importación la vuelve a aplicar ([[decisiones/0037 - Ramas de la app en el visor\|0037]]) |
| `conversations_fts` | Índice FTS5 de los títulos de los chats, con el mismo tokenizador que `messages_fts`; se mantiene con triggers ([[decisiones/0025 - Búsqueda de texto completo\|0025]]) |
| `summaries` | Un resumen por chat (por fuente e id externo) y modo (`summary` o `useful`, "solo lo útil"): texto, proveedor, modelo, idioma, tramos, `content_hash` del chat cuando se resumió (si difiere, quedó viejo) y `edited` si se corrigió a mano ([[decisiones/0047 - Diseño de los resúmenes\|0047]]). `provider` es `manual` si se escribió a mano y `claude` si vino en la exportación; `translated_by`, el modelo con que se tradujo ([[decisiones/0069 - Resúmenes de Claude de la exportación\|0069]]) |
| `embeddings` | Un vector por chat (fuente e id externo) y modelo, en Float32 normalizado, con el hash del texto que se mandó: si cambia, se recalcula. Sirve para los temas y, más adelante, para buscar por significado ([[decisiones/0057 - Temas automáticos con embeddings\|0057]]). Se guardan los de cada modelo usado, para volver sin recalcular ([[decisiones/0061 - Modelo de embeddings elegible\|0061]]) |
| `hidden_conversations` | Chats que oculté, por fuente e id externo; no aparecen en la lista ni en la búsqueda salvo con el filtro ([[decisiones/0038 - Ocultar chats\|0038]]) |
| `topic_names` | Nombre de cada grupo sugerido por su firma (hash de sus chats), puesto por Gemma o por la persona (`edited`). El mismo grupo aparece en varias cantidades de temas y conserva el nombre ([[decisiones/0058 - Pantalla de temas y su revisión\|0058]]) |
| `topic_edits` | Cambios de la persona sobre los grupos sugeridos, por firma: `remove` y `add` (sacar y sumar un chat; vale el último), `merge` (unir con otro), `dismiss` (descartar, con los chats que tenía: no vuelve un grupo con el 80 % en común) y `reject` (no sugerir más un chat para un tema aceptado). Deshacer es borrar la fila ([[decisiones/0058 - Pantalla de temas y su revisión\|0058]]) |
| `tags` / `conversation_tags` | Etiquetas (nombre, `name_key` sin mayúsculas ni acentos, único, y `topic_at`: si es un tema aceptado, desde cuándo; sus chats salen del agrupamiento) y sus chats por fuente e id externo, con `origin`: `manual` si la puse yo o `suggested` si la sugirió la app (la lista y el chat lo reciben en `ConversationTag` y lo muestran con borde punteado; ponerla a mano la pasa a `manual`, [[decisiones/0062 - Etiquetas de Mnemo y chats de los temas aceptados\|0062]]). Son también los temas automáticos de la etapa 7 ([[decisiones/0039 - Etiquetas de los chats\|0039]]) |
| `packs` / `pack_items` | Paquetes de memoria: nombre, qué se copia de cada chat (`content`: diálogo, herramientas o todo), nota final, destino (Claude, Claude Code en la terminal con su carpeta `work_dir`, o en la nube), límite y margen del medidor; y sus chats por fuente e id externo, con orden, modo de herencia (`full`, `summary` o `useful`; el valor `hybrid` del CHECK quedó sin usar) y `on_demand`, la casilla del híbrido ([[decisiones/0054 - Modo híbrido en el paquete\|0054]]) ([[decisiones/0040 - Paquetes en modo completo\|0040]]) |
| `settings` | Ajustes generales como clave y valor: `chars_per_token` (el elegido), `tokens_estimated_with` (con cuál se calcularon los tokens guardados) ([[decisiones/0043 - Caracteres por token configurables\|0043]]), `live_claude_code` (lectura en vivo de Claude Code; prendida si no está) ([[decisiones/0044 - Lectura en vivo de Claude Code\|0044]]), `live_opencode` (lectura en vivo de OpenCode; si no está, prendida cuando existe su base) ([[decisiones/0070 - Sesiones de OpenCode\|0070]]), `export_watch` (vigilancia de Descargas; prendida si no está) y `export_action` (`move` o `copy`; mover si no está) ([[decisiones/0045 - Vigilancia de Descargas\|0045]]), `topic_count` (cuántos temas sugeridos; 20 si no está; [[decisiones/0058 - Pantalla de temas y su revisión\|0058]]) y `embed_model` (modelo de embeddings de los temas; `qwen3-embedding:4b` si no está; cambia al terminar sus vectores, [[decisiones/0061 - Modelo de embeddings elegible\|0061]]) y `graph_settings` (JSON con los ajustes del grafo y los colores por firma de tema; [[decisiones/0064 - Grafo de temas en la app\|0064]]) |
| `launches` | Cada chat nuevo abierto desde un paquete: fecha, canal (link, archivo, copia), destino, chats, caracteres, tokens y ruta del .md. Guarda el nombre del paquete y queda aunque se borre |

**Entradas:**

- App de Claude: exportación oficial en `data/exportaciones/AAAA-MM-DD/`, con un manifest y un ZIP por categoría y parte. Se lee directo de los ZIP. Detalles del formato, abajo.
- Claude Code: JSONL por sesión en `%USERPROFILE%\.claude\projects` (o `CLAUDE_CONFIG_DIR`), leídos en vivo. Detalles del formato, abajo.
- OpenCode: `opencode.db` (SQLite con WAL) en `%USERPROFILE%\.local\share\opencode\` (o `MNEMO_OPENCODE_DB`), leído a mano con `npm run import -- opencode` o en vivo con `npm start` y su interruptor. Si la base está bloqueada o le falta el `-shm`, se lee una copia temporal ([[decisiones/0070 - Sesiones de OpenCode|0070]]).

### Formato de la exportación oficial

Observado en la exportación real del 2026-10-23 (224 chats). El lector está en `src/importers/claude-app/`.

- **Partes:** `conversations-NNN.zip` (`conversations.json`), `projects-NNN.zip` (`projects/<uuid>.json`), `frames-NNN.zip` (artefactos publicados, todavía no se leen: [[decisiones/0021 - Frames para más adelante\|0021]]) y `light_metadata-NNN.zip` (datos de la cuenta, nunca se leen). Los ZIP se leen en memoria con fflate ([[decisiones/0018 - Leer los ZIP con fflate\|0018]]).
- **Mensajes:** el texto se arma desde `content[]`, porque el campo `text` trae relleno donde había herramientas. Hay un mensaje por bloque, y los adjuntos con texto extraído van como `meta` ([[decisiones/0019 - Conversión de la exportación\|0019]]).
- **Hilo principal:** el camino desde el mensaje más reciente hasta la raíz por `parent_message_uuid`; la raíz es un id fijo `00000000-0000-4000-8000-…`. Los chats anteriores a mayo de 2024 no tienen árbol y son lineales ([[decisiones/0022 - Hilo principal de la app\|0022]]). Esa es la rama automática; desde el visor se puede fijar otra, que se guarda en `branch_choices` ([[decisiones/0037 - Ramas de la app en el visor\|0037]]).
- **Metadata:** `claudeSummary` (resumen que generó Claude; al importar pasa a ser el "Resumen" del chat si no tiene uno propio, [[decisiones/0069 - Resúmenes de Claude de la exportación|0069]]), `files` (nombres de archivos subidos; los binarios no vienen), `thinkingTruncated` y `thinkingHidden`.
- **Reimportar:** una exportación ya importada y sin cambios se saltea. Los chats que faltan en la más reciente se conservan marcados ([[decisiones/0023 - Chats faltantes marcados\|0023]]), pero solo si se crearon dentro de su período. Claude deja exportar los últimos 30 o 90 días o un rango, y filtra por fecha de creación. El período se deduce del chat más viejo que trae, o se indica con `--period auto|all|AAAA-MM-DD` o desde el panel Descargas ([[decisiones/0060 - Período de la exportación\|0060]]).

### Formato de las sesiones de Claude Code

Observado en archivos reales de la versión 2.1 (179 sesiones). El lector está en `src/importers/claude-code/parse.ts`.

- Cada línea es una entrada JSON. Solo `user`, `assistant` y `system` son mensajes; el resto (`attachment`, `mode`, `file-history-*`, `api-request*`, `frame-link`…) es estado interno y se ignora. Pero ojo: las `attachment` también forman parte de la cadena `parentUuid`.
- Cada bloque de una respuesta viene en su propia línea, con el mismo `message.id`.
- **Hilo principal:** se recorre hacia atrás desde el último mensaje por `parentUuid`. Al llegar a un `compact_boundary`, se sigue desde el último mensaje anterior a ese límite: su `logicalParentUuid` no es confiable, porque a veces apunta a una entrada posterior. Después se suman las ramas hermanas que no son rewinds: bloques de la misma respuesta, resultados de herramientas en paralelo y avisos `system` (por ejemplo, `away_summary`). Lo que queda afuera son rewinds reales (15 mensajes en 34.000).
- **Título:** `agent-name` (puesto a mano) > `custom-title` > `ai-title` > primer mensaje del usuario que sirva: sin `<pasted_content>`, `<bash-input>` como `! cmd`, sin avisos `<task-notification>` ni salidas de `!`, y un comando solo si tiene argumentos ([[decisiones/0034 - Títulos de Claude Code sin etiquetas|0034]]).
- **Mensajes del usuario con etiquetas:** `<task-notification>` va como `system`, y `<bash-input>`, `<bash-stdout>` y `<bash-stderr>` como `command`. En el texto, `<pasted_content>` se cambia por las marcas `\u000e`…`\u000f` (`src/core/pasted.ts`), que el visor muestra como recuadro ([[decisiones/0035 - Etiquetas de Claude Code dentro del chat|0035]]).
- `continued-in` enlaza con la sesión que continúa a esta; se guarda en `metadata.continuedIn`. La sesión nueva copia entera a la vieja al principio, con los mismos ids de mensaje: el visor muestra solo la nueva y pliega lo copiado ([[decisiones/0036 - Cadenas de sesiones de Claude Code|0036]]).
- Las subcarpetas por sesión (`tool-results/`, salidas grandes de herramientas) todavía no se leen.

### Formato de las sesiones de OpenCode

Observado en la versión 1.19.6. El lector está en `src/importers/opencode/parse.ts`.

- **Tablas:** `session` (título, proyecto, fechas, `parent_id`, `slug`, `agent`, `model`, `cost`, `time_archived`), `message` (rol, modelo, fechas, tokens y costo) y `part` (texto, razonamiento, herramientas, archivos y pasos internos), ordenadas por `time_created` e `id`.
- **Hilo principal:** se arma con las partes de cada mensaje en orden. No hay árbol de ramas como en la app; las sesiones hijas se enlazan por `session.parent_id` y sus mensajes se guardan con `isSidechain: true`.
- **Partes:** `text` → `text`; `reasoning` → `thinking`; `tool` → `tool_use` y `tool_result`; `synthetic` e `ignored` → `meta`; `file` → `image` u `other`; `step-start`, `step-finish`, `snapshot`, `patch`, `agent` y `retry` se ignoran; lo desconocido → `other`.
- **Metadata:** `models`, `providers`, `opencodeVersion`, `slug`, `agent`, `model`, `parentId`, `cost` y `archivedAt`.
- **Reimportar:** se saltea una sesión si su `time_updated` no cambió, salvo con `--force`; las archivadas (`time_archived`) se saltean salvo con `includeArchived`.
- **Subagentes:** las sesiones con `parent_id` se guardan con `parentId` en la metadata y `isSidechain` en sus mensajes; la lista, la búsqueda, los contadores de proyecto, las etiquetas y el conector MCP las ocultan por defecto (filtro "Subagentes").

## Resúmenes

Ver [[decisiones/0047 - Diseño de los resúmenes|0047]].

- **Entrada:** el hilo principal con el diálogo y las herramientas abreviadas (el mismo armado que el contenido "tools" de los paquetes), con el título y los datos del chat arriba.
- **Una llamada o por tramos:** si el texto entra en el contexto del modelo (descontando instrucciones y respuesta, pasando de tokens a caracteres con el ajuste de caracteres por token), va de una vez. Si no, se corta en tramos sin partir mensajes; cada tramo deja notas, y las notas se juntan en el resultado. Si las notas tampoco entran, se juntan antes por grupos.
- **Caché:** un resumen se guarda con el `content_hash` del chat. Si el chat no cambió, no se regenera; si cambió, queda "viejo" y se regenera al pedirlo. Uno corregido a mano no se pisa salvo que se fuerce.
- **Ollama:** `/api/chat` sin streaming, `num_ctx` 32.768 (entra en una placa de 12 GB junto con Gemma 4 12B), temperatura 0,2 y `think: false`, porque Gemma 4 razona por defecto y gastaba en eso el tope de la respuesta. Si un modelo no admite `think`, se pide sin el campo.
- **`claude -p`** ([[decisiones/0049 - Proveedor claude -p|0049]]): `claude.exe` directo (siguiendo el `claude.cmd` de npm), con `-p --output-format json --no-session-persistence --safe-mode --tools "" --model <modelo> --system-prompt <instrucciones>`, el chat por la entrada estándar, la carpeta temporal como carpeta de trabajo y sin `ANTHROPIC_API_KEY`. Se puede usar si `claude auth status --json` muestra una sesión `claude.ai` con plan pago. 180.000 tokens por llamada, hasta 25 chats por tanda. El límite del plan, la falta de sesión o la falta del programa frenan la tanda (`ProviderError` con `fatal`).
- **Compatible con OpenAI** ([[decisiones/0050 - Proveedor compatible con OpenAI|0050]]): `/chat/completions` con `reasoning_effort: "none"` (si el servidor no lo admite, se pide sin él), clave opcional en los servidores locales, y modelos de `/models`. Servicios precargados en `OPENAI_PRESETS`. La configuración va en `settings` (`openai_*`); `GET` y `PUT /api/summaries/openai` nunca devuelven la clave. Si no es local, el diálogo avisa y pide confirmar.
- **Estimación:** `POST /api/summaries/estimate` cuenta los chats y tokens que se mandarían, sin los que ya están al día. El diálogo la muestra antes de arrancar.
- **Resúmenes de Claude** ([[decisiones/0069 - Resúmenes de Claude de la exportación|0069]]): `adoptClaudeSummaries` (en `db/summaries.ts`) guarda `metadata.claudeSummary` como "Resumen" con el proveedor `claude`, al final de `importClaudeApp` y en la migración 016. `keepsSummary` decide si una tanda saltea un resumen: el de Claude se reemplaza sin forzar. `summaries/translate.ts` traduce uno guardado en una sola llamada (`POST /api/conversations/:id/summaries/:mode/translate`, con el proveedor elegido; `translatePrompt`), y lo guarda con el idioma nuevo y `translated_by`.
- **Medido el 2026-11-17** con Gemma 4 12B en la RTX 3060: chats de Claude Code y de la app de 9.000 a 25.000 tokens de diálogo, en 2 tramos y 3 llamadas, tardan de 75 a 100 segundos.
- **En la app** ([[decisiones/0048 - Resúmenes en la interfaz y los paquetes|0048]]): las tandas corren en el servidor de a una y avisan el avance por `/api/events`. En el paquete, un chat en modo resumen o útil sin su resumen va completo, avisado. El texto de un chat resumido lleva el modo en su línea de datos y los títulos un nivel más abajo.

## Modos de herencia

Cada chat de un paquete elige su modo. Ver [[decisiones/0003 - Cuatro modos de herencia]].

| Modo | Qué hereda | A favor | En contra |
| --- | --- | --- | --- |
| Completo | La conversación tal cual | No pierde nada | Ocupa muchísimo |
| Resumen | Objetivo, recorrido, conclusiones | Compacto, conserva el hilo | Pierde detalles; requiere un modelo |
| Solo lo útil | Decisiones, código final, datos, pendientes | Lo más compacto | Pierde el razonamiento |
| Híbrido (recomendado) | Resumen + texto completo bajo demanda | Liviano y sin perder nada | Solo con el conector MCP |

El híbrido no es un modo aparte: es la casilla "+ entero" de un chat en Resumen o Solo lo útil. Al resumen se le suma una línea con el id para traer el chat entero con `get_chat`, condicional en el .md ("si tenés el conector de Mnemo…") y directa por el conector, pidiendo preguntar antes. El medidor cuenta el resumen y la línea; el chat entero se muestra aparte ([[decisiones/0054 - Modo híbrido en el paquete|0054]]).

## Medidor de contexto

Antes de abrir el chat, una barra muestra tokens estimados contra el límite del modelo elegido (verde, amarillo, rojo). Límites precargados desde la documentación oficial y editables. Margen configurable, 20% por defecto, para instrucciones de la app y respuestas. Si me paso, la app sugiere qué chats bajar de modo.

Hecho en la etapa 3 ([[decisiones/0040 - Paquetes en modo completo|0040]]):
- La estimación es de caracteres / el ajuste "caracteres por token" sobre el texto armado. Es general, 2,3 por defecto (medido con `/context` en español), y al cambiarlo se recalculan los tokens de toda la base ([[decisiones/0043 - Caracteres por token configurables|0043]]).
- El color es verde hasta el 75 % de lo disponible, amarillo hasta el 100 % y rojo después.
- Muestra también si el texto entra en el link de 14.000 caracteres.
- Sugerir qué chats bajar de modo llegó con los resúmenes (etapa 5, ver abajo).

Sugerencias para que entre ([[decisiones/0051 - Sugerencias para que el paquete entre|0051]]):
- Cada chat del paquete trae `fit`: lo que ocuparía resumido y "solo lo útil" (el resumen guardado o una estimación de 3.000 y 4.000 caracteres más el encabezado, sin pasar del chat completo) y, si el paquete no entra, completo con "Diálogo".
- `web/src/fit.ts` arma las sugerencias (pasar a "Diálogo", resumir los chats completos, y sacar chats solo si resumiendo todo no alcanza) y el plan más corto, eligiendo en cada paso lo que más ahorra. Cuenta los resúmenes que faltan como si estuvieran.
- `POST /api/packs/:id/fit` aplica `{ content?, modes?, remove? }` en una transacción.
- El medidor muestra además lo que ocupará el paquete con los resúmenes que faltan.

## Canales de entrega

Ver [[decisiones/0004 - Canales de entrega al chat nuevo]].

| Canal | Cuándo | Cómo |
| --- | --- | --- |
| Link precargado | Hasta ~14.000 caracteres | `claude://claude.ai/new?q=...` en Desktop; reviso y envío |
| Archivo .md | Contexto mediano o grande | La app genera el archivo y abre el chat; lo arrastro |
| Conector MCP | Cualquier tamaño, modo híbrido | El chat arranca con una línea; Claude trae el paquete |
| Claude Code en la terminal | Sesiones de código, con el plan | Abre Windows Terminal con `claude` en la carpeta elegida y le pide leer el .md ([[decisiones/0041 - Claude Code en la terminal|0041]]) |
| Claude Code en la nube | Si hay créditos | Mismo MCP, o `claude://code/new?q=...` con el .md adjunto |

## Sincronización

- **App de Claude:** semiautomática. Pido la exportación y bajo los archivos del mail; mientras corre el servidor, la app vigila Descargas, espera a que lleguen el manifest y todas sus partes, las mueve o las copia a `data/exportaciones/` y las importa sin duplicar. Ver [[decisiones/0002 - Sincronización semiautomática]] y [[decisiones/0045 - Vigilancia de Descargas|0045]].
- **Claude Code:** automática en tiempo real, con interruptor, mientras corre el servidor. Al arrancar se pone al día. Ver [[decisiones/0044 - Lectura en vivo de Claude Code|0044]].
- **OpenCode:** automática en tiempo real con su propio interruptor, mientras corre el servidor; `npm run import -- opencode` sigue disponible para las sesiones viejas ([[decisiones/0070 - Sesiones de OpenCode|0070]]).

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Cambia el formato de la exportación o de Claude Code | Adaptadores aislados, con pruebas sobre mi exportación real |
| Cambia el esquema de OpenCode o el DB queda bloqueado | Parser aislado en `importers/opencode/`; lectura en solo lectura; si falla, copia temporal con `db.backup()` o copia del DB y sus `-wal`/`-shm`, y reintento |
| ~~La exportación no incluye Proyectos ni memoria~~ | Verificado el 2026-10-23: los proyectos sí vienen, pero sin relación con los chats; la memoria no viene ([[02 - Investigación#App de Claude]]) |
| `claude -p` consume límites del plan Pro | Verificado el 2026-11-17: comparte la ventana de 5 horas y el tope semanal con claude.ai y Claude Code ([[02 - Investigación#Resúmenes gratis]]). Hecho el 2026-11-19: hasta 25 chats por tanda, estimación de tokens y confirmación del cupo antes de arrancar, y el límite del plan frena la tanda ([[decisiones/0049 - Proveedor claude -p\|0049]]) |
| El conteo de tokens es una estimación | Margen configurable |
| Resúmenes locales de menor calidad | Probar 2 o 3 modelos con mis chats antes de elegir |
| Con una API externa, los chats salen de la PC | Aviso visible por proveedor; local por defecto |
