---
tags: [mnemo, decision]
numero: "0029"
estado: aceptada
fecha: 2026-10-23
---

# 0029 · Pruebas de interfaz con Playwright y Edge

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
Claude Code no tenía navegador para probar el visor: la sesión anterior verificó la búsqueda con scripts contra la API, y la interfaz quedó sin ver. Al ver la pantalla aparecieron fallas que los tests unitarios no detectaban (ver la bitácora del 2026-10-23, octava parte).

## Decisión
- **Playwright** (`@playwright/test`, gratis) como dependencia de desarrollo, con el **Edge que ya trae Windows** (`channel: "msedge"`). No se baja ningún navegador aparte.
- **Base de demostración:** `e2e/seed.ts` arma 6 chats inventados y `e2e/server.ts` arranca el servidor de siempre en el puerto 4180, con la base en una carpeta temporal. Las pruebas nunca tocan los chats reales.
- **Pruebas en `e2e/`**, separadas de los tests de Vitest en `test/`. Corren con zona horaria de Buenos Aires y en español (`playwright.config.ts`).
- **Comandos:**
  - `npm run test:e2e` arma la interfaz y corre las pruebas.
  - `npm run test:e2e:report` abre el informe.
  - Las capturas y los rastros de las fallas quedan en `test-results/`, que está excluida de git.
- **Para mirar con datos reales**, Claude usa Playwright con Edge desde scripts sueltos en su carpeta temporal, contra un servidor aparte (por ejemplo, el puerto 4171). No se commitean, porque verían los chats de Pablo.

## Consecuencias
- Claude puede ver la interfaz, en claro y en oscuro, y sacar capturas.
- Lo ya hecho tiene una red: 12 pruebas cubren la lista, la lectura, la búsqueda y los filtros.
- Si Edge se actualiza y rompe algo, se puede pasar a `npx playwright install chromium` (unos 150 MB).
- Las pruebas tardan unos 30 s: no van en `npm test`, que sigue rápido.

## Alternativas descartadas
- **Claude in Chrome:** Chrome no está instalado, y la extensión sirve para mirar, no para dejar pruebas repetibles.
- **Navegador de la app de escritorio de Claude:** solo sirve si se usa desde esa app, y tampoco deja pruebas.
- **Chromium de Playwright:** suma una descarga grande cuando Edge ya está.
- **Pruebas contra la base real:** dependerían de los datos del día y expondrían chats privados en capturas y rastros.
