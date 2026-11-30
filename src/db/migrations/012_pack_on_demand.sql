-- Modo híbrido (decisión 0054): un chat resumido del paquete puede llevar,
-- además del resumen, la referencia para que Claude traiga el chat entero con
-- get_chat. Es una casilla aparte del modo, así sirve con 'summary' y con
-- 'useful'; en 'full' se guarda pero no cuenta. El valor 'hybrid' que acepta
-- pack_items.mode desde la 008 queda sin usar.

ALTER TABLE pack_items ADD COLUMN on_demand INTEGER NOT NULL DEFAULT 0 CHECK (on_demand IN (0, 1));
