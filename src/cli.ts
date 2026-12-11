// Línea de comandos para probar los importadores sin interfaz.
//   npm run import -- claude-code [--force] [--dir <carpeta>]
//   npm run import -- opencode [--force] [--dir <ruta de opencode.db>]
//   npm run import -- claude-app [--force] [--dir <carpeta de la exportación>] [--period auto|all|AAAA-MM-DD]
//     (período de la exportación: sin indicarlo se deduce del chat más viejo, all la toma como completa; decisión 0060)
//   npm run stats
//   npm run topics -- [--count 20] [--names] [--embed-model qwen3-embedding:4b] [--model gemma4:12b]
//   npm run summarize -- <id del chat> [--mode summary|useful] [--provider ollama|claude-code] [--model <modelo>] [--ctx 32768] [--force]

import { join } from "node:path";
import { parseArgs } from "node:util";
import { getDbPath } from "./core/config.ts";
import { openDb } from "./db/connection.ts";
import { getStats } from "./db/repository.ts";
import { importClaudeApp } from "./importers/claude-app/index.ts";
import { defaultExportsDir } from "./importers/claude-app/locate.ts";
import { parsePeriod, type ExportPeriod, type ResolvedPeriod } from "./importers/claude-app/period.ts";
import { importClaudeCode } from "./importers/claude-code/index.ts";
import { importOpencodeResilient } from "./importers/opencode/index.ts";
import { claudeStatus, claudeUnavailableReason, createClaudeCodeProvider, DEFAULT_CLAUDE_MODEL } from "./summaries/claude-code.ts";
import { createOllamaProvider, DEFAULT_OLLAMA_CONTEXT, DEFAULT_OLLAMA_MODEL } from "./summaries/ollama.ts";
import { summarizeConversation } from "./summaries/summarize.ts";
import { getEmbedModel, getSummaryLanguage } from "./db/settings.ts";
import { buildTree, cutTopics, DEFAULT_EMBED_MODEL, DEFAULT_TOPIC_COUNT, nameTopics, updateEmbeddings } from "./topics/index.ts";
import { ProviderError, SUMMARY_MODES, type SummaryMode } from "./summaries/types.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    force: { type: "boolean", default: false },
    dir: { type: "string" },
    mode: { type: "string", default: "summary" },
    provider: { type: "string", default: "ollama" },
    model: { type: "string" },
    ctx: { type: "string", default: String(DEFAULT_OLLAMA_CONTEXT) },
    count: { type: "string", default: String(DEFAULT_TOPIC_COUNT) },
    names: { type: "boolean", default: false },
    // Sin --embed-model, el elegido en la pantalla Temas (decisión 0061).
    "embed-model": { type: "string" },
    period: { type: "string" },
  },
});

function describePeriod(period: ResolvedPeriod): string {
  const how = period.manual ? "indicado" : "deducido del chat más viejo";
  return period.start === null ? `completa (${how})` : `chats creados desde el ${period.start.slice(0, 10)} (${how})`;
}

const [command, target] = positionals;
const fmt = (n: number) => n.toLocaleString("es-AR");

async function main(): Promise<number> {
  const db = openDb(getDbPath());
  try {
    switch (command) {
      case "import":
        if (target === "claude-code") return runImportClaudeCode(db);
        if (target === "opencode") return runImportOpencode(db);
        if (target === "claude-app") return runImportClaudeApp(db);
        console.error("Uso: npm run import -- claude-code|opencode|claude-app [--force] [--dir <carpeta>]");
        return 1;
      case "stats":
        return runStats(db);
      case "summarize":
        return await runSummarize(db);
      case "topics":
        return await runTopics(db);
      default:
        console.error("Comandos: import claude-code | import claude-app | stats | summarize <id> | topics");
        return 1;
    }
  } finally {
    db.close();
  }
}

function runImportClaudeCode(db: ReturnType<typeof openDb>): number {
  const started = performance.now();
  const r = importClaudeCode(db, {
    force: values.force,
    ...(values.dir ? { projectsDir: values.dir } : {}),
  });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  console.log(`Sesiones de Claude Code encontradas: ${fmt(r.found)} (${seconds} s)`);
  console.log(`  nuevas:        ${fmt(r.inserted)}`);
  console.log(`  actualizadas:  ${fmt(r.updated)}`);
  console.log(`  sin cambios:   ${fmt(r.unchanged + r.skipped)}`);
  console.log(`  vacías:        ${fmt(r.empty)}`);
  if (r.invalidLines) console.log(`  líneas inválidas ignoradas: ${fmt(r.invalidLines)}`);
  for (const f of r.failed) console.error(`  ERROR ${f.path}: ${f.error}`);
  return r.failed.length ? 1 : 0;
}

async function runImportOpencode(db: ReturnType<typeof openDb>): Promise<number> {
  const started = performance.now();
  const r = await importOpencodeResilient(db, {
    force: values.force,
    ...(values.dir ? { dbPath: values.dir } : {}),
  });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  console.log(`Sesiones de opencode encontradas: ${fmt(r.found)} (${seconds} s)`);
  console.log(`  nuevas:        ${fmt(r.inserted)}`);
  console.log(`  actualizadas:  ${fmt(r.updated)}`);
  console.log(`  sin cambios:   ${fmt(r.unchanged + r.skipped)}`);
  console.log(`  vacías:        ${fmt(r.empty)}`);
  if (r.archived) console.log(`  archivadas:    ${fmt(r.archived)} (se saltean)`);
  for (const f of r.failed) console.error(`  ERROR ${f.path}: ${f.error}`);
  return r.failed.length ? 1 : 0;
}

function runImportClaudeApp(db: ReturnType<typeof openDb>): number {
  let period: ExportPeriod | undefined;
  try {
    if (values.period) period = parsePeriod(values.period);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
  const started = performance.now();
  const r = importClaudeApp(db, {
    force: values.force,
    ...(values.dir ? { exportDir: values.dir } : {}),
    ...(period ? { period } : {}),
  });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  if (!r.dir) {
    // La carpeta real: respeta MNEMO_DATA_DIR (decisión 0014).
    const exportsDir = defaultExportsDir();
    console.error(`No hay exportaciones en ${exportsDir}. Guardala en ${join(exportsDir, "AAAA-MM-DD")} o usá --dir.`);
    return 1;
  }
  console.log(`Exportación ${r.dir} (del ${r.exportedAt?.slice(0, 10)})`);
  for (const part of r.missingParts) console.warn(`  AVISO: falta la parte ${part} que menciona el manifest`);
  if (r.skipped) {
    console.log("  ya importada y sin cambios (usá --force para releerla)");
    return 0;
  }
  if (r.older) console.warn("  AVISO: hay una exportación más nueva importada; solo se suman los chats que no estaban");
  console.log(`Chats encontrados: ${fmt(r.found)} (${seconds} s)`);
  console.log(`  nuevos:        ${fmt(r.inserted)}`);
  console.log(`  actualizados:  ${fmt(r.updated)}`);
  console.log(`  sin cambios:   ${fmt(r.unchanged)}`);
  console.log(`  vacíos:        ${fmt(r.empty)}`);
  console.log(`Proyectos: ${fmt(r.projects)}`);
  if (r.period) console.log(`Período: ${describePeriod(r.period)}`);
  if (r.outside) console.log(`  ${fmt(r.outside)} chats guardados son anteriores: no podían venir y no se marcan`);
  console.log(`Chats que ya no están en la exportación (se conservan marcados): ${fmt(r.missing)}`);
  if (r.claudeSummaries) console.log(`Resúmenes de Claude guardados como "Resumen": ${fmt(r.claudeSummaries)}`);
  for (const f of r.failed) console.error(`  ERROR ${f.id}: ${f.error}`);
  return r.failed.length ? 1 : 0;
}

/**
 * Agrupa los chats por tema y muestra lo que sugeriría (decisión 0057). Para
 * ver la calidad de los grupos antes de la pantalla de temas: no guarda
 * etiquetas, solo los vectores.
 */
async function runTopics(db: ReturnType<typeof openDb>): Promise<number> {
  const count = Number(values.count);
  if (!Number.isInteger(count) || count < 2) {
    console.error("Uso: npm run topics -- [--count 20] [--names] [--embed-model qwen3-embedding:4b] [--model gemma4:12b]");
    return 1;
  }
  const embedModel = values["embed-model"] ?? getEmbedModel(db) ?? DEFAULT_EMBED_MODEL;
  const started = performance.now();
  try {
    const { chats, computed, empty } = await updateEmbeddings(db, {
      model: embedModel,
      onProgress: (p) => process.stderr.write(`\r  vectores: ${p.done}/${p.total}   `),
    });
    if (computed) process.stderr.write("\n");
    const embedSeconds = ((performance.now() - started) / 1000).toFixed(0);
    console.log(`${fmt(chats.length)} chats (${fmt(empty.length)} sin contenido, aparte); ${fmt(computed)} vectores nuevos con ${embedModel} (${embedSeconds} s).`);

    const t0 = performance.now();
    const tree = buildTree(chats);
    let topics = cutTopics(tree, count);
    console.log(`Árbol y corte en ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
    if (values.names) {
      const provider = createOllamaProvider({ model: values.model ?? DEFAULT_OLLAMA_MODEL });
      const named = await nameTopics(topics, provider, getSummaryLanguage(db), {
        onProgress: (done, total) => process.stderr.write(`\r  nombres: ${done}/${total}   `),
      });
      process.stderr.write("\n");
      topics = named.topics;
      if (named.failed) console.log(`${named.failed} sin nombre del modelo (quedó el de las palabras clave).`);
    }
    const score = (n: number) => (n * 100).toFixed(0);
    for (const topic of topics) {
      const secondary = topic.members.filter((m) => m.secondary !== null).length;
      console.log(`\n## ${topic.index + 1}. ${topic.name} — ${topic.members.length} chats${secondary ? `, ${secondary} también cerca de otro` : ""}`);
      console.log(`   claves: ${topic.keywords.join(", ")}`);
      const shown = topic.members.slice(0, 8);
      for (const m of shown) console.log(`   - [${m.conversationId}] ${m.title || "(sin título)"}  (${score(m.fit)})`);
      if (topic.members.length > shown.length) {
        const last = topic.members[topic.members.length - 1]!;
        console.log(`   … y ${topic.members.length - shown.length} más; el menos típico: [${last.conversationId}] ${last.title || "(sin título)"} (${score(last.fit)})`);
      }
    }
    return 0;
  } catch (error) {
    process.stderr.write("\n");
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

/** Resume un chat y muestra el resultado (decisión 0047). Para probar la calidad sin interfaz. */
async function runSummarize(db: ReturnType<typeof openDb>): Promise<number> {
  const id = Number(target);
  const mode = values.mode as SummaryMode;
  const contextTokens = Number(values.ctx);
  const usage = "Uso: npm run summarize -- <id del chat> [--mode summary|useful] [--provider ollama|claude-code] [--model <modelo>] [--ctx 32768] [--force]";
  if (!Number.isInteger(id) || !SUMMARY_MODES.includes(mode) || !(contextTokens >= 4096)) {
    console.error(usage);
    return 1;
  }
  let provider;
  if (values.provider === "ollama") {
    provider = createOllamaProvider({ model: values.model ?? DEFAULT_OLLAMA_MODEL, contextTokens });
  } else if (values.provider === "claude-code") {
    // Gasta el cupo del plan: avisa antes, y nunca con una API key (cobraría por uso).
    const reason = claudeUnavailableReason(await claudeStatus());
    if (reason) {
      console.error(reason);
      return 1;
    }
    console.error("Con claude -p: gasta el mismo cupo de tu plan que tus chats con Claude.");
    provider = createClaudeCodeProvider({ model: values.model ?? DEFAULT_CLAUDE_MODEL });
  } else {
    console.error(usage);
    return 1;
  }
  const started = performance.now();
  try {
    const r = await summarizeConversation(db, id, mode, provider, {
      force: values.force,
      onProgress: (p) => {
        const label = { chunk: "tramos", merge: "juntando notas", final: "resultado" }[p.phase];
        process.stderr.write(`\r  ${label}: ${p.done}/${p.total}   `);
      },
    });
    process.stderr.write("\n");
    const seconds = ((performance.now() - started) / 1000).toFixed(0);
    const s = r.summary;
    console.log(
      r.generated
        ? `Resumido con ${s.model} en ${seconds} s: ${fmt(r.calls)} llamadas, ${fmt(r.chunks)} ${r.chunks === 1 ? "tramo" : "tramos"}.`
        : `Ya estaba resumido (${s.model}, ${s.updatedAt.slice(0, 10)}${s.edited ? ", editado a mano" : ""}${s.stale ? ", el chat cambió después" : ""}). Usá --force para regenerarlo.`,
    );
    console.log(`\n${s.text}`);
    return 0;
  } catch (error) {
    process.stderr.write("\n");
    console.error(error instanceof ProviderError || error instanceof Error ? error.message : String(error));
    return 1;
  }
}

function runStats(db: ReturnType<typeof openDb>): number {
  const { bySource, byKind, projects } = getStats(db);
  if (!bySource.length) {
    console.log("La base está vacía. Probá: npm run import -- claude-code");
    return 0;
  }
  for (const s of bySource) {
    console.log(`${s.source}: ${fmt(s.conversations)} chats, ${fmt(s.messages)} mensajes (${fmt(s.offThread)} fuera del hilo principal), ~${fmt(s.tokens)} tokens (hilo principal)`);
    if (s.missing) console.log(`  ${fmt(s.missing)} chats ya no están en la última exportación`);
  }
  if (projects.projects) console.log(`Proyectos: ${fmt(projects.projects)}, con ${fmt(projects.docs)} ${projects.docs === 1 ? "documento" : "documentos"}`);
  console.log("Mensajes por tipo:");
  for (const k of byKind) console.log(`  ${k.kind.padEnd(16)} ${fmt(k.messages)}`);
  return 0;
}

process.exitCode = await main();
