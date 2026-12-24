-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
CREATE TABLE board_sticky_reaction_counters (board_id text NOT NULL, object_id text NOT NULL, created_revision bigint NOT NULL CHECK ((created_revision BETWEEN (-9007199254740991) AND 9007199254740991)), counter bigint NOT NULL CHECK ((counter BETWEEN 1 AND 9007199254740991)), PRIMARY KEY (board_id, object_id, created_revision));
ALTER TABLE board_sticky_reaction_counters ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
CREATE FUNCTION board_sticky_reaction_counter_inserted_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  PERFORM * FROM (SELECT cv_raise('sticky_reaction_incarnation_required') WHERE (NOT EXISTS (SELECT 1 FROM board_objects AS n WHERE (((((n.board_id = NEW.board_id) AND (n.id = NEW.object_id)) AND (n.created_revision = NEW.created_revision)) AND (n.deleted = 0)) AND (cv_json_extract(n.payload, '$.type') = '"sticky"'))))) AS controle;
  INSERT INTO board_sticky_reaction_counters (board_id, object_id, created_revision, counter) VALUES (NEW.board_id, NEW.object_id, NEW.created_revision, 1) ON CONFLICT (board_id, object_id, created_revision) DO UPDATE SET counter = (board_sticky_reaction_counters.counter + 1);
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_sticky_reaction_counter_inserted AFTER INSERT ON board_sticky_reactions FOR EACH ROW EXECUTE FUNCTION board_sticky_reaction_counter_inserted_fn();
CREATE FUNCTION board_sticky_reaction_counter_removed_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_objects AS n WHERE (((((n.board_id = OLD.board_id) AND (n.id = OLD.object_id)) AND (n.created_revision = OLD.created_revision)) AND (n.deleted = 0)) AND (cv_json_extract(n.payload, '$.type') = '"sticky"'))) THEN
  INSERT INTO board_sticky_reaction_counters (board_id, object_id, created_revision, counter) VALUES (OLD.board_id, OLD.object_id, OLD.created_revision, 1) ON CONFLICT (board_id, object_id, created_revision) DO UPDATE SET counter = (board_sticky_reaction_counters.counter + 1); END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_sticky_reaction_counter_removed AFTER DELETE ON board_sticky_reactions FOR EACH ROW EXECUTE FUNCTION board_sticky_reaction_counter_removed_fn();
CREATE FUNCTION board_sticky_reaction_counter_updates_forbidden_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  PERFORM * FROM (SELECT cv_raise('sticky_reaction_update_forbidden')) AS controle;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_sticky_reaction_counter_updates_forbidden BEFORE UPDATE ON board_sticky_reactions FOR EACH ROW EXECUTE FUNCTION board_sticky_reaction_counter_updates_forbidden_fn();
CREATE FUNCTION board_sticky_reaction_counter_end_incarnation_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  cv_new_payload := cv_parsed(NEW.payload);
  IF (((NEW.deleted <> 0) OR (NEW.created_revision <> OLD.created_revision)) OR (nullif(cv_new_payload #> '{type}', 'null') IS DISTINCT FROM '"sticky"')) THEN
  DELETE FROM board_sticky_reaction_counters WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_sticky_reaction_counter_end_incarnation AFTER UPDATE OF deleted, created_revision, payload ON board_objects FOR EACH ROW EXECUTE FUNCTION board_sticky_reaction_counter_end_incarnation_fn();
