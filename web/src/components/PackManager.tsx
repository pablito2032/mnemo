// La lista de paquetes para limpiarla rápido (decisión 0056): nombre, chats,
// último uso y archivos .md; borrar uno con su botón o varios marcados, con
// un atajo para marcar los vacíos y los que no se usan hace tiempo. Borrar no
// toca los chats; los .md se borran si se deja marcada la casilla.

import { useEffect, useState } from "react";
import type { PackDeleteResult, PackSummary } from "../../../src/core/api.ts";
import { fetchPacks } from "../api.ts";
import { formatNumber, shortDate } from "../format.ts";
import { isStale, resultMessage, STALE_DAYS } from "../cleanup.ts";
import { removePacks, selectPack, usePacks } from "../packs.ts";
import { Dialog } from "./Dialog.tsx";

const smallButton =
  "rounded-md px-2 py-1 text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 disabled:opacity-40 dark:hover:bg-stone-800 dark:hover:text-stone-200";
const borderButton =
  "rounded-md border border-stone-300 px-2 py-0.5 hover:bg-stone-100 disabled:opacity-40 dark:border-stone-700 dark:hover:bg-stone-800";
const dangerButton = "rounded-md bg-red-600 px-2 py-0.5 font-medium text-white hover:bg-red-700 disabled:opacity-40";

interface Props {
  onClose: () => void;
  /** Para borrar solo estos (el botón del final del panel): se abre directo en la confirmación. */
  confirmOnly?: number[];
}

export function PackManager({ onClose, confirmOnly }: Props) {
  const [list, setList] = useState<PackSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirming, setConfirming] = useState<number[] | null>(confirmOnly ?? null);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState<PackDeleteResult["failedFiles"]>([]);

  const reload = (signal: AbortSignal | null = null) =>
    fetchPacks(signal, true)
      .then(setList)
      .catch((err: unknown) => signal?.aborted || setError(err instanceof Error ? err.message : String(err)));
  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, []);
  const back = () => {
    if (confirming && !confirmOnly) setConfirming(null);
    else onClose();
  };

  const toggle = (id: number) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const stale = list?.filter((p) => isStale(p)) ?? [];

  const onDeleted = (result: PackDeleteResult) => {
    setMessage(resultMessage(result));
    setFailed(result.failedFiles);
    setSelected(new Set());
    setConfirming(null);
    if (confirmOnly && !result.failedFiles.length) onClose();
    else void reload();
  };

  return (
    <Dialog
      label={confirmOnly ? "Borrar el paquete" : "Paquetes"}
      title={
        <>
          {confirmOnly ? "Borrar el paquete" : "Paquetes"}
          {!confirmOnly && list && <span className="ml-2 font-normal text-stone-500">{list.length}</span>}
        </>
      }
      width={confirmOnly ? "max-w-md" : "max-w-2xl"}
      onClose={back}
      bare
    >

        {error && <p className="px-4 py-2 text-red-600 dark:text-red-400">No se pudo: {error}.</p>}
        {message && (
          <div className="border-b border-stone-200 px-4 py-2 text-xs dark:border-stone-800">
            <p className="text-emerald-700 dark:text-emerald-400">{message}</p>
            {failed.length > 0 && (
              <>
                <p className="mt-1 text-amber-700 dark:text-amber-400">
                  {failed.length === 1 ? "Un archivo no se pudo borrar" : `${failed.length} archivos no se pudieron borrar`} (puede estar
                  abierto en otro programa):
                </p>
                <ul className="mt-0.5 list-inside list-disc text-stone-500">
                  {failed.map((f) => (
                    <li key={f.path} className="truncate" title={f.error}>
                      {f.path}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        {confirming ? (
          list === null ? (
            <p className="px-4 py-3 text-stone-500">Cargando…</p>
          ) : (
            <Confirm
              packs={list.filter((p) => confirming.includes(p.id))}
              onCancel={() => (confirmOnly ? onClose() : setConfirming(null))}
              onDeleted={onDeleted}
            />
          )
        ) : list === null ? (
          <p className="px-4 py-3 text-stone-500">Cargando…</p>
        ) : list.length === 0 ? (
          <p className="px-4 py-3 text-stone-500">No hay paquetes.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 px-4 py-2 text-xs dark:border-stone-800">
              <button
                className={borderButton}
                disabled={!stale.length}
                onClick={() => setSelected(new Set(stale.map((p) => p.id)))}
                title={`Los que no tienen chats y los que no abriste (ni cambiaste) hace más de ${STALE_DAYS} días`}
              >
                Marcar los vacíos y sin usar hace +{STALE_DAYS} días ({stale.length})
              </button>
              {selected.size > 0 && (
                <button className={borderButton} onClick={() => setSelected(new Set())}>
                  Desmarcar
                </button>
              )}
              <button className={`${dangerButton} ml-auto`} disabled={!selected.size} onClick={() => setConfirming([...selected])}>
                Borrar {selected.size ? `${selected.size} ${selected.size === 1 ? "marcado" : "marcados"}` : "los marcados"}
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-white text-stone-500 dark:bg-stone-900">
                  <tr>
                    <th className="w-8 px-4 py-1.5">
                      <input
                        type="checkbox"
                        aria-label="Marcar todos"
                        checked={selected.size === list.length}
                        onChange={(e) => setSelected(new Set(e.target.checked ? list.map((p) => p.id) : []))}
                        className="h-3 w-3 accent-indigo-600"
                      />
                    </th>
                    <th className="py-1.5 font-normal">Nombre</th>
                    <th className="px-2 py-1.5 text-right font-normal">Chats</th>
                    <th className="px-2 py-1.5 font-normal">Último uso</th>
                    <th className="px-2 py-1.5 text-right font-normal" title="Archivos .md que quedaron al abrirlo como archivo">
                      .md
                    </th>
                    <th className="w-10 px-4 py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {list.map((p) => (
                    <tr key={p.id} className={`border-t border-stone-100 dark:border-stone-800 ${selected.has(p.id) ? "bg-red-50/60 dark:bg-red-950/20" : ""}`}>
                      <td className="px-4 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`Marcar “${p.name}”`}
                          checked={selected.has(p.id)}
                          onChange={() => toggle(p.id)}
                          className="h-3 w-3 accent-indigo-600"
                        />
                      </td>
                      <td className="max-w-0 py-1.5">
                        <button
                          className="block w-full truncate text-left text-sm hover:underline"
                          title={`Abrir “${p.name}” en el panel`}
                          onClick={() => {
                            void selectPack(p.id);
                            onClose();
                          }}
                        >
                          {p.name}
                        </button>
                      </td>
                      <td className={`px-2 py-1.5 text-right tabular-nums ${p.items === 0 ? "text-amber-700 dark:text-amber-400" : ""}`}>
                        {p.items === 0 ? "vacío" : formatNumber(p.items)}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap text-stone-500" title={p.lastUsedAt ? undefined : `Cambiado por última vez: ${shortDate(p.updatedAt)}`}>
                        {p.lastUsedAt ? shortDate(p.lastUsedAt) : "nunca"}
                      </td>
                      <td className="px-2 py-1.5 text-right text-stone-500 tabular-nums">{p.files ? formatNumber(p.files) : "—"}</td>
                      <td className="px-4 py-1.5 text-right">
                        <button className={`${smallButton} hover:text-red-700 dark:hover:text-red-400`} aria-label={`Borrar “${p.name}”`} onClick={() => setConfirming([p.id])}>
                          Borrar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
    </Dialog>
  );
}

function Confirm({ packs, onCancel, onDeleted }: { packs: PackSummary[]; onCancel: () => void; onDeleted: (r: PackDeleteResult) => void }) {
  const files = packs.reduce((n, p) => n + (p.files ?? 0), 0);
  const [withFiles, setWithFiles] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failedOnce, setFailedOnce] = useState(false);
  const { error } = usePacks();
  if (!packs.length) {
    return (
      <div className="space-y-3 px-4 py-3">
        <p className="text-stone-500">Ese paquete ya no existe.</p>
        <div className="flex justify-end">
          <button className={borderButton} onClick={onCancel}>
            Volver
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3 px-4 py-3">
      <p>
        {packs.length === 1 ? (
          <>
            ¿Borrar el paquete <strong>“{packs[0]!.name}”</strong>?
          </>
        ) : (
          <>¿Borrar estos {packs.length} paquetes?</>
        )}{" "}
        Los chats no se tocan.
      </p>
      {packs.length > 1 && (
        <ul className="max-h-40 list-inside list-disc overflow-y-auto text-xs text-stone-600 dark:text-stone-300">
          {packs.map((p) => (
            <li key={p.id} className="truncate">
              {p.name}
            </li>
          ))}
        </ul>
      )}
      {files > 0 && (
        <label className="flex items-start gap-2 text-xs text-stone-600 dark:text-stone-300">
          <input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} className="mt-0.5 h-3 w-3 accent-indigo-600" />
          <span>
            Borrar también {files === 1 ? "su archivo .md" : `sus ${files} archivos .md`} de la carpeta de los paquetes. Desmarcalo si un chat
            todavía los lee (Claude Code en la terminal los lee por su ruta).
          </span>
        </label>
      )}
      {failedOnce && error && <p className="text-xs text-red-600 dark:text-red-400">No se pudo borrar: {error}.</p>}
      <div className="flex justify-end gap-2">
        <button className={borderButton} disabled={busy} onClick={onCancel}>
          Cancelar
        </button>
        <button
          className={dangerButton}
          disabled={busy}
          autoFocus
          onClick={() => {
            setBusy(true);
            void removePacks(
              packs.map((p) => p.id),
              files > 0 && withFiles,
            ).then((result) => {
              setBusy(false);
              if (result) onDeleted(result);
              else setFailedOnce(true);
            });
          }}
        >
          {busy ? "Borrando…" : packs.length === 1 ? "Borrar" : `Borrar ${packs.length}`}
        </button>
      </div>
    </div>
  );
}
