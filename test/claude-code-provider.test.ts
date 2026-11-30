import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb } from "../src/db/connection.ts";
import {
  claudeStatus,
  claudeUnavailableReason,
  createClaudeCodeProvider,
  explainFailure,
  findClaude,
  type RunResult,
  type Runner,
} from "../src/summaries/claude-code.ts";
import { providerInfo } from "../src/summaries/providers.ts";
import { ProviderError } from "../src/summaries/types.ts";

/** Runner falso: anota cada llamada y responde lo que se le diga. */
function fakeRun(reply: (args: string[], input: string) => RunResult | Error) {
  const calls: { bin: string; args: string[]; input: string }[] = [];
  const run: Runner = async (bin, args, input) => {
    calls.push({ bin, args, input });
    const r = reply(args, input);
    if (r instanceof Error) throw r;
    return r;
  };
  return { run, calls };
}

const ok = (body: unknown): RunResult => ({ code: 0, stdout: JSON.stringify(body), stderr: "" });

describe("proveedor Claude Code", () => {
  it("llama a claude -p sin herramientas, sin guardar la sesión y con el chat por la entrada", async () => {
    const { run, calls } = fakeRun(() => ok({ is_error: false, result: "## Objetivo\n\nAlgo", usage: { input_tokens: 2, cache_creation_input_tokens: 100, output_tokens: 7 } }));
    const provider = createClaudeCodeProvider({ model: "haiku", bin: "claude.exe", run });
    const r = await provider.complete({ system: "Resumí.", prompt: "<chat>hola</chat>", maxTokens: 100 });
    expect(r).toEqual({ text: "## Objetivo\n\nAlgo", inputTokens: 102, outputTokens: 7 });
    const { args, input } = calls[0]!;
    expect(input).toBe("<chat>hola</chat>");
    expect(args.slice(0, 3)).toEqual(["-p", "--output-format", "json"]);
    expect(args).toContain("--no-session-persistence");
    expect(args).toContain("--safe-mode");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--model") + 1]).toBe("haiku");
    expect(args[args.indexOf("--system-prompt") + 1]).toBe("Resumí.");
    expect(provider).toMatchObject({ id: "claude-code", model: "haiku" });
  });

  it("el límite del plan y la falta de sesión frenan la tanda; otros errores no", async () => {
    const limit = createClaudeCodeProvider({ bin: "c", run: fakeRun(() => ({ code: 1, stdout: JSON.stringify({ is_error: true, result: "Claude AI usage limit reached|1763500000" }), stderr: "" })).run });
    const error = await limit.complete({ system: "s", prompt: "p", maxTokens: 1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).fatal).toBe(true);
    expect((error as Error).message).toContain("límite de uso de tu plan");

    expect(explainFailure("Invalid API key · Please run /login").fatal).toBe(true);
    expect(explainFailure("Invalid API key · Please run /login").message).toContain("plan pago");
    const other = explainFailure("Algo raro pasó");
    expect(other.fatal).toBe(false);
    expect(other.message).toBe("Claude Code falló: Algo raro pasó");
  });

  it("si no está instalado, lo dice", async () => {
    const enoent = Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });
    const provider = createClaudeCodeProvider({ bin: "no-existe", run: fakeRun(() => enoent).run });
    await expect(provider.complete({ system: "s", prompt: "p", maxTokens: 1 })).rejects.toThrow("No se encontró Claude Code");
    expect((await claudeStatus(fakeRun(() => enoent).run, "no-existe")).missing).toBe(true);
    expect((await claudeStatus(fakeRun(() => ok({})).run, null)).missing).toBe(true);
  });

  it("lee la sesión y explica por qué no se puede usar", async () => {
    const status = await claudeStatus(fakeRun(() => ok({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "pro" })).run, "c");
    expect(status).toEqual({ missing: false, loggedIn: true, authMethod: "claude.ai", plan: "pro" });
    expect(claudeUnavailableReason(status)).toBeNull();
    expect(claudeUnavailableReason({ ...status, loggedIn: false })).toContain("claude auth login");
    expect(claudeUnavailableReason({ ...status, authMethod: "api_key" })).toContain("API key");
    expect(claudeUnavailableReason({ ...status, plan: "free" })).toContain("plan Free");
  });

  it("aparece en los proveedores con su aviso y su tope", async () => {
    const db = openDb(":memory:");
    const noOllama = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const items = await providerInfo(db, { fetch: noOllama, claude: async () => ({ missing: false, loggedIn: true, authMethod: "claude.ai", plan: "pro" }) });
    const claude = items.find((p) => p.id === "claude-code")!;
    expect(claude).toMatchObject({ available: true, reason: null, model: "sonnet", maxPerJob: 25 });
    expect(claude.notice).toContain("Plan Pro");
    expect(items.find((p) => p.id === "ollama")).toMatchObject({ available: false });
    db.close();
  });
});

describe("findClaude", () => {
  const saved = { path: process.env["PATH"], bin: process.env["MNEMO_CLAUDE_BIN"] };
  let dir: string | null = null;
  afterEach(() => {
    process.env["PATH"] = saved.path;
    if (saved.bin === undefined) delete process.env["MNEMO_CLAUDE_BIN"];
    else process.env["MNEMO_CLAUDE_BIN"] = saved.bin;
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it("MNEMO_CLAUDE_BIN manda", () => {
    process.env["MNEMO_CLAUDE_BIN"] = "C:\\otro\\claude.exe";
    expect(findClaude()).toBe("C:\\otro\\claude.exe");
  });

  it.runIf(process.platform === "win32")("en Windows sigue el claude.cmd de npm hasta el .exe", () => {
    delete process.env["MNEMO_CLAUDE_BIN"];
    dir = mkdtempSync(join(tmpdir(), "mnemo-claude-"));
    const exe = join(dir, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
    mkdirSync(join(exe, ".."), { recursive: true });
    writeFileSync(exe, "");
    writeFileSync(join(dir, "claude.cmd"), '@ECHO off\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n');
    process.env["PATH"] = dir;
    expect(findClaude()).toBe(exe);
    process.env["PATH"] = join(dir, "vacia");
    expect(findClaude()).toBeNull();
  });
});
