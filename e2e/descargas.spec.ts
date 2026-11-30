import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { writeExport } from "../test/fixtures/claude-app-export.ts";

// Vigilancia de Descargas (decisión 0045). Va contra su propia copia de la
// demo, que mira esta carpeta (playwright.config.ts). De entrada se ven 7 chats.

const downloads = "test-results/e2e-descargas/Descargas";

test("una exportación que llega a Descargas se importa sola cuando están todas las partes", async ({ page }) => {
  const staging = mkdtempSync(join(tmpdir(), "mnemo-e2e-export-"));
  writeExport(staging);
  const download = (...names: string[]) => {
    for (const n of names) copyFileSync(join(staging, n), join(downloads, n));
  };

  try {
    await page.goto("/");
    await expect(page.locator("header span[aria-live]")).toHaveText("7 chats");
    await page.getByRole("button", { name: "Descargas", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Exportación de Claude" });
    await expect(panel).toContainText("Esperando una exportación");
    // El panel entra entero en la pantalla (se desplegaba hacia la izquierda y se cortaba).
    const box = (await panel.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    await expect(panel.getByRole("checkbox")).toBeChecked();
    await expect(panel.getByRole("radio", { name: /Moverlos/ })).toBeChecked();

    // Copiar: los originales quedan en Descargas. La opción se marca cuando el servidor la confirma.
    await panel.getByRole("radio", { name: /Copiarlos/ }).click();
    await expect(panel.getByRole("radio", { name: /Copiarlos/ })).toBeChecked();

    download("manifest-prueba.json", "projects-000.zip");
    await expect(panel).toContainText("llegaron 1 de 4 partes", { timeout: 15_000 });
    await expect(panel).toContainText("Faltan conversations-000.zip, frames-000.zip, light_metadata-000.zip");
    await expect(panel.getByRole("button", { name: "Importar ahora con lo que hay" })).toBeVisible();

    download("conversations-000.zip", "frames-000.zip", "light_metadata-000.zip");
    await expect(panel).toContainText("2 chats nuevos", { timeout: 15_000 });
    await expect(panel).toContainText("Copiada a");
    await expect(page.locator("header span[aria-live]")).toHaveText("9 chats");

    // Período (decisión 0060): se deduce del chat más viejo y se corrige desde el panel.
    const period = panel.getByTestId("periodo-exportacion");
    await expect(period).toContainText("(deducido)");
    await period.getByText("Corregir el período").click();
    await expect(period.getByRole("button", { name: "Deducirlo" })).toBeHidden();
    await expect(period.getByRole("button", { name: "Desde esa fecha" })).toBeDisabled();
    page.once("dialog", (d) => void d.accept());
    await period.getByRole("button", { name: "Era completa" }).click();
    await expect(period).toContainText("Tomada como completa (indicado).");
    await period.getByRole("button", { name: "Deducirlo" }).click();
    await expect(period).toContainText("(deducido)");

    // El panel se cierra con Escape.
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
});
