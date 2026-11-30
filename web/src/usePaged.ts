import { useEffect, useRef, useState } from "react";
import type { Page } from "../../src/core/api.ts";
import { PAGE_SIZE } from "./api.ts";

export type LoadPage<T> = (offset: number, signal: AbortSignal, limit?: number) => Promise<Page<T>>;

/** Tope de la API por pedido: al refrescar se vuelven a pedir hasta estos. */
const MAX_REFRESH = 200;

/**
 * Lista paginada que pide otra página cuando el centinela entra en pantalla.
 * Si cambia `key` (por ejemplo, el texto buscado) vuelve a empezar, pero deja
 * los ítems viejos a la vista hasta que llega la primera página nueva.
 *
 * Si cambia `refresh` (llegaron chats importados en vivo), vuelve a pedir lo
 * que ya está cargado de una vez y lo reemplaza sin atenuar la lista, así no
 * se pierde el scroll.
 */
export function usePaged<T>(load: LoadPage<T>, key: string, refresh = 0) {
  const [cursor, setCursor] = useState({ key, offset: 0 });
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const sentinel = useRef<HTMLDivElement>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  // Cambió lo que se lista: se vuelve a la primera página (ajuste durante el render).
  if (cursor.key !== key) setCursor({ key, offset: 0 });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    loadRef
      .current(cursor.offset, controller.signal)
      .then((page) => {
        setItems((prev) => (cursor.offset === 0 ? page.items : [...prev, ...page.items]));
        setTotal(page.total);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => controller.abort();
  }, [cursor, attempt]);

  const loaded = useRef(0);
  loaded.current = items.length;
  const firstRefresh = useRef(refresh);
  useEffect(() => {
    if (refresh === firstRefresh.current) return;
    const controller = new AbortController();
    const limit = Math.min(Math.max(loaded.current, PAGE_SIZE), MAX_REFRESH);
    loadRef
      .current(0, controller.signal, limit)
      .then((page) => {
        setItems(page.items);
        setTotal(page.total);
      })
      // Si falla, queda lo que se veía: el próximo aviso vuelve a probar.
      .catch(() => {});
    return () => controller.abort();
  }, [refresh]);

  const hasMore = total !== null && items.length < total;

  useEffect(() => {
    const el = sentinel.current;
    if (!el || loading || error || !hasMore) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setCursor((c) => ({ ...c, offset: items.length }));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading, error, hasMore, items.length]);

  return {
    items,
    total,
    loading,
    error,
    /** Se está cargando la primera página de una lista nueva: lo que se ve es viejo. */
    stale: loading && cursor.offset === 0,
    retry: () => setAttempt((a) => a + 1),
    sentinel,
  };
}
