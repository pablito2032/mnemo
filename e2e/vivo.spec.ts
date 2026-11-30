import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Lectura en vivo de Claude Code (decisión 0044). Va contra su propia copia de
// la demo, que mira esta carpeta (playwright.config.ts). De entrada se ven 7 chats.

const projectDir = join("test-results/e2e-vivo/claude/projects", "C--Proyectos-vivo");
const session = join(projectDir, "sesion-vivo.jsonl");

const base = { isSidechain: false, cwd: "C:\\Proyectos\\vivo", sessionId: "sesion-vivo", version: "2.1.270" };
let clock = Date.parse("2026-10-29T12:00:00.000Z");
const line = (type: "user" | "assistant", uuid: string, parentUuid: string | null, text: string) =>
  JSON.stringify({
    ...base,
    type,
    uuid,
    parentUuid,
    timestamp: new Date((clock += 1000)).toISOString(),
    message:
      type === "user"
        ? { role: "user", content: text }
        : { id: `msg_${uuid}`, role: "assistant", model: "claude-opus-5", content: [{ type: "text", text }] },
  }) + "\n";

const count = (page: Page) => page.locator("header [aria-live]");
const chatList = (page: Page) => page.getByRole("navigation", { name: "Chats" });
const main = (page: Page) => page.getByRole("main");
const liveButton = (page: Page) => page.getByRole("button", { name: "En vivo", exact: true });

test("una sesión nueva aparece sola en la lista y el chat abierto sigue creciendo", async ({ page }) => {
  await page.goto("/");
  await expect(count(page)).toHaveText("7 chats");
  await expect(liveButton(page)).toHaveAttribute("aria-pressed", "true");

  mkdirSync(projectDir, { recursive: true });
  writeFileSync(session, line("user", "u1", null, "Armemos la lectura en vivo") + line("assistant", "a1", "u1", "Dale, arranco."));
  await expect(count(page)).toHaveText("8 chats");
  await chatList(page).getByRole("button", { name: /Armemos la lectura en vivo/ }).click();
  await expect(main(page)).toContainText("Dale, arranco.");

  appendFileSync(session, line("user", "u2", "a1", "¿Ya se ve?") + line("assistant", "a2", "u2", "Sí, sin recargar."));
  await expect(main(page)).toContainText("Sí, sin recargar.");
});

test("apagada no importa lo que cambia, y al prenderla se pone al día", async ({ page }) => {
  await page.goto("/");
  await expect(liveButton(page)).toHaveAttribute("aria-pressed", "true");
  await liveButton(page).click();
  await expect(liveButton(page)).toHaveAttribute("aria-pressed", "false");
  const before = await count(page).textContent();

  mkdirSync(projectDir, { recursive: true });
  writeFileSync(join(projectDir, "sesion-apagada.jsonl"), line("user", "u9", null, "Esto se escribe con la lectura apagada"));
  await page.waitForTimeout(2500);
  await expect(count(page)).toHaveText(before!);

  await liveButton(page).click();
  await expect(liveButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(chatList(page)).toContainText("Esto se escribe con la lectura apagada");
});
