-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.

-- Ce que tous les pods comptent ou gardent ensemble quelques minutes (postgres/shared.mjs). Hors du journal de PostgreSQL : rien ne s’écrit sur disque avant
-- de répondre, et un arrêt brutal de la base vide ces deux tables. Leurs clés sont des empreintes : ni adresse, ni compte, ni secret lisible.
CREATE TABLE cv_limits (key bytea PRIMARY KEY, used bigint NOT NULL, granted bigint NOT NULL, until timestamptz NOT NULL);
ALTER TABLE cv_limits SET UNLOGGED;
CREATE INDEX cv_limits_until ON cv_limits (until);
CREATE TABLE cv_oidc_flows (key text PRIMARY KEY, turn text NOT NULL, session_hash text, claimed boolean NOT NULL DEFAULT false, attempts integer NOT NULL DEFAULT 0, sealed bytea NOT NULL, expires_at bigint NOT NULL);
ALTER TABLE cv_oidc_flows SET UNLOGGED;
CREATE INDEX cv_oidc_flows_session ON cv_oidc_flows (session_hash);
