-- Fonctions que la traduction appelle (server/postgres/dialect.mjs) : elles rendent ce que rend SQLite.
-- Elles se nomment par « public. » entre elles : pg_restore et l’entretien des index vident le chemin de recherche.
CREATE FUNCTION cv_number(value text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT CASE WHEN value ~ '^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$' THEN value::numeric END $$;
-- Dans un calcul, un texte vaut le nombre par lequel il commence, sinon zéro.
CREATE FUNCTION cv_operand(value text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT coalesce(substring(value from '^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?')::numeric, 0) WHERE value IS NOT NULL $$;
-- Tout texte vient après tout nombre : l’infini tient cette place dans une comparaison.
CREATE FUNCTION cv_comparable(value text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT coalesce(public.cv_number(value), 'Infinity') WHERE value IS NOT NULL $$;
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
-- SQLite fige l’heure pendant une instruction.
CREATE FUNCTION cv_now(precise boolean) RETURNS double precision LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT CASE WHEN precise THEN round(extract(epoch FROM statement_timestamp()), 3) ELSE floor(extract(epoch FROM statement_timestamp())) END::double precision $$;
CREATE FUNCTION cv_unixepoch(value text, precise boolean) RETURNS double precision LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN value ~ '^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[-+]\d{2}:\d{2})?)?$' THEN
    CASE WHEN precise THEN round(extract(epoch FROM found), 3) ELSE floor(extract(epoch FROM found)) END::double precision END
  FROM (SELECT CASE WHEN value ~ '^\d{4}-\d{2}-\d{2}' THEN (value || CASE WHEN value ~ '(Z|[-+]\d{2}:\d{2})$' AND value ~ ':' THEN '' ELSE 'Z' END)::timestamptz END) AS moment(found) $$;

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
-- PostgreSQL refuse de lire un document qui contient \u0000 ou une moitié d’emoji, même pour un autre champ. SQLite les accepte : ils se lisent ici comme �.
-- En plpgsql pour rester un simple appel : recopiée dans chaque requête, elle se préparait à chaque exécution sans presque jamais servir.
CREATE FUNCTION cv_document_repaired(value text) RETURNS json LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  BEGIN RETURN regexp_replace(value, '(?<!\\)((?:\\\\)*)\\u(?:0000|[dD][89abAB][0-9a-fA-F]{2}(?!\\u[dD][c-fC-F])|(?<!\\u[dD][89abAB][0-9a-fA-F]{2}\\u)[dD][c-fC-F][0-9a-fA-F]{2})', '\1\\ufffd', 'g')::json; END $$;
CREATE FUNCTION cv_document(value text) RETURNS json LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT CASE WHEN strpos(value, '\u') = 0 THEN value::json ELSE public.cv_document_repaired(value) END $$;
CREATE FUNCTION cv_json_valid(value text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT value IS JSON $$;
CREATE FUNCTION cv_json_path_parts(path text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(array_agg(coalesce(part[1], part[2], part[3], '-' || part[4]) ORDER BY rank), '{}')
  FROM regexp_matches(substr(path, 2), '\."([^"]*)"|\.([^.\[]+)|\[(\d+)\]|\[#-(\d+)\]', 'g') WITH ORDINALITY AS found(part, rank) $$;
-- Presque tous les chemins sont de simples noms.
CREATE FUNCTION cv_json_path(path text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN strpos(path, '[') = 0 AND strpos(path, '"') = 0 THEN coalesce(string_to_array(nullif(substr(path, 3), ''), '.'), '{}') ELSE public.cv_json_path_parts(path) END $$;

-- Une valeur sortie d’un JSON reste écrite en JSON : 12 et "12" restent distincts. Un booléen y devient 1 ou 0, et null disparaît, comme dans SQLite.
CREATE FUNCTION cv_json_raw(value json) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE json_typeof(value) WHEN 'null' THEN NULL WHEN 'boolean' THEN CASE value::text WHEN 'true' THEN '1' ELSE '0' END
    WHEN 'string' THEN CASE WHEN strpos(value::text, '\') = 0 THEN value::text ELSE to_json(value #>> '{}')::text END ELSE value::text END $$;
CREATE FUNCTION cv_text(raw text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT CASE WHEN left(raw, 1) = '"' THEN raw::json #>> '{}' ELSE raw END $$;
CREATE FUNCTION cv_json_order(raw text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT CASE WHEN left(raw, 1) IN ('"', '{', '[') THEN 'Infinity' ELSE raw::numeric END $$;
CREATE FUNCTION cv_json_typeof(raw text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN raw IS NULL THEN 'null' WHEN left(raw, 1) IN ('"', '{', '[') THEN 'text' WHEN raw ~ '[.eE]' THEN 'real' ELSE 'integer' END $$;
CREATE FUNCTION cv_json_kind(value json) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE json_typeof(value) WHEN 'string' THEN 'text' WHEN 'boolean' THEN value::text
    WHEN 'number' THEN CASE WHEN value::text ~ '[.eE]' THEN 'real' ELSE 'integer' END ELSE json_typeof(value) END $$;
-- Ces deux lectures restent de simples appels (plpgsql) : recopiées dans les prédicats des index partiels, elles se préparaient à chaque écriture.
-- Un nom de champ qui n’est nulle part dans le texte est absent, sans analyser le document ; une clé écrite avec \u se lit quand même.
CREATE FUNCTION cv_json_absent(value text, path text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT strpos(path, '.') > 0 AND strpos(path, '[') = 0 AND strpos(path, '"') = 0 AND strpos(value, split_part(path, '.', -1)) = 0 AND strpos(value, '\u') = 0 $$;
CREATE FUNCTION cv_json_extract(value text, path text) RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  BEGIN IF public.cv_json_absent(value, path) THEN RETURN NULL; END IF; RETURN public.cv_json_raw(public.cv_document(value) #> public.cv_json_path(path)); END $$;
CREATE FUNCTION cv_json_member(value text, path text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT (public.cv_document(value) #> public.cv_json_path(path))::text $$;
CREATE FUNCTION cv_json_text(value text, path text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT public.cv_text(public.cv_json_extract(value, path)) $$;
CREATE FUNCTION cv_json_comparable(value text, path text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT public.cv_json_order(public.cv_json_extract(value, path)) $$;
CREATE FUNCTION cv_json_extract_all(value text, VARIADIC paths text[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT '[' || string_agg(coalesce((public.cv_document(value) #> public.cv_json_path(path))::text, 'null'), ',' ORDER BY rank) || ']' FROM unnest(paths) WITH ORDINALITY AS wanted(path, rank) $$;
CREATE FUNCTION cv_json_type(value text, path text DEFAULT '$') RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  BEGIN IF public.cv_json_absent(value, path) THEN RETURN NULL; END IF; RETURN public.cv_json_kind(public.cv_document(value) #> public.cv_json_path(path)); END $$;
-- Dans un déclencheur, NEW et OLD ne sont analysés qu’une fois : relire le texte pour chaque champ coûtait l’essentiel d’une écriture (cachedJson, dialect.mjs).
CREATE FUNCTION cv_parsed(value text) RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT CASE WHEN strpos(value, '\u') = 0 THEN value::jsonb ELSE public.cv_document_repaired(value)::jsonb END $$;
CREATE FUNCTION cv_parsed_if_valid(value text) RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT CASE WHEN value IS JSON THEN public.cv_parsed(value) END $$;
CREATE FUNCTION cv_json_differs(one text, path text, other text, other_path text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  BEGIN RETURN public.cv_json_extract(one, path) IS DISTINCT FROM public.cv_json_extract(other, other_path); END $$;
-- jsonb range les clés d’un objet dans son ordre à lui : objets et listes se relisent dans le texte.
CREATE FUNCTION cv_json_raw(value jsonb, source text, path text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE jsonb_typeof(value) WHEN 'null' THEN NULL WHEN 'boolean' THEN CASE value::text WHEN 'true' THEN '1' ELSE '0' END WHEN 'object' THEN public.cv_json_extract(source, path) WHEN 'array' THEN public.cv_json_extract(source, path) ELSE value::text END $$;
CREATE FUNCTION cv_json_member(value jsonb, source text, path text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE jsonb_typeof(value) WHEN 'object' THEN public.cv_json_member(source, path) WHEN 'array' THEN public.cv_json_member(source, path) ELSE value::text END $$;
CREATE FUNCTION cv_json_kind(value jsonb) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE jsonb_typeof(value) WHEN 'string' THEN 'text' WHEN 'boolean' THEN value::text WHEN 'number' THEN CASE WHEN value::text ~ '\.|\d{22}' THEN 'real' ELSE 'integer' END ELSE jsonb_typeof(value) END $$;
CREATE FUNCTION cv_json(value text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT value::json::text $$;
CREATE FUNCTION cv_json_array_length(value text, path text DEFAULT '$') RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE json_typeof(found) WHEN 'array' THEN json_array_length(found) ELSE 0 END FROM (SELECT public.cv_document(value) #> public.cv_json_path(path)) AS inside(found) WHERE found IS NOT NULL $$;
CREATE FUNCTION cv_json_quote(value anyelement) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT to_json(value)::text $$;
CREATE FUNCTION cv_json_array(VARIADIC items text[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT '[' || array_to_string(items, ',', 'null') || ']' $$;
CREATE FUNCTION cv_json_object(VARIADIC items text[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT '{' || coalesce(string_agg(to_json(items[rank])::text || ':' || coalesce(items[rank + 1], 'null'), ',' ORDER BY rank), '') || '}' FROM generate_series(1, cardinality(items), 2) AS rank $$;
CREATE FUNCTION cv_json_group_step(state text[], item text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT array_append(state, item) $$;
CREATE FUNCTION cv_json_group_end(state text[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT '[' || array_to_string(state, ',', 'null') || ']' $$;
CREATE AGGREGATE cv_json_group_array(text) (SFUNC = cv_json_group_step, STYPE = text[], FINALFUNC = cv_json_group_end, INITCOND = '{}');
CREATE FUNCTION cv_json_pair_step(state text[], label text, item text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT array_append(state, to_json(label)::text || ':' || coalesce(item, 'null')) $$;
CREATE FUNCTION cv_json_pair_end(state text[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT '{' || array_to_string(state, ',') || '}' $$;
CREATE AGGREGATE cv_json_group_object(text, text) (SFUNC = cv_json_pair_step, STYPE = text[], FINALFUNC = cv_json_pair_end, INITCOND = '{}');
CREATE FUNCTION cv_json_greater(kept text, item text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN kept IS NULL OR (public.cv_json_order(item), public.cv_text(item)) > (public.cv_json_order(kept), public.cv_text(kept)) THEN item ELSE kept END $$;
CREATE FUNCTION cv_json_lesser(kept text, item text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN kept IS NULL OR (public.cv_json_order(item), public.cv_text(item)) < (public.cv_json_order(kept), public.cv_text(kept)) THEN coalesce(item, kept) ELSE kept END $$;
CREATE AGGREGATE cv_json_max(text) (SFUNC = cv_json_greater, STYPE = text);
CREATE AGGREGATE cv_json_min(text) (SFUNC = cv_json_lesser, STYPE = text);
CREATE FUNCTION cv_json_each(source text, path text DEFAULT '$') RETURNS TABLE (key text, value text, type text, atom text) LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT item.key, public.cv_json_raw(item.value), public.cv_json_kind(item.value), CASE WHEN json_typeof(item.value) NOT IN ('array', 'object') THEN public.cv_json_raw(item.value) END
  FROM (SELECT public.cv_document(source) #> public.cv_json_path(path)) AS inside(found) CROSS JOIN LATERAL (
    SELECT (rank - 1)::text AS key, element AS value, rank FROM json_array_elements(CASE json_typeof(found) WHEN 'array' THEN found ELSE '[]' END) WITH ORDINALITY AS list(element, rank)
    UNION ALL SELECT to_json(field.key)::text, field.value, field.rank FROM json_each(CASE json_typeof(found) WHEN 'object' THEN found ELSE '{}' END) WITH ORDINALITY AS field(key, value, rank)
    UNION ALL SELECT NULL, found, 1 WHERE json_typeof(found) NOT IN ('array', 'object')
  ) AS item ORDER BY item.rank $$;
CREATE FUNCTION cv_json_remove(value text, VARIADIC paths text[]) RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  DECLARE step text;
  BEGIN
    FOREACH step IN ARRAY paths LOOP
      IF cardinality(public.cv_json_path(step)) <> 1 THEN RAISE EXCEPTION 'json_remove : chemin non traduit %', step; END IF;
      IF json_typeof(value::json) <> 'object' THEN CONTINUE; END IF;
      SELECT '{' || coalesce(string_agg(to_json(field.key)::text || ':' || field.value::text, ',' ORDER BY rank), '') || '}' INTO value
        FROM json_each(value::json) WITH ORDINALITY AS field(key, value, rank) WHERE field.key <> (public.cv_json_path(step))[1];
    END LOOP;
    RETURN value;
  END $$;
CREATE FUNCTION cv_json_put(value json, path text[], item text) RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  DECLARE result text; place text := path[1]; kind text := json_typeof(value); size integer;
  BEGIN
    IF place IS NULL THEN RETURN item; END IF;
    IF kind = 'object' THEN
      SELECT string_agg(to_json(field.key)::text || ':' || CASE WHEN field.key = place THEN public.cv_json_put(field.value, path[2:], item) ELSE field.value::text END, ',' ORDER BY rank)
        INTO result FROM json_each(value) WITH ORDINALITY AS field(key, value, rank);
      IF value -> place IS NULL AND cardinality(path) = 1 THEN result := concat_ws(',', result, to_json(place)::text || ':' || item); END IF;
      RETURN '{' || coalesce(result, '') || '}';
    ELSIF kind = 'array' AND place ~ '^\d+$' THEN
      size := json_array_length(value);
      SELECT string_agg(CASE WHEN rank - 1 = place::integer THEN public.cv_json_put(entry, path[2:], item) ELSE entry::text END, ',' ORDER BY rank)
        INTO result FROM json_array_elements(value) WITH ORDINALITY AS list(entry, rank);
      IF place::integer = size AND cardinality(path) = 1 THEN result := concat_ws(',', result, item); END IF;
      RETURN '[' || coalesce(result, '') || ']';
    END IF;
    RETURN value::text;
  END $$;
CREATE FUNCTION cv_json_set(value text, path text, item text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT public.cv_json_put(value::json, public.cv_json_path(path), item) WHERE path IS NOT NULL $$;
CREATE FUNCTION cv_printf(model text, VARIADIC items text[]) RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  DECLARE part text[]; result text := ''; at integer := 0;
  BEGIN
    FOR part IN SELECT regexp_matches(model, '([^%]+)|%(0?)(\d*)([sd])', 'g') LOOP
      IF part[1] IS NOT NULL THEN result := result || part[1]; CONTINUE; END IF;
      at := at + 1;
      result := result || CASE WHEN length(items[at]) >= coalesce(nullif(part[3], '')::integer, 0) THEN items[at] ELSE lpad(items[at], part[3]::integer, CASE part[2] WHEN '0' THEN '0' ELSE ' ' END) END;
    END LOOP;
    RETURN result;
  END $$;
-- RFC 7396 : un champ null se retire, deux objets se fondent, tout le reste se remplace.
CREATE FUNCTION cv_json_patch(value text, patch text) RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  DECLARE merged text;
  BEGIN
    IF value IS NULL OR patch IS NULL THEN RETURN NULL; END IF;
    IF json_typeof(patch::json) <> 'object' THEN RETURN patch; END IF;
    IF json_typeof(value::json) <> 'object' THEN value := '{}'; END IF;
    SELECT '{' || coalesce(string_agg(to_json(coalesce(old.key, new.key))::text || ':' ||
        CASE WHEN new.key IS NULL THEN old.value::text ELSE public.cv_json_patch(coalesce(old.value::text, '{}'), new.value::text) END, ',' ORDER BY old.rank NULLS LAST, new.rank), '') || '}' INTO merged
      FROM json_each(value::json) WITH ORDINALITY AS old(key, value, rank) FULL JOIN json_each(patch::json) WITH ORDINALITY AS new(key, value, rank) ON new.key = old.key
      WHERE new.key IS NULL OR json_typeof(new.value) <> 'null';
    RETURN merged;
  END $$;

-- Écrire dans une table STRICT : SQLite refuse un texte ou une fraction dans une colonne d’entiers.
CREATE FUNCTION cv_strict_number(value text, label text) RETURNS numeric LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  BEGIN
    IF value IS NOT NULL AND public.cv_number(value) IS NULL THEN RAISE EXCEPTION USING MESSAGE = 'cannot store TEXT value in numeric column ' || label, ERRCODE = 'CV002'; END IF;
    RETURN public.cv_number(value);
  END $$;
CREATE FUNCTION cv_strict_integer(value text, label text) RETURNS bigint LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  DECLARE found numeric := public.cv_strict_number(value, label);
  BEGIN
    IF found <> trunc(found) THEN RAISE EXCEPTION USING MESSAGE = 'cannot store REAL value in INTEGER column ' || label, ERRCODE = 'CV002'; END IF;
    RETURN found::bigint;
  END $$;

-- INTEGER PRIMARY KEY : le plus grand rang plus un, sans trou après une annulation. Deux écrivains passent l’un après l’autre jusqu’à la fin de leur
-- transaction, sous un verrou commun à toutes les tables et aux totaux du service (cv_tally) : deux verrous pris dans un ordre différent se bloqueraient.
CREATE TABLE sqlite_sequence (name text PRIMARY KEY, seq bigint NOT NULL);
CREATE FUNCTION cv_tally() RETURNS void LANGUAGE sql AS $$ SELECT pg_advisory_xact_lock(5, 0) $$;
CREATE FUNCTION cv_next_id(owner text, label text, counted boolean) RETURNS bigint LANGUAGE plpgsql VOLATILE AS $$
  DECLARE found bigint;
  BEGIN
    PERFORM public.cv_tally();
    EXECUTE format('SELECT coalesce(max(%I), 0) + 1 FROM %I', label, owner) INTO found;
    IF counted THEN
      INSERT INTO sqlite_sequence AS known (name, seq) VALUES (owner, found) ON CONFLICT (name) DO UPDATE SET seq = greatest(known.seq + 1, excluded.seq) RETURNING seq INTO found;
    END IF;
    RETURN found;
  END $$;

-- Un identifiant écrit par la requête fait aussi avancer le compteur.
CREATE FUNCTION cv_counted() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE used bigint;
  BEGIN
    PERFORM public.cv_tally();
    EXECUTE format('SELECT ($1).%I', TG_ARGV[0]) INTO used USING NEW;
    INSERT INTO sqlite_sequence AS known (name, seq) VALUES (TG_TABLE_NAME, used) ON CONFLICT (name) DO UPDATE SET seq = excluded.seq WHERE known.seq < excluded.seq;
    RETURN NULL;
  END $$;
-- Une table renommée garde son compteur, une table retirée le perd ; la valeur par défaut nomme la table.
CREATE FUNCTION cv_rename_table(previous text, wanted text) RETURNS void LANGUAGE plpgsql AS $$
  DECLARE item record;
  BEGIN
    EXECUTE format('ALTER TABLE %I RENAME TO %I', previous, wanted);
    DELETE FROM sqlite_sequence WHERE name = wanted;
    UPDATE sqlite_sequence SET name = wanted WHERE name = previous;
    FOR item IN SELECT a.attname, pg_get_expr(d.adbin, d.adrelid) AS expression FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
      WHERE d.adrelid = format('%I', wanted)::regclass AND pg_get_expr(d.adbin, d.adrelid) LIKE '%cv_next_id(%' LOOP
      EXECUTE format('ALTER TABLE %I ALTER COLUMN %I SET DEFAULT public.cv_next_id(%L, %L, %s)', wanted, item.attname, wanted, item.attname, (item.expression LIKE '%true)')::text);
    END LOOP;
  END $$;
CREATE FUNCTION cv_drop_table(wanted text, optional boolean) RETURNS void LANGUAGE plpgsql AS $$
  BEGIN
    EXECUTE format('DROP TABLE %s %I CASCADE', CASE WHEN optional THEN 'IF EXISTS' ELSE '' END, wanted);
    DELETE FROM sqlite_sequence WHERE name = wanted;
  END $$;

-- Plein texte : les mots du texte, entre deux espaces, découpés comme « unicode61 remove_diacritics 2 ». Un index pg_trgm pourra servir ces recherches.
CREATE FUNCTION cv_fts_tokens(value text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT ' ' || btrim(regexp_replace(regexp_replace(lower(normalize(value, NFD) COLLATE "und-x-icu"), '[\u0300-\u036f]', '', 'g'), '[^[:alnum:]]+' COLLATE "und-x-icu", ' ', 'g')) || ' ' $$;
CREATE FUNCTION cv_fts_match(body text, query text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
  DECLARE part text[]; words text; holds boolean := true; found boolean := false; seen boolean := false;
  BEGIN
    IF query IS NULL THEN RETURN false; END IF;
    FOR part IN SELECT regexp_matches(query, '"((?:[^"]|"")*)"\s*(\*)?|(\S+)', 'g') LOOP
      IF part[3] = 'OR' THEN found := found OR holds AND seen; holds := true; seen := false; CONTINUE; END IF;
      IF part[3] = 'AND' THEN CONTINUE; END IF;
      IF part[3] ~ '^\w+$' THEN part[1] := part[3]; END IF; -- Un mot sans guillemets.
      IF part[1] IS NULL THEN RAISE EXCEPTION 'fts5: syntax error near "%"', part[3]; END IF;
      words := public.cv_fts_tokens(replace(part[1], '""', '"'));
      seen := true;
      holds := holds AND btrim(words) <> '' AND strpos(body, CASE WHEN part[2] IS NULL THEN words ELSE rtrim(words) END) > 0;
    END LOOP;
    RETURN found OR holds AND seen;
  END $$;

CREATE FUNCTION cv_drop_trigger(wanted text, optional boolean) RETURNS void LANGUAGE plpgsql AS $$
  DECLARE target text; routine text;
  BEGIN
    SELECT tgrelid::regclass::text, tgfoid::regproc::text INTO target, routine FROM pg_trigger WHERE tgname = wanted AND NOT tgisinternal;
    IF target IS NULL AND NOT optional THEN RAISE EXCEPTION 'no such trigger: %', wanted; END IF;
    IF target IS NOT NULL THEN EXECUTE format('DROP TRIGGER %I ON %s', wanted, target); EXECUTE format('DROP FUNCTION %s()', routine); END IF;
  END $$;
