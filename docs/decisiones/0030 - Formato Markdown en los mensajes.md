---
tags: [mnemo, decision]
numero: "0030"
estado: aceptada
fecha: 2026-10-23
---

# 0030 · Formato Markdown en los mensajes

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
El visor mostraba los mensajes como texto plano, y las respuestas de Claude están escritas en Markdown: títulos, listas, tablas y bloques de código. El resaltado de lo buscado ([[decisiones/0027 - Búsqueda en el visor|0027]]) trabajaba sobre ese texto plano, con `<mark data-match>` para recorrer las coincidencias con F3. Había que sumar el formato sin romper esto.

Pablo eligió entre las opciones planteadas (las recomendadas en los tres casos):
- **Markdown:** el ecosistema de react-markdown (unified, remark y rehype), no markdown-it ni marked con HTML suelto.
- **Código:** highlight.js mediante rehype-highlight (lowlight), no Shiki ni Prism.
- **Alcance:** las respuestas de Claude con formato, lo de Pablo tal cual lo escribió, y un selector para cambiarlo.

## Decisión
- **De texto a árbol HTML (hast)** con `unified` + `remark-parse` + `remark-gfm` + `remark-rehype` + `rehype-highlight`, en `web/src/markdown.ts`, y de árbol a React con `hast-util-to-jsx-runtime` (`web/src/components/MessageMarkdown.tsx`). Son las mismas piezas que usa `react-markdown` por dentro, pero sueltas:
  - **Caché del árbol por texto** (`parseMarkdown`, hasta 5.000 mensajes). La búsqueda del costado cambia la dirección mientras se escribe, y el chat abierto se vuelve a pintar con la búsqueda nueva. Con `react-markdown`, en el chat más grande (1.295 mensajes) cada cambio volvía a interpretar todo el Markdown. Con el caché, cambiar la búsqueda tarda unos 100 ms (60 ms sin formato).
  - **Saneado propio**, copiado de `react-markdown`: el HTML que venga en el texto se convierte en texto visible (se ve, no se interpreta), y los enlaces con protocolos que no sean `http`, `https` o `mailto` (o direcciones relativas) se anulan (`safeUrl`).
- **Resaltado de lo buscado sobre el árbol:** `withMarks` envuelve las coincidencias de cada texto en `<mark data-match>`, después del coloreado de código, así que también marca adentro de los bloques. No modifica el árbol guardado: copia solo las ramas que cambian. La barra de coincidencias, F3 y el salto al mensaje siguen igual.
- **Código:** los ~35 lenguajes comunes de highlight.js. Si el bloque no declara lenguaje, se adivina. `text`, `txt`, `plaintext`, `plain` y `output` quedan sin color. Cada bloque tiene una barra con el lenguaje y un botón "Copiar". Los colores son propios (paleta de GitHub, claro y oscuro) en `web/src/styles.css`, sin la hoja de estilos de highlight.js.
- **Selector "Formato"** en la cabecera del chat:
  - **Claude** (por defecto): las respuestas de Claude con formato y lo de Pablo tal cual lo escribió.
  - **Todo:** todos los mensajes con formato.
  - **Texto plano:** todo sin interpretar.
  Se recuerda en el navegador (`localStorage`, clave `mnemo.format`). Si el navegador no deja guardarlo, vuelve a "Claude" al recargar.
- **Imágenes como enlace** (`[imagen: texto]`): mostrarlas haría que el visor pida cosas a internet por su cuenta.
- **Enlaces** en pestaña nueva, con `rel="noreferrer noopener"`.

## Consecuencias
- Las respuestas se leen como en claude.ai, con tablas, listas de tareas y código coloreado.
- Abrir el chat más grande pasó de 0,3 s a 0,95 s. Los mensajes fuera de pantalla no se pintan (`content-visibility`), pero sí se interpretan.
- El paquete de la interfaz pesa 570 kB (178 kB comprimido). Como se sirve desde la misma PC, se subió el límite del aviso de Vite (`chunkSizeWarningLimit`).
- Una frase entre comillas partida entre dos nodos (una palabra en negrita y otra no, o dos piezas de código de distinto color) no se resalta en el chat, aunque la búsqueda la encuentre. Tampoco lo que solo está en la dirección de un enlace.
- Seis dependencias nuevas (`unified`, `remark-parse`, `remark-gfm`, `remark-rehype`, `rehype-highlight` y `hast-util-to-jsx-runtime`, más `@types/hast` para desarrollo), todas del mismo ecosistema y gratis.

## Alternativas descartadas
- **`react-markdown` tal cual:** fue lo primero que se armó. Sin caché, cada cambio de búsqueda con el chat grande abierto trababa la pantalla 1,5 s. No permite guardar el árbol intermedio.
- **markdown-it o marked con HTML suelto:** más rápidos, pero obligan a sanear el HTML y a resaltar recorriendo el DOM, fuera del control de React.
- **Shiki:** colores idénticos a VS Code, pero varios MB, asíncrono y más lento en chats largos.
- **Prism:** casi sin mantenimiento y no adivina el lenguaje.
- **Todo con formato sin selector:** lo que Pablo pega (logs, rutas con `*` o `_`) saldría deformado, y no habría forma de ver el original.
