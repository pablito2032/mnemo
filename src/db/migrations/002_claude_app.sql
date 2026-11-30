-- Exportación oficial de Claude: chats faltantes, proyectos y registro de exportaciones.

-- 1 si el chat estaba en una exportación anterior y no apareció en la más
-- reciente (por ejemplo, porque se borró en claude.ai). Se conserva igual.
ALTER TABLE conversations ADD COLUMN missing_from_latest_export INTEGER NOT NULL DEFAULT 0;

-- Proyectos de claude.ai. La exportación no dice qué chats pertenecen a cada uno.
CREATE TABLE projects (
  id              INTEGER PRIMARY KEY,
  source          TEXT    NOT NULL,              -- 'claude-app'
  external_id     TEXT    NOT NULL,
  name            TEXT    NOT NULL,
  description     TEXT    NOT NULL,
  prompt_template TEXT    NOT NULL,              -- instrucciones del proyecto
  is_starter      INTEGER NOT NULL,              -- proyecto de ejemplo de Claude
  created_at      TEXT,
  updated_at      TEXT,
  imported_at     TEXT    NOT NULL,
  UNIQUE (source, external_id)
);

-- Documentos de conocimiento cargados en cada proyecto.
CREATE TABLE project_docs (
  id             INTEGER PRIMARY KEY,
  project_id     INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  external_id    TEXT    NOT NULL,
  filename       TEXT    NOT NULL,
  content        TEXT    NOT NULL,
  created_at     TEXT,
  token_estimate INTEGER NOT NULL,
  UNIQUE (project_id, external_id)
);

-- Cada exportación importada. Sirve para saltear una que ya se leyó y para
-- saber cuál es la más reciente.
CREATE TABLE app_exports (
  id            INTEGER PRIMARY KEY,
  path          TEXT    NOT NULL UNIQUE,         -- carpeta de la exportación
  fingerprint   TEXT    NOT NULL,                -- nombres, tamaños y fechas de los ZIP
  exported_at   TEXT    NOT NULL,                -- created_at del manifest
  conversations INTEGER NOT NULL,
  imported_at   TEXT    NOT NULL
);
