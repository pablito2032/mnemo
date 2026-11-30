// Sesión de Claude Code inventada que reproduce los casos del formato real:
// bloques en líneas separadas, herramientas en paralelo, un rewind, una
// compactación, mensajes meta y de comando, ruido interno y una última
// línea cortada.

const base = { isSidechain: false, cwd: "C:\\Proyectos\\demo", sessionId: "sesion-1", version: "2.1.270", gitBranch: "main" };
let clock = Date.parse("2026-10-01T12:00:00.000Z");
const ts = () => new Date((clock += 1000)).toISOString();

const user = (uuid: string, parentUuid: string | null, content: unknown, extra: object = {}) => ({
  ...base, type: "user", uuid, parentUuid, timestamp: ts(), message: { role: "user", content }, ...extra,
});
const assistant = (uuid: string, parentUuid: string, messageId: string, block: object) => ({
  ...base, type: "assistant", uuid, parentUuid, timestamp: ts(),
  message: { id: messageId, role: "assistant", model: "claude-opus-5", content: [block] },
});
const toolResult = (toolUseId: string, content: string) => [{ type: "tool_result", tool_use_id: toolUseId, content }];

export const sessionEntries: object[] = [
  { type: "mode", mode: "default", sessionId: "sesion-1" },
  user("u1", null, "Hola, armemos la configuración del proyecto"),
  { type: "attachment", attachment: { type: "skill_listing" }, uuid: "att1", parentUuid: "u1" },
  // Como en los archivos reales, la cadena pasa por el attachment.
  assistant("a1", "att1", "msg_1", { type: "thinking", thinking: "Primero miro los archivos.", signature: "x" }),
  assistant("a2", "a1", "msg_1", { type: "text", text: "Miro la carpeta." }),
  // Dos herramientas en paralelo: los bloques y resultados quedan como ramas hermanas.
  assistant("a3", "a2", "msg_1", { type: "tool_use", id: "toolu_1", name: "Bash", input: { command: "ls" } }),
  assistant("a3b", "a3", "msg_1", { type: "tool_use", id: "toolu_2", name: "Read", input: { file: "package.json" } }),
  user("u2b", "a3b", toolResult("toolu_2", '{"name":"demo"}')),
  user("u2", "a3", toolResult("toolu_1", "package.json\nsrc")),
  assistant("a4", "u2", "msg_2", { type: "text", text: "Hay un package.json." }),
  // Aviso del sistema colgado del hilo: no es una rama.
  { ...base, type: "system", subtype: "away_summary", uuid: "s0", parentUuid: "a4", content: "Resumen mientras no estabas", timestamp: ts() },
  // Rama abandonada: el usuario hizo rewind y reescribió el mensaje.
  user("u3", "a4", "Versión vieja del pedido"),
  assistant("a5", "u3", "msg_3", { type: "text", text: "Respuesta a la versión vieja" }),
  user("u4", "a4", "Versión nueva del pedido"),
  assistant("a6", "u4", "msg_4", { type: "text", text: "Respuesta a la versión nueva" }),
  // Compactación: corta parentUuid; logicalParentUuid apunta adelante, como en los archivos reales.
  { ...base, type: "system", subtype: "compact_boundary", uuid: "s1", parentUuid: null, logicalParentUuid: "att2", content: "Conversation compacted", timestamp: ts() },
  user("u5", "s1", "This session is being continued from a previous conversation…", { isCompactSummary: true }),
  { type: "attachment", attachment: { type: "total_tokens_reminder" }, uuid: "att2", parentUuid: "u5" },
  user("u6", "att2", "[Image: original 1920x1080]", { isMeta: true }),
  user("u7", "u6", "<command-name>/model</command-name>"),
  user("u8", "u7", [{ type: "text", text: "Seguimos" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }]),
  assistant("a7", "u8", "msg_5", { type: "text", text: "Dale, seguimos." }),
  { ...base, type: "system", subtype: "turn_duration", durationMs: 1000, uuid: "s2", parentUuid: "a7", timestamp: ts() },
  { type: "ai-title", aiTitle: "Configuración del proyecto demo", sessionId: "sesion-1" },
  { type: "agent-name", agentName: "Demo: configuración", sessionId: "sesion-1" },
  { type: "continued-in", continuedInSessionId: "sesion-2", sessionId: "sesion-1" },
];

export const sessionJsonl = sessionEntries.map((e) => JSON.stringify(e)).join("\n") + '\n{"type":"user","uuid":"cortada';
