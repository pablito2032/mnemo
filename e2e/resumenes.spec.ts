import { expect, test, type Page } from "@playwright/test";

// Resúmenes (decisiones 0047 a 0050), contra el Ollama falso de e2e/server.ts.
// Guardan resúmenes, arman paquetes y cambian ajustes: van contra su propia
// copia de la demo (puerto 4184), para no pisar a paquetes.spec.ts.

const chatList = (page: Page) => page.getByRole("navigation", { name: "Chats" });
const main = (page: Page) => page.getByRole("main");
const section = (page: Page) => main(page).getByRole("region", { name: "Resúmenes" });
// El menú "Resúmenes ▾" del encabezado del chat (decisión 0066).
const summaryMenu = (page: Page) => main(page).getByRole("button", { name: /^Resúmenes/ });
const menuItem = async (page: Page, name: RegExp | string) => {
  await summaryMenu(page).click();
  return main(page).getByRole("menuitem", { name });
};
const panel = (page: Page) => page.getByRole("complementary", { name: "Paquete de memoria" });
const items = (page: Page) => panel(page).getByRole("region", { name: "Chats del paquete" }).getByRole("listitem");
const openChat = async (page: Page, title: string) => {
  await chatList(page).getByRole("button", { name: new RegExp(title) }).first().click();
  await expect(main(page).getByRole("heading", { name: title })).toBeVisible();
};

test("resume un chat eligiendo el proveedor, lo muestra y se corrige a mano", async ({ page }) => {
  await page.goto("/");
  await openChat(page, "Diseño del visor");
  await expect(await menuItem(page, /^Resumen/)).toContainText("no hay");
  await main(page).getByRole("menuitem", { name: "Resumir…" }).click();
  const dialog = page.getByRole("dialog", { name: "Resumir" });
  await expect(dialog).toContainText("Ollama, en esta PC");
  await expect(dialog).toContainText(/Se manda 1 chat, unos \d+ tokens/);
  // Claude Code no está en la PC de las pruebas: se ve, con el motivo, pero no se puede elegir.
  await expect(dialog.getByRole("radio", { name: /Claude Code/ })).toBeDisabled();
  await expect(dialog.getByRole("radio", { name: /Ollama/ })).toBeChecked();
  await dialog.getByRole("combobox").selectOption("falso:1b");
  await dialog.getByRole("button", { name: "Resumir", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // Mientras resume, el aviso de la cabecera y la sección lo dicen.
  await expect(summaryMenu(page)).toContainText("1 listo");
  await expect(section(page)).toContainText("Resumen falso de Diseño del visor.");
  await expect(section(page)).toContainText("Con falso:1b");
  await expect(page.locator('[aria-controls="panel-resumenes"]')).toBeVisible();

  // Corregido a mano.
  await section(page).getByRole("button", { name: "Editar" }).click();
  await section(page).getByLabel("Texto del resumen").fill("## Objetivo\n\nMover al jugador con física propia.");
  await section(page).getByRole("button", { name: "Guardar" }).click();
  await expect(section(page)).toContainText("Mover al jugador con física propia.");
  await expect(await menuItem(page, /^Resumen/)).toContainText("editado");
  await page.keyboard.press("Escape");

  // "Solo lo útil" se escribe aparte.
  await (await menuItem(page, /^Solo lo útil/)).click();
  await expect(section(page)).toContainText("Todavía no hay");
});

test("en el paquete, cada chat elige su modo y los que faltan se resumen desde ahí", async ({ page }) => {
  await page.goto("/");
  await openChat(page, "Viaje a Mendoza");
  await main(page).getByRole("button", { name: "+ Paquete" }).click();
  await expect(items(page)).toHaveCount(1);

  await panel(page).getByLabel("Cómo va “Viaje a Mendoza”").selectOption("useful");
  await expect(items(page).first()).toContainText("sin resumen: va completo");
  const warning = panel(page).getByText(/en “Solo lo útil” sin resumen al día/);
  await expect(warning).toBeVisible();

  await panel(page).getByRole("button", { name: "Resumirlo…" }).click();
  const dialog = page.getByRole("dialog", { name: "Resumir" });
  // Desde el paquete el modo viene dado.
  await expect(dialog).toContainText("Modo: Solo lo útil");
  await dialog.getByRole("button", { name: "Resumir", exact: true }).click();

  await expect(warning).toHaveCount(0);
  await expect(items(page).first()).not.toContainText("sin resumen");

  // El avance de la tanda se ve en el panel (decisión 0056); cerrar el aviso ahí lo cierra también en la cabecera.
  const progress = panel(page).getByRole("status", { name: "Avance de los resúmenes" });
  await expect(progress).toContainText("Tanda terminada: 1 de 1");
  await expect(progress).toContainText("1 resumido");
  await expect(page.locator('[aria-controls="panel-resumenes"]')).toBeVisible();
  await progress.getByRole("button", { name: "Cerrar aviso" }).click();
  await expect(progress).toHaveCount(0);
  await expect(page.locator('[aria-controls="panel-resumenes"]')).toHaveCount(0);

  await panel(page).getByRole("button", { name: "Ver texto" }).click();
  const text = page.getByRole("dialog", { name: "Texto del paquete" });
  await expect(text).toContainText("· Solo lo útil");
  await expect(text).toContainText("### Decisiones");
  await expect(text).toContainText("Lo útil de Viaje a Mendoza");
  await expect(text).toContainText("Todos van resumidos.");
  await expect(text).not.toContainText("get_chat");
  await text.press("Escape");
  await expect(text).toBeHidden();

  // Híbrido (decisión 0054): la casilla suma la línea para traer el chat entero.
  const onDemand = panel(page).getByLabel("Además del resumen, el chat entero a mano para “Viaje a Mendoza”");
  await onDemand.check();
  await expect(onDemand).toBeChecked();
  await expect(items(page).first()).toContainText(/\+ entero\s*~\d/);
  await panel(page).getByRole("button", { name: "Ver texto" }).click();
  await expect(text).toContainText("Si tenés el conector de Mnemo");
  await expect(text).toContainText(/get_chat id=\d+: preguntame antes de traerlo/);
  await text.press("Escape");

  // En "Completo" la casilla no se ve.
  await panel(page).getByLabel("Cómo va “Viaje a Mendoza”").selectOption("full");
  await expect(onDemand).toHaveCount(0);
});

test("el proveedor compatible con OpenAI se configura en el diálogo y avisa que los chats salen de la PC", async ({ page }) => {
  await page.goto("/");
  await openChat(page, "Charla sobre SQLite y Postgres");
  await (await menuItem(page, "Resumir…")).click();
  const dialog = page.getByRole("dialog", { name: "Resumir" });

  // Sin configurar se puede elegir igual, para configurarlo; "Resumir" queda deshabilitado.
  await dialog.getByRole("radio", { name: /API compatible con OpenAI/ }).check();
  await expect(dialog).toContainText("Falta configurarlo");
  await expect(dialog.getByRole("button", { name: "Resumir", exact: true })).toBeDisabled();

  const config = dialog.getByRole("group", { name: "Configuración del servicio" });
  await config.getByLabel("Servicio", { exact: true }).selectOption("custom");
  // Una dirección que no existe: la prueba no manda nada a internet.
  await config.getByLabel("Dirección del servicio").fill("https://servicio.invalid/v1");
  await config.getByLabel("Clave del servicio").fill("clave-de-prueba");
  await config.getByLabel("Modelo del servicio").fill("modelo-falso");
  await config.getByRole("button", { name: "Guardar configuración" }).click();

  await expect(dialog).toContainText("Los chats salen de tu PC hacia servicio.invalid.");
  const start = dialog.getByRole("button", { name: "Resumir", exact: true });
  await expect(start).toBeDisabled();
  await dialog.getByLabel("Entiendo que estos chats salen de mi PC.").check();
  await expect(start).toBeEnabled();
  await page.keyboard.press("Escape");
});

test("el resumen que hizo Claude vino con la exportación y se traduce al idioma de los resúmenes", async ({ page }) => {
  await page.goto("/");
  await openChat(page, "Charla sobre SQLite y Postgres");
  await expect(summaryMenu(page)).toContainText("1 listo");
  await (await menuItem(page, /^Resumen/)).click();
  await expect(section(page)).toContainText("Hecho por Claude (vino en la exportación)");
  await expect(section(page)).toContainText("The person asked when Postgres is a better fit than SQLite.");

  await section(page).getByRole("button", { name: "Traducir al español" }).click();
  const dialog = page.getByRole("dialog", { name: "Traducir" });
  await expect(dialog).toContainText("Con qué traducir:");
  // Sin estimación ni "Regenerar": es una sola llamada.
  await expect(dialog).not.toContainText("Regenerar");
  await dialog.getByRole("combobox").selectOption("falso:1b");
  await dialog.getByRole("button", { name: "Traducir", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await expect(section(page)).toContainText("Traducción falsa.");
  await expect(section(page)).toContainText("traducido con falso:1b");
  await expect(section(page).getByRole("button", { name: /^Traducir/ })).toHaveCount(0);
});
