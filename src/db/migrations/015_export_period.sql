-- Período de cada exportación de la app (decisión 0060).
--
-- Claude deja exportar "todo", los últimos 30 o 90 días o un rango, y filtra
-- por la fecha de creación del chat. El manifest no lo dice: se deduce del
-- chat más viejo que trae la exportación, o se indica a mano. Solo se marcan
-- como faltantes los chats creados desde period_start.

-- Inicio del período; NULL si se tomó como completa.
ALTER TABLE app_exports ADD COLUMN period_start TEXT;
-- 1 si el período lo indicó la persona (se respeta al reimportar).
ALTER TABLE app_exports ADD COLUMN period_manual INTEGER NOT NULL DEFAULT 0;
