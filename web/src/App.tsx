import { useCallback, useEffect, useRef, useState } from "react";
import type { ConversationSummary } from "../../src/core/api.ts";
import { ConversationView } from "./components/ConversationView.tsx";
import { Sidebar, UPDATED_FIELDS, type Updates } from "./components/Sidebar.tsx";
import { PackPanel } from "./components/PackPanel.tsx";
import { TopicsScreen } from "./components/TopicsScreen.tsx";
import { HomeScreen } from "./components/HomeScreen.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { ResizeHandle, usePanelWidth } from "./components/ResizeHandle.tsx";
import { useLive } from "./live.ts";
import { usePacks } from "./packs.ts";
import { formatRoute, parseRoute, type Route } from "./route.ts";

export function App() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  const routeRef = useRef(route);
  // 384 px es el ancho de siempre (w-96); se cambia arrastrando el borde.
  const listWidth = usePanelWidth("lista", 384);
  const packWidth = usePanelWidth("paquete", 384);
  routeRef.current = route;

  useEffect(() => {
    const onHashChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  /** Abrir un chat suma una entrada al historial; tipear en la búsqueda la reemplaza. */
  const navigate = useCallback((changes: Partial<Route>, replace: boolean) => {
    const next = { ...routeRef.current, ...changes };
    const hash = formatRoute(next);
    if (hash === window.location.hash) return;
    if (replace) {
      history.replaceState(null, "", hash);
      setRoute(next);
    } else {
      window.location.hash = hash;
    }
  }, []);

  const search = useCallback((changes: Partial<Route>) => navigate(changes, true), [navigate]);
  const select = useCallback((chatId: number, seq: number | null) => navigate({ chatId, seq, leaf: null }, false), [navigate]);
  /** La pantalla Temas (decisión 0058): el botón de la cabecera la abre o la cierra. */
  const toggleTopics = useCallback(() => {
    const { topics, chatId } = routeRef.current;
    navigate({ topics: !(topics && chatId === null), chatId: null, seq: null, leaf: null }, false);
  }, [navigate]);
  const goHome = useCallback(() => navigate({ topics: false, chatId: null, seq: null, leaf: null }, false), [navigate]);
  const backToTopics = useCallback(() => navigate({ topics: true, chatId: null, seq: null, leaf: null }, false), [navigate]);
  const openFromTopics = useCallback((chatId: number) => navigate({ topics: true, chatId, seq: null, leaf: null }, false), [navigate]);
  const showTag = useCallback(
    (tagId: number) => navigate({ filters: { ...routeRef.current.filters, tags: [tagId], untagged: false }, q: "" }, true),
    [navigate],
  );
  /** Cambiar de rama suma una entrada al historial, salvo cuando el visor la elige solo. */
  const changeLeaf = useCallback((leaf: string | null, replace: boolean) => navigate({ leaf, ...(replace ? {} : { seq: null }) }, replace), [navigate]);

  /**
   * Últimos datos de cada chat abierto. La lista y la búsqueda corrigen con
   * esto la fila del chat sin recargarse (y sin perder el scroll).
   */
  const [updates, setUpdates] = useState<Updates>({});
  const packs = usePacks();
  // Los chats importados en vivo llegan nuevos en la lista: sus datos viejos dejan de corregirla.
  const live = useLive();
  useEffect(() => {
    if (!live.lastChanged.length) return;
    setUpdates((prev) => {
      if (!live.lastChanged.some((id) => id in prev)) return prev;
      const next = { ...prev };
      for (const id of live.lastChanged) delete next[id];
      return next;
    });
  }, [live.version]);
  const conversationLoaded = useCallback(
    (c: ConversationSummary) =>
      setUpdates((prev) => {
        const next = Object.fromEntries(UPDATED_FIELDS.map((f) => [f, c[f]])) as Updates[number];
        return JSON.stringify(prev[c.id]) === JSON.stringify(next) ? prev : { ...prev, [c.id]: next };
      }),
    [],
  );

  return (
    <div className="flex h-full flex-col">
      <TopBar
        screen={route.chatId !== null ? "chat" : route.topics ? "topics" : "home"}
        onHome={goHome}
        onToggleTopics={toggleTopics}
        onOpenChat={(id) => select(id, null)}
      />
      <div className="flex min-h-0 flex-1">
        <aside
          style={{ width: listWidth.width }}
          className="relative flex max-w-[45vw] shrink-0 flex-col border-r border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900"
        >
          <Sidebar route={route} updates={updates} onSearch={search} onSelect={select} />
          <ResizeHandle panel={listWidth} edge="right" label="Ancho de la lista de chats" />
        </aside>
        <main className="min-w-0 flex-1 overflow-y-auto">
          {route.chatId === null && route.topics ? (
            <TopicsScreen onOpenChat={openFromTopics} onShowTag={showTag} />
          ) : route.chatId === null ? (
            <HomeScreen onOpenTopics={toggleTopics} />
          ) : (
            <>
              {route.topics && (
                <div className="mx-auto max-w-3xl px-8 pt-4">
                  <button onClick={backToTopics} className="text-sm text-stone-500 hover:text-indigo-700 hover:underline dark:hover:text-indigo-300">
                    ← Temas
                  </button>
                </div>
              )}
              <ConversationView
                key={route.chatId}
                id={route.chatId}
                focusSeq={route.seq}
                leaf={route.leaf}
                onLeafChange={changeLeaf}
                query={route.q}
                chatHref={(chatId) => formatRoute({ ...route, chatId, seq: null, leaf: null })}
                onLoaded={conversationLoaded}
              />
            </>
          )}
        </main>
        {packs.open && (
          <aside
            aria-label="Paquete de memoria"
            style={{ width: packWidth.width }}
            className="relative max-w-[45vw] shrink-0 border-l border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900"
          >
            <ResizeHandle panel={packWidth} edge="left" label="Ancho del panel del paquete" />
            <PackPanel selectedChatId={route.chatId} onOpenChat={(id) => select(id, null)} />
          </aside>
        )}
      </div>
    </div>
  );
}
