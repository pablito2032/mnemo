---
tags: [mnemo, decision]
numero: 0041
estado: aceptada
fecha: 2026-10-24
---

# 0041 · Claude Code en la terminal

**Estado:** aceptada · **Fecha:** 2026-10-24

## Contexto
En la primera prueba real de la entrega ([[0040 - Paquetes en modo completo|0040]]), Pablo encontró tres cosas:

- **"Claude Code" abría la nube.** `claude://code/new` abre Claude Code en la nube desde Desktop, y la nube gasta créditos aparte. Pablo no siempre tiene créditos: quiere poder abrir una sesión en la terminal de su PC, que usa el plan.
- **El archivo no se adjunta solo.** Con "Como archivo", Desktop abre el chat pero el .md no aparece adjunto. Ningún link de Desktop adjunta archivos: hay que arrastrarlo desde el Explorador.
- **Desktop muestra un aviso.** Al abrir un link con texto precargado, Desktop avisa que podría ser malicioso. El aviso es de Desktop y Mnemo no lo puede evitar.

Además, el mensaje de "Como archivo" para Claude Code le pedía leer el archivo por su ruta. La nube no ve los archivos de esta PC, así que con la nube ese mensaje no servía.

## Decisión
**Tres destinos.** "Abrir en" pasa a tener tres opciones (Pablo eligió la recomendada):

| Destino | `target` | Qué abre |
| --- | --- | --- |
| Claude | `claude` | Un chat nuevo en Claude Desktop (link `claude://claude.ai/new`) |
| Code (terminal) | `terminal` | Claude Code en una terminal de esta PC |
| Code (nube) | `code` | Claude Code en la nube desde Desktop (link `claude://code/new`), que gasta créditos |

**La terminal:**
- Siempre va como archivo. El panel muestra un solo botón, "Abrir en la terminal", además de "Copiar" y "Ver texto". Mnemo guarda el .md y abre Windows Terminal (o PowerShell, si no está) con `claude 'Leé entero el archivo <ruta>…'`, y la nota del paquete va al final del mensaje.
- El .md queda en la carpeta de paquetes, fuera de la carpeta de la sesión, y Claude Code pedía permiso para leerlo. Desde el 2026-10-25 el script pasa `--add-dir <carpeta del .md>`, que da permiso de lectura sin preguntar. Va **después** del mensaje: `--add-dir` acepta varias carpetas seguidas y, puesto antes, se tragaría el mensaje como otra carpeta.
- El mensaje viaja en un script de PowerShell (`%TEMP%\mnemo-claude-code.ps1`, con BOM para que PowerShell 5.1 lea bien los acentos) y no en la línea de comandos. Windows Terminal parte los argumentos en cada `;`, y por la línea de comandos los saltos de línea no llegan bien.

**La carpeta de la sesión.** Pablo prefirió elegirla, con una recomendada:
- Un selector "Carpeta:" que aparece solo con la terminal.
- La recomendada es el proyecto con más sesiones de Claude Code en el paquete (a la par, el más reciente). Si el paquete no tiene sesiones de Claude Code, es la carpeta del usuario.
- Después vienen los demás proyectos del paquete, la carpeta del usuario, los proyectos del resto de la base y "Otra carpeta…" para escribirla a mano.
- Se guarda en `packs.work_dir`; null usa la recomendada. Al abrir, Mnemo revisa que la carpeta exista.

**Copiar el archivo al portapapeles.** Con "Como archivo" en Desktop o en la nube, además de marcar el .md en el Explorador, Mnemo lo copia como archivo (`Set-Clipboard -LiteralPath`), igual que Ctrl+C en el Explorador. Así alcanza con Ctrl+V en el chat. Hay que probar que Desktop lo acepte.

**El mensaje para la nube.** Pide adjuntar el archivo, igual que en Desktop. Solo la terminal lo lee por la ruta.

**Migración 009:**
- Rehace `packs` para sumar `terminal` al CHECK y la columna `work_dir`.
- `migrate()` admite la marca `-- mnemo:sin-claves-foraneas`: apaga las claves foráneas durante esa migración y al final corre `foreign_key_check`. Es el procedimiento de SQLite para rehacer una tabla sin que el `DROP` borre en cascada los chats de los paquetes (`pack_items`) ni deje los usos (`launches`) sin paquete.

## Consecuencias
- Los paquetes se pueden usar con Claude Code sin créditos de la nube.
- Claude Code arranca en el proyecto, con el código a mano.
- La terminal abre una sesión interactiva normal. Si algún día hay `ANTHROPIC_API_KEY`, Claude Code pregunta si usarla. Mnemo no la toca.
- Falta probar con Desktop de verdad que Ctrl+V pegue el archivo.
- Lanzada con `detached`, la copia al portapapeles no tenía efecto: Set-Clipboard terminaba sin error y el portapapeles quedaba igual. Por eso se lanza sin esa opción.

## Alternativas descartadas
- **Pasar el paquete entero como argumento de `claude`.** Windows corta la línea de comandos en unos 32 mil caracteres, y la terminal tampoco haría algo mejor con un texto largo pegado.
- **`claude -p`.** Responde una vez y termina. Además, CLAUDE.md pide avisar antes de usarlo.
- **Un ajuste aparte "terminal / nube".** Pablo prefirió los tres destinos en un solo selector.
- **Carpeta fija (siempre la del usuario).** Claude Code no vería el proyecto y pediría permisos para todo.
