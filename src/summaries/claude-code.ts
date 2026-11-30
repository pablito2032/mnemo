// Proveedor Claude Code (`claude -p`, decisión 0047): la mejor calidad, con
// la suscripción. Gasta el mismo cupo que los chats (ventana de 5 horas y
// tope semanal) y necesita un plan pago: el Free no trae Claude Code.

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { ProviderError, type CompletionRequest, type CompletionResult, type SummaryProvider } from "./types.ts";

export const CLAUDE_MODELS = ["sonnet", "haiku", "opus"] as const;
export const DEFAULT_CLAUDE_MODEL = "sonnet";

/** Los modelos de Claude leen mucho más; con esto cada llamada queda en un tamaño razonable. */
export const CLAUDE_CONTEXT = 180_000;

/** Tope de chats por tanda con `claude -p`, para no gastar el cupo sin darse cuenta. */
export const CLAUDE_MAX_PER_JOB = 25;

const CALL_TIMEOUT_MS = 10 * 60_000;
const STATUS_TIMEOUT_MS = 20_000;

/**
 * El ejecutable de Claude Code. En Windows, npm deja un claude.cmd que llama a
 * claude.exe: se usa el .exe directo, porque un .cmd necesita la consola de
 * comandos y ahí los argumentos con comillas y saltos de línea se rompen.
 * MNEMO_CLAUDE_BIN lo cambia.
 */
export function findClaude(): string | null {
  const forced = process.env["MNEMO_CLAUDE_BIN"]?.trim();
  if (forced) return forced;
  const dirs = (process.env["PATH"] ?? "").split(delimiter).filter(Boolean);
  if (process.platform !== "win32") {
    return dirs.map((d) => join(d, "claude")).find((p) => existsSync(p)) ?? null;
  }
  for (const dir of dirs) {
    const exe = join(dir, "claude.exe");
    if (existsSync(exe)) return exe;
    const cmd = join(dir, "claude.cmd");
    if (!existsSync(cmd)) continue;
    const target = /"%dp0%\\([^"]+\.exe)"/i.exec(readFileSync(cmd, "utf8"))?.[1];
    if (target && existsSync(join(dir, target))) return join(dir, target);
  }
  return null;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Corre un programa con lo que se le pasa por la entrada estándar. Las pruebas pasan uno falso. */
export type Runner = (bin: string, args: string[], input: string, options: { signal?: AbortSignal; timeoutMs: number }) => Promise<RunResult>;

export const runProcess: Runner = (bin, args, input, { signal, timeoutMs }) =>
  new Promise((resolve, reject) => {
    // Sin ANTHROPIC_API_KEY: con ella, Claude Code cobraría por API en vez de usar el plan.
    const env = { ...process.env };
    delete env["ANTHROPIC_API_KEY"];
    const child = spawn(bin, args, {
      // Una carpeta neutra: que no lea el CLAUDE.md de ningún proyecto.
      cwd: tmpdir(),
      env,
      windowsHide: true,
      ...(signal ? { signal } : {}),
      timeout: timeoutMs,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.on("error", () => {});
    child.stdin.end(input, "utf8");
  });

export interface ClaudeStatus {
  /** No está instalado (o no se encontró). */
  missing: boolean;
  loggedIn: boolean;
  /** 'claude.ai' con el plan; otra cosa es una API key o un proveedor externo. */
  authMethod: string | null;
  /** pro, max, team, enterprise, free… */
  plan: string | null;
}

/** Cómo tiene la sesión Claude Code: `claude auth status --json`. */
export async function claudeStatus(run: Runner = runProcess, bin = findClaude()): Promise<ClaudeStatus> {
  const none: ClaudeStatus = { missing: true, loggedIn: false, authMethod: null, plan: null };
  if (!bin) return none;
  try {
    const r = await run(bin, ["auth", "status", "--json"], "", { timeoutMs: STATUS_TIMEOUT_MS });
    const body = JSON.parse(r.stdout) as { loggedIn?: boolean; authMethod?: string; subscriptionType?: string; planTier?: string };
    return {
      missing: false,
      loggedIn: body.loggedIn === true,
      authMethod: body.authMethod ?? null,
      plan: body.subscriptionType ?? body.planTier ?? null,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return none;
    return { missing: false, loggedIn: false, authMethod: null, plan: null };
  }
}

/** Por qué no se puede usar, o null si se puede. */
export function claudeUnavailableReason(status: ClaudeStatus): string | null {
  if (status.missing) return "No se encontró Claude Code en esta PC. Se instala con: npm install -g @anthropic-ai/claude-code";
  if (!status.loggedIn) return "Claude Code no tiene una sesión iniciada. Iniciala con tu plan: claude auth login";
  if (status.authMethod !== "claude.ai") {
    return "Claude Code está usando una API key, que cobra por uso. Para usar tu plan, iniciá sesión con: claude auth login";
  }
  if (!status.plan || status.plan === "free") return "El plan Free no incluye Claude Code: hace falta Pro o superior.";
  return null;
}

/** Aviso para mostrar al elegirlo. */
export function claudeNotice(status: ClaudeStatus): string {
  const plan = status.plan ? status.plan[0]!.toUpperCase() + status.plan.slice(1) : "pago";
  return `Plan ${plan}: gasta el mismo cupo que tus chats con Claude (el de 5 horas y el semanal). Hasta ${CLAUDE_MAX_PER_JOB} chats por tanda.`;
}

export interface ClaudeOptions {
  model?: string;
  bin?: string;
  run?: Runner;
}

export function createClaudeCodeProvider(options: ClaudeOptions = {}): SummaryProvider {
  const model = options.model ?? DEFAULT_CLAUDE_MODEL;
  const run = options.run ?? runProcess;

  async function complete(request: CompletionRequest): Promise<CompletionResult> {
    const bin = options.bin ?? findClaude();
    if (!bin) throw new ProviderError("No se encontró Claude Code en esta PC.", { fatal: true });
    const args = [
      "-p",
      "--output-format",
      "json",
      // Que no quede como una sesión más: la lectura en vivo la importaría como chat.
      "--no-session-persistence",
      // Sin CLAUDE.md, hooks, MCP ni complementos, y sin herramientas: solo responde.
      "--safe-mode",
      "--tools",
      "",
      "--model",
      model,
      "--system-prompt",
      request.system,
    ];
    let r: RunResult;
    try {
      r = await run(bin, args, request.prompt, { ...(request.signal ? { signal: request.signal } : {}), timeoutMs: CALL_TIMEOUT_MS });
    } catch (error) {
      if (request.signal?.aborted) throw error;
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ProviderError("No se encontró Claude Code en esta PC.", { fatal: true });
      throw new ProviderError(`No se pudo correr Claude Code: ${error instanceof Error ? error.message : String(error)}`);
    }
    let body: { is_error?: boolean; result?: string; usage?: { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number } } | null = null;
    try {
      body = JSON.parse(r.stdout);
    } catch {
      body = null;
    }
    if (!body || body.is_error || r.code !== 0) {
      throw explainFailure(body?.result || r.stderr.trim() || r.stdout.trim() || `terminó con código ${r.code}`);
    }
    const text = (body.result ?? "").trim();
    if (!text) throw new ProviderError("Claude Code devolvió una respuesta vacía.");
    const u = body.usage ?? {};
    return {
      text,
      inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      outputTokens: u.output_tokens ?? 0,
    };
  }

  return { id: "claude-code", model, contextTokens: CLAUDE_CONTEXT, complete };
}

/** Un error de Claude Code, explicado. El límite del plan y la falta de sesión frenan la tanda entera. */
export function explainFailure(message: string): ProviderError {
  const short = message.length > 300 ? `${message.slice(0, 300)}…` : message;
  if (/usage limit|limit reached|rate.?limit|weekly limit|session limit|\b429\b/i.test(message)) {
    return new ProviderError(`Llegaste al límite de uso de tu plan de Claude. Esperá a que se renueve o seguí con Ollama. (${short})`, { fatal: true });
  }
  if (/log ?in|logged out|not authenticated|authentication|oauth|credential|subscription|\b401\b|\b403\b/i.test(message)) {
    return new ProviderError(`Claude Code no pudo usar tu plan: ¿tenés la sesión iniciada con un plan pago (Pro o superior)? Si no, usá Ollama. (${short})`, { fatal: true });
  }
  return new ProviderError(`Claude Code falló: ${short}`);
}
