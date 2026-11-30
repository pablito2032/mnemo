---
tags: [mnemo, decision]
numero: 0047
estado: aceptada
fecha: 2026-11-17
---

# 0047 · Diseño de los resúmenes

**Estado:** aceptada · **Fecha:** 2026-11-17

Precisa [[0005 - Resúmenes gratis y elegibles|0005]] para la etapa 5.

## Contexto
La etapa 5 suma los modos "resumen" y "solo lo útil" ([[0003 - Cuatro modos de herencia|0003]]). La base tiene 551 chats y unos 3,7 millones de tokens de diálogo, con chats de hasta 430.000 tokens. Lo verificado antes de decidir ([[02 - Investigación#Resúmenes gratis]]):
- `claude -p` gasta el mismo cupo del plan Pro que claude.ai y Claude Code (ventana de 5 horas y tope semanal), y sin plan pago no anda.
- Ollama 0.40.16 ya está instalado; la PC tiene una RTX 3060 de 12 GB.

## Decisión
1. **Tres proveedores, sin uno por defecto:** cada tanda de resúmenes pregunta con cuál, mostrando los pros y contras.
   - **Ollama**, local y gratis. Modelo inicial: Gemma 4 12B (~8 GB, multilingüe, contexto largo). El modelo se elige en la app.
   - **`claude -p`**: la mejor calidad. Al elegirlo se avisa que requiere un plan pago y que gasta el cupo de los chats. Si falla por falta de plan, la app lo explica y ofrece Ollama. Lleva un tope por tanda.
   - **Compatible con OpenAI** (URL, modelo y clave): sirve para Gemini, OpenRouter o un servidor local como LM Studio. Si la URL no es local, los chats salen de la PC y la app lo avisa antes de mandar nada. En el nivel gratuito de Gemini, Google puede usar lo enviado para entrenar.
2. **Al pedirlo:** un chat se resume cuando pasa a modo resumen en un paquete o con "Resumir", y hay un botón para resumir una tanda elegida. Nada corre solo en segundo plano.
3. **Chats largos por partes:** si no entra en el contexto del modelo, se corta en tramos, se resume cada uno y después se resumen los resúmenes.
4. **"Solo lo útil" con secciones fijas:** decisiones, código o comandos finales, datos y hechos, pendientes. Una sección vacía no aparece.
5. **Editables:** un resumen corregido a mano queda marcado y no se regenera solo. Si el chat cambia (otro hash), se avisa que quedó viejo.
6. **Idioma:** un ajuste general, en español por defecto. El código y los nombres técnicos quedan como están.

## Consecuencias
- Todo sigue siendo gratis y elegible, y nada sale de la PC sin aviso.
- Preguntar el proveedor en cada tanda suma un paso, pero deja claro qué cupo se gasta.
- Resumir por partes tarda más, pero anda con cualquier proveedor y cualquier tamaño de chat.
- Queda por definir el texto de las instrucciones de cada modo y probar la calidad de Gemma 4 con chats reales.

## Alternativas descartadas
- **Ollama o `claude -p` por defecto:** Pablo prefirió elegir en cada tanda.
- **Resumir toda la base en segundo plano:** usa la placa de video durante horas y gasta en chats que quizá nunca se usen.
- **Resumir solo el diálogo y recortar lo que sobre:** pierde partes de los chats largos.
- **Mandar los largos a `claude -p` siempre:** gasta el cupo del plan sin que se elija.
- **Una opción armada solo para Gemini:** la compatible con OpenAI cubre Gemini y varios más.
- **"Solo lo útil" libre o configurable:** las secciones fijas dan resultados parejos entre chats.
