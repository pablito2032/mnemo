import { useMemo, useRef, useState } from "react";
import type { ConversationTag, TagRef } from "../../../src/core/api.ts";
import { createTag, saveConversationTag, saveHidden } from "../api.ts";
import { refreshTags, SUGGESTED_HINT, tagBorder, useLiveTags, useTags } from "../tags.ts";
import { chatButton } from "./barStyles.ts";
import { Menu, menuItemClass } from "./Menu.tsx";

interface Props {
  id: number;
  hidden: boolean;
  tags: ConversationTag[];
  /** Avisa lo que guardó el servidor, para que el chat y la lista lo muestren. */
  onChange: (changes: { hidden?: boolean; tags?: ConversationTag[] }) => void;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Para comparar nombres como el servidor: sin mayúsculas ni acentos. */
export const foldName = (name: string) =>
  name.trim().replace(/\s+/g, " ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const chipClass = "flex items-center gap-1 rounded-full border bg-stone-100 py-0.5 pr-1.5 pl-2 dark:bg-stone-800";
const actionClass =
  "rounded-md px-2 py-0.5 text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 disabled:opacity-50 dark:hover:bg-stone-800 dark:hover:text-stone-200";

/** Etiquetas del chat y el aviso de oculto (decisiones 0038 y 0039). */
export function ChatOrganizer({ id, hidden, tags: savedTags, onChange }: Props) {
  const tags = useLiveTags(savedTags);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    task()
      .catch((err: unknown) => setError(errorMessage(err)))
      .finally(() => setBusy(false));
  };

  // Las cuentas de las etiquetas se actualizan antes de mostrar el cambio: así
  // una etiqueta recién creada ya está en la lista cuando aparece en el chat.
  const toggleTag = (tagId: number, on: boolean) =>
    run(async () => {
      const saved = await saveConversationTag(id, tagId, on);
      await refreshTags();
      onChange({ tags: saved });
    });

  const addByName = (name: string) =>
    run(async () => {
      const tag = await createTag(name);
      const saved = await saveConversationTag(id, tag.id, true);
      await refreshTags();
      onChange({ tags: saved });
    });

  const toggleHidden = () => run(() => saveHiddenAndRefresh(id, !hidden, onChange));

  return (
    <div className="mt-3 space-y-2 text-xs">
      {hidden && (
        <p className="rounded-md bg-stone-100 px-3 py-2 text-sm text-stone-700 dark:bg-stone-800 dark:text-stone-300">
          Ocultaste este chat: no aparece en la lista ni en la búsqueda, salvo con el filtro “Ocultos”.{" "}
          <button className="font-medium underline" disabled={busy} onClick={toggleHidden}>
            Volver a mostrarlo
          </button>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-stone-600 dark:text-stone-300" role="group" aria-label="Etiquetas del chat">
        {tags.map((t) => (
          <span key={t.id} className={`${chipClass} ${tagBorder(t)}`}>
            {t.origin === "suggested" ? (
              <button
                title={`${SUGGESTED_HINT}. Clic para confirmarla como tuya`}
                aria-label={`Confirmar la etiqueta ${t.name}`}
                disabled={busy}
                onClick={() => toggleTag(t.id, true)}
                className="hover:text-stone-900 dark:hover:text-stone-100"
              >
                {t.name}
              </button>
            ) : (
              t.name
            )}
            <button
              aria-label={`Sacar la etiqueta ${t.name}`}
              title="Sacar la etiqueta de este chat"
              disabled={busy}
              onClick={() => toggleTag(t.id, false)}
              className="text-stone-400 hover:text-stone-800 dark:hover:text-stone-100"
            >
              ×
            </button>
          </span>
        ))}
        <TagAdder current={tags} busy={busy} onPick={(tagId) => toggleTag(tagId, true)} onCreate={addByName} />
      </div>
      {error && <p className="text-red-600 dark:text-red-400">No se pudo guardar: {error}.</p>}
    </div>
  );
}

async function saveHiddenAndRefresh(id: number, hidden: boolean, onChange: Props["onChange"]) {
  onChange({ hidden: await saveHidden(id, hidden) });
  void refreshTags();
}

/** "⋯" de la barra del chat: ocultarlo (o volver a mostrarlo). */
export function ChatMoreMenu({ id, hidden, onChange }: Pick<Props, "id" | "hidden" | "onChange">) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Menu label="⋯" ariaLabel="Más acciones sobre el chat" buttonClass={`${chatButton()} text-sm leading-none`}>
        {(close) => (
          <button
            role="menuitem"
            className={menuItemClass}
            title={hidden ? undefined : "Sacarlo de la lista y de la búsqueda. Se puede ver con el filtro “Ocultos”"}
            onClick={() => {
              close();
              setError(null);
              saveHiddenAndRefresh(id, !hidden, onChange).catch((err: unknown) => setError(errorMessage(err)));
            }}
          >
            {hidden ? "Volver a mostrar el chat" : "Ocultar chat"}
          </button>
        )}
      </Menu>
      {error && <span className="text-xs text-red-600 dark:text-red-400">No se pudo: {error}.</span>}
    </>
  );
}

interface AdderProps {
  current: TagRef[];
  busy: boolean;
  onPick: (tagId: number) => void;
  onCreate: (name: string) => void;
}

/** Botón "+ Etiqueta" que se abre en un cuadro con las etiquetas que ya existen. */
function TagAdder({ current, busy, onPick, onCreate }: AdderProps) {
  const all = useTags();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const key = foldName(text);
  const options = useMemo(() => {
    const taken = new Set(current.map((t) => t.id));
    return (all ?? []).filter((t) => !taken.has(t.id) && foldName(t.name).includes(key));
  }, [all, current, key]);
  const exact = (all ?? []).find((t) => foldName(t.name) === key);
  // La última opción crea la etiqueta, si el nombre es nuevo.
  const canCreate = key !== "" && !exact;
  const count = options.length + (canCreate ? 1 : 0);

  const close = () => {
    setOpen(false);
    setText("");
    setActive(0);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (option) onPick(option.id);
    else if (canCreate) onCreate(text);
    else if (exact && !current.some((t) => t.id === exact.id)) onPick(exact.id);
    close();
  };

  if (!open) {
    return (
      <button
        className={actionClass}
        disabled={busy}
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => input.current?.focus());
        }}
      >
        + Etiqueta
      </button>
    );
  }

  return (
    <div className="relative">
      <input
        ref={input}
        value={text}
        maxLength={40}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onBlur={close}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
          else if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, count - 1));
          else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          else if (e.key === "Enter" && count > 0) choose(active);
          else return;
          e.preventDefault();
        }}
        placeholder="Nombre de la etiqueta"
        aria-label="Nombre de la etiqueta"
        role="combobox"
        aria-expanded={count > 0}
        aria-controls="etiquetas-sugeridas"
        className="w-44 rounded-md border border-stone-300 bg-stone-50 px-2 py-0.5 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-stone-700 dark:bg-stone-950"
      />
      {count > 0 && (
        <ul
          id="etiquetas-sugeridas"
          role="listbox"
          className="absolute top-full left-0 z-10 mt-1 max-h-60 w-56 overflow-y-auto rounded-md border border-stone-200 bg-white py-1 shadow-lg dark:border-stone-700 dark:bg-stone-900"
        >
          {options.map((t, i) => (
            <li key={t.id} role="option" aria-selected={i === active}>
              <button
                // mousedown: que el clic llegue antes de que el cuadro se cierre al perder el foco.
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(i);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full justify-between px-3 py-1 text-left ${i === active ? "bg-indigo-50 dark:bg-indigo-950/60" : ""}`}
              >
                <span className="truncate">{t.name}</span>
                <span className="text-stone-400 tabular-nums">{t.conversations}</span>
              </button>
            </li>
          ))}
          {canCreate && (
            <li role="option" aria-selected={active === options.length}>
              <button
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(options.length);
                }}
                onMouseEnter={() => setActive(options.length)}
                className={`w-full truncate px-3 py-1 text-left text-indigo-700 dark:text-indigo-300 ${
                  active === options.length ? "bg-indigo-50 dark:bg-indigo-950/60" : ""
                }`}
              >
                Crear “{text.trim().replace(/\s+/g, " ")}”
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
