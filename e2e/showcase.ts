// Base de demostración grande, para las capturas del README (e2e/capturas.ts):
// chats inventados, nunca los de verdad. Se suma a la de e2e/seed.ts.
//
// Los chats hablan de cinco temas con las palabras que reconoce el Ollama falso
// de e2e/server.ts (base de datos, física del jugador, viajes, gastos y huerta),
// así "Agrupar" arma cinco temas claros y el grafo los muestra separados.

import type { Conversation, Message } from "../src/core/types.ts";
import type { Db } from "../src/db/connection.ts";
import { upsertConversation } from "../src/db/repository.ts";

const DAY = 86_400_000;

const PROJECTS = { app: "C:\\demo\\mnemo", juego: "C:\\demo\\juego", gastos: "C:\\demo\\gastos" };

/** Un diálogo que se alterna entre la persona y Claude, con los mensajes repetidos `rounds` veces para que pese. */
function dialog(texts: string[], rounds = 1): Message[] {
  const all = Array.from({ length: rounds }, () => texts).flat();
  return all.map((text, i) => ({
    externalId: `m${i}`,
    role: i % 2 ? "assistant" : "user",
    kind: "text",
    text,
    toolName: null,
    createdAt: null,
    inMainThread: true,
    isSidechain: false,
  }));
}

interface Spec {
  id: string;
  title: string;
  daysAgo: number;
  texts: string[];
  project?: keyof typeof PROJECTS;
  rounds?: number;
}

/** Párrafo largo de relleno para que algunos chats pesen miles de tokens. */
const detail = (topic: string) =>
  `Te lo detallo paso a paso para ${topic}. Primero conviene ordenar lo que ya tenés, después decidir qué cambia y recién al final tocar el resto. ` +
  `Si algo no queda claro, lo vemos con un ejemplo concreto y lo ajustamos. Anoté las dudas que quedaron abiertas para retomarlas en el próximo chat.`;

const SPECS: Spec[] = [
  // Base de datos y visor (Claude Code, proyecto "mnemo" de la demo).
  { id: "sc-db-1", project: "app", title: "Índice de texto completo en SQLite", daysAgo: 2, rounds: 6, texts: ["¿Cómo busco palabras en todos los mensajes de la base de datos?", "Con FTS5 de SQLite: una tabla virtual con el texto y un trigger que la mantiene al día. " + detail("la búsqueda")] },
  { id: "sc-db-2", project: "app", title: "Migraciones de la tabla de chats", daysAgo: 5, rounds: 4, texts: ["Necesito sumar una columna a la tabla de chats sin perder datos.", "Una migración numerada que corre al abrir la base de datos, dentro de una transacción. " + detail("la migración")] },
  { id: "sc-db-3", project: "app", title: "Paginación del visor", daysAgo: 9, rounds: 3, texts: ["El visor tarda con muchos chats. ¿Pagino?", "Sí: de a 50, con el orden en SQLite y un índice por fecha. " + detail("el visor")] },
  { id: "sc-db-4", project: "app", title: "Colores del visor en modo oscuro", daysAgo: 14, rounds: 2, texts: ["El visor se ve gris en modo oscuro.", "Definí los colores como variables y cambiá solo las del tema oscuro. " + detail("el visor")] },
  { id: "sc-db-5", title: "SQLite o Postgres para una app local", daysAgo: 20, texts: ["¿Qué base de datos uso para una app que corre en mi PC?", "SQLite: un archivo, sin servidor y rápida para un solo usuario."] },
  { id: "sc-db-6", project: "app", title: "Respaldo de la base de datos", daysAgo: 31, rounds: 2, texts: ["¿Cómo hago un respaldo de la base de datos sin cerrarla?", "Con `VACUUM INTO` a un archivo nuevo: queda una copia consistente. " + detail("el respaldo")] },
  { id: "sc-db-7", title: "Diseño de una tabla de etiquetas", daysAgo: 44, texts: ["¿Cómo guardo etiquetas para muchos chats en la base de datos?", "Una tabla de etiquetas y otra que une cada chat con sus etiquetas."] },

  // Física del jugador (Claude Code, proyecto "juego" de la demo, y la app).
  {
    id: "sc-juego-1",
    project: "juego",
    title: "Salto del jugador con física",
    daysAgo: 1,
    texts: [
      "El salto del jugador se siente flotante, como si estuviera en la Luna. ¿Qué toco?",
      [
        "Pasa casi siempre por lo mismo: la **gravedad es igual al subir y al caer**. Dos cambios lo arreglan:",
        "",
        "1. **Caída más rápida:** multiplicá la gravedad cuando el jugador ya va para abajo.",
        "2. **Salto corto:** si se suelta el botón a mitad de camino, cortá la subida.",
        "",
        "```csharp",
        "void FixedUpdate() {",
        "    if (body.velocity.y < 0)",
        "        body.velocity += Vector2.up * Physics2D.gravity.y * (fallMultiplier - 1) * Time.fixedDeltaTime;",
        "    else if (body.velocity.y > 0 && !Input.GetButton(\"Jump\"))",
        "        body.velocity += Vector2.up * Physics2D.gravity.y * (lowJumpMultiplier - 1) * Time.fixedDeltaTime;",
        "}",
        "```",
        "",
        "Arrancá con `fallMultiplier = 2.5` y `lowJumpMultiplier = 2` y ajustá probando.",
      ].join("\n"),
      "Mucho mejor. Ahora a veces no salta si apreto justo antes de tocar el piso.",
      "Eso se resuelve con un **búfer de salto**: guardá el momento en que se apretó el botón y, si el jugador toca el piso dentro de los 0,1 s siguientes, saltá igual. Sumale un **tiempo de coyote** (poder saltar unos instantes después de dejar una plataforma) y la física se va a sentir mucho más justa.",
    ],
  },
  { id: "sc-juego-2", project: "juego", title: "Colisiones con las paredes", daysAgo: 6, rounds: 3, texts: ["El jugador se traba en las esquinas de la pared.", "Usá un colisionador con bordes redondeados y revisá las colisiones en el paso fijo de física. " + detail("las colisiones")] },
  { id: "sc-juego-3", project: "juego", title: "Cámara que sigue al jugador", daysAgo: 11, rounds: 2, texts: ["La cámara tiembla cuando sigue al jugador.", "Movela después de la física y suavizá con una interpolación. " + detail("la cámara")] },
  { id: "sc-juego-4", project: "juego", title: "Enemigos que esquivan paredes", daysAgo: 17, texts: ["Los enemigos chocan contra la pared y se quedan quietos.", "Un rayo hacia adelante detecta la pared y los hace girar antes de chocar."] },
  { id: "sc-juego-5", title: "Ideas para un juego de plataformas", daysAgo: 25, texts: ["Quiero hacer un juego chico de plataformas. ¿Por dónde empiezo con la física del jugador?", "Por el movimiento: correr, saltar y caer. Lo demás se arma alrededor."] },
  { id: "sc-juego-6", project: "juego", title: "Plataformas móviles", daysAgo: 38, rounds: 2, texts: ["El jugador se resbala de las plataformas que se mueven.", "Hacelo hijo de la plataforma mientras esté parado encima, así hereda la física. " + detail("las plataformas")] },

  // Viajes (la app).
  { id: "sc-viaje-1", title: "Itinerario por la Patagonia", daysAgo: 3, rounds: 3, texts: ["Armame un itinerario de una semana de viaje por la Patagonia.", "Día 1 y 2: Bariloche y el Circuito Chico. Día 3: El Bolsón. " + detail("el viaje")] },
  { id: "sc-viaje-2", title: "Viaje a Mendoza en otoño", daysAgo: 12, rounds: 2, texts: ["¿Qué bodegas visito en Mendoza en abril?", "En Luján de Cuyo y en el Valle de Uco; reservá con anticipación. " + detail("el viaje")] },
  { id: "sc-viaje-3", title: "Qué llevar a un viaje de montaña", daysAgo: 22, texts: ["¿Qué meto en la mochila para un viaje de tres días de montaña?", "Abrigo en capas, linterna, botiquín y agua para todo el itinerario."] },
  { id: "sc-viaje-4", title: "Itinerario de un fin de semana en Córdoba", daysAgo: 33, texts: ["Tengo un fin de semana largo. Armame un itinerario por las sierras de Córdoba.", "Sábado en Villa General Belgrano y domingo en La Cumbrecita."] },
  { id: "sc-viaje-5", title: "Presupuesto para un viaje al norte", daysAgo: 52, texts: ["¿Cuánto sale un viaje de diez días por Salta y Jujuy?", "Depende del transporte; con auto alquilado conviene armar el itinerario en círculo."] },

  // Gastos (Claude Code, proyecto "gastos" de la demo, y la app).
  { id: "sc-gastos-1", project: "gastos", title: "Importar los gastos del banco", daysAgo: 4, rounds: 4, texts: ["Quiero leer el resumen del banco y cargar los gastos solos.", "Leemos el CSV, normalizamos las fechas y sumamos cada gasto a su categoría. " + detail("los gastos")] },
  { id: "sc-gastos-2", project: "gastos", title: "Gráfico de gastos por mes", daysAgo: 10, rounds: 2, texts: ["¿Cómo muestro los gastos de cada mes en un gráfico?", "Barras apiladas por categoría; la suma del mes arriba de cada barra. " + detail("el gráfico")] },
  { id: "sc-gastos-3", title: "Planilla para dividir gastos", daysAgo: 16, texts: ["¿Cómo armo una planilla para dividir los gastos de una casa?", "Una columna por persona y una fila por gasto; la suma de cada columna dice quién debe."] },
  { id: "sc-gastos-4", title: "Fórmula para sumar por categoría", daysAgo: 27, texts: ["En la planilla, ¿cómo hago la suma de los gastos de una sola categoría?", "Con SUMAR.SI: el rango de categorías, la categoría y el rango de importes."] },
  { id: "sc-gastos-5", project: "gastos", title: "Alertas cuando se pasa el presupuesto", daysAgo: 40, rounds: 2, texts: ["Quiero un aviso cuando los gastos del mes pasan el presupuesto.", "Al cargar cada gasto, compará la suma del mes con el tope y mostrá el aviso. " + detail("las alertas")] },

  // Huerta y cocina (la app).
  { id: "sc-huerta-1", title: "Calendario de siembra de la huerta", daysAgo: 7, rounds: 2, texts: ["¿Qué planto en la huerta en cada estación?", "Otoño: habas, arvejas, lechuga y ajo. Primavera: tomate, albahaca y zapallo. " + detail("la huerta")] },
  { id: "sc-huerta-2", title: "Riego por goteo en macetas", daysAgo: 15, texts: ["¿Cómo armo un riego por goteo para las macetas del balcón?", "Una manguera con goteros y un temporizador; el riego temprano a la mañana."] },
  { id: "sc-huerta-3", title: "Pan de masa madre", daysAgo: 19, rounds: 3, texts: ["Quiero hacer pan con masa madre. ¿Qué harina uso?", "Harina 000 con un poco de integral; hidratación del 70 %. " + detail("el pan")] },
  { id: "sc-huerta-4", title: "Plagas en las habas", daysAgo: 29, texts: ["Las habas de la huerta tienen pulgones.", "Agua con jabón potásico cada tres días y plantá caléndulas cerca."] },
  { id: "sc-huerta-5", title: "Pizza casera con harina integral", daysAgo: 47, texts: ["¿Cómo hago una masa de pizza con harina integral que no quede dura?", "Más agua que con la blanca y un reposo largo en la heladera."] },
];

/** Suma a la base de la demo unos 30 chats más, repartidos en los últimos dos meses. */
export function seedShowcase(db: Db, now = new Date()): void {
  for (const s of SPECS) {
    const updatedAt = new Date(now.getTime() - s.daysAgo * DAY - 3_600_000).toISOString();
    const chat: Conversation = {
      source: s.project ? "claude-code" : "claude-app",
      externalId: s.id,
      title: s.title,
      projectPath: s.project ? PROJECTS[s.project] : null,
      createdAt: updatedAt,
      updatedAt,
      messages: dialog(s.texts, s.rounds),
      metadata: {},
    };
    upsertConversation(db, chat, null);
  }
}
