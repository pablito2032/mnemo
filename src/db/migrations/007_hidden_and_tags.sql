-- Chats ocultos y etiquetas (decisiones 0038 y 0039). Las dos van por id
-- externo, como la rama fijada: así sobreviven a reimportar con --force.

CREATE TABLE hidden_conversations (
  source      TEXT NOT NULL,
  external_id TEXT NOT NULL,
  hidden_at   TEXT NOT NULL,
  PRIMARY KEY (source, external_id)
);

-- Etiquetas: las pone la persona y, desde la etapa 7, también las sugiere la
-- app como temas automáticos. name_key es el nombre sin mayúsculas ni
-- acentos, para no tener "Unity" y "unity" como dos etiquetas.
CREATE TABLE tags (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  name_key   TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

-- origin: manual (la puso la persona) o suggested (la sugirió la app, etapa 7).
CREATE TABLE conversation_tags (
  tag_id      INTEGER NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  source      TEXT NOT NULL,
  external_id TEXT NOT NULL,
  origin      TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'suggested')),
  added_at    TEXT NOT NULL,
  PRIMARY KEY (tag_id, source, external_id)
);

CREATE INDEX conversation_tags_by_conversation ON conversation_tags (source, external_id);
