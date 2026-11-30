---
tags: [mnemo, decision]
numero: "0016"
estado: aceptada
fecha: 2026-10-23
---

# 0016 · Los commits los hace Pablo

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
La skill `/cerrar` cerraba cada sesión haciendo commit. Pablo prefiere revisar y firmar él cada commit.

## Decisión
- Claude nunca ejecuta `git commit`. Al cerrar, deja los cambios con `git add`, muestra `git status` y propone el mensaje en español, en una sola línea (para `git commit -m "..."`), sin `Co-Authored-By` ni ninguna mención a Claude.
- Claude no hace `git push` ni crea repos remotos sin que Pablo lo pida.

La regla está en `CLAUDE.md` y en el paso 6 de `.claude/skills/cerrar/SKILL.md`.

## Consecuencias
- Pablo controla la historia del repo y cada commit pasa por su revisión.
- Cada cierre necesita un paso manual (`git commit`) antes de `/clear`. Si se olvida, los cambios quedan en stage y no se pierden.

## Alternativas descartadas
Que Claude haga el commit al cerrar, como estaba previsto en [[decisiones/0011 - Desarrollo en Claude Code|0011]] y en la primera versión de `/cerrar`.
