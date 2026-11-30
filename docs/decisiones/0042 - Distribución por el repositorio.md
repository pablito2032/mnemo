---
tags: [mnemo, decision]
numero: 0042
estado: aceptada
fecha: 2026-10-25
---

# 0042 · Distribución por el repositorio

**Estado:** aceptada · **Fecha:** 2026-10-25

## Contexto
Pablo preguntó si Mnemo podía usarlo cualquiera. Se evaluaron cuatro caminos (2026-10-25):

1. **Página pública con servidor y cuenta** (Cloudflare Workers, D1, R2, login):
   - No hay una "cuenta vinculada" posible: ninguna IA ofrece una forma oficial de leer el historial de chats (Claude, ver [[decisiones/0002 - Sincronización semiautomática|0002]]; ChatGPT y Gemini solo dan la exportación). Cada usuario tendría que subir su exportación igual.
   - Usar el plan de otro usuario por `claude -p` desde un servidor ajeno choca con los términos de Anthropic.
   - Habría que custodiar chats privados de otras personas (ley 25.326, GDPR), y eso rompe el principio de que nada sale de la PC.
   - Ganaría un conector MCP remoto, que anda en la web y en el celular.
2. **Página estática que procesa todo en el navegador** (SQLite en WebAssembly): sin datos ajenos ni costo, pero sin terminal, sin sincronización ni MCP, y con la base en el navegador.
3. **App de escritorio instalable** (la etapa 7 original, con Tauri): todo funciona y la instala cualquiera, pero es bastante más trabajo, y sin firma de código Windows muestra el aviso de SmartScreen (la firma cuesta entre ~US$10 por mes y ~US$100–400 por año).
4. **El repositorio público con una guía** para clonarlo, instalarlo y usarlo.

## Decisión
- Mnemo se distribuye como **repositorio público con una guía de instalación y uso**. Cada usuario lo clona y lo corre como hoy: `npm install`, `npm run build`, `npm start`.
- La guía se escribe en la etapa 7, cuando el resto esté terminado.
- La **app de escritorio** queda **en suspenso**: al terminar se decide si se agrega también. La página pública con servidor y la versión en el navegador quedan descartadas por ahora.

## Consecuencias
- Costo cero y poco trabajo extra: el README, la licencia, revisar el repo y probar una instalación desde cero.
- Le sirve a gente que se maneja con la terminal. Encaja con el público: quien usa Claude Code ya la usa.
- Cualquiera puede leer el código y proponer mejoras.
- Actualizar es `git pull`, `npm install` y `npm run build`. Las migraciones de la base corren solas al arrancar.
- Riesgo: `better-sqlite3` es un módulo nativo. Con una versión de Node sin binario compilado, pide herramientas de compilación. La guía tiene que pedir Node 24 y explicar qué hacer si falla.
- La terminal, el Explorador y el portapapeles son solo de Windows. En Mac y Linux hoy no hacen nada sin avisar: hay que avisarlo en la interfaz o en la guía.
- Antes de hacer público el repo hay que revisar el historial y `docs/`. Tienen datos del uso de Pablo: cantidades, nombres de proyectos, rutas como `C:\Users\<usuario>\...`.
- Hay que elegir una licencia (MIT es lo habitual) y ver si el README va también en inglés. El nombre no puede dar a entender que es de Anthropic.
- Mientras no haya app, la base sigue por defecto en `data/` dentro del repo. El cambio a `%APPDATA%\Mnemo` de [[decisiones/0014 - Base en data configurable|0014]] solo aplica si se empaqueta.
- Pasar a la app más adelante sigue siendo posible: no se pierde nada.

## Alternativas descartadas
- **Página pública con servidor:** custodiar chats ajenos, obligaciones legales y mucho trabajo (login, datos separados por usuario, cifrado), sin poder evitar que cada uno suba su exportación. Solo tendría sentido para cobrar el servicio o usarlo en varios dispositivos.
- **Versión en el navegador:** pierde la terminal, la sincronización y el conector, que son lo más útil del plan.
- **App de escritorio ahora:** no se descarta, se posterga. Se decide al terminar.

## Actualización 2026-11-27
Al llegar al final de la etapa 7, Pablo confirmó la decisión: **se publica primero la versión del navegador**, con el README, la licencia y la revisión de datos personales. La app de escritorio (Electron o Tauri) se vuelve a considerar después de publicar. No se pierde nada: se puede sumar sin cambiar la versión del navegador. Las contras que pesaron:
- Es bastante trabajo: empaquetar, guardar la base en `%APPDATA%`, el instalador y las actualizaciones.
- Electron pesa unos 150 MB, y Tauri igual tendría que llevar Node adentro, por la base.
- Sin firmar el instalador, que cuesta plata, Windows muestra un aviso de seguridad.
