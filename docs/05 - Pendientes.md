---
tags: [mnemo, pendientes]
actualizado: 2026-12-10
---

# Pendientes

## Pablo

- [ ] Probar OpenCode con tus sesiones reales: reiniciar `npm start` (queda el código nuevo, que lee también el esquema 2.5), ver el interruptor "OpenCode" y la línea en la pantalla de inicio, abrir un chat con su etiqueta y, con OpenCode escribiendo, ver que entra solo ([[decisiones/0070 - Sesiones de OpenCode|0070]])
- [ ] Probar los resúmenes de Claude: `npm run build` y `npm start`, abrir un chat de la app con "Resumen · 1 listo", ver "Hecho por Claude" y, con Ollama abierto, tocar "Traducir al español" para ver la calidad ([[decisiones/0069 - Resúmenes de Claude de la exportación|0069]])
- [ ] Si todo anda, borrar el respaldo `data/respaldos/mnemo-antes-0016.db` (300 MB)

- [ ] Probar el menú "Modelo ▾" de Temas con Ollama abierto (bajar, por ejemplo, `embeddinggemma`, cambiar y volver), y aceptar un tema para ver las etiquetas punteadas en la lista ([[decisiones/0061 - Modelo de embeddings elegible|0061]])
- [ ] Probar la limpieza y el avance: `npm run build` y `npm start`. Abrir "Paquetes…" en el panel y, con un chat largo en "Resumen" sin resumir, tocar "Resumirlo…" y mirar el recuadro y las filas ("resumiendo", "en cola") ([[decisiones/0056 - Avance en el panel y limpieza de paquetes|0056]])
- [ ] Volver a pedir el paquete en Claude Code (salir y entrar antes) y ver que ya no diga que el chat grande "no vino en el paquete"
- [ ] Probar los resúmenes en la app: `npm run build` y `npm start`, resumir un chat, editarlo y ponerlo en "Resumen" en un paquete
- [ ] Probar las sugerencias del paquete: con un límite chico ("Modelo: Otro límite…") el medidor se pone rojo y aparece el recuadro "Para que entre"
- [ ] Desde la etapa 2: evaluar Claude Code en la nube ([[06 - Flujo de trabajo#Opción a evaluar: Claude Code en la nube]])
- [ ] Opcional: desinstalar LM Studio y borrar sus modelos (`%USERPROFILE%\.lmstudio\models`)
- [ ] Abrir `mnemo/docs` como bóveda en Obsidian
- [ ] Opcional: sacar una clave de Gemini (aistudio.google.com/apikey) u OpenRouter para usarlos como proveedor de resúmenes

## Claude

- [ ] OpenCode: decidir si los chats que se borran en el DB deberían desaparecer de Mnemo (hoy quedan, igual que los de Claude Code) ([[decisiones/0070 - Sesiones de OpenCode|0070]])
- [ ] OpenCode: si molesta, excluir también los subagentes de los temas y de los paquetes armados por etiqueta (hoy solo se ocultan en lista, búsqueda y MCP) ([[decisiones/0070 - Sesiones de OpenCode|0070]])
- [ ] Etapa 7: seguir usando la pantalla Temas (aceptar temas, mover dudosos, armar paquetes) y anotar lo que moleste. Pablo la probó el 2026-11-24 y anda bien. ([[decisiones/0059 - Interfaz de la pantalla Temas|0059]])
- [ ] Grafo de temas: si hace falta, sumar acciones en el panel del chat (al paquete, sacar del tema), que hoy es solo para mirar y abrir ([[decisiones/0064 - Grafo de temas en la app|0064]])
- [ ] Grafo de temas: el paquete de la interfaz quedó en 837 KB (256 KB comprimido) con d3; dividirlo en partes solo si la carga se nota lenta
- [ ] Temas: si "Unir con…" ordena mal, que el servidor mande la similitud entre los centros de los temas (hoy es aproximada en el visor)
- [ ] Temas: los tamaños de `RECOMMENDED_EMBED_MODELS` están escritos a mano; revisarlos si Ollama cambia ([[decisiones/0061 - Modelo de embeddings elegible|0061]])

- [ ] Limpieza de paquetes: el atajo de 30 días es fijo; volverlo un ajuste si hace falta. Los .md de paquetes borrados antes de la decisión 0056 no aparecen en la lista y se borran a mano ([[decisiones/0056 - Avance en el panel y limpieza de paquetes|0056]])
- [ ] Conector en OpenCode: probar en una sesión nueva pedirle un paquete por nombre (debería usar `get_pack`) y reiniciar `npm start` para ver la fila nueva en el panel ([[decisiones/0071 - Conector en OpenCode|0071]])
- [ ] Conector: sumar HTTP en `npm start` si hace falta (el servidor ya no depende del transporte)
- [ ] Conector: modo elegible en `get_chat` (con herramientas abreviadas o todo), si hace falta
- [ ] Criterio de la etapa 5: armar de verdad un paquete con 10 chats largos resumidos y ver que entre holgado (la lógica está probada, falta con datos reales)
- [ ] Sugerencias del paquete: ajustar la estimación de un resumen que falta (3.000 y 4.000 caracteres) cuando haya más resúmenes reales para comparar ([[decisiones/0051 - Sugerencias para que el paquete entre|0051]])
- [ ] Etapa 5: probar un chat muy largo (el más grande tiene 430.000 tokens) para medir cuánto tarda y si las notas por grupos andan bien

- [ ] Visor: una frase entre comillas partida por el formato (una palabra en negrita y otra no) no se resalta en el chat ([[decisiones/0030 - Formato Markdown en los mensajes|0030]]). Ver si hace falta
- [ ] Visor: que el contador muestre el total sin filtrar ("12 de 395"), si hace falta ([[decisiones/0028 - Filtros del visor|0028]])
- [ ] Búsqueda: `c++`, `c#` y parecidos buscan solo la letra (el tokenizer descarta los símbolos). Ver si conviene avisarlo o tratarlos aparte
- [ ] Visor: emparejar cada llamada a herramienta con su resultado (hoy van en el orden guardado; las llamadas en paralelo de Claude Code quedan juntas y después los resultados) ([[decisiones/0031 - Pasos plegados en el visor|0031]]). Ver si hace falta
- [ ] Más adelante: importar los `page.md` de `frames` (documentos publicados, 4 en esta cuenta). Son baratos de importar: texto chico, con `comments.json` al lado ([[decisiones/0021 - Frames para más adelante|0021]])
- [ ] Pantalla de ajustes: elegir a mano la carpeta de Descargas (hoy el registro de Windows o `MNEMO_DOWNLOADS_DIR`), si hace falta ([[decisiones/0045 - Vigilancia de Descargas|0045]])
- [ ] Vigilancia de Descargas: la opción mover/copiar se marca recién cuando el servidor la confirma (se nota un instante). Ver en el diseño final
- [ ] Lectura en vivo: probarla en el navegador con una sesión real, mirando el scroll al leer un chat que crece y los tramos abiertos que crecen (las pruebas de interfaz no lo cubren)
- [ ] Lectura en vivo: una sesión borrada del disco sigue en la base. Ver si hace falta marcarla como faltante, igual que en la app ([[decisiones/0023 - Chats faltantes marcados|0023]])
- [ ] Lectura en vivo: al refrescar con más de 200 filas cargadas, la lista se acorta a 200 (el tope de la API). Ver si hace falta
- [ ] Claude Code: decidir si se leen las salidas grandes guardadas en `<sesión>/tool-results/` (hoy el mensaje solo trae una referencia) y los subagentes (`<sesión>/subagents/`, no hay ninguno en esta PC)
- [ ] Al terminar: decidir si se agrega la app de escritorio. Si se agrega, la base pasa a `%APPDATA%\Mnemo` por defecto ([[decisiones/0014 - Base en data configurable|0014]])

- [ ] Borrar `data/mnemo-antes-0009.db` (respaldo de antes de la migración 009) cuando se confirme que todo anda
- [ ] Pantalla de ajustes: carpeta de los paquetes (hoy solo `MNEMO_PACKS_DIR`) y límites de modelos, si hace falta
- [ ] Ramas: una lista de ramas arriba, para saltar rápido en los chats con 20 ramas, si hace falta ([[decisiones/0037 - Ramas de la app en el visor|0037]])
- [ ] Ramas de Claude Code (rewinds): hoy no se pueden recorrer; son 15 mensajes en 8 sesiones ([[decisiones/0037 - Ramas de la app en el visor|0037]])
- [ ] Diseño final: las flechas ‹ › de versiones quedaron chicas al lado de "Vos" / "Claude"
- [ ] Ocultar o etiquetar varios chats a la vez (selección múltiple en la lista), si hace falta ([[decisiones/0039 - Etiquetas de los chats|0039]])
- [ ] Diseño final: color propio para cada etiqueta (hoy son grises)
- [ ] Orden: sumar "uso de herramientas" si hace falta (Pablo no lo eligió; sería otra columna como `dialog_token_estimate`, [[decisiones/0032 - Orden de la lista y la búsqueda|0032]])

## Hechos

- [x] Conector en OpenCode: tercer cliente del botón "Conector", registro global en `opencode.json` con respaldo; verificado con `opencode mcp list` (`mnemo connected`) y una búsqueda real desde una sesión; 354 pruebas en verde ([[decisiones/0071 - Conector en OpenCode|0071]]) (2026-12-18)
- [x] OpenCode como tercera fuente, fase 2: lectura en vivo con `OpencodeLive`, ajuste e interruptor propios, estado y SSE, copia temporal si la base está bloqueada, archivadas salteadas y filtro "Subagentes" oculto por defecto; 349 pruebas en verde ([[decisiones/0070 - Sesiones de OpenCode|0070]]) (2026-12-10)
- [x] OpenCode como tercera fuente, fase 1: importador que lee `opencode.db` en solo lectura, comando `import opencode`, etiqueta y filtro propios, sesiones hijas marcadas y 338 pruebas en verde ([[decisiones/0070 - Sesiones de OpenCode|0070]]) (2026-12-10)
- [x] Resúmenes de Claude de la exportación: entran al importar como "Resumen" (12 en la base, migración 016), resumir los reemplaza y se traducen con un botón ([[decisiones/0069 - Resúmenes de Claude de la exportación|0069]]) (2026-12-01)
- [x] Claude Desktop y Claude Code reiniciados: el conector corre desde `mnemo-publico` y responde (2026-12-01)
- [x] Sin exportación, `import claude-app` nombra la carpeta real (respeta `MNEMO_DATA_DIR`) (2026-11-30)
- [x] Conector vuelto a registrar con la ruta de `mnemo-publico` en Claude Code y en Claude Desktop (2026-11-30)
- [x] Etapa 7: primer commit y push de `mnemo-publico` a `pablito2032/mnemo`, con el mail *noreply* ([[decisiones/0068 - Publicación del repositorio|0068]]) (2026-11-30)
- [x] Pasar a trabajar en `mnemo-publico`: `data/`, `CLAUDE.md`, `.claude/` y `prototipos/` copiados e ignorados; la base (633 chats, 107.054 mensajes) y `npm start` andan (2026-11-30)
- [x] Revisión del diseño, segunda parte: encabezado del chat, Temas, panel del paquete (medidor fijo al pie, opciones plegadas, ✎ para el nombre) y diálogos con un marco común ([[decisiones/0067 - Revisión del diseño, chat, Temas, paquete y diálogos|0067]]) (2026-11-27)
- [x] Revisión del diseño de la interfaz terminada (decisiones 0066 y 0067) (2026-11-27)
- [x] El botón del archivo se llama siempre "Guardar .md y abrir" (antes "Como archivo" cuando el paquete entraba en el link) ([[decisiones/0067 - Revisión del diseño, chat, Temas, paquete y diálogos|0067]]) (2026-11-27)
- [x] Logo elegido: la M de nodos con nodos al pie de las patas ([[decisiones/0066 - Revisión del diseño, barra de arriba e inicio|0066]]) (2026-11-27)
- [x] Revisión del diseño, primera parte: barra de arriba, inicio, íconos de la fuente, logo provisorio y selector del paquete arreglado ([[decisiones/0066 - Revisión del diseño, barra de arriba e inicio|0066]]) (2026-11-27)
- [x] Preparada la publicación: datos personales limpios, licencia MIT, README en español y en inglés con capturas de demo, instalación desde cero probada, `hono` 4.13.23 ([[decisiones/0068 - Publicación del repositorio|0068]]) (2026-11-27)
- [x] Decidido: se publica primero la versión del navegador; la app de escritorio, después ([[decisiones/0042 - Distribución por el repositorio|0042]]) (2026-11-27)
- [x] Pablo probó el grafo de temas con sus datos: anda bien. Se sumaron las líneas con el color de los temas ([[decisiones/0065 - Líneas del color de los temas|0065]]) (2026-11-27)
- [x] Grafo de temas en la app: pestaña "Lista / Grafo", `/api/topics/graph` con vecinos en caché, varios temas con casillas y Ctrl+clic, ajustes y colores en la base (`graph_settings`), nombres sin choques, modo claro y oscuro, pruebas del servidor y en Edge ([[decisiones/0064 - Grafo de temas en la app|0064]]) (2026-11-26)
- [x] Diseño del mapa de temas: se probó un mapa 2D con UMAP (descartado) y un grafo al estilo de Obsidian (aprobado, con "Solo", suavidad, explicaciones, opacidad y líneas configurables); prototipo en `prototipos/grafo/` ([[decisiones/0063 - Grafo de temas al estilo Obsidian|0063]]) (2026-11-26)
- [x] Modelo de embeddings elegible en la pantalla Temas: instalados, recomendados y otro; cambia al terminar sus vectores; los viejos se guardan y se borran desde el menú ([[decisiones/0061 - Modelo de embeddings elegible|0061]]) (2026-11-26)
- [x] Etiquetas de Mnemo con borde punteado en la lista y el chat (clic para confirmarlas), y los chats de cada tema aceptado con × para sacarlos ([[decisiones/0062 - Etiquetas de Mnemo y chats de los temas aceptados|0062]]) (2026-11-26)
- [x] Al corregir el período desde el panel Descargas, la lista y el chat abierto se actualizan solos (aviso `sync` con los chats que cambiaron de marca) ([[decisiones/0060 - Período de la exportación|0060]]) (2026-11-26)

- [x] Período de la exportación al importarla: se deduce del chat más viejo (Claude filtra por fecha de creación) y se corrige con `--period` o desde el panel Descargas; migración 015; 8 pruebas nuevas y el e2e. En la base real, con respaldo, quedaron desmarcados los 214 faltantes ([[decisiones/0060 - Período de la exportación|0060]]) (2026-11-25)

- [x] Pablo probó la pantalla Temas con la base real: anda bien (2026-11-24)

- [x] Etapa 7: interfaz de la pantalla Temas (botón y ruta `#/temas`, deslizador con corte sin guardar, tarjetas, también: X, unir, descartar, aceptados con candidatos, sin tema, aviso con Deshacer, Paquete ▾), con 4 pruebas en Edge y probada con la base real ([[decisiones/0059 - Interfaz de la pantalla Temas|0059]]) (2026-11-24)
- [x] Etapa 7: servidor de la pantalla Temas (migración 014, revisión por firma de grupo, aceptar como etiqueta sugerida, unir, sacar, mover, descartar, deshacer, tandas de agrupar y nombrar, `/api/topics`), probado con una copia de la base real. Commit `6d73398` ([[decisiones/0058 - Pantalla de temas y su revisión|0058]]) (2026-11-24)
- [x] Diseño de la pantalla Temas: las ocho respuestas de Pablo ([[decisiones/0058 - Pantalla de temas y su revisión|0058]]) (2026-11-24)

- [x] Etapa 7: motor de temas automáticos, probado con los 586 chats (20 temas claros en ~2 minutos la primera vez) ([[decisiones/0057 - Temas automáticos con embeddings|0057]]) (2026-11-24)
- [x] `qwen3-embedding:4b` bajado en Ollama (2026-11-24)

- [x] Panel del paquete: el avance de la tanda en un recuadro y en las filas ("resumiendo", "en cola"), con "Cancelar" y confirmación; botón "Paquetes…" con la lista para borrar uno o varios (atajo para los vacíos y sin usar hace +30 días) y la casilla para borrar también sus .md ([[decisiones/0056 - Avance en el panel y limpieza de paquetes|0056]]) (2026-11-20)
- [x] El paquete 1 vacío ya no está en la base (2026-11-20)
- [x] Etapa 6 cerrada (2026-11-20)
- [x] Claude Desktop, reabierto después de conectarlo, trajo el "Paquete nuevo (2)" por el conector, y preguntó antes de traer el chat en "+ entero": quedan probados Desktop y el híbrido de punta a punta ([[decisiones/0054 - Modo híbrido en el paquete|0054]], [[decisiones/0055 - Botón Conector en la app|0055]]) (prueba de Pablo) (2026-11-20)

- [x] Conector: el panel dice "Conectado, falta reiniciar" si Claude Desktop arrancó antes del último cambio (en la primera prueba se había cerrado solo la ventana). Y la casilla "+ entero" cambia al instante, lo que arregla la prueba de interfaz que fallaba ([[decisiones/0055 - Botón Conector en la app|0055]]) (2026-11-20)
- [x] Etapa 6: botón "Conector" en la cabecera, que conecta y desconecta Claude Code (con el CLI) y Claude Desktop (solo la clave `mnemo`, con respaldo en `data/respaldos`), con aviso de reinicio y el tope por respuesta editable en el mismo panel ([[decisiones/0055 - Botón Conector en la app|0055]]) (2026-11-20)

- [x] Etapa 6: modo híbrido. Casilla "+ entero" en los chats resumidos (columna `on_demand`, migración 012). El resumen lleva la línea para traer el chat entero con `get_chat`, preguntando antes; el medidor cuenta lo que viaja y las sugerencias lo ofrecen. Probado con la base real ([[decisiones/0054 - Modo híbrido en el paquete|0054]]) (2026-11-20)

- [x] Etapa 6: paquetes por el conector con `list_packs` y `get_pack` (contenido y modos del paquete, sin ocultos, cabecera neutra, páginas de chats enteros y referencia a `get_chat` para los grandes), probado con la base real ([[decisiones/0053 - Paquetes por el conector|0053]]) (2026-11-20)
- [x] El conector cuenta los chats viejos en tercera persona, y en Claude Code trae el paquete con `list_packs` y `get_pack` (prueba de Pablo) (2026-11-20)

- [x] Etapa 6: conector MCP por stdio con `search_chats` y `get_chat`, que piden `continued=false` y `hidden=false`, registrado con `--scope user` y probado en Claude Code ([[decisiones/0052 - Conector MCP por stdio|0052]]) (2026-11-20)

- [x] Etapa 5 cerrada (2026-11-19)
- [x] Etapa 5: cuando el paquete no entra, un recuadro bajo el medidor sugiere pasar a "Diálogo", resumir los chats largos (con "Resumen" o "Solo lo útil") o sacar chats, con lo que ahorra cada cosa, aplicable con un clic o con "Aplicar lo justo" ([[decisiones/0051 - Sugerencias para que el paquete entre|0051]]) (2026-11-19)

- [x] Etapa 5: proveedor compatible con OpenAI (Gemini, OpenRouter, LM Studio u otro), configurado en el diálogo, con la clave guardada en la base y aviso y confirmación cuando los chats salen de la PC. Probado contra la API compatible de Ollama ([[decisiones/0050 - Proveedor compatible con OpenAI|0050]]) (2026-11-19)

- [x] Etapa 5: proveedor `claude -p`. Se puede usar solo con un plan pago (si no, dice por qué y cómo arreglarlo), nunca con API key y sin guardar la sesión. Hasta 25 chats por tanda, con estimación de tokens y confirmación del cupo; el límite del plan frena la tanda. Probado con un chat real usando haiku ([[decisiones/0049 - Proveedor claude -p|0049]]) (2026-11-19)

- [x] Etapa 5: resúmenes en la app. Tandas en el servidor con avance y cancelar, diálogo de proveedor, modelo e idioma, resúmenes visibles y editables en el chat, y modo por chat en el paquete con "Resumir los que faltan" ([[decisiones/0048 - Resúmenes en la interfaz y los paquetes|0048]]) (2026-11-17)
- [x] Etapa 5: resumidor sin interfaz. Tabla `summaries`, proveedor Ollama, tramos, caché por hash y `npm run summarize`. Probado con 3 chats reales usando Gemma 4 12B ([[decisiones/0047 - Diseño de los resúmenes|0047]]) (2026-11-17)

- [x] Ollama 0.40.16 instalado con winget; el servidor responde en `127.0.0.1:11434`. Todavía sin modelos. PC: RTX 3060 de 12 GB, 16 GB de RAM, 58 GB libres en C: (2026-11-17)

- [x] Verificado cómo cuenta `claude -p` en Pro: gasta los mismos límites que claude.ai y Claude Code (5 horas y semanal) ([[02 - Investigación#Resúmenes gratis]]) (2026-11-17)

- [x] Etapa 4 cerrada: la vigilancia de Descargas probada con una exportación real (las partes se marcaron al llegar y al completarse se movieron e importaron) (2026-11-17)
- [x] Paneles laterales con ancho ajustable, cabecera sin textos partidos, popover de Descargas que no se corta y resumen de pasos con partes enteras ([[decisiones/0046 - Ancho de los paneles ajustable|0046]]) (2026-11-17)

- [x] Etapa 4: vigilancia de Descargas. La exportación se importa sola cuando llegan todas sus partes; mover o copiar es un ajuste, y está el botón "Importar ahora con lo que hay". Probada con la exportación real en carpetas temporales ([[decisiones/0045 - Vigilancia de Descargas|0045]]) (2026-11-15)

- [x] Etapa 4: lectura en vivo de Claude Code, con interruptor y avisos a la interfaz ([[decisiones/0044 - Lectura en vivo de Claude Code|0044]]) (2026-10-30)
- [x] La captura de `/context` ya no está en la raíz del repo (2026-10-30)

- [x] Etapa 3 cerrada (2026-10-25)

- [x] Etapa 3: Ctrl+V pega en Desktop el .md que deja copiado "Como archivo" (prueba de Pablo) (2026-10-25)
- [x] Etapa 3: estimación de tokens comparada con `/context` (se quedaba corta 1,8 veces) y caracteres por token como ajuste general, 2,3 por defecto; base real recalculada ([[decisiones/0043 - Caracteres por token configurables|0043]]) (2026-10-25)

- [x] Decidido cómo se distribuye Mnemo: el repositorio público con una guía; la app de escritorio se decide al terminar ([[decisiones/0042 - Distribución por el repositorio|0042]]) (2026-10-25)
- [x] Confirmado por Pablo: con `--add-dir` la terminal ya no muestra el aviso. Commit `b43a133` (2026-10-25)

- [x] Etapa 3: la terminal abre Claude Code con `--add-dir <carpeta del .md>`, para que lea el paquete sin pedir permiso ([[decisiones/0041 - Claude Code en la terminal|0041]]) (2026-10-25)

- [x] Etapa 3: primera prueba de la entrega con Desktop. El link abre el chat (Desktop avisa que podría ser malicioso: es suyo); el archivo no se adjunta solo (2026-10-24)
- [x] Etapa 3: Claude Code en la terminal como tercer destino, con carpeta elegible y una recomendada, el .md copiado al portapapeles y el mensaje de la nube que pide adjuntarlo. Probado: la terminal abre bien ([[decisiones/0041 - Claude Code en la terminal|0041]]) (2026-10-24)

- [x] Etapa 2 cerrada (2026-10-24)
- [x] Etapa 3: paquetes guardados, panel, medidor y entrega por link, archivo o copia ([[decisiones/0040 - Paquetes en modo completo|0040]]) (2026-10-24)
- [x] Etapa 3: el texto pegado va entre `<texto_pegado>`, sin las marcas invisibles (2026-10-24)
- [x] Etapa 3: un paquete con las dos sesiones de una cadena suma solo la nueva (2026-10-24)
- [x] Etapa 3: un oculto entra si se suma a mano; "Sumar los chats de una etiqueta" deja afuera los ocultos y las continuadas (2026-10-24)

- [x] Ocultar chats y etiquetas a mano, con filtros en la lista y la búsqueda ([[decisiones/0038 - Ocultar chats|0038]], [[decisiones/0039 - Etiquetas de los chats|0039]]) (2026-10-24)
- [x] Al fijar una rama, la fila de la lista muestra los tokens nuevos sin recargar (2026-10-24)

- [x] Ramas de la app en el visor: flechas ‹ › por versión, rama principal fijable que sobrevive a reimportar, y búsqueda que abre la rama del resultado. Base reimportada con `--force` ([[decisiones/0037 - Ramas de la app en el visor|0037]]) (2026-10-24)
- [x] Reimportar Claude Code para que entre la cadena de mnemo (4 sesiones nuevas) (2026-10-24)
- [x] Commit de las cadenas de sesiones (`761cfae`) (2026-10-24)

- [x] Cadenas de sesiones de Claude Code: la lista muestra solo la última (filtro "Continuadas"), y la nueva pliega la historia copiada con enlaces entre las dos ([[decisiones/0036 - Cadenas de sesiones de Claude Code|0036]]) (2026-10-24)
- [x] Commit de las etiquetas dentro del chat (`944ede5`) (2026-10-24)

- [x] Dentro del chat: texto pegado en un recuadro "Texto pegado" (marcas invisibles en la base), avisos `<task-notification>` como `system` y `!` como `command`; base reimportada con `--force` ([[decisiones/0035 - Etiquetas de Claude Code dentro del chat|0035]]) (2026-10-24)
- [x] Commit de los títulos sin etiquetas (`eb22986`) (2026-10-24)
- [x] Títulos de Claude Code sin etiquetas (`<pasted_content>`, `<bash-input>`, `<task-notification>`) y con el comando cuando no hay otro texto; base reimportada con `--force` ([[decisiones/0034 - Títulos de Claude Code sin etiquetas|0034]]) (2026-10-24)
- [x] Commit de los fragmentos limpios (`bf2da7f`) (2026-10-24)

- [x] Visor: fragmentos de la búsqueda sin símbolos de Markdown y con el JSON de las herramientas como "campo: valor" ([[decisiones/0033 - Fragmentos de búsqueda limpios|0033]]) (2026-10-23)
- [x] Commit del orden y los pasos plegados (`778ce1e`), y orden probado en el navegador (2026-10-23)
- [x] Etapa 2: orden de la lista y la búsqueda por siete criterios, con sentido invertible y el dato del orden en cada fila ([[decisiones/0032 - Orden de la lista y la búsqueda|0032]]) (2026-10-23)
- [x] Visor: el chat se abre con su diálogo aunque no llegue el índice de pasos ([[decisiones/0031 - Pasos plegados en el visor|0031]]) (2026-10-23)

- [x] Etapa 2: razonamientos y herramientas en el visor, en tramos plegados con selector Ocultos / Plegados / Abiertos, salidas recortadas con "Ver todo" y salto exacto desde la búsqueda en "Todo" ([[decisiones/0031 - Pasos plegados en el visor|0031]]) (2026-10-23)
- [x] Commit del formato Markdown (`abec3cd`) y formato revisado en el navegador (2026-10-23)
- [x] Etapa 2: mensajes con formato Markdown y código coloreado, con el resaltado de búsqueda adentro, botón "Copiar" y selector de formato ([[decisiones/0030 - Formato Markdown en los mensajes|0030]]) (2026-10-23)
- [x] Commit de los filtros y Playwright (`8604ab2`) (2026-10-23)

- [x] Etapa 2: filtros del visor (fuente, proyecto, fechas, faltantes) para la lista y la búsqueda, con `GET /api/projects` ([[decisiones/0028 - Filtros del visor|0028]]) (2026-10-23)
- [x] Pruebas de interfaz con Playwright y Edge: 12 pruebas sobre una base de demostración ([[decisiones/0029 - Pruebas de interfaz con Playwright y Edge|0029]]) (2026-10-23)
- [x] Corregido: todos los resultados de búsqueda mostraban el mismo fragmento (FTS5 ignoraba `rowid` con número decimal) (2026-10-23)
- [x] Commit de la búsqueda en el visor (`f6f0b6a`) (2026-10-23)
- [x] Etapa 2: búsqueda en el visor con resaltado, "buscar en: diálogo / todo", orden, salto al mensaje y recorrido de coincidencias ([[decisiones/0027 - Búsqueda en el visor|0027]]) (2026-10-23)
- [x] Commit de la interfaz del visor (`bc8964b`) (2026-10-23)
- [x] Etapa 2: interfaz del visor en `web/`: lista paginada y lectura del diálogo, servida por `npm start` en `127.0.0.1:4170` ([[decisiones/0026 - Interfaz del visor|0026]]) (2026-10-23)
- [x] Etapa 2: los chats faltantes se ven distintos en el visor (gris y etiqueta "faltante") (2026-10-23)
- [x] Commit del servidor y la búsqueda (`8970804`) (2026-10-23)
- [x] Etapa 2: servidor Hono en `127.0.0.1:4170` con la API de lista, detalle y estadísticas ([[decisiones/0024 - API local del visor|0024]]) y búsqueda de texto completo también por título ([[decisiones/0025 - Búsqueda de texto completo|0025]]) (2026-10-23)
- [x] Commit del importador de la app (`3ff56be`) (2026-10-23)
- [x] Etapa 1 terminada: importador de la exportación oficial (`src/importers/claude-app/`), con 216 chats, 15.631 mensajes y 2 proyectos ([[decisiones/0018 - Leer los ZIP con fflate|0018]] a [[decisiones/0023 - Chats faltantes marcados|0023]]) (2026-10-23)
- [x] Corregir [[02 - Investigación]]: la exportación sí trae proyectos y viene en partes (2026-10-23)
- [x] Commit inicial y repo privado en GitHub (2026-10-23)
- [x] Reiniciar Claude Code: `/retomar` y `/cerrar` ya aparecen (2026-10-23)
- [x] Descargar la exportación oficial de Claude y guardarla en `data/exportaciones/2026-10-23/` (las exportaciones van siempre en `data/exportaciones/AAAA-MM-DD/`, excluida por git) (2026-10-23)
- [x] Instalar las skills `/retomar` y `/cerrar` en `.claude/skills/` (2026-10-23)
- [x] Etapa 1: git inicializado con `.gitignore` (dependencias, base, exportaciones) (2026-10-23)
- [x] Etapa 1: estructura del proyecto, base SQLite con FTS5 y lector de Claude Code, probados con 179 sesiones reales (2026-10-23)
- [x] Abrir Claude Code en la carpeta del proyecto y arrancar la etapa 1 (2026-10-23)
- [x] Node.js v24.18.0 y Git 2.54.0 instalados; Ollama no (2026-10-23)
- [x] Investigación de viabilidad (2026-10-23)
- [x] Plan técnico (2026-10-23)
- [x] Documentación inicial en la carpeta (2026-10-23)
- [x] Nombre provisorio: Mnemo (2026-10-23)
- [x] Pedir la exportación de datos de Claude (2026-10-23)
