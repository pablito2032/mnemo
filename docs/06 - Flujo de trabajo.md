---
tags: [mnemo, proceso]
actualizado: 2026-10-23
---

# Flujo de trabajo con Claude Code

La regla de fondo: **la memoria del proyecto vive en `docs/` y en git, no en la conversación.** Por eso se puede hacer `/clear` seguido sin perder nada, y cada sesión arranca liviana.

## El ciclo

```mermaid
flowchart LR
    A["/retomar"] --> B["Trabajar en UNA tarea"]
    B --> C{"¿Terminó la tarea?"}
    C -- sí --> D["/cerrar"]
    D --> G["git commit<br/><small>lo hace Pablo</small>"]
    G --> E["/clear"]
    E --> A
    C -- "no, pero el contexto está pesado" --> F["/compact"]
    F --> B
```

1. **Abrir o después de `/clear` → `/retomar`.** Lee solo el estado (Inicio, Pendientes, última bitácora, etapa en curso) y propone el próximo paso.
2. **Trabajar en una sola tarea.** Una tarea = una pieza chica de una etapa (por ejemplo, "lector de sesiones de Claude Code"), no una etapa entera.
3. **Al terminarla → `/cerrar`.** Actualiza bitácora, decisiones, pendientes y etapas, deja los cambios con `git add`, muestra `git status` y propone el mensaje de commit.
4. **Commit a mano.** Claude propone el mensaje en una sola línea y Pablo ejecuta `git commit -m "..."` (o usa uno propio). Claude nunca hace commit, push ni crea repos remotos sin que se lo pidan.
5. **`/clear`.** Contexto vacío; vuelta al paso 1.

## Cuándo usar cada comando

| Comando | Cuándo | Qué hace |
| --- | --- | --- |
| `/retomar` | Al abrir Claude Code o después de `/clear` | Skill del proyecto: lee el estado y propone el siguiente paso |
| `/cerrar` | Al terminar una tarea, o antes de cortar por el día | Skill del proyecto: documenta todo, deja los cambios en stage y propone el mensaje de commit |
| `/clear` | Siempre después de `/cerrar`, o al cambiar de tema | Vacía la conversación (el `CLAUDE.md` se vuelve a cargar solo) |
| `/compact` | A mitad de una tarea, si el contexto se llenó y hay que seguir | Resume la conversación y libera espacio |
| `/context` | Cuando dudes si conviene limpiar | Muestra cuánto contexto está ocupado |
| Shift+Tab (modo plan) | Antes de una pieza grande o una decisión de diseño | Claude propone el plan sin tocar archivos; aprobás y recién ahí ejecuta |
| `/model` | Al elegir modelo | Sonnet gasta menos y alcanza para la mayoría; el modelo más potente para diseño difícil o bugs rebeldes |
| `/resume` | Si cerraste sin querer en medio de una tarea | Retoma una conversación anterior |

## Señales de que toca `/cerrar` + `/clear`

- Terminó la tarea y pasa la prueba.
- Vas a cambiar de tema o de etapa.
- `/context` marca más de la mitad ocupada.
- Claude empieza a repetir cosas, olvidar decisiones o confundir archivos.

## Para gastar menos

- Tareas chicas y `/clear` entre tareas: el costo de cada mensaje crece con todo lo que hay en la conversación.
- Nombrar archivos por ruta en vez de pegarlos.
- No pedirle que lea la exportación entera: la procesa el importador.
- Pegar solo la parte relevante de un error, no la salida completa.

## Opción a evaluar: Claude Code en la nube

> Consulta abierta, no es una decisión. Se evalúa recién desde la etapa 2.

Las sesiones en la nube ([claude.ai/code](https://claude.ai/code)) trabajan sobre un **repo privado de GitHub** y corren en **Linux**, no en esta PC.

**Límites**
- No acceden a las sesiones de `%USERPROFILE%\.claude\projects`, a la exportación ni a la base (`data/` no está en el repo).
- No pueden probar nada propio de Windows: links `claude://`, el conector en Claude Desktop ni la compilación de `better-sqlite3`.

**Para qué servirían**

Para tareas que se validan con tests y fixtures inventados:
- Interfaz del visor.
- Medidor de tokens.
- Armado de paquetes.
- Consultas a la base.

**Cuándo:** recién desde la etapa 2. La etapa 1 depende de los datos reales de esta PC.
