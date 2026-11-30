-- Vectores de los chats para los temas automáticos (decisión 0057). Uno por
-- chat y modelo de embeddings, por fuente e id externo como las etiquetas y
-- los resúmenes. text_hash es el del texto que se mandó (título, comienzo y
-- resumen): si cambia, el vector se vuelve a calcular. vector son los
-- números en Float32, normalizados.

CREATE TABLE IF NOT EXISTS embeddings (
  source      TEXT    NOT NULL,
  external_id TEXT    NOT NULL,
  model       TEXT    NOT NULL,
  text_hash   TEXT    NOT NULL,
  dims        INTEGER NOT NULL,
  vector      BLOB    NOT NULL,
  created_at  TEXT    NOT NULL,
  PRIMARY KEY (source, external_id, model)
);
