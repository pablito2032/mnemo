-- Cadenas de sesiones de Claude Code (decisión 0036). Cuando una sesión se
-- continúa en otra, la nueva copia entera a la vieja y sigue. La columna sale
-- de metadata, así que no hace falta reimportar, y el enlace se resuelve al
-- consultar: la sesión vieja puede importarse antes que la nueva.

ALTER TABLE conversations ADD COLUMN continued_in TEXT
  GENERATED ALWAYS AS (json_extract(metadata, '$.continuedIn')) VIRTUAL;

CREATE INDEX conversations_continued_in ON conversations (source, continued_in);
