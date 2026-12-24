-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
CREATE TABLE organization_visitor_options (organization_id text PRIMARY KEY NOT NULL, revision bigint NOT NULL CHECK ((revision BETWEEN 1 AND 9007199254740991)), sso_version bigint CHECK ((sso_version BETWEEN 1 AND 9007199254740991)), max_hours bigint NOT NULL CHECK ((max_hours BETWEEN 1 AND 8760)), changed_by text NOT NULL, changed_at bigint NOT NULL CHECK ((changed_at >= 0)));
ALTER TABLE organization_visitor_options ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE organization_visitor_options ADD FOREIGN KEY (changed_by) REFERENCES users (id);
