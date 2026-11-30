---
tags: [mnemo, decision]
numero: 0046
estado: aceptada
fecha: 2026-11-17
---

# 0046 · Ancho de los paneles ajustable

**Estado:** aceptada · **Fecha:** 2026-11-17

## Contexto
La lista de chats y el panel del paquete tenían un ancho fijo de 384 px (`w-96`). Con los botones nuevos de la cabecera ("En vivo", "Descargas", "Paquete"), los textos se partían: "539 chats" en dos renglones, "En vivo" cortado, el nombre del paquete recortado sin forma de leerlo entero. Pablo pidió que no quede texto partido y que el ancho se pueda ajustar a mano.

## Decisión
- Los dos paneles laterales tienen un borde que se arrastra (`web/src/components/ResizeHandle.tsx`). Doble clic vuelve a 384 px. Con el teclado, el borde toma foco: las flechas cambian el ancho de a 16 px, con Shift de a 64 px, y Home lo vuelve al original.
- El ancho va de 280 a 720 px y nunca pasa del 45 % de la ventana, para que el chat siempre tenga lugar.
- Se recuerda en el navegador (`localStorage`, claves `mnemo.ancho.lista` y `mnemo.ancho.paquete`), no en la base: es una comodidad de quien mira, no un dato. Si el almacenamiento no está (ventana privada), dura hasta recargar.
- Ningún texto de la cabecera se parte. Los botones llevan `whitespace-nowrap` y, si no entran, pasan enteros a otro renglón. El total de chats va en su propio renglón, debajo del orden. El selector de paquete muestra el nombre completo al pasar el mouse.
- El resumen de cada tramo de pasos ("3 razonamientos · 2 textos agregados") se parte entre partes, nunca en el medio de una (`runLabelParts` en `web/src/steps.ts`).

## Consecuencias
- Cada uno ajusta la lista a su pantalla y el ajuste sobrevive a recargar.
- El ancho no viaja entre navegadores ni se respalda con la base. No hace falta: se rehace en un segundo.
- El popover de "Descargas" ahora se abre hacia la derecha del botón, para no cortarse contra el borde de la página.

## Alternativas descartadas
- **Guardarlo en `settings` de la base:** sería un ida y vuelta al servidor en cada arrastre, por algo que no es un dato de los chats.
- **Ancho fijo más grande:** le quita lugar al chat en pantallas chicas y no resuelve los nombres largos.
- **Achicar o abreviar los textos de los botones:** se lee peor y vuelve a romperse con el próximo botón.
