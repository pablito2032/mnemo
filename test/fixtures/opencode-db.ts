// Base de opencode inventada, con el esquema y los datos que usa Mnemo:
// una sesión principal con texto, razonamiento y herramientas, una sesión hija
// (subagente) y una vacía.

import Database from "better-sqlite3";

export interface OpencodeFixture {
  dbPath: string;
  ids: { main: string; child: string; empty: string };
}

const T0 = Date.parse("2026-11-01T10:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

export function createOpencodeDb(dbPath: string): OpencodeFixture {
  const db = new Database(dbPath);
  db.exec(`
    CREATE TABLE project (id TEXT PRIMARY KEY, worktree TEXT NOT NULL);
    CREATE TABLE session (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, parent_id TEXT, title TEXT NOT NULL,
      slug TEXT, directory TEXT, path TEXT, version TEXT, model TEXT, agent TEXT,
      cost REAL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL,
      time_archived INTEGER
    );
    CREATE TABLE message (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL, time_created INTEGER NOT NULL, data TEXT NOT NULL
    );
    CREATE TABLE part (
      id TEXT PRIMARY KEY, message_id TEXT NOT NULL, session_id TEXT NOT NULL,
      time_created INTEGER NOT NULL, data TEXT NOT NULL
    );
  `);

  const project = db.prepare(`INSERT INTO project (id, worktree) VALUES (?, ?)`);
  project.run("proj_1", "C:/Proyectos/demo");
  project.run("global", "/");

  const session = db.prepare(
    `INSERT INTO session (id, project_id, parent_id, title, slug, directory, path, version, model, agent, cost, time_created, time_updated, time_archived)
     VALUES (@id, @projectId, @parentId, @title, @slug, @directory, @path, @version, @model, @agent, @cost, @created, @updated, @archived)`,
  );
  const main = "ses_main";
  const child = "ses_child";
  const empty = "ses_empty";
  session.run({ id: main, projectId: "proj_1", parentId: null, title: "Demo OpenCode", slug: "demo", directory: "C:/Proyectos/demo", path: "", version: "1.19.6", model: null, agent: "build", cost: 0.12, created: T0, updated: T0 + 60_000, archived: null });
  session.run({ id: child, projectId: "proj_1", parentId: main, title: "Subagente", slug: "child", directory: "C:/Proyectos/demo", path: "", version: "1.19.6", model: null, agent: "explore", cost: 0, created: T0 + 1_000, updated: T0 + 2_000, archived: null });
  session.run({ id: empty, projectId: "global", parentId: null, title: "Vacía", slug: "empty", directory: "/", path: "", version: "1.19.6", model: null, agent: "build", cost: 0, created: T0 - 1_000, updated: T0 - 1_000, archived: null });

  const message = db.prepare(`INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)`);
  const part = db.prepare(`INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)`);

  message.run("msg_u1", main, T0 + 10, JSON.stringify({
    role: "user",
    time: { created: T0 + 10 },
    model: { providerID: "opencode", modelID: "deepseek-v4" },
  }));
  part.run("part_u1", "msg_u1", main, T0 + 10, JSON.stringify({ type: "text", id: "part_u1", text: "Hola, revisá el proyecto" }));
  part.run("part_syn", "msg_u1", main, T0 + 11, JSON.stringify({ type: "text", id: "part_syn", text: "<env>contexto</env>", synthetic: true }));
  part.run("part_file", "msg_u1", main, T0 + 12, JSON.stringify({
    type: "file", id: "part_file", filename: "foto.png", mime: "image/png", url: "file:///tmp/foto.png",
  }));

  message.run("msg_a1", main, T0 + 20, JSON.stringify({
    role: "assistant",
    parentID: "msg_u1",
    time: { created: T0 + 20, completed: T0 + 50 },
    modelID: "deepseek-v4",
    providerID: "opencode",
    agent: "build",
  }));
  part.run("part_start", "msg_a1", main, T0 + 20, JSON.stringify({ type: "step-start" }));
  part.run("part_r", "msg_a1", main, T0 + 21, JSON.stringify({ type: "reasoning", id: "part_r", text: "Miro la carpeta." }));
  part.run("part_tool", "msg_a1", main, T0 + 22, JSON.stringify({
    type: "tool", id: "part_tool", tool: "bash", callID: "call_1",
    state: { status: "completed", input: { command: "ls" }, output: "a.txt\nb.txt", metadata: { output: "a.txt\nb.txt" }, title: "ls" },
  }));
  part.run("part_tool_err", "msg_a1", main, T0 + 23, JSON.stringify({
    type: "tool", id: "part_tool_err", tool: "read", callID: "call_2",
    state: { status: "error", input: { filePath: "x" }, error: "File not found" },
  }));
  part.run("part_patch", "msg_a1", main, T0 + 24, JSON.stringify({ type: "patch", id: "part_patch", hash: "abc" }));
  part.run("part_text", "msg_a1", main, T0 + 25, JSON.stringify({ type: "text", id: "part_text", text: "Listo." }));
  part.run("part_finish", "msg_a1", main, T0 + 26, JSON.stringify({ type: "step-finish", reason: "stop" }));

  message.run("msg_cu", child, T0 + 1_100, JSON.stringify({ role: "user", time: { created: T0 + 1_100 } }));
  part.run("part_cu", "msg_cu", child, T0 + 1_100, JSON.stringify({ type: "text", id: "part_cu", text: "Subagente: buscá" }));
  message.run("msg_ca", child, T0 + 1_200, JSON.stringify({ role: "assistant", time: { created: T0 + 1_200 } }));
  part.run("part_ca", "msg_ca", child, T0 + 1_200, JSON.stringify({ type: "text", id: "part_ca", text: "Encontrado." }));

  db.close();
  return { dbPath, ids: { main, child, empty } };
}

export { iso, T0 };
