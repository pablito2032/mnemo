// Conector MCP (decisiones 0055 y 0071), en la cabecera junto a "Descargas".
// El punto dice cómo está: verde si está conectado en algún cliente, ámbar
// si un "mnemo" apunta a otra carpeta, hueco si en ninguno.
// El panel tiene una fila por cliente (estado y Conectar / Desconectar) y
// abajo el tope de tokens por respuesta (decisión 0052).

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectorClient, ConnectorClientId, ConnectorStatus } from "../../../src/core/api.ts";
import * as api from "../api.ts";
import { formatNumber } from "../format.ts";
import { barButton, barPopover, dotClass } from "./barStyles.ts";

/** Aviso que queda en la fila de un cliente hasta que se cierra. */
interface Notice {
  text: string;
  backup: string | null;
}

const buttonClass =
  "rounded-md border border-stone-300 px-2 py-0.5 whitespace-nowrap hover:bg-stone-100 disabled:opacity-60 dark:border-stone-700 dark:hover:bg-stone-800";

/** "las 11:51", o "el 19/11 a las 11:51" si no es de hoy. */
function startTime(iso: string | null): string {
  if (!iso) return "antes";
  const date = new Date(iso);
  const time = date.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (date.toDateString() === new Date().toDateString()) return `las ${time}`;
  return `el ${date.toLocaleDateString("es-AR", { day: "numeric", month: "numeric" })} a las ${time}`;
}

/** Qué hay que hacer para que el cliente tome el cambio. */
function restartNotice(client: ConnectorClient, connected: boolean, wasRunning: boolean): string {
  if (client.id === "claude-code") {
    return connected
      ? "Conectado. Las sesiones de Claude Code que ya estaban abiertas no lo ven: salí con exit y volvé a entrar, o reconectalo en /mcp (/clear no alcanza)."
      : "Desconectado. Las sesiones abiertas lo siguen usando hasta que salgas con exit.";
  }
  if (client.id === "opencode") {
    return connected
      ? "Conectado. Las sesiones de OpenCode que ya estaban abiertas no lo ven: salí de OpenCode y volvé a abrirlo."
      : "Desconectado. Las sesiones de OpenCode abiertas lo siguen usando hasta que salgas y vuelvas a entrar.";
  }
  const restart = "Cerrá Claude Desktop del todo (también desde el ícono de la bandeja, junto al reloj) y volvé a abrirlo para que lo tome.";
  const check = wasRunning ? " Como estaba abierto, después mirá acá que siga diciendo lo mismo: si no, repetilo con Desktop cerrado." : "";
  return `${connected ? "Conectado" : "Desconectado"}. ${restart}${check}`;
}

export function ConnectorButton() {
  const [status, setStatus] = useState<ConnectorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<Partial<Record<ConnectorClientId, Notice>>>({});
  const box = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async (signal: AbortSignal | null) => {
    try {
      setStatus(await api.fetchConnector(signal));
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  // Al cargar, para el punto; y cada vez que se abre, por si cambió afuera.
  useEffect(() => {
    const ctrl = new AbortController();
    void refresh(ctrl.signal);
    return () => ctrl.abort();
  }, [refresh, open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const clients = status?.clients ?? [];
  const dot = dotClass(
    status === null && !error
      ? "loading"
      : clients.some((c) => c.state === "other" || c.pendingRestart)
        ? "warn"
        : clients.some((c) => c.state === "connected")
          ? "on"
          : "off",
  );
  const connectedIn = clients.filter((c) => c.state === "connected").map((c) => c.name);

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="panel-conector"
        title={
          connectedIn.length
            ? `Conector de Mnemo conectado en ${connectedIn.join(" y ")}`
            : "Conectar Mnemo a Claude Code, Claude Desktop u OpenCode, para que busquen y lean tus chats"
        }
        className={barButton(open)}
      >
        <span aria-hidden className={dot} />
        Conector
      </button>
      {open && (
        <div id="panel-conector" role="dialog" aria-label="Conector de Mnemo" className={barPopover("right", "w-96")}>
          <p className="text-stone-600 dark:text-stone-300">
            Con el conector, Claude busca y lee tus chats guardados y trae tus paquetes, sin que tengas Mnemo abierto. Todo queda en tu PC.
          </p>
          {!status && !error && <p className="text-stone-500">Mirando cómo está…</p>}
          {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
          {clients.map((client) => (
            <ClientRow
              key={client.id}
              client={client}
              notice={notices[client.id] ?? null}
              onDone={(result, connected) => {
                setStatus(result.status);
                setNotices((n) => ({ ...n, [client.id]: { text: restartNotice(client, connected, client.running), backup: result.backup } }));
              }}
              onCloseNotice={() => setNotices((n) => ({ ...n, [client.id]: undefined }))}
            />
          ))}
          {status && <PageTokensInput status={status} onSaved={(pageTokens) => setStatus({ ...status, pageTokens })} />}
        </div>
      )}
    </div>
  );
}

function ClientRow({
  client,
  notice,
  onDone,
  onCloseNotice,
}: {
  client: ConnectorClient;
  notice: Notice | null;
  onDone: (result: Awaited<ReturnType<typeof api.setConnector>>, connected: boolean) => void;
  onCloseNotice: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const change = async (connected: boolean) => {
    setBusy(true);
    setError(null);
    try {
      onDone(await api.setConnector(client.id, connected), connected);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(client.manual);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("No se pudo copiar: seleccionalo a mano.");
    }
  };

  const label = !client.installed
    ? "No instalado"
    : client.state === "connected"
      ? "Conectado"
      : client.state === "other"
        ? "Apunta a otra carpeta"
        : "No conectado";
  const labelClass = client.pendingRestart
    ? "text-amber-700 dark:text-amber-400"
    : client.state === "connected"
      ? "text-emerald-700 dark:text-emerald-400"
      : client.state === "other"
        ? "text-amber-700 dark:text-amber-400"
        : "text-stone-500";

  return (
    <section aria-label={client.name} className="space-y-1.5 border-t border-stone-200 pt-2 dark:border-stone-700">
      <div className="flex items-center gap-2">
        <span className="font-medium">{client.name}</span>
        <span className={labelClass}>{client.pendingRestart ? `${label}, falta reiniciar` : label}</span>
        <span className="ml-auto flex gap-1.5">
          {client.installed && client.state !== "connected" && (
            <button onClick={() => void change(true)} disabled={busy} className={buttonClass}>
              {client.state === "other" ? "Reconectar" : "Conectar"}
            </button>
          )}
          {client.installed && client.state !== "disconnected" && (
            <button onClick={() => void change(false)} disabled={busy} className={buttonClass}>
              Desconectar
            </button>
          )}
        </span>
      </div>

      {client.state === "other" && client.registered && <p className="break-all text-stone-500">Registrado hoy: {client.registered}</p>}
      {client.pendingRestart && client.id === "opencode" && (
        <p className="text-amber-700 dark:text-amber-400">
          OpenCode está abierto desde {startTime(client.startedAt)}, antes del último cambio: todavía no lo tomó. Salí de OpenCode del todo y volvé a abrirlo.
        </p>
      )}
      {client.pendingRestart && client.id === "claude-desktop" && (
        <p className="text-amber-700 dark:text-amber-400">
          Claude Desktop está abierto desde {startTime(client.startedAt)}, antes del último cambio: todavía no lo tomó. Salí desde el ícono de la bandeja, junto
          al reloj (clic derecho → Salir), y volvé a abrirlo. Cerrar la ventana no alcanza.
        </p>
      )}
      {client.installed && client.id === "claude-desktop" && client.running && !client.pendingRestart && !notice && (
        <p className="text-amber-700 dark:text-amber-400">
          Claude Desktop está abierto. Conviene cerrarlo del todo antes de tocar el conector: si se cierra después, podría volver a escribir su configuración
          sin el cambio.
        </p>
      )}
      {client.installed && (client.id === "claude-desktop" || client.id === "opencode") && client.state === "disconnected" && !notice && (
        <p className="text-stone-500">Antes de cambiar su configuración se guarda un respaldo en data/respaldos.</p>
      )}
      {!client.installed && (
        <div className="space-y-1">
          <p className="text-stone-500">
            {client.id === "claude-code"
              ? "No se encontró el comando claude. Si lo instalás después, volvé acá; o registralo a mano con:"
              : client.id === "opencode"
                ? "No se encontró el comando opencode. Si lo instalás después, volvé acá; o sumá este bloque a ~/.config/opencode/opencode.json:"
                : "No se encontró su configuración. Si lo instalás, abrilo una vez y volvé acá; o sumá este bloque a claude_desktop_config.json:"}
          </p>
          <pre className="overflow-x-auto rounded bg-stone-100 p-1.5 font-mono text-[11px] dark:bg-stone-800">{client.manual}</pre>
          <button onClick={() => void copy()} className={buttonClass}>
            {copied ? "Copiado" : "Copiar"}
          </button>
        </div>
      )}

      {notice && (
        <div role="status" className="flex gap-2 rounded bg-sky-50 p-1.5 text-sky-900 dark:bg-sky-950 dark:text-sky-200">
          <div className="space-y-1">
            <p>{notice.text}</p>
            {notice.backup && <p className="break-all opacity-80">Respaldo: {notice.backup}</p>}
          </div>
          <button onClick={onCloseNotice} aria-label="Cerrar el aviso" title="Cerrar el aviso" className="ml-auto self-start px-1">
            ×
          </button>
        </div>
      )}
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </section>
  );
}

function PageTokensInput({ status, onSaved }: { status: ConnectorStatus; onSaved: (value: number) => void }) {
  const [draft, setDraft] = useState(String(status.pageTokens));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(String(status.pageTokens)), [status.pageTokens]);

  const save = async () => {
    const next = Number(draft.trim().replace(/\./g, ""));
    if (!draft.trim() || next === status.pageTokens) {
      setDraft(String(status.pageTokens));
      return;
    }
    setError(null);
    try {
      onSaved((await api.saveMcpPageTokens(next)).mcpPageTokens);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setDraft(String(status.pageTokens));
    }
  };

  return (
    <div className="space-y-1 border-t border-stone-200 pt-2 dark:border-stone-700">
      <label className="flex items-center gap-1.5">
        <span className="font-medium">Tope por respuesta:</span>
        <input
          inputMode="numeric"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          aria-label="Tope de tokens por respuesta del conector"
          className="w-20 rounded-md border border-stone-300 bg-stone-50 px-1.5 py-0.5 tabular-nums outline-none focus:border-indigo-500 dark:border-stone-700 dark:bg-stone-950"
        />
        tokens
        {saved && <span className="text-emerald-700 dark:text-emerald-400">Guardado</span>}
      </label>
      <p className="text-stone-500">
        Cuánto trae como máximo cada llamada al leer un chat o un paquete; lo que no entra sigue en la página siguiente. Entre{" "}
        {formatNumber(status.minPageTokens)} y {formatNumber(status.maxPageTokens)}. Claude Code avisa desde 10.000. Se aplica en la próxima llamada, sin
        reiniciar.
      </p>
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
