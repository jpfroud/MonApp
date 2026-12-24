-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
CREATE TABLE board_sticky_clear_reaction_receipts (board_id text NOT NULL, actor_id text NOT NULL, receipt_id text NOT NULL, head_operation_id text NOT NULL, draft_scope text NOT NULL, state text NOT NULL CHECK ((state IN ('cleared', 'restored'))), note_count bigint NOT NULL CHECK ((note_count BETWEEN 1 AND 200)), reaction_count bigint NOT NULL CHECK ((reaction_count BETWEEN 0 AND 8192)), created_at bigint NOT NULL CHECK ((created_at BETWEEN 0 AND 9007199252940991)), expires_at bigint NOT NULL CHECK ((expires_at = (created_at + 1800000))), PRIMARY KEY (board_id, actor_id, receipt_id));
CREATE TABLE board_sticky_clear_reaction_notes (board_id text NOT NULL, actor_id text NOT NULL, receipt_id text NOT NULL, object_id text NOT NULL, created_revision bigint NOT NULL CHECK ((created_revision BETWEEN (-9007199254740991) AND 9007199254740991)), expected_counter bigint NOT NULL CHECK ((expected_counter BETWEEN 0 AND 9007199254740991)), PRIMARY KEY (board_id, actor_id, receipt_id, object_id));
CREATE TABLE board_sticky_clear_reaction_entries (board_id text NOT NULL, actor_id text NOT NULL, receipt_id text NOT NULL, object_id text NOT NULL, reactor_id text NOT NULL, kind text NOT NULL CHECK ((kind IN ('approve', 'love', 'laugh', 'surprise', 'think', 'celebrate'))), PRIMARY KEY (board_id, actor_id, receipt_id, object_id, reactor_id, kind));
CREATE INDEX board_sticky_clear_reaction_expiry ON board_sticky_clear_reaction_receipts ((expires_at));
CREATE INDEX board_sticky_clear_reaction_actor ON board_sticky_clear_reaction_receipts ((actor_id));
CREATE INDEX board_sticky_clear_reaction_scope ON board_sticky_clear_reaction_receipts ((draft_scope));
CREATE UNIQUE INDEX board_sticky_clear_reaction_head ON board_sticky_clear_reaction_receipts ((board_id), (actor_id), (head_operation_id));
CREATE INDEX board_sticky_clear_reaction_object ON board_sticky_clear_reaction_notes ((board_id), (object_id));
CREATE INDEX board_sticky_clear_reaction_reactor ON board_sticky_clear_reaction_entries ((reactor_id));
ALTER TABLE board_sticky_clear_reaction_receipts ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_sticky_clear_reaction_receipts ADD FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_sticky_clear_reaction_receipts ADD FOREIGN KEY (draft_scope) REFERENCES board_draft_scopes (draft_scope) ON DELETE CASCADE;
ALTER TABLE board_sticky_clear_reaction_receipts ADD FOREIGN KEY (board_id, actor_id) REFERENCES board_draft_scopes (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE board_sticky_clear_reaction_receipts ADD FOREIGN KEY (board_id, actor_id, receipt_id) REFERENCES board_operations (board_id, user_id, operation_id) ON DELETE CASCADE;
ALTER TABLE board_sticky_clear_reaction_receipts ADD FOREIGN KEY (board_id, actor_id, head_operation_id) REFERENCES board_operations (board_id, user_id, operation_id) ON DELETE CASCADE;
ALTER TABLE board_sticky_clear_reaction_notes ADD FOREIGN KEY (board_id, actor_id, receipt_id) REFERENCES board_sticky_clear_reaction_receipts (board_id, actor_id, receipt_id) ON DELETE CASCADE;
ALTER TABLE board_sticky_clear_reaction_notes ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_sticky_clear_reaction_entries ADD FOREIGN KEY (reactor_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_sticky_clear_reaction_entries ADD FOREIGN KEY (board_id, actor_id, receipt_id, object_id) REFERENCES board_sticky_clear_reaction_notes (board_id, actor_id, receipt_id, object_id) ON DELETE CASCADE;
CREATE FUNCTION board_sticky_clear_reaction_receipt_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (((NEW.state <> 'cleared') OR (NEW.head_operation_id <> NEW.receipt_id)) OR (NOT EXISTS (SELECT 1 FROM board_draft_scopes AS s WHERE (((s.board_id = NEW.board_id) AND (s.user_id = NEW.actor_id)) AND (s.draft_scope = NEW.draft_scope))))) THEN
  PERFORM * FROM (SELECT cv_raise('sticky_reaction_compensation_receipt_required')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_sticky_clear_reaction_receipt_insert BEFORE INSERT ON board_sticky_clear_reaction_receipts FOR EACH ROW EXECUTE FUNCTION board_sticky_clear_reaction_receipt_insert_fn();
CREATE FUNCTION board_sticky_clear_reaction_receipt_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (((NOT (((((((((NEW.board_id IS NOT DISTINCT FROM OLD.board_id) AND (NEW.actor_id IS NOT DISTINCT FROM OLD.actor_id)) AND (NEW.receipt_id IS NOT DISTINCT FROM OLD.receipt_id)) AND (NEW.draft_scope IS NOT DISTINCT FROM OLD.draft_scope)) AND (NEW.note_count IS NOT DISTINCT FROM OLD.note_count)) AND (NEW.reaction_count IS NOT DISTINCT FROM OLD.reaction_count)) AND (NEW.created_at IS NOT DISTINCT FROM OLD.created_at)) AND (NEW.expires_at IS NOT DISTINCT FROM OLD.expires_at)))) OR (NEW.state = OLD.state)) OR (NOT (((SELECT o.revision FROM board_operations AS o WHERE (((o.board_id = NEW.board_id) AND (o.user_id = NEW.actor_id)) AND (o.operation_id = NEW.head_operation_id))) > (SELECT o.revision FROM board_operations AS o WHERE (((o.board_id = OLD.board_id) AND (o.user_id = OLD.actor_id)) AND (o.operation_id = OLD.head_operation_id))))))) THEN
  PERFORM * FROM (SELECT cv_raise('sticky_reaction_compensation_step_required')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_sticky_clear_reaction_receipt_update BEFORE UPDATE ON board_sticky_clear_reaction_receipts FOR EACH ROW EXECUTE FUNCTION board_sticky_clear_reaction_receipt_update_fn();
CREATE FUNCTION board_sticky_clear_reaction_note_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((NOT EXISTS (SELECT 1 FROM board_objects AS n WHERE (((((n.board_id = NEW.board_id) AND (n.id = NEW.object_id)) AND (n.created_revision = NEW.created_revision)) AND (n.deleted = 0)) AND (cv_json_extract(n.payload, '$.type') = '"sticky"')))) OR (NEW.expected_counter <> COALESCE((SELECT c.counter FROM board_sticky_reaction_counters AS c WHERE (((c.board_id = NEW.board_id) AND (c.object_id = NEW.object_id)) AND (c.created_revision = NEW.created_revision))), 0))) THEN
  PERFORM * FROM (SELECT cv_raise('sticky_reaction_compensation_incarnation_required')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_sticky_clear_reaction_note_insert BEFORE INSERT ON board_sticky_clear_reaction_notes FOR EACH ROW EXECUTE FUNCTION board_sticky_clear_reaction_note_insert_fn();
CREATE FUNCTION board_sticky_clear_reaction_note_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((((NOT ((((((NEW.board_id IS NOT DISTINCT FROM OLD.board_id) AND (NEW.actor_id IS NOT DISTINCT FROM OLD.actor_id)) AND (NEW.receipt_id IS NOT DISTINCT FROM OLD.receipt_id)) AND (NEW.object_id IS NOT DISTINCT FROM OLD.object_id)) AND (NEW.created_revision IS NOT DISTINCT FROM OLD.created_revision)))) OR (NOT EXISTS (SELECT 1 FROM board_objects AS n WHERE (((((n.board_id = NEW.board_id) AND (n.id = NEW.object_id)) AND (n.created_revision = NEW.created_revision)) AND (n.deleted = 0)) AND (cv_json_extract(n.payload, '$.type') = '"sticky"'))))) OR (NEW.expected_counter < OLD.expected_counter)) OR (NEW.expected_counter <> COALESCE((SELECT c.counter FROM board_sticky_reaction_counters AS c WHERE (((c.board_id = NEW.board_id) AND (c.object_id = NEW.object_id)) AND (c.created_revision = NEW.created_revision))), 0))) THEN
  PERFORM * FROM (SELECT cv_raise('sticky_reaction_compensation_incarnation_required')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_sticky_clear_reaction_note_update BEFORE UPDATE ON board_sticky_clear_reaction_notes FOR EACH ROW EXECUTE FUNCTION board_sticky_clear_reaction_note_update_fn();
CREATE FUNCTION board_sticky_clear_reaction_entry_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  PERFORM * FROM (SELECT cv_raise('sticky_reaction_compensation_entry_immutable')) AS controle;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_sticky_clear_reaction_entry_update BEFORE UPDATE ON board_sticky_clear_reaction_entries FOR EACH ROW EXECUTE FUNCTION board_sticky_clear_reaction_entry_update_fn();
CREATE FUNCTION board_sticky_clear_reaction_notes_discard_receipt_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_sticky_clear_reaction_receipts WHERE (((board_sticky_clear_reaction_receipts.board_id = OLD.board_id) AND (board_sticky_clear_reaction_receipts.actor_id = OLD.actor_id)) AND (board_sticky_clear_reaction_receipts.receipt_id = OLD.receipt_id));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_sticky_clear_reaction_notes_discard_receipt AFTER DELETE ON board_sticky_clear_reaction_notes FOR EACH ROW EXECUTE FUNCTION board_sticky_clear_reaction_notes_discard_receipt_fn();
CREATE FUNCTION board_sticky_clear_reaction_entries_discard_receipt_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_sticky_clear_reaction_receipts WHERE (((board_sticky_clear_reaction_receipts.board_id = OLD.board_id) AND (board_sticky_clear_reaction_receipts.actor_id = OLD.actor_id)) AND (board_sticky_clear_reaction_receipts.receipt_id = OLD.receipt_id));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_sticky_clear_reaction_entries_discard_receipt AFTER DELETE ON board_sticky_clear_reaction_entries FOR EACH ROW EXECUTE FUNCTION board_sticky_clear_reaction_entries_discard_receipt_fn();
CREATE FUNCTION board_sticky_clear_reaction_end_incarnation_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  cv_new_payload := cv_parsed(NEW.payload);
  IF (((NEW.deleted <> 0) OR (NEW.created_revision <> OLD.created_revision)) OR (nullif(cv_new_payload #> '{type}', 'null') IS DISTINCT FROM '"sticky"')) THEN
  DELETE FROM board_sticky_clear_reaction_receipts WHERE ((board_id, actor_id, receipt_id) IN (SELECT board_id, actor_id, receipt_id FROM board_sticky_clear_reaction_notes WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id)))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_sticky_clear_reaction_end_incarnation AFTER UPDATE OF deleted, created_revision, payload ON board_objects FOR EACH ROW EXECUTE FUNCTION board_sticky_clear_reaction_end_incarnation_fn();
