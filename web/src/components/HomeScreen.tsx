// Inicio (decisión 0066): lo que se ve sin chat abierto. Cuenta qué hay
// guardado, muestra los paquetes recientes y cómo está la importación, y da
// los accesos a Temas y al conector. Con la base vacía, explica cómo empezar.

import { useEffect, useState, type ReactNode } from "react";
import type { ConnectorStatus } from "../../../src/core/api.ts";
import * as api from "../api.ts";
import { formatNumber } from "../format.ts";
import { useLive } from "../live.ts";
import { newPack, openPanel, selectPack, usePacks } from "../packs.ts";
import { dotClass, type DotState } from "./barStyles.ts";
import { Logo } from "./Logo.tsx";

interface Props {
  onOpenTopics: () => void;
}

/** Paquetes recientes que se muestran. */
const RECENT_PACKS = 4;

const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** "hoy a las 10:28", "ayer", "25 nov". */
function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days === 0) return `hoy a las ${d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
  if (days === 1) return "ayer";
  return d.toLocaleDateString("es-AR", { day: "numeric", month: "short", ...(d.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
}

/** Tokens en forma corta: 65 M, 980 mil. */
function shortTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("es-AR", { maximumFractionDigits: n >= 10_000_000 ? 0 : 1 })} M`;
  if (n >= 1_000) return `${Math.round(n / 1_000).toLocaleString("es-AR")} mil`;
  return formatNumber(n);
}

export function HomeScreen({ onOpenTopics }: Props) {
  const live = useLive();
  const packs = usePacks();
  const [stats, setStats] = useState<api.SourceStats[] | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [connector, setConnector] = useState<ConnectorStatus | null>(null);

  // Los números se vuelven a pedir cuando entran chats (lectura en vivo, Descargas).
  useEffect(() => {
    const ctrl = new AbortController();
    api.fetchStats(ctrl.signal).then(
      (s) => {
        setStats(s);
        setStatsError(null);
      },
      (err: unknown) => !ctrl.signal.aborted && setStatsError(errorMessage(err)),
    );
    return () => ctrl.abort();
  }, [live.version]);
  useEffect(() => {
    const ctrl = new AbortController();
    api.fetchConnector(ctrl.signal).then(setConnector, () => undefined);
    return () => ctrl.abort();
  }, []);

  const code = stats?.find((s) => s.source === "claude-code");
  const app = stats?.find((s) => s.source === "claude-app");
  const opencode = stats?.find((s) => s.source === "opencode");
  const total = (code?.conversations ?? 0) + (app?.conversations ?? 0) + (opencode?.conversations ?? 0);
  const tokens = (code?.tokens ?? 0) + (app?.tokens ?? 0) + (opencode?.tokens ?? 0);
  const empty = stats !== null && total === 0;
  const recent = [...(packs.list ?? [])].sort((a, b) => (b.lastUsedAt ?? b.updatedAt).localeCompare(a.lastUsedAt ?? a.updatedAt)).slice(0, RECENT_PACKS);

  const liveStatus = live.status;
  const opencodeStatus = live.opencode;
  const exportStatus = live.exports;
  const connectedIn = connector?.clients.filter((c) => c.state === "connected").map((c) => c.name) ?? [];

  return (
    <div className="mx-auto max-w-3xl px-8 pt-12 pb-16 text-sm">
      <header className="flex items-center gap-4">
        <Logo size={48} />
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Mnemo</h2>
          <p className="text-stone-500 dark:text-stone-400">Tus chats de Claude y de OpenCode en un solo lugar, listos para pasarle memoria a un chat nuevo.</p>
        </div>
      </header>

      {statsError ? (
        <p className="mt-8 text-red-700 dark:text-red-400">No se pudieron traer los números: {statsError}</p>
      ) : stats === null ? (
        <p className="mt-8 text-stone-500">Cargando…</p>
      ) : empty ? (
        <FirstSteps />
      ) : (
        <>
          <dl aria-label="Chats guardados" className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="Chats" value={formatNumber(total)} />
            <Stat label="De Claude Code" value={formatNumber(code?.conversations ?? 0)} />
            <Stat label="De la app" value={formatNumber(app?.conversations ?? 0)} />
            <Stat label="De OpenCode" value={formatNumber(opencode?.conversations ?? 0)} />
            <Stat label="Tokens guardados" value={`~${shortTokens(tokens)}`} />
          </dl>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <Card title="Paquetes recientes">
              {recent.length === 0 ? (
                <p className="text-stone-500 dark:text-stone-400">
                  Todavía no armaste ninguno. Un paquete junta chats para que un chat nuevo los herede como memoria.
                </p>
              ) : (
                <ul className="-mx-2 space-y-0.5">
                  {recent.map((p) => (
                    <li key={p.id}>
                      <button
                        onClick={() => {
                          openPanel();
                          void selectPack(p.id);
                        }}
                        className="flex w-full items-baseline gap-2 rounded-md px-2 py-1 text-left hover:bg-stone-100 dark:hover:bg-stone-800"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                        <span className="shrink-0 text-xs text-stone-500">
                          {plural(p.items, "chat", "chats")} · {p.lastUsedAt ? `usado ${when(p.lastUsedAt)}` : `editado ${when(p.updatedAt)}`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button
                onClick={() => {
                  openPanel();
                  void newPack("Paquete nuevo");
                }}
                className="mt-3 text-indigo-600 hover:underline dark:text-indigo-300"
              >
                + Nuevo paquete
              </button>
            </Card>

            <Card title="Temas">
              <p className="text-stone-500 dark:text-stone-400">
                Tus chats agrupados por tema, en una lista para revisarlos y aceptarlos como etiqueta, o en un grafo que muestra cómo se conectan.
              </p>
              <button onClick={onOpenTopics} className="mt-3 text-indigo-600 hover:underline dark:text-indigo-300">
                Abrir Temas →
              </button>
            </Card>

            <Card title="Importación">
              <ul className="space-y-2">
                <StatusLine
                  state={!liveStatus ? "loading" : !liveStatus.enabled ? "off" : liveStatus.error || !liveStatus.watching ? "warn" : "on"}
                  label="Claude Code, en vivo"
                  detail={
                    !liveStatus
                      ? "…"
                      : !liveStatus.enabled
                        ? "apagada: las sesiones nuevas no se importan solas"
                        : liveStatus.lastSyncAt
                          ? `última sesión importada ${when(liveStatus.lastSyncAt)}`
                          : "mirando las sesiones nuevas"
                  }
                />
                <StatusLine
                  state={!opencodeStatus ? "loading" : !opencodeStatus.enabled ? "off" : opencodeStatus.error || !opencodeStatus.watching ? "warn" : "on"}
                  label="OpenCode, en vivo"
                  detail={
                    !opencodeStatus
                      ? "…"
                      : !opencodeStatus.enabled
                        ? "apagada: las sesiones nuevas no se importan solas"
                        : opencodeStatus.error
                          ? opencodeStatus.error
                          : opencodeStatus.lastSyncAt
                            ? `última sesión importada ${when(opencodeStatus.lastSyncAt)}`
                            : "mirando las sesiones nuevas"
                  }
                />
                <StatusLine
                  state={
                    !exportStatus
                      ? "loading"
                      : !exportStatus.enabled
                        ? "off"
                        : exportStatus.error || !exportStatus.watching
                          ? "warn"
                          : exportStatus.pending
                            ? "busy"
                            : "on"
                  }
                  label="Claude (la app), por Descargas"
                  detail={
                    !exportStatus
                      ? "…"
                      : exportStatus.last
                        ? `última exportación importada ${when(exportStatus.last.at)}`
                        : exportStatus.enabled
                          ? "esperando una exportación"
                          : "apagada: la exportación se importa a mano"
                  }
                />
              </ul>
              {(code?.missing ?? 0) + (app?.missing ?? 0) > 0 && (
                <p className="mt-2 text-xs text-stone-500">
                  {plural((code?.missing ?? 0) + (app?.missing ?? 0), "chat ya no está", "chats ya no están")} en la última exportación (siguen guardados acá).
                </p>
              )}
            </Card>

            <Card title="Conector">
              <ul className="space-y-2">
                <StatusLine
                  state={connector === null ? "loading" : connectedIn.length ? "on" : "off"}
                  label={connectedIn.length ? `Conectado en ${connectedIn.join(" y ")}` : "Sin conectar"}
                  detail={
                    connectedIn.length
                      ? "Claude puede buscar tus chats y traer tus paquetes, sin que Mnemo esté abierto."
                      : "Con el conector, Claude busca tus chats y trae tus paquetes. Se conecta desde «Conector», arriba a la derecha."
                  }
                />
              </ul>
            </Card>
          </div>

          <p className="mt-8 text-center text-stone-500 dark:text-stone-400">
            Elegí un chat de la lista o buscá con <kbd className="rounded border border-stone-300 px-1 text-xs dark:border-stone-600">Ctrl</kbd>+
            <kbd className="rounded border border-stone-300 px-1 text-xs dark:border-stone-600">K</kbd>.
          </p>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white px-4 py-3 dark:border-stone-800 dark:bg-stone-900">
      <dt className="text-xs text-stone-500 dark:text-stone-400">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-stone-500 uppercase dark:text-stone-400">{title}</h3>
      {children}
    </section>
  );
}

function StatusLine({ state, label, detail }: { state: DotState; label: string; detail: string }) {
  return (
    <li className="flex gap-2.5">
      <span aria-hidden className={`mt-1.5 ${dotClass(state)}`} />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-stone-500 dark:text-stone-400">{detail}</span>
      </span>
    </li>
  );
}

/** Con la base vacía: cómo traer los chats. */
function FirstSteps() {
  return (
    <section aria-label="Primeros pasos" className="mt-8 rounded-lg border border-dashed border-stone-300 p-6 dark:border-stone-700">
      <h3 className="text-base font-semibold">Todavía no hay chats guardados</h3>
      <ol className="mt-3 list-decimal space-y-3 pl-5 text-stone-600 dark:text-stone-300">
        <li>
          <b>Claude Code:</b> con «En vivo» prendido (arriba a la derecha), las sesiones se importan solas mientras trabajás. Para traer las que ya tenés:{" "}
          <code className="rounded bg-stone-100 px-1 text-xs dark:bg-stone-800">npm run import -- claude-code</code>.
        </li>
        <li>
          <b>Claude (la app):</b> pedí la exportación en claude.ai, en Configuración → Privacidad → Exportar datos. Cuando bajes los archivos del mail a
          Descargas, Mnemo la importa sola.
        </li>
        <li>
          <b>OpenCode:</b> con «OpenCode» prendido (arriba a la derecha), las sesiones se importan solas mientras trabajás. Para traer las que ya tenés:{" "}
          <code className="rounded bg-stone-100 px-1 text-xs dark:bg-stone-800">npm run import -- opencode</code>.
        </li>
      </ol>
    </section>
  );
}
