-- Resúmenes que genera Claude (decisión 0069). La exportación de la app trae,
-- en algunos chats, un resumen hecho por Claude ("Conversation overview", en
-- inglés), que se guardaba en metadata.claudeSummary sin usarse. Ahora entra
-- como el "Resumen" del chat cuando no tiene uno propio, con proveedor
-- 'claude'. Resumir el chat lo reemplaza; si se corrige a mano, no.

-- Con qué modelo se tradujo el resumen al idioma de los resúmenes (botón
-- "Traducir"); NULL si está como se generó.
ALTER TABLE summaries ADD COLUMN translated_by TEXT;

-- Los que ya están en la base. Lo mismo hace adoptClaudeSummaries al importar.
INSERT INTO summaries (source, external_id, mode, text, provider, model, language, content_hash, chunks, edited, created_at, updated_at)
SELECT c.source, c.external_id, 'summary', json_extract(c.metadata, '$.claudeSummary'), 'claude', 'claude.ai', 'inglés',
       c.content_hash, 1, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM conversations c
WHERE c.source = 'claude-app'
  AND trim(coalesce(json_extract(c.metadata, '$.claudeSummary'), '')) <> ''
ON CONFLICT (source, external_id, mode) DO NOTHING;
