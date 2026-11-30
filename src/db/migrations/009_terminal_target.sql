-- mnemo:sin-claves-foraneas
-- Claude Code en la terminal como tercer destino (decisión 0041), y la
-- carpeta donde arranca esa sesión. SQLite no deja cambiar un CHECK: se
-- rehace la tabla. La marca de arriba apaga las claves foráneas mientras
-- tanto, para que borrar la tabla vieja no se lleve los chats ni los usos.

-- target: claude (Desktop), code (Claude Code en la nube, desde Desktop) o
-- terminal (Claude Code en una terminal de esta PC).
-- work_dir: carpeta de la sesión en la terminal; null usa la recomendada.
CREATE TABLE packs_new (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  content       TEXT NOT NULL DEFAULT 'dialog' CHECK (content IN ('dialog', 'tools', 'all')),
  note          TEXT NOT NULL DEFAULT '',
  target        TEXT NOT NULL DEFAULT 'claude' CHECK (target IN ('claude', 'code', 'terminal')),
  work_dir      TEXT,
  context_limit INTEGER NOT NULL DEFAULT 1000000,
  margin        INTEGER NOT NULL DEFAULT 20,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

INSERT INTO packs_new (id, name, content, note, target, context_limit, margin, created_at, updated_at)
SELECT id, name, content, note, target, context_limit, margin, created_at, updated_at FROM packs;

DROP TABLE packs;
ALTER TABLE packs_new RENAME TO packs;
