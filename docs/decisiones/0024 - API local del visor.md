---
tags: [mnemo, decision]
numero: "0024"
estado: aceptada
fecha: 2026-10-23
---

# 0024 · API local del visor

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
La etapa 2 necesita un servidor que lea la base y alimente el visor ([[decisiones/0017 - Servidor Hono en la etapa 2|0017]]). Los chats son privados: el servidor no puede quedar accesible desde la red ni desde una página web cualquiera abierta en el navegador.

## Decisión
- **Hono 4 con `@hono/node-server`.** La app se arma en `src/server/app.ts` (`createApp(db)`) y se arranca aparte en `src/server/index.ts`. Así los tests prueban la API con `app.request()`, sin abrir un puerto.
- **Solo `127.0.0.1`**, en el puerto 4170 (se cambia con `MNEMO_PORT`). Además, se rechaza con 403 cualquier pedido cuyo `Host` no sea `localhost`, `127.0.0.1` o `[::1]`, para frenar el *DNS rebinding*: una página externa que apunte su dominio a 127.0.0.1 y lea la API desde el navegador.
- **El servidor muestra la dirección `http://127.0.0.1:4170`.** En Windows, `localhost` intenta primero IPv6 (`::1`), donde no se escucha, y eso suma unos 200 ms por pedido (medido con curl).
- **Las consultas de lectura van en `src/db/queries.ts`**, separadas de las escrituras de `repository.ts`.
- **Rutas iniciales:**

| Ruta | Qué devuelve |
| --- | --- |
| `GET /api/stats` | Lo mismo que `npm run stats` |
| `GET /api/conversations` | Chats del más reciente al más viejo, con `total` para paginar. Filtros: `source`, `project`, `from`, `to`, `missing`, `limit` (1 a 200, 50 por defecto) y `offset` |
| `GET /api/conversations/:id` | El chat, su metadata y `offThreadCount`, más los mensajes. Por defecto trae el hilo principal; con `thread=all` suma las ramas, y `kinds=text,thinking…` filtra por tipo |

- **Las fechas se comparan como texto en UTC.** `from` y `to` aceptan `AAAA-MM-DD` o una fecha ISO terminada en `Z`. Un `to` con solo el día incluye el día entero. La conversión desde la hora local la hace el visor.
- **Los errores de parámetros responden 400** con un mensaje en español; un chat o una ruta que no existen, 404.

## Consecuencias
- El visor ya tiene de dónde leer, y la API se prueba sin levantar nada.
- Hay que tener en cuenta un chat muy pesado: el más grande de la base pesa 17,7 MB con `thread=all` y todos los tipos, casi todo resultados de herramientas, y tarda unos 0,3 s. El visor va a pedir por defecto solo `text` y cargar el resto al abrir cada bloque. Si hace falta, se suma paginación de mensajes.
- La búsqueda de texto completo se resolvió en [[decisiones/0025 - Búsqueda de texto completo|0025]].

## Alternativas descartadas
- **Fastify o Express:** más pesados, y el plan técnico ya elegía Hono ([[03 - Plan técnico#Stack]]).
- **Escuchar en `0.0.0.0`:** expondría los chats a la red local.
- **Validar con zod:** son pocos parámetros; validarlos a mano evita una dependencia. Se puede revisar cuando haya rutas que escriban.
