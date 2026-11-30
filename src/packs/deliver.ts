// Entrega de un paquete al chat nuevo (decisiones 0004, 0040 y 0041): el link
// de Claude Desktop con el texto precargado; el archivo .md guardado en la
// carpeta de paquetes, marcado en el Explorador y copiado para pegarlo; o una
// terminal con Claude Code que lee ese archivo.

import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PackTarget } from "../core/api.ts";

/**
 * Link que abre un chat nuevo con el texto precargado, para revisarlo y
 * mandarlo. La terminal no tiene link: se abre con openTerminal.
 */
export function launchUrl(target: Exclude<PackTarget, "terminal">, text: string): string {
  const base = target === "code" ? "claude://code/new" : "claude://claude.ai/new";
  return `${base}?q=${encodeURIComponent(text)}`;
}

/** Nombre de archivo seguro en Windows: "Mnemo - <paquete> - 2026-10-24 1530.md". */
export function packFileName(packName: string, date = new Date()): string {
  const safe = packName
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `Mnemo - ${safe || "Paquete"} - ${stamp}.md`;
}

/** Guarda el paquete y devuelve la ruta. Si ya hay uno con ese nombre (mismo minuto), lo reemplaza. */
export function savePackFile(dir: string, fileName: string, markdown: string): string {
  const path = join(dir, fileName);
  writeFileSync(path, markdown, "utf8");
  return path;
}

/** En las pruebas (MNEMO_NO_REVEAL) y fuera de Windows no se abre ni se copia nada. */
const canReveal = () => process.platform === "win32" && !process.env["MNEMO_NO_REVEAL"];

/** Entre comillas simples de PowerShell: solo hay que duplicar las simples. */
const psQuote = (text: string) => `'${text.replace(/'/g, "''")}'`;

/**
 * Deja el archivo en el portapapeles como archivo, igual que Ctrl+C en el
 * Explorador, para pegarlo con Ctrl+V en el chat (decisión 0041).
 */
export function copyFileToClipboard(path: string): void {
  if (!canReveal()) return;
  // Sin detached: con él, Set-Clipboard termina bien pero el portapapeles queda igual.
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `Set-Clipboard -LiteralPath ${psQuote(path)}`], {
    stdio: "ignore",
    windowsHide: true,
  });
  child.on("error", (err) => console.error("No se pudo copiar el archivo:", err.message));
  child.unref();
}

/**
 * El script que corre la terminal: entra a la carpeta y abre Claude Code con
 * el mensaje. `--add-dir` le da permiso de leer la carpeta del paquete, que
 * queda fuera de la sesión, sin preguntar. Va después del mensaje porque
 * acepta varias carpetas seguidas y se tragaría el mensaje como otra.
 */
export function terminalScript(dir: string, prompt: string, readDir: string): string {
  return `﻿Set-Location -LiteralPath ${psQuote(dir)}\r\nclaude ${psQuote(prompt)} --add-dir ${psQuote(readDir)}\r\n`;
}

/**
 * Abre una terminal en `dir` con Claude Code y el primer mensaje escrito
 * (decisión 0041). El mensaje va en un script de PowerShell y no en la línea
 * de comandos: Windows Terminal parte los argumentos en cada ";" y los saltos
 * de línea no sobreviven. El script lleva BOM para que PowerShell 5.1 lea bien
 * los acentos. Sin Windows Terminal, abre una ventana de PowerShell sola.
 */
export function openTerminal(dir: string, prompt: string, readDir: string): void {
  if (!canReveal()) return;
  const script = join(tmpdir(), "mnemo-claude-code.ps1");
  writeFileSync(script, terminalScript(dir, prompt, readDir), "utf8");
  const shell = ["powershell.exe", "-NoLogo", "-NoExit", "-ExecutionPolicy", "Bypass", "-File", script];
  const fallback = () => {
    const child = spawn(shell[0]!, shell.slice(1), { cwd: dir, detached: true, stdio: "ignore" });
    child.on("error", (err) => console.error("No se pudo abrir la terminal:", err.message));
    child.unref();
  };
  const wt = spawn("wt.exe", ["-d", dir, ...shell], { detached: true, stdio: "ignore" });
  wt.on("error", fallback);
  wt.unref();
}

/** Abre el Explorador con el archivo marcado. */
export function revealInExplorer(path: string): void {
  if (!canReveal()) return;
  // explorer quiere /select,"ruta" tal cual: sin comillas alrededor de todo el argumento.
  const child = spawn("explorer.exe", [`/select,"${path}"`], { detached: true, stdio: "ignore", windowsVerbatimArguments: true });
  child.on("error", (err) => console.error("No se pudo abrir el Explorador:", err.message));
  child.unref();
}
