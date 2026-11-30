import type { Project } from "../../core/types.ts";

/*
 * Formato de `projects/<uuid>.json` (o de cada elemento de `projects.json` en
 * el formato viejo). Ningún campo enlaza el proyecto con sus chats.
 */

export interface RawProject {
  uuid: string;
  name?: string | null;
  description?: string | null;
  prompt_template?: string | null;
  is_starter_project?: boolean;
  created_at?: string | null;
  updated_at?: string | null;
  docs?: { uuid: string; filename?: string | null; content?: string | null; created_at?: string | null }[];
}

export function parseProject(raw: RawProject): Project {
  return {
    source: "claude-app",
    externalId: raw.uuid,
    name: raw.name ?? "",
    description: raw.description ?? "",
    promptTemplate: raw.prompt_template ?? "",
    isStarter: raw.is_starter_project === true,
    createdAt: raw.created_at ?? null,
    updatedAt: raw.updated_at ?? null,
    docs: (raw.docs ?? []).map((d) => ({
      externalId: d.uuid,
      filename: d.filename ?? "",
      content: d.content ?? "",
      createdAt: d.created_at ?? null,
    })),
  };
}
