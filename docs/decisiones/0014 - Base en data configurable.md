---
tags: [mnemo, decision]
numero: "0014"
estado: aceptada
fecha: 2026-10-23
---

# 0014 · La base vive en `data/`, con ruta configurable

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
La base SQLite contiene todos los chats. Puede vivir dentro del proyecto o en `%APPDATA%`, que es lo estándar para una app instalada.

## Decisión
Por defecto, `data/mnemo.db` dentro del proyecto. La variable `MNEMO_DATA_DIR` cambia la carpeta. `data/` está en `.gitignore`. Al empaquetar en la etapa 7, el valor por defecto pasa a `%APPDATA%\Mnemo`.

> **Actualización 2026-10-25:** mientras Mnemo se distribuya por el repositorio, la base sigue en `data/`. El cambio a `%APPDATA%\Mnemo` solo aplica si al final se agrega la app de escritorio ([[decisiones/0042 - Distribución por el repositorio|0042]]).

## Consecuencias
- Durante el desarrollo, la base está a la vista y se borra fácil para empezar de cero.
- Hay que acordarse de cambiar el valor por defecto al empaquetar (anotado en [[05 - Pendientes]]).

## Alternativas descartadas
`%APPDATA%\Mnemo` desde ya: correcto para una app instalada, pero queda escondida mientras se desarrolla.
