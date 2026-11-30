import { expect, test } from "@playwright/test";

// Conector MCP (decisión 0055). El servidor de las pruebas no encuentra
// Claude Code y usa un Claude Desktop falso en una carpeta temporal
// (e2e/server.ts): nunca toca la configuración de esta PC.

test("el botón Conector conecta y desconecta Claude Desktop, y cambia el tope por respuesta", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Conector", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Conector de Mnemo" });
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  // Claude Code no está: se ofrece el comando para hacerlo a mano.
  const code = panel.getByRole("region", { name: "Claude Code" });
  await expect(code).toContainText("No instalado");
  await expect(code).toContainText("claude mcp add --scope user mnemo -- node");
  await expect(code.getByRole("button", { name: "Conectar" })).toHaveCount(0);

  const desktop = panel.getByRole("region", { name: "Claude Desktop" });
  await expect(desktop).toContainText("No conectado");
  await desktop.getByRole("button", { name: "Conectar" }).click();
  await expect(desktop).toContainText("Conectado.");
  await expect(desktop.getByRole("status")).toContainText("Cerrá Claude Desktop del todo");
  await expect(desktop.getByRole("button", { name: "Desconectar" })).toBeVisible();

  // El aviso queda aunque se cierre y se vuelva a abrir el panel, hasta cerrarlo.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Conector", exact: true }).click();
  await expect(desktop.getByRole("status")).toBeVisible();
  await desktop.getByRole("button", { name: "Cerrar el aviso" }).click();
  await expect(desktop.getByRole("status")).toHaveCount(0);

  await desktop.getByRole("button", { name: "Desconectar" }).click();
  await expect(desktop.getByRole("status")).toContainText("Desconectado.");
  await expect(desktop.getByRole("status")).toContainText("Respaldo:");
  await expect(desktop.getByRole("button", { name: "Conectar" })).toBeVisible();

  // El tope: fuera de rango avisa y vuelve al valor guardado.
  const pageTokens = panel.getByRole("textbox", { name: "Tope de tokens por respuesta del conector" });
  await expect(pageTokens).toHaveValue("8000");
  await pageTokens.fill("50000");
  await pageTokens.press("Enter");
  await expect(panel).toContainText("mcpPageTokens tiene que ser un número entero entre 1000 y 20000");
  await expect(pageTokens).toHaveValue("8000");
  await pageTokens.fill("12000");
  await pageTokens.press("Enter");
  await expect(panel).toContainText("Guardado");
  await page.reload();
  await page.getByRole("button", { name: "Conector", exact: true }).click();
  await expect(pageTokens).toHaveValue("12000");
  await pageTokens.fill("8000");
  await pageTokens.press("Enter");
  await expect(panel).toContainText("Guardado");
});
