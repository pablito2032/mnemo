import { expect, test, type Page } from "@playwright/test";

// Ocultar chats y ponerles etiquetas (decisiones 0038 y 0039). Cambian la base,
// así que van contra su propia copia de la demo y de a una (playwright.config.ts).
// De entrada se ven 7 chats; "Planilla de gastos" está oculto.

const count = (page: Page) => page.locator("header [aria-live]");
const chatList = (page: Page) => page.getByRole("navigation", { name: "Chats" });
const main = (page: Page) => page.getByRole("main");
const row = (page: Page, title: string) => chatList(page).getByRole("listitem").filter({ hasText: title });
const openChat = async (page: Page, title: string) => {
  await chatList(page).getByRole("button", { name: new RegExp(title) }).click();
  await expect(main(page).getByRole("heading", { name: title })).toBeVisible();
};
const addTag = async (page: Page, name: string) => {
  await main(page).getByRole("button", { name: "+ Etiqueta" }).click();
  await main(page).getByLabel("Nombre de la etiqueta").fill(name);
  await main(page).getByLabel("Nombre de la etiqueta").press("Enter");
};
const chatTags = (page: Page) => main(page).getByRole("group", { name: "Etiquetas del chat" });

test("oculta un chat desde el chat y lo vuelve a mostrar desde el filtro", async ({ page }) => {
  await page.goto("/");
  await expect(count(page)).toHaveText("7 chats");
  await openChat(page, "Física del jugador");

  await main(page).getByRole("button", { name: "Más acciones sobre el chat" }).click();
  await main(page).getByRole("menuitem", { name: "Ocultar chat" }).click();
  await expect(main(page)).toContainText("Ocultaste este chat");
  // La fila queda hasta recargar, marcada, para poder deshacerlo.
  await expect(row(page, "Física del jugador")).toContainText("oculto");

  await page.goto("/");
  await expect(count(page)).toHaveText("6 chats");
  await expect(row(page, "Física del jugador")).toHaveCount(0);

  await page.getByRole("button", { name: "Filtros" }).click();
  await page.getByRole("radiogroup", { name: "Ocultos" }).getByRole("radio", { name: "Solo" }).click();
  await expect(page).toHaveURL(/hidden=only/);
  await expect(count(page)).toHaveText("2 chats filtrados");
  await openChat(page, "Física del jugador");
  await main(page).getByRole("button", { name: "Volver a mostrarlo" }).click();
  await expect(main(page)).not.toContainText("Ocultaste este chat");

  await page.goto("/");
  await expect(count(page)).toHaveText("7 chats");
});

test("pone etiquetas, filtra por ellas y las renombra y borra", async ({ page }) => {
  await page.goto("/");
  await openChat(page, "Receta de pan");
  await addTag(page, "Cocina");
  await expect(chatTags(page)).toContainText("Cocina");
  await expect(row(page, "Receta de pan").getByLabel("Etiquetas")).toHaveText("Cocina");

  // En otro chat, la etiqueta que ya existe aparece para elegirla, aunque se escriba distinto.
  await openChat(page, "Base de datos con SQLite");
  await main(page).getByRole("button", { name: "+ Etiqueta" }).click();
  await main(page).getByLabel("Nombre de la etiqueta").fill("coc");
  await expect(main(page).getByRole("option")).toHaveText(["Cocina1", "Crear “coc”"]);
  await main(page).getByRole("option", { name: /Cocina/ }).click();
  await addTag(page, "Trabajo");
  await expect(chatTags(page)).toContainText("Cocina×Trabajo×");

  await page.getByRole("button", { name: "Filtros" }).click();
  const filter = page.getByRole("group", { name: "Etiquetas", exact: true });
  await filter.getByRole("button", { name: /^Cocina/ }).click();
  await expect(count(page)).toHaveText("2 chats filtrados");
  await filter.getByRole("button", { name: /^Trabajo/ }).click();
  await expect(count(page)).toHaveText("1 chat filtrado");
  await expect(page).toHaveURL(/tags=\d+%2C\d+/);
  await filter.getByRole("button", { name: "Sin etiqueta" }).click();
  await expect(count(page)).toHaveText("5 chats filtrados");
  await filter.getByRole("button", { name: "Sin etiqueta" }).click();

  // Renombrar se ve en la lista y en el chat sin recargar.
  await filter.getByRole("button", { name: "Editar" }).click();
  await filter.getByLabel("Nombre de la etiqueta Cocina").fill("Recetas");
  await filter.getByLabel("Nombre de la etiqueta Cocina").press("Enter");
  await expect(row(page, "Receta de pan").getByLabel("Etiquetas")).toHaveText("Recetas");
  await expect(chatTags(page)).toContainText("Recetas×Trabajo×");

  await filter.getByRole("button", { name: "Borrar la etiqueta Recetas" }).click();
  await filter.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(row(page, "Receta de pan").getByLabel("Etiquetas")).toHaveCount(0);
  await expect(chatTags(page)).not.toContainText("Recetas");

  await chatTags(page).getByRole("button", { name: "Sacar la etiqueta Trabajo" }).click();
  await expect(chatTags(page)).not.toContainText("Trabajo");
});
