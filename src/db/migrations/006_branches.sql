-- Ramas de los chats de la app (decisión 0037). Cada bloque guarda el mensaje
-- de la exportación al que pertenece y su padre, para que el visor pueda
-- recorrer el árbol. Hace falta reimportar la app con --force para llenarlas.

ALTER TABLE messages ADD COLUMN node_id TEXT;
ALTER TABLE messages ADD COLUMN parent_node_id TEXT;

-- Rama que la persona fijó como principal. Va por id externo, como la
-- importación, que la vuelve a aplicar cada vez que reemplaza los mensajes.
CREATE TABLE branch_choices (
  source      TEXT NOT NULL,
  external_id TEXT NOT NULL,
  leaf_node   TEXT NOT NULL,
  chosen_at   TEXT NOT NULL,
  PRIMARY KEY (source, external_id)
);
