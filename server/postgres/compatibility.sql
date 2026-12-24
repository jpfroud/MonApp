-- Fonctions que la traduction appelle (server/postgres/dialect.mjs) : elles rendent ce que rend SQLite.
CREATE FUNCTION cv_number(value text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT CASE WHEN value ~ '^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$' THEN value::numeric END $$;
-- Tout texte vient après tout nombre : l’infini tient cette place dans une comparaison.
CREATE FUNCTION cv_comparable(value text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT coalesce(cv_number(value), 'Infinity') WHERE value IS NOT NULL $$;
CREATE FUNCTION cv_truth(value text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT coalesce(substring(value from '^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?')::numeric, 0) <> 0 WHERE value IS NOT NULL $$;
CREATE FUNCTION cv_integer(value text) RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT coalesce(substring(value from '^\s*[-+]?\d+')::bigint, 0) WHERE value IS NOT NULL $$;
CREATE FUNCTION cv_integer(value numeric) RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT trunc(value)::bigint $$;
CREATE FUNCTION cv_integer(value double precision) RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT trunc(value)::bigint $$;
CREATE FUNCTION cv_integer(value bigint) RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT value $$;
CREATE FUNCTION cv_real(value text) RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT coalesce(substring(value from '^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?')::double precision, 0) WHERE value IS NOT NULL $$;
CREATE FUNCTION cv_real(value double precision) RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT value $$;
CREATE FUNCTION cv_limit(value anyelement) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN value::text::bigint >= 0 THEN value::text::bigint END $$;
CREATE FUNCTION cv_round(value numeric, digits bigint DEFAULT 0) RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT round(value, digits::integer)::double precision $$;
CREATE FUNCTION cv_round(value double precision, digits bigint DEFAULT 0) RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT round(value::numeric, digits::integer)::double precision $$;
CREATE FUNCTION cv_unixepoch(modifier text DEFAULT NULL) RETURNS double precision LANGUAGE sql VOLATILE AS
$$ SELECT CASE WHEN modifier IS NULL THEN floor(extract(epoch FROM clock_timestamp())) ELSE round(extract(epoch FROM clock_timestamp()), 3) END::double precision $$;

-- Du début du texte, départ négatif compris ; les longueurs négatives ne servent pas ici.
CREATE FUNCTION cv_substr(value text, start numeric, size numeric DEFAULT NULL) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN size IS NULL THEN substr(value, origin) ELSE substr(value, origin, greatest(0, size::integer)) END
  FROM (SELECT CASE WHEN start < 0 THEN greatest(1, length(value) + start::integer + 1) ELSE start::integer END) AS place(origin) $$;
CREATE FUNCTION cv_char(VARIADIC codes numeric[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT string_agg(chr(code::integer), '' ORDER BY rank) FROM unnest(codes) WITH ORDINALITY AS item(code, rank) $$;
CREATE FUNCTION cv_hex(value bytea) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT upper(encode(value, 'hex')) $$;
CREATE FUNCTION cv_randomblob(size bigint) RETURNS bytea LANGUAGE sql VOLATILE AS
$$ SELECT substring(string_agg(uuid_send(gen_random_uuid()), ''::bytea) from 1 for size::integer) FROM generate_series(0, size / 16) $$;
CREATE FUNCTION cv_typeof(value anyelement) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN value IS NULL THEN 'null' ELSE CASE pg_typeof(value)::text WHEN 'bigint' THEN 'integer' WHEN 'integer' THEN 'integer' WHEN 'bytea' THEN 'blob' WHEN 'text' THEN 'text' ELSE 'real' END END $$;
CREATE FUNCTION cv_glob(pattern text, value text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT value ~ ('^' || (SELECT string_agg(CASE WHEN part[1] = '*' THEN '.*' WHEN part[1] = '?' THEN '.' WHEN part[1] LIKE '[%' AND length(part[1]) > 1 THEN part[1]
    ELSE regexp_replace(part[1], '([][\\.+^$(){}|])', '\\\1', 'g') END, '' ORDER BY rank)
    FROM regexp_matches(pattern, '(\[\^?\]?[^]]*\]|.)', 'gs') WITH ORDINALITY AS found(part, rank)) || '$') $$;
CREATE FUNCTION cv_raise(reason text) RETURNS bigint LANGUAGE plpgsql VOLATILE AS $$ BEGIN RAISE EXCEPTION USING MESSAGE = reason, ERRCODE = 'CV001'; END $$;

-- JSON : le texte d’origine est gardé (json, et non jsonb), pour que les clés ne changent pas d’ordre.
CREATE FUNCTION cv_json_valid(value text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT value IS JSON $$;
CREATE FUNCTION cv_json_path(path text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(array_agg(coalesce(part[1], part[2], part[3], '-' || part[4]) ORDER BY rank), '{}')
  FROM regexp_matches(substr(path, 2), '\."([^"]*)"|\.([^.\[]+)|\[(\d+)\]|\[#-(\d+)\]', 'g') WITH ORDINALITY AS found(part, rank) $$;
CREATE FUNCTION cv_json_scalar(value json) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE json_typeof(value) WHEN 'null' THEN NULL WHEN 'string' THEN value #>> '{}' WHEN 'boolean' THEN CASE value::text WHEN 'true' THEN '1' ELSE '0' END ELSE value::text END $$;
CREATE FUNCTION cv_json_kind(value json) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE json_typeof(value) WHEN 'string' THEN 'text' WHEN 'boolean' THEN value::text
    WHEN 'number' THEN CASE WHEN value::text ~ '[.eE]' THEN 'real' ELSE 'integer' END ELSE json_typeof(value) END $$;
CREATE FUNCTION cv_json_extract(value text, path text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT cv_json_scalar(value::json #> cv_json_path(path)) $$;
CREATE FUNCTION cv_json_comparable(value text, path text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE json_typeof(found) WHEN 'null' THEN NULL WHEN 'number' THEN found::text::numeric WHEN 'boolean' THEN found::text::boolean::integer ELSE 'Infinity' END
  FROM (SELECT value::json #> cv_json_path(path)) AS inside(found) WHERE found IS NOT NULL $$;
CREATE FUNCTION cv_json_extract_all(value text, VARIADIC paths text[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT '[' || string_agg(coalesce((value::json #> cv_json_path(path))::text, 'null'), ',' ORDER BY rank) || ']' FROM unnest(paths) WITH ORDINALITY AS wanted(path, rank) $$;
CREATE FUNCTION cv_json_type(value text, path text DEFAULT '$') RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT cv_json_kind(value::json #> cv_json_path(path)) $$;
CREATE FUNCTION cv_json(value text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT value::json::text $$;
CREATE FUNCTION cv_json_array_length(value text, path text DEFAULT '$') RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE json_typeof(found) WHEN 'array' THEN json_array_length(found) ELSE 0 END FROM (SELECT value::json #> cv_json_path(path)) AS inside(found) WHERE found IS NOT NULL $$;
CREATE FUNCTION cv_json_quote(value anyelement) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT coalesce(to_json(value)::text, 'null') $$;
CREATE FUNCTION cv_json_array(VARIADIC items text[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT '[' || array_to_string(items, ',') || ']' $$;
CREATE FUNCTION cv_json_object(VARIADIC items text[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT '{' || coalesce(string_agg(to_json(items[rank])::text || ':' || items[rank + 1], ',' ORDER BY rank), '') || '}' FROM generate_series(1, cardinality(items), 2) AS rank $$;
CREATE FUNCTION cv_json_group_step(state text[], item text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT array_append(state, item) $$;
CREATE FUNCTION cv_json_group_end(state text[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT '[' || array_to_string(state, ',', 'null') || ']' $$;
CREATE AGGREGATE cv_json_group_array(text) (SFUNC = cv_json_group_step, STYPE = text[], FINALFUNC = cv_json_group_end, INITCOND = '{}');
CREATE FUNCTION cv_json_each(source text, path text DEFAULT '$') RETURNS TABLE (key text, value text, type text, atom text) LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT item.key, cv_json_scalar(item.value), cv_json_kind(item.value), CASE WHEN json_typeof(item.value) NOT IN ('array', 'object') THEN cv_json_scalar(item.value) END
  FROM (SELECT source::json #> cv_json_path(path)) AS inside(found) CROSS JOIN LATERAL (
    SELECT (rank - 1)::text AS key, element AS value, rank FROM json_array_elements(CASE json_typeof(found) WHEN 'array' THEN found ELSE '[]' END) WITH ORDINALITY AS list(element, rank)
    UNION ALL SELECT field.key, field.value, field.rank FROM json_each(CASE json_typeof(found) WHEN 'object' THEN found ELSE '{}' END) WITH ORDINALITY AS field(key, value, rank)
    UNION ALL SELECT NULL, found, 1 WHERE json_typeof(found) NOT IN ('array', 'object')
  ) AS item ORDER BY item.rank $$;
CREATE FUNCTION cv_json_remove(value text, VARIADIC paths text[]) RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  DECLARE step text;
  BEGIN
    FOREACH step IN ARRAY paths LOOP
      IF cardinality(cv_json_path(step)) <> 1 THEN RAISE EXCEPTION 'json_remove : chemin non traduit %', step; END IF;
      IF json_typeof(value::json) <> 'object' THEN CONTINUE; END IF;
      SELECT '{' || coalesce(string_agg(to_json(field.key)::text || ':' || field.value::text, ',' ORDER BY rank), '') || '}' INTO value
        FROM json_each(value::json) WITH ORDINALITY AS field(key, value, rank) WHERE field.key <> (cv_json_path(step))[1];
    END LOOP;
    RETURN value;
  END $$;

CREATE FUNCTION cv_drop_trigger(wanted text, optional boolean) RETURNS void LANGUAGE plpgsql AS $$
  DECLARE target text;
  BEGIN
    SELECT tgrelid::regclass::text INTO target FROM pg_trigger WHERE tgname = wanted AND NOT tgisinternal;
    IF target IS NULL AND NOT optional THEN RAISE EXCEPTION 'no such trigger: %', wanted; END IF;
    IF target IS NOT NULL THEN EXECUTE format('DROP TRIGGER %I ON %s', wanted, target); END IF;
  END $$;
