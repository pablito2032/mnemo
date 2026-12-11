import { describe, expect, it } from "vitest";
import { MATCH_END, MATCH_START } from "../src/core/api.ts";
import { buildMatcher, fold, splitMarked, splitMatches } from "../web/src/highlight.ts";
import { filterParams } from "../web/src/api.ts";
import {
  countFilters,
  effectiveDir,
  formatRoute,
  listSort,
  NO_FILTERS,
  parseRoute,
  searchSort,
  type Route,
} from "../web/src/route.ts";

const matched = (text: string, query: string) =>
  splitMatches(text, buildMatcher(query))
    .filter((s) => s.match)
    .map((s) => s.text);

describe("resaltado en el visor", () => {
  it("pliega sin cambiar el largo", () => {
    expect(fold("Canción ÑANDÚ")).toBe("cancion nandu");
    expect(fold("Canción ÑANDÚ")).toHaveLength("Canción ÑANDÚ".length);
  });

  it("busca cada palabra por prefijo y sin distinguir acentos ni mayúsculas", () => {
    expect(matched("La Canción y las canciones", "cancion")).toEqual(["Canción", "canciones"]);
    expect(matched("encanción", "cancion")).toEqual([]);
  });

  it("busca lo que va entre comillas como frase exacta", () => {
    expect(matched("base de datos, base de datosX, base  de\ndatos", '"base de datos"')).toEqual([
      "base de datos",
      "base  de\ndatos",
    ]);
  });

  it("toma la palabra más larga cuando una es prefijo de otra", () => {
    expect(matched("casamiento", "casa casamiento")).toEqual(["casamiento"]);
  });

  it("ignora lo que no tiene letras ni números y escapa los caracteres especiales", () => {
    expect(buildMatcher('  -- "" ')).toBeNull();
    expect(matched("vale c++ y c#", "c++")).toEqual(["c", "c"]);
    expect(matched("a.b axb", "a.b")).toEqual(["a.b"]);
  });

  it("deja el texto entero si no hay nada que buscar", () => {
    expect(splitMatches("hola", null)).toEqual([{ text: "hola", match: false }]);
  });

  it("parte los fragmentos marcados por el servidor", () => {
    expect(splitMarked(`…uno ${MATCH_START}dos${MATCH_END} tres ${MATCH_START}cuatro${MATCH_END}`)).toEqual([
      { text: "…uno ", match: false },
      { text: "dos", match: true },
      { text: " tres ", match: false },
      { text: "cuatro", match: true },
    ]);
  });
});

describe("ruta del visor", () => {
  const base: Route = { chatId: null, topics: false, seq: null, leaf: null, q: "", scope: "dialog", sort: null, dir: null, filters: NO_FILTERS };

  it("ida y vuelta con todos los datos", () => {
    const route: Route = {
      chatId: 12,
      topics: true,
      seq: 45,
      leaf: "a1b2-c3",
      q: 'base "de datos" ñ&',
      scope: "all",
      sort: "tokens",
      dir: "asc",
      filters: { source: "claude-code", project: "C:\\PABLO\\Mis proyectos\\mnemo", from: "2026-10-01", to: "2026-10-23", missing: "hide", continued: "show", sidechain: "show", hidden: "only", tags: [3, 7], untagged: false },
    };
    expect(parseRoute(formatRoute(route))).toEqual(route);
  });

  it("omite los valores por defecto", () => {
    expect(formatRoute(base)).toBe("#/");
    expect(formatRoute({ ...base, chatId: 3 })).toBe("#/chat/3");
    expect(formatRoute({ ...base, seq: 9 })).toBe("#/");
    // La rama solo tiene sentido con un chat abierto.
    expect(formatRoute({ ...base, leaf: "x" })).toBe("#/");
    expect(formatRoute({ ...base, chatId: 3, leaf: "x" })).toBe("#/chat/3?rama=x");
    expect(parseRoute("#/?rama=x")).toEqual(base);
  });

  it("la pantalla Temas y un chat abierto desde ahí", () => {
    expect(formatRoute({ ...base, topics: true })).toBe("#/temas");
    expect(formatRoute({ ...base, topics: true, chatId: 3 })).toBe("#/chat/3?desde=temas");
    expect(parseRoute("#/temas?q=gpu")).toEqual({ ...base, topics: true, q: "gpu" });
    expect(parseRoute("#/chat/3?desde=temas")).toEqual({ ...base, topics: true, chatId: 3 });
    expect(parseRoute("#/?desde=temas")).toEqual(base);
  });

  it("acepta las direcciones viejas y descarta lo inválido", () => {
    expect(parseRoute("#/chat/7")).toEqual({ ...base, chatId: 7 });
    expect(parseRoute("")).toEqual(base);
    expect(parseRoute("#/chat/x?m=abc&scope=raro&sort=raro&dir=raro")).toEqual(base);
    // Antes había solo relevancia o fecha.
    expect(parseRoute("#/?sort=recent")).toEqual({ ...base, sort: "updated" });
    expect(parseRoute("#/?sort=relevance")).toEqual(base);
    expect(parseRoute("#/?source=gemini&from=ayer&to=2026-13-45&missing=raro&continued=raro&project=")).toEqual(base);
  });

  it("sin orden elegido, la lista va por última actividad y la búsqueda por relevancia", () => {
    expect(listSort(base)).toBe("updated");
    expect(searchSort(base)).toBe("relevance");
    expect(effectiveDir("relevance", "asc")).toBeNull();
    expect(effectiveDir("title", null)).toBe("asc");
    expect(effectiveDir("tokens", null)).toBe("desc");
    expect(effectiveDir("tokens", "asc")).toBe("asc");
  });

  it("usa nombres cortos para la fuente y cuenta el rango de fechas como un filtro", () => {
    const filters = { ...NO_FILTERS, source: "claude-app" as const, from: "2026-10-01", to: "2026-10-23" };
    expect(formatRoute({ ...base, filters })).toBe("#/?source=app&from=2026-10-01&to=2026-10-23");
    expect(countFilters(filters)).toBe(2);
    expect(countFilters(NO_FILTERS)).toBe(0);
    expect(countFilters({ ...NO_FILTERS, continued: "show" })).toBe(1);
    expect(formatRoute({ ...base, filters: { ...NO_FILTERS, continued: "only" } })).toBe("#/?continued=only");
  });

  it("guarda los ocultos y las etiquetas, que cuentan como un filtro cada uno", () => {
    const filters = { ...NO_FILTERS, hidden: "show" as const, tags: [3, 7] };
    expect(formatRoute({ ...base, filters })).toBe("#/?hidden=show&tags=3%2C7");
    expect(countFilters(filters)).toBe(2);
    const untagged = { ...NO_FILTERS, untagged: true };
    expect(formatRoute({ ...base, filters: untagged })).toBe("#/?tags=none");
    expect(parseRoute("#/?tags=none")).toEqual({ ...base, filters: untagged });
    expect(parseRoute("#/?tags=3,x,3&hidden=raro")).toEqual({ ...base, filters: { ...NO_FILTERS, tags: [3] } });
  });
});

describe("filtros en los pedidos a la API", () => {
  const params = (filters: Partial<typeof NO_FILTERS>) => Object.fromEntries(filterParams({ ...NO_FILTERS, ...filters }));

  // Para ver solo lo que se prueba: sin las continuadas, los subagentes ni los ocultos de entrada.
  const all = { continued: "show", sidechain: "show", hidden: "show" } as const;

  it("sin filtros, solo oculta las continuadas, los subagentes y los chats ocultos", () => {
    expect(params({})).toEqual({ continued: "false", sidechain: "false", hidden: "false" });
    expect(params(all)).toEqual({});
    expect(params({ ...all, continued: "only" })).toEqual({ continued: "true" });
    expect(params({ ...all, sidechain: "only" })).toEqual({ sidechain: "true" });
    expect(params({ ...all, hidden: "only" })).toEqual({ hidden: "true" });
  });

  it("pide las etiquetas elegidas o los chats sin etiqueta", () => {
    expect(params({ ...all, tags: [3, 7] })).toEqual({ tags: "3,7" });
    expect(params({ ...all, untagged: true })).toEqual({ untagged: "true" });
  });

  it("convierte los días locales a un rango en UTC que incluye el día entero", () => {
    expect(params({ from: "2026-10-03", to: "2026-10-03", ...all })).toEqual({
      from: new Date(2026, 9, 3).toISOString(),
      to: new Date(new Date(2026, 9, 4).getTime() - 1).toISOString(),
    });
  });

  it("traduce la fuente, el proyecto y los faltantes", () => {
    expect(params({ source: "claude-code", project: "C:\\x", missing: "hide", ...all })).toEqual({
      source: "claude-code",
      project: "C:\\x",
      missing: "false",
    });
    expect(params({ missing: "only", ...all })).toEqual({ missing: "true" });
  });
});
