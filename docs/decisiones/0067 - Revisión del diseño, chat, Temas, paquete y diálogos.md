---
tags: [mnemo, decision]
numero: "0067"
estado: aceptada
fecha: 2026-11-27
---

# 0067 · Revisión del diseño (segunda parte): encabezado del chat, Temas, panel del paquete y diálogos

**Estado:** aceptada · **Fecha:** 2026-11-27 · Sigue a la [[decisiones/0066 - Revisión del diseño, barra de arriba e inicio|0066]]

## Contexto
Se sacaron capturas con la base real (un chat de la app y uno de Claude Code), en claro, en oscuro y a 1440×900 y 1280×720. Para no tocar la base, el script bloqueaba todo pedido que no fuera GET. Para los casos con etiquetas, un resumen y un paquete con chats se usó una copia de la base en un segundo servidor (puerto 4171). Lo que apareció:
- **Encabezado del chat:** cuatro renglones de controles con estilos distintos: Etiquetas con "+ Paquete" y "Ocultar chat" (que parecían texto suelto); Resúmenes con "(no hay)" dos veces; la línea "N mensajes de diálogo y N pasos", y Pasos y Formato. A 1280×720 el diálogo empezaba recién por la mitad de la pantalla (unos 375 px de 720). La ruta del proyecto, en letra monoespaciada, empujaba los datos a dos líneas.
- **Temas:** quince tarjetas, cada una con "Aceptar" en azul lleno. En oscuro, las palabras clave se veían más fuertes que los proyectos, al revés que en claro. Entraban unas 7 por pantalla.
- **Panel del paquete:** el medidor y "Guardar .md y abrir" quedaban abajo de todo, debajo de cinco opciones; a 1280×720 no se veían sin bajar. El nombre estaba dos veces: en el selector y en un campo.
- **Diálogos:** a 1280×720, "Resumir…" no entraba en la pantalla (se cortaban el título y el botón "Resumir"). "Paquetes…" casi no oscurecía el fondo en oscuro, y el menú "Modelo ▾" medía más de 600 px.

Se le propusieron a Pablo dos o tres formas para cada parte, con vistas previas, y eligió la recomendada en todas.

## Decisión
- **Encabezado del chat** (`ConversationView.tsx`):
  - Al lado del título, "Resúmenes ▾", "+ Paquete" (o "✓ En el paquete") y "⋯" (con "Ocultar chat" o "Volver a mostrar el chat"). Son botones con borde (`chatButton` en `barStyles.ts`). Si no entran al lado del título, por ejemplo con el panel del paquete abierto, bajan a un renglón propio. Al principio iban en una barra debajo, como en la vista previa, pero no entraba en una línea ni a 1440.
  - Los datos en dos líneas: la fuente, el nombre del proyecto (la ruta completa al pasar el mouse) y la fecha; después "509 mensajes · 81 de diálogo · 428 pasos · ~247.597 tokens", con las ramas si hay.
  - Las etiquetas como fichas, sin el rótulo "Etiquetas:".
  - Pasos y Formato en un solo renglón.
  - "Resúmenes ▾" dice cuántos hay ("1 listo", "1 viejo" o "resumiendo…"). El menú muestra el estado de cada modo y "Resumir…". Al elegir un modo, el resumen se abre debajo de las etiquetas, con su nombre y una ×. Está en `SummarySection.tsx` (`useChatSummaries`, `SummaryMenu`, `SummaryPanel`).
  - El menú pasó de `TopicsScreen.tsx` a `Menu.tsx`, para usarlo en los dos lados.
  - Resultado: a 1280×720 el diálogo arranca en unos 260 px.
- **Temas:** las tarjetas siguen iguales, pero más tranquilas. "Aceptar" va con borde y se pinta de azul al pasar el mouse. Los proyectos van más fuertes que las palabras clave en los dos modos. Hay menos aire, así que entran unas 9. Si la tarjeta es angosta, los botones bajan para no cortar el nombre.
- **Panel del paquete:**
  - El medidor, las sugerencias para que entre y los botones de entregar quedan fijos al pie del panel. Las sugerencias tienen un alto máximo y su propio scroll.
  - Lo de arriba se desplaza: los chats, "Sumar los chats de una etiqueta…", las opciones, la nota y "Borrar paquete".
  - Las opciones van plegadas en "Opciones ▸", con un resumen de lo elegido ("Diálogo · Claude · Opus 5 · Sonnet 5 · 20 %"). Si quedan abiertas o cerradas se recuerda en el navegador.
  - El nombre se cambia con ✎ al lado del selector, que se vuelve un campo (Enter guarda y Esc cancela). Ya no hay un campo repetido.
  - "Como archivo" pasa a llamarse "Guardar .md y abrir", igual que cuando el paquete no entra en el link. Era un pendiente: Pablo se había confundido.
- **Diálogos:**
  - Un marco común (`Dialog.tsx`): el fondo oscurece igual en los dos modos, con un leve desenfoque. El título y los botones quedan fijos, el medio tiene scroll si no entra, y Esc cierra. Lo usan "Resumir…", "Paquetes…" (Esc primero sale de la confirmación) y "Texto del paquete".
  - En "Resumir…", cada proveedor ocupa un renglón con su estado ("no disponible", "sin configurar"). Los pros y contras se ven solo del elegido, y los de los demás al pasar el mouse. Modelo e Idioma van juntos. Ahora entra entero a 1280×720.
  - En "Modelo ▾" de Temas, "Para bajar (6)" va plegado.

## Consecuencias
- El chat se lee antes, y las acciones quedan siempre en el mismo lugar: arriba a la derecha.
- En el paquete se ve siempre si entra y cómo mandarlo, aunque haya muchos chats.
- Un diálogo nuevo se arma con `Dialog`, y un menú, con `Menu`.
- Las pruebas de interfaz cambiaron donde cambió la forma de llegar a algo: "Resúmenes ▾", "⋯ → Ocultar chat", ✎ para el nombre, "Opciones" antes de los ajustes del paquete y "Para bajar" en el menú del modelo.
- Termina la revisión del diseño. Sigue preparar la publicación de la versión del navegador ([[decisiones/0042 - Distribución por el repositorio|0042]]).

## Alternativas descartadas
- **Encabezado: barra que queda fija al bajar.** Se cambiaba la vista sin volver arriba, pero ocupaba unos 40 px todo el tiempo mientras se lee.
- **Encabezado mínimo, con un menú "Vista ▾":** era lo más compacto, pero escondía Pasos y Formato tras un clic.
- **Ruta completa del proyecto:** era más precisa, pero partía los datos en dos líneas. Queda al pasar el mouse.
- **Temas como lista compacta, un renglón por tema:** entraban los 15, pero se veía menos de cada uno sin abrirlo.
- **Temas en grilla de dos columnas:** con el panel abierto volvía a una columna.
- **Paquete con pestañas (Chats, Opciones, Entregar):** para entregar había que cambiar de pestaña.
- **Paquete solo con el medidor arriba:** los botones de entregar seguían abajo de todo.
- **Diálogos: solo el marco común, con Resumir igual que antes:** entraba con scroll, pero seguía siendo largo.
