-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
CREATE TABLE board_visitor_note_history_v13 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
ALTER TABLE board_visitor_note_history_v13 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v13 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v13 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
CREATE FUNCTION board_visitor_history_v13_receipt_checked_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  IF ((EXISTS (SELECT 1 FROM board_visitor_note_history_v13 WHERE ((board_id = NEW.board_id) AND (author_id = NEW.author_id))) OR (cv_json_order((SELECT cv_json_extract(payload, '$.visitorHistoryVersion') FROM board_visitor_operations WHERE ((board_id = NEW.board_id) AND (author_id = NEW.author_id)) ORDER BY revision DESC LIMIT 1)) IS NOT DISTINCT FROM 13))) THEN
  cv_new_payload := cv_parsed_if_valid(NEW.payload);
  IF (cv_json_order(((CASE WHEN cv_json_valid(NEW.payload) THEN cv_json_raw(cv_new_payload #> '{visitorHistoryVersion}', NEW.payload, '$.visitorHistoryVersion') ELSE NULL END))) IS DISTINCT FROM 13) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_visitor_history_v13')) AS controle; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_visitor_history_v13_receipt_checked BEFORE INSERT ON board_visitor_operations FOR EACH ROW EXECUTE FUNCTION board_visitor_history_v13_receipt_checked_fn();
