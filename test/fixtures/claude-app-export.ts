// Exportación oficial inventada que reproduce los casos del formato real:
// campo `text` con relleno, ramas por edición y reintento, un chat viejo sin
// árbol, adjuntos, imágenes, herramientas, bloques inyectados y un chat vacío.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";

const ROOT = "00000000-0000-4000-8000-000000000000";
const FILLER = "\n```\nThis block is not supported on your current device yet.\n```\n";
const stamp = (n: number) => `2026-10-01T12:00:${String(n).padStart(2, "0")}.000000Z`;
const block = (type: string, fields: object) => ({ type, start_timestamp: null, stop_timestamp: null, flags: null, ...fields });

const message = (uuid: string, parent: string | null, sender: string, n: number, content: object[], extra: object = {}) => ({
  uuid,
  parent_message_uuid: parent,
  sender,
  created_at: stamp(n),
  updated_at: stamp(n),
  text: content.map((b) => ("text" in b ? String(b.text) : FILLER)).join(""),
  content,
  attachments: [],
  files: [],
  ...extra,
});

/** Chat con herramientas, adjunto, imagen y dos ramas. */
export const branchedChat = {
  uuid: "chat-ramas",
  name: "Receta de pan casero",
  summary: "**Conversation overview**\nEl usuario quería una receta de pan.",
  created_at: stamp(1),
  updated_at: stamp(20),
  account: { uuid: "cuenta-1" },
  chat_messages: [
    // Primer mensaje, después editado: las dos versiones cuelgan de la raíz fija.
    message("m1", ROOT, "human", 1, [block("text", { text: "Pasame una receta de pan" })]),
    message("m2", "m1", "assistant", 2, [block("text", { text: "Respuesta a la versión vieja" })]),
    message("m3", ROOT, "human", 3, [
      block("injected_prompt_block", { prompt: "The current date is Thursday.", injection_source: "date_note" }),
      block("text", { text: "Pasame una receta de pan sin TACC" }),
      block("image", { file_uuid: "f-img", source: null }),
    ], {
      attachments: [{ file_name: "harinas.txt", file_size: 20, file_type: "txt", extracted_content: "Harina de arroz y fécula" }],
      files: [{ file_uuid: "f-img", file_name: "mesada.jpg" }, { file_uuid: "f-txt", file_name: "harinas.txt" }],
    }),
    message("m4", "m3", "assistant", 4, [
      block("thinking", { thinking: "Busco proporciones.", summaries: [], cut_off: false, truncated: true, hidden: false, thinking_hidden: false }),
      block("tool_use", { id: "toolu_1", name: "web_search", input: { query: "pan sin tacc" }, message: "Searching the web" }),
      block("tool_result", {
        tool_use_id: "toolu_1",
        name: "web_search",
        is_error: false,
        content: [{ type: "knowledge", title: "Pan sin TACC", url: "https://ejemplo.com/pan", text: "Mezclar las harinas." }],
      }),
      block("token_budget", {}),
      block("text", { text: "Probá con 500 g de premezcla." }),
      block("bloque_futuro", { dato: 1 }),
    ]),
    // Reintento de la respuesta: la rama más reciente es la principal.
    message("m5", "m3", "assistant", 5, [
      // Razonamiento oculto: el texto viene vacío y solo quedan los resúmenes.
      block("thinking", {
        thinking: "",
        summaries: [{ summary: "Calculó la levadura." }, { summary: "Revisó los tiempos." }],
        cut_off: false, truncated: false, hidden: false, thinking_hidden: true,
      }),
      // Razonamiento vacío y sin resúmenes: no aporta nada.
      block("thinking", { thinking: "", summaries: [], cut_off: false, truncated: false, hidden: false, thinking_hidden: false }),
      block("text", { text: "Usá 500 g de premezcla y 10 g de levadura." }),
    ]),
    message("m6", "m5", "human", 6, [
      block("text", { text: "¿Y el horno?" }),
      block("document", { file_uuid: "f-pdf", title: "manual-horno.pdf" }),
    ]),
    message("m7", "m6", "assistant", 7, [block("text", { text: "A 200 °C durante 40 minutos." })]),
  ],
};

/** Chat de antes de mayo de 2024: sin padres, lineal. */
export const oldChat = {
  uuid: "chat-viejo",
  name: "",
  summary: "",
  created_at: "2023-11-02T10:00:00.000000Z",
  updated_at: "2023-11-02T10:05:00.000000Z",
  account: { uuid: "cuenta-1" },
  chat_messages: [
    message("v1", null, "human", 1, [block("text", { text: "Explicame qué es una configuración regional" })]),
    message("v2", null, "assistant", 2, [block("text", { text: "Es el conjunto de formatos de un país." })]),
    // Sin bloques: solo trae el campo text.
    { ...message("v3", null, "human", 3, []), text: "Gracias" },
  ],
};

export const emptyChat = {
  uuid: "chat-vacio",
  name: "Nuevo chat",
  summary: "",
  created_at: stamp(1),
  updated_at: stamp(1),
  account: { uuid: "cuenta-1" },
  chat_messages: [],
};

export const project = {
  uuid: "proyecto-1",
  name: "Cocina",
  description: "Recetas sin TACC",
  is_private: true,
  is_starter_project: false,
  prompt_template: "Respondé siempre con cantidades en gramos.",
  created_at: stamp(1),
  updated_at: stamp(2),
  creator: { uuid: "cuenta-1", full_name: "Persona de prueba" },
  docs: [{ uuid: "doc-1", filename: "harinas.md", content: "# Harinas\nArroz, mandioca.", created_at: stamp(1) }],
};

export interface ExportOptions {
  conversations?: object[];
  createdAt?: string;
  /** Partes que el manifest menciona pero no se escriben (descarga incompleta). */
  omit?: string[];
}

/** Escribe en `dir` una exportación con el formato actual: manifest y un ZIP por categoría. */
export function writeExport(dir: string, options: ExportOptions = {}): void {
  mkdirSync(dir, { recursive: true });
  const json = (value: unknown) => strToU8(JSON.stringify(value));
  const zips: Record<string, Record<string, Uint8Array>> = {
    "conversations-000.zip": { "conversations.json": json(options.conversations ?? [branchedChat, oldChat, emptyChat]) },
    "projects-000.zip": { "projects/proyecto-1.json": json(project) },
    "frames-000.zip": { "artifacts/a1/artifact.json": json({ id: "a1", kind: "page", versions: [] }) },
    "light_metadata-000.zip": { "users.json": json([{ uuid: "cuenta-1", full_name: "Persona de prueba" }]) },
  };
  for (const [name, entries] of Object.entries(zips)) {
    if (!options.omit?.includes(name)) writeFileSync(join(dir, name), zipSync(entries));
  }
  const manifest = {
    created_at: options.createdAt ?? "2026-10-02T00:00:00+00:00",
    total_files: 4,
    data_files: Object.keys(zips).map((filename, i) => ({ batch_index: 0, category: filename.split("-")[0], part: i, filename })),
    version: "1.0",
  };
  writeFileSync(join(dir, "manifest-prueba.json"), JSON.stringify(manifest));
}
