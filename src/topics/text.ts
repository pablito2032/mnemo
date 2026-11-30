// Qué se lee de cada chat para ubicarlo en un tema (decisión 0057): el
// título, el comienzo de lo que escribió la persona, la primera respuesta
// (recortada) y el resumen si lo hay. Es lo que suele decir de qué trata el
// chat, y deja afuera las herramientas y el recorrido.

import { createHash } from "node:crypto";
import { splitPasted } from "../core/pasted.ts";
import type { Db } from "../db/connection.ts";

/** Caracteres de lo que escribió la persona: ~2.000 tokens a 2,3 caracteres por token. */
export const USER_CHARS = 4_600;
/** Cada texto pegado entra recortado: un log largo no tiene que tapar el resto. */
const PASTED_CHARS = 400;
const FIRST_REPLY_CHARS = 600;
const SUMMARY_CHARS = 2_000;

export interface TopicText {
  conversationId: number;
  source: string;
  externalId: string;
  title: string;
  /** El título sin el comando ni las frases repetidas: el que cuenta para las palabras clave. */
  topicTitle: string;
  /** Nombre de la carpeta del proyecto (sesiones de Claude Code), o null. */
  project: string | null;
  text: string;
  hash: string;
}

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max).trimEnd()}…`);
const squash = (text: string) => text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

/**
 * Una frase que aparece en este número de chats o más es de la forma de
 * trabajar ("Haz el git add y dame el mensaje…", "Leo el estado del
 * proyecto…"), no del tema: se saca. Sin esto, las sesiones de Claude Code se
 * agrupaban por el comando con que empiezan y no por el proyecto.
 */
export const BOILERPLATE_CHATS = 4;
/** Frases más cortas no se cuentan como repetidas: "dale" o "sí" no dicen nada igual. */
const BOILERPLATE_MIN_CHARS = 15;

/** Frases o líneas de un texto. */
const sentences = (text: string) => text.split(/(?<=[.!?:])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

/** La forma de comparar frases: sin mayúsculas, acentos, números ni signos. */
export function sentenceKey(sentence: string): string | null {
  const key = sentence
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]+/g, " ")
    .trim();
  return key.length >= BOILERPLATE_MIN_CHARS ? key : null;
}

/**
 * Si una frase es repetida. Los títulos de Claude Code son el primer mensaje
 * cortado con "…": esa frase cuenta como repetida si empieza igual que una.
 */
function isBoilerplate(sentence: string, boilerplate: ReadonlySet<string>): boolean {
  const key = sentenceKey(sentence);
  if (!key) return false;
  if (boilerplate.has(key)) return true;
  if (!/…\s*$/.test(sentence)) return false;
  for (const b of boilerplate) if (b.startsWith(key)) return true;
  return false;
}

/** El título sin el comando ni las frases repetidas; si no queda nada, vacío. */
export function cleanTitle(title: string, boilerplate: ReadonlySet<string>): string {
  return sentences(withoutCommand(title))
    .filter((s) => !isBoilerplate(s, boilerplate))
    .join(" ");
}

/** Un mensaje que empieza con un comando ("/implement 002-x. …") pierde el comando, no lo que sigue. */
const withoutCommand = (text: string) => text.replace(/^\s*\/[\w:-]+\s*/, "");

/** Lo escrito sin las frases repetidas, con cada texto pegado recortado. */
function cleanText(text: string, boilerplate: ReadonlySet<string>): string {
  return splitPasted(withoutCommand(text))
    .map((part) =>
      part.pasted
        ? `[pegado] ${clip(squash(part.text), PASTED_CHARS)}`
        : sentences(part.text)
            .filter((s) => !isBoilerplate(s, boilerplate))
            .join(" "),
    )
    .filter((t) => t.trim())
    .join("\n");
}

export interface TopicTextOptions {
  /** Carpeta del proyecto (las sesiones de Claude Code): suma "Proyecto: <nombre>". */
  project?: string | null;
  /** Frases repetidas en muchos chats, por `sentenceKey`. */
  boilerplate?: ReadonlySet<string>;
}

/** La carpeta sin la ruta: "C:\Proyectos\Kiosco" → "Kiosco". */
export const projectName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/**
 * Arma el texto de un chat. `title` es el que se ve en la lista (sin título,
 * queda vacío). Los mensajes vienen del hilo principal, en orden. Devuelve
 * "" si no hay ni título ni nada escrito: ese chat no se puede ubicar.
 */
export function buildTopicText(title: string, messages: { role: string; text: string }[], summary: string | null, options: TopicTextOptions = {}): string {
  const boilerplate = options.boilerplate ?? new Set<string>();
  const parts: string[] = [];
  const shownTitle = cleanTitle(title, boilerplate);
  if (shownTitle) parts.push(`Título: ${shownTitle}`);
  let budget = USER_CHARS;
  let firstReply: string | null = null;
  for (const m of messages) {
    if (m.role === "assistant") {
      if (firstReply === null) firstReply = clip(squash(cleanText(m.text, boilerplate)), FIRST_REPLY_CHARS) || null;
      continue;
    }
    if (m.role !== "user" || budget <= 0) continue;
    const text = clip(cleanText(m.text, boilerplate), budget);
    if (!text) continue;
    parts.push(text);
    budget -= text.length;
  }
  if (!parts.length && !firstReply && !summary) return "";
  if (options.project) parts.unshift(`Proyecto: ${projectName(options.project)}`);
  if (firstReply) parts.push(`Respuesta: ${firstReply}`);
  if (summary) parts.push(`Resumen: ${clip(squash(summary), SUMMARY_CHARS)}`);
  return parts.join("\n\n");
}

/** Las frases que aparecen en `BOILERPLATE_CHATS` chats o más. */
export function findBoilerplate(chats: { role: string; text: string }[][]): Set<string> {
  const counts = new Map<string, number>();
  for (const messages of chats) {
    const seen = new Set<string>();
    for (const m of messages) {
      for (const part of splitPasted(withoutCommand(m.text))) {
        if (part.pasted) continue;
        for (const s of sentences(part.text)) {
          const key = sentenceKey(s);
          if (key) seen.add(key);
        }
      }
    }
    for (const key of seen) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, n]) => n >= BOILERPLATE_CHATS).map(([key]) => key));
}

export const textHash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);

/**
 * Los chats que entran en los temas: sin ocultos y sin las sesiones de Claude
 * Code que siguen en otra (la nueva ya las trae).
 */
export function topicTexts(db: Db): TopicText[] {
  const chats = db
    .prepare(
      `SELECT c.id, c.source, c.external_id AS externalId, COALESCE(c.title, '') AS title, c.project_path AS project,
              (SELECT s.text FROM summaries s WHERE s.source = c.source AND s.external_id = c.external_id
               ORDER BY s.mode = 'summary' DESC LIMIT 1) AS summary
       FROM conversations c
       WHERE c.continued_in IS NULL
         AND NOT EXISTS (SELECT 1 FROM hidden_conversations h WHERE h.source = c.source AND h.external_id = c.external_id)
       ORDER BY c.id`,
    )
    .all() as { id: number; source: string; externalId: string; title: string; project: string | null; summary: string | null }[];
  const query = db.prepare(
    `SELECT role, text FROM messages WHERE conversation_id = ? AND in_main_thread = 1 AND kind = 'text' AND role IN ('user', 'assistant')
     ORDER BY seq LIMIT 40`,
  );
  const messages = chats.map((c) => query.all(c.id) as { role: string; text: string }[]);
  // Los títulos cuentan como un mensaje más: en Claude Code el primer mensaje suele ser un comando, que solo queda en el título.
  const boilerplate = findBoilerplate(messages.map((m, i) => [{ role: "user", text: chats[i]!.title }, ...m]));
  return chats.map((c, i) => {
    const text = buildTopicText(c.title, messages[i]!, c.summary, { project: c.project, boilerplate });
    return { conversationId: c.id, source: c.source, externalId: c.externalId, title: c.title, topicTitle: cleanTitle(c.title, boilerplate), project: c.project ? projectName(c.project) : null, text, hash: textHash(text) };
  });
}
