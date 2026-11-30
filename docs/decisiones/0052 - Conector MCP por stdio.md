---
tags: [mnemo, decision]
numero: 0052
estado: aceptada
fecha: 2026-11-19
---

# 0052 · Conector MCP por stdio

**Estado:** aceptada · **Fecha:** 2026-11-19

Primer paso de la etapa 6 ([[04 - Etapas#6. Conector MCP y modo híbrido]]). Respeta lo que pedían [[0036 - Cadenas de sesiones de Claude Code|0036]] (sin las sesiones continuadas) y [[0038 - Ocultar chats|0038]] (sin los ocultos).

## Contexto
Claude tiene que poder buscar y leer los chats guardados en Mnemo sin que la persona arme un paquete a mano. Es la base del modo híbrido: el paquete lleva los resúmenes y Claude trae el texto completo cuando lo necesita.

Lo que se averiguó del SDK (con context7 y npm, noviembre de 2026):
- La versión actual es la **v2.4.0**, dividida en paquetes: `@modelcontextprotocol/server` (con `/stdio`) y adaptadores como `@modelcontextprotocol/hono`. La v1 (`@modelcontextprotocol/sdk` 1.32) sigue con arreglos.
- Las herramientas se registran con `registerTool(nombre, { title, description, inputSchema, annotations }, handler)`, con esquemas de zod v4 (o cualquier Standard Schema). Si los argumentos no validan, el SDK devuelve el error sin llamar al handler.
- Por stdio no se puede escribir nada en stdout fuera del protocolo; los avisos van por stderr.
- **Claude Desktop** solo levanta servidores locales por stdio (`claude_desktop_config.json`). Sus "conectores" remotos pasan por la nube de Anthropic y no llegan a `127.0.0.1`.
- **Claude Code** acepta stdio y HTTP. Avisa cuando una respuesta pasa los 10.000 tokens y por defecto la corta en 25.000 (`MAX_MCP_OUTPUT_TOKENS`).

## Decisión
Pablo eligió las opciones recomendadas en las cuatro preguntas:

1. **Transporte:** stdio, en un proceso aparte (`node src/mcp/index.ts`, o `npm run mcp`). Claude lo arranca cuando lo necesita, anda sin `npm start` abierto y lee la misma base, que está en WAL, así que pueden andar los dos a la vez. Las herramientas son funciones puras sobre la base (`src/mcp/tools.ts`) y el servidor (`src/mcp/server.ts`) no sabe del transporte: sumar HTTP después es poco trabajo.
2. **Registro:** por comandos por ahora; más adelante en la etapa, un botón "Conectar" en la app.
   - Claude Code, en todos los proyectos: `claude mcp add --scope user mnemo -- node C:/ruta/a/mnemo/src/mcp/index.ts`
   - Claude Desktop, en `%APPDATA%\Claude\claude_desktop_config.json`:
     ```json
     { "mcpServers": { "mnemo": { "command": "node", "args": ["C:\\PABLO\\Proyectos\\mnemo\\src\\mcp\\index.ts"] } } }
     ```
3. **Qué devuelven:** texto compacto en Markdown, sin `structuredContent`: algunos clientes le pasan al modelo las dos versiones y se gastan casi el doble de tokens.
   - `search_chats(query, scope = dialog | all, limit, offset)`: busca como el visor por relevancia, en el hilo principal, con `continued=false` y `hidden=false`. Da una línea por chat (id, título, fuente, carpeta, fechas, tokens de diálogo, coincidencias) y debajo el fragmento limpio, con las coincidencias en negrita (las palabras seguidas, en una sola negrita).
   - `get_chat(id, from = 1)`: cabecera (título, fuente, carpeta, fechas, id, cantidad de mensajes y tokens) y el diálogo de la rama principal, armado con el mismo código que los paquetes en modo "Diálogo" (`renderMessages`).
   - Las dos llevan `readOnlyHint` y `openWorldHint: false`. El servidor manda unas instrucciones cortas de cómo usarlas, entre ellas que hable de esas sesiones en tercera persona: en la primera prueba, Claude contó lo de un chat viejo como si lo hubiera hecho él ("lo instalé yo").
4. **Límites:** la búsqueda devuelve 10 chats por defecto y 25 como máximo. `get_chat` devuelve hasta **8.000 tokens por llamada** (ajuste `mcp_page_tokens`, de 1.000 a 20.000, con los mismos caracteres por token que el resto de la app, [[0043 - Caracteres por token configurables|0043]]). Corta entre mensajes, y la cabecera y el aviso final cuentan para el tope. Si falta, avisa "Faltan N mensajes (~T tokens): pedí get_chat con id=X y from=Y". Un mensaje que solo no entra va recortado, con aviso. `from` es el número de mensaje del diálogo, desde 1.

Además, sin pregunta aparte:
- Un chat **oculto** no sale ni pidiéndolo por id: lo que se ocultó no sale de la app.
- Una sesión **continuada** no aparece en la búsqueda, pero se puede traer por id; la cabecera dice en qué sesión sigue.
- La limpieza de los fragmentos ([[0033 - Fragmentos de búsqueda limpios|0033]]) pasó de `web/src/snippet.ts` a `src/core/snippet.ts`, para que la usen el visor y el conector.

Dependencias nuevas: `@modelcontextprotocol/server` 2.4 y `zod` 4, las dos gratis y con licencia MIT.

## Consecuencias
- Claude Code y Desktop pueden buscar y leer los chats sin la app abierta.
- Ningún dato sale de la PC por el conector: va de la base al cliente local por stdio. Lo que el cliente haga después con el texto (mandarlo al modelo) es lo mismo que pegar un paquete.
- Cada proceso de Claude abre su propia conexión a la base. Al abrir corre las migraciones y la puesta al día de tokens, igual que `npm start`; con WAL y la espera de 5 segundos de better-sqlite3 no chocan.
- Queda para después: el botón "Conectar", el tope editable desde la interfaz, HTTP si hace falta, traer paquetes y el modo híbrido.

## Alternativas descartadas
- **HTTP dentro de `npm start`:** solo anda con la app abierta, y Desktop necesitaría un puente (`mcp-remote` con npx).
- **Los dos transportes desde el principio:** el doble de pruebas en un paso que tenía que ser chico.
- **`.mcp.json` en el repo:** solo estaría disponible dentro de la carpeta de mnemo.
- **Texto + `structuredContent`:** casi el doble de tokens sin que Claude lo necesite.
- **Modo elegible en `get_chat` (diálogo, herramientas, todo):** Claude podría pedir "todo" sin necesidad; se puede sumar si hace falta.
- **Corte sin páginas (principio y final del chat)** o **tope que elige Claude:** pierde el medio del chat o deja que llene el contexto.
- **SDK v1:** sigue con arreglos, pero la v2 es la actual y acepta Standard Schema.
