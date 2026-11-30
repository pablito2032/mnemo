---
tags: [mnemo, decision]
numero: "0028"
estado: aceptada
fecha: 2026-10-23
---

# 0028 · Filtros del visor

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
La API ya filtraba por fuente, proyecto, fechas y faltantes ([[decisiones/0024 - API local del visor|0024]]), pero el visor no lo ofrecía. Había que decidir:
- Dónde se guardan los filtros.
- Si valen solo para la lista o también para la búsqueda.
- Cómo se muestran sin llenar la columna izquierda.
- Cómo se manejan las fechas, si la base guarda UTC y Pablo piensa en días de Argentina.
- Qué hacer con el proyecto en los chats de la app.

## Decisión
- **En la dirección, como la búsqueda** ([[decisiones/0027 - Búsqueda en el visor|0027]]): `#/?source=code&project=C%3A%5C...&from=2026-10-01&to=2026-10-23&missing=hide`. Los valores por defecto no se escriben, y lo inválido se descarta en silencio (`web/src/route.ts`).
  - La fuente va corta en la dirección (`code`, `app`); a la API va con el nombre completo.
- **Los mismos filtros para la lista y para la búsqueda.** Se ven siempre que estén activos, se busque o no.
- **Panel plegable:** el botón "Filtros" al lado del cuadro de búsqueda muestra cuántos hay activos y abre el panel (`web/src/components/FilterPanel.tsx`). Con el panel cerrado, los filtros activos quedan como etiquetas que se quitan con un clic, más "Quitar todos".
- **Fuente:** Todas / Claude Code / App.
- **Proyecto:** desplegable con las carpetas de Claude Code y su cantidad de chats, la usada más recientemente primero. Lo arma una ruta nueva, `GET /api/projects`.
  - Se desactiva con "App", y elegir "App" lo suelta: la exportación no dice a qué proyecto pertenece cada chat de la app.
- **Fechas:** dos campos de día (desde y hasta, inclusive) y tres atajos: 7 días, 30 días y este año. Comparan contra la última actualización del chat.
  - La dirección guarda días locales. Al pedir a la API, el visor los pasa a un rango en UTC: desde la medianoche local hasta el último milisegundo del día (`filterParams` en `web/src/api.ts`). Así, un chat de las 23:30 UTC del 3/10 cae en el 3/10, que es cuando se habló en Argentina (20:30).
- **Faltantes:** Mostrar (por defecto) / Ocultar / Solo ([[decisiones/0023 - Chats faltantes marcados|0023]]).
- El contador dice "N chats filtrados" cuando hay filtros. Sin resultados, se ofrece "Quitar filtros".

## Consecuencias
- Una búsqueda con filtros se puede guardar o compartir como enlace y sobrevive a recargar.
- El desplegable de proyectos se pide una vez por carga del visor; un proyecto nuevo aparece al recargar después de importar.
- Los chats de la app no se pueden filtrar por proyecto. Si una exportación futura trae esa relación, el filtro se puede extender sin cambiar la dirección.
- El contador no muestra el total sin filtrar ("12 de 395"); se puede sumar si hace falta.

## Alternativas descartadas
- **Filtros solo en la lista:** obligaba a buscar y después filtrar a ojo.
- **Panel siempre abierto:** ocupa media columna en una pantalla chica, para algo que se usa de vez en cuando.
- **Fechas en UTC tal cual:** un chat de la noche aparecía en el día siguiente.
- **Mandar la fecha con zona (`-03:00`):** la API solo acepta fechas en UTC terminadas en Z, que se comparan como texto contra lo guardado ([[decisiones/0024 - API local del visor|0024]]).
