import { expect, test, type Page } from "@playwright/test";
import { tmpdir } from "node:os";

// Paquetes de memoria (decisión 0040). Cambian la base, así que van con las
// pruebas de organizar, contra su propia copia de la demo.

const chatList = (page: Page) => page.getByRole("navigation", { name: "Chats" });
const main = (page: Page) => page.getByRole("main");
const panel = (page: Page) => page.getByRole("complementary", { name: "Paquete de memoria" });
const items = (page: Page) => panel(page).getByRole("region", { name: "Chats del paquete" }).getByRole("listitem");
const openChat = async (page: Page, title: string) => {
  await chatList(page).getByRole("button", { name: new RegExp(title) }).first().click();
  await expect(main(page).getByRole("heading", { name: title })).toBeVisible();
};
// El nombre se ve en el selector y se cambia con ✎ (decisión 0066).
const packName = (page: Page) => panel(page).getByLabel("Paquete elegido").locator("option:checked");
const rename = async (page: Page, name: string) => {
  await panel(page).getByRole("button", { name: "Renombrar el paquete" }).click();
  await panel(page).getByLabel("Nombre del paquete").fill(name);
  await panel(page).getByLabel("Nombre del paquete").press("Enter");
};
// Las opciones van plegadas en "Opciones".
const openOptions = async (page: Page) => {
  const options = panel(page).getByRole("region", { name: "Opciones del paquete" });
  if (!(await options.isVisible())) await panel(page).getByText("Opciones", { exact: true }).click();
  await expect(options).toBeVisible();
};
const links = (page: Page) => page.evaluate(() => (window as { __mnemoLinks?: string[] }).__mnemoLinks ?? []);

test.beforeEach(async ({ page }) => {
  // Los links claude:// se anotan en vez de abrirse (PackPanel.tsx).
  await page.addInitScript(() => {
    (window as { __mnemoLinks?: string[] }).__mnemoLinks = [];
  });
});

test("arma un paquete, lo ordena, lo mide y lo entrega por link y por archivo", async ({ page }) => {
  await page.goto("/");
  await openChat(page, "Receta de pan");

  // Sin paquete elegido, "+ Paquete" arma uno con el nombre del chat.
  await main(page).getByRole("button", { name: "+ Paquete" }).click();
  await expect(packName(page)).toHaveText(/^Receta de pan/);
  await expect(items(page)).toHaveCount(1);
  await expect(main(page).getByRole("button", { name: "✓ En el paquete" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Paquete\s*1$/ })).toBeVisible();

  // Con el panel abierto, cada fila tiene su botón.
  await chatList(page).getByRole("button", { name: "Sumar “Base de datos con SQLite” al paquete" }).click();
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).nth(1)).toContainText("Base de datos con SQLite");
  await panel(page).getByRole("button", { name: "Subir “Base de datos con SQLite”" }).click();
  await expect(items(page).first()).toContainText("Base de datos con SQLite");

  await rename(page, "Cocina y datos");
  await expect(panel(page).getByLabel("Paquete elegido")).toContainText("Cocina y datos (2)");
  await panel(page).getByPlaceholder(/Por ejemplo/).fill("Quiero una receta con harina integral");
  await panel(page).getByPlaceholder(/Por ejemplo/).blur();

  await expect(panel(page).getByRole("region", { name: "Medidor de contexto" })).toContainText("Entra holgado");
  await expect(panel(page).getByRole("region", { name: "Medidor de contexto" })).toContainText("Entra en el link");

  await panel(page).getByRole("button", { name: "Ver texto" }).click();
  const dialog = page.getByRole("dialog", { name: "Texto del paquete" });
  await expect(dialog).toContainText("# Memoria: Cocina y datos");
  await expect(dialog).toContainText("## 1. Base de datos con SQLite");
  await expect(dialog).toContainText("Quiero una receta con harina integral");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await panel(page).getByRole("button", { name: "Abrir con el texto" }).click();
  await expect(panel(page).getByRole("status")).toContainText("Se abrió un chat nuevo");
  const [link] = await links(page);
  expect(link?.startsWith("claude://claude.ai/new?q=")).toBe(true);
  expect(decodeURIComponent(link ?? "")).toContain("# Memoria: Cocina y datos");

  await panel(page).getByRole("button", { name: "Guardar .md y abrir" }).click();
  await expect(panel(page).getByRole("status")).toContainText(/Guardado en .*Mnemo - Cocina y datos - .*\.md/);
  expect(decodeURIComponent((await links(page))[1] ?? "")).toContain("Te adjunto Mnemo - Cocina y datos");
  await expect(panel(page)).toContainText("Usado 2 veces");

  // Claude Code en la terminal (decisión 0041): pide una carpeta que exista.
  // Con MNEMO_NO_REVEAL el servidor no abre ninguna terminal.
  await openOptions(page);
  await panel(page).getByRole("radio", { name: "Code (terminal)" }).click();
  const folder = panel(page).getByLabel("Carpeta:");
  await expect(folder).toContainText("(recomendada)");
  await expect(panel(page).getByRole("button", { name: "Guardar .md y abrir" })).toHaveCount(0);
  await expect(panel(page).getByRole("region", { name: "Medidor de contexto" })).not.toContainText("link");
  await folder.selectOption("custom");
  await panel(page).getByLabel("Carpeta de la sesión").fill(tmpdir());
  await panel(page).getByLabel("Carpeta de la sesión").press("Enter");
  await panel(page).getByRole("button", { name: "Abrir en la terminal" }).click();
  await expect(panel(page).getByRole("status")).toContainText("Se abrió una terminal con Claude Code");
  expect(await links(page)).toHaveLength(2);

  // Caracteres por token (decisión 0043): con el doble, el medidor marca la mitad.
  // Es un ajuste general, así que vuelve a 2,3 para no cambiar las otras pruebas.
  const meterText = panel(page).getByRole("region", { name: "Medidor de contexto" }).locator("span.tabular-nums");
  const tokensShown = async () => Number((await meterText.textContent())?.match(/~([\d.]+)/)?.[1]?.replace(/\./g, ""));
  const before = await tokensShown();
  const ratio = panel(page).getByLabel("Caracteres por token");
  await expect(ratio).toHaveValue("2,3");
  await ratio.fill("4,6");
  await ratio.press("Enter");
  await expect.poll(tokensShown).toBe(Math.ceil(before / 2));
  await ratio.fill("2,3");
  await ratio.press("Enter");
  await expect.poll(tokensShown).toBe(before);

  // Sacar un chat desde el encabezado del chat abierto.
  await main(page).getByRole("button", { name: "✓ En el paquete" }).click();
  await expect(items(page)).toHaveCount(1);

  // El paquete y el panel se recuerdan al recargar.
  await page.reload();
  await expect(packName(page)).toHaveText(/^Cocina y datos/);

  await panel(page).getByRole("button", { name: "Borrar paquete" }).click();
  const confirmBox = page.getByRole("dialog", { name: "Borrar el paquete" });
  await expect(confirmBox).toContainText("¿Borrar el paquete “Cocina y datos”? Los chats no se tocan.");
  await confirmBox.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(confirmBox).toHaveCount(0);
  await expect(panel(page)).toContainText("Un paquete junta los chats");
});

test("la lista de paquetes borra varios a la vez y marca los vacíos", async ({ page }) => {
  await page.goto("/");
  await openChat(page, "Receta de pan");
  if (!(await panel(page).isVisible())) await page.getByRole("button", { name: /^Paquete/ }).click();
  for (const name of ["Limpiar uno", "Limpiar dos", "Limpiar vacío"]) {
    await panel(page).getByRole("button", { name: "+ Nuevo" }).click();
    await rename(page, name);
    await expect(panel(page).getByLabel("Paquete elegido")).toContainText(name);
    if (name !== "Limpiar vacío") await main(page).getByRole("button", { name: "+ Paquete" }).click();
  }

  await panel(page).getByRole("button", { name: "Paquetes…" }).click();
  const manager = page.getByRole("dialog", { name: "Paquetes" });
  const row = (name: string) => manager.getByRole("row").filter({ hasText: name });
  await expect(row("Limpiar vacío")).toContainText("vacío");
  await expect(row("Limpiar uno")).toContainText("nunca");

  // El atajo marca el vacío; se suma otro a mano.
  await manager.getByRole("button", { name: /Marcar los vacíos y sin usar/ }).click();
  await expect(manager.getByLabel("Marcar “Limpiar vacío”")).toBeChecked();
  await expect(manager.getByLabel("Marcar “Limpiar uno”")).not.toBeChecked();
  await manager.getByLabel("Marcar “Limpiar uno”").check();
  await manager.getByRole("button", { name: "Borrar 2 marcados" }).click();
  await expect(manager).toContainText("¿Borrar estos 2 paquetes? Los chats no se tocan.");
  await manager.getByRole("button", { name: "Borrar 2" }).click();
  await expect(manager).toContainText("Se borraron 2 paquetes.");
  await expect(row("Limpiar vacío")).toHaveCount(0);
  await expect(row("Limpiar uno")).toHaveCount(0);

  // Borrar uno con su botón, y abrir otro desde la lista.
  await expect(row("Limpiar dos")).toBeVisible();
  await manager.getByRole("button", { name: "Borrar “Limpiar dos”" }).click();
  await manager.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(manager).toContainText("Se borró un paquete.");
  await expect(row("Limpiar dos")).toHaveCount(0);
  await manager.press("Escape");
  await expect(manager).toHaveCount(0);
  // No quedó ningún paquete: el panel vuelve a la explicación.
  await expect(panel(page)).toContainText("Un paquete junta los chats");
});

test("cuando no entra, sugiere qué hacer y lo aplica con un clic", async ({ page }) => {
  await page.goto("/");
  await openChat(page, "Receta de pan");
  if (!(await panel(page).isVisible())) await page.getByRole("button", { name: /^Paquete/ }).click();
  await panel(page).getByRole("button", { name: "+ Nuevo" }).click();
  await rename(page, "Muy grande");
  for (const title of ["Receta de pan", "Base de datos con SQLite", "Diseño del visor"]) {
    await chatList(page).getByRole("button", { name: `Sumar “${title}” al paquete` }).click();
  }
  await expect(items(page)).toHaveCount(3);
  await openOptions(page);
  await panel(page).getByRole("radio", { name: "Todo" }).click();

  const advisor = panel(page).getByRole("region", { name: "Sugerencias para que entre" });
  await expect(advisor).toHaveCount(0);

  // Un límite chico para que no entre.
  await panel(page).getByLabel("Modelo:").selectOption("custom");
  await panel(page).getByLabel("Límite de contexto en tokens").fill("1000");
  await panel(page).getByLabel("Límite de contexto en tokens").press("Enter");
  await panel(page).getByLabel("Margen en porcentaje").fill("50");
  await panel(page).getByLabel("Margen en porcentaje").press("Enter");
  await expect(panel(page).getByRole("region", { name: "Medidor de contexto" })).toContainText("No entra");
  await expect(panel(page).getByRole("region", { name: "Medidor de contexto" })).toContainText("Abajo, sugerencias para que entre");
  await expect(advisor).toContainText(/Para que entre: sobran ~[\d.]+ tokens/);

  // Los chats de la demo son cortos: resumirlos no ahorra, así que sugiere sacarlos.
  await expect(advisor.getByRole("radiogroup", { name: "Resumir con" })).toBeVisible();
  await expect(advisor).toContainText("Sacar “");
  await advisor.getByRole("listitem").filter({ hasText: "Sacar “Receta de pan”" }).getByRole("button", { name: "Aplicar" }).click();
  await expect(items(page)).toHaveCount(2);

  await advisor.getByRole("button", { name: "Aplicar lo justo para que entre" }).click();
  await expect(advisor).toHaveCount(0);
  await expect(panel(page).getByRole("region", { name: "Medidor de contexto" })).not.toContainText("No entra");

  await panel(page).getByRole("button", { name: "Borrar paquete" }).click();
  await page.getByRole("dialog", { name: "Borrar el paquete" }).getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Borrar el paquete" })).toHaveCount(0);
});
