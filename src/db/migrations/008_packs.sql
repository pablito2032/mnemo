-- Paquetes de memoria (decisión 0040). Los chats de un paquete van por id
-- externo, como las etiquetas: así sobreviven a reimportar con --force.

-- content: qué se copia de cada chat en modo completo. dialog (solo lo que se
-- dijeron), tools (más las herramientas abreviadas) o all (todo).
-- target: dónde se abre el chat nuevo, claude (Desktop) o code (Claude Code).
-- context_limit y margin: el medidor (tokens del modelo y % reservado).
CREATE TABLE packs (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  content       TEXT NOT NULL DEFAULT 'dialog' CHECK (content IN ('dialog', 'tools', 'all')),
  note          TEXT NOT NULL DEFAULT '',
  target        TEXT NOT NULL DEFAULT 'claude' CHECK (target IN ('claude', 'code')),
  context_limit INTEGER NOT NULL DEFAULT 1000000,
  margin        INTEGER NOT NULL DEFAULT 20,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- mode: cómo hereda cada chat (decisión 0003). Por ahora solo full; summary,
-- useful y hybrid llegan con los resúmenes (etapa 5) y el conector (etapa 6).
CREATE TABLE pack_items (
  pack_id     INTEGER NOT NULL REFERENCES packs (id) ON DELETE CASCADE,
  source      TEXT NOT NULL,
  external_id TEXT NOT NULL,
  position    INTEGER NOT NULL,
  mode        TEXT NOT NULL DEFAULT 'full' CHECK (mode IN ('full', 'summary', 'useful', 'hybrid')),
  added_at    TEXT NOT NULL,
  PRIMARY KEY (pack_id, source, external_id)
);

CREATE INDEX pack_items_by_conversation ON pack_items (source, external_id);

-- Cada chat nuevo abierto desde un paquete. El paquete puede borrarse después:
-- el registro queda con pack_id en null y el nombre que tenía.
CREATE TABLE launches (
  id            INTEGER PRIMARY KEY,
  pack_id       INTEGER REFERENCES packs (id) ON DELETE SET NULL,
  pack_name     TEXT NOT NULL,
  channel       TEXT NOT NULL CHECK (channel IN ('link', 'file', 'copy')),
  target        TEXT NOT NULL,
  conversations INTEGER NOT NULL,
  chars         INTEGER NOT NULL,
  tokens        INTEGER NOT NULL,
  file_path     TEXT,
  created_at    TEXT NOT NULL
);
