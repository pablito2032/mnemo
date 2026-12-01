---
tags: [mnemo, decision]
numero: "0068"
estado: aceptada
fecha: 2026-11-27
---

# 0068 · Publicación del repositorio: repo nuevo sin historial, MIT y README en dos idiomas

**Estado:** aceptada · **Fecha:** 2026-11-27 · Concreta la [[decisiones/0042 - Distribución por el repositorio|0042]]

## Contexto
Para publicar la versión del navegador, se revisaron `docs/`, `prototipos/`, `e2e/`, `test/`, el README y el historial de git en busca de datos personales:
- **Mail y nombre:** `Pablo F <correo personal>` en los 51 commits. No se puede sacar sin reescribir el historial.
- **Rutas de la PC** (con la carpeta de proyectos, la de Descargas y la del usuario): en 7 notas, 3 comentarios de código y una prueba.
- **Nombres de proyectos propios** y temas que muestran intereses personales: en 3 decisiones, 3 bitácoras, Inicio, el prompt de nombres (`src/topics/name.ts`), un comentario y `test/topics.test.ts`.
- **Títulos de chats reales:** cuatro, en bitácoras.
- **Cantidades** (chats, sesiones, mensajes) en 93 líneas, el equipo (RTX 3060, 16 GB) y el plan.
- Lo que estaba limpio: nunca se versionó una base, una exportación ni un archivo borrado. Las pruebas y la semilla de e2e usan chats inventados.

El repo `pablito2032/mnemo` ya existía, privado.

## Decisión
1. **Repo nuevo sin historial.** El público arranca con un solo commit, el estado limpio, hecho con el mail *noreply* de GitHub. El privado se renombra `mnemo-archivo` y queda como archivo con los 51 commits. El público toma el nombre `pablito2032/mnemo` y se sigue trabajando ahí.
2. **Limpieza:** se cambiaron rutas, proyectos (por nombres inventados: Kiosco, Arcade, Apuntes, Finanzas) y títulos reales, y se sacaron los temas personales de las listas de resultados. Quedan las cantidades, el equipo, el plan y el nombre de Pablo como autor. `docs/`, `CLAUDE.md` y las skills se publican: muestran cómo se pensó cada cosa y no tienen nada privado.
3. **Licencia MIT** (`LICENSE`, a nombre de "Pablo F", y `"license": "MIT"` en `package.json`).
4. **README en dos idiomas:** `README.md` en español y `README.en.md` en inglés, con enlaces cruzados arriba. La versión en inglés avisa que la interfaz por ahora está en español y que el inglés viene pronto.
5. **Capturas con una base de demo:** `e2e/showcase.ts` suma 30 chats inventados a la semilla de e2e, en cinco temas que reconoce el Ollama falso de `e2e/server.ts` (que la carga con `MNEMO_DEMO=capturas`). `npm run capturas` (`e2e/capturas.ts`) agrupa los temas, les pone nombre, arma un paquete y saca cuatro capturas con Edge en `docs/capturas/`.
6. **`hono` sube a 4.13.23** con `npm audit fix`: `npm audit` encontraba dos vulnerabilidades moderadas en ≤ 4.13.15.

## Consecuencias
- El mail y las versiones viejas de `docs/` no quedan a la vista, y no hace falta reescribir nada.
- El historial público arranca de cero. El anterior queda en el repo archivado y en la bitácora.
- Pasos de la publicación (los hace Pablo, o Claude con su permiso):
  1. En GitHub, activar "Keep my email addresses private" y "Block command line pushes that expose my email".
  2. Renombrar el repo privado a `mnemo-archivo`.
  3. En una carpeta nueva, sacar los archivos versionados con `git archive`, hacer `git init` y un commit con el mail *noreply*. Después, `gh repo create pablito2032/mnemo --public` y push.
  4. Pasar la carpeta de trabajo al repo nuevo, conservando `data/`.
- Las capturas se vuelven a sacar con un comando cuando cambie la interfaz.
- El prompt de nombres de temas tiene otro ejemplo ("Kiosco: stock y ventas"). No cambia nada más.

## Alternativas descartadas
- **Hacer público el repo actual:** quedaban el mail en los 51 commits y las versiones viejas de `docs/`, aunque se limpiaran ahora.
- **Reescribir el historial** (`git filter-repo`): Pablo pidió no hacerlo, y el repo nuevo logra lo mismo con menos riesgo.
- **Limpiar también las cantidades y el nombre:** muchos cambios que hacen perder precisión a la bitácora, para datos que no son sensibles.
- **Dejar `docs/` fuera del repo público:** obligaba a mantener dos repos, y `/retomar` y `/cerrar` dependen de esas notas.
- **Apache 2.0:** suma una cesión de patentes que acá no hace falta, y pide el archivo NOTICE. **GPL v3:** obliga a publicar los cambios, y algunos la evitan.
- **README solo en español:** Pablo prefirió los dos idiomas, porque se va a sumar la interfaz en inglés.

## Actualización 2026-11-30
- Pablo creó el repo público `pablito2032/mnemo` (vacío) y renombró el privado a `mnemo-archivo`. En la carpeta de trabajo, `origin` pasó a apuntar a `mnemo-archivo`: si no, un push habría subido los 51 commits al público.
- Pablo pidió dejar fuera lo que no hace falta para usar la app. **No se publican `CLAUDE.md`, `.claude/` (las skills `/retomar` y `/cerrar`) ni `prototipos/`.** Esto reemplaza lo que decía el punto 2 sobre `CLAUDE.md` y las skills.
  - Quedan en `.gitignore`, así siguen en la PC de quien desarrolla y se pueden usar sin subirse.
  - `prototipos/` (el grafo y el logo) queda en `mnemo-archivo` y en la PC; las referencias de las notas viejas son históricas.
- La copia limpia se arma en una carpeta nueva, `mnemo-publico`, con los archivos versionados menos los excluidos, `git init` y el mail *noreply* solo para ese repo.
- Hecho el 2026-11-30: Pablo hizo el primer commit (`0ab305e`) y el push a `pablito2032/mnemo`, y el trabajo sigue en `mnemo-publico`. `mnemo` queda como archivo.
