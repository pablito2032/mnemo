---
tags: [mnemo, decision]
numero: 0057
estado: aceptada
fecha: 2026-11-24
---

# 0057 · Temas automáticos con embeddings y Ward

**Estado:** aceptada · **Fecha:** 2026-11-24

Concreta [[0006 - Temas automáticos y manuales|0006]] (temas sugeridos y editables) para la etapa 7 ([[04 - Etapas#7. Temas, pulido y publicación]]). Los temas aceptados son etiquetas con `origin = 'suggested'` ([[0039 - Etiquetas de los chats|0039]]).

## Contexto
Hay 586 chats visibles: 222 de la app y 364 de Claude Code. No hay ninguna etiqueta puesta y hay solo 6 resúmenes. Los de Claude Code ya vienen separados por carpeta, pero los de la app no tienen nada que los ordene. El criterio de la etapa 7 es elegir memoria por tema en vez de chat por chat.

## Decisión
Pablo eligió las cuatro opciones recomendadas, y como modelo, `qwen3-embedding:4b`.

```mermaid
flowchart LR
  C[Chat] --> T[Texto: proyecto, título,<br/>comienzo, 1.ª respuesta, resumen<br/>sin frases repetidas]
  T --> E[qwen3-embedding:4b<br/>en Ollama]
  E --> V[(embeddings<br/>por hash del texto)]
  V --> W[Árbol de Ward]
  W -->|corte en N| G[Temas]
  G --> K[Palabras clave<br/>TF-IDF de clase]
  K --> N[Nombre con Gemma]
  N --> P[Pantalla de temas sugeridos]
```

1. **Embeddings y nombres con Gemma.** Cada chat pasa a un vector con un modelo de embeddings local en Ollama, y los parecidos se agrupan. Gemma 4 le pone nombre a cada grupo. Es local, gratis y da lo mismo cada vez que se corre.
2. **Qué se lee de cada chat:**
   - el nombre de la carpeta del proyecto (las sesiones de Claude Code);
   - el título y lo que escribió la persona, hasta ~2.000 tokens, con cada texto pegado recortado a 400 caracteres;
   - la primera respuesta, hasta 600 caracteres;
   - el resumen, si lo hay.

   Se sacan las frases que aparecen en 4 chats o más (contando los títulos) y el comando del principio de cada mensaje. Sin esto, las sesiones de Claude Code se agrupaban por la forma de trabajar ("/implement…", "/inicio-tarea", "Estado y próxima tarea") y no por el proyecto. Un chat sin título ni nada escrito queda aparte, "sin contenido".
3. **Un tema por chat, con la cantidad ajustable.** El agrupamiento es jerárquico (Ward): el árbol se arma una vez y se corta en la cantidad de temas pedida, al instante. El control "más generales ↔ más finos" no recalcula nada. De entrada son 20 temas. Si otro tema está casi igual de cerca (a 0,02 de coseno), se sugiere también como segundo.
4. **Pantalla de temas sugeridos**, para aceptar, renombrar, unir, sacar chats o descartar. Va en el paso siguiente.

### Modelo de embeddings
`qwen3-embedding:4b` (2,5 GB): es el mejor de los multilingües de tamaño razonable en Ollama (MTEB multilingüe 69,5, contra 64,3 del 0.6b y 61,2 de embeddinggemma) y lee textos largos. Lleva una instrucción ("Identify the main topic of this conversation"), como recomienda Qwen. Va a quedar elegible en un ajuste; si se cambia, se recalculan los vectores.

### Cómo se hace
- Migración `013_embeddings.sql`: tabla `embeddings` (fuente, id externo, modelo, hash del texto, dimensiones y el vector en Float32). Se recalcula solo lo que cambió.
- `src/topics/`:
  - `text.ts`: el texto de cada chat y las frases repetidas.
  - `embed.ts`: `/api/embed` de Ollama, de a 8 textos.
  - `cluster.ts`: Ward por cadena de vecinos más cercanos, O(n²), más el corte, los centros y el segundo tema.
  - `keywords.ts`: TF-IDF de clase, con el título contando triple.
  - `name.ts`: el nombre con Gemma. El proyecto solo se le pasa si tiene más de la mitad de los chats del tema.
  - `index.ts`: junta todo.
- `npm run topics -- [--count 20] [--names] [--embed-model …] [--model …]` muestra los temas sin guardar etiquetas.

### Con la base real
- La primera vez, los 586 vectores tardaron 106 s. Después solo se recalcula lo que cambia (de 4 a 15 s).
- El árbol y el corte, menos de medio segundo. Los 20 nombres con Gemma, unos 20 s.
- Con 20 temas salen, por ejemplo: "Kiosco: fundaciones y especificaciones", "Apuntes: inicio de tareas", "Finanzas: tareas y estado", "Mnemo: desarrollo y paquetes", "Arcade: planificación y fases", "Hardware y componentes de PC", "Optimización y apps Android", "Programación en C" y "Ejercicios y consultas SQL".
- Con 10 temas ya se mezclan cosas (apuntes con probador, video con juegos).

## Consecuencias
- Los temas salen sin trabajo manual, en un par de minutos, sin que nada salga de la PC.
- Hay que bajar 2,5 GB más a Ollama.
- Kiosco, con 155 sesiones, se reparte en cuatro temas. Es lo esperable: con el control se juntan, y al revisar se pueden unir.
- La palabra "implementación" o "inicio de tarea" todavía asoma en algún nombre. Los nombres se pueden cambiar a mano.
- Los vectores dejan lista la base para buscar por significado, si más adelante hace falta.

## Alternativas descartadas
- **Solo con Gemma** (que lea cada chat y le asigne un tema): son 586 pedidos lentos, puede nombrar el mismo tema de dos formas distintas y cambia de una corrida a otra.
- **El diálogo entero por tramos:** son ~4 millones de tokens, más de una hora, para una mejora chica.
- **Dos niveles (área y tema) o varios temas por chat:** hay más para revisar, y al armar un paquete por tema se cuelan chats que solo lo tocan de pasada. El segundo tema sugerido cubre los casos dudosos.
- **K-means:** depende de dónde arranca, y para cada cantidad de temas hay que volver a correrlo. Ward da siempre lo mismo y el corte es instantáneo.
- **sqlite-vec:** con unos cientos de vectores alcanza con tenerlos en memoria.
- **Otros modelos:** `qwen3-embedding:0.6b` y `embeddinggemma` son más chicos pero de menos calidad. `qwen3-embedding:8b` es apenas mejor, pesa el doble y compite con Gemma por la placa.
