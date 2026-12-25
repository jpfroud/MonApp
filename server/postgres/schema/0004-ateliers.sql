-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
CREATE TABLE live_workshops (board_id text NOT NULL, kind text NOT NULL CHECK ((kind IN ('presentation', 'breakout', 'follow'))), host_id text, state text NOT NULL CHECK ((length(state) <= 262144)), touched_at bigint NOT NULL, PRIMARY KEY (board_id, kind));
CREATE INDEX live_workshops_touched ON live_workshops ((touched_at));
