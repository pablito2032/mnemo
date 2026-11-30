import { describe, expect, it } from "vitest";
import { parseConversation } from "../src/importers/claude-app/parse.ts";
import { branchedChat, oldChat } from "./fixtures/claude-app-export.ts";

describe("parseConversation", () => {
  const conversation = parseConversation(branchedChat);
  const byId = new Map(conversation.messages.map((m) => [m.externalId, m]));

  it("arma el texto desde los bloques e ignora el relleno del campo text", () => {
    expect(conversation.messages.some((m) => m.text.includes("not supported"))).toBe(false);
    expect(byId.get("m4:4")).toMatchObject({ role: "assistant", kind: "text", text: "Probá con 500 g de premezcla." });
  });

  it("toma como hilo principal la rama del mensaje más reciente", () => {
    const main = [...new Set(conversation.messages.filter((m) => m.inMainThread).map((m) => m.externalId.split(":")[0]))];
    expect(main).toEqual(["m3", "m5", "m6", "m7"]);
    expect(byId.get("m1:0")?.inMainThread).toBe(false);
    expect(byId.get("m4:4")?.inMainThread).toBe(false);
  });

  it("convierte cada tipo de bloque", () => {
    expect(byId.get("m3:adjunto0")).toMatchObject({ kind: "meta", text: "[adjunto: harinas.txt]\nHarina de arroz y fécula" });
    expect(byId.get("m3:0")).toMatchObject({ kind: "meta", text: "The current date is Thursday." });
    expect(byId.get("m3:2")).toMatchObject({ kind: "image", text: "[imagen: mesada.jpg]" });
    expect(byId.get("m4:0")).toMatchObject({ kind: "thinking", text: "Busco proporciones." });
    expect(byId.get("m5:0")).toMatchObject({ kind: "thinking", text: "Calculó la levadura.\nRevisó los tiempos." });
    expect(byId.has("m5:1")).toBe(false);
    expect(byId.get("m4:1")).toMatchObject({ kind: "tool_use", toolName: "web_search", text: '{"query":"pan sin tacc"}' });
    expect(byId.get("m4:2")).toMatchObject({
      kind: "tool_result",
      toolName: "web_search",
      text: "Pan sin TACC\nhttps://ejemplo.com/pan\nMezclar las harinas.",
    });
    expect(byId.has("m4:3")).toBe(false); // token_budget no aporta
    expect(byId.get("m4:5")).toMatchObject({ kind: "other" });
    expect(byId.get("m6:1")).toMatchObject({ kind: "meta", text: "[documento: manual-horno.pdf]" });
  });

  it("guarda el resumen de Claude, los archivos y el razonamiento recortado en metadata", () => {
    expect(conversation).toMatchObject({ title: "Receta de pan casero", projectPath: null });
    expect(conversation.metadata).toEqual({
      claudeSummary: branchedChat.summary,
      files: ["mesada.jpg", "harinas.txt"],
      thinkingTruncated: 1,
      thinkingHidden: 1,
    });
  });

  it("un chat viejo sin árbol es todo hilo principal y toma el título del primer mensaje", () => {
    const old = parseConversation(oldChat);
    expect(old.title).toBe("Explicame qué es una configuración regional");
    expect(old.messages.every((m) => m.inMainThread)).toBe(true);
    expect(old.messages.map((m) => m.text)).toEqual([
      "Explicame qué es una configuración regional",
      "Es el conjunto de formatos de un país.",
      "Gracias",
    ]);
    expect(old.metadata).toEqual({});
  });
});
