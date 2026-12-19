# Mnemo

**Español** · [English](README.en.md)

Mnemo reúne en tu PC los chats que tuviste con Claude, tanto en la app como en Claude Code, y también las sesiones de OpenCode. Los ordena por tema y arma **paquetes de memoria**: elegís los chats que importan para lo que vas a hacer y un chat nuevo arranca sabiendo todo eso, sin activar la memoria general de Claude.

Todo corre en tu PC. Tus chats no salen de ahí salvo que elijas un proveedor externo para los resúmenes, y en ese caso la app te avisa antes.

![Un chat abierto con el panel del paquete a la derecha](docs/capturas/chat-y-paquete.png)

> [!NOTE]
> Mnemo es un proyecto independiente: no es de Anthropic ni está afiliado a Anthropic. Por ahora la interfaz está en español y la versión en inglés viene pronto.

## Qué hace

- **Visor de chats:** lista, búsqueda de texto completo, filtros, siete órdenes, Markdown con código coloreado y los pasos de Claude Code (razonamientos, herramientas y comandos) plegados. En los chats de la app con respuestas regeneradas, se puede pasar de una rama a otra.
- **Importación:** las sesiones de Claude Code y de OpenCode entran solas mientras trabajás, cada una con su interruptor. La exportación oficial de la app entra sola cuando llega a Descargas; las sesiones viejas de OpenCode también se pueden traer con un comando.
- **Paquetes de memoria:** juntás chats, ves con un medidor cuánto del contexto ocupan y los abrís en un chat nuevo de Claude, de Claude Code en la terminal o de Claude Code en la nube. Cada chat va completo, resumido o con "solo lo útil".
- **Resúmenes:** con Ollama (local y gratis), con `claude -p` (usa tu plan) o con un proveedor compatible con OpenAI.
- **Temas automáticos:** agrupa los chats por tema con embeddings locales y los muestra en tarjetas o en un grafo, al estilo de Obsidian. Los temas aceptados pasan a ser etiquetas.
- **Conector MCP:** Claude Code, Claude Desktop y OpenCode pueden buscar en tus chats y traer tus paquetes por su cuenta.

| Inicio | Temas | Grafo |
| --- | --- | --- |
| ![Pantalla de inicio](docs/capturas/inicio.png) | ![Temas sugeridos](docs/capturas/temas.png) | ![Grafo de temas](docs/capturas/grafo.png) |

## Requisitos

- **Windows 10 u 11.** Algunas funciones son solo de Windows (ver [abajo](#solo-en-windows)). En macOS y Linux no se probó.
- **[Node.js](https://nodejs.org/) 24 o más nuevo** (x64 o ARM64).
- **[Git](https://git-scm.com/)**, para bajar el proyecto y actualizarlo.
- **[Ollama](https://ollama.com/)** (opcional), solo si querés resúmenes locales o temas automáticos. Los modelos que se usan por defecto:
  - `gemma4:12b` para resumir y nombrar los temas (8 GB; con una placa de video de 12 GB anda bien).
  - `qwen3-embedding:4b` para agrupar por tema (2,5 GB). Desde la pantalla Temas se puede elegir otro más liviano.
- **Claude Code** o **Claude Desktop** (opcionales), para abrir los paquetes y usar el conector.

## Instalación

```sh
git clone https://github.com/pablito2032/mnemo.git
cd mnemo
npm install
npm run build
npm start
```

Abrí **http://127.0.0.1:4170** en el navegador. La primera vez la base está vacía y la pantalla de inicio explica cómo traer los chats.

La base y todo lo tuyo (exportaciones, paquetes, respaldos) quedan en la carpeta `data/`, que git no versiona.

Si querés los resúmenes y los temas, instalá Ollama y bajá los modelos:

```sh
winget install Ollama.Ollama
ollama pull gemma4:12b
ollama pull qwen3-embedding:4b
```

## Importar los chats

### Claude Code

Con `npm start` abierto y **En vivo** prendido (arriba a la derecha), las sesiones nuevas se importan solas mientras trabajás. La lista y el chat abierto se actualizan sin recargar.

Para traer las sesiones que ya tenés:

```sh
npm run import -- claude-code
```

Mnemo lee `%USERPROFILE%\.claude\projects` (o `CLAUDE_CONFIG_DIR`, si lo usás) y no modifica nada ahí.

### OpenCode

```sh
npm run import -- opencode
```

Mnemo lee `%USERPROFILE%\.local\share\opencode\opencode.db` en solo lectura y no modifica nada. Si el archivo está en otra ruta, se indica con `--dir <ruta>` o con `MNEMO_OPENCODE_DB`. Con `npm start`, el interruptor **OpenCode** (arriba a la derecha) la mantiene al día sola; si la base está bloqueada, Mnemo lee una copia temporal. Las sesiones hijas se importan como subagentes y quedan ocultas con el filtro **Subagentes**; las archivadas se saltean.

### Claude (la app)

Claude no deja leer los chats de la app desde afuera, así que se usa la exportación oficial:

1. En claude.ai, andá a **Configuración → Privacidad → Exportar datos**.
2. Te llega un mail con el enlace; bajá todos los archivos (un `manifest` y varios `.zip`).
3. Si `npm start` está abierto, Mnemo los ve llegar a Descargas y los importa solo cuando están todos. El botón **Descargas** de arriba muestra qué falta.

También se puede hacer a mano: poné los archivos en `data/exportaciones/AAAA-MM-DD/` y corré:

```sh
npm run import -- claude-app
```

Claude deja exportar los últimos 30 o 90 días o un rango. Mnemo deduce el período por el chat más viejo y solo marca como faltantes los chats de ese período. Si se equivoca, se corrige en el panel **Descargas** ("Corregir el período") o con `--period auto|all|AAAA-MM-DD`.

## Armar y abrir un paquete

1. Abrí un chat y tocá **+ Paquete**, o usá el **+** de cada fila de la lista. También se puede sumar todo lo que tiene una etiqueta, o todo un tema desde **Temas → Paquete ▾**.
2. En el panel de la derecha, elegí cómo va cada chat: **Completo**, **Resumen** o **Solo lo útil**. Si un resumen todavía no existe, el chat va completo y la app lo avisa. Con **+ entero**, Claude recibe el resumen y la opción de traer el chat entero por el conector.
3. Mirá el medidor: dice si el paquete entra en el contexto. Si no entra, sugiere qué resumir o sacar.
4. En **Opciones ▸** elegí el destino: **Claude** (Desktop), **Code (terminal)** o **Code (nube)**.
5. Entregalo:
   - **Abrir con el texto**: abre el chat nuevo con el paquete ya escrito (si es corto).
   - **Guardar .md y abrir**: guarda el paquete como archivo en `data/paquetes/`, lo deja en el portapapeles para pegarlo con Ctrl+V y abre el chat nuevo. En la terminal, Claude Code lo lee por su ruta.
   - **Copiar**: copia el texto para pegarlo donde quieras.

## Conector MCP

El conector deja que Claude busque en tus chats y traiga tus paquetes sin copiar nada. Tiene cuatro herramientas: `search_chats`, `get_chat`, `list_packs` y `get_pack`. Lee la base directamente, así que **no hace falta tener `npm start` abierto**.

La forma más fácil: el botón **Conector** de arriba muestra el estado en Claude Code, Claude Desktop y OpenCode, y conecta o desconecta cada uno con un clic. Después hay que reiniciar el cliente.

A mano, en Claude Code:

```sh
claude mcp add --scope user mnemo -- node C:/ruta/a/mnemo/src/mcp/index.ts
```

En Claude Desktop, sumá esto a `claude_desktop_config.json` (en Configuración → Desarrollador → Editar configuración):

```json
{
  "mcpServers": {
    "mnemo": { "command": "node", "args": ["C:/ruta/a/mnemo/src/mcp/index.ts"] }
  }
}
```

Después, en un chat nuevo, se puede pedir: *"traé mi paquete Juego de plataformas"* o *"buscá en mis chats lo que hablamos de Ollama"*.

## Resúmenes

En cada chat, **Resúmenes ▾** permite pedirlos, verlos y editarlos. Para varios a la vez, el panel del paquete tiene "Resumir los que faltan". Antes de cada tanda se elige el proveedor:

| Proveedor | Costo | Dónde corre |
| --- | --- | --- |
| **Ollama** | Gratis | En tu PC |
| **`claude -p`** | Usa los límites de tu plan de Claude (los mismos que claude.ai y Claude Code) | Anthropic |
| **Compatible con OpenAI** (Gemini, OpenRouter, LM Studio…) | Depende del servicio | Donde elijas; la app avisa si los chats salen de la PC |

> [!NOTE]
> Con la variable `ANTHROPIC_API_KEY` definida, `claude -p` cobraría por la API en vez de usar tu plan. Mnemo la saca al llamarlo, así que los resúmenes usan tu plan igual.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm start` | Arranca la app en http://127.0.0.1:4170 |
| `npm run build` | Compila la interfaz (hace falta después de instalar o actualizar) |
| `npm run import -- claude-code` | Importa las sesiones de Claude Code (`--force` las relee) |
| `npm run import -- claude-app` | Importa la exportación más nueva de `data/exportaciones/` (`--dir`, `--force`, `--period`) |
| `npm run import -- opencode` | Importa las sesiones de OpenCode (`--dir`, `--force`); con `npm start` también entran en vivo |
| `npm run stats` | Cuenta chats, mensajes y tokens |
| `npm run summarize -- <id>` | Resume un chat (`--mode useful`, `--provider claude-code`, `--force`) |
| `npm run topics -- --names` | Agrupa por tema y muestra el resultado, sin guardar etiquetas |
| `npm run mcp` | Arranca el conector por stdio, para probarlo a mano |
| `npm test` · `npm run test:e2e` · `npm run typecheck` | Pruebas, pruebas de interfaz (con Edge) y tipos |

### Variables de entorno

| Variable | Para qué |
| --- | --- |
| `MNEMO_PORT` | Otro puerto (por defecto, 4170) |
| `MNEMO_DATA_DIR` | Otra carpeta para la base y los datos (por defecto, `data/`) |
| `MNEMO_PACKS_DIR` | Otra carpeta para los paquetes en .md |
| `MNEMO_DOWNLOADS_DIR` | Otra carpeta de Descargas para vigilar |
| `CLAUDE_CONFIG_DIR` | La carpeta de Claude Code, si no es la de siempre |
| `MNEMO_OPENCODE_DB` | La ruta de `opencode.db`, si no es la de siempre |
| `OLLAMA_HOST` | Ollama en otra dirección (por defecto, http://127.0.0.1:11434) |

## Actualizar

```sh
git pull
npm install
npm run build
```

Después, cerrá `npm start` (Ctrl+C) y volvé a abrirlo. La base se actualiza sola al arrancar y tus datos en `data/` no se tocan. Igual, conviene copiar `data/mnemo.db` antes de actualizar.

## Si algo falla

### `better-sqlite3` no carga

`better-sqlite3` es la parte nativa (la base SQLite) y ya trae los binarios armados para Windows. Si al arrancar aparece `Could not locate the bindings file`, `NODE_MODULE_VERSION` o `is not a valid Win32 application`:

1. Revisá la versión y la arquitectura de Node: `node -v` tiene que decir v24 o más, y `node -p process.arch`, `x64` o `arm64`.
2. Reinstalá las dependencias: borrá la carpeta `node_modules` y corré `npm install`.
3. Si sigue igual, compilalo en tu PC. Instalá las [Build Tools de Visual Studio](https://visualstudio.microsoft.com/visual-cpp-build-tools/) con la carga "Desarrollo para el escritorio con C++" y corré `npm rebuild better-sqlite3 --build-from-source`.

El aviso de `npm install` sobre `allow-scripts` y `better-sqlite3` no es un problema: el binario ya viene en el paquete y no hace falta compilar.

### Otras

- **El puerto 4170 está ocupado:** `set MNEMO_PORT=4171` (en PowerShell: `$env:MNEMO_PORT=4171`) y `npm start`.
- **Los resúmenes o los temas dicen que no hay Ollama:** fijate que esté abierto (`ollama list`) y que tenga los modelos.
- **La exportación no se importa sola:** `npm start` tiene que estar abierto mientras bajás los archivos. Si no, usá `npm run import -- claude-app`.

## Solo en Windows

Estas funciones usan herramientas de Windows y en otros sistemas no andan o no se probaron:

- **Abrir Claude Code en la terminal** con el paquete (usa Windows Terminal o PowerShell).
- **Marcar el .md en el Explorador** al guardar un paquete.
- **Copiar el archivo al portapapeles** para pegarlo con Ctrl+V.
- **Encontrar la carpeta Descargas** desde el registro (si la moviste a otro disco). En otros sistemas se usa `MNEMO_DOWNLOADS_DIR`.

El visor, la búsqueda, los paquetes copiados, los resúmenes, los temas y el conector no dependen de Windows.

## Documentación

El proyecto está documentado entero en [`docs/`](docs/00%20-%20Inicio.md): la idea, el plan técnico, las etapas, cada decisión con su porqué y una bitácora de cada sesión. Se lee mejor abriendo `docs/` como bóveda en [Obsidian](https://obsidian.md/).

## Licencia

[MIT](LICENSE).
