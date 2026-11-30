-- Revisión de los temas sugeridos (decisión 0058).
--
-- Un tema aceptado es una etiqueta con topic_at: sus chats salen del
-- agrupamiento y no se tocan al volver a agrupar.
ALTER TABLE tags ADD COLUMN topic_at TEXT;

-- Nombres de los grupos sugeridos, por la firma del grupo (un hash de sus
-- chats). Los pone Gemma (edited = 0) o la persona (edited = 1). Como el
-- árbol es jerárquico, el mismo grupo aparece en varias cantidades de temas
-- y no hace falta volver a pedirle el nombre al modelo.
CREATE TABLE topic_names (
  group_key  TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  edited     INTEGER NOT NULL DEFAULT 0,
  model      TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- Cambios de la persona sobre los grupos sugeridos, también por firma: se
-- aplican cada vez que ese grupo aparece en el corte. Deshacer es borrar la fila.
--   remove:  sacar el chat del grupo group_key.
--   add:     sumar el chat al grupo group_key (mover o "ponerle las dos").
--   merge:   unir el grupo group_key con target_key (queda el nombre de target_key).
--   dismiss: descartar; members son los chats que tenía, y vuelve a quedar
--            descartado cualquier grupo con el 80 % de los chats en común.
--   reject:  no sugerir más el chat para el tema aceptado tag_id.
CREATE TABLE topic_edits (
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('remove', 'add', 'merge', 'dismiss', 'reject')),
  group_key   TEXT,
  tag_id      INTEGER REFERENCES tags (id) ON DELETE CASCADE,
  source      TEXT,
  external_id TEXT,
  target_key  TEXT,
  members     TEXT,
  name        TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX topic_edits_by_kind ON topic_edits (kind);
