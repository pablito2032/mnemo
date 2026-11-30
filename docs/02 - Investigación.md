---
tags: [mnemo, investigacion]
actualizado: 2026-10-23
---

# Investigación

Lo que se averiguó el 2026-10-23 antes de definir el plan. Los datos de productos cambian rápido: revisar las fuentes antes de depender de ellos.

## Qué trae Claude de fábrica

- **Memoria.** Dos funciones independientes: "Search and reference chats" (busca chats pasados cuando hace falta) y "Generate memory from chats" (crea entradas de memoria persistentes). Claude decide qué recordar; no se pueden elegir chats puntuales para un chat nuevo. ([blog.memoryplugin.com](https://blog.memoryplugin.com/claude-vs-chatgpt-vs-gemini-memory/))
- **Importar memoria de otras IA.** Existe desde marzo de 2026, pero es un resumen que se copia y pega. ([Soporte de Claude](https://support.claude.com/en/articles/12123587-managing-memory-from-past-chats))
- **Conclusión:** lo central de Mnemo, elegir qué chats recuerda un chat nuevo, no existe de forma nativa.

## Cómo sacar los chats

### App de Claude

- Única vía oficial: Configuración > Privacidad > Exportar datos. Llega por mail, ~~un solo archivo,~~ con link que vence a las 24 horas; no se puede exportar un chat suelto. ([ai-toolbox.co](https://www.ai-toolbox.co/ai-toolbox-claude-features/export-claude-conversations-txt-json-guide-2026))
- ~~Es un ZIP con archivos JSON del historial completo y datos de la cuenta.~~ ([fast.io](https://fast.io/resources/claude-exporter-conversation-export-guide/))
- ~~**No incluye Proyectos ni la memoria.**~~ ([fast.io](https://www.fast.io/resources/claude-exporter-conversation-export-guide.md))

> [!warning] Corrección del 2026-10-23, verificada con la exportación real
> Las fuentes de arriba describían un formato anterior. La exportación que llegó el 2026-10-23 es así:
> - **Formato:** un `manifest-*.json` y un ZIP por categoría y parte: `conversations-000.zip`, `projects-000.zip`, `frames-000.zip` y `light_metadata-000.zip`. Una cuenta grande puede traer más partes (`-001`…).
> - **Chats:** completos, con razonamiento, herramientas, ramas por ediciones y reintentos, y el texto extraído de los adjuntos. Las imágenes y los binarios originales no vienen, solo su nombre. Algunos chats traen un `summary` que generó Claude.
> - **Proyectos: sí vienen**, con su descripción, instrucciones y documentos de conocimiento, pero **sin relación con los chats**: no se sabe qué chat pertenece a qué proyecto.
> - **Artefactos publicados** (`frames`): vienen con todas sus versiones, sin relación con los chats.
> - **Memoria:** no viene, como decían las fuentes.
> - **Datos de la cuenta** (`light_metadata`): nombre, mail, teléfono e historial de ingresos con IP. Mnemo no los lee.
>
> Detalle del formato en `src/importers/claude-app/parse.ts`. Decisiones: [[decisiones/0018 - Leer los ZIP con fflate|0018]] a [[decisiones/0023 - Chats faltantes marcados|0023]].
- No hay API oficial para leer los chats de claude.ai.

### Claude Code

- Las sesiones se guardan como archivos JSONL en la PC (`%USERPROFILE%\.claude\projects`). Se pueden leer en vivo.

### Términos de uso

Los términos de consumidor prohíben acceder al servicio por medios automatizados (bot, script) salvo con API key o permiso explícito, y extraer datos del servicio por fuera de lo permitido. ([Términos de consumidor](https://www.anthropic.com/legal/consumer-terms)) Por eso se descartó sincronizar la app con una extensión que use la API interna. Ver [[decisiones/0002 - Sincronización semiautomática]].

## Cómo abrir un chat nuevo con contexto

- Claude Desktop acepta `claude://claude.ai/new?q=...`: abre un chat nuevo con el texto precargado para revisar y enviar. **El texto se corta en unos 14.000 caracteres.** También existe `claude://code/new?q=...` para Claude Code. ([Soporte de Claude](https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link))
- Para contextos más grandes: adjuntar un archivo o usar un conector MCP.

## Límites de contexto (planes pagos, chat de la app)

- Opus 5 y Sonnet 5: 1 millón de tokens. Opus 4.8, 4.7, 4.6 y Sonnet 4.6: 500.000. Resto: 200.000. ([Soporte de Claude](https://support.claude.com/en/articles/8606394-how-large-is-the-context-window-on-paid-claude-ai-plans))
- En planes pagos con ejecución de código, Claude resume mensajes viejos solo cuando el chat se acerca al límite.

## Resúmenes gratis

- **Claude Code en modo `claude -p`** funciona con la suscripción, sin API key ni cobro por token. ([Soporte de Claude](https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan), [morphllm.com](https://www.morphllm.com/claude-code-subscription))
- **Verificado el 2026-11-17** en el soporte oficial ([Monthly API credits](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans), [Claude Code con el plan](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-or-max-plan)):
  - Con la sesión iniciada con el plan, `claude -p` y el Agent SDK "draw from your plan's usage limits": cuentan igual que Claude Code interactivo.
  - Esos límites son uno solo, compartido con claude.ai, Desktop y Claude Code: una ventana de 5 horas y un tope semanal. Anthropic no publica números para Pro.
  - Resumir muchos chats con `claude -p` gasta el mismo cupo con el que Pablo chatea y programa. Hace falta un tope por tanda y un aviso antes de arrancar.
  - Solo se cobra aparte si Pablo activa los "usage credits" o si hay `ANTHROPIC_API_KEY` (hoy no está definida). Los créditos mensuales de API no existen en Pro.
  - Hubo cambios de límites en 2026 (de mayo a septiembre, según blogs, sin confirmar en fuentes oficiales). Conviene volver a mirar antes de publicar ([TrueFoundry](https://www.truefoundry.com/blog/claude-code-limits-explained)).
- **Ojo:** si existe la variable `ANTHROPIC_API_KEY`, Claude Code la usa en vez de la suscripción y cobra por API.
- **Ollama** con modelos locales: gratis y privado.
- **APIs con nivel gratuito** (por ejemplo Gemini): opción extra; los chats salen de la PC.

## Herramientas parecidas que ya existen

| Herramienta | Qué hace | Diferencia con Mnemo |
| --- | --- | --- |
| [MemoryPlugin](https://github.com/memoryplugin/mcp-server) | Memoria compartida entre varias IA, consulta de chats importados por MCP | Servicio pago en la nube |
| [personal-memory-mcp](https://pypi.org/project/personal-memory-mcp/0.1.2/) | Local, importa exportaciones de Claude y ChatGPT, interfaz web | Extrae "hechos"; no arma paquetes por chat ni mide contexto |
| [Claude Conversation Exporter](https://github.com/socketteer/Claude-Conversation-Exporter) | Extensión que exporta y navega chats | Solo exporta; no inyecta memoria |
| [AI Toolbox](https://www.ai-toolbox.co/export-claude-conversations) | Extensión paga: exportar, buscar, medidor de contexto | No arma memoria para chats nuevos |

**Diferencial de Mnemo:** elegir chats o temas, elegir cómo hereda cada uno, medir el contexto antes y abrir el chat directo en Claude Desktop. Todo local y gratis.
