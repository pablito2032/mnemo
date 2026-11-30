-- Ajustes generales de la app, como pares clave y valor (decisión 0043).
-- El primero es chars_per_token, para estimar tokens. tokens_estimated_with
-- guarda con qué valor se calcularon los tokens de la base; si no coincide,
-- syncTokenEstimates los recalcula al abrirla. Las bases de antes se
-- calcularon con 4.

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO settings (key, value) VALUES ('tokens_estimated_with', '4');
