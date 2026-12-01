---
tags: [mnemo, indice]
actualizado: 2026-12-01
---

# Bitácora

Una nota por sesión de trabajo en `bitacora/`, con fecha como nombre. Cada una registra qué se hizo, qué se decidió y qué quedó pendiente. Las más nuevas arriba.

| Fecha | Sesión | Etapa |
| --- | --- | --- |
| [[bitacora/2026-12-01\|2026-12-01]] | Conector probado tras reiniciar Desktop y Claude Code: todos los procesos son de `mnemo-publico` y `search_chats` responde | 7 |
| [[bitacora/2026-11-30\|2026-11-30]] | Copia limpia para el repo público: `origin` de la carpeta vieja apunta a `mnemo-archivo`; sin `CLAUDE.md`, skills ni prototipos (en `.gitignore`); `mnemo-publico` con `git init`, mail *noreply* y todo en stage. Después: primer commit y push hechos, paso a trabajar en `mnemo-publico` (base con 633 chats, `npm start` anda); conector vuelto a registrar con la ruta nueva en Claude Code y Desktop; `import claude-app` nombra la carpeta real de exportaciones | 7 |
| [[bitacora/2026-11-27\|2026-11-27]] | Líneas del grafo con el color del tema de cada punta; se publica primero la versión del navegador; revisión del diseño completa: barra de arriba, inicio, logo (0066), y encabezado del chat, Temas, panel del paquete con pie fijo y diálogos con marco común (0067); preparar la publicación (0068): limpieza de datos personales, repo nuevo sin historial, licencia MIT, README en español y en inglés con capturas de una base de demo (`npm run capturas`), instalación desde cero probada y `hono` actualizado | 7 |
| [[bitacora/2026-11-26\|2026-11-26]] | La lista se actualiza sola al corregir el período; etiquetas de Mnemo con borde punteado (clic para confirmarlas); chats de los temas aceptados con × para sacarlos; modelo de embeddings elegible en la pantalla Temas (cambia al terminar sus vectores); diseño del grafo de temas con un prototipo; el grafo en la app como pestaña "Lista / Grafo", con varios temas a la vez, ajustes guardados y nombres sin choques | 7 |
| [[bitacora/2026-11-25\|2026-11-25]] | Período de la exportación: Claude filtra por fecha de creación; se deduce del chat más viejo y se corrige a mano (`--period`, panel Descargas); migración 015; desmarcados los 214 faltantes de la base real | 7 |
| [[bitacora/2026-11-24\|2026-11-24]] | Interfaz de la pantalla Temas (tarjetas, deslizador, deshacer, paquete; 4 pruebas en Edge; probada con la base real). Antes, pantalla Temas: diseño (8 preguntas) y servidor (migración 014, revisión por firma, aceptar, unir, sacar, descartar, deshacer, `/api/topics`). Antes, motor de temas automáticos: `qwen3-embedding:4b` en Ollama, texto de cada chat sin frases repetidas, árbol de Ward con la cantidad ajustable, palabras clave y nombres con Gemma; probado con los 586 chats (`npm run topics`) | 7 |
| [[bitacora/2026-11-20\|2026-11-20]] | Conector MCP por stdio con `search_chats` y `get_chat` (páginas de hasta 8.000 tokens), registrado y probado en Claude Code; después, `list_packs` y `get_pack` para traer paquetes; el modo híbrido (casilla "+ entero": resumen y referencia a `get_chat`); y el botón "Conector" en la cabecera (Code y Desktop, con respaldo) con el tope por respuesta editable; prueba en Claude Desktop y del híbrido de punta a punta, y cierre de la etapa 6; después, el avance de los resúmenes en el panel del paquete y la lista "Paquetes…" para limpiarlos | 6 |
| [[bitacora/2026-11-19\|2026-11-19]] | Proveedores `claude -p` (sin sesión guardada ni API key, con tope por tanda y confirmación del cupo) y compatible con OpenAI (Gemini, OpenRouter, LM Studio, con aviso cuando los chats salen de la PC); sugerencias para que el paquete entre y cierre de la etapa 5 | 5 |
| [[bitacora/2026-11-17\|2026-11-17]] | Prueba real de Descargas, paneles con ancho ajustable y cierre de la etapa 4; `claude -p` verificado, Ollama con Gemma 4, diseño de los resúmenes, resumidor y resúmenes en la app | 4 y 5 |
| [[bitacora/2026-11-15\|2026-11-15]] | Vigilancia de Descargas: la exportación de Claude se importa sola cuando llegan todas sus partes | 4 |
| [[bitacora/2026-10-30\|2026-10-30]] | Lectura en vivo de Claude Code: vigilante, avisos a la interfaz e interruptor | 4 |
| [[bitacora/2026-10-25\|2026-10-25]] | Permiso de lectura en la terminal (`--add-dir`); repaso de lo que falta; cómo se distribuye Mnemo; pruebas de la entrega y caracteres por token configurables; cierre de la etapa 3 | 3 y 4 |
| [[bitacora/2026-10-24\|2026-10-24]] | Títulos de Claude Code sin etiquetas; etiquetas dentro del chat; cadenas de sesiones; ramas de la app; ocultar chats y etiquetas; cierre de la etapa 2 y paquetes de la etapa 3; Claude Code en la terminal | 2 y 3 |
| [[bitacora/2026-10-23\|2026-10-23]] | Idea, investigación, plan, lector de Claude Code, importador de la app, servidor, búsqueda, interfaz del visor, búsqueda en el visor, Playwright, filtros, formato Markdown, pasos plegados, orden de la lista y fragmentos limpios | 0-2 |
