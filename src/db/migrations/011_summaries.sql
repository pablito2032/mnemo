-- Resúmenes de los chats (decisión 0047). Uno por chat y modo: 'summary'
-- (objetivo, recorrido, conclusiones) o 'useful' (solo lo útil). Van por
-- fuente e id externo, como las etiquetas, así sobreviven a reimportar.
-- content_hash es el del chat cuando se resumió: si el chat cambió, el
-- resumen quedó viejo. edited marca uno corregido a mano, que no se pisa solo.

CREATE TABLE IF NOT EXISTS summaries (
  source       TEXT    NOT NULL,
  external_id  TEXT    NOT NULL,
  mode         TEXT    NOT NULL CHECK (mode IN ('summary', 'useful')),
  text         TEXT    NOT NULL,
  provider     TEXT    NOT NULL,
  model        TEXT    NOT NULL,
  language     TEXT    NOT NULL,
  content_hash TEXT    NOT NULL,
  chunks       INTEGER NOT NULL DEFAULT 1,
  edited       INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL,
  PRIMARY KEY (source, external_id, mode)
);
