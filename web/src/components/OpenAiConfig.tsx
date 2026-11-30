// Configuración del proveedor compatible con OpenAI (decisión 0050), dentro
// del diálogo de resumir: el servicio, la dirección, la clave, el modelo y el
// contexto. La clave se manda al guardar y nunca vuelve a la interfaz.

import { useEffect, useState } from "react";
import { OPENAI_PRESETS, type OpenAiPreset, type OpenAiSettings } from "../../../src/core/api.ts";
import { fetchOpenAiSettings, saveOpenAiSettings } from "../api.ts";

const input =
  "w-full rounded-md border border-stone-300 bg-stone-50 px-2 py-1 outline-none focus:border-indigo-500 dark:border-stone-700 dark:bg-stone-950";

const isLocal = (url: string) => /^https?:\/\/(localhost|127\.|\[::1\])/i.test(url.trim());

interface Props {
  /** Modelos que ofrece el servicio, para sugerir. */
  models: string[];
  onSaved: () => void;
}

export function OpenAiConfig({ models, onSaved }: Props) {
  const [saved, setSaved] = useState<OpenAiSettings | null>(null);
  const [preset, setPreset] = useState<OpenAiPreset["id"]>("gemini");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [context, setContext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchOpenAiSettings(controller.signal)
      .then((s) => {
        setSaved(s);
        setPreset(s.preset);
        setBaseUrl(s.baseUrl);
        setModel(s.model);
        setContext(String(s.contextTokens));
      })
      .catch((err: unknown) => controller.signal.aborted || setError(err instanceof Error ? err.message : String(err)));
    return () => controller.abort();
  }, []);

  if (!saved) return error ? <p className="text-xs text-red-600 dark:text-red-400">{error}</p> : null;

  const presetInfo = OPENAI_PRESETS.find((p) => p.id === preset)!;
  const local = isLocal(baseUrl);

  const choosePreset = (id: OpenAiPreset["id"]) => {
    const next = OPENAI_PRESETS.find((p) => p.id === id)!;
    setPreset(id);
    if (next.baseUrl) setBaseUrl(next.baseUrl);
    setContext(String(next.contextTokens));
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const result = await saveOpenAiSettings({
        preset,
        baseUrl,
        model,
        contextTokens: Number(context.replace(/\D/g, "")),
        // Sin clave escrita, queda la guardada.
        ...(apiKey ? { apiKey } : {}),
      });
      setSaved(result);
      setApiKey("");
      setDone(true);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-md border border-stone-200 p-3 text-xs dark:border-stone-700" role="group" aria-label="Configuración del servicio">
      <label className="block space-y-1">
        <span className="text-stone-500">Servicio</span>
        <select value={preset} onChange={(e) => choosePreset(e.target.value as OpenAiPreset["id"])} className={input} aria-label="Servicio">
          {OPENAI_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="text-stone-500">Dirección (termina en /v1 o parecido)</span>
        <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className={input} placeholder="https://…/v1" aria-label="Dirección del servicio" />
      </label>
      <label className="block space-y-1">
        <span className="text-stone-500">
          Clave {local ? "(un servidor local no la necesita)" : ""}
          {presetInfo.keyUrl && (
            <>
              {" "}
              · se saca en{" "}
              <a href={presetInfo.keyUrl} target="_blank" rel="noreferrer noopener" className="underline">
                {new URL(presetInfo.keyUrl).host}
              </a>
            </>
          )}
        </span>
        <input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          className={input}
          autoComplete="off"
          placeholder={saved.hasKey ? "Hay una guardada: dejalo vacío para conservarla" : ""}
          aria-label="Clave del servicio"
        />
      </label>
      <div className="flex gap-2">
        <label className="block flex-1 space-y-1">
          <span className="text-stone-500">Modelo</span>
          <input value={model} onChange={(e) => setModel(e.target.value)} list="openai-models" className={input} aria-label="Modelo del servicio" />
          <datalist id="openai-models">
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        <label className="block w-28 space-y-1" title="Cuánto lee el modelo de una vez. Si un chat no entra, se resume por tramos">
          <span className="text-stone-500">Contexto (tokens)</span>
          <input value={context} onChange={(e) => setContext(e.target.value)} inputMode="numeric" className={`${input} tabular-nums`} aria-label="Contexto en tokens" />
        </label>
      </div>
      {preset === "gemini" && (
        <p className="text-stone-500">En el nivel gratuito, Google puede usar lo que le mandás para mejorar sus modelos, y hay un tope de pedidos por minuto y por día.</p>
      )}
      {preset === "openrouter" && <p className="text-stone-500">Los modelos gratis terminan en “:free” y tienen un tope de pedidos por día.</p>}
      <div className="flex items-center gap-2">
        <button
          onClick={() => void save()}
          disabled={busy || !baseUrl.trim() || !model.trim()}
          className="rounded-md border border-stone-300 px-2 py-0.5 hover:bg-stone-100 disabled:opacity-40 dark:border-stone-700 dark:hover:bg-stone-800"
        >
          Guardar configuración
        </button>
        {done && <span className="text-emerald-700 dark:text-emerald-400">Guardada.</span>}
        {error && <span className="text-red-600 dark:text-red-400">{error}</span>}
      </div>
    </div>
  );
}
