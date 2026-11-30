-- Esquema inicial: conversaciones, mensajes y búsqueda de texto completo.

CREATE TABLE conversations (
  id              INTEGER PRIMARY KEY,
  source          TEXT    NOT NULL,              -- 'claude-code' | 'claude-app'
  external_id     TEXT    NOT NULL,              -- id en la fuente original
  title           TEXT,
  project_path    TEXT,
  created_at      TEXT,
  updated_at      TEXT,
  message_count   INTEGER NOT NULL,
  token_estimate  INTEGER NOT NULL,              -- solo hilo principal
  content_hash    TEXT    NOT NULL,
  source_path     TEXT,                          -- archivo del que salió
  source_mtime_ms INTEGER,                       -- para saltear sin parsear
  source_size     INTEGER,
  metadata        TEXT    NOT NULL DEFAULT '{}', -- JSON propio de la fuente
  imported_at     TEXT    NOT NULL,
  UNIQUE (source, external_id)
);

CREATE INDEX conversations_updated ON conversations (updated_at);

CREATE TABLE messages (
  id              INTEGER PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  seq             INTEGER NOT NULL,
  external_id     TEXT    NOT NULL,
  role            TEXT    NOT NULL,
  kind            TEXT    NOT NULL,
  text            TEXT    NOT NULL,
  tool_name       TEXT,
  created_at      TEXT,
  in_main_thread  INTEGER NOT NULL,
  is_sidechain    INTEGER NOT NULL,
  token_estimate  INTEGER NOT NULL,
  UNIQUE (conversation_id, seq)
);

CREATE VIRTUAL TABLE messages_fts USING fts5 (
  text,
  content = 'messages',
  content_rowid = 'id',
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts (rowid, text) VALUES (new.id, new.text);
END;

CREATE TRIGGER messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts (messages_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;

CREATE TRIGGER messages_au AFTER UPDATE ON messages BEGIN
  INSERT INTO messages_fts (messages_fts, rowid, text) VALUES ('delete', old.id, old.text);
  INSERT INTO messages_fts (rowid, text) VALUES (new.id, new.text);
END;
