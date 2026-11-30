---
tags: [mnemo, decision]
numero: "0065"
estado: aceptada
fecha: 2026-11-27
---

# 0065 · Las líneas del grafo pueden ir con el color del tema de cada punta

**Estado:** aceptada · **Fecha:** 2026-11-27

## Contexto
Pablo probó el grafo ([[decisiones/0064 - Grafo de temas en la app|0064]]) y pidió poder pintar las líneas con el color de los nodos. Cuando los nodos de dos temas quedan mezclados, con las líneas grises no se distingue si un chat se une con otro de su tema o de uno distinto.

## Decisión
- Interruptor **"Color de los temas"** en la sección "Líneas", apagado de entrada (ajuste `lineTopicColors` en `graph_settings`, guardado en la base).
- Prendido, cada punta de la línea toma el color del tema de su chat, con un degradé entre las dos. Una línea de un solo color une chats del mismo tema, y una que cambia de color une dos temas distintos.
- La punta de un chat sin color (un tema fuera de los 8 con color, o un chat sin tema) usa el color de las líneas elegido arriba, que de entrada es el gris de cada modo.
- Necesita "Color por tema" prendido. Con un chat señalado, sus líneas siguen con los colores de los temas, pero más marcadas y gruesas, en vez de pasar al color de resaltado.
- La intensidad, el grosor y la opacidad de lo apagado se aplican igual que con las líneas grises.

## Consecuencias
- Se ven de un vistazo los cruces entre temas, también dentro de una zona donde los nodos se mezclan (por ejemplo, entre los dos temas de Kiosco).
- Con todas las líneas de color, el grafo queda más cargado: por eso arranca apagado.
- Un degradé por línea en cada cuadro no se nota en el rendimiento con 1.189 líneas. Las líneas de un solo color van sin degradé.

## Alternativas descartadas
- **Toda la línea con el color de uno de los dos chats:** no muestra que la línea une dos temas.
- **Resaltar solo las líneas que cruzan temas:** muestra los cruces, pero no entre qué temas son.
- **Prendido de entrada:** el grafo de entrada quedaba más ruidoso.
