-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
CREATE TABLE organization_admins (organization_id text NOT NULL, user_id text NOT NULL, granted_by text NOT NULL, granted_at bigint NOT NULL CHECK ((granted_at >= 0)), PRIMARY KEY (organization_id, user_id));
CREATE TABLE organization_ownership_offers (organization_id text PRIMARY KEY NOT NULL, from_user_id text NOT NULL, to_user_id text NOT NULL CHECK ((to_user_id <> from_user_id)), offered_at bigint NOT NULL CHECK ((offered_at >= 0)), expires_at bigint NOT NULL CHECK ((expires_at > offered_at)));
CREATE TABLE organization_member_suspensions (organization_id text NOT NULL, user_id text NOT NULL, suspended_by text NOT NULL, suspended_at bigint NOT NULL CHECK ((suspended_at >= 0)), access text NOT NULL CHECK ((cv_json_valid(access) AND (cv_json_type(access) = 'object'))), PRIMARY KEY (organization_id, user_id));
CREATE TABLE organization_reactivation_requests (organization_id text NOT NULL, user_id text NOT NULL, requested_at bigint NOT NULL CHECK ((requested_at >= 0)), declined_at bigint CHECK ((declined_at >= requested_at)), PRIMARY KEY (organization_id, user_id));
CREATE TABLE organization_guests (organization_id text NOT NULL, user_id text NOT NULL, invited_by text, joined_at bigint NOT NULL CHECK ((joined_at >= 0)), PRIMARY KEY (organization_id, user_id));
CREATE TABLE organization_guest_invites (token_hash text PRIMARY KEY NOT NULL, organization_id text NOT NULL, invited_by text NOT NULL, expires_at bigint NOT NULL CHECK ((expires_at >= 0)));
CREATE TABLE organization_file_policies (organization_id text PRIMARY KEY NOT NULL, revision bigint NOT NULL CHECK ((revision BETWEEN 1 AND 9007199254740991)), mode text NOT NULL CHECK ((mode IN ('all', 'none', 'except', 'only'))), kinds text NOT NULL CHECK (((cv_json_valid(kinds) AND (cv_json_type(kinds) = 'array')) AND (cv_json_array_length(kinds) <= 16))), changed_by text NOT NULL, changed_at bigint NOT NULL CHECK ((changed_at >= 0)));
CREATE TABLE organization_color_palettes (organization_id text PRIMARY KEY NOT NULL, revision bigint NOT NULL CHECK ((revision BETWEEN 1 AND 9007199254740991)), colors text NOT NULL CHECK (((cv_json_valid(colors) AND (cv_json_type(colors) = 'array')) AND (cv_json_array_length(colors) <= 24))));
ALTER TABLE organization_admins ADD FOREIGN KEY (granted_by) REFERENCES users (id);
ALTER TABLE organization_admins ADD FOREIGN KEY (organization_id, user_id) REFERENCES organization_members (organization_id, user_id) ON DELETE CASCADE;
ALTER TABLE organization_ownership_offers ADD FOREIGN KEY (from_user_id) REFERENCES users (id);
ALTER TABLE organization_ownership_offers ADD FOREIGN KEY (organization_id, to_user_id) REFERENCES organization_members (organization_id, user_id) ON DELETE CASCADE;
ALTER TABLE organization_member_suspensions ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE organization_member_suspensions ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE organization_member_suspensions ADD FOREIGN KEY (suspended_by) REFERENCES users (id);
ALTER TABLE organization_reactivation_requests ADD FOREIGN KEY (organization_id, user_id) REFERENCES organization_member_suspensions (organization_id, user_id) ON DELETE CASCADE;
ALTER TABLE organization_guests ADD FOREIGN KEY (invited_by) REFERENCES users (id);
ALTER TABLE organization_guests ADD FOREIGN KEY (organization_id, user_id) REFERENCES organization_members (organization_id, user_id) ON DELETE CASCADE;
ALTER TABLE organization_guest_invites ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE organization_guest_invites ADD FOREIGN KEY (invited_by) REFERENCES users (id);
ALTER TABLE organization_file_policies ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE organization_file_policies ADD FOREIGN KEY (changed_by) REFERENCES users (id);
ALTER TABLE organization_color_palettes ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
CREATE FUNCTION organization_suspension_bars_membership_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM organization_member_suspensions AS s WHERE ((s.organization_id = NEW.organization_id) AND (s.user_id = NEW.user_id))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_member_suspended')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER organization_suspension_bars_membership BEFORE INSERT ON organization_members FOR EACH ROW EXECUTE FUNCTION organization_suspension_bars_membership_fn();
CREATE FUNCTION organization_suspension_bars_boards_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM organization_boards AS l INNER JOIN organization_member_suspensions AS s ON ((s.organization_id = l.organization_id) AND (s.user_id = NEW.user_id)) WHERE (l.board_id = NEW.board_id)) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_member_suspended')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER organization_suspension_bars_boards BEFORE INSERT ON board_members FOR EACH ROW EXECUTE FUNCTION organization_suspension_bars_boards_fn();
CREATE FUNCTION organization_guest_never_administers_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM organization_guests AS g WHERE ((g.organization_id = NEW.organization_id) AND (g.user_id = NEW.user_id))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_guest_administrator')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER organization_guest_never_administers BEFORE INSERT ON organization_admins FOR EACH ROW EXECUTE FUNCTION organization_guest_never_administers_fn();
CREATE FUNCTION organization_administrator_never_guest_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (EXISTS (SELECT 1 FROM organization_admins AS a WHERE ((a.organization_id = NEW.organization_id) AND (a.user_id = NEW.user_id))) OR EXISTS (SELECT 1 FROM organization_members AS m WHERE (((m.organization_id = NEW.organization_id) AND (m.user_id = NEW.user_id)) AND (m.role <> 'member')))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_guest_administrator')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER organization_administrator_never_guest BEFORE INSERT ON organization_guests FOR EACH ROW EXECUTE FUNCTION organization_administrator_never_guest_fn();
