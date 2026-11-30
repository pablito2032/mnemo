import { expect, test, type Page } from "@playwright/test";

// Pantalla Temas (decisión 0058), contra el Ollama falso de e2e/server.ts: da
// un vector por las palabras de cada tema de la demo y nombra cada tema
// "Tema <título del chat más típico>". Crean etiquetas y paquetes: van contra
// su propia copia de la demo (puerto 4185), en orden, porque la primera agrupa.

test.describe.configure({ mode: "serial" });

const main = (page: Page) => page.getByRole("main");
const suggested = (page: Page) => main(page).getByRole("region", { name: "Temas sugeridos" });
const accepted = (page: Page) => main(page).getByRole("region", { name: "Temas aceptados" });
const card = (page: Page, name: string) => suggested(page).getByRole("article", { name, exact: true });
const toast = (page: Page) => page.getByRole("status", { name: "Aviso" });
const panel = (page: Page) => page.getByRole("complementary", { name: "Paquete de memoria" });
const q = (s: string) => `“${s}”`;

const HUERTA = "Tema Huerta en el balcón";
const VISOR = "Tema Diseño del visor";
const BASE = "Tema Base de datos con SQLite";
const FISICA = "Tema Física del jugador";
const VIAJE = "Tema Viaje a Mendoza";

test("agrupa desde la pantalla Temas, se cancela y se corta con el deslizador", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Temas", exact: true }).click();
  await expect(page).toHaveURL(/#\/temas$/);
  await expect(main(page).getByRole("heading", { name: "Temas", exact: true })).toBeVisible();
  await expect(main(page)).toContainText("Los chats todavía no se agruparon.");

  // Cancelar a mitad de los vectores.
  await main(page).getByRole("button", { name: "Agrupar" }).click();
  const progress = main(page).getByRole("status", { name: "Avance de los temas" });
  await expect(progress).toContainText("Calculando vectores");
  await progress.getByRole("button", { name: "Cancelar" }).click();
  await expect(progress).toContainText("Cancelado");
  await expect(main(page)).toContainText("Los chats todavía no se agruparon.");

  // Ahora sí: con 20 pedidos y 7 chats, sale un tema por chat, y cada uno con su nombre.
  await main(page).getByRole("button", { name: "Agrupar" }).click();
  await expect(progress).toContainText(/Listo: 7 vectores nuevos y 7 temas nombrados/);
  await expect(main(page)).toContainText("7 chats en 7 temas sugeridos");
  await expect(card(page, VIAJE)).toBeVisible();

  // El deslizador corta en 5 (su mínimo) al soltarlo, y Gemma nombra solo los grupos nuevos.
  const slider = main(page).getByRole("slider", { name: "Cantidad de temas" });
  await expect(slider).toHaveValue("7");
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(main(page)).toContainText("7 chats en 5 temas sugeridos");
  await expect(suggested(page).getByRole("article")).toHaveCount(5);
  await expect(card(page, HUERTA)).toContainText("2 chats");
  await expect(card(page, VISOR)).toContainText("2 chats");

  // Al cerrar el aviso de la tanda no vuelve; el botón de la cabecera cierra la pantalla.
  await progress.getByRole("button", { name: "Cerrar aviso" }).click();
  await expect(progress).toHaveCount(0);
  await page.getByRole("button", { name: "Temas", exact: true }).click();
  await expect(main(page)).toContainText("Elegí un chat de la lista");
});

test("renombra, acepta como etiqueta y deshace", async ({ page }) => {
  await page.goto("/#/temas");
  await card(page, VIAJE).getByRole("button", { name: `Renombrar ${q(VIAJE)}` }).click();
  await main(page).getByLabel("Nombre del tema").fill("Viajes");
  await page.keyboard.press("Enter");
  await expect(card(page, "Viajes")).toBeVisible();
  await expect(toast(page).getByRole("button", { name: "Deshacer" })).toBeVisible();

  await card(page, "Viajes").getByRole("button", { name: "Aceptar" }).click();
  await expect(accepted(page).getByRole("article", { name: "Viajes" })).toContainText("1 chat (1 de Mnemo)");
  await expect(card(page, "Viajes")).toHaveCount(0);
  // Los demás temas quedan iguales.
  await expect(suggested(page).getByRole("article")).toHaveCount(4);

  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(accepted(page)).toHaveCount(0);
  await expect(card(page, "Viajes")).toBeVisible();

  // Aceptado otra vez, se filtra la lista por la etiqueta nueva.
  await card(page, "Viajes").getByRole("button", { name: "Aceptar" }).click();
  await accepted(page).getByRole("button", { name: "Ver en la lista" }).click();
  await expect(page.getByRole("navigation", { name: "Chats" }).getByRole("button", { name: /Viaje a Mendoza/ })).toBeVisible();
  await expect(page.getByText("1 chat filtrado")).toBeVisible();
});

test("saca un chat y lo vuelve a poner, lo mueve a su otro tema, une y descarta", async ({ page }) => {
  await page.goto("/#/temas");
  await card(page, HUERTA).getByRole("button", { name: `Desplegar ${q(HUERTA)}` }).click();
  const huertaChats = card(page, HUERTA).getByRole("list", { name: `Chats de ${q(HUERTA)}` });
  await expect(huertaChats.getByRole("listitem")).toHaveCount(2);

  await huertaChats.getByRole("button", { name: `Sacar ${q("Receta de pan")} de ${q(HUERTA)}` }).click();
  await expect(huertaChats.getByRole("listitem")).toHaveCount(1);
  await main(page).getByText("Sin tema (1)").click();
  await main(page).getByLabel(`Poner ${q("Receta de pan")} en un tema`).selectOption({ label: HUERTA });
  await expect(huertaChats.getByRole("listitem")).toHaveCount(2);
  await expect(main(page).getByText("Sin tema (1)")).toHaveCount(0);

  // El visor está casi igual de cerca del tema de SQLite: la ficha "también" lo mueve.
  await main(page).getByRole("checkbox", { name: /Solo dudosos/ }).check();
  const also = card(page, VISOR).getByRole("button", { name: `${q("Diseño del visor")} también podría ir en ${q(BASE)}` });
  await also.click();
  await page.getByRole("menu").getByRole("button", { name: `Mover a ${q(BASE)}` }).click();
  await main(page).getByRole("checkbox", { name: /Solo dudosos/ }).uncheck();
  await expect(card(page, BASE)).toContainText("2 chats");
  await expect(card(page, VISOR)).toContainText("1 chat");
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(card(page, VISOR)).toContainText("2 chats");

  // Unir: queda el nombre del elegido; se deshace.
  await card(page, FISICA).getByRole("button", { name: `Más acciones sobre ${q(FISICA)}` }).click();
  await page.getByRole("menu").getByRole("button", { name: "Unir con…" }).click();
  await page.getByLabel("Buscar un tema para unir").fill("huerta");
  await page.getByRole("menu").getByRole("button", { name: new RegExp(HUERTA) }).click();
  await expect(card(page, HUERTA)).toContainText("Une 2 grupos");
  await expect(card(page, FISICA)).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(card(page, FISICA)).toBeVisible();

  // Descartar y recuperar.
  await card(page, FISICA).getByRole("button", { name: `Más acciones sobre ${q(FISICA)}` }).click();
  await page.getByRole("menu").getByRole("button", { name: "Descartar" }).click();
  await expect(card(page, FISICA)).toHaveCount(0);
  await main(page).getByText("Descartados (1)").click();
  await main(page).getByRole("button", { name: `Recuperar ${q(FISICA)}` }).click();
  await expect(card(page, FISICA)).toBeVisible();
});

test("arma un paquete con un tema y abre un chat con vuelta a Temas", async ({ page }) => {
  await page.goto("/#/temas");
  await card(page, HUERTA).getByRole("button", { name: `Paquete con ${q(HUERTA)}` }).click();
  await expect(page.getByRole("menu")).toContainText("Todavía no está aceptado: van los 2 chats de ahora.");
  await page.getByRole("menu").getByRole("button", { name: "Nuevo paquete con este tema" }).click();
  const items = panel(page).getByRole("region", { name: "Chats del paquete" }).getByRole("listitem");
  await expect(items).toHaveCount(2);

  // Un tema aceptado se suma al paquete abierto.
  await accepted(page).getByRole("button", { name: `Paquete con ${q("Viajes")}` }).click();
  await page.getByRole("menu").getByRole("button", { name: `Sumar a ${q(HUERTA)}` }).click();
  await expect(items).toHaveCount(3);

  // Abrir un chat desde una tarjeta y volver: la tarjeta sigue desplegada.
  await card(page, HUERTA).getByRole("button", { name: `Desplegar ${q(HUERTA)}` }).click();
  await card(page, HUERTA).getByRole("list").getByRole("button", { name: "Receta de pan", exact: true }).click();
  await expect(main(page).getByRole("heading", { name: "Receta de pan" })).toBeVisible();
  await expect(page).toHaveURL(/desde=temas/);
  await main(page).getByRole("button", { name: "← Temas" }).click();
  await expect(card(page, HUERTA).getByRole("list", { name: `Chats de ${q(HUERTA)}` })).toBeVisible();
});

test("muestra los chats de un tema aceptado, saca uno y la etiqueta de Mnemo se ve punteada", async ({ page }) => {
  await page.goto("/#/temas");
  const viajes = accepted(page).getByRole("article", { name: "Viajes" });
  await viajes.getByRole("button", { name: /Chats del tema \(1\)/ }).click();
  const chats = viajes.getByRole("list", { name: `Chats de ${q("Viajes")}` });
  await expect(chats.getByRole("listitem")).toHaveCount(1);
  await expect(chats).toContainText("Mnemo");

  // Sacarlo le quita la etiqueta; "Deshacer" se la devuelve.
  await chats.getByRole("button", { name: `Sacar ${q("Viaje a Mendoza")} de ${q("Viajes")}` }).click();
  await expect(viajes).toContainText("0 chats");
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(viajes).toContainText("1 chat (1 de Mnemo)");

  // En la lista y en el chat, la etiqueta que puso Mnemo va con borde punteado; un clic la confirma.
  const row = page.getByRole("navigation", { name: "Chats" }).getByRole("button", { name: /Viaje a Mendoza/ });
  const rowTag = row.getByLabel("Etiquetas").getByText("Viajes");
  await expect(rowTag).toHaveClass(/border-dashed/);
  await row.click();
  const chatTags = main(page).getByRole("group", { name: "Etiquetas del chat" });
  await chatTags.getByRole("button", { name: "Confirmar la etiqueta Viajes" }).click();
  await expect(chatTags.getByRole("button", { name: "Confirmar la etiqueta Viajes" })).toHaveCount(0);
  await expect(chatTags.getByText("Viajes")).not.toHaveClass(/border-dashed/);
  await expect(rowTag).not.toHaveClass(/border-dashed/);
});

test("cambia el modelo de embeddings al terminar sus vectores y borra los del anterior", async ({ page }) => {
  await page.goto("/#/temas");
  await main(page).getByRole("button", { name: "Modelo: qwen3-embedding:4b ▾" }).click();
  const menu = page.getByRole("dialog", { name: "Modelo de los vectores" });
  const installed = menu.getByRole("radiogroup", { name: "Modelos bajados" });
  await expect(installed.getByRole("radio")).toHaveCount(2);
  await expect(installed.getByRole("radio", { checked: true })).toContainText("en uso");
  // Los recomendados que ya están bajados no se ofrecen para bajar.
  await menu.getByText(/Para bajar/).click();
  const toDownload = menu.getByRole("list", { name: "Modelos recomendados para bajar" });
  await expect(toDownload).toContainText("ollama pull bge-m3");
  await expect(toDownload).not.toContainText("ollama pull qwen3-embedding:4b");

  await installed.getByRole("radio", { name: /nomic-embed-text/ }).click();
  await expect(menu).toContainText("Cambiar a nomic-embed-text calcula 7 vectores");
  await menu.getByRole("button", { name: "Cambiar y agrupar" }).click();
  const progress = main(page).getByRole("status", { name: "Avance de los temas" });
  await expect(progress).toContainText("Listo: ahora los temas usan nomic-embed-text");
  await expect(main(page).getByRole("button", { name: "Modelo: nomic-embed-text ▾" })).toBeVisible();

  // Los vectores del anterior quedan guardados, y se pueden borrar.
  await main(page).getByRole("button", { name: "Modelo: nomic-embed-text ▾" }).click();
  const stored = menu.getByRole("list", { name: "Vectores de otros modelos" });
  await expect(stored).toContainText("qwen3-embedding:4b");
  await expect(stored).toContainText("7 vectores");
  await stored.getByRole("button", { name: "Borrar los vectores de qwen3-embedding:4b" }).click();
  await stored.getByRole("button", { name: "Confirmar: borrar los vectores de qwen3-embedding:4b" }).click();
  await expect(stored).toHaveCount(0);
});

/** Recorre el grafo con el mouse, del centro hacia afuera, hasta que aparece la ficha de un chat. */
async function findNode(page: Page): Promise<{ x: number; y: number }> {
  const box = (await page.locator(".topic-graph canvas").boundingBox())!;
  const cx = box.x + (box.width - 312) / 2, cy = box.y + box.height / 2;
  for (let r = 0; r < Math.max(box.width, box.height) / 2; r += 7) {
    const steps = Math.max(1, Math.round((2 * Math.PI * r) / 7));
    for (let i = 0; i < steps; i++) {
      const x = cx + r * Math.cos((2 * Math.PI * i) / steps), y = cy + r * Math.sin((2 * Math.PI * i) / steps);
      if (x < box.x || y < box.y || x > box.x + box.width - 312 || y > box.y + box.height) continue;
      await page.mouse.move(x, y);
      if (await page.getByRole("tooltip").isVisible()) return { x, y };
    }
  }
  throw new Error("No se encontró ningún nodo en el grafo");
}

test("muestra el grafo, elige varios temas, guarda los ajustes y abre un chat con vuelta a Temas", async ({ page }) => {
  // Buscar un nodo con el mouse lleva unos segundos, más con la PC cargada.
  test.setTimeout(90_000);
  await page.goto("/#/temas");
  await main(page).getByRole("tab", { name: "Grafo" }).click();
  const settings = main(page).getByRole("complementary", { name: "Ajustes del grafo" });
  await expect(main(page)).toContainText(/7 chats · \d+ conexi/);
  // Los chats de los temas aceptados y los sin tema también están.
  const topics = settings.getByRole("list", { name: "Temas del grafo" }).getByRole("listitem");
  const total = await topics.count();
  // En cada fila: casilla, color, nombre y "Solo".
  const nameOf = (i: number) => topics.nth(i).getByRole("button").nth(1);
  expect(total).toBeGreaterThan(2);

  // Varios temas: "Ninguno", después las casillas y Ctrl+clic en un nombre.
  const filter = main(page).getByTestId("grafo-filtro");
  await settings.getByRole("button", { name: "Ninguno" }).click();
  await expect(main(page)).toContainText("Ningún tema elegido");
  await expect(main(page)).toContainText("0 chats");
  await topics.nth(0).getByRole("checkbox").check();
  await expect(filter).toContainText("Solo: ");
  await topics.nth(1).getByRole("checkbox").check();
  await expect(filter).toContainText(`2 de ${total} temas`);
  await nameOf(2).click({ modifiers: ["Control"] });
  await expect(filter).toContainText(`3 de ${total} temas`);
  // Un clic en el nombre deja solo ese; la ✕ vuelve a todos.
  await nameOf(2).click();
  await expect(filter).toContainText("Solo: ");
  await filter.getByRole("button", { name: "Ver todos los temas" }).click();
  await expect(filter).toHaveCount(0);
  await expect(main(page)).toContainText("7 chats");

  // Cada ajuste explica qué hace; los cambios se guardan en la base.
  await settings.getByRole("button", { name: "¿Qué es «Vecinos por chat»?" }).click();
  await expect(settings).toContainText("Con cuántos de sus chats más parecidos se une cada chat");
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/topics/graph/settings") && r.request().method() === "PUT");
  await settings.getByRole("slider", { name: "Vecinos por chat" }).fill("6");
  await saved;
  await page.reload();
  await expect(settings.getByRole("slider", { name: "Vecinos por chat" })).toHaveValue("6");

  // Pasar el mouse muestra la ficha; un clic abre el panel con las conexiones.
  await page.waitForTimeout(3000); // que la física se calme un poco
  const at = await findNode(page);
  await page.mouse.click(at.x, at.y);
  const info = main(page).getByRole("region", { name: "Chat elegido en el grafo" });
  await expect(info).toContainText("Conexiones (parecido):");
  await expect(info).toContainText("%");
  const title = (await info.getByRole("heading").textContent())!;

  // "Abrir el chat" lleva al chat con "← Temas", y al volver sigue en el grafo.
  await info.getByRole("button", { name: "Abrir el chat" }).click();
  await expect(main(page).getByRole("heading", { name: title })).toBeVisible();
  await expect(page).toHaveURL(/desde=temas/);
  await main(page).getByRole("button", { name: "← Temas" }).click();
  await expect(main(page).getByRole("tab", { name: "Grafo", selected: true })).toBeVisible();
  await expect(main(page)).toContainText("7 chats");

  // Volver a los de fábrica.
  await settings.getByRole("button", { name: "Restablecer todos los ajustes" }).click();
  await expect(settings.getByRole("slider", { name: "Vecinos por chat" })).toHaveValue("3");
  await main(page).getByRole("tab", { name: "Lista" }).click();
  await expect(suggested(page)).toBeVisible();
});
