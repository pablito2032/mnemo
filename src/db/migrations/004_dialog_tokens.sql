-- Tokens del diálogo (mensajes de texto del hilo principal), para ordenar por
-- proporción de diálogo sin sumar los mensajes en cada consulta (decisión 0032).

ALTER TABLE conversations ADD COLUMN dialog_token_estimate INTEGER NOT NULL DEFAULT 0;

UPDATE conversations SET dialog_token_estimate = COALESCE(
  (SELECT SUM(m.token_estimate) FROM messages m
   WHERE m.conversation_id = conversations.id AND m.in_main_thread = 1 AND m.kind = 'text'),
  0
);
