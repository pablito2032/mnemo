---
tags: [mnemo, decision]
numero: 0050
estado: aceptada
fecha: 2026-11-19
---

# 0050 · Proveedor compatible con OpenAI

**Estado:** aceptada · **Fecha:** 2026-11-19

Tercer proveedor de [[0047 - Diseño de los resúmenes|0047]].

## Contexto
Muchos servicios entienden la API de OpenAI (`/chat/completions` y `/models`): Gemini con su nivel gratuito, OpenRouter con modelos gratis, y servidores locales como LM Studio o el mismo Ollama (`/v1`). Uno genérico los cubre a todos. Si el servidor no es de esta PC, los chats salen de la PC, y eso hay que avisarlo antes de mandar nada.

## Decisión
1. **Un proveedor genérico, con servicios precargados:**
   - Gemini, con su dirección y 200.000 tokens de contexto.
   - OpenRouter, con 32.768.
   - LM Studio en esta PC, con 8.192.
   - "Otro", donde se escribe la dirección.
   Se configura dentro del diálogo de resumir: al elegirlo, aparece el formulario con el servicio, la dirección, la clave (con el link a la página donde se saca), el modelo (con los que lista el servicio) y el contexto.
2. **La clave** se guarda en la base (`settings`, que no sale de la PC ni entra en git) y nunca vuelve a la interfaz: la API solo dice si hay una. Al guardar sin escribir una, queda la anterior.
3. **Disponible** cuando tiene dirección, modelo y clave. Un servidor local (`localhost`, `127.x`, `::1`) no necesita clave.
4. **Si el servidor no es local:** el diálogo avisa "Los chats salen de tu PC hacia …" y pide marcar "Entiendo que estos chats salen de mi PC". Con Gemini se aclara además que en el nivel gratuito Google puede usar lo enviado para mejorar sus modelos.
5. **Sin razonar:** se pide con `reasoning_effort: "none"`, porque los modelos que razonan gastaban en eso el tope de la respuesta (Gemma 4 por `/v1`: 74 tokens para decir "Hola"; sin razonar, 3). Si el servidor no admite el campo, se vuelve a pedir sin él y se recuerda.
6. **Errores que frenan la tanda:** clave rechazada (401/403), modelo o dirección inexistentes (404), límite del servicio (429), chat demasiado largo para el modelo, o servidor que no responde. Un error 500 falla solo ese chat.
7. **Sin tope de chats por tanda:** los niveles gratuitos ya tienen el suyo, y llegar a él frena la tanda con el motivo.

## Consecuencias
- Probado contra la API compatible de Ollama (`http://127.0.0.1:11434/v1`): lista los modelos y resume en medio segundo una oración.
- Las pruebas de interfaz configuran una dirección `.invalid`, así no sale nada a internet. Además, las de resúmenes pasaron a su propia copia de la demo (puerto 4184): con la de organizar, a veces chocaban con paquetes.spec.ts.
- Gemini y OpenRouter no se probaron con una clave real: hace falta que Pablo saque una si quiere usarlos.

## Alternativas descartadas
- **Uno armado solo para Gemini:** el genérico cubre Gemini y los demás con el mismo código.
- **La clave en una variable de entorno:** obliga a reiniciar y a tocar la configuración de Windows; desde la app es más simple, y la base ya es local.
- **Mandar la clave de vuelta a la interfaz para mostrarla:** no hace falta, y así no queda en el navegador.
