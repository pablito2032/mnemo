---
tags: [mnemo, decision]
numero: "0059"
estado: aceptada
fecha: 2026-11-24
---

# 0059 · Interfaz de la pantalla Temas

**Estado:** aceptada · **Fecha:** 2026-11-24

Sigue a [[0058 - Pantalla de temas y su revisión|0058]], que fijó qué hace la pantalla y armó el servidor. Esta nota registra los detalles de la interfaz. Pablo aprobó el boceto tal cual ("me parece bien así").

## Contexto
La 0058 dejó la API (`/api/topics`) sin pantalla. Faltaba decidir cómo se ve, cómo se navega entre Temas y un chat, cómo responde el deslizador sin trabarse y cómo se ordena "Unir con…" cuando la API no trae la similitud entre temas.

## Decisión

### Navegación
- **Botón "Temas"** en la cabecera, antes de "En vivo". Abre la pantalla y, si ya está abierta, la cierra. Mientras corre una tanda muestra un punto que titila.
- **Ruta propia:** `#/temas`. Un chat abierto desde ahí es `#/chat/12?desde=temas` y lleva "← Temas" arriba del título. Atrás del navegador también vuelve. Si se elige otro chat en la lista, sigue con "← Temas".
- Al volver, la pantalla queda como estaba: la última vista, las tarjetas desplegadas, el filtro "solo dudosos" y el scroll (en memoria, no en `localStorage`).

### Barra
- "Agrupar" (tanda `group`) y, si hay temas con nombre provisorio, "Nombrar N provisorios" (tanda `names`).
- Una línea con los chats agrupados, los temas, los aceptados y los pendientes de agrupar.
- **Deslizador de 5 a 60** (o hasta `maxCount`). Mientras se arrastra, pide `GET /api/topics?count=N`, que **corta sin guardar** (ruta nueva), con 80 ms de espera y cancelando el pedido anterior. Al soltarlo (mouse, teclado o al salir del control) guarda con `PUT /api/topics/count`, y Gemma nombra los grupos nuevos. Con la base real, cada corte tarda unos 40 ms con la caché caliente.
- Un recuadro con el avance de la tanda (vectores o nombres, "N de M" y una barra), con "Cancelar". Al terminar dice el resultado ("Listo: 35 vectores nuevos y 20 temas nombrados") o por qué se frenó, y se cierra con ×.

### Tarjetas
- Arrancan **plegadas**. La cabecera muestra el nombre (en cursiva gris y con "(provisorio)" si son las palabras clave), ✎ para renombrar (Enter guarda, Esc cancela), la cantidad de chats, los proyectos con su cuenta y las palabras clave. Si es un tema unido, dice "Une N grupos".
- A la derecha: "Aceptar" (con el nombre que se ve), "Paquete ▾" y "⋯".
- Adentro van los chats del más típico al menos, **8 a la vista** y "… N más". Cada uno lleva una **barrita de ajuste de 5 tramos, relativa al tema** (el más típico la llena; el coseno aparece al pasar el mouse), el proyecto, "sumado" si lo puso la persona, la ficha **"también: X ▾"** (mover a X o dejar en los dos) y ×.
- **"Solo dudosos (N chats)"** despliega solo los temas con chats entre dos temas, y dentro de ellos solo esos chats.
- **"Unir con…"** ordena los demás temas por una similitud aproximada con lo que ya trae la vista: 3 puntos por cada chat dudoso entre los dos, 2 por palabra clave en común y 1 por proyecto en común. Tiene un buscador. Queda el nombre del elegido, como dice la 0058.

### Aceptados y el resto
- Los aceptados llevan el nombre, "N chats (M de Mnemo)", "Ver en la lista" (filtra la lista por la etiqueta), "Paquete ▾" y "⋯" → "Dejar de usar como tema". Debajo van los chats "Para sumar", con "+ Sumar" y × (no sugerir más).
- **Descartados**, **Sin tema** (con "Poner en…", un selector de temas) y **Sin contenido** van plegados al final, con la cantidad.

### Aviso y paquete
- **Aviso abajo al centro, 8 segundos**, que se frena con el mouse encima. Uno por vez: una acción nueva reemplaza al anterior. Trae el mensaje del servidor, "Deshacer" (manda el `undo` tal cual) y ×. Los errores salen en rojo y recargan la vista.
- **"Paquete ▾":** "Nuevo paquete con este tema" (con su nombre) y "Sumar a «paquete abierto»", y abre el panel. En un tema sugerido manda los ids de los chats de ahora y avisa "Todavía no está aceptado: van los N chats de ahora". En uno aceptado usa la etiqueta (`addTag`), que trae todos sus chats.
- Después de cada acción se vuelven a pedir las etiquetas, para que los filtros vean las creadas al aceptar.
- Durante una tanda llegan varios avisos seguidos y cada uno recarga la vista. Solo vale la respuesta del último pedido, y una acción invalida las recargas en camino. Así no vuelve un nombre viejo.

## Consecuencias
- Todo lo de la 0058 se puede hacer desde la pantalla, salvo **sacar un chat de un tema aceptado**: la vista no trae los chats de los aceptados. Por ahora se hace quitando la etiqueta en el chat (queda en [[05 - Pendientes]]).
- El deslizador corta al instante sin guardar y sin nombrar: los nombres de los grupos nuevos aparecen al soltarlo.
- La similitud de "Unir con…" es aproximada; si queda corta, el servidor puede mandar la similitud entre centros.
- Pruebas de interfaz en `e2e/temas.spec.ts` (puerto 4185). El Ollama falso de `e2e/server.ts` ahora da vectores por palabras de la demo (`/api/embed`, con 700 ms de demora para alcanzar a cancelar) y nombres "Tema <título>".

## Alternativas descartadas
- **Guardar la cantidad a cada paso del deslizador:** dispara una tanda de nombres por paso.
- **Cortar en el navegador:** habría que mandarle los vectores y el árbol; el servidor ya corta en ~40 ms.
- **Barrita de ajuste con el coseno absoluto:** en la base real el 80 % queda entre 0,82 y 0,95 (mediana 0,91), y todas las barras se verían iguales.
- **Tarjetas desplegadas de entrada:** con 20 temas y 600 chats la pantalla queda larguísima.
