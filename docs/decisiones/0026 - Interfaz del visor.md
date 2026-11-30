---
tags: [mnemo, decision]
numero: "0026"
estado: aceptada
fecha: 2026-10-23
---

# 0026 · Interfaz del visor

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
La etapa 2 necesita una interfaz para leer y buscar los chats. El stack ya estaba elegido (React + Vite + Tailwind, [[03 - Plan técnico]]). Faltaba decidir:
- Cómo se organiza dentro del paquete único ([[decisiones/0012 - Un solo paquete|0012]]).
- Cómo comparte los tipos con el servidor.
- Cómo se sirve en desarrollo y armada.
- Cómo se navega entre chats.

## Decisión
- **`web/` dentro del mismo paquete**, con su propio `tsconfig.json` (DOM, JSX, resolución de bundler) y su `vite.config.ts`. `npm run typecheck` chequea los dos.
- **Versiones:** React 19.3, Vite 8.3 y Tailwind 4.3 con su plugin de Vite. No hace falta archivo de configuración de Tailwind.
- **Contrato de la API en `src/core/api.ts`:** ahí van los tipos que devuelve el servidor y las marcas `MATCH_START` y `MATCH_END`. No depende de Node ni de SQLite, así que el visor lo importa directamente. `queries.ts` los vuelve a exportar para no cambiar nada más.
- **En desarrollo** (`npm run dev:web`), Vite corre en `http://127.0.0.1:5173` y le pasa `/api` al servidor de `npm run dev`, con recarga en vivo.
- **Armada** (`npm run build`), queda en `dist/web/`, que git ignora. `npm start` la sirve junto con la API en `http://127.0.0.1:4170`. Cualquier ruta que no sea de la API devuelve `index.html`. Si la interfaz no está armada, el servidor sirve solo la API y avisa.
- **Navegación con `#/chat/123`:** el chat abierto queda en la dirección, sobrevive a recargar y responde a Atrás. No hace falta un enrutador ni que el servidor conozca las rutas.
- **Solo el diálogo por defecto:** el chat se pide con `thread=main&kinds=text`. El más grande (11.036 mensajes) baja de 17,7 MB a 1,2 MB y tarda 40 ms.
- **Sin fuentes ni recursos externos:** se usan fuentes del sistema (Segoe UI, Cascadia Mono). La app funciona sin internet.
- **Rendimiento con chats largos:** cada mensaje usa `content-visibility: auto`, así el navegador no pinta los que están fuera de pantalla. La lista carga de a 50 y pide la página siguiente al llegar al final.

## Consecuencias
- Un solo `npm install`, y los tipos del servidor y del visor no se pueden desfasar.
- Desarrollar la interfaz necesita dos terminales (`npm run dev` y `npm run dev:web`). No se sumó una dependencia para correr las dos juntas.
- Queda pendiente mostrar el texto con formato Markdown: por ahora va como texto plano, respetando los saltos de línea.

## Alternativas descartadas
- **Un paquete aparte para `web/` (workspaces):** dos `package.json` y dos instalaciones sin ganar nada a esta escala.
- **Enrutador (React Router o TanStack Router):** para una sola vista con un id alcanza el hash.
- **Importar los tipos desde `queries.ts`:** arrastraba `better-sqlite3` y los tipos de Node al chequeo del visor.
- **Virtualizar la lista de mensajes (react-window o similar):** `content-visibility` resuelve el chat más grande sin otra dependencia. Se revisa si aparece un problema real.
