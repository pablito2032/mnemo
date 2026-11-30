import { describe, expect, it } from "vitest";
import { PASTE_END, PASTE_START } from "../src/core/pasted.ts";
import { parseSession } from "../src/importers/claude-code/parse.ts";
import { sessionJsonl } from "./fixtures/claude-code-session.ts";

describe("parseSession (Claude Code)", () => {
  const { conversation, invalidLines } = parseSession("sesion-1", sessionJsonl);
  const byUuid = (uuid: string) => conversation.messages.filter((m) => m.externalId.startsWith(`${uuid}:`));

  it("lee los datos de la sesión", () => {
    expect(conversation.source).toBe("claude-code");
    expect(conversation.externalId).toBe("sesion-1");
    expect(conversation.title).toBe("Demo: configuración");
    expect(conversation.projectPath).toBe("C:\\Proyectos\\demo");
    expect(conversation.createdAt).toBe("2026-10-01T12:00:01.000Z");
    expect(conversation.metadata).toMatchObject({ continuedIn: "sesion-2", models: ["claude-opus-5"], gitBranch: "main" });
  });

  it("ignora la última línea cortada y el estado interno", () => {
    expect(invalidLines).toBe(1);
    expect(conversation.messages.some((m) => m.externalId.startsWith("att1"))).toBe(false);
    expect(byUuid("s2")).toHaveLength(0); // turn_duration no tiene texto
  });

  it("marca cada mensaje con su tipo", () => {
    const kinds = Object.fromEntries(conversation.messages.map((m) => [m.externalId, m.kind]));
    expect(kinds).toMatchObject({
      "u1:0": "text",
      "a1:0": "thinking",
      "a2:0": "text",
      "a3:0": "tool_use",
      "u2:0": "tool_result",
      "s0:0": "system",
      "s1:0": "system",
      "u5:0": "compact_summary",
      "u6:0": "meta",
      "u7:0": "command",
      "u8:0": "text",
      "u8:1": "image",
    });
  });

  it("asocia cada resultado con su herramienta", () => {
    const [toolUse] = byUuid("a3");
    const [toolResult] = byUuid("u2");
    expect(toolUse).toMatchObject({ toolName: "Bash", text: '{"command":"ls"}' });
    expect(toolResult).toMatchObject({ toolName: "Bash", text: "package.json\nsrc" });
  });

  it("incluye las herramientas en paralelo en el hilo principal", () => {
    expect(byUuid("a3b")[0]).toMatchObject({ toolName: "Read", inMainThread: true });
    expect(byUuid("u2b")[0]).toMatchObject({ toolName: "Read", inMainThread: true });
  });

  it("separa la rama abandonada y cruza la compactación", () => {
    const offThread = conversation.messages.filter((m) => !m.inMainThread).map((m) => m.externalId);
    expect(offThread).toEqual(["u3:0", "a5:0"]);
    expect(byUuid("u1")[0]?.inMainThread).toBe(true);
  });

  it("no guarda el binario de las imágenes", () => {
    expect(byUuid("u8")[1]?.text).toBe("[imagen image/png]");
  });

  it("sin nombre ni título, usa el primer mensaje del usuario", () => {
    const line = JSON.stringify({ type: "user", uuid: "x", parentUuid: null, message: { role: "user", content: "a ".repeat(100) } });
    const { conversation: c } = parseSession("s", line);
    expect(c.title).toHaveLength(80);
    expect(c.title?.endsWith("…")).toBe(true);
  });

  const session = (...contents: unknown[]) =>
    contents
      .map((content, i) =>
        JSON.stringify({ type: "user", uuid: `u${i}`, parentUuid: i ? `u${i - 1}` : null, message: { role: "user", content } }),
      )
      .join("\n");

  it("no toma como diálogo los avisos de tareas ni los `!`", () => {
    const { messages } = parseSession(
      "s",
      session(
        "<task-notification><task-id>x</task-id><summary>listo</summary></task-notification>",
        "<bash-input>git status</bash-input>",
        [{ type: "text", text: "<bash-stdout>ok</bash-stdout><bash-stderr></bash-stderr>" }],
        '<pasted_content id="1">\nhola\n</pasted_content id="1">',
      ),
    ).conversation;
    expect(messages.map((m) => m.kind)).toEqual(["system", "command", "command", "text"]);
    expect(messages[3]?.text).toBe(`${PASTE_START}\nhola\n${PASTE_END}`);
  });

  describe("título desde el primer mensaje, sin etiquetas", () => {
    const titleOf = (...contents: unknown[]) => parseSession("s", session(...contents)).conversation.title;

    it("saca la etiqueta del texto pegado", () => {
      expect(titleOf('\n\n<pasted_content id="89f0">\nRespuestas: 1. Acepto\n</pasted_content>')).toBe("Respuestas: 1. Acepto");
    });

    it("muestra un `!` como comando de consola", () => {
      expect(titleOf("<bash-input>adb connect 192.168.0.3:37999</bash-input>")).toBe("! adb connect 192.168.0.3:37999");
    });

    it("saltea avisos de tareas y salidas de consola", () => {
      expect(
        titleOf(
          "<task-notification><task-id>x</task-id><summary>listo</summary></task-notification>",
          "<bash-stdout>ok</bash-stdout><bash-stderr></bash-stderr>",
          "Ahora sí",
        ),
      ).toBe("Ahora sí");
    });

    it("usa un comando con argumentos, pero no uno sin ellos", () => {
      const clear = "<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>";
      const implement = "<command-message>implement</command-message>\n<command-name>/implement</command-name>\n<command-args>005-stock</command-args>";
      const notification = "<task-notification><task-id>x</task-id></task-notification>";
      expect(titleOf(clear, implement, notification)).toBe("/implement 005-stock");
    });
  });
});
