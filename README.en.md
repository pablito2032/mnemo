# Mnemo

[Español](README.md) · **English**

Mnemo gathers the chats you've had with Claude, both in the app and in Claude Code, plus your OpenCode sessions, on your own PC. It sorts them by topic and builds **memory packs**: you pick the chats that matter for what you're about to do, and a new chat starts already knowing all of it, without turning on Claude's general memory.

Everything runs on your PC. Your chats never leave it unless you choose an external provider for summaries, and the app warns you first.

![A chat open with the pack panel on the right](docs/capturas/chat-y-paquete.png)

> [!NOTE]
> Mnemo is an independent project, not made by or affiliated with Anthropic. **The interface is in Spanish for now; English is coming soon.**

## What it does

- **Chat viewer:** list, full-text search, filters, seven sort orders, Markdown with syntax-highlighted code, and Claude Code steps (reasoning, tools, commands) folded away. App chats with regenerated answers let you switch between branches.
- **Import:** Claude Code and OpenCode sessions come in automatically while you work, each with its own switch. The official export of the app comes in on its own when it lands in Downloads; older OpenCode sessions can also be brought in with a command.
- **Memory packs:** collect chats, see with a meter how much of the context they take, and open them in a new chat in Claude, in Claude Code in the terminal, or in Claude Code on the web. Each chat goes in full, summarized, or as "just the useful parts".
- **Summaries:** with Ollama (local and free), with `claude -p` (uses your plan), or with any OpenAI-compatible provider.
- **Automatic topics:** groups your chats by topic with local embeddings and shows them as cards or as an Obsidian-style graph. Accepted topics become tags.
- **MCP connector:** Claude Code, Claude Desktop and OpenCode can search your chats and fetch your packs on their own.

| Home | Topics | Graph |
| --- | --- | --- |
| ![Home screen](docs/capturas/inicio.png) | ![Suggested topics](docs/capturas/temas.png) | ![Topic graph](docs/capturas/grafo.png) |

## Requirements

- **Windows 10 or 11.** A few features are Windows-only (see [below](#windows-only)). macOS and Linux are untested.
- **[Node.js](https://nodejs.org/) 24 or newer** (x64 or ARM64).
- **[Git](https://git-scm.com/)**, to download and update the project.
- **[Ollama](https://ollama.com/)** (optional), only for local summaries or automatic topics. Default models:
  - `gemma4:12b` to summarize and name topics (8 GB; runs well on a 12 GB GPU).
  - `qwen3-embedding:4b` to group by topic (2.5 GB). You can pick a lighter one from the Topics screen.
- **Claude Code** or **Claude Desktop** (optional), to open packs and use the connector.

## Installation

```sh
git clone https://github.com/pablito2032/mnemo.git
cd mnemo
npm install
npm run build
npm start
```

Open **http://127.0.0.1:4170** in your browser. The first time, the database is empty and the home screen explains how to bring your chats in.

The database and everything that's yours (exports, packs, backups) live in the `data/` folder, which git ignores.

For summaries and topics, install Ollama and pull the models:

```sh
winget install Ollama.Ollama
ollama pull gemma4:12b
ollama pull qwen3-embedding:4b
```

## Importing your chats

### Claude Code

With `npm start` running and **En vivo** ("Live", top right) on, new sessions are imported while you work. The list and the open chat update without reloading.

To bring in the sessions you already have:

```sh
npm run import -- claude-code
```

Mnemo reads `%USERPROFILE%\.claude\projects` (or `CLAUDE_CONFIG_DIR`, if you set it) and never changes anything there.

### OpenCode

```sh
npm run import -- opencode
```

Mnemo reads `%USERPROFILE%\.local\share\opencode\opencode.db` in read-only mode and changes nothing. If the file lives elsewhere, pass `--dir <path>` or set `MNEMO_OPENCODE_DB`. With `npm start`, the **OpenCode** switch (top right) keeps it up to date on its own; if the database is locked, Mnemo reads a temporary copy. Child sessions are imported flagged as subagents and hidden by the **Subagentes** (subagents) filter; archived sessions are skipped.

### Claude (the app)

Claude doesn't let other programs read app chats, so Mnemo uses the official export:

1. On claude.ai, go to **Settings → Privacy → Export data**.
2. You'll get an email with a link; download all the files (a `manifest` and several `.zip` files).
3. If `npm start` is running, Mnemo sees them land in Downloads and imports them once they're all there. The **Descargas** ("Downloads") button at the top shows what's missing.

You can also do it by hand: put the files in `data/exportaciones/YYYY-MM-DD/` and run:

```sh
npm run import -- claude-app
```

Claude lets you export the last 30 or 90 days or a date range. Mnemo infers the period from the oldest chat and only flags chats from that period as missing. If it gets it wrong, fix it in the **Descargas** panel ("Corregir el período") or with `--period auto|all|YYYY-MM-DD`.

## Building and opening a pack

1. Open a chat and click **+ Paquete**, or use the **+** on each row of the list. You can also add everything with a tag, or a whole topic from **Temas → Paquete ▾**.
2. In the right panel, choose how each chat goes: **Completo** (full), **Resumen** (summary) or **Solo lo útil** (just the useful parts). If a summary doesn't exist yet, the chat goes in full and the app tells you. With **+ entero**, Claude gets the summary plus the option to fetch the whole chat through the connector.
3. Check the meter: it tells you whether the pack fits in the context. If it doesn't, it suggests what to summarize or remove.
4. Under **Opciones ▸**, pick the destination: **Claude** (Desktop), **Code (terminal)** or **Code (nube)** (web).
5. Deliver it:
   - **Abrir con el texto**: opens a new chat with the pack already typed in (if it's short).
   - **Guardar .md y abrir**: saves the pack as a file in `data/paquetes/`, puts it on the clipboard to paste with Ctrl+V, and opens the new chat. In the terminal, Claude Code reads it by its path.
   - **Copiar**: copies the text to paste anywhere.

## MCP connector

The connector lets Claude search your chats and fetch your packs without copying anything. It has four tools: `search_chats`, `get_chat`, `list_packs` and `get_pack`. It reads the database directly, so **`npm start` doesn't need to be running**.

The easy way: the **Conector** button at the top shows the status in Claude Code, Claude Desktop and OpenCode and connects or disconnects each one with a click. Restart the client afterwards.

By hand, in Claude Code:

```sh
claude mcp add --scope user mnemo -- node C:/path/to/mnemo/src/mcp/index.ts
```

In Claude Desktop, add this to `claude_desktop_config.json` (Settings → Developer → Edit config):

```json
{
  "mcpServers": {
    "mnemo": { "command": "node", "args": ["C:/path/to/mnemo/src/mcp/index.ts"] }
  }
}
```

Then, in a new chat, you can ask: *"bring my Juego de plataformas pack"* or *"search my chats for what we said about Ollama"*.

## Summaries

In each chat, **Resúmenes ▾** lets you request, view and edit them. For several at once, the pack panel has "Resumir los que faltan" (summarize the missing ones). Before each batch you choose the provider:

| Provider | Cost | Where it runs |
| --- | --- | --- |
| **Ollama** | Free | On your PC |
| **`claude -p`** | Uses your Claude plan limits (the same as claude.ai and Claude Code) | Anthropic |
| **OpenAI-compatible** (Gemini, OpenRouter, LM Studio…) | Depends on the service | Wherever you choose; the app warns you if chats leave your PC |

> [!NOTE]
> With `ANTHROPIC_API_KEY` set, `claude -p` would bill the API instead of using your plan. Mnemo removes it when calling it, so summaries still use your plan.

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | Starts the app at http://127.0.0.1:4170 |
| `npm run build` | Builds the interface (needed after installing or updating) |
| `npm run import -- claude-code` | Imports Claude Code sessions (`--force` rereads them) |
| `npm run import -- claude-app` | Imports the newest export in `data/exportaciones/` (`--dir`, `--force`, `--period`) |
| `npm run import -- opencode` | Imports OpenCode sessions (`--dir`, `--force`); with `npm start` they also come in live |
| `npm run stats` | Counts chats, messages and tokens |
| `npm run summarize -- <id>` | Summarizes one chat (`--mode useful`, `--provider claude-code`, `--force`) |
| `npm run topics -- --names` | Groups chats by topic and prints the result, without saving tags |
| `npm run mcp` | Starts the connector over stdio, to try it by hand |
| `npm test` · `npm run test:e2e` · `npm run typecheck` | Tests, interface tests (with Edge) and type checks |

### Environment variables

| Variable | Purpose |
| --- | --- |
| `MNEMO_PORT` | A different port (default 4170) |
| `MNEMO_DATA_DIR` | A different folder for the database and data (default `data/`) |
| `MNEMO_PACKS_DIR` | A different folder for .md packs |
| `MNEMO_DOWNLOADS_DIR` | A different Downloads folder to watch |
| `CLAUDE_CONFIG_DIR` | Claude Code's folder, if it isn't the usual one |
| `MNEMO_OPENCODE_DB` | The path to `opencode.db`, if it isn't the usual one |
| `OLLAMA_HOST` | Ollama at another address (default http://127.0.0.1:11434) |

## Updating

```sh
git pull
npm install
npm run build
```

Then stop `npm start` (Ctrl+C) and start it again. The database upgrades itself on startup and your data in `data/` is left alone. Still, it's a good idea to copy `data/mnemo.db` before updating.

## Troubleshooting

### `better-sqlite3` won't load

`better-sqlite3` is the native part (the SQLite database) and ships with prebuilt Windows binaries. If startup shows `Could not locate the bindings file`, `NODE_MODULE_VERSION` or `is not a valid Win32 application`:

1. Check Node's version and architecture: `node -v` must say v24 or newer, and `node -p process.arch` must say `x64` or `arm64`.
2. Reinstall dependencies: delete the `node_modules` folder and run `npm install`.
3. If it still fails, build it locally: install the [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the "Desktop development with C++" workload and run `npm rebuild better-sqlite3 --build-from-source`.

The `npm install` warning about `allow-scripts` and `better-sqlite3` is harmless: the binary is already in the package and nothing needs to be built.

### Other issues

- **Port 4170 is taken:** `set MNEMO_PORT=4171` (in PowerShell: `$env:MNEMO_PORT=4171`) and `npm start`.
- **Summaries or topics say Ollama isn't there:** make sure it's running (`ollama list`) and has the models.
- **The export isn't imported automatically:** `npm start` must be running while you download the files. Otherwise, use `npm run import -- claude-app`.

## Windows only

These features rely on Windows tools and don't work, or are untested, elsewhere:

- **Opening Claude Code in the terminal** with the pack (uses Windows Terminal or PowerShell).
- **Highlighting the .md in File Explorer** when a pack is saved.
- **Copying the file to the clipboard** to paste with Ctrl+V.
- **Finding the Downloads folder** from the registry (if you moved it to another drive). On other systems, use `MNEMO_DOWNLOADS_DIR`.

The viewer, search, copied packs, summaries, topics and the connector don't depend on Windows.

## Documentation

The whole project is documented in [`docs/`](docs/00%20-%20Inicio.md) (in Spanish): the idea, the technical plan, the stages, every decision with its reasoning, and a log of each work session. It reads best when you open `docs/` as a vault in [Obsidian](https://obsidian.md/).

## License

[MIT](LICENSE).
