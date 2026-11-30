import { expect, test, type Page } from "@playwright/test";

// Contra la base de demostración de e2e/seed.ts: 7 chats a la vista, 4 de Claude
// Code (2 en "mnemo", 1 en "juego", 1 en "huerta") y 3 de la app, de los que
// "Viaje a Mendoza" falta. La sesión vieja de "huerta" sigue en otra y se oculta,
// y "Planilla de gastos" la ocultó la persona: ninguna de las dos se ve de entrada.

const count = (page: Page) => page.locator("header [aria-live]");
const chatList = (page: Page) => page.getByRole("navigation", { name: "Chats" });
const results = (page: Page) => page.getByRole("navigation", { name: "Resultados de la búsqueda" });
const titles = (nav: ReturnType<typeof chatList>) => nav.locator("li button > div:first-child > span:first-child");

test.describe("lista y lectura", () => {
  test("muestra los chats del más reciente al más viejo y abre uno", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");

    await expect(count(page)).toHaveText("7 chats");
    await expect(titles(chatList(page)).first()).toHaveText("Base de datos con SQLite");
    await expect(chatList(page).getByRole("listitem").filter({ hasText: "Viaje a Mendoza" })).toContainText("faltante");

    await chatList(page).getByRole("button", { name: /Física del jugador/ }).click();
    await expect(page).toHaveURL(/#\/chat\/\d+$/);
    await expect(page.getByRole("main")).toContainText("detección continua de colisiones");
    expect(errors).toEqual([]);
  });
});

test.describe("búsqueda", () => {
  test("cada resultado muestra un fragmento de su propio chat", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox").fill("sqlite");

    await expect(count(page)).toHaveText("3 chats");
    await expect(page).toHaveURL(/q=sqlite/);
    const rows = results(page).getByRole("listitem");
    await expect(rows.filter({ hasText: "Diseño del visor" })).toContainText("índice FTS5");
    await expect(rows.filter({ hasText: "Charla sobre SQLite" })).toContainText("app local");
    await expect(rows.filter({ hasText: "Base de datos con SQLite" })).toContainText("un solo archivo");
  });

  test("los fragmentos se ven sin símbolos de Markdown ni JSON", async ({ page }) => {
    await page.goto("/#/?q=identificador");
    await expect(results(page).getByRole("listitem").first()).toContainText("Claude: Tabla de chats Creala con un identificador propio:");

    await page.goto("/#/?q=Correr&scope=all");
    await expect(results(page).getByRole("listitem").first()).toContainText(
      "llamada a herramienta: command: npm test · description: Correr las pruebas",
    );
  });

  test("abre el resultado en el mensaje que coincide y lo resalta", async ({ page }) => {
    await page.goto("/#/?q=colisiones");
    await results(page).getByRole("button", { name: /Física del jugador/ }).click();

    await expect(page).toHaveURL(/#\/chat\/\d+\?m=1&q=colisiones/);
    await expect(page.locator("main mark[data-current]")).toHaveText("colisiones");
    await expect(page.getByRole("main")).toContainText("Coincidencia 1 de 1");
  });

  test("avisa cuando no hay resultados", async ({ page }) => {
    await page.goto("/#/?q=inexistente");
    await expect(results(page)).toContainText("No hay chats con “inexistente”");
  });
});

test.describe("filtros", () => {
  const openFilters = (page: Page) => page.getByRole("button", { name: /Filtros/ }).click();
  const radio = (page: Page, group: string, name: string) =>
    page.getByRole("radiogroup", { name: group }).getByRole("radio", { name });

  test("por fuente, con el proyecto desactivado para la app", async ({ page }) => {
    await page.goto("/");
    await openFilters(page);
    await radio(page, "Fuente", "App").click();

    await expect(count(page)).toHaveText("3 chats filtrados");
    await expect(page).toHaveURL(/source=app/);
    await expect(page.getByLabel("Proyecto:")).toBeDisabled();
    await expect(page.getByRole("button", { name: /Filtros/ })).toContainText("1");
  });

  test("por proyecto, con la cantidad de chats de cada carpeta", async ({ page }) => {
    await page.goto("/");
    await openFilters(page);
    const select = page.getByLabel("Proyecto:");
    await expect(select.locator("option")).toHaveText(["Todos", "mnemo (2)", "juego (1)", "huerta (1)"]);
    await select.selectOption({ label: "juego (1)" });

    await expect(count(page)).toHaveText("1 chat filtrado");
    await expect(titles(chatList(page))).toHaveText(["Física del jugador"]);
  });

  test("por fechas, con el día entero en hora local", async ({ page }) => {
    // "Receta de pan" es del 3/10 a las 23:30 UTC: en Buenos Aires, 3/10 a las 20:30.
    await page.goto("/");
    await openFilters(page);
    await page.getByLabel("Desde").fill("2026-10-03");
    await page.getByLabel("Hasta").fill("2026-10-03");

    await expect(titles(chatList(page))).toHaveText(["Receta de pan"]);
    await expect(page).toHaveURL(/from=2026-10-03&to=2026-10-03/);
  });

  test("con atajos de fecha", async ({ page }) => {
    await page.goto("/");
    await openFilters(page);
    await page.getByRole("button", { name: "7 días" }).click();

    await expect(titles(chatList(page))).toHaveText(["Base de datos con SQLite"]);
    await expect(page.getByRole("button", { name: "7 días" })).toHaveAttribute("aria-pressed", "true");
  });

  test("por faltantes", async ({ page }) => {
    await page.goto("/");
    await openFilters(page);
    await radio(page, "Faltantes", "Solo").click();
    await expect(titles(chatList(page))).toHaveText(["Viaje a Mendoza"]);

    await radio(page, "Faltantes", "Ocultar").click();
    await expect(count(page)).toHaveText("6 chats filtrados");
  });

  test("se ven como etiquetas con el panel cerrado y se quitan de a uno o todos", async ({ page }) => {
    await page.goto(`/#/?source=code&project=${encodeURIComponent("C:\\demo\\mnemo")}`);
    await expect(count(page)).toHaveText("2 chats filtrados");

    await page.getByRole("button", { name: /Quitar filtro Proyecto/ }).click();
    await expect(count(page)).toHaveText("4 chats filtrados");
    await expect(page).not.toHaveURL(/project=/);

    await page.goto("/#/?source=code&missing=hide");
    await page.getByRole("button", { name: "Quitar todos" }).click();
    await expect(count(page)).toHaveText("7 chats");
    await expect(page).toHaveURL(/#\/$/);
  });

  test("se combinan con la búsqueda y sobreviven a recargar", async ({ page }) => {
    await page.goto("/#/?q=sqlite&source=code");
    await expect(count(page)).toHaveText("2 chats filtrados");
    await expect(titles(results(page))).not.toContainText(["Charla sobre SQLite y Postgres"]);

    await page.reload();
    await expect(page.getByRole("searchbox")).toHaveValue("sqlite");
    await expect(count(page)).toHaveText("2 chats filtrados");
  });

  test("sin resultados, ofrecen quitar los filtros", async ({ page }) => {
    await page.goto("/#/?source=app&project=" + encodeURIComponent("C:\\demo\\juego"));
    await expect(chatList(page)).toContainText("No hay chats con estos filtros");
    await chatList(page).getByRole("button", { name: "Quitar filtros" }).click();
    await expect(count(page)).toHaveText("7 chats");
  });
});

test.describe("formato de los mensajes", () => {
  const openBase = async (page: Page, hash = "/") => {
    await page.goto(`/#${hash}`);
    await chatList(page).getByRole("button", { name: /Base de datos con SQLite/ }).click();
  };
  const main = (page: Page) => page.getByRole("main");
  const format = (page: Page, name: string) =>
    page.getByRole("radiogroup", { name: "Formato" }).getByRole("radio", { name });

  test("muestra las respuestas de Claude con formato y lo tuyo tal cual", async ({ page }) => {
    await openBase(page);

    await expect(main(page).locator(".md h2")).toHaveText("Tabla de chats");
    await expect(main(page).locator(".md strong")).toHaveText("identificador");
    await expect(main(page).locator(".md td")).toHaveText(["id", "entero"]);
    await expect(main(page).locator(".md-code-bar")).toContainText("sql");
    await expect(main(page).locator(".md-code .hljs-keyword").first()).toHaveText("CREATE TABLE");
    // El HTML de los mensajes se ve como texto, y tus mensajes no se interpretan.
    await expect(main(page)).toContainText("Esto queda como texto: <b>sin formato</b>.");
    await expect(main(page)).toContainText("¿Cómo creo la **tabla** de chats?");
  });

  test("muestra el texto pegado en un recuadro, sin la etiqueta y con lo buscado resaltado", async ({ page }) => {
    await page.goto("/#/?q=cruzó");
    await expect(results(page).getByRole("listitem").first()).toContainText("Te paso el log: WARN el jugador cruzó la pared");
    await results(page).getByRole("button", { name: /Física del jugador/ }).click();

    const pasted = main(page).locator("figure.pasted");
    await expect(pasted.locator("figcaption")).toHaveText("Texto pegado");
    await expect(pasted).toContainText("WARN el jugador cruzó la pared en x=12");
    await expect(pasted).not.toContainText("atraviesa");
    await expect(pasted.locator("mark[data-current]")).toHaveText("cruzó");
    await expect(main(page)).toContainText("El personaje atraviesa las paredes. Te paso el log:");
    await expect(main(page)).not.toContainText("pasted_content");
  });

  test("el selector cambia el formato y se recuerda al recargar", async ({ page }) => {
    await openBase(page);
    await format(page, "Texto plano").click();
    await expect(main(page).locator(".md")).toHaveCount(0);
    await expect(main(page)).toContainText("## Tabla de chats");

    await page.reload();
    await expect(format(page, "Texto plano")).toHaveAttribute("aria-checked", "true");
    await expect(main(page).locator(".md")).toHaveCount(0);

    await format(page, "Todo").click();
    await expect(main(page).locator(".md strong")).toHaveText(["tabla", "identificador"]);
  });

  test("resalta lo buscado adentro del formato y del código", async ({ page }) => {
    await page.goto("/#/?q=chats");
    await results(page).getByRole("button", { name: /Base de datos con SQLite/ }).click();

    // Salta al mensaje con la mejor coincidencia, que no tiene por qué ser el primero.
    await expect(main(page)).toContainText(/Coincidencia \d de 4/);
    await expect(main(page).locator("mark[data-current]")).toHaveCount(1);
    await expect(main(page).locator(".md h2 mark")).toHaveText("chats");
    await expect(main(page).locator(".md-code mark")).toHaveText("chats");

    await format(page, "Texto plano").click();
    await expect(main(page)).toContainText("de 4");
  });

  test("copia el código de un bloque", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openBase(page);
    await page.getByRole("button", { name: "Copiar el código" }).click();

    await expect(page.getByRole("button", { name: "Copiar el código" })).toHaveText("Copiado");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "CREATE TABLE chats (id INTEGER PRIMARY KEY, titulo TEXT);",
    );
  });
});

test.describe("pasos entre el diálogo", () => {
  const openVisor = async (page: Page, hash = "/") => {
    await page.goto(`/#${hash}`);
    await chatList(page).getByRole("button", { name: /Diseño del visor/ }).click();
  };
  const main = (page: Page) => page.getByRole("main");
  const run = (page: Page) => main(page).getByRole("button", { name: /Razonamiento · 2 herramientas \(Bash, Read\)/ });
  const steps = (page: Page, name: string) => page.getByRole("radiogroup", { name: "Pasos" }).getByRole("radio", { name });

  test("se ven plegados y traen su texto al abrirlos", async ({ page }) => {
    await openVisor(page);
    await expect(run(page)).toHaveAttribute("aria-expanded", "false");
    await expect(main(page)).not.toContainText("npm test");

    await run(page).click();
    await expect(main(page)).toContainText("Conviene una lista paginada");
    await expect(main(page)).toContainText("command: npm test");
    await expect(main(page)).toContainText("prueba 20 ok");
    await expect(main(page)).not.toContainText("prueba 21 ok");

    await main(page).getByRole("button", { name: /Ver todo \(10 líneas más\)/ }).click();
    await expect(main(page)).toContainText("prueba 30 ok");
  });

  test("el selector los oculta o los abre todos, y se recuerda al recargar", async ({ page }) => {
    await openVisor(page);
    await steps(page, "Ocultos").click();
    await expect(run(page)).toHaveCount(0);
    await expect(main(page)).toContainText("Listo. La búsqueda usa");

    await steps(page, "Abiertos").click();
    await expect(main(page)).toContainText("export function App() {}");

    await page.reload();
    await expect(steps(page, "Abiertos")).toHaveAttribute("aria-checked", "true");
    await expect(main(page)).toContainText("export function App() {}");
  });

  test("un resultado en un paso abre su tramo y salta a la coincidencia, aunque esté recortada", async ({ page }) => {
    await page.goto("/#/?q=vitest&scope=all");
    await results(page).getByRole("button", { name: /Diseño del visor/ }).click();

    await expect(page).toHaveURL(/m=3/);
    await expect(run(page)).toHaveAttribute("aria-expanded", "true");
    await expect(main(page).locator("mark[data-current]")).toHaveText("vitest");
    await expect(main(page)).toContainText("Coincidencia 1 de 1");
  });

  test("con los pasos ocultos, avisa dónde quedó el resultado", async ({ page }) => {
    // Cambiar solo el hash con goto no recarga la página: la opción se deja guardada antes de abrirla.
    await page.addInitScript(() => localStorage.setItem("mnemo.steps", "hidden"));
    await page.goto("/#/?q=vitest&scope=all");
    await results(page).getByRole("button", { name: /Diseño del visor/ }).click();

    await expect(main(page)).toContainText("los pasos están ocultos");
  });

  test("si no llegan los pasos, el chat se abre igual con el diálogo", async ({ page }) => {
    await page.route("**/api/conversations/*/steps", (r) =>
      r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "Ruta no encontrada" }) }),
    );
    await openVisor(page);

    await expect(main(page)).toContainText("Listo. La búsqueda usa");
    await expect(main(page).getByRole("alert")).toContainText("No se pudieron traer los razonamientos y las herramientas");
    await expect(page.getByRole("radiogroup", { name: "Pasos" })).toHaveCount(0);
  });
});

test.describe("orden", () => {
  const sortBy = (page: Page) => page.getByLabel("Ordenar por:");
  const flip = (page: Page) => page.getByRole("button", { name: /Invertir el orden/ });

  test("ordena la lista por mensajes, invierte el sentido y lo guarda en la dirección", async ({ page }) => {
    await page.goto("/");
    await sortBy(page).selectOption({ label: "Mensajes" });

    await expect(page).toHaveURL(/sort=messages/);
    await expect(titles(chatList(page)).nth(0)).toHaveText("Diseño del visor");
    await expect(titles(chatList(page)).nth(1)).toHaveText("Base de datos con SQLite");

    await flip(page).click();
    await expect(page).toHaveURL(/sort=messages&dir=asc/);
    await expect(titles(chatList(page)).last()).toHaveText("Diseño del visor");

    await page.reload();
    await expect(sortBy(page)).toHaveValue("messages");
    await expect(titles(chatList(page)).last()).toHaveText("Diseño del visor");
  });

  test("muestra en cada fila el dato por el que ordena", async ({ page }) => {
    await page.goto("/#/?sort=dialog");
    // "Diseño del visor" es el único con pasos: el de menos diálogo, al final.
    await expect(titles(chatList(page)).last()).toHaveText("Diseño del visor");
    await expect(chatList(page).getByRole("listitem").first()).toContainText("100 % diálogo");

    await sortBy(page).selectOption({ label: "Tokens" });
    await expect(chatList(page).getByRole("listitem").first()).toContainText("tok.");
  });

  test("en la búsqueda suma la relevancia y sin elegir vuelve a ella", async ({ page }) => {
    await page.goto("/#/?q=sqlite");
    await expect(sortBy(page)).toHaveValue("relevance");
    await expect(flip(page)).toBeDisabled();

    await sortBy(page).selectOption({ label: "Título" });
    await expect(titles(results(page))).toHaveText([
      "Base de datos con SQLite",
      "Charla sobre SQLite y Postgres",
      "Diseño del visor",
    ]);
    await sortBy(page).selectOption({ label: "Relevancia" });
    await expect(page).not.toHaveURL(/sort=/);
  });
});

test.describe("cadenas de sesiones", () => {
  const main = (page: Page) => page.getByRole("main");
  const history = (page: Page) => main(page).getByRole("button", { name: /Historia de la sesión anterior/ });
  const huerta = (nav: ReturnType<typeof chatList>) => nav.getByRole("listitem").filter({ hasText: "Huerta en el balcón" });

  test("la lista muestra solo la última sesión, y el filtro deja ver la vieja", async ({ page }) => {
    await page.goto("/");
    await expect(huerta(chatList(page))).toHaveCount(1);
    await expect(huerta(chatList(page))).toContainText("continúa otra");

    await page.getByRole("button", { name: /Filtros/ }).click();
    await page.getByRole("radiogroup", { name: "Continuadas" }).getByRole("radio", { name: "Solo" }).click();
    await expect(page).toHaveURL(/continued=only/);
    await expect(titles(chatList(page))).toHaveText(["Huerta en el balcón"]);
    await expect(huerta(chatList(page))).toContainText("sigue en otra");
  });

  test("la sesión nueva trae plegada la historia copiada y enlaza con la anterior", async ({ page }) => {
    await page.goto("/");
    await huerta(chatList(page)).getByRole("button").click();

    await expect(history(page)).toHaveAttribute("aria-expanded", "false");
    await expect(history(page)).toContainText("2 mensajes de diálogo");
    await expect(main(page)).toContainText("Dos veces por semana");
    await expect(main(page)).not.toContainText("Habas, arvejas y lechuga");

    await history(page).click();
    await expect(main(page)).toContainText("Habas, arvejas y lechuga");

    await main(page).getByRole("link", { name: "Huerta en el balcón" }).click();
    await expect(main(page)).toContainText("Esta sesión sigue en otra");
    await expect(history(page)).toHaveCount(0);
    await main(page).getByRole("link", { name: "Abrir la continuación" }).click();
    await expect(history(page)).toBeVisible();
  });

  test("un resultado de búsqueda en la historia copiada la abre sola", async ({ page }) => {
    await page.goto("/#/?q=arvejas");
    await expect(count(page)).toHaveText("1 chat");
    await results(page).getByRole("button", { name: /Huerta en el balcón/ }).click();

    await expect(history(page)).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("main mark[data-current]")).toHaveText("arvejas");
  });
});

test.describe("ramas de la app", () => {
  // Estas pruebas cambian la rama principal de "Receta de pan": van en orden y la dejan como estaba.
  test.describe.configure({ mode: "serial" });
  const main = (page: Page) => page.getByRole("main");
  const openPan = async (page: Page) => {
    await page.goto("/");
    await chatList(page).getByRole("button", { name: /Receta de pan/ }).click();
  };

  test("las flechas pasan a la otra versión de la respuesta", async ({ page }) => {
    await openPan(page);
    await expect(main(page)).toContainText("2 ramas");
    await expect(main(page)).toContainText("Entre 600 y 700 ml");
    await expect(main(page).getByLabel("Versión 2 de 2")).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Versión siguiente" })).toBeDisabled();

    await main(page).getByRole("button", { name: "Versión anterior" }).click();
    await expect(page).toHaveURL(/rama=p2/);
    await expect(main(page)).toContainText("Unos 500 ml de agua tibia");
    await expect(main(page)).not.toContainText("Entre 600 y 700 ml");
    await expect(main(page)).toContainText("Estás viendo otra rama");

    await main(page).getByRole("button", { name: "Volver a la principal" }).click();
    await expect(page).not.toHaveURL(/rama=/);
    await expect(main(page)).toContainText("Entre 600 y 700 ml");
    await expect(main(page)).not.toContainText("Estás viendo otra rama");
  });

  test("fija otra rama como principal y vuelve a la automática", async ({ page }) => {
    await openPan(page);
    await main(page).getByRole("button", { name: "Versión anterior" }).click();
    await main(page).getByRole("button", { name: "Usar esta rama como principal" }).click();

    await expect(page).not.toHaveURL(/rama=/);
    await expect(main(page)).toContainText("Unos 500 ml de agua tibia");
    await expect(main(page)).toContainText("Esta rama la elegiste como principal");
    await page.reload();
    await expect(main(page)).toContainText("Unos 500 ml de agua tibia");

    await main(page).getByRole("button", { name: "Volver a la automática" }).click();
    await expect(main(page)).toContainText("Entre 600 y 700 ml");
    await expect(main(page)).not.toContainText("la elegiste como principal");
  });

  test("al fijar una rama, la fila de la lista muestra sus tokens sin recargar", async ({ page }) => {
    await page.goto("/#/?sort=tokens");
    const row = chatList(page).getByRole("button", { name: /Receta de pan/ });
    await row.click();
    const before = await row.getByTitle("Tokens estimados del hilo principal").textContent();

    await main(page).getByRole("button", { name: "Versión anterior" }).click();
    await main(page).getByRole("button", { name: "Usar esta rama como principal" }).click();
    await expect(main(page)).toContainText("Esta rama la elegiste como principal");
    await expect(row.getByTitle("Tokens estimados del hilo principal")).not.toHaveText(before!);

    await main(page).getByRole("button", { name: "Volver a la automática" }).click();
    await expect(row.getByTitle("Tokens estimados del hilo principal")).toHaveText(before!);
  });

  test("un resultado de búsqueda en otra rama la abre sola", async ({ page }) => {
    await page.goto("/#/?q=tibia&scope=all");
    await expect(count(page)).toHaveText("1 chat");
    await results(page).getByRole("button", { name: /Receta de pan/ }).click();

    await expect(page).toHaveURL(/rama=p2/);
    await expect(page.locator("main mark[data-current]")).toHaveText("tibia");
  });
});

test.describe("chats ocultos", () => {
  test("la búsqueda avisa cuántos ocultos coinciden y deja verlos", async ({ page }) => {
    await page.goto("/#/?q=planilla");
    await expect(count(page)).toHaveText("0 chats");
    await expect(results(page)).toContainText("Hay 1 chat oculto que coincide");

    await results(page).getByRole("button", { name: "Mostrar ocultos" }).click();
    await expect(page).toHaveURL(/hidden=show/);
    await expect(count(page)).toHaveText("1 chat filtrado");
    await expect(results(page).getByRole("listitem")).toContainText("oculto");
    await expect(results(page)).not.toContainText("Hay 1 chat oculto");
  });
});

test("los paneles se ensanchan arrastrando el borde y recuerdan el ancho", async ({ page }) => {
  await page.goto("/");
  const handle = page.getByRole("separator", { name: "Ancho de la lista de chats" });
  await expect(handle).toHaveAttribute("aria-valuenow", "384");
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute("aria-valuenow", "484");
  // El contador no se parte en dos líneas.
  const count = page.locator("header span[aria-live]");
  expect((await count.boundingBox())!.height).toBeLessThan(24);

  await page.reload();
  await expect(handle).toHaveAttribute("aria-valuenow", "484");
  await handle.dblclick();
  await expect(handle).toHaveAttribute("aria-valuenow", "384");
});

test.describe("barra de arriba e inicio (decisión 0066)", () => {
  test("el inicio cuenta los chats y muestra la importación; la barra vuelve a él desde un chat", async ({ page }) => {
    await page.goto("/");
    const main = page.getByRole("main");
    const stats = main.getByRole("definition");
    await expect(main.getByLabel("Chats guardados")).toContainText("De Claude Code");
    await expect(stats.first()).toHaveText(/^\d+$/);
    await expect(main.getByRole("region", { name: "Importación" })).toContainText("Claude Code, en vivo");
    await expect(main.getByRole("region", { name: "Paquetes recientes" })).toBeVisible();
    await expect(main).toContainText("Elegí un chat de la lista");

    // Las filas de la lista llevan un ícono de la fuente; sin proyecto, el nombre de la fuente.
    const row = chatList(page).getByRole("listitem").filter({ hasText: "Viaje a Mendoza" });
    await expect(row.getByRole("img", { name: "App" })).toBeVisible();

    // Desde un chat, "Inicio" (o el logo) vuelve.
    await chatList(page).getByRole("button", { name: /Física del jugador/ }).click();
    await expect(main).toContainText("detección continua de colisiones");
    const bar = page.getByRole("banner").first();
    await expect(bar.getByRole("button", { name: "Inicio" })).toHaveAttribute("aria-pressed", "false");
    await bar.getByRole("button", { name: "Inicio" }).click();
    await expect(main.getByLabel("Chats guardados")).toBeVisible();
    await expect(page).toHaveURL(/#\/$|\/$/);
    await expect(bar.getByRole("button", { name: "Inicio" })).toHaveAttribute("aria-pressed", "true");
  });
});
