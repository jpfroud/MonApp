-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
CREATE TABLE application_administrators (user_id text PRIMARY KEY NOT NULL, granted_at bigint NOT NULL CHECK ((granted_at >= 0)));
CREATE TABLE application_settings (id bigint DEFAULT cv_next_id('application_settings', 'id', false) PRIMARY KEY NOT NULL CHECK ((id = 1)), revision bigint NOT NULL CHECK ((revision BETWEEN 1 AND 9007199254740991)), visitor_mode text NOT NULL CHECK ((visitor_mode IN ('closed', 'read', 'contribute'))), visitor_max_hours bigint NOT NULL CHECK ((visitor_max_hours BETWEEN 1 AND 8760)), visitors_under_sso bigint NOT NULL CHECK ((visitors_under_sso IN (0, 1))), space_creation text NOT NULL CHECK ((space_creation IN ('everyone', 'administrators'))));
CREATE TABLE application_account_suspensions (user_id text PRIMARY KEY NOT NULL, suspended_at bigint NOT NULL CHECK ((suspended_at >= 0)));
CREATE TABLE application_audit (ordinal bigint DEFAULT cv_next_id('application_audit', 'ordinal', true) PRIMARY KEY, scope text NOT NULL CHECK ((scope = 'installation')), type text NOT NULL, actor_id text NOT NULL, subject_id text, organization_id text, details text CHECK (((details IS NULL) OR cv_json_valid(details))), created_at bigint NOT NULL);
CREATE OR REPLACE TRIGGER cv_counted AFTER INSERT ON application_audit FOR EACH ROW EXECUTE FUNCTION cv_counted('ordinal');
ALTER TABLE application_administrators ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE application_account_suspensions ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
CREATE FUNCTION application_suspended_account_session_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM application_account_suspensions AS s WHERE (s.user_id = NEW.user_id)) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_account_suspended')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER application_suspended_account_session BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION application_suspended_account_session_fn();
CREATE FUNCTION application_suspended_account_grants_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_read_grants WHERE (owner_id = NEW.user_id);
  DELETE FROM board_note_grants WHERE (owner_id = NEW.user_id);
  UPDATE board_version_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'owner_suspended' WHERE ((owner_id = NEW.user_id) AND (retired_at IS NULL));
  UPDATE board_live_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'owner_suspended' WHERE ((owner_id = NEW.user_id) AND (retired_at IS NULL));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER application_suspended_account_grants AFTER INSERT ON application_account_suspensions FOR EACH ROW EXECUTE FUNCTION application_suspended_account_grants_fn();
CREATE FUNCTION application_visitor_link_ceiling_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM application_settings AS s WHERE ((s.visitor_mode = 'closed') OR ((NEW.expires_at - NEW.created_at) > (s.visitor_max_hours * 3600000)))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_visitor_ceiling')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER application_visitor_link_ceiling BEFORE INSERT ON board_visitor_links FOR EACH ROW EXECUTE FUNCTION application_visitor_link_ceiling_fn();
CREATE FUNCTION application_visitor_link_extension_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM application_settings AS s WHERE ((NEW.expires_at - NEW.created_at) > (s.visitor_max_hours * 3600000))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_visitor_ceiling')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER application_visitor_link_extension BEFORE UPDATE OF expires_at ON board_visitor_links FOR EACH ROW EXECUTE FUNCTION application_visitor_link_extension_fn();
CREATE FUNCTION application_visitor_contribution_ceiling_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM application_settings AS s WHERE (s.visitor_mode <> 'contribute')) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_visitor_ceiling')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER application_visitor_contribution_ceiling BEFORE INSERT ON board_visitor_contribution_links FOR EACH ROW EXECUTE FUNCTION application_visitor_contribution_ceiling_fn();
