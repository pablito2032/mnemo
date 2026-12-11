// Formato común: cada importador convierte su fuente a estos tipos.

export type Source = "claude-code" | "claude-app" | "opencode";

export type Role = "user" | "assistant" | "system";

/**
 * Qué es cada mensaje. Se guarda todo; el visor y los paquetes deciden qué
 * mostrar (por defecto, solo "text"). Ver decisión 0013.
 */
export type MessageKind =
  | "text" // diálogo real
  | "thinking" // razonamiento del modelo
  | "tool_use" // llamada a una herramienta (input en JSON)
  | "tool_result" // resultado de una herramienta
  | "image" // marcador; no se guarda el binario
  | "meta" // contenido inyectado por la app (skills, imágenes adjuntas)
  | "compact_summary" // resumen que Claude Code genera al compactar
  | "command" // comandos locales (/clear, /model…) y su salida
  | "system" // avisos del sistema (compactación, etc.)
  | "other"; // bloques que todavía no conocemos, en JSON

export interface Message {
  /** Id estable dentro de la conversación (en Claude Code: `uuid:bloque`). */
  externalId: string;
  role: Role;
  kind: MessageKind;
  text: string;
  toolName: string | null;
  createdAt: string | null;
  /** false si quedó en una rama abandonada (rewind, edición). */
  inMainThread: boolean;
  /** true si lo generó un subagente. */
  isSidechain: boolean;
  /**
   * Nodo del árbol de ramas al que pertenece (en la app, el uuid del mensaje
   * con todos sus bloques) y su padre. Solo los trae la app (decisión 0037).
   */
  nodeId?: string;
  parentNodeId?: string | null;
}

export interface Conversation {
  source: Source;
  externalId: string;
  title: string | null;
  projectPath: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  messages: Message[];
  /** Datos propios de cada fuente que no tienen columna. */
  metadata: Record<string, unknown>;
}

/** Proyecto de claude.ai, con sus instrucciones y documentos de conocimiento. */
export interface Project {
  source: Source;
  externalId: string;
  name: string;
  description: string;
  /** Instrucciones del proyecto. */
  promptTemplate: string;
  /** Proyecto de ejemplo que crea Claude. */
  isStarter: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  docs: ProjectDoc[];
}

export interface ProjectDoc {
  externalId: string;
  filename: string;
  content: string;
  createdAt: string | null;
}
