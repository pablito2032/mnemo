// Menú "Modelo ▾" de la pantalla Temas (decisión 0061): elegir el modelo de
// embeddings con que se calculan los vectores. Elegir otro arranca la tanda
// de agrupar con ese modelo; el cambio se aplica recién cuando terminan sus
// vectores, así que mientras tanto se siguen viendo los temas de ahora.

import { useEffect, useRef, useState } from "react";
import type { EmbedModels } from "../../../src/core/api.ts";
import { deleteEmbedVectors, fetchEmbedModels } from "../api.ts";
import { formatNumber } from "../format.ts";

interface Props {
  current: string;
  /** Hay una tanda de temas en curso. */
  running: boolean;
  /** Modelo al que pasa la tanda en curso, si cambia. */
  target: string | null;
  /** Arranca la tanda con otro modelo. */
  onStart: (model: string) => Promise<void>;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
const modelKey = (name: string) => (name.includes(":") ? name : `${name}:latest`).toLowerCase();
const sameModel = (a: string, b: string) => modelKey(a) === modelKey(b);
/** "qwen3-embedding:4b" en la cabecera; ":latest" no aporta. */
const shortName = (name: string) => name.replace(/:latest$/i, "");

function formatSize(bytes: number): string {
  if (bytes <= 0) return "";
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1).replace(".", ",")} GB` : `${formatNumber(Math.round(bytes / 1024 ** 2))} MB`;
}

const buttonClass =
  "rounded-md border border-stone-300 px-2 py-0.5 text-xs whitespace-nowrap text-stone-600 transition-colors hover:bg-stone-100 disabled:opacity-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800";
const primaryClass =
  "rounded-md bg-indigo-600 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-indigo-700 disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400";
const headingClass = "px-1 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-stone-500 uppercase";

export function EmbedModelMenu({ current, running, target, onStart }: Props) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<EmbedModels | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setPicked(null);
    setOther("");
    setConfirmDelete(null);
    setError(null);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Se vuelve a pedir al abrir y cuando termina una tanda (cambian los vectores guardados).
  useEffect(() => {
    if (!open || running) return;
    let alive = true;
    fetchEmbedModels()
      .then((d) => alive && setData(d))
      .catch((err: unknown) => alive && setError(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [open, running, current]);

  const storedFor = (model: string) => data?.stored.find((s) => sameModel(s.model, model))?.vectors ?? 0;
  const choice = picked ?? (other.trim() || null);
  const changing = choice !== null && !sameModel(choice, current);
  const missing = changing && data ? Math.max(0, data.chats - storedFor(choice)) : 0;

  const start = async () => {
    if (!choice) return;
    try {
      await onStart(choice);
      close();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const remove = async (model: string) => {
    if (confirmDelete !== model) return setConfirmDelete(model);
    setConfirmDelete(null);
    try {
      setData(await deleteEmbedVectors(model));
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const copy = (command: string) =>
    void navigator.clipboard.writeText(command).then(
      () => setCopied(command),
      () => setError("No se pudo copiar el comando"),
    );

  const installed = data?.installed ?? [];
  // El modelo en uso va siempre, aunque Ollama esté cerrado o ya no lo tenga.
  const options = installed.some((m) => sameModel(m.name, current)) ? installed : [{ name: current, size: 0 }, ...installed];
  const toDownload = data?.recommended.filter((m) => !m.installed) ?? [];
  const others = data?.stored.filter((s) => !sameModel(s.model, current)) ?? [];

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Modelo de embeddings con que se calculan los vectores de los chats"
        className={buttonClass}
      >
        Modelo: {shortName(current)} ▾
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Modelo de los vectores"
          className="absolute top-full right-0 z-30 mt-1 max-h-[70vh] w-[26rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-stone-200 bg-white p-2 text-sm shadow-lg dark:border-stone-700 dark:bg-stone-900"
        >
          <p className="px-1 text-xs text-stone-500">
            Cada chat pasa a un vector con este modelo, en Ollama y en esta PC; los chats con vectores parecidos quedan en el mismo tema.
          </p>
          {running && target && (
            <p className="mt-2 rounded-md bg-indigo-50 px-2 py-1.5 text-xs text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
              Calculando los vectores de {target}: el cambio se aplica al terminar.
            </p>
          )}
          {!data && !error && <p className="px-1 py-2 text-xs text-stone-500">Buscando los modelos en Ollama…</p>}
          {data && !data.ollama && (
            <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              Ollama no responde: abrilo para ver los modelos bajados.
            </p>
          )}

          {data && (
            <>
              <p className={headingClass}>Bajados en Ollama</p>
              <ul role="radiogroup" aria-label="Modelos bajados">
                {options.map((m) => {
                  const inUse = sameModel(m.name, current);
                  const selected = choice !== null ? sameModel(choice, m.name) : inUse;
                  const vectors = storedFor(m.name);
                  return (
                    <li key={m.name}>
                      <button
                        role="radio"
                        aria-checked={selected}
                        disabled={running}
                        onClick={() => (setPicked(inUse ? null : m.name), setOther(""))}
                        className={`flex w-full items-baseline gap-2 rounded-md px-2 py-1 text-left hover:bg-stone-100 disabled:opacity-60 dark:hover:bg-stone-800 ${
                          selected ? "bg-indigo-50 dark:bg-indigo-950/50" : ""
                        }`}
                      >
                        <span aria-hidden className={selected ? "text-indigo-600 dark:text-indigo-400" : "text-stone-300"}>
                          {selected ? "●" : "○"}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{shortName(m.name)}</span>
                        {inUse && <span className="text-xs text-indigo-700 dark:text-indigo-300">en uso</span>}
                        <span className="shrink-0 text-xs text-stone-400 tabular-nums">
                          {[formatSize(m.size), vectors > 0 && `${formatNumber(vectors)} vectores`].filter(Boolean).join(" · ")}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <label className="mt-1 flex items-center gap-2 px-2 text-xs text-stone-500">
                Otro:
                <input
                  value={other}
                  disabled={running}
                  onChange={(e) => (setOther(e.target.value), setPicked(null))}
                  placeholder="nombre en Ollama"
                  aria-label="Otro modelo de embeddings"
                  className="min-w-0 flex-1 rounded-md border border-stone-300 bg-stone-50 px-2 py-0.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-stone-700 dark:bg-stone-950"
                />
              </label>

              {changing && (
                <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <p>
                    {missing > 0
                      ? `Cambiar a ${shortName(choice)} calcula ${formatNumber(missing)} ${missing === 1 ? "vector" : "vectores"} y vuelve a agrupar. `
                      : `${shortName(choice)} ya tiene los vectores: el cambio es casi instantáneo. `}
                    Mientras tanto se siguen viendo los temas de ahora; si se cancela o falla, queda {shortName(current)}.
                  </p>
                  <p className="mt-1">
                    Los temas aceptados no cambian. Los nombres, las uniones y los descartes de los sugeridos pueden perderse: con otro modelo
                    los grupos salen distintos. Los vectores de {shortName(current)} se guardan, así que volver no recalcula nada.
                  </p>
                  <button onClick={() => void start()} className={`${primaryClass} mt-2`}>
                    Cambiar y agrupar
                  </button>
                </div>
              )}

              {toDownload.length > 0 && (
                <details className="group">
                  <summary className={`${headingClass} flex cursor-pointer list-none items-center gap-1 select-none [&::-webkit-details-marker]:hidden`}>
                    <span className="transition-transform group-open:rotate-90">▸</span> Para bajar ({toDownload.length})
                  </summary>
                  <ul aria-label="Modelos recomendados para bajar">
                    {toDownload.map((m) => {
                      const command = `ollama pull ${m.name}`;
                      return (
                        <li key={m.name} className="px-2 py-1">
                          <div className="flex items-baseline gap-2">
                            <span className="min-w-0 flex-1 truncate">{m.name}</span>
                            <span className="shrink-0 text-xs text-stone-400">{m.size}</span>
                          </div>
                          <p className="text-xs text-stone-500">{m.note}</p>
                          <div className="mt-0.5 flex items-center gap-2">
                            <code className="min-w-0 flex-1 truncate rounded bg-stone-100 px-1.5 py-0.5 text-xs dark:bg-stone-800">{command}</code>
                            <button onClick={() => copy(command)} className={buttonClass}>
                              {copied === command ? "Copiado" : "Copiar"}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="px-2 pt-1 text-xs text-stone-500">Después de bajarlo, cerrá y abrí este menú para elegirlo.</p>
                </details>
              )}

              {others.length > 0 && (
                <>
                  <p className={headingClass}>Vectores de otros modelos</p>
                  <ul aria-label="Vectores de otros modelos">
                    {others.map((s) => (
                      <li key={s.model} className="flex items-center gap-2 px-2 py-0.5">
                        <span className="min-w-0 flex-1 truncate">{shortName(s.model)}</span>
                        <span className="shrink-0 text-xs text-stone-400 tabular-nums">{formatNumber(s.vectors)} vectores</span>
                        <button
                          onClick={() => void remove(s.model)}
                          disabled={running && target !== null && sameModel(target, s.model)}
                          aria-label={confirmDelete === s.model ? `Confirmar: borrar los vectores de ${s.model}` : `Borrar los vectores de ${s.model}`}
                          title="Libera espacio en la base; volver a ese modelo los recalcula"
                          className={buttonClass}
                        >
                          {confirmDelete === s.model ? "¿Borrar?" : "Borrar"}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
          {error && <p className="mt-2 px-1 text-xs text-red-700 dark:text-red-400">{error}</p>}
        </div>
      )}
    </div>
  );
}
