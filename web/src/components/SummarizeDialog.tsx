// Elección del proveedor antes de cada tanda de resúmenes (decisión 0047):
// no hay uno por defecto, así que se elige cada vez, con sus pros y contras.
// Con `translate`, el mismo diálogo traduce un resumen guardado al idioma de
// los resúmenes (decisión 0069): sin modo, estimación ni regenerar.

import { useEffect, useRef, useState } from "react";
import type { ProviderInfo, Summary, SummaryMode, SummaryProviderId } from "../../../src/core/api.ts";
import { estimateSummaries, fetchProviders, fetchSettings, saveSummaryLanguage, startSummaryJob, translateSummary } from "../api.ts";
import { formatNumber } from "../format.ts";
import { MODE_HINT, MODE_LABEL, PROVIDER_TEXT } from "../summaries.ts";
import { Dialog, dialogButton, dialogPrimary } from "./Dialog.tsx";
import { OpenAiConfig } from "./OpenAiConfig.tsx";
import { Toggle } from "./Toggle.tsx";

interface Props {
  conversationIds: number[];
  mode: SummaryMode;
  /** Si se puede cambiar el modo (desde un chat sí; desde el paquete viene dado). */
  modeFixed?: boolean;
  onClose: () => void;
  /** Arrancó la tanda, en este modo. */
  onStarted?: (mode: SummaryMode) => void;
  /** Traducir el resumen de `mode` del chat (uno solo) en vez de resumir. */
  translate?: boolean;
  /** Terminó la traducción: los resúmenes del chat. */
  onTranslated?: (summaries: Summary[]) => void;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function SummarizeDialog({ conversationIds, mode: initialMode, modeFixed = false, onClose, onStarted, translate = false, onTranslated }: Props) {
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null);
  const [provider, setProvider] = useState<SummaryProviderId | null>(null);
  const [model, setModel] = useState("");
  const [mode, setMode] = useState(initialMode);
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** El idioma es un ajuste general: lo que se cambia acá vale para todos los resúmenes. */
  const [language, setLanguage] = useState<string | null>(null);
  const [savedLanguage, setSavedLanguage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchSettings(controller.signal)
      .then((s) => {
        setLanguage(s.summaryLanguage);
        setSavedLanguage(s.summaryLanguage);
      })
      .catch(() => {});
    fetchProviders(controller.signal)
      .then((items) => {
        setProviders(items);
        // Se marca el primero que anda, pero hay que confirmarlo con el botón.
        const first = items.find((p) => p.available);
        if (first) {
          setProvider(first.id);
          setModel(first.model);
        }
      })
      .catch((err: unknown) => controller.signal.aborted || setError(errorMessage(err)));
    return () => controller.abort();
  }, []);

  /** Después de guardar la configuración del servicio: vuelve a pedir los proveedores sin cambiar el elegido. */
  const reloadProviders = () => {
    fetchProviders(null)
      .then((items) => {
        setProviders(items);
        const current = items.find((p) => p.id === provider);
        if (current) setModel(current.model);
      })
      .catch((err: unknown) => setError(errorMessage(err)));
  };
  const [configOpen, setConfigOpen] = useState(false);

  // Cuánto se manda, para avisar antes de gastar el cupo del plan.
  const [estimate, setEstimate] = useState<{ tokens: number; pending: number } | null>(null);
  const idsKey = conversationIds.join(",");
  useEffect(() => {
    const controller = new AbortController();
    setEstimate(null);
    if (translate) return () => controller.abort();
    estimateSummaries({ conversationIds, mode, force }, controller.signal)
      .then(setEstimate)
      .catch(() => {});
    return () => controller.abort();
    // Por idsKey y no por la lista: el padre arma una lista nueva en cada render.
  }, [idsKey, mode, force, translate]);

  /** Con `claude -p` hay que confirmar que gasta el cupo del plan. */
  const [accepted, setAccepted] = useState(false);

  const chosen = providers?.find((p) => p.id === provider) ?? null;
  const count = conversationIds.length;
  const tooMany = chosen?.maxPerJob != null && count > chosen.maxPerJob;
  const needsConsent = !!chosen?.notice;

  const start = async () => {
    if (!chosen?.available || tooMany || (needsConsent && !accepted)) return;
    setBusy(true);
    setError(null);
    try {
      const wanted = language?.trim();
      if (wanted && wanted !== savedLanguage) setSavedLanguage((await saveSummaryLanguage(wanted)).summaryLanguage);
      if (translate) {
        const controller = new AbortController();
        abortRef.current = controller;
        const summaries = await translateSummary(conversationIds[0]!, mode, { provider: chosen.id, ...(model ? { model } : {}) }, controller.signal);
        onTranslated?.(summaries);
      } else {
        await startSummaryJob({ conversationIds, mode, provider: chosen.id, ...(model ? { model } : {}), ...(force ? { force } : {}) });
        onStarted?.(mode);
      }
      onClose();
    } catch (err) {
      if (!abortRef.current?.signal.aborted) setError(errorMessage(err));
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  /** Cerrar mientras traduce corta el pedido. */
  const close = () => {
    abortRef.current?.abort();
    onClose();
  };

  return (
    <Dialog
      label={translate ? "Traducir" : "Resumir"}
      title={translate ? `Traducir el ${MODE_LABEL[mode].toLowerCase()}` : count === 1 ? "Resumir este chat" : `Resumir ${count} chats`}
      onClose={close}
      footer={
        <>
          <button onClick={close} className={dialogButton}>
            Cancelar
          </button>
          <button
            onClick={() => void start()}
            disabled={!chosen?.available || busy || tooMany || (needsConsent && !accepted)}
            className={dialogPrimary}
          >
            {translate ? (busy ? "Traduciendo…" : "Traducir") : "Resumir"}
          </button>
        </>
      }
    >
      {translate ? (
        <p className="text-xs text-stone-500">
          Se traduce al idioma de los resúmenes con una sola llamada al modelo. El código, los comandos y los nombres quedan como están.
        </p>
      ) : modeFixed ? (
        <p className="text-xs text-stone-500">
          Modo: <strong className="text-stone-700 dark:text-stone-200">{MODE_LABEL[mode]}</strong> ({MODE_HINT[mode].toLowerCase()}).
        </p>
      ) : (
        <div className="text-xs text-stone-500">
          <Toggle<SummaryMode>
            label="Modo"
            value={mode}
            onChange={setMode}
            options={[
              { value: "summary", label: MODE_LABEL.summary, hint: MODE_HINT.summary },
              { value: "useful", label: MODE_LABEL.useful, hint: MODE_HINT.useful },
            ]}
          />
        </div>
      )}

      {/* Un renglón por proveedor; los pros y contras, solo del elegido (decisión 0066). */}
      <fieldset className="min-w-0 space-y-1.5">
        <legend className="mb-1 text-xs text-stone-500">{translate ? "Con qué traducir:" : "Con qué resumir:"}</legend>
        {providers === null && !error && <p className="text-stone-500">Buscando los proveedores…</p>}
        {providers?.map((p) => {
          const text = PROVIDER_TEXT[p.id];
          const selected = p.id === provider;
          const status = p.available ? null : p.configurable ? "sin configurar" : "no disponible";
          return (
            <label
              key={p.id}
              title={!p.available && p.reason ? p.reason : `+ ${text.pros}\n− ${text.cons}`}
              className={`block rounded-md border px-3 py-2 ${
                selected ? "border-indigo-400 bg-indigo-50/60 dark:border-indigo-500 dark:bg-indigo-950/40" : "border-stone-200 dark:border-stone-700"
              } ${p.available || p.configurable ? "cursor-pointer" : "opacity-60"}`}
            >
              <span className="flex items-center gap-2.5">
                <input
                  type="radio"
                  name="summary-provider"
                  checked={selected}
                  disabled={!p.available && !p.configurable}
                  onChange={() => {
                    setProvider(p.id);
                    setModel(p.model);
                    setAccepted(false);
                  }}
                />
                <span className="font-medium">{text.label}</span>
                {status && <span className="ml-auto shrink-0 text-xs text-stone-500">{status}</span>}
              </span>
              {selected ? (
                <span className="mt-1 block space-y-0.5 pl-6 text-xs">
                  <span className="block text-emerald-700 dark:text-emerald-400">+ {text.pros}</span>
                  <span className="block text-amber-700 dark:text-amber-400">− {text.cons}</span>
                  {!p.available && p.reason && <span className="block text-stone-500">{p.reason}</span>}
                </span>
              ) : (
                !p.available &&
                p.reason && <span className="mt-0.5 block truncate pl-6 text-xs text-stone-500">{p.reason}</span>
              )}
            </label>
          );
        })}
      </fieldset>

      {chosen?.configurable && (
        <div className="space-y-2">
          {chosen.available && !configOpen ? (
            <button className="text-xs text-stone-500 underline" onClick={() => setConfigOpen(true)}>
              Cambiar el servicio, la clave o el contexto
            </button>
          ) : (
            <OpenAiConfig models={chosen.models} onSaved={reloadProviders} />
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-stone-500">
        {chosen?.available && chosen.models.length === 1 && <span>Modelo: {chosen.model}</span>}
        {chosen?.available && chosen.models.length > 1 && (
          <label className="flex items-center gap-2">
            Modelo:
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="rounded-md border border-stone-300 bg-stone-50 px-2 py-0.5 dark:border-stone-700 dark:bg-stone-950"
            >
              {chosen.models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            {chosen.id === "claude-code" && <span className="text-stone-400">haiku gasta menos cupo; opus, más</span>}
          </label>
        )}
        {language !== null && (
          <label className="flex items-center gap-2" title="Vale para todos los resúmenes. El código y los nombres técnicos quedan como están">
            Idioma:
            <input
              value={language}
              maxLength={40}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label="Idioma de los resúmenes"
              className="w-28 rounded-md border border-stone-300 bg-stone-50 px-2 py-0.5 dark:border-stone-700 dark:bg-stone-950"
            />
            <span className="text-stone-400">(general)</span>
          </label>
        )}
      </div>

      {!translate && (
      <p className="text-xs text-stone-500" aria-live="polite">
        {estimate === null
          ? "Calculando cuánto se manda…"
          : estimate.pending === 0
            ? "Ya están todos al día: no se manda nada."
            : `Se ${estimate.pending === 1 ? "manda 1 chat" : `mandan ${estimate.pending} chats`}, unos ${formatNumber(estimate.tokens)} tokens${
                estimate.pending < count ? ` (los otros ${count - estimate.pending} ya están al día)` : ""
              }.`}
      </p>
      )}

      {chosen?.notice && (
        <div className="space-y-1.5 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <p>{chosen.notice}</p>
          {tooMany ? (
            <p className="font-medium">
              Elegiste {count} chats: con este proveedor van hasta {chosen.maxPerJob} por tanda.
            </p>
          ) : (
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5" />
              <span>
                {chosen.id === "openai"
                  ? translate
                    ? "Entiendo que este resumen sale de mi PC."
                    : "Entiendo que estos chats salen de mi PC."
                  : "Entiendo que gasta el cupo de mi plan."}
              </span>
            </label>
          )}
        </div>
      )}

      {!translate && (
      <label className="flex items-start gap-2 text-xs text-stone-500">
        <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="mt-0.5" />
        <span>Regenerar también los que ya tienen un resumen al día. Pisa los que corregiste a mano.</span>
      </label>
      )}

      {error && <p className="text-red-600 dark:text-red-400">No se pudo: {error}.</p>}
    </Dialog>
  );
}
