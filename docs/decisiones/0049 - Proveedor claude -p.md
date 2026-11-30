---
tags: [mnemo, decision]
numero: 0049
estado: aceptada
fecha: 2026-11-19
---

# 0049 · Proveedor `claude -p`

**Estado:** aceptada · **Fecha:** 2026-11-19

Segundo proveedor de [[0047 - Diseño de los resúmenes|0047]].

## Contexto
`claude -p` usa la suscripción y gasta el mismo cupo que los chats (ventana de 5 horas y tope semanal). Sin un plan pago no anda, y con `ANTHROPIC_API_KEY` cobraría por uso ([[02 - Investigación#Resúmenes gratis]]). Además, cada `claude -p` normal se guarda como sesión en `~/.claude/projects`, y la lectura en vivo de Mnemo la importaría como un chat más.

## Decisión
1. **Cómo se llama:** `claude -p --output-format json --no-session-persistence --safe-mode --tools "" --model <modelo> --system-prompt <instrucciones>`, con el chat por la entrada estándar y la carpeta temporal del sistema como carpeta de trabajo.
   - `--no-session-persistence`: no queda como sesión ni aparece en Mnemo.
   - `--safe-mode`: sin CLAUDE.md, hooks, MCP ni complementos, pero con la sesión del plan.
   - `--tools ""`: solo responde, no toca nada.
   - Con `--bare` no se puede: ese modo solo acepta una API key.
2. **Nunca con API key:** el proceso hijo corre sin `ANTHROPIC_API_KEY`, así que siempre usa el plan.
3. **El ejecutable:** en Windows se sigue el `claude.cmd` de npm hasta `claude.exe` y se llama directo, porque un .cmd necesita la consola de comandos y ahí se rompen los argumentos con comillas y saltos de línea. `MNEMO_CLAUDE_BIN` lo cambia.
4. **Si se puede usar:** se mira `claude auth status --json` (se recuerda un minuto). Se puede usar si hay sesión, el método es `claude.ai` (no una API key) y el plan no es Free. Si no, el diálogo muestra el motivo y cómo arreglarlo.
5. **Cuidar el cupo:**
   - Tope de 25 chats por tanda.
   - El diálogo muestra cuántos chats y tokens se mandan (sin contar los que ya están al día) y el aviso del plan, y pide marcar "Entiendo que gasta el cupo de mi plan".
   - Modelos para elegir: sonnet (por defecto), haiku (gasta menos) y opus. Se recuerda el último elegido.
6. **Errores que frenan la tanda:** llegar al límite del plan, no tener sesión o no encontrar el programa frenan la tanda entera, con el motivo, en vez de fallar chat por chat. Lo mismo con Ollama cerrado o sin el modelo bajado.
7. **Contexto de 180.000 tokens por llamada:** los chats medianos entran de una vez.

## Consecuencias
- Probado con un chat real ("Retomar trabajo en Mnemo"), con haiku: 7 segundos y una sola llamada, contra 92 segundos y 3 llamadas con Gemma 4. Salió más fiel: acertó un detalle en el que Gemma se había equivocado.
- Las pruebas de interfaz apuntan `MNEMO_CLAUDE_BIN` a un archivo que no existe: ninguna prueba gasta el cupo.
- `npm run summarize -- <id> --provider claude-code [--model haiku]` lo prueba desde la terminal.

## Alternativas descartadas
- **Correr `claude.cmd` con `shell: true`:** habría que escapar a mano las instrucciones, que tienen comillas y saltos de línea.
- **Sin tope por tanda:** se puede gastar el cupo de la semana sin darse cuenta.
- **Dejar pasar `ANTHROPIC_API_KEY`:** cobraría por uso sin avisar.
