-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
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

-- Le service lui-même : étapes installées, processus qui sert, compteur d’écritures.
CREATE TABLE cv_schema (rank bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL UNIQUE, digest text NOT NULL, installed_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE cv_service (one boolean PRIMARY KEY DEFAULT true CHECK (one), epoch bigint NOT NULL DEFAULT 0, holder text, since timestamptz);
INSERT INTO cv_service DEFAULT VALUES;
-- Une ligne par connexion qui écrit : deux tableaux ne s’attendent pas pour se compter.
CREATE TABLE cv_meta (slot integer PRIMARY KEY, writes bigint NOT NULL DEFAULT 0);
INSERT INTO cv_meta (slot) SELECT generate_series(0, 15);

CREATE TABLE users (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE, password_hash text NOT NULL);
CREATE TABLE user_draft_keys (user_id text NOT NULL PRIMARY KEY, draft_key text NOT NULL CHECK ((length(draft_key) = 43)));
CREATE TABLE oidc_identities (issuer text NOT NULL, subject text NOT NULL, user_id text NOT NULL, linked_at text NOT NULL, PRIMARY KEY (issuer, subject), UNIQUE (issuer, user_id));
CREATE TABLE sessions (token_hash text PRIMARY KEY, user_id text NOT NULL, expires_at bigint NOT NULL);
CREATE TABLE session_metadata (token_hash text PRIMARY KEY, public_id text NOT NULL UNIQUE CHECK ((length(public_id) = 32)), created_at bigint, auth_method text CHECK ((auth_method IN ('password', 'oidc'))));
CREATE TABLE session_oidc_proofs (token_hash text PRIMARY KEY, issuer text NOT NULL CHECK ((issuer <> '')), verified_at bigint NOT NULL CHECK ((verified_at >= 0)), auth_time bigint CHECK ((auth_time >= 0)), profile_fingerprint text CHECK (((length(profile_fingerprint) = 64) AND (NOT cv_glob('*[^0-9a-f]*', profile_fingerprint)))), subject_fingerprint text CHECK (((length(subject_fingerprint) = 64) AND (NOT cv_glob('*[^0-9a-f]*', subject_fingerprint)))));
CREATE TABLE boards (id text PRIMARY KEY, name text NOT NULL, owner_id text NOT NULL, revision bigint NOT NULL DEFAULT 0, created_at text NOT NULL, updated_at text NOT NULL, thumbnail_color text NOT NULL, archived bigint NOT NULL DEFAULT 0);
CREATE TABLE board_import_requests (user_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL, board_id text, PRIMARY KEY (user_id, request_id));
CREATE TABLE board_batch_import_requests (user_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL, board_ids text NOT NULL CHECK (cv_json_valid(board_ids)), PRIMARY KEY (user_id, request_id));
CREATE TABLE board_members (board_id text NOT NULL, user_id text NOT NULL, role text NOT NULL CHECK ((role IN ('owner', 'editor', 'commenter', 'viewer'))), PRIMARY KEY (board_id, user_id));
CREATE TABLE board_ownership_transfers (id bigint DEFAULT cv_next_id('board_ownership_transfers', 'id', false) PRIMARY KEY, board_id text NOT NULL, actor_id text NOT NULL, target_id text NOT NULL, created_at text NOT NULL);
CREATE TABLE board_draft_scopes (board_id text NOT NULL, user_id text NOT NULL, draft_scope text NOT NULL UNIQUE, PRIMARY KEY (board_id, user_id));
CREATE TABLE board_local_data_keys (board_id text NOT NULL, user_id text NOT NULL, organization_id text NOT NULL, purpose text NOT NULL CHECK ((purpose IN ('outbox', 'table-views'))), draft_scope text, key_id text NOT NULL UNIQUE CHECK ((length(key_id) = 36)), data_key text NOT NULL CHECK ((length(data_key) = 43)), PRIMARY KEY (board_id, user_id, organization_id, purpose), CHECK (((((purpose = 'outbox')))::integer::bigint = (((draft_scope IS NOT NULL)))::integer::bigint)));
CREATE TABLE board_operation_rejections (draft_scope text NOT NULL, kind text NOT NULL CHECK ((kind IN ('op', 'batch'))), entry_id text NOT NULL, code text NOT NULL, PRIMARY KEY (draft_scope, kind, entry_id));
CREATE TABLE board_favorites (board_id text NOT NULL, user_id text NOT NULL, PRIMARY KEY (board_id, user_id));
CREATE TABLE board_objects (board_id text NOT NULL, id text NOT NULL, payload text NOT NULL, created_revision bigint NOT NULL, deleted bigint NOT NULL DEFAULT 0, PRIMARY KEY (board_id, id));
CREATE TABLE board_text_backgrounds (board_id text NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, applied_revision bigint NOT NULL CHECK (((applied_revision >= 0) AND (applied_revision >= generation))), color text NOT NULL CHECK ((((length(color) = 7) AND (cv_substr(color, 1, 1) = '#')) AND (NOT cv_glob('*[^0-9a-f]*', cv_substr(color, 2))))), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_operations (board_id text NOT NULL, revision bigint NOT NULL, user_id text NOT NULL, operation_id text NOT NULL, payload text NOT NULL, created_at text NOT NULL, PRIMARY KEY (board_id, revision), UNIQUE (board_id, user_id, operation_id));
CREATE TABLE comments (id text PRIMARY KEY, board_id text NOT NULL, object_id text, parent_id text, user_id text NOT NULL, body text NOT NULL, resolved bigint NOT NULL DEFAULT 0, created_at text NOT NULL);
CREATE TABLE workshop_timers (board_id text PRIMARY KEY, ends_at bigint, duration_seconds bigint NOT NULL CHECK ((duration_seconds BETWEEN 1 AND 7200)));
CREATE TABLE workshop_timer_phases (board_id text PRIMARY KEY, token text NOT NULL, remaining_ms bigint CHECK ((remaining_ms BETWEEN 1 AND 7200000)));
CREATE TABLE workshop_polls (ordinal bigint DEFAULT cv_next_id('workshop_polls', 'ordinal', false) PRIMARY KEY, id text NOT NULL UNIQUE, board_id text NOT NULL, title text NOT NULL, opened_at bigint NOT NULL, closed_at bigint);
CREATE TABLE workshop_options (poll_id text NOT NULL, id text NOT NULL, position bigint NOT NULL, label text NOT NULL, PRIMARY KEY (poll_id, id), UNIQUE (poll_id, position));
CREATE TABLE workshop_ballots (poll_id text NOT NULL, user_id text NOT NULL, option_id text NOT NULL, PRIMARY KEY (poll_id, user_id));
CREATE TABLE board_versions (ordinal bigint DEFAULT cv_next_id('board_versions', 'ordinal', false) PRIMARY KEY, id text NOT NULL UNIQUE, board_id text NOT NULL, created_by text NOT NULL, name text NOT NULL, revision bigint NOT NULL, created_at text NOT NULL, thumbnail_color text NOT NULL, object_count bigint NOT NULL CHECK ((object_count BETWEEN 0 AND 10000)), byte_count bigint NOT NULL CHECK ((byte_count BETWEEN 2 AND 16777216)), snapshot text NOT NULL);
CREATE TABLE board_version_presentations (version_id text PRIMARY KEY, presentation text NOT NULL CHECK (((octet_length(convert_to(presentation, 'UTF8')) <= 2097152) AND cv_json_valid(presentation))));
CREATE TABLE board_version_timeline_milestones (version_id text PRIMARY KEY, milestones text NOT NULL CHECK (((((octet_length(convert_to(milestones, 'UTF8')) BETWEEN 2 AND 32768) AND cv_json_valid(milestones)) AND (cv_json_type(milestones) = 'array')) AND (cv_json_array_length(milestones) <= 50))));
CREATE TABLE board_version_table_fields (version_id text PRIMARY KEY, layouts text NOT NULL CHECK (((((octet_length(convert_to(layouts, 'UTF8')) <= 8388608) AND cv_json_valid(layouts)) AND (cv_json_type(layouts) = 'array')) AND (cv_json_array_length(layouts) BETWEEN 1 AND 10000))));
CREATE TABLE board_version_table_text_formats (version_id text PRIMARY KEY, formats text NOT NULL CHECK (((cv_json_valid(formats) AND (cv_json_type(formats) = 'array')) AND (cv_json_array_length(formats) BETWEEN 1 AND 10000))), byte_count bigint NOT NULL CHECK (((byte_count BETWEEN 2 AND 16777216) AND (byte_count = octet_length(formats)))));
CREATE TABLE board_version_restores (board_id text PRIMARY KEY, version_id text NOT NULL);
CREATE TABLE board_auto_versions (ordinal bigint DEFAULT cv_next_id('board_auto_versions', 'ordinal', false) PRIMARY KEY, id text NOT NULL UNIQUE, board_id text NOT NULL, name text NOT NULL, revision bigint NOT NULL, created_at text NOT NULL, thumbnail_color text NOT NULL, object_count bigint NOT NULL CHECK ((object_count BETWEEN 0 AND 10000)), byte_count bigint NOT NULL CHECK ((byte_count BETWEEN 2 AND 16777216)), snapshot text NOT NULL);
CREATE TABLE board_auto_version_table_fields (version_id text PRIMARY KEY, layouts text NOT NULL CHECK (((cv_json_valid(layouts) AND (cv_json_type(layouts) = 'array')) AND (cv_json_array_length(layouts) BETWEEN 1 AND 10000))), byte_count bigint NOT NULL CHECK (((byte_count BETWEEN 2 AND 8388608) AND (byte_count = octet_length(convert_to(layouts, 'UTF8'))))));
CREATE TABLE board_auto_version_rich_text (version_id text PRIMARY KEY, formats text NOT NULL CHECK (((cv_json_valid(formats) AND (cv_json_type(formats) = 'array')) AND (cv_json_array_length(formats) BETWEEN 1 AND 10000))), byte_count bigint NOT NULL CHECK (((byte_count BETWEEN 2 AND 16777216) AND (byte_count = octet_length(formats)))));
CREATE TABLE board_auto_version_table_text_formats (version_id text PRIMARY KEY, formats text NOT NULL CHECK (((cv_json_valid(formats) AND (cv_json_type(formats) = 'array')) AND (cv_json_array_length(formats) BETWEEN 1 AND 10000))), byte_count bigint NOT NULL CHECK (((byte_count BETWEEN 2 AND 16777216) AND (byte_count = octet_length(formats)))));
CREATE TABLE board_auto_version_restores (board_id text PRIMARY KEY, source_board_id text NOT NULL, source_version_id text NOT NULL, source_revision bigint NOT NULL, source_created_at text NOT NULL);
CREATE TABLE board_version_jobs (board_id text PRIMARY KEY, due_at bigint NOT NULL, retry_at bigint NOT NULL DEFAULT 0);
CREATE TABLE board_version_job_leases (board_id text PRIMARY KEY, token text NOT NULL);
CREATE TABLE board_version_replays (ordinal bigint DEFAULT cv_next_id('board_version_replays', 'ordinal', false) PRIMARY KEY, id text NOT NULL UNIQUE, board_id text NOT NULL, version_id text NOT NULL, created_at text NOT NULL, frame_count bigint NOT NULL CHECK ((frame_count BETWEEN 1 AND 10000)), UNIQUE (board_id, version_id));
CREATE TABLE private_workshop_rounds (id text PRIMARY KEY, board_id text NOT NULL UNIQUE, initiator_id text NOT NULL, anonymous bigint NOT NULL CHECK ((anonymous IN (0, 1))), allow_others_to_close bigint NOT NULL CHECK ((allow_others_to_close IN (0, 1))), allow_self_reveal bigint NOT NULL CHECK ((allow_self_reveal IN (0, 1))), started_at text NOT NULL);
CREATE TABLE private_workshop_notes (ordinal bigint DEFAULT cv_next_id('private_workshop_notes', 'ordinal', false) PRIMARY KEY, round_id text NOT NULL, user_id text NOT NULL, id text NOT NULL, status text NOT NULL CHECK ((status IN ('pending', 'published', 'discarded'))), text text, x double precision, y double precision, UNIQUE (round_id, user_id, id), CHECK ((((((((status = 'pending') AND (text IS NOT NULL)) AND (x IS NOT NULL)) AND (y IS NOT NULL))) OR (((((status = 'published') AND (text IS NULL)) AND (x IS NOT NULL)) AND (y IS NOT NULL)))) OR (((((status = 'discarded') AND (text IS NULL)) AND (x IS NULL)) AND (y IS NULL))))));
CREATE TABLE private_workshop_anonymous_operations (board_id text NOT NULL, revision bigint NOT NULL, PRIMARY KEY (board_id, revision));
CREATE TABLE board_anonymous_note_attributions (board_id text NOT NULL, object_id text NOT NULL, PRIMARY KEY (board_id, object_id));
CREATE TABLE board_note_attribution_migrations (name text PRIMARY KEY);
CREATE TABLE notifications (ordinal bigint DEFAULT cv_next_id('notifications', 'ordinal', true) PRIMARY KEY, id text NOT NULL UNIQUE, recipient_id text NOT NULL, board_id text NOT NULL, comment_id text NOT NULL, kind text NOT NULL CHECK ((kind IN ('mention', 'board-mention', 'thread-reply', 'board-comment'))), read bigint NOT NULL DEFAULT 0 CHECK ((read IN (0, 1))), UNIQUE (recipient_id, comment_id));
CREATE OR REPLACE TRIGGER cv_counted AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION cv_counted('ordinal');
CREATE TABLE notification_board_mention_limits (board_id text NOT NULL, user_id text NOT NULL, last_at bigint NOT NULL, PRIMARY KEY (board_id, user_id));
CREATE TABLE notification_direct_mention_limits (author_id text NOT NULL, recipient_id text NOT NULL, reset_at bigint NOT NULL, deliveries bigint NOT NULL, PRIMARY KEY (author_id, recipient_id));
CREATE TABLE card_assignment_notifications (ordinal bigint DEFAULT cv_next_id('card_assignment_notifications', 'ordinal', true) PRIMARY KEY, id text NOT NULL UNIQUE, comment_anchor bigint NOT NULL, recipient_id text NOT NULL, board_id text NOT NULL, object_id text NOT NULL, object_generation bigint NOT NULL, board_revision bigint NOT NULL, author_id text NOT NULL, created_at text NOT NULL, read bigint NOT NULL DEFAULT 0 CHECK ((read IN (0, 1))), UNIQUE (board_id, board_revision));
CREATE OR REPLACE TRIGGER cv_counted AFTER INSERT ON card_assignment_notifications FOR EACH ROW EXECUTE FUNCTION cv_counted('ordinal');
CREATE TABLE card_assignment_notification_opt_outs (user_id text PRIMARY KEY);
CREATE TABLE board_access_requests (board_id text NOT NULL, requester_id text NOT NULL, id text NOT NULL UNIQUE, requested_role text NOT NULL CHECK ((requested_role IN ('viewer', 'commenter', 'editor'))), created_at bigint NOT NULL, expires_at bigint NOT NULL, state text NOT NULL CHECK ((state IN ('pending', 'decided'))), PRIMARY KEY (board_id, requester_id));
CREATE TABLE board_access_request_limits (user_id text NOT NULL PRIMARY KEY, reset_at bigint NOT NULL, submissions bigint NOT NULL);
CREATE TABLE organizations (id text PRIMARY KEY, name text NOT NULL);
CREATE TABLE organization_members (organization_id text NOT NULL, user_id text NOT NULL, role text NOT NULL CHECK ((role IN ('owner', 'member'))), PRIMARY KEY (organization_id, user_id));
CREATE TABLE organization_invites (token_hash text PRIMARY KEY, organization_id text NOT NULL, expires_at bigint NOT NULL);
CREATE TABLE private_spaces (id text PRIMARY KEY, organization_id text NOT NULL, name text NOT NULL, UNIQUE (organization_id, id));
CREATE TABLE private_space_members (organization_id text NOT NULL, space_id text NOT NULL, user_id text NOT NULL, role text NOT NULL CHECK ((role IN ('editor', 'commenter', 'viewer'))), PRIMARY KEY (space_id, user_id));
CREATE TABLE organization_boards (board_id text PRIMARY KEY, organization_id text NOT NULL, space_id text, UNIQUE (organization_id, board_id));
CREATE TABLE organization_board_grants (organization_id text NOT NULL, board_id text NOT NULL, user_id text NOT NULL, role text NOT NULL CHECK ((role IN ('editor', 'commenter', 'viewer'))), PRIMARY KEY (board_id, user_id));
CREATE TABLE comment_follows (board_id text NOT NULL, root_id text NOT NULL, user_id text NOT NULL, PRIMARY KEY (board_id, root_id, user_id));
CREATE TABLE comment_follow_all (board_id text NOT NULL, user_id text NOT NULL, PRIMARY KEY (board_id, user_id));
CREATE TABLE comment_follow_mutes (board_id text NOT NULL, root_id text NOT NULL, user_id text NOT NULL, PRIMARY KEY (board_id, root_id, user_id));
CREATE TABLE organization_audit (ordinal bigint DEFAULT cv_next_id('organization_audit', 'ordinal', true) PRIMARY KEY, id text NOT NULL UNIQUE, organization_id text NOT NULL, type text NOT NULL, actor_id text NOT NULL, subject_id text, board_id text, space_id text, previous_role text, role text, created_at text NOT NULL);
CREATE OR REPLACE TRIGGER cv_counted AFTER INSERT ON organization_audit FOR EACH ROW EXECUTE FUNCTION cv_counted('ordinal');
CREATE TABLE organization_classification_audit (event_id text PRIMARY KEY, details text NOT NULL CHECK (cv_json_valid(details)));
CREATE TABLE organization_board_move_audit (event_id text PRIMARY KEY, previous_space_id text NOT NULL);
CREATE TABLE organization_discovery (organization_id text PRIMARY KEY, version bigint NOT NULL CHECK ((version >= 1)), rules text NOT NULL CHECK ((cv_json_valid(rules) AND (cv_json_type(rules) = 'array'))));
CREATE TABLE organization_classifications (organization_id text PRIMARY KEY, version bigint NOT NULL CHECK ((version >= 0)), published_version bigint NOT NULL CHECK (((published_version >= 0) AND (published_version <= version))), published text CHECK (((published IS NULL) OR cv_json_valid(published))), draft text CHECK (((draft IS NULL) OR cv_json_valid(draft))));
CREATE TABLE board_classifications (board_id text PRIMARY KEY, organization_id text NOT NULL, version bigint NOT NULL CHECK ((version >= 0)), label_id text CHECK (((length(label_id) BETWEEN 1 AND 64) AND (NOT cv_glob('*[^a-z0-9_-]*', label_id)))));
CREATE TABLE board_automatic_classifications (board_id text PRIMARY KEY, organization_id text NOT NULL, base_label_id text CHECK (((length(base_label_id) BETWEEN 1 AND 64) AND (NOT cv_glob('*[^a-z0-9_-]*', base_label_id)))));
CREATE TABLE board_classification_manual_overrides (board_id text PRIMARY KEY, organization_id text NOT NULL, basis text NOT NULL CHECK ((length(basis) BETWEEN 1 AND 120)));
CREATE TABLE space_classification_defaults (space_id text PRIMARY KEY, organization_id text NOT NULL, version bigint NOT NULL CHECK ((version >= 1)), label_id text CHECK (((length(label_id) BETWEEN 1 AND 64) AND (NOT cv_glob('*[^a-z0-9_-]*', label_id)))));
CREATE TABLE organization_discovery_schedule (organization_id text PRIMARY KEY, version bigint NOT NULL CHECK ((version > 0)), enabled bigint NOT NULL CHECK ((enabled IN (0, 1))));
CREATE TABLE board_discovery_jobs (board_id text PRIMARY KEY, organization_id text NOT NULL, available_at bigint NOT NULL CHECK ((available_at >= 0)), lease_token text, lease_until bigint, failures bigint NOT NULL DEFAULT 0 CHECK ((failures BETWEEN 0 AND 6)), checked_at bigint, board_revision bigint, catalog_version bigint, discovery_version bigint, classification_version bigint, result text CHECK (((result IS NULL) OR ((((octet_length(convert_to(result, 'UTF8')) <= 1024) AND cv_json_valid(result)) AND (cv_json_type(result) = 'object'))))), CHECK (((((lease_token IS NULL) AND (lease_until IS NULL))) OR ((((lease_token IS NOT NULL) AND (lease_until IS NOT NULL)) AND (lease_until = available_at))))), CHECK (((((((((result IS NULL) AND (checked_at IS NULL)) AND (board_revision IS NULL)) AND (catalog_version IS NULL)) AND (discovery_version IS NULL)) AND (classification_version IS NULL))) OR (((((((result IS NOT NULL) AND (checked_at IS NOT NULL)) AND (board_revision IS NOT NULL)) AND (catalog_version IS NOT NULL)) AND (discovery_version IS NOT NULL)) AND (classification_version IS NOT NULL))))));
CREATE TABLE organization_classification_automation (organization_id text PRIMARY KEY, version bigint NOT NULL CHECK ((version >= 1)), published_version bigint NOT NULL CHECK ((published_version BETWEEN 0 AND version)), enabled bigint NOT NULL CHECK ((enabled IN (0, 1))), draft_enabled bigint CHECK (((draft_enabled IS NULL) OR (((draft_enabled IN (0, 1)) AND (draft_enabled <> enabled))))));
CREATE TABLE scim_directories (id text PRIMARY KEY, organization_id text NOT NULL, oidc_issuer text);
CREATE TABLE scim_directory_users (user_id text PRIMARY KEY, directory_id text NOT NULL, external_id text, active bigint NOT NULL CHECK ((active IN (0, 1))), created_at text NOT NULL, last_modified text NOT NULL, UNIQUE (directory_id, external_id), UNIQUE (directory_id, user_id));
CREATE TABLE scim_directory_audit (ordinal bigint DEFAULT cv_next_id('scim_directory_audit', 'ordinal', true) PRIMARY KEY, directory_id text NOT NULL, subject_user_id text NOT NULL, type text NOT NULL CHECK ((type IN ('scim.user.created', 'scim.user.suspended', 'scim.user.reactivated', 'scim.user.name_changed'))), created_at text NOT NULL);
CREATE OR REPLACE TRIGGER cv_counted AFTER INSERT ON scim_directory_audit FOR EACH ROW EXECUTE FUNCTION cv_counted('ordinal');
CREATE TABLE scim_groups (directory_id text NOT NULL, id text NOT NULL UNIQUE, display_name text NOT NULL, name_key text NOT NULL, external_id text, created_at text NOT NULL, last_modified text NOT NULL, PRIMARY KEY (directory_id, id), UNIQUE (directory_id, name_key), UNIQUE (directory_id, external_id));
CREATE TABLE scim_group_members (directory_id text NOT NULL, group_id text NOT NULL, user_id text NOT NULL, PRIMARY KEY (directory_id, group_id, user_id));
CREATE TABLE scim_group_audit (ordinal bigint DEFAULT cv_next_id('scim_group_audit', 'ordinal', true) PRIMARY KEY, directory_id text NOT NULL, group_id text NOT NULL, type text NOT NULL CHECK ((type IN ('scim.group.created', 'scim.group.updated', 'scim.group.deleted'))), created_at text NOT NULL);
CREATE OR REPLACE TRIGGER cv_counted AFTER INSERT ON scim_group_audit FOR EACH ROW EXECUTE FUNCTION cv_counted('ordinal');
CREATE TABLE board_group_grants (organization_id text NOT NULL, board_id text NOT NULL, directory_id text NOT NULL, group_id text NOT NULL, role text NOT NULL CHECK ((role IN ('editor', 'commenter', 'viewer'))), PRIMARY KEY (board_id, group_id));
CREATE TABLE space_group_grants (organization_id text NOT NULL, space_id text NOT NULL, directory_id text NOT NULL, group_id text NOT NULL, role text NOT NULL CHECK ((role IN ('editor', 'commenter', 'viewer'))), PRIMARY KEY (space_id, group_id));
CREATE TABLE board_space_moves (board_id text PRIMARY KEY, version bigint NOT NULL CHECK ((version > 0)), receipt text NOT NULL CHECK ((length(receipt) = 64)), expires_at bigint NOT NULL);
CREATE TABLE board_activity_materializations (board_id text NOT NULL, user_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL CHECK ((length(request_digest) = 64)), receipt text NOT NULL CHECK (cv_json_valid(receipt)), PRIMARY KEY (board_id, user_id, request_id));
CREATE TABLE board_version_embeds (id text PRIMARY KEY CHECK ((length(id) = 36)), board_id text NOT NULL, owner_id text NOT NULL, version_id text NOT NULL, parent_origin text NOT NULL CHECK ((length(parent_origin) BETWEEN 9 AND 256)), days bigint NOT NULL CHECK ((days IN (1, 7))), created_at bigint NOT NULL, expires_at bigint NOT NULL CHECK ((expires_at = (created_at + (days * 86400000)))), digest text CHECK (((length(digest) = 64) AND (NOT cv_glob('*[^0-9a-f]*', digest)))), retired_at bigint, reason text CHECK ((reason IN ('revoked', 'expired', 'board_changed', 'owner_access', 'organization', 'owner_suspended'))), CHECK ((((((retired_at IS NULL)))::integer::bigint = (((digest IS NOT NULL)))::integer::bigint) AND ((((retired_at IS NULL)))::integer::bigint = (((reason IS NULL)))::integer::bigint))));
CREATE TABLE board_version_embed_scopes (embed_id text PRIMARY KEY, frame_id text NOT NULL CHECK ((length(frame_id) BETWEEN 1 AND 128)));
CREATE TABLE board_live_embeds (id text PRIMARY KEY CHECK ((length(id) = 36)), board_id text NOT NULL, owner_id text NOT NULL, parent_origin text NOT NULL CHECK ((length(parent_origin) BETWEEN 9 AND 256)), days bigint NOT NULL CHECK ((days IN (1, 7))), created_at bigint NOT NULL, expires_at bigint NOT NULL CHECK ((expires_at = (created_at + (days * 86400000)))), digest text CHECK (((length(digest) = 64) AND (NOT cv_glob('*[^0-9a-f]*', digest)))), retired_at bigint, reason text CHECK ((reason IN ('revoked', 'expired', 'board_changed', 'owner_access', 'organization', 'owner_suspended'))), CHECK ((((((retired_at IS NULL)))::integer::bigint = (((digest IS NOT NULL)))::integer::bigint) AND ((((retired_at IS NULL)))::integer::bigint = (((reason IS NULL)))::integer::bigint))));
CREATE TABLE board_note_cluster_receipts (ordinal bigint DEFAULT cv_next_id('board_note_cluster_receipts', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, actor_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL CHECK ((length(request_digest) = 64)), state text NOT NULL CHECK (((octet_length(state) <= 65536) AND cv_json_valid(state))), UNIQUE (board_id, actor_id, request_id));
CREATE TABLE board_note_color_cluster_receipts (ordinal bigint DEFAULT cv_next_id('board_note_color_cluster_receipts', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, actor_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL CHECK ((length(request_digest) = 64)), state text NOT NULL CHECK (((octet_length(state) <= 65536) AND cv_json_valid(state))), UNIQUE (board_id, actor_id, request_id));
CREATE TABLE board_note_tag_cluster_receipts (ordinal bigint DEFAULT cv_next_id('board_note_tag_cluster_receipts', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, actor_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL CHECK ((length(request_digest) = 64)), state text NOT NULL CHECK (((octet_length(state) <= 65536) AND cv_json_valid(state))), UNIQUE (board_id, actor_id, request_id));
CREATE TABLE board_note_author_cluster_receipts (ordinal bigint DEFAULT cv_next_id('board_note_author_cluster_receipts', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, actor_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL CHECK ((length(request_digest) = 64)), state text NOT NULL CHECK (((octet_length(state) <= 65536) AND cv_json_valid(state))), UNIQUE (board_id, actor_id, request_id));
CREATE TABLE board_note_keyword_cluster_receipts (ordinal bigint DEFAULT cv_next_id('board_note_keyword_cluster_receipts', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, actor_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL CHECK ((length(request_digest) = 64)), state text NOT NULL CHECK (((octet_length(state) <= 65536) AND cv_json_valid(state))), UNIQUE (board_id, actor_id, request_id));
CREATE TABLE board_read_grants (id text PRIMARY KEY, board_id text NOT NULL, owner_id text NOT NULL, label text NOT NULL, digest text NOT NULL UNIQUE CHECK ((length(digest) = 64)), cursor_key text NOT NULL CHECK ((length(cursor_key) = 64)), policy_guard text NOT NULL, created_at bigint NOT NULL, expires_at bigint NOT NULL CHECK ((expires_at > created_at)), feed_start_revision bigint CHECK ((feed_start_revision >= 0)));
CREATE TABLE board_note_grants (id text PRIMARY KEY, board_id text NOT NULL, owner_id text NOT NULL, label text NOT NULL, digest text NOT NULL UNIQUE CHECK ((length(digest) = 64)), created_at bigint NOT NULL, expires_at bigint NOT NULL CHECK ((expires_at > created_at)));
CREATE TABLE board_note_grant_receipts (grant_id text NOT NULL, request_id text NOT NULL CHECK ((length(request_id) = 36)), request_digest text NOT NULL CHECK ((length(request_digest) = 64)), object_id text NOT NULL, revision bigint NOT NULL CHECK ((revision > 0)), PRIMARY KEY (grant_id, request_id));
CREATE TABLE board_note_grant_management (grant_id text PRIMARY KEY);
CREATE TABLE board_note_grant_changes (grant_id text NOT NULL, request_id text NOT NULL CHECK ((length(request_id) = 36)), request_digest text NOT NULL CHECK ((length(request_digest) = 64)), result text NOT NULL CHECK (cv_json_valid(result)), PRIMARY KEY (grant_id, request_id));
CREATE TABLE board_visitor_links (id text PRIMARY KEY, board_id text NOT NULL UNIQUE, owner_id text NOT NULL, token_hash text NOT NULL UNIQUE, created_at bigint NOT NULL, expires_at bigint NOT NULL CHECK ((expires_at > created_at)));
CREATE TABLE board_visitor_link_secrets (link_id text PRIMARY KEY, salt text NOT NULL CHECK (((length(salt) = 32) AND (NOT cv_glob('*[^0-9a-f]*', salt)))), digest text NOT NULL CHECK (((length(digest) = 64) AND (NOT cv_glob('*[^0-9a-f]*', digest)))));
CREATE TABLE board_visitor_contribution_links (link_id text PRIMARY KEY);
CREATE TABLE board_visitor_link_capacities (link_id text PRIMARY KEY, max_sessions bigint NOT NULL CHECK ((max_sessions = 120)));
CREATE TABLE board_visitor_sessions (token_hash text PRIMARY KEY, link_id text NOT NULL, expires_at bigint NOT NULL);
CREATE TABLE board_visitor_contribution_authors (session_hash text PRIMARY KEY, author_id text NOT NULL UNIQUE);
CREATE TABLE board_visitor_operations (board_id text NOT NULL, revision bigint NOT NULL, author_id text NOT NULL, operation_id text NOT NULL, request_digest text NOT NULL, object_id text NOT NULL, created_revision bigint NOT NULL, payload text NOT NULL, created_at text NOT NULL, PRIMARY KEY (board_id, revision), UNIQUE (board_id, author_id, operation_id));
CREATE TABLE board_visitor_note_history_v12 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history_v11 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history_v10 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history_v9 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history_v8 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history_v7 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history_v6 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history_v5 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history_v4 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history_v3 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history_v2 (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_note_history (board_id text NOT NULL, author_id text NOT NULL, original_revision bigint NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, before text, undo_revision bigint CHECK ((undo_revision > original_revision)), redo_revision bigint CHECK ((redo_revision > original_revision)), discarded bigint NOT NULL DEFAULT 0 CHECK ((discarded IN (0, 1))), PRIMARY KEY (board_id, author_id, original_revision));
CREATE TABLE board_visitor_comment_links (link_id text PRIMARY KEY);
CREATE TABLE board_visitor_comments (sequence bigint DEFAULT cv_next_id('board_visitor_comments', 'sequence', true) PRIMARY KEY, board_id text NOT NULL, id text NOT NULL, link_id text NOT NULL, author_name text NOT NULL, object_id text NOT NULL, created_revision bigint NOT NULL, body text NOT NULL CHECK ((length(body) <= 4000)), created_at bigint NOT NULL, UNIQUE (board_id, id));
CREATE OR REPLACE TRIGGER cv_counted AFTER INSERT ON board_visitor_comments FOR EACH ROW EXECUTE FUNCTION cv_counted('sequence');
CREATE TABLE board_visitor_comment_receipts (board_id text NOT NULL, author_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL, comment_id text NOT NULL, PRIMARY KEY (board_id, author_id, request_id), UNIQUE (board_id, comment_id));
CREATE TABLE organization_visitor_link_policies (organization_id text PRIMARY KEY, mode text NOT NULL CHECK ((mode IN ('closed', 'read', 'contribute'))), version bigint NOT NULL CHECK ((version BETWEEN 1 AND 9007199254740991)), allowed_label_ids text NOT NULL CHECK ((((cv_json_type(allowed_label_ids) = 'array') AND (cv_json_array_length(allowed_label_ids) <= 30)) AND (((mode = 'closed') OR (cv_json_array_length(allowed_label_ids) > 0))))));
CREATE TABLE board_visitor_link_organizations (link_id text PRIMARY KEY, organization_id text NOT NULL, stamp text NOT NULL CHECK ((cv_json_type(stamp) = 'object')));
CREATE TABLE board_note_last_editor_proofs (board_id text NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, through_revision bigint NOT NULL CHECK ((through_revision > 0)), editor_revision bigint CHECK (((editor_revision > 0) AND (editor_revision <= through_revision))), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_note_last_editor_badges (board_id text NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, PRIMARY KEY (board_id, object_id));
CREATE TABLE board_sticky_reactions (board_id text NOT NULL, object_id text NOT NULL, created_revision bigint NOT NULL, user_id text NOT NULL, kind text NOT NULL CHECK ((kind IN ('approve', 'love', 'laugh', 'surprise', 'think', 'celebrate'))), PRIMARY KEY (board_id, object_id, created_revision, user_id, kind));
CREATE TABLE board_facilitator_locks (board_id text NOT NULL, object_id text NOT NULL, created_revision bigint NOT NULL CHECK ((created_revision BETWEEN (-9007199254740991) AND 9007199254740991)), token text NOT NULL CHECK ((length(token) BETWEEN 1 AND 128)), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_workshop_tools (board_id text PRIMARY KEY, version bigint NOT NULL CHECK ((version > 0)), active bigint NOT NULL CHECK ((active IN (0, 1))), images bigint NOT NULL CHECK ((images IN (0, 1))), drawing bigint NOT NULL CHECK ((drawing IN (0, 1))), shapes bigint NOT NULL DEFAULT 1 CHECK ((shapes IN (0, 1))));
CREATE TABLE board_workshop_shape_copies (board_id text NOT NULL, user_id text NOT NULL, request_id text NOT NULL, draft_scope text NOT NULL, digest text NOT NULL, source_id text NOT NULL, source_generation bigint NOT NULL, object_id text NOT NULL, revision bigint NOT NULL, format_digest text, previous_id text, PRIMARY KEY (board_id, user_id, request_id), UNIQUE (board_id, user_id, previous_id));
CREATE TABLE board_workshop_shape_batches (board_id text NOT NULL, user_id text NOT NULL, request_id text NOT NULL, draft_scope text NOT NULL, digest text NOT NULL, first_revision bigint NOT NULL, object_count bigint NOT NULL, previous_id text, PRIMARY KEY (board_id, user_id, request_id), UNIQUE (board_id, user_id, previous_id));
CREATE TABLE comment_revisions (comment_id text PRIMARY KEY, version bigint NOT NULL CHECK ((version BETWEEN 1 AND 9007199254740991)), edited_at text, deleted_at text);
CREATE TABLE board_details (board_id text PRIMARY KEY, description text CHECK ((length(description) <= 2000)), status text CHECK ((status IN ('draft', 'in-review', 'approved', 'done', 'outdated'))), CHECK (((description IS NOT NULL) OR (status IS NOT NULL))));
CREATE TABLE library_search_state (id bigint DEFAULT cv_next_id('library_search_state', 'id', false) PRIMARY KEY CHECK ((id = 1)), version bigint NOT NULL);
CREATE TABLE library_search_documents (document_id bigint DEFAULT cv_next_id('library_search_documents', 'document_id', false) PRIMARY KEY, board_id text NOT NULL, kind text NOT NULL CHECK ((kind IN ('board', 'object', 'comment'))), source_id text NOT NULL, UNIQUE (board_id, kind, source_id));
CREATE TABLE library_search_object_generations (board_id text PRIMARY KEY, version bigint NOT NULL CHECK ((version > 0)));
CREATE TABLE library_search_fts (rowid bigint PRIMARY KEY, body text);
CREATE TABLE board_archive_dates (board_id text PRIMARY KEY, owner_id text NOT NULL, archived_at bigint NOT NULL CHECK ((archived_at >= 0)));
CREATE TABLE board_start_views (board_id text PRIMARY KEY, x double precision NOT NULL CHECK ((x BETWEEN (-100000000) AND 100000000)), y double precision NOT NULL CHECK ((y BETWEEN (-100000000) AND 100000000)), zoom double precision NOT NULL CHECK ((zoom BETWEEN 0.0001::double precision AND 4)));
CREATE TABLE board_appearance (board_id text PRIMARY KEY, background text NOT NULL CHECK ((background IN ('white', 'sand', 'mint', 'sky', 'lilac', 'rose', 'fog', 'slate', 'graphite', 'night'))));
CREATE TABLE board_canvas_bounds (board_id text PRIMARY KEY, version bigint NOT NULL CHECK ((version > 0)), width bigint, height bigint, CHECK (((((width IS NULL) AND (height IS NULL))) OR (((((width IS NOT NULL) AND (height IS NOT NULL)) AND (width BETWEEN 320 AND 60000)) AND (height BETWEEN 320 AND 60000))))));
CREATE TABLE board_covers (board_id text PRIMARY KEY, tag text NOT NULL CHECK (((length(tag) = 64) AND (NOT cv_glob('*[^0-9a-f]*', tag)))), bytes bytea NOT NULL CHECK ((octet_length(bytes) BETWEEN 4 AND 163840)));
CREATE TABLE board_sticky_unlock_requests (board_id text NOT NULL, actor_id text NOT NULL, request_id text NOT NULL, scope text NOT NULL, digest text NOT NULL, action text NOT NULL CHECK ((action IN ('apply', 'undo', 'redo'))), first_revision bigint NOT NULL, targets text NOT NULL CHECK (((((octet_length(convert_to(targets, 'UTF8')) <= 16384) AND cv_json_valid(targets)) AND (cv_json_type(targets) = 'array')) AND (cv_json_array_length(targets) BETWEEN 1 AND 32))), PRIMARY KEY (board_id, actor_id, request_id));
CREATE TABLE board_timeline_milestones (board_id text PRIMARY KEY, version bigint NOT NULL CHECK ((version > 0)), milestones text NOT NULL CHECK (((cv_json_valid(milestones) AND (cv_json_type(milestones) = 'array')) AND (cv_json_array_length(milestones) <= 50))));
CREATE TABLE board_batch_import_stages (id text PRIMARY KEY, user_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL, space_id text, expires_at bigint NOT NULL, retiring bigint NOT NULL DEFAULT 0 CHECK ((retiring IN (0, 1))), UNIQUE (user_id, request_id));
CREATE TABLE board_batch_import_stage_boards (stage_id text NOT NULL, ordinal bigint NOT NULL CHECK (((ordinal >= 0) AND (ordinal < 8))), board_id text NOT NULL UNIQUE, object_count bigint NOT NULL CHECK (((object_count > 0) AND (object_count <= 10000))), written bigint NOT NULL DEFAULT 0 CHECK (((written >= 0) AND (written <= object_count))), PRIMARY KEY (stage_id, ordinal));
CREATE TABLE board_table_fields (board_id text NOT NULL, object_id text NOT NULL, created_revision bigint NOT NULL, text_digest text NOT NULL CHECK ((length(text_digest) = 64)), fields text NOT NULL CHECK (((cv_json_valid(fields) AND (cv_json_type(fields) = 'array')) AND (cv_json_array_length(fields) BETWEEN 1 AND 10))), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_table_formula_layouts (board_id text NOT NULL, object_id text NOT NULL, layout_digest text NOT NULL CHECK ((length(layout_digest) = 64)), definitions text NOT NULL CHECK ((((octet_length(convert_to(definitions, 'UTF8')) <= 65536) AND cv_json_valid(definitions)) AND (cv_json_type(definitions) = 'array'))), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_table_row_layouts (board_id text NOT NULL, object_id text NOT NULL, active bigint NOT NULL CHECK ((active IN (0, 1))), layout text NOT NULL CHECK ((((octet_length(convert_to(layout, 'UTF8')) <= 22000) AND cv_json_valid(layout)) AND (cv_json_type(layout) = 'object'))), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_table_shared_views (board_id text NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, organization_id text, tag text NOT NULL CHECK ((length(tag) = 36)), payload text CHECK ((((octet_length(convert_to(payload, 'UTF8')) <= 8192) AND cv_json_valid(payload)) AND (cv_json_type(payload) = 'object'))), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_card_assignees (board_id text NOT NULL, object_id text NOT NULL, assignee_id text NOT NULL, PRIMARY KEY (board_id, object_id));
CREATE TABLE board_object_preimages (ordinal bigint DEFAULT cv_next_id('board_object_preimages', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, object_id text NOT NULL, delete_revision bigint NOT NULL, expires_at bigint NOT NULL, byte_count bigint NOT NULL CHECK ((byte_count BETWEEN 2 AND 8388608)), payload text NOT NULL, UNIQUE (board_id, object_id), UNIQUE (board_id, delete_revision));
CREATE TABLE board_object_recovery_totals (id bigint DEFAULT cv_next_id('board_object_recovery_totals', 'id', false) PRIMARY KEY CHECK ((id = 1)), item_count bigint NOT NULL CHECK ((item_count >= 0)), bytes bigint NOT NULL CHECK ((bytes >= 0)));
CREATE TABLE board_document_suggestions (board_id text NOT NULL, object_id text NOT NULL, id text NOT NULL, generation bigint NOT NULL, author_id text NOT NULL, author_scope text NOT NULL, proposal_hash text NOT NULL, created_at bigint NOT NULL, block_id text, block_kind text, before_text text, after_text text, status text NOT NULL CHECK ((status IN ('pending', 'accepted', 'rejected', 'withdrawn', 'stale'))), decision_hash text, revision bigint, PRIMARY KEY (board_id, object_id, id), CHECK (((((block_id IS NULL)))::integer::bigint = (((block_kind IS NULL)))::integer::bigint)), CHECK (((((status = 'pending')))::integer::bigint = ((((before_text IS NOT NULL) AND (after_text IS NOT NULL))))::integer::bigint)), CHECK (((status = 'pending') OR ((((before_text IS NULL) AND (after_text IS NULL)) AND (block_id IS NULL))))), CHECK (((status IN ('pending', 'stale')) OR (decision_hash IS NOT NULL))), CHECK (((((status = 'accepted')))::integer::bigint = (((revision IS NOT NULL)))::integer::bigint)));
CREATE TABLE board_presenter_notes (board_id text NOT NULL, user_id text NOT NULL, frame_id text NOT NULL, version text NOT NULL CHECK ((length(version) = 36)), text text CHECK (((text IS NULL) OR (octet_length(convert_to(text, 'UTF8')) <= 6000))), PRIMARY KEY (board_id, user_id, frame_id));
CREATE TABLE board_presenter_note_cuts (board_id text NOT NULL, frame_id text NOT NULL, delete_revision bigint NOT NULL, user_id text NOT NULL, expires_at bigint NOT NULL, version text NOT NULL CHECK ((length(version) = 36)), text text CHECK (((text IS NULL) OR (octet_length(convert_to(text, 'UTF8')) <= 6000))), PRIMARY KEY (board_id, frame_id, delete_revision, user_id));
CREATE TABLE board_presentation_sequences (board_id text PRIMARY KEY, frames text NOT NULL CHECK (((octet_length(convert_to(frames, 'UTF8')) <= 2097152) AND cv_json_valid(frames))));
CREATE TABLE board_presentation_outlines (board_id text PRIMARY KEY, steps text NOT NULL CHECK (((((octet_length(convert_to(steps, 'UTF8')) <= 2097152) AND cv_json_valid(steps)) AND (cv_json_type(steps) = 'array')) AND (cv_json_array_length(steps) <= 10000))));
CREATE TABLE board_presentation_outline_paragraph_writes (board_id text PRIMARY KEY);
CREATE TABLE board_presentation_outline_frame_fence (id bigint DEFAULT cv_next_id('board_presentation_outline_frame_fence', 'id', false) PRIMARY KEY CHECK ((id = 0)));
CREATE TABLE board_presentation_outline_frame_writes (board_id text PRIMARY KEY, transaction_only bigint NOT NULL DEFAULT 1 CHECK ((transaction_only = 1)));
CREATE TABLE board_outline_instructions (board_id text NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, version text NOT NULL CHECK ((length(version) = 36)), text text CHECK (((text IS NULL) OR (octet_length(convert_to(text, 'UTF8')) <= 6000))), PRIMARY KEY (board_id, object_id, generation));
CREATE TABLE board_outline_titles (board_id text NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, version text NOT NULL CHECK ((length(version) = 36)), text text CHECK (((text IS NULL) OR (octet_length(convert_to(text, 'UTF8')) <= 480))), PRIMARY KEY (board_id, object_id, generation));
CREATE TABLE board_room_chat_positions (board_id text NOT NULL PRIMARY KEY, cursor bigint NOT NULL CHECK ((cursor BETWEEN 1 AND 9007199254740991)));
CREATE TABLE board_room_chat_messages (board_id text NOT NULL, cursor bigint NOT NULL CHECK ((cursor BETWEEN 1 AND 9007199254740991)), id text NOT NULL CHECK ((length(id) = 36)), user_id text NOT NULL, author_name text, text text CHECK (((text IS NULL) OR (octet_length(convert_to(text, 'UTF8')) <= 3000))), sent_at bigint NOT NULL, PRIMARY KEY (board_id, cursor), UNIQUE (board_id, user_id, id), CHECK (((((text IS NULL)))::integer::bigint = (((author_name IS NULL)))::integer::bigint)));
CREATE TABLE board_card_recovery_origins (board_id text NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, origin bigint NOT NULL CHECK ((origin < generation)), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_frame_stages (board_id text NOT NULL, frame_id text NOT NULL, frame_revision bigint NOT NULL, version text NOT NULL CHECK ((length(version) = 36)), notes text NOT NULL CHECK ((octet_length(convert_to(notes, 'UTF8')) <= 114688)), note_count bigint NOT NULL CHECK ((note_count BETWEEN 0 AND 16)), PRIMARY KEY (board_id, frame_id), CHECK (((cv_json_valid(notes) AND (cv_json_type(notes) = 'array')) AND (cv_json_array_length(notes) = note_count))));
CREATE TABLE board_frame_stage_reveals (ordinal bigint DEFAULT cv_next_id('board_frame_stage_reveals', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, user_id text NOT NULL, operation_id text NOT NULL CHECK ((length(operation_id) = 36)), frame_id text NOT NULL, frame_revision bigint NOT NULL, stage_version text NOT NULL CHECK ((length(stage_version) = 36)), first_revision bigint NOT NULL CHECK ((first_revision > 0)), last_revision bigint NOT NULL, published_count bigint NOT NULL CHECK ((published_count BETWEEN 1 AND 16)), UNIQUE (board_id, user_id, operation_id), CHECK ((last_revision = ((first_revision + published_count) - 1))));
CREATE TABLE board_activities (ordinal bigint DEFAULT cv_next_id('board_activities', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, id text NOT NULL CHECK ((length(id) = 36)), kind text NOT NULL CHECK ((kind IN ('scale', 'text', 'words', 'rank', 'matrix', 'quiz', 'poll'))), prompt text NOT NULL, settings text NOT NULL CHECK ((cv_json_valid(settings) AND (cv_json_type(settings) = 'object'))), opened_at bigint NOT NULL, closed_at bigint, results text CHECK (((results IS NULL) OR ((cv_json_valid(results) AND (cv_json_type(results) = 'object'))))), correct_option bigint, quiz_started_by text, UNIQUE (board_id, id), CHECK (((((closed_at IS NULL)))::integer::bigint = (((results IS NULL)))::integer::bigint)), CHECK ((CASE WHEN (kind = 'quiz') THEN ((((((correct_option IS NOT NULL) AND (cv_json_type(settings, '$.correctOption') IS NULL)) AND (cv_json_type(settings, '$.options') IS NOT DISTINCT FROM 'array')) AND (cv_json_array_length(settings, '$.options') BETWEEN 2 AND 8)) AND (correct_option BETWEEN 1 AND cv_json_array_length(settings, '$.options'))) AND (((results IS NULL) OR ((((cv_json_type(results, '$.correctOption') IS NOT DISTINCT FROM 'integer') AND (cv_json_comparable(results, '$.correctOption') = correct_option)) AND (cv_json_type(results, '$.correctCount') IS NOT DISTINCT FROM 'integer')))))) ELSE (correct_option IS NULL) END)), CHECK ((((kind <> 'matrix') OR (results IS NULL)) OR (cv_json_type(results, '$.matrix') IS NOT DISTINCT FROM 'array'))), CHECK (((kind <> 'poll') OR ((((((cv_json_type(settings, '$.options') IS NOT DISTINCT FROM 'array') AND (cv_json_array_length(settings, '$.options') BETWEEN 2 AND 20)) AND (cv_json_type(settings, '$.maxSelections') IS NOT DISTINCT FROM 'integer')) AND (cv_json_comparable(settings, '$.maxSelections') BETWEEN 1 AND cv_json_array_length(settings, '$.options'))) AND (((results IS NULL) OR (((((((cv_json_type(results, '$.responseCount') IS NOT DISTINCT FROM 'integer') AND (cv_json_comparable(results, '$.responseCount') >= 0)) AND (cv_json_type(results, '$.selectionCount') IS NOT DISTINCT FROM 'integer')) AND (cv_json_comparable(results, '$.selectionCount') BETWEEN cv_json_comparable(results, '$.responseCount') AND (cv_operand(cv_json_text(results, '$.responseCount')) * cv_operand(cv_json_text(settings, '$.maxSelections'))))) AND (cv_json_type(results, '$.entries') IS NOT DISTINCT FROM 'array')) AND (cv_json_array_length(results, '$.entries') = cv_json_array_length(settings, '$.options')))))))))), CHECK (((((kind = 'quiz')))::integer::bigint = (((quiz_started_by IS NOT NULL)))::integer::bigint)));
CREATE TABLE board_activity_responses (ordinal bigint DEFAULT cv_next_id('board_activity_responses', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, activity_id text NOT NULL, user_id text NOT NULL, version bigint NOT NULL CHECK ((version > 0)), value text NOT NULL CHECK (cv_json_valid(value)), UNIQUE (board_id, activity_id, user_id));
CREATE TABLE discarded_board_activities (board_id text NOT NULL, id text NOT NULL CHECK ((length(id) = 36)), opening_hash text NOT NULL CHECK ((length(opening_hash) = 64)), quiz_started_by text, PRIMARY KEY (board_id, id));
CREATE TABLE board_attachment_blobs (id text PRIMARY KEY, byte_length bigint NOT NULL CHECK ((byte_length BETWEEN 1 AND 8388608)), bytes bytea NOT NULL CHECK ((octet_length(bytes) = byte_length)));
CREATE TABLE board_attachments (board_id text NOT NULL, id text NOT NULL CHECK ((length(id) = 36)), uploader_id text NOT NULL, name text NOT NULL, media_type text NOT NULL, byte_length bigint NOT NULL CHECK ((byte_length BETWEEN 1 AND 8388608)), digest text NOT NULL CHECK ((length(digest) = 64)), blob_id text, version bigint NOT NULL DEFAULT 1 CHECK ((version > 0)), created_at bigint NOT NULL, deleted_at bigint, undo_until bigint, PRIMARY KEY (board_id, id), CHECK (((((deleted_at IS NULL)))::integer::bigint = (((undo_until IS NULL)))::integer::bigint)), CHECK (((deleted_at IS NOT NULL) OR (blob_id IS NOT NULL))), CHECK (((undo_until IS NULL) OR (undo_until >= deleted_at))));
CREATE TABLE board_attachment_page_receipts (board_id text NOT NULL, request_id text NOT NULL CHECK ((length(request_id) = 36)), actor_id text NOT NULL, request_digest text NOT NULL CHECK (((length(request_digest) = 64) AND (NOT cv_glob('*[^0-9a-f]*', request_digest)))), first_revision bigint NOT NULL CHECK ((first_revision > 0)), last_revision bigint NOT NULL CHECK ((last_revision >= first_revision)), PRIMARY KEY (board_id, request_id));
CREATE TABLE board_attachment_transcripts (board_id text NOT NULL, attachment_id text NOT NULL, version text NOT NULL CHECK ((length(version) = 36)), previous_version text CHECK (((previous_version IS NULL) OR (length(previous_version) = 36))), writer_id text NOT NULL, cues text CHECK (((cues IS NULL) OR (((octet_length(convert_to(cues, 'UTF8')) <= 196608) AND cv_json_valid(cues))))), PRIMARY KEY (board_id, attachment_id));
CREATE TABLE board_retention_holds (board_id text PRIMARY KEY, organization_id text NOT NULL, held_at bigint CHECK ((held_at >= 0)), version bigint NOT NULL CHECK ((version >= 1)));
CREATE TABLE board_synced_copies (board_id text NOT NULL, id text NOT NULL, revision bigint NOT NULL CHECK ((revision > 0)), source_board_id text NOT NULL, source_object_id text NOT NULL, source_generation bigint NOT NULL, organization_id text, personal_owner_id text, actor_id text NOT NULL, digest text NOT NULL CHECK (((length(digest) = 64) AND (NOT cv_glob('*[^0-9a-f]*', digest)))), PRIMARY KEY (board_id, id), CHECK (((board_id <> source_board_id) OR (id <> source_object_id))), CHECK (((((organization_id IS NOT NULL)))::integer::bigint <> (((personal_owner_id IS NOT NULL)))::integer::bigint)));
CREATE TABLE board_synced_table_edit_receipts (actor_id text NOT NULL, request_id text NOT NULL, board_id text NOT NULL, copy_id text NOT NULL, digest text NOT NULL CHECK (((length(digest) = 64) AND (NOT cv_glob('*[^0-9a-f]*', digest)))), revision bigint NOT NULL CHECK ((revision > 0)), PRIMARY KEY (actor_id, request_id));
CREATE TABLE board_synced_copy_source_versions (board_id text NOT NULL, id text NOT NULL, generation bigint NOT NULL, revision bigint NOT NULL CHECK ((revision > 0)), PRIMARY KEY (board_id, id, generation));
CREATE TABLE board_synced_copy_migrations (name text PRIMARY KEY);
CREATE TABLE board_synced_table_presentations (board_id text NOT NULL, copy_id text NOT NULL, copy_generation bigint NOT NULL, source_board_id text NOT NULL, source_object_id text NOT NULL, source_generation bigint NOT NULL, organization_id text, personal_owner_id text, tag text NOT NULL CHECK ((length(tag) = 36)), payload text CHECK ((((octet_length(convert_to(payload, 'UTF8')) <= 512) AND cv_json_valid(payload)) AND (cv_json_type(payload) = 'object'))), PRIMARY KEY (board_id, copy_id), CHECK (((((organization_id IS NOT NULL)))::integer::bigint <> (((personal_owner_id IS NOT NULL)))::integer::bigint)));
CREATE TABLE board_activity_guest_responses (ordinal bigint DEFAULT cv_next_id('board_activity_guest_responses', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, activity_id text NOT NULL, participant_id text NOT NULL CHECK ((length(participant_id) = 36)), version bigint NOT NULL CHECK ((version > 0)), value text NOT NULL CHECK (cv_json_valid(value)), UNIQUE (board_id, activity_id, participant_id));
CREATE TABLE board_activity_audiences (id text PRIMARY KEY, board_id text NOT NULL UNIQUE, activity_id text NOT NULL, owner_id text NOT NULL, code_hash text NOT NULL UNIQUE CHECK (((length(code_hash) = 64) AND (NOT cv_glob('*[^0-9a-f]*', code_hash)))), created_at bigint NOT NULL, expires_at bigint NOT NULL CHECK ((expires_at > created_at)));
CREATE TABLE board_activity_audience_sessions (token_hash text PRIMARY KEY CHECK (((length(token_hash) = 64) AND (NOT cv_glob('*[^0-9a-f]*', token_hash)))), audience_id text NOT NULL, scope text NOT NULL UNIQUE, participant_id text NOT NULL UNIQUE);
CREATE TABLE board_connector_step_receipts (ordinal bigint DEFAULT cv_next_id('board_connector_step_receipts', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, actor_id text NOT NULL, request_id text NOT NULL, request_digest text NOT NULL CHECK ((length(request_digest) = 64)), state text NOT NULL CHECK (((octet_length(state) <= 8192) AND cv_json_valid(state))), UNIQUE (board_id, actor_id, request_id));
CREATE TABLE board_presentation_quizzes (ordinal bigint DEFAULT cv_next_id('board_presentation_quizzes', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, id text NOT NULL, final_frame_id text NOT NULL, final_generation bigint NOT NULL, enrolled bigint NOT NULL DEFAULT 0 CHECK ((enrolled BETWEEN 0 AND 40000)), status text NOT NULL CHECK ((status IN ('draft', 'published', 'abandoned'))), score_version bigint NOT NULL DEFAULT 0 CHECK (((score_version IN (0, 1)) AND (((score_version = 0) OR (status = 'published'))))), UNIQUE (board_id, id));
CREATE TABLE board_presentation_quiz_rounds (board_id text NOT NULL, run_id text NOT NULL, frame_id text NOT NULL, generation bigint NOT NULL, position bigint NOT NULL CHECK ((position BETWEEN 1 AND 20)), activity_id text, duration_seconds bigint CHECK ((duration_seconds BETWEEN 15 AND 120)), speed_bonus bigint NOT NULL DEFAULT 0 CHECK (((speed_bonus IN (0, 1)) AND (((speed_bonus = 0) OR (duration_seconds IS NOT NULL))))), PRIMARY KEY (board_id, run_id, frame_id), UNIQUE (board_id, run_id, position));
CREATE TABLE board_presentation_quiz_members (board_id text NOT NULL, run_id text NOT NULL, user_id text NOT NULL, pseudonym text NOT NULL, position bigint, rank bigint, points bigint, PRIMARY KEY (board_id, run_id, user_id), UNIQUE (board_id, run_id, pseudonym), CHECK ((((((position IS NULL)))::integer::bigint = (((rank IS NULL)))::integer::bigint) AND ((((rank IS NULL)))::integer::bigint = (((points IS NULL)))::integer::bigint))));
CREATE TABLE board_presentation_quiz_publications (board_id text NOT NULL, run_id text NOT NULL, attempt text NOT NULL, written bigint NOT NULL DEFAULT 0 CHECK ((written BETWEEN 0 AND 40000)), inputs_changed bigint NOT NULL DEFAULT 0 CHECK ((inputs_changed IN (0, 1))), PRIMARY KEY (board_id, run_id));
CREATE TABLE board_presentation_quiz_ballot_speed (board_id text NOT NULL, run_id text NOT NULL, activity_id text NOT NULL, user_id text NOT NULL, version bigint NOT NULL CHECK ((version > 0)), speed_points bigint NOT NULL CHECK ((speed_points BETWEEN 500 AND 1000)), PRIMARY KEY (board_id, activity_id, user_id));
CREATE TABLE organization_activity_audience_policies (organization_id text PRIMARY KEY, enabled bigint NOT NULL CHECK ((enabled IN (0, 1))), version bigint NOT NULL CHECK ((version BETWEEN 1 AND 9007199254740991)));
CREATE TABLE board_activity_audience_organization (audience_id text PRIMARY KEY, organization_id text NOT NULL, sponsor_session_hash text NOT NULL CHECK (((length(sponsor_session_hash) = 64) AND (NOT cv_glob('*[^0-9a-f]*', sponsor_session_hash)))), basis text NOT NULL CHECK (cv_json_valid(basis)));
CREATE TABLE board_presentation_quiz_guest_run_uses (board_id text NOT NULL, run_id text NOT NULL, PRIMARY KEY (board_id, run_id));
CREATE TABLE board_presentation_quiz_guest_grant_uses (grant_id text PRIMARY KEY);
CREATE TABLE board_presentation_quiz_guest_cohorts (board_id text NOT NULL, run_id text NOT NULL, grant_id text NOT NULL UNIQUE, publication_key bytea CHECK ((octet_length(publication_key) = 32)), PRIMARY KEY (board_id, run_id));
CREATE TABLE board_presentation_quiz_guest_enrollments (board_id text NOT NULL, run_id text NOT NULL, participant_id text NOT NULL, pseudonym text NOT NULL, PRIMARY KEY (board_id, run_id, participant_id), UNIQUE (board_id, run_id, pseudonym));
CREATE TABLE board_presentation_quiz_guest_ballot_speed (board_id text NOT NULL, run_id text NOT NULL, activity_id text NOT NULL, participant_id text NOT NULL, version bigint NOT NULL CHECK ((version > 0)), points bigint NOT NULL CHECK (((points = 0) OR (points BETWEEN 500 AND 1000))), PRIMARY KEY (board_id, activity_id, participant_id));
CREATE TABLE board_presentation_quiz_guest_scores (board_id text NOT NULL, run_id text NOT NULL, pseudonym text NOT NULL, position bigint NOT NULL CHECK ((position BETWEEN 1 AND 2000)), rank bigint NOT NULL CHECK ((rank BETWEEN 1 AND position)), points bigint NOT NULL CHECK ((points BETWEEN 0 AND 20000)), PRIMARY KEY (board_id, run_id, position), UNIQUE (board_id, run_id, pseudonym));
CREATE TABLE board_presentation_quiz_guest_ballot_bundles (board_id text NOT NULL, run_id text NOT NULL, participant_id text NOT NULL, payload bytea NOT NULL CHECK ((((octet_length(payload) <= 4096) AND cv_json_valid(convert_from(payload, 'UTF8'))) AND (cv_json_type(convert_from(payload, 'UTF8')) = 'object'))), PRIMARY KEY (board_id, run_id, participant_id));
CREATE TABLE board_rich_text (board_id text NOT NULL, object_id text NOT NULL, created_revision bigint NOT NULL, format text CHECK (((format IS NULL) OR ((((octet_length(convert_to(format, 'UTF8')) <= 32768) AND cv_json_valid(format)) AND (cv_json_type(format) = 'object'))))), PRIMARY KEY (board_id, object_id, created_revision));
CREATE TABLE board_deleted_rich_text (board_id text NOT NULL, delete_revision bigint NOT NULL, object_id text NOT NULL, created_revision bigint NOT NULL, format text NOT NULL CHECK ((((octet_length(convert_to(format, 'UTF8')) <= 32768) AND cv_json_valid(format)) AND (cv_json_type(format) = 'object'))), PRIMARY KEY (board_id, delete_revision));
CREATE TABLE board_version_rich_text (board_id text NOT NULL, version_id text NOT NULL, object_id text NOT NULL, format text NOT NULL CHECK ((((octet_length(convert_to(format, 'UTF8')) <= 32768) AND cv_json_valid(format)) AND (cv_json_type(format) = 'object'))), PRIMARY KEY (board_id, version_id, object_id));
CREATE TABLE board_rich_text_permit_fence (id bigint DEFAULT cv_next_id('board_rich_text_permit_fence', 'id', false) PRIMARY KEY CHECK ((id = 0)));
CREATE TABLE board_rich_text_permits (board_id text NOT NULL, object_id text NOT NULL, transaction_only bigint NOT NULL DEFAULT 1 CHECK ((transaction_only = 1)), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_rich_table_cells (board_id text NOT NULL, object_id text NOT NULL, created_revision bigint NOT NULL, format text NOT NULL CHECK ((((octet_length(convert_to(format, 'UTF8')) <= 32768) AND cv_json_valid(format)) AND (cv_json_type(format) = 'object'))), PRIMARY KEY (board_id, object_id, created_revision));
CREATE TABLE board_table_copy_recovery (ordinal bigint DEFAULT cv_next_id('board_table_copy_recovery', 'ordinal', false) PRIMARY KEY, board_id text NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, deletion_revision bigint NOT NULL, expires_at bigint NOT NULL, UNIQUE (board_id, object_id));
CREATE TABLE board_image_crops (board_id text NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, source_revision bigint NOT NULL CHECK (((source_revision > generation) AND (source_revision > 0))), crop_revision bigint NOT NULL CHECK ((crop_revision >= source_revision)), original_url text NOT NULL CHECK ((octet_length(convert_to(original_url, 'UTF8')) BETWEEN 1 AND 750000)), visible_digest text NOT NULL CHECK (((length(visible_digest) = 64) AND (NOT cv_glob('*[^0-9a-f]*', visible_digest)))), source_width bigint NOT NULL CHECK ((source_width BETWEEN 1 AND 1400)), source_height bigint NOT NULL CHECK ((source_height BETWEEN 1 AND 1400)), crop_left bigint NOT NULL CHECK ((crop_left >= 0)), crop_top bigint NOT NULL CHECK ((crop_top >= 0)), crop_width bigint NOT NULL CHECK (((crop_width > 0) AND ((crop_left + crop_width) <= source_width))), crop_height bigint NOT NULL CHECK (((crop_height > 0) AND ((crop_top + crop_height) <= source_height))), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_image_edit_stamps (board_id text NOT NULL, object_id text NOT NULL, generation bigint NOT NULL, revision bigint NOT NULL CHECK ((revision > generation)), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_grid_area_receipts (board_id text NOT NULL, user_id text NOT NULL, request_id text NOT NULL, draft_scope text NOT NULL, digest text NOT NULL, response text NOT NULL, PRIMARY KEY (board_id, user_id, request_id));
CREATE TABLE board_grid_area_permit_fence (id bigint DEFAULT cv_next_id('board_grid_area_permit_fence', 'id', false) PRIMARY KEY CHECK ((id = 0)));
CREATE TABLE board_grid_area_permits (board_id text NOT NULL, object_id text NOT NULL, transaction_only bigint NOT NULL DEFAULT 1 CHECK ((transaction_only = 1)), PRIMARY KEY (board_id, object_id));
CREATE TABLE board_version_shape_rich_text (board_id text NOT NULL, version_id text NOT NULL, object_id text NOT NULL, format text NOT NULL CHECK ((((octet_length(format) <= 32768) AND cv_json_valid(format)) AND (cv_json_type(format) = 'object'))), PRIMARY KEY (board_id, version_id, object_id));
CREATE TABLE board_auto_version_shape_rich_text (version_id text PRIMARY KEY, formats text NOT NULL CHECK (((cv_json_valid(formats) AND (cv_json_type(formats) = 'array')) AND (cv_json_array_length(formats) BETWEEN 1 AND 10000))), byte_count bigint NOT NULL CHECK (((byte_count BETWEEN 2 AND 16777216) AND (byte_count = octet_length(formats)))));
CREATE TABLE board_invites (token_hash text PRIMARY KEY, board_id text NOT NULL, role text NOT NULL CHECK ((role IN ('editor', 'commenter', 'viewer'))), expires_at bigint NOT NULL);
CREATE TABLE account_color_palettes (user_id text PRIMARY KEY NOT NULL, revision bigint NOT NULL CHECK ((revision BETWEEN 1 AND 9007199254740991)), colors text NOT NULL CHECK (((cv_json_valid(colors) AND (cv_json_type(colors) = 'array')) AND (cv_json_array_length(colors) <= 24))));
INSERT INTO board_note_attribution_migrations (name) VALUES ('anonymous-note-attribution-v1');
INSERT INTO board_note_attribution_migrations (name) VALUES ('anonymous-object-attribution-v1');
INSERT INTO library_search_state (id, version) VALUES (1, 7);
INSERT INTO board_object_recovery_totals (id, item_count, bytes) VALUES (1, 0, 0);
INSERT INTO board_synced_copy_migrations (name) VALUES ('source-versions-1');
CREATE INDEX sessions_expiry ON sessions ((expires_at));
CREATE INDEX sessions_by_account ON sessions ((user_id), (expires_at) DESC, (token_hash) DESC);
CREATE INDEX board_import_requests_by_board ON board_import_requests ((board_id));
CREATE INDEX board_members_by_user ON board_members ((user_id), (board_id));
CREATE UNIQUE INDEX board_members_one_owner ON board_members ((board_id)) WHERE (role = 'owner');
CREATE INDEX board_ownership_transfers_by_board ON board_ownership_transfers ((board_id), (id));
CREATE INDEX board_local_data_keys_by_user ON board_local_data_keys ((user_id));
CREATE INDEX board_objects_visible ON board_objects ((board_id), (created_revision), (id)) WHERE (deleted = 0);
CREATE UNIQUE INDEX board_object_conversion_history_step ON board_operations ((board_id), (user_id), (cv_json_text(payload, '$.objectTypeConversion.previousId'))) WHERE (cv_json_extract(payload, '$.objectTypeConversion.previousId') IS NOT NULL);
CREATE INDEX board_object_conversion_revision ON board_operations ((board_id), (cv_json_text(payload, '$.objectId')), (revision)) WHERE (cv_json_type(payload, '$.objectTypeConversion') = 'object');
CREATE UNIQUE INDEX board_connector_attachment_history_step ON board_operations ((board_id), (user_id), (cv_json_text(payload, '$.connectorAttachment.previousId'))) WHERE (cv_json_extract(payload, '$.connectorAttachment.previousId') IS NOT NULL);
CREATE INDEX board_sticky_lock_change_revision ON board_operations ((board_id), (cv_json_text(payload, '$.objectId')), (revision)) WHERE ((cv_json_type(payload, '$.patch.locked') IS NOT NULL) OR (cv_json_type(payload, '$.patch.type') IS NOT NULL));
CREATE INDEX comments_by_board ON comments ((board_id), (created_at), (id));
CREATE INDEX workshop_polls_by_board ON workshop_polls ((board_id), (ordinal) DESC);
CREATE UNIQUE INDEX workshop_active_poll ON workshop_polls ((board_id)) WHERE (closed_at IS NULL);
CREATE INDEX workshop_ballots_by_option ON workshop_ballots ((poll_id), (option_id));
CREATE INDEX board_versions_by_board ON board_versions ((board_id), (ordinal) DESC);
CREATE INDEX board_auto_versions_by_board ON board_auto_versions ((board_id), (ordinal) DESC);
CREATE INDEX board_auto_versions_by_age ON board_auto_versions ((created_at), (ordinal));
CREATE INDEX board_auto_versions_sizes ON board_auto_versions ((ordinal), (board_id), (byte_count));
CREATE INDEX board_version_jobs_due ON board_version_jobs ((due_at), (board_id));
CREATE UNIQUE INDEX board_versions_by_board_and_id ON board_versions ((board_id), (id));
CREATE INDEX board_version_replays_by_board ON board_version_replays ((board_id), (ordinal) DESC);
CREATE INDEX board_operations_deleted_object_revision ON board_operations ((board_id), (cv_text((CASE WHEN cv_json_valid(payload) THEN cv_json_extract(payload, '$.objectId') END))), (revision)) WHERE ((CASE WHEN cv_json_valid(payload) THEN cv_json_extract(payload, '$.kind') END) = cv_json_quote('delete'::text));
CREATE INDEX notifications_recipient ON notifications ((recipient_id), (ordinal) DESC);
CREATE INDEX notifications_unread ON notifications ((recipient_id)) WHERE (read = 0);
CREATE INDEX notifications_board ON notifications ((board_id), (recipient_id));
CREATE INDEX notifications_comment ON notifications ((comment_id));
CREATE INDEX notification_direct_mention_expiry ON notification_direct_mention_limits ((reset_at));
CREATE INDEX card_assignment_notifications_recipient ON card_assignment_notifications ((recipient_id), (ordinal) DESC);
CREATE INDEX card_assignment_notifications_board ON card_assignment_notifications ((board_id), (recipient_id));
CREATE INDEX card_assignment_notifications_object ON card_assignment_notifications ((board_id), (object_id));
CREATE INDEX board_access_requests_pending ON board_access_requests ((board_id), (expires_at)) WHERE (state = 'pending');
CREATE INDEX board_access_requests_expiry ON board_access_requests ((expires_at));
CREATE UNIQUE INDEX organization_owner ON organization_members ((organization_id)) WHERE (role = 'owner');
CREATE INDEX organizations_by_member ON organization_members ((user_id), (organization_id));
CREATE INDEX organization_invites_by_org ON organization_invites ((organization_id));
CREATE INDEX organization_invites_by_expiry ON organization_invites ((expires_at));
CREATE INDEX space_members_by_org_user ON private_space_members ((organization_id), (user_id));
CREATE INDEX organization_boards_by_space ON organization_boards ((space_id), (board_id));
CREATE INDEX organization_board_grants_by_member ON organization_board_grants ((organization_id), (user_id));
CREATE UNIQUE INDEX comments_by_board_and_id ON comments ((board_id), (id));
CREATE INDEX comment_follows_by_user ON comment_follows ((board_id), (user_id), (root_id));
CREATE INDEX comment_follow_mutes_by_user ON comment_follow_mutes ((board_id), (user_id), (root_id));
CREATE INDEX organization_audit_by_org ON organization_audit ((organization_id), (ordinal) DESC);
CREATE INDEX board_classifications_by_label ON board_classifications ((organization_id), (label_id)) WHERE (label_id IS NOT NULL);
CREATE INDEX board_automatic_classifications_by_floor ON board_automatic_classifications ((organization_id), (base_label_id)) WHERE (base_label_id IS NOT NULL);
CREATE INDEX space_classification_defaults_by_label ON space_classification_defaults ((organization_id), (label_id)) WHERE (label_id IS NOT NULL);
CREATE INDEX board_discovery_jobs_due ON board_discovery_jobs ((available_at), (board_id));
CREATE INDEX board_discovery_jobs_by_org ON board_discovery_jobs ((organization_id), (board_id));
CREATE INDEX scim_directory_audit_by_directory ON scim_directory_audit ((directory_id), (ordinal) DESC);
CREATE INDEX scim_group_members_by_user ON scim_group_members ((directory_id), (user_id), (group_id));
CREATE INDEX scim_directories_by_organization ON scim_directories ((organization_id), (id));
CREATE INDEX scim_group_audit_by_directory ON scim_group_audit ((directory_id), (ordinal) DESC);
CREATE UNIQUE INDEX scim_directories_scope_key ON scim_directories ((organization_id), (id));
CREATE INDEX board_group_grants_by_group ON board_group_grants ((directory_id), (group_id), (board_id));
CREATE INDEX space_group_grants_by_group ON space_group_grants ((directory_id), (group_id), (space_id));
CREATE UNIQUE INDEX board_version_embeds_current ON board_version_embeds ((board_id)) WHERE (retired_at IS NULL);
CREATE INDEX board_version_embeds_expiry ON board_version_embeds ((expires_at), (id)) WHERE (retired_at IS NULL);
CREATE INDEX board_version_embeds_owner ON board_version_embeds ((owner_id)) WHERE (retired_at IS NULL);
CREATE INDEX board_version_embeds_version ON board_version_embeds ((board_id), (version_id));
CREATE UNIQUE INDEX board_live_embeds_current ON board_live_embeds ((board_id)) WHERE (retired_at IS NULL);
CREATE INDEX board_live_embeds_expiry ON board_live_embeds ((expires_at), (id)) WHERE (retired_at IS NULL);
CREATE INDEX board_live_embeds_owner ON board_live_embeds ((owner_id)) WHERE (retired_at IS NULL);
CREATE INDEX board_live_embeds_board ON board_live_embeds ((board_id));
CREATE INDEX board_note_cluster_receipts_by_board ON board_note_cluster_receipts ((board_id), (ordinal) DESC);
CREATE INDEX board_note_color_cluster_receipts_by_board ON board_note_color_cluster_receipts ((board_id), (ordinal) DESC);
CREATE INDEX board_note_tag_cluster_receipts_by_board ON board_note_tag_cluster_receipts ((board_id), (ordinal) DESC);
CREATE INDEX board_note_author_cluster_receipts_by_board ON board_note_author_cluster_receipts ((board_id), (ordinal) DESC);
CREATE INDEX board_note_keyword_cluster_receipts_by_board ON board_note_keyword_cluster_receipts ((board_id), (ordinal) DESC);
CREATE INDEX board_read_grants_by_board ON board_read_grants ((board_id), (expires_at));
CREATE INDEX board_read_grants_by_owner ON board_read_grants ((owner_id));
CREATE INDEX board_note_grants_by_board ON board_note_grants ((board_id), (expires_at));
CREATE INDEX board_note_grants_by_owner ON board_note_grants ((owner_id));
CREATE UNIQUE INDEX board_note_grant_created_object ON board_note_grant_receipts ((grant_id), (object_id));
CREATE INDEX board_visitor_links_expiry ON board_visitor_links ((expires_at), (id));
CREATE INDEX board_visitor_links_owner ON board_visitor_links ((owner_id));
CREATE INDEX board_visitor_sessions_link ON board_visitor_sessions ((link_id));
CREATE INDEX board_visitor_operations_by_author_revision ON board_visitor_operations ((board_id), (author_id), (revision));
CREATE INDEX board_visitor_comments_member_page ON board_visitor_comments ((board_id), (object_id), (created_revision), (sequence) DESC);
CREATE INDEX board_visitor_comments_link_page ON board_visitor_comments ((board_id), (link_id), (object_id), (created_revision), (sequence) DESC);
CREATE INDEX board_visitor_link_organizations_by_org ON board_visitor_link_organizations ((organization_id), (link_id));
CREATE INDEX comments_by_parent ON comments ((board_id), (parent_id));
CREATE INDEX library_search_documents_first_by_board ON library_search_documents ((board_id), (document_id));
CREATE INDEX board_archive_dates_by_owner ON board_archive_dates ((owner_id), (archived_at) DESC, (board_id) DESC);
CREATE INDEX board_card_assignees_by_member ON board_card_assignees ((board_id), (assignee_id));
CREATE INDEX board_object_preimages_expiry ON board_object_preimages ((expires_at), (ordinal), (byte_count));
CREATE INDEX board_object_preimages_sizes ON board_object_preimages ((ordinal), (byte_count));
CREATE INDEX board_object_preimages_by_board ON board_object_preimages ((board_id), (ordinal), (byte_count));
CREATE INDEX board_document_suggestions_pending ON board_document_suggestions ((board_id), (object_id), (created_at), (id)) WHERE (status = 'pending');
CREATE INDEX board_document_suggestions_author ON board_document_suggestions ((author_scope), (created_at));
CREATE INDEX board_presenter_notes_by_frame ON board_presenter_notes ((board_id), (frame_id));
CREATE INDEX board_presenter_note_cuts_expiry ON board_presenter_note_cuts ((expires_at));
CREATE INDEX board_presenter_note_cuts_member ON board_presenter_note_cuts ((board_id), (user_id), (expires_at));
CREATE INDEX board_room_chat_visible ON board_room_chat_messages ((board_id), (cursor)) WHERE (text IS NOT NULL);
CREATE INDEX board_room_chat_by_actor_time ON board_room_chat_messages ((user_id), (sent_at));
CREATE INDEX board_room_chat_by_board_time ON board_room_chat_messages ((board_id), (sent_at));
CREATE UNIQUE INDEX board_card_dependencies_pair ON board_objects ((board_id), (cv_json_text(payload, '$.fromId')), (cv_json_text(payload, '$.toId'))) WHERE ((deleted = 0) AND (cv_json_type(payload, '$.cardDependency') = 'true'));
CREATE INDEX board_card_dependencies_target ON board_objects ((board_id), (cv_json_text(payload, '$.toId'))) WHERE ((deleted = 0) AND (cv_json_type(payload, '$.cardDependency') = 'true'));
CREATE INDEX board_card_mirrors_source ON board_objects ((board_id), (cv_json_text(payload, '$.cardMirrorOf'))) WHERE ((deleted = 0) AND (cv_json_type(payload, '$.cardMirrorOf') = 'text'));
CREATE INDEX board_frame_stages_active ON board_frame_stages ((board_id), (frame_id)) WHERE (note_count > 0);
CREATE INDEX board_frame_stage_reveals_recent ON board_frame_stage_reveals ((board_id), (ordinal));
CREATE INDEX board_activities_latest ON board_activities ((board_id), (ordinal) DESC);
CREATE UNIQUE INDEX board_activities_one_active ON board_activities ((board_id)) WHERE (closed_at IS NULL);
CREATE INDEX board_attachment_blobs_sizes ON board_attachment_blobs ((byte_length));
CREATE INDEX board_attachments_by_blob ON board_attachments ((blob_id)) WHERE (blob_id IS NOT NULL);
CREATE INDEX board_attachments_expiry ON board_attachments ((undo_until)) WHERE ((blob_id IS NOT NULL) AND (deleted_at IS NOT NULL));
CREATE INDEX board_objects_frame_children ON board_objects ((board_id), (cv_json_text(payload, '$.frameParentId'))) WHERE ((deleted = 0) AND (cv_json_type(payload, '$.frameParentId') = 'text'));
CREATE INDEX board_objects_frame_move_groups ON board_objects ((board_id), (cv_json_text(payload, '$.groupId'))) WHERE ((deleted = 0) AND (cv_json_type(payload, '$.groupId') = 'text'));
CREATE INDEX board_synced_copies_source_generation ON board_synced_copies ((source_board_id), (source_object_id), (source_generation), (board_id), (id));
CREATE INDEX board_activity_audiences_expiry ON board_activity_audiences ((expires_at), (id));
CREATE INDEX board_activity_audiences_owner ON board_activity_audiences ((owner_id));
CREATE INDEX board_activity_audience_sessions_by_audience ON board_activity_audience_sessions ((audience_id));
CREATE INDEX board_connector_step_receipts_by_board ON board_connector_step_receipts ((board_id), (ordinal) DESC);
CREATE UNIQUE INDEX board_presentation_quizzes_one_draft ON board_presentation_quizzes ((board_id)) WHERE (status = 'draft');
CREATE INDEX board_presentation_quizzes_latest ON board_presentation_quizzes ((board_id), (ordinal) DESC) WHERE (status <> 'abandoned');
CREATE UNIQUE INDEX board_presentation_quiz_rounds_activity ON board_presentation_quiz_rounds ((board_id), (activity_id)) WHERE (activity_id IS NOT NULL);
CREATE UNIQUE INDEX board_presentation_quiz_members_score ON board_presentation_quiz_members ((board_id), (run_id), (position)) WHERE (position IS NOT NULL);
CREATE INDEX board_presentation_quiz_ballot_speed_run ON board_presentation_quiz_ballot_speed ((board_id), (run_id), (user_id));
CREATE INDEX board_activity_audience_organization_by_org ON board_activity_audience_organization ((organization_id));
CREATE INDEX board_activity_audience_organization_by_sponsor ON board_activity_audience_organization ((sponsor_session_hash));
CREATE INDEX board_presentation_quiz_guest_enrollments_session ON board_presentation_quiz_guest_enrollments ((participant_id));
CREATE INDEX board_presentation_quiz_guest_ballot_speed_run ON board_presentation_quiz_guest_ballot_speed ((board_id), (run_id), (participant_id));
CREATE INDEX board_presentation_quiz_guest_ballot_bundles_ballot_lookup ON board_presentation_quiz_guest_ballot_bundles ((board_id), (participant_id));
CREATE INDEX board_version_rich_text_by_version ON board_version_rich_text ((version_id));
CREATE INDEX board_operations_cell_data_revision ON board_operations ((board_id), (cv_text((CASE WHEN cv_json_valid(payload) THEN cv_json_extract(payload, '$.objectId') END))), (revision)) WHERE (((((CASE WHEN cv_json_valid(payload) THEN cv_json_type(payload, '$.patch.text') END) IS NOT NULL) OR ((CASE WHEN cv_json_valid(payload) THEN cv_json_type(payload, '$.patch.tableFields') END) IS NOT NULL)) OR ((CASE WHEN cv_json_valid(payload) THEN cv_json_type(payload, '$.richCellHash') END) IS NOT NULL)));
CREATE INDEX board_table_copy_recovery_board ON board_table_copy_recovery ((board_id), (ordinal));
CREATE INDEX board_table_copy_recovery_expiry ON board_table_copy_recovery ((expires_at), (ordinal));
CREATE INDEX board_version_shape_rich_text_by_version ON board_version_shape_rich_text ((version_id));
CREATE INDEX board_invites_board ON board_invites ((board_id));
ALTER TABLE user_draft_keys ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE oidc_identities ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE sessions ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE session_metadata ADD FOREIGN KEY (token_hash) REFERENCES sessions (token_hash) ON DELETE CASCADE;
ALTER TABLE session_oidc_proofs ADD FOREIGN KEY (token_hash) REFERENCES sessions (token_hash) ON DELETE CASCADE;
ALTER TABLE boards ADD FOREIGN KEY (owner_id) REFERENCES users (id);
ALTER TABLE board_import_requests ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_import_requests ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE SET NULL;
ALTER TABLE board_batch_import_requests ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_members ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_members ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE board_ownership_transfers ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_ownership_transfers ADD FOREIGN KEY (actor_id) REFERENCES users (id);
ALTER TABLE board_ownership_transfers ADD FOREIGN KEY (target_id) REFERENCES users (id);
ALTER TABLE board_draft_scopes ADD FOREIGN KEY (board_id, user_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE board_local_data_keys ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE board_local_data_keys ADD FOREIGN KEY (draft_scope) REFERENCES board_draft_scopes (draft_scope) ON DELETE CASCADE;
ALTER TABLE board_local_data_keys ADD FOREIGN KEY (board_id, user_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE board_operation_rejections ADD FOREIGN KEY (draft_scope) REFERENCES board_draft_scopes (draft_scope) ON DELETE CASCADE;
ALTER TABLE board_favorites ADD FOREIGN KEY (board_id, user_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE board_objects ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_text_backgrounds ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_operations ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_operations ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE comments ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE comments ADD FOREIGN KEY (parent_id) REFERENCES comments (id);
ALTER TABLE comments ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE workshop_timers ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE workshop_timer_phases ADD FOREIGN KEY (board_id) REFERENCES workshop_timers (board_id) ON DELETE CASCADE;
ALTER TABLE workshop_polls ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE workshop_options ADD FOREIGN KEY (poll_id) REFERENCES workshop_polls (id);
ALTER TABLE workshop_ballots ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE workshop_ballots ADD FOREIGN KEY (poll_id, option_id) REFERENCES workshop_options (poll_id, id);
ALTER TABLE board_versions ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_versions ADD FOREIGN KEY (created_by) REFERENCES users (id);
ALTER TABLE board_version_presentations ADD FOREIGN KEY (version_id) REFERENCES board_versions (id) ON DELETE CASCADE;
ALTER TABLE board_version_timeline_milestones ADD FOREIGN KEY (version_id) REFERENCES board_versions (id) ON DELETE CASCADE;
ALTER TABLE board_version_table_fields ADD FOREIGN KEY (version_id) REFERENCES board_versions (id) ON DELETE CASCADE;
ALTER TABLE board_version_table_text_formats ADD FOREIGN KEY (version_id) REFERENCES board_versions (id) ON DELETE CASCADE;
ALTER TABLE board_version_restores ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_version_restores ADD FOREIGN KEY (version_id) REFERENCES board_versions (id);
ALTER TABLE board_auto_versions ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_auto_version_table_fields ADD FOREIGN KEY (version_id) REFERENCES board_auto_versions (id) ON DELETE CASCADE;
ALTER TABLE board_auto_version_rich_text ADD FOREIGN KEY (version_id) REFERENCES board_auto_versions (id) ON DELETE CASCADE;
ALTER TABLE board_auto_version_table_text_formats ADD FOREIGN KEY (version_id) REFERENCES board_auto_versions (id) ON DELETE CASCADE;
ALTER TABLE board_auto_version_restores ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_auto_version_restores ADD FOREIGN KEY (source_board_id) REFERENCES boards (id);
ALTER TABLE board_version_jobs ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_version_job_leases ADD FOREIGN KEY (board_id) REFERENCES board_version_jobs (board_id) ON DELETE CASCADE;
ALTER TABLE board_version_replays ADD FOREIGN KEY (version_id) REFERENCES board_version_presentations (version_id) ON DELETE CASCADE;
ALTER TABLE board_version_replays ADD FOREIGN KEY (board_id, version_id) REFERENCES board_versions (board_id, id) ON DELETE CASCADE;
ALTER TABLE private_workshop_rounds ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE private_workshop_rounds ADD FOREIGN KEY (initiator_id) REFERENCES users (id);
ALTER TABLE private_workshop_notes ADD FOREIGN KEY (round_id) REFERENCES private_workshop_rounds (id) ON DELETE CASCADE;
ALTER TABLE private_workshop_notes ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE private_workshop_anonymous_operations ADD FOREIGN KEY (board_id, revision) REFERENCES board_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_anonymous_note_attributions ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE notifications ADD FOREIGN KEY (comment_id) REFERENCES comments (id) ON DELETE CASCADE;
ALTER TABLE notifications ADD FOREIGN KEY (board_id, recipient_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE notification_board_mention_limits ADD FOREIGN KEY (board_id, user_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE notification_direct_mention_limits ADD FOREIGN KEY (author_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE notification_direct_mention_limits ADD FOREIGN KEY (recipient_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE card_assignment_notifications ADD FOREIGN KEY (author_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE card_assignment_notifications ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE card_assignment_notifications ADD FOREIGN KEY (board_id, recipient_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE card_assignment_notification_opt_outs ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_access_requests ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_access_requests ADD FOREIGN KEY (requester_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_access_request_limits ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE organization_members ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE organization_members ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE organization_invites ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE private_spaces ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE private_space_members ADD FOREIGN KEY (organization_id, space_id) REFERENCES private_spaces (organization_id, id);
ALTER TABLE private_space_members ADD FOREIGN KEY (organization_id, user_id) REFERENCES organization_members (organization_id, user_id) ON DELETE CASCADE;
ALTER TABLE organization_boards ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE organization_boards ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE organization_boards ADD FOREIGN KEY (organization_id, space_id) REFERENCES private_spaces (organization_id, id);
ALTER TABLE organization_board_grants ADD FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards (organization_id, board_id);
ALTER TABLE organization_board_grants ADD FOREIGN KEY (organization_id, user_id) REFERENCES organization_members (organization_id, user_id) ON DELETE CASCADE;
ALTER TABLE comment_follows ADD FOREIGN KEY (board_id, root_id) REFERENCES comments (board_id, id) ON DELETE CASCADE;
ALTER TABLE comment_follows ADD FOREIGN KEY (board_id, user_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE comment_follow_all ADD FOREIGN KEY (board_id, user_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE comment_follow_mutes ADD FOREIGN KEY (board_id, root_id) REFERENCES comments (board_id, id) ON DELETE CASCADE;
ALTER TABLE comment_follow_mutes ADD FOREIGN KEY (board_id, user_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE organization_audit ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE organization_classification_audit ADD FOREIGN KEY (event_id) REFERENCES organization_audit (id) ON DELETE CASCADE;
ALTER TABLE organization_board_move_audit ADD FOREIGN KEY (event_id) REFERENCES organization_audit (id) ON DELETE CASCADE;
ALTER TABLE organization_discovery ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE organization_classifications ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE board_classifications ADD FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards (organization_id, board_id) ON DELETE CASCADE;
ALTER TABLE board_automatic_classifications ADD FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards (organization_id, board_id) ON DELETE CASCADE;
ALTER TABLE board_classification_manual_overrides ADD FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards (organization_id, board_id) ON DELETE CASCADE;
ALTER TABLE space_classification_defaults ADD FOREIGN KEY (organization_id, space_id) REFERENCES private_spaces (organization_id, id) ON DELETE CASCADE;
ALTER TABLE organization_discovery_schedule ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE board_discovery_jobs ADD FOREIGN KEY (organization_id) REFERENCES organization_discovery_schedule (organization_id) ON DELETE CASCADE;
ALTER TABLE board_discovery_jobs ADD FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards (organization_id, board_id) ON DELETE CASCADE;
ALTER TABLE organization_classification_automation ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE scim_directories ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE scim_directory_users ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE scim_directory_users ADD FOREIGN KEY (directory_id) REFERENCES scim_directories (id);
ALTER TABLE scim_directory_audit ADD FOREIGN KEY (directory_id, subject_user_id) REFERENCES scim_directory_users (directory_id, user_id);
ALTER TABLE scim_groups ADD FOREIGN KEY (directory_id) REFERENCES scim_directories (id) ON DELETE CASCADE;
ALTER TABLE scim_group_members ADD FOREIGN KEY (directory_id, group_id) REFERENCES scim_groups (directory_id, id) ON DELETE CASCADE;
ALTER TABLE scim_group_members ADD FOREIGN KEY (directory_id, user_id) REFERENCES scim_directory_users (directory_id, user_id) ON DELETE CASCADE;
ALTER TABLE scim_group_audit ADD FOREIGN KEY (directory_id) REFERENCES scim_directories (id) ON DELETE CASCADE;
ALTER TABLE board_group_grants ADD FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards (organization_id, board_id);
ALTER TABLE board_group_grants ADD FOREIGN KEY (organization_id, directory_id) REFERENCES scim_directories (organization_id, id);
ALTER TABLE board_group_grants ADD FOREIGN KEY (directory_id, group_id) REFERENCES scim_groups (directory_id, id) ON DELETE CASCADE;
ALTER TABLE space_group_grants ADD FOREIGN KEY (organization_id, space_id) REFERENCES private_spaces (organization_id, id);
ALTER TABLE space_group_grants ADD FOREIGN KEY (organization_id, directory_id) REFERENCES scim_directories (organization_id, id);
ALTER TABLE space_group_grants ADD FOREIGN KEY (directory_id, group_id) REFERENCES scim_groups (directory_id, id) ON DELETE CASCADE;
ALTER TABLE board_space_moves ADD FOREIGN KEY (board_id) REFERENCES organization_boards (board_id) ON DELETE CASCADE;
ALTER TABLE board_activity_materializations ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_activity_materializations ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE board_version_embeds ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_version_embeds ADD FOREIGN KEY (owner_id) REFERENCES users (id);
ALTER TABLE board_version_embeds ADD FOREIGN KEY (board_id, version_id) REFERENCES board_versions (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_version_embed_scopes ADD FOREIGN KEY (embed_id) REFERENCES board_version_embeds (id) ON DELETE CASCADE;
ALTER TABLE board_live_embeds ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_live_embeds ADD FOREIGN KEY (owner_id) REFERENCES users (id);
ALTER TABLE board_note_cluster_receipts ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_note_cluster_receipts ADD FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_note_color_cluster_receipts ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_note_color_cluster_receipts ADD FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_note_tag_cluster_receipts ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_note_tag_cluster_receipts ADD FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_note_author_cluster_receipts ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_note_author_cluster_receipts ADD FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_note_keyword_cluster_receipts ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_note_keyword_cluster_receipts ADD FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_read_grants ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_read_grants ADD FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_note_grants ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_note_grants ADD FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_note_grant_receipts ADD FOREIGN KEY (grant_id) REFERENCES board_note_grants (id) ON DELETE CASCADE;
ALTER TABLE board_note_grant_management ADD FOREIGN KEY (grant_id) REFERENCES board_note_grants (id) ON DELETE CASCADE;
ALTER TABLE board_note_grant_changes ADD FOREIGN KEY (grant_id) REFERENCES board_note_grants (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_links ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_links ADD FOREIGN KEY (owner_id) REFERENCES users (id);
ALTER TABLE board_visitor_link_secrets ADD FOREIGN KEY (link_id) REFERENCES board_visitor_links (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_contribution_links ADD FOREIGN KEY (link_id) REFERENCES board_visitor_links (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_link_capacities ADD FOREIGN KEY (link_id) REFERENCES board_visitor_links (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_sessions ADD FOREIGN KEY (link_id) REFERENCES board_visitor_links (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_contribution_authors ADD FOREIGN KEY (session_hash) REFERENCES board_visitor_sessions (token_hash) ON DELETE CASCADE;
ALTER TABLE board_visitor_operations ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v12 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v12 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v12 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v11 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v11 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v11 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v10 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v10 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v10 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v9 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v9 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v9 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v8 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v8 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v8 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v7 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v7 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v7 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v6 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v6 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v6 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v5 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v5 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v5 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v4 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v4 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v4 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v3 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v3 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v3 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v2 ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v2 ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history_v2 ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history ADD FOREIGN KEY (author_id) REFERENCES board_visitor_contribution_authors (author_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_note_history ADD FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations (board_id, revision) ON DELETE CASCADE;
ALTER TABLE board_visitor_comment_links ADD FOREIGN KEY (link_id) REFERENCES board_visitor_contribution_links (link_id) ON DELETE CASCADE;
ALTER TABLE board_visitor_comments ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_comment_receipts ADD FOREIGN KEY (board_id, comment_id) REFERENCES board_visitor_comments (board_id, id) ON DELETE CASCADE;
ALTER TABLE organization_visitor_link_policies ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_link_organizations ADD FOREIGN KEY (link_id) REFERENCES board_visitor_links (id) ON DELETE CASCADE;
ALTER TABLE board_visitor_link_organizations ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE board_note_last_editor_proofs ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_note_last_editor_badges ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_sticky_reactions ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_sticky_reactions ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_facilitator_locks ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id);
ALTER TABLE board_workshop_tools ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_workshop_shape_copies ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_workshop_shape_copies ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_workshop_shape_batches ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_workshop_shape_batches ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE comment_revisions ADD FOREIGN KEY (comment_id) REFERENCES comments (id) ON DELETE CASCADE;
ALTER TABLE board_details ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE library_search_documents ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE library_search_object_generations ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_archive_dates ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_archive_dates ADD FOREIGN KEY (owner_id) REFERENCES users (id);
ALTER TABLE board_start_views ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_appearance ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_canvas_bounds ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_covers ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_sticky_unlock_requests ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_sticky_unlock_requests ADD FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_timeline_milestones ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_batch_import_stages ADD FOREIGN KEY (user_id) REFERENCES users (id);
ALTER TABLE board_batch_import_stage_boards ADD FOREIGN KEY (stage_id) REFERENCES board_batch_import_stages (id) ON DELETE CASCADE;
ALTER TABLE board_batch_import_stage_boards ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_table_fields ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_table_fields ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_table_formula_layouts ADD FOREIGN KEY (board_id, object_id) REFERENCES board_table_fields (board_id, object_id) ON DELETE CASCADE;
ALTER TABLE board_table_row_layouts ADD FOREIGN KEY (board_id, object_id) REFERENCES board_table_fields (board_id, object_id) ON DELETE CASCADE;
ALTER TABLE board_table_shared_views ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_card_assignees ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_card_assignees ADD FOREIGN KEY (board_id, assignee_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE board_object_preimages ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE board_object_preimages ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_document_suggestions ADD FOREIGN KEY (author_id) REFERENCES users (id);
ALTER TABLE board_document_suggestions ADD FOREIGN KEY (author_scope) REFERENCES board_draft_scopes (draft_scope) ON DELETE CASCADE;
ALTER TABLE board_document_suggestions ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_presenter_notes ADD FOREIGN KEY (board_id, user_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE board_presenter_notes ADD FOREIGN KEY (board_id, frame_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_presenter_note_cuts ADD FOREIGN KEY (board_id, user_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
ALTER TABLE board_presenter_note_cuts ADD FOREIGN KEY (board_id, frame_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_presentation_sequences ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_presentation_outlines ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_presentation_outline_paragraph_writes ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_presentation_outline_frame_writes ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_presentation_outline_frame_writes ADD FOREIGN KEY (transaction_only) REFERENCES board_presentation_outline_frame_fence (id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE board_outline_instructions ADD FOREIGN KEY (board_id) REFERENCES board_presentation_outlines (board_id) ON DELETE CASCADE;
ALTER TABLE board_outline_instructions ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_outline_titles ADD FOREIGN KEY (board_id) REFERENCES board_presentation_outlines (board_id) ON DELETE CASCADE;
ALTER TABLE board_outline_titles ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_room_chat_positions ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_room_chat_messages ADD FOREIGN KEY (board_id) REFERENCES board_room_chat_positions (board_id) ON DELETE CASCADE;
ALTER TABLE board_room_chat_messages ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_card_recovery_origins ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_frame_stages ADD FOREIGN KEY (board_id, frame_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_frame_stage_reveals ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_frame_stage_reveals ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_activities ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_activity_responses ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_activity_responses ADD FOREIGN KEY (board_id, activity_id) REFERENCES board_activities (board_id, id) ON DELETE CASCADE;
ALTER TABLE discarded_board_activities ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_attachments ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_attachments ADD FOREIGN KEY (uploader_id) REFERENCES users (id);
ALTER TABLE board_attachments ADD FOREIGN KEY (blob_id) REFERENCES board_attachment_blobs (id);
ALTER TABLE board_attachment_page_receipts ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_attachment_page_receipts ADD FOREIGN KEY (actor_id) REFERENCES users (id);
ALTER TABLE board_attachment_transcripts ADD FOREIGN KEY (board_id, attachment_id) REFERENCES board_attachments (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_retention_holds ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_retention_holds ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE board_synced_copies ADD FOREIGN KEY (organization_id) REFERENCES organizations (id);
ALTER TABLE board_synced_copies ADD FOREIGN KEY (personal_owner_id) REFERENCES users (id);
ALTER TABLE board_synced_copies ADD FOREIGN KEY (actor_id) REFERENCES users (id);
ALTER TABLE board_synced_copies ADD FOREIGN KEY (board_id, id) REFERENCES board_objects (board_id, id);
ALTER TABLE board_synced_copies ADD FOREIGN KEY (source_board_id, source_object_id) REFERENCES board_objects (board_id, id);
ALTER TABLE board_synced_table_edit_receipts ADD FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_synced_table_edit_receipts ADD FOREIGN KEY (board_id, copy_id) REFERENCES board_synced_copies (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_synced_copy_source_versions ADD FOREIGN KEY (board_id, id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_synced_table_presentations ADD FOREIGN KEY (board_id, copy_id) REFERENCES board_synced_copies (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_activity_guest_responses ADD FOREIGN KEY (board_id, activity_id) REFERENCES board_activities (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_activity_audiences ADD FOREIGN KEY (owner_id) REFERENCES users (id);
ALTER TABLE board_activity_audiences ADD FOREIGN KEY (board_id, activity_id) REFERENCES board_activities (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_activity_audience_sessions ADD FOREIGN KEY (audience_id) REFERENCES board_activity_audiences (id) ON DELETE CASCADE;
ALTER TABLE board_connector_step_receipts ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_connector_step_receipts ADD FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quizzes ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_rounds ADD FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quizzes (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_members ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_members ADD FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quizzes (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_publications ADD FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quizzes (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_ballot_speed ADD FOREIGN KEY (board_id, activity_id, user_id) REFERENCES board_activity_responses (board_id, activity_id, user_id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_ballot_speed ADD FOREIGN KEY (board_id, run_id, user_id) REFERENCES board_presentation_quiz_members (board_id, run_id, user_id) ON DELETE CASCADE;
ALTER TABLE organization_activity_audience_policies ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE board_activity_audience_organization ADD FOREIGN KEY (audience_id) REFERENCES board_activity_audiences (id) ON DELETE CASCADE;
ALTER TABLE board_activity_audience_organization ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_guest_run_uses ADD FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quizzes (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_guest_grant_uses ADD FOREIGN KEY (grant_id) REFERENCES board_activity_audiences (id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_guest_cohorts ADD FOREIGN KEY (grant_id) REFERENCES board_presentation_quiz_guest_grant_uses (grant_id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_guest_cohorts ADD FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quiz_guest_run_uses (board_id, run_id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_guest_enrollments ADD FOREIGN KEY (participant_id) REFERENCES board_activity_audience_sessions (participant_id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_guest_enrollments ADD FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quiz_guest_cohorts (board_id, run_id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_guest_ballot_speed ADD FOREIGN KEY (board_id, activity_id, participant_id) REFERENCES board_activity_guest_responses (board_id, activity_id, participant_id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_guest_ballot_speed ADD FOREIGN KEY (board_id, run_id, participant_id) REFERENCES board_presentation_quiz_guest_enrollments (board_id, run_id, participant_id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_guest_scores ADD FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quiz_guest_cohorts (board_id, run_id) ON DELETE CASCADE;
ALTER TABLE board_presentation_quiz_guest_ballot_bundles ADD FOREIGN KEY (board_id, run_id, participant_id) REFERENCES board_presentation_quiz_guest_enrollments (board_id, run_id, participant_id) ON DELETE CASCADE;
ALTER TABLE board_rich_text ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_deleted_rich_text ADD FOREIGN KEY (board_id, delete_revision) REFERENCES board_object_preimages (board_id, delete_revision) ON DELETE CASCADE;
ALTER TABLE board_version_rich_text ADD FOREIGN KEY (version_id) REFERENCES board_versions (id) ON DELETE CASCADE;
ALTER TABLE board_rich_text_permits ADD FOREIGN KEY (transaction_only) REFERENCES board_rich_text_permit_fence (id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE board_rich_table_cells ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_table_copy_recovery ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_image_crops ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_image_edit_stamps ADD FOREIGN KEY (board_id, object_id) REFERENCES board_objects (board_id, id) ON DELETE CASCADE;
ALTER TABLE board_grid_area_receipts ADD FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE;
ALTER TABLE board_grid_area_receipts ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE board_grid_area_permits ADD FOREIGN KEY (transaction_only) REFERENCES board_grid_area_permit_fence (id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE board_version_shape_rich_text ADD FOREIGN KEY (version_id) REFERENCES board_versions (id) ON DELETE CASCADE;
ALTER TABLE board_auto_version_shape_rich_text ADD FOREIGN KEY (version_id) REFERENCES board_auto_versions (id) ON DELETE CASCADE;
ALTER TABLE board_invites ADD FOREIGN KEY (board_id) REFERENCES boards (id);
ALTER TABLE account_color_palettes ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
CREATE VIEW board_version_embed_audit AS SELECT board_id, id AS publication_id, owner_id AS actor_id, 'published' AS event, created_at AS occurred_at FROM board_version_embeds UNION ALL SELECT board_id, id, (CASE WHEN (reason = 'revoked') THEN owner_id END), reason, retired_at FROM board_version_embeds WHERE (retired_at IS NOT NULL);
CREATE VIEW board_live_embed_audit AS SELECT board_id, id AS publication_id, owner_id AS actor_id, 'published' AS event, created_at AS occurred_at FROM board_live_embeds UNION ALL SELECT board_id, id, (CASE WHEN (reason = 'revoked') THEN owner_id END), reason, retired_at FROM board_live_embeds WHERE (retired_at IS NOT NULL);
CREATE FUNCTION workshop_timer_insert_phase_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.ends_at IS NOT NULL) THEN
  INSERT INTO workshop_timer_phases (board_id, token) VALUES (NEW.board_id, lower(cv_hex(cv_randomblob(16)))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER workshop_timer_insert_phase AFTER INSERT ON workshop_timers FOR EACH ROW EXECUTE FUNCTION workshop_timer_insert_phase_fn();
CREATE FUNCTION workshop_timer_replace_phase_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM workshop_timer_phases WHERE (board_id = NEW.board_id);
  INSERT INTO workshop_timer_phases (board_id, token) SELECT NEW.board_id, lower(cv_hex(cv_randomblob(16))) WHERE (NEW.ends_at IS NOT NULL);
  RETURN NEW;
END $canevif$;
CREATE TRIGGER workshop_timer_replace_phase AFTER UPDATE OF ends_at ON workshop_timers FOR EACH ROW EXECUTE FUNCTION workshop_timer_replace_phase_fn();
CREATE FUNCTION board_version_mark_dirty_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.revision > OLD.revision) THEN
  IF (NEW.archived = 0) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_version_jobs WHERE (board_id = NEW.id))) THEN
  INSERT INTO board_version_jobs (board_id, due_at) VALUES (NEW.id, (cv_integer(cv_round((cv_unixepoch(NEW.updated_at, true) * 1000))) + 3600000)); END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_version_mark_dirty AFTER UPDATE OF revision ON boards FOR EACH ROW EXECUTE FUNCTION board_version_mark_dirty_fn();
CREATE FUNCTION board_version_archive_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.archived <> 0) THEN
  DELETE FROM board_version_jobs WHERE (board_id = NEW.id); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_version_archive AFTER UPDATE OF archived ON boards FOR EACH ROW EXECUTE FUNCTION board_version_archive_fn();
CREATE FUNCTION board_version_replays_archive_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.archived = 0) THEN
  IF (NEW.archived <> 0) THEN
  DELETE FROM board_version_replays WHERE (board_id = NEW.id); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_version_replays_archive AFTER UPDATE OF archived ON boards FOR EACH ROW EXECUTE FUNCTION board_version_replays_archive_fn();
CREATE FUNCTION retain_anonymous_note_attribution_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  INSERT INTO board_anonymous_note_attributions (board_id, object_id) SELECT NEW.board_id, cv_text((CASE WHEN cv_json_valid(creation.payload) THEN cv_json_extract(creation.payload, '$.object.id') END)) FROM board_operations AS creation WHERE ((((((creation.board_id = NEW.board_id) AND (creation.revision = NEW.revision)) AND ((CASE WHEN cv_json_valid(creation.payload) THEN cv_json_extract(creation.payload, '$.kind') END) = '"create"')) AND ((CASE WHEN cv_json_valid(creation.payload) THEN cv_json_extract(creation.payload, '$.object.type') END) = '"sticky"')) AND (cv_json_typeof((CASE WHEN cv_json_valid(creation.payload) THEN cv_json_extract(creation.payload, '$.object.id') END)) = 'text')) AND (length(cv_text((CASE WHEN cv_json_valid(creation.payload) THEN cv_json_extract(creation.payload, '$.object.id') END))) > 0)) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retain_anonymous_note_attribution AFTER INSERT ON private_workshop_anonymous_operations FOR EACH ROW EXECUTE FUNCTION retain_anonymous_note_attribution_fn();
CREATE FUNCTION respect_card_assignment_notification_opt_out_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM card_assignment_notification_opt_outs WHERE (user_id = NEW.recipient_id)) THEN
  RETURN NULL; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER respect_card_assignment_notification_opt_out BEFORE INSERT ON card_assignment_notifications FOR EACH ROW EXECUTE FUNCTION respect_card_assignment_notification_opt_out_fn();
CREATE FUNCTION discard_deleted_card_assignment_notifications_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.deleted = 1) THEN
  IF (OLD.deleted = 0) THEN
  DELETE FROM card_assignment_notifications WHERE ((board_id = NEW.board_id) AND (object_id = NEW.id)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER discard_deleted_card_assignment_notifications AFTER UPDATE OF deleted ON board_objects FOR EACH ROW EXECUTE FUNCTION discard_deleted_card_assignment_notifications_fn();
CREATE FUNCTION discard_archived_card_assignment_notifications_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.archived <> 0) THEN
  IF (OLD.archived = 0) THEN
  DELETE FROM card_assignment_notifications WHERE (board_id = NEW.id); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER discard_archived_card_assignment_notifications AFTER UPDATE OF archived ON boards FOR EACH ROW EXECUTE FUNCTION discard_archived_card_assignment_notifications_fn();
CREATE FUNCTION board_discovery_archive_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.archived <> 0) THEN
  IF (OLD.archived = 0) THEN
  DELETE FROM board_discovery_jobs WHERE (board_id = NEW.id); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_discovery_archive AFTER UPDATE OF archived ON boards FOR EACH ROW EXECUTE FUNCTION board_discovery_archive_fn();
CREATE FUNCTION scim_active_user_session_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM scim_directory_users WHERE ((user_id = NEW.user_id) AND (active = 0))) THEN
  PERFORM * FROM (SELECT cv_raise('SCIM account is suspended')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER scim_active_user_session BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION scim_active_user_session_fn();
CREATE FUNCTION board_version_embeds_board_changed_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((((OLD.archived = 0) AND (NEW.archived <> 0))) OR (OLD.owner_id <> NEW.owner_id)) THEN
  UPDATE board_version_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'board_changed' WHERE ((board_id = NEW.id) AND (retired_at IS NULL)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_version_embeds_board_changed AFTER UPDATE OF archived, owner_id ON boards FOR EACH ROW EXECUTE FUNCTION board_version_embeds_board_changed_fn();
CREATE FUNCTION board_version_embeds_owner_role_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.role = 'owner') THEN
  IF (NEW.role <> 'owner') THEN
  UPDATE board_version_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'owner_access' WHERE (((board_id = OLD.board_id) AND (owner_id = OLD.user_id)) AND (retired_at IS NULL)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_version_embeds_owner_role AFTER UPDATE OF role ON board_members FOR EACH ROW EXECUTE FUNCTION board_version_embeds_owner_role_fn();
CREATE FUNCTION board_version_embeds_owner_removed_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.role = 'owner') THEN
  UPDATE board_version_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'owner_access' WHERE (((board_id = OLD.board_id) AND (owner_id = OLD.user_id)) AND (retired_at IS NULL)); END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_version_embeds_owner_removed AFTER DELETE ON board_members FOR EACH ROW EXECUTE FUNCTION board_version_embeds_owner_removed_fn();
CREATE FUNCTION board_version_embeds_organization_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  UPDATE board_version_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'organization' WHERE ((board_id = NEW.board_id) AND (retired_at IS NULL));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_version_embeds_organization AFTER INSERT ON organization_boards FOR EACH ROW EXECUTE FUNCTION board_version_embeds_organization_fn();
CREATE FUNCTION board_version_embeds_owner_suspended_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.active = 1) THEN
  IF (NEW.active = 0) THEN
  UPDATE board_version_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'owner_suspended' WHERE ((owner_id = NEW.user_id) AND (retired_at IS NULL)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_version_embeds_owner_suspended AFTER UPDATE OF active ON scim_directory_users FOR EACH ROW EXECUTE FUNCTION board_version_embeds_owner_suspended_fn();
CREATE FUNCTION board_live_embeds_board_changed_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((((OLD.archived = 0) AND (NEW.archived <> 0))) OR (OLD.owner_id <> NEW.owner_id)) THEN
  UPDATE board_live_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'board_changed' WHERE ((board_id = NEW.id) AND (retired_at IS NULL)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_live_embeds_board_changed AFTER UPDATE OF archived, owner_id ON boards FOR EACH ROW EXECUTE FUNCTION board_live_embeds_board_changed_fn();
CREATE FUNCTION board_live_embeds_owner_role_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.role = 'owner') THEN
  IF (NEW.role <> 'owner') THEN
  UPDATE board_live_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'owner_access' WHERE (((board_id = OLD.board_id) AND (owner_id = OLD.user_id)) AND (retired_at IS NULL)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_live_embeds_owner_role AFTER UPDATE OF role ON board_members FOR EACH ROW EXECUTE FUNCTION board_live_embeds_owner_role_fn();
CREATE FUNCTION board_live_embeds_owner_removed_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.role = 'owner') THEN
  UPDATE board_live_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'owner_access' WHERE (((board_id = OLD.board_id) AND (owner_id = OLD.user_id)) AND (retired_at IS NULL)); END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_live_embeds_owner_removed AFTER DELETE ON board_members FOR EACH ROW EXECUTE FUNCTION board_live_embeds_owner_removed_fn();
CREATE FUNCTION board_live_embeds_organization_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  UPDATE board_live_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'organization' WHERE ((board_id = NEW.board_id) AND (retired_at IS NULL));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_live_embeds_organization AFTER INSERT ON organization_boards FOR EACH ROW EXECUTE FUNCTION board_live_embeds_organization_fn();
CREATE FUNCTION board_live_embeds_owner_suspended_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.active = 1) THEN
  IF (NEW.active = 0) THEN
  UPDATE board_live_embeds SET digest = NULL::text, retired_at = cv_integer(cv_round((cv_now(true) * 1000))), reason = 'owner_suspended' WHERE ((owner_id = NEW.user_id) AND (retired_at IS NULL)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_live_embeds_owner_suspended AFTER UPDATE OF active ON scim_directory_users FOR EACH ROW EXECUTE FUNCTION board_live_embeds_owner_suspended_fn();
CREATE FUNCTION revoke_board_read_grants_on_lifecycle_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((NEW.owner_id <> OLD.owner_id) OR (NEW.archived <> OLD.archived)) THEN
  DELETE FROM board_read_grants WHERE (board_id = NEW.id); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER revoke_board_read_grants_on_lifecycle AFTER UPDATE OF owner_id, archived ON boards FOR EACH ROW EXECUTE FUNCTION revoke_board_read_grants_on_lifecycle_fn();
CREATE FUNCTION revoke_suspended_account_board_read_grants_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.active = 0) THEN
  IF (OLD.active <> 0) THEN
  DELETE FROM board_read_grants WHERE (owner_id = NEW.user_id); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER revoke_suspended_account_board_read_grants AFTER UPDATE OF active ON scim_directory_users FOR EACH ROW EXECUTE FUNCTION revoke_suspended_account_board_read_grants_fn();
CREATE FUNCTION revoke_moved_board_read_grants_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((NEW.organization_id IS DISTINCT FROM OLD.organization_id) OR (NEW.space_id IS DISTINCT FROM OLD.space_id)) THEN
  DELETE FROM board_read_grants WHERE (board_id = NEW.board_id); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER revoke_moved_board_read_grants AFTER UPDATE OF organization_id, space_id ON organization_boards FOR EACH ROW EXECUTE FUNCTION revoke_moved_board_read_grants_fn();
CREATE FUNCTION revoke_board_note_grants_on_lifecycle_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((NEW.owner_id <> OLD.owner_id) OR (NEW.archived <> OLD.archived)) THEN
  DELETE FROM board_note_grants WHERE (board_id = NEW.id); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER revoke_board_note_grants_on_lifecycle AFTER UPDATE OF owner_id, archived ON boards FOR EACH ROW EXECUTE FUNCTION revoke_board_note_grants_on_lifecycle_fn();
CREATE FUNCTION revoke_placed_board_note_grants_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_note_grants WHERE (board_id = NEW.board_id);
  RETURN NEW;
END $canevif$;
CREATE TRIGGER revoke_placed_board_note_grants AFTER INSERT ON organization_boards FOR EACH ROW EXECUTE FUNCTION revoke_placed_board_note_grants_fn();
CREATE FUNCTION revoke_suspended_owner_board_note_grants_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.active = 0) THEN
  IF (OLD.active <> 0) THEN
  DELETE FROM board_note_grants WHERE (owner_id = NEW.user_id); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER revoke_suspended_owner_board_note_grants AFTER UPDATE OF active ON scim_directory_users FOR EACH ROW EXECUTE FUNCTION revoke_suspended_owner_board_note_grants_fn();
CREATE FUNCTION close_visitor_links_when_board_enters_organization_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_visitor_links WHERE (board_id = NEW.board_id);
  RETURN NEW;
END $canevif$;
CREATE TRIGGER close_visitor_links_when_board_enters_organization AFTER INSERT ON organization_boards FOR EACH ROW EXECUTE FUNCTION close_visitor_links_when_board_enters_organization_fn();
CREATE FUNCTION retire_organization_visitor_links_on_policy_change_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (((OLD.version IS DISTINCT FROM NEW.version) OR (OLD.mode IS DISTINCT FROM NEW.mode)) OR (OLD.allowed_label_ids IS DISTINCT FROM NEW.allowed_label_ids)) THEN
  DELETE FROM board_visitor_links WHERE (id IN (SELECT link_id FROM board_visitor_link_organizations WHERE (organization_id = OLD.organization_id))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_policy_change AFTER UPDATE OF mode, version, allowed_label_ids ON organization_visitor_link_policies FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_policy_change_fn();
CREATE FUNCTION retire_organization_visitor_links_on_policy_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_visitor_links WHERE (id IN (SELECT link_id FROM board_visitor_link_organizations WHERE (organization_id = OLD.organization_id)));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_policy_delete BEFORE DELETE ON organization_visitor_link_policies FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_policy_delete_fn();
CREATE FUNCTION retire_organization_visitor_links_on_organization_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_visitor_links WHERE (id IN (SELECT link_id FROM board_visitor_link_organizations WHERE (organization_id = OLD.id)));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_organization_delete BEFORE DELETE ON organizations FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_organization_delete_fn();
CREATE FUNCTION retire_organization_visitor_links_on_catalog_publish_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((OLD.published_version IS DISTINCT FROM NEW.published_version) OR (OLD.published IS DISTINCT FROM NEW.published)) THEN
  DELETE FROM board_visitor_links WHERE (id IN (SELECT link_id FROM board_visitor_link_organizations WHERE (organization_id = OLD.organization_id))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_catalog_publish AFTER UPDATE OF published_version, published ON organization_classifications FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_catalog_publish_fn();
CREATE FUNCTION retire_organization_visitor_links_on_catalog_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_visitor_links WHERE (id IN (SELECT link_id FROM board_visitor_link_organizations WHERE (organization_id = OLD.organization_id)));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_catalog_delete BEFORE DELETE ON organization_classifications FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_catalog_delete_fn();
CREATE FUNCTION retire_organization_visitor_links_on_classificatio_v6a95i() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_visitor_links WHERE ((board_id = NEW.board_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations)));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_classification_insert AFTER INSERT ON board_classifications FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_classificatio_v6a95i();
CREATE FUNCTION retire_organization_visitor_links_on_classificatio_5aol3a() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((OLD.version IS DISTINCT FROM NEW.version) OR (OLD.label_id IS DISTINCT FROM NEW.label_id)) THEN
  DELETE FROM board_visitor_links WHERE ((board_id = OLD.board_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_classification_update AFTER UPDATE OF version, label_id ON board_classifications FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_classificatio_5aol3a();
CREATE FUNCTION retire_organization_visitor_links_on_classificatio_vlmaas() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_visitor_links WHERE ((board_id = OLD.board_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations)));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_classification_delete BEFORE DELETE ON board_classifications FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_classificatio_vlmaas();
CREATE FUNCTION retire_organization_visitor_links_on_automatic_flo_1utfd8m() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_visitor_links WHERE ((board_id = NEW.board_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations)));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_automatic_floor_insert AFTER INSERT ON board_automatic_classifications FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_automatic_flo_1utfd8m();
CREATE FUNCTION retire_organization_visitor_links_on_automatic_flo_14xtp6e() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.base_label_id IS DISTINCT FROM NEW.base_label_id) THEN
  DELETE FROM board_visitor_links WHERE ((board_id = OLD.board_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_automatic_floor_update AFTER UPDATE OF base_label_id ON board_automatic_classifications FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_automatic_flo_14xtp6e();
CREATE FUNCTION retire_organization_visitor_links_on_automatic_flo_1v8redw() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_visitor_links WHERE ((board_id = OLD.board_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations)));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_automatic_floor_delete BEFORE DELETE ON board_automatic_classifications FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_automatic_flo_1v8redw();
CREATE FUNCTION retire_organization_visitor_links_on_board_move_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((OLD.organization_id IS DISTINCT FROM NEW.organization_id) OR (OLD.space_id IS DISTINCT FROM NEW.space_id)) THEN
  DELETE FROM board_visitor_links WHERE (board_id = OLD.board_id); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_board_move AFTER UPDATE OF organization_id, space_id ON organization_boards FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_board_move_fn();
CREATE FUNCTION retire_organization_visitor_links_on_board_detach_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_visitor_links WHERE (board_id = OLD.board_id);
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_board_detach BEFORE DELETE ON organization_boards FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_board_detach_fn();
CREATE FUNCTION retire_organization_visitor_links_on_organization__1u4rb87() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_visitor_links WHERE ((owner_id = OLD.user_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations WHERE (organization_id = OLD.organization_id))));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_organization__1hj2nwl BEFORE DELETE ON organization_members FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_organization__1u4rb87();
CREATE FUNCTION retire_organization_visitor_links_on_organization__fjitve() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((OLD.user_id IS DISTINCT FROM NEW.user_id) OR (OLD.organization_id IS DISTINCT FROM NEW.organization_id)) THEN
  DELETE FROM board_visitor_links WHERE ((owner_id = OLD.user_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations WHERE (organization_id = OLD.organization_id)))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_organization__1s7tjxn AFTER UPDATE OF user_id, organization_id ON organization_members FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_organization__fjitve();
CREATE FUNCTION retire_organization_visitor_links_on_board_owner_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.role = 'owner') THEN
  DELETE FROM board_visitor_links WHERE ((board_id = OLD.board_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations))); END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_board_owner_delete BEFORE DELETE ON board_members FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_board_owner_delete_fn();
CREATE FUNCTION retire_organization_visitor_links_on_board_owner_change_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.role = 'owner') THEN
  IF ((((OLD.role IS DISTINCT FROM NEW.role) OR (OLD.user_id IS DISTINCT FROM NEW.user_id)) OR (OLD.board_id IS DISTINCT FROM NEW.board_id))) THEN
  DELETE FROM board_visitor_links WHERE ((board_id = OLD.board_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations))); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_board_owner_change AFTER UPDATE OF role, user_id, board_id ON board_members FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_board_owner_change_fn();
CREATE FUNCTION retire_organization_visitor_links_on_board_archive_11sj4yl() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((NEW.archived = 1) OR (OLD.owner_id IS DISTINCT FROM NEW.owner_id)) THEN
  DELETE FROM board_visitor_links WHERE ((board_id = OLD.id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_board_archive_1m2a4og AFTER UPDATE OF archived, owner_id ON boards FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_board_archive_11sj4yl();
CREATE FUNCTION retire_organization_visitor_links_on_account_suspension_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.active = 1) THEN
  IF (NEW.active = 0) THEN
  DELETE FROM board_visitor_links WHERE ((owner_id = NEW.user_id) AND (id IN (SELECT link_id FROM board_visitor_link_organizations))); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_organization_visitor_links_on_account_suspension AFTER UPDATE OF active ON scim_directory_users FOR EACH ROW EXECUTE FUNCTION retire_organization_visitor_links_on_account_suspension_fn();
CREATE FUNCTION retire_last_note_editor_on_replacement_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((NEW.deleted = 1) OR (OLD.created_revision <> NEW.created_revision)) THEN
  DELETE FROM board_note_last_editor_proofs WHERE ((board_id = NEW.board_id) AND (object_id = NEW.id));
  DELETE FROM board_note_last_editor_badges WHERE ((board_id = NEW.board_id) AND (object_id = NEW.id)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retire_last_note_editor_on_replacement AFTER UPDATE OF deleted, created_revision ON board_objects FOR EACH ROW EXECUTE FUNCTION retire_last_note_editor_on_replacement_fn();
CREATE FUNCTION forget_unattested_member_note_editor_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  cv_new_payload := cv_parsed_if_valid(NEW.payload);
  IF (CASE WHEN cv_json_valid(NEW.payload) THEN ((nullif(cv_new_payload #> '{kind}', 'null') = '"update"') AND (((((((((((((((cv_new_payload #> '{patch,text}') IS NOT NULL) OR ((cv_new_payload #> '{patch,fill}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,color}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,stroke}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,strokeWidth}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,textColor}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,fontSize}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,fontWeight}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,fontStyle}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,textAlign}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,opacity}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,tags}') IS NOT NULL)) OR ((cv_new_payload #> '{richTextHash}') IS NOT NULL)))) ELSE false END) THEN
  DELETE FROM board_note_last_editor_proofs WHERE (((board_id = NEW.board_id) AND (object_id = (cv_new_payload #>> '{objectId}'))) AND (through_revision < NEW.revision)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER forget_unattested_member_note_editor AFTER INSERT ON board_operations FOR EACH ROW EXECUTE FUNCTION forget_unattested_member_note_editor_fn();
CREATE FUNCTION forget_unattested_visitor_note_editor_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  cv_new_payload := cv_parsed_if_valid(NEW.payload);
  IF (CASE WHEN cv_json_valid(NEW.payload) THEN ((nullif(cv_new_payload #> '{kind}', 'null') = '"update"') AND (((((((((((((((cv_new_payload #> '{patch,text}') IS NOT NULL) OR ((cv_new_payload #> '{patch,fill}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,color}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,stroke}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,strokeWidth}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,textColor}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,fontSize}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,fontWeight}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,fontStyle}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,textAlign}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,opacity}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,tags}') IS NOT NULL)) OR ((cv_new_payload #> '{visitorRichText}') IS NOT NULL)))) ELSE false END) THEN
  DELETE FROM board_note_last_editor_proofs WHERE (((board_id = NEW.board_id) AND (object_id = NEW.object_id)) AND (through_revision < NEW.revision)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER forget_unattested_visitor_note_editor AFTER INSERT ON board_visitor_operations FOR EACH ROW EXECUTE FUNCTION forget_unattested_visitor_note_editor_fn();
CREATE FUNCTION forget_unattested_note_outline_or_sketch_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_old_payload jsonb; cv_new_payload jsonb;
BEGIN
  IF (OLD.deleted = 0) THEN
  IF (NEW.deleted = 0) THEN
  IF (OLD.created_revision = NEW.created_revision) THEN
  cv_old_payload := cv_parsed(OLD.payload);
  IF (nullif(cv_old_payload #> '{type}', 'null') = '"sticky"') THEN
  cv_new_payload := cv_parsed(NEW.payload);
  IF (nullif(cv_new_payload #> '{type}', 'null') = '"sticky"') THEN
  IF ((((((nullif(cv_old_payload #> '{shape}', 'null') IS NOT DISTINCT FROM '"ellipse"')))::integer::bigint <> (((nullif(cv_new_payload #> '{shape}', 'null') IS NOT DISTINCT FROM '"ellipse"')))::integer::bigint) OR (((nullif(cv_old_payload #> '{stickySketch}', 'null')) IS DISTINCT FROM (nullif(cv_new_payload #> '{stickySketch}', 'null')) AND cv_json_differs(OLD.payload, '$.stickySketch', NEW.payload, '$.stickySketch'))))) THEN
  DELETE FROM board_note_last_editor_proofs WHERE ((board_id = NEW.board_id) AND (object_id = NEW.id)); END IF; END IF; END IF; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER forget_unattested_note_outline_or_sketch AFTER UPDATE OF payload ON board_objects FOR EACH ROW EXECUTE FUNCTION forget_unattested_note_outline_or_sketch_fn();
CREATE FUNCTION board_sticky_reactions_end_incarnation_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM board_sticky_reactions AS r WHERE ((r.board_id = OLD.board_id) AND (r.object_id = OLD.id))) THEN
  cv_new_payload := cv_parsed(NEW.payload);
  IF ((((NEW.deleted <> 0) OR (NEW.created_revision <> OLD.created_revision)) OR (nullif(cv_new_payload #> '{type}', 'null') IS DISTINCT FROM '"sticky"'))) THEN
  DELETE FROM board_sticky_reactions WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_sticky_reactions_end_incarnation AFTER UPDATE OF deleted, created_revision, payload ON board_objects FOR EACH ROW EXECUTE FUNCTION board_sticky_reactions_end_incarnation_fn();
CREATE FUNCTION facilitator_lock_claim_checked_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (EXISTS (SELECT 1 FROM board_facilitator_locks WHERE ((board_id = NEW.board_id) AND (object_id = NEW.object_id))) OR (NOT EXISTS (SELECT 1 FROM board_objects AS object INNER JOIN boards AS board ON (board.id = object.board_id) WHERE ((((((object.board_id = NEW.board_id) AND (object.id = NEW.object_id)) AND (object.deleted = 0)) AND (object.created_revision = NEW.created_revision)) AND (board.archived = 0)) AND (CASE WHEN cv_json_valid(object.payload) THEN ((((cv_json_type(object.payload, '$.locked') = 'true') AND (cv_json_extract(object.payload, '$.type') IN ('"sticky"', '"text"', '"ellipse"'))) AND (COALESCE(cv_json_type(object.payload, '$.frameParentId'), 'null') = 'null')) AND (COALESCE(cv_json_type(object.payload, '$.groupId'), 'null') = 'null')) ELSE false END))))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_facilitator_lock_target')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER facilitator_lock_claim_checked BEFORE INSERT ON board_facilitator_locks FOR EACH ROW EXECUTE FUNCTION facilitator_lock_claim_checked_fn();
CREATE FUNCTION facilitator_lock_claim_immutable_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  PERFORM * FROM (SELECT cv_raise('monapp_facilitator_lock_immutable')) AS controle;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER facilitator_lock_claim_immutable BEFORE UPDATE ON board_facilitator_locks FOR EACH ROW EXECUTE FUNCTION facilitator_lock_claim_immutable_fn();
CREATE FUNCTION facilitator_lock_object_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (EXISTS (SELECT 1 FROM board_facilitator_locks WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id))) OR EXISTS (SELECT 1 FROM board_facilitator_locks WHERE ((board_id = NEW.board_id) AND (object_id = NEW.id)))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_facilitator_lock')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER facilitator_lock_object_update BEFORE UPDATE ON board_objects FOR EACH ROW EXECUTE FUNCTION facilitator_lock_object_update_fn();
CREATE FUNCTION facilitator_lock_object_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_facilitator_locks WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_facilitator_lock')) AS controle; END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER facilitator_lock_object_delete BEFORE DELETE ON board_objects FOR EACH ROW EXECUTE FUNCTION facilitator_lock_object_delete_fn();
CREATE FUNCTION facilitator_lock_object_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_facilitator_locks WHERE ((board_id = NEW.board_id) AND (object_id = NEW.id))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_facilitator_lock')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER facilitator_lock_object_insert BEFORE INSERT ON board_objects FOR EACH ROW EXECUTE FUNCTION facilitator_lock_object_insert_fn();
CREATE FUNCTION board_workshop_tools_guard_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM board_workshop_tools AS t WHERE t.board_id = NEW.board_id AND t.active = 1) THEN RETURN NEW; END IF;
  cv_new_payload := cv_parsed(NEW.payload);
  IF EXISTS (SELECT 1 FROM board_workshop_tools AS t INNER JOIN boards AS b ON (b.id = t.board_id) WHERE ((((t.board_id = NEW.board_id) AND (t.active = 1)) AND (NEW.user_id <> b.owner_id)) AND (((((nullif(cv_new_payload #> '{kind}', 'null') = '"create"') AND (((((t.images = 0) AND (nullif(cv_new_payload #> '{object,type}', 'null') = '"image"'))) OR (((t.drawing = 0) AND (nullif(cv_new_payload #> '{object,type}', 'null') = '"pen"'))))))) OR (((((t.images = 0) AND (nullif(cv_new_payload #> '{kind}', 'null') = '"update"')) AND ((cv_new_payload #> '{patch,url}') IS NOT NULL)) AND EXISTS (SELECT 1 FROM board_objects AS o WHERE ((((o.board_id = NEW.board_id) AND (o.id = (cv_new_payload #>> '{objectId}'))) AND (o.deleted = 0)) AND (cv_json_extract(o.payload, '$.type') = '"image"'))))))))) THEN
  PERFORM * FROM (SELECT cv_raise('workshop_tool_restricted')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_workshop_tools_guard BEFORE INSERT ON board_operations FOR EACH ROW EXECUTE FUNCTION board_workshop_tools_guard_fn();
CREATE FUNCTION board_workshop_shape_tools_guard_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM board_workshop_tools AS t WHERE t.board_id = NEW.board_id AND t.active = 1) THEN RETURN NEW; END IF;
  cv_new_payload := cv_parsed(NEW.payload);
  IF (nullif(cv_new_payload #> '{kind}', 'null') = '"create"') THEN
  IF (cv_json_raw(cv_new_payload #> '{object,type}', NEW.payload, '$.object.type') IN ('"rect"', '"ellipse"', '"line"', '"arrow"', '"connector"')) THEN
  IF EXISTS (SELECT 1 FROM board_workshop_tools AS t INNER JOIN boards AS b ON (b.id = t.board_id) WHERE ((((t.board_id = NEW.board_id) AND (t.active = 1)) AND (t.shapes = 0)) AND (NEW.user_id <> b.owner_id))) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_workshop_shape_copies AS c WHERE (((((c.board_id = NEW.board_id) AND (c.user_id = NEW.user_id)) AND (c.request_id = NEW.operation_id)) AND (c.revision = NEW.revision)) AND (c.object_id = (cv_new_payload #>> '{object,id}'))))) THEN
  PERFORM * FROM (SELECT cv_raise('workshop_tool_restricted')) AS controle; END IF; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_workshop_shape_tools_guard BEFORE INSERT ON board_operations FOR EACH ROW EXECUTE FUNCTION board_workshop_shape_tools_guard_fn();
CREATE FUNCTION capture_board_read_grant_revision_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.feed_start_revision IS NULL) THEN
  UPDATE board_read_grants SET feed_start_revision = (SELECT revision FROM boards WHERE (id = NEW.board_id)) WHERE (id = NEW.id); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER capture_board_read_grant_revision AFTER INSERT ON board_read_grants FOR EACH ROW EXECUTE FUNCTION capture_board_read_grant_revision_fn();
CREATE FUNCTION board_table_rows_invalidate_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  UPDATE board_table_row_layouts SET active = 0 WHERE (((board_id = OLD.board_id) AND (object_id = OLD.object_id)) AND (active = 1));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_table_rows_invalidate AFTER UPDATE ON board_table_fields FOR EACH ROW EXECUTE FUNCTION board_table_rows_invalidate_fn();
CREATE FUNCTION remove_deleted_card_assignee_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.deleted = 1) THEN
  IF (OLD.deleted = 0) THEN
  DELETE FROM board_card_assignees WHERE ((board_id = NEW.board_id) AND (object_id = NEW.id)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER remove_deleted_card_assignee AFTER UPDATE OF deleted ON board_objects FOR EACH ROW EXECUTE FUNCTION remove_deleted_card_assignee_fn();
CREATE FUNCTION board_object_preimages_added_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  PERFORM cv_tally();
  UPDATE board_object_recovery_totals SET item_count = (item_count + 1), bytes = (bytes + NEW.byte_count) WHERE (id = 1);
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_object_preimages_added AFTER INSERT ON board_object_preimages FOR EACH ROW EXECUTE FUNCTION board_object_preimages_added_fn();
CREATE FUNCTION board_object_preimages_removed_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  PERFORM cv_tally();
  UPDATE board_object_recovery_totals SET item_count = (item_count - 1), bytes = (bytes - OLD.byte_count) WHERE (id = 1);
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_object_preimages_removed AFTER DELETE ON board_object_preimages FOR EACH ROW EXECUTE FUNCTION board_object_preimages_removed_fn();
CREATE FUNCTION board_document_suggestions_clear_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((((OLD.deleted = 0) AND (NEW.deleted = 1))) OR (OLD.created_revision <> NEW.created_revision)) THEN
  DELETE FROM board_document_suggestions WHERE ((board_id = NEW.board_id) AND (object_id = NEW.id)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_document_suggestions_clear AFTER UPDATE OF deleted, created_revision ON board_objects FOR EACH ROW EXECUTE FUNCTION board_document_suggestions_clear_fn();
CREATE FUNCTION board_presenter_notes_discard_deleted_frame_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.deleted = 0) THEN
  IF (NEW.deleted = 1) THEN
  DELETE FROM board_presenter_notes WHERE ((board_id = OLD.board_id) AND (frame_id = OLD.id)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presenter_notes_discard_deleted_frame AFTER UPDATE OF deleted ON board_objects FOR EACH ROW EXECUTE FUNCTION board_presenter_notes_discard_deleted_frame_fn();
CREATE FUNCTION board_presenter_note_cuts_discard_archived_board_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.archived <> 0) THEN
  IF (OLD.archived = 0) THEN
  DELETE FROM board_presenter_note_cuts WHERE (board_id = OLD.id); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presenter_note_cuts_discard_archived_board AFTER UPDATE OF archived ON boards FOR EACH ROW EXECUTE FUNCTION board_presenter_note_cuts_discard_archived_board_fn();
CREATE FUNCTION board_outline_guard_legacy_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NOT EXISTS (SELECT 1 FROM board_presentation_outline_paragraph_writes WHERE (board_id = OLD.board_id))) THEN
  IF EXISTS (SELECT 1 FROM LATERAL cv_json_each(OLD.steps) AS json_each WHERE (cv_json_extract(cv_text(value), '$.kind') = '"text"')) THEN
  PERFORM * FROM (SELECT cv_raise('presentation_outline_paragraph_client_required')) AS controle; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_outline_guard_legacy_update BEFORE UPDATE OF steps ON board_presentation_outlines FOR EACH ROW EXECUTE FUNCTION board_outline_guard_legacy_update_fn();
CREATE FUNCTION board_outline_guard_legacy_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM boards WHERE (id = OLD.board_id)) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_presentation_outline_paragraph_writes WHERE (board_id = OLD.board_id))) THEN
  IF EXISTS (SELECT 1 FROM LATERAL cv_json_each(OLD.steps) AS json_each WHERE (cv_json_extract(cv_text(value), '$.kind') = '"text"')) THEN
  PERFORM * FROM (SELECT cv_raise('presentation_outline_paragraph_client_required')) AS controle; END IF; END IF; END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_outline_guard_legacy_delete BEFORE DELETE ON board_presentation_outlines FOR EACH ROW EXECUTE FUNCTION board_outline_guard_legacy_delete_fn();
CREATE FUNCTION board_outline_guard_frame_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NOT EXISTS (SELECT 1 FROM board_presentation_outline_frame_writes WHERE (board_id = OLD.board_id))) THEN
  IF EXISTS (SELECT 1 FROM LATERAL cv_json_each(OLD.steps) AS json_each WHERE (cv_json_extract(cv_text(value), '$.kind') = '"frame"')) THEN
  PERFORM * FROM (SELECT cv_raise('presentation_outline_frame_client_required')) AS controle; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_outline_guard_frame_update BEFORE UPDATE ON board_presentation_outlines FOR EACH ROW EXECUTE FUNCTION board_outline_guard_frame_update_fn();
CREATE FUNCTION board_outline_guard_frame_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM boards WHERE (id = OLD.board_id)) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_presentation_outline_frame_writes WHERE (board_id = OLD.board_id))) THEN
  IF EXISTS (SELECT 1 FROM LATERAL cv_json_each(OLD.steps) AS json_each WHERE (cv_json_extract(cv_text(value), '$.kind') = '"frame"')) THEN
  PERFORM * FROM (SELECT cv_raise('presentation_outline_frame_client_required')) AS controle; END IF; END IF; END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_outline_guard_frame_delete BEFORE DELETE ON board_presentation_outlines FOR EACH ROW EXECUTE FUNCTION board_outline_guard_frame_delete_fn();
CREATE FUNCTION board_outline_guard_frame_replace_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NOT EXISTS (SELECT 1 FROM board_presentation_outline_frame_writes WHERE (board_id = NEW.board_id))) THEN
  IF EXISTS (SELECT 1 FROM board_presentation_outlines AS plan CROSS JOIN LATERAL cv_json_each(plan.steps) AS step WHERE ((plan.board_id = NEW.board_id) AND (cv_json_extract(cv_text(step.value), '$.kind') = '"frame"'))) THEN
  PERFORM * FROM (SELECT cv_raise('presentation_outline_frame_client_required')) AS controle; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_outline_guard_frame_replace BEFORE INSERT ON board_presentation_outlines FOR EACH ROW EXECUTE FUNCTION board_outline_guard_frame_replace_fn();
CREATE FUNCTION board_outline_instructions_discard_unpinned_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_outline_instructions WHERE ((board_id = NEW.board_id) AND ((object_id, generation) NOT IN (SELECT cv_json_text(cv_text(value), '$.id'), cv_number(cv_json_text(cv_text(value), '$.generation')) FROM LATERAL cv_json_each(NEW.steps) AS json_each)));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_outline_instructions_discard_unpinned AFTER UPDATE OF steps ON board_presentation_outlines FOR EACH ROW EXECUTE FUNCTION board_outline_instructions_discard_unpinned_fn();
CREATE FUNCTION board_outline_instructions_discard_deleted_object_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((((OLD.deleted = 0) AND (NEW.deleted = 1))) OR (NEW.created_revision <> OLD.created_revision)) THEN
  DELETE FROM board_outline_instructions WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_outline_instructions_discard_deleted_object AFTER UPDATE OF deleted, created_revision ON board_objects FOR EACH ROW EXECUTE FUNCTION board_outline_instructions_discard_deleted_object_fn();
CREATE FUNCTION board_outline_titles_discard_unpinned_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_outline_titles WHERE ((board_id = NEW.board_id) AND ((object_id, generation) NOT IN (SELECT cv_json_text(cv_text(value), '$.id'), cv_number(cv_json_text(cv_text(value), '$.generation')) FROM LATERAL cv_json_each(NEW.steps) AS json_each)));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_outline_titles_discard_unpinned AFTER UPDATE OF steps ON board_presentation_outlines FOR EACH ROW EXECUTE FUNCTION board_outline_titles_discard_unpinned_fn();
CREATE FUNCTION board_outline_titles_discard_deleted_object_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((((OLD.deleted = 0) AND (NEW.deleted = 1))) OR (NEW.created_revision <> OLD.created_revision)) THEN
  DELETE FROM board_outline_titles WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_outline_titles_discard_deleted_object AFTER UPDATE OF deleted, created_revision ON board_objects FOR EACH ROW EXECUTE FUNCTION board_outline_titles_discard_deleted_object_fn();
CREATE FUNCTION board_frame_stages_protect_frame_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.deleted = 0) THEN
  IF (NEW.deleted = 1) THEN
  PERFORM * FROM (SELECT cv_raise('Reveal or clear the prepared frame before deletion') WHERE EXISTS (SELECT 1 FROM board_frame_stages WHERE (((board_id = OLD.board_id) AND (frame_id = OLD.id)) AND (note_count > 0)))) AS controle;
  DELETE FROM board_frame_stages WHERE (((board_id = OLD.board_id) AND (frame_id = OLD.id)) AND (note_count = 0)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_frame_stages_protect_frame BEFORE UPDATE OF deleted ON board_objects FOR EACH ROW EXECUTE FUNCTION board_frame_stages_protect_frame_fn();
CREATE FUNCTION board_attachments_free_deleted_blob_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.blob_id IS NOT NULL) THEN
  DELETE FROM board_attachment_blobs WHERE ((id = OLD.blob_id) AND (NOT EXISTS (SELECT 1 FROM board_attachments WHERE (blob_id = OLD.blob_id)))); END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_attachments_free_deleted_blob AFTER DELETE ON board_attachments FOR EACH ROW EXECUTE FUNCTION board_attachments_free_deleted_blob_fn();
CREATE FUNCTION board_attachments_free_removed_blob_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.blob_id IS NOT NULL) THEN
  IF (NEW.blob_id IS DISTINCT FROM OLD.blob_id) THEN
  DELETE FROM board_attachment_blobs WHERE ((id = OLD.blob_id) AND (NOT EXISTS (SELECT 1 FROM board_attachments WHERE (blob_id = OLD.blob_id)))); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_attachments_free_removed_blob AFTER UPDATE OF blob_id ON board_attachments FOR EACH ROW EXECUTE FUNCTION board_attachments_free_removed_blob_fn();
CREATE FUNCTION board_attachment_transcripts_purge_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.blob_id IS NOT NULL) THEN
  IF (NEW.blob_id IS NULL) THEN
  DELETE FROM board_attachment_transcripts WHERE ((board_id = NEW.board_id) AND (attachment_id = NEW.id)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_attachment_transcripts_purge AFTER UPDATE OF blob_id ON board_attachments FOR EACH ROW EXECUTE FUNCTION board_attachment_transcripts_purge_fn();
CREATE FUNCTION board_retention_archive_changed_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.archived <> OLD.archived) THEN
  IF (((NEW.archived = 1) OR (OLD.archived = 1))) THEN
  INSERT INTO board_retention_holds (board_id, organization_id, held_at, version) SELECT board_id, organization_id, NULL::bigint, 1 FROM organization_boards WHERE (board_id = NEW.id) ON CONFLICT (board_id) DO UPDATE SET version = (board_retention_holds.version + 1) WHERE (board_retention_holds.organization_id = excluded.organization_id); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_retention_archive_changed AFTER UPDATE OF archived ON boards FOR EACH ROW EXECUTE FUNCTION board_retention_archive_changed_fn();
CREATE FUNCTION retention_hold_boards_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_retention_holds AS h WHERE ((h.board_id = OLD.id) AND (h.held_at IS NOT NULL))) THEN
  PERFORM * FROM (SELECT cv_raise('board_retention_hold')) AS controle; END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retention_hold_boards_delete BEFORE DELETE ON boards FOR EACH ROW EXECUTE FUNCTION retention_hold_boards_delete_fn();
CREATE FUNCTION retention_hold_board_attachments_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_retention_holds AS h WHERE ((h.board_id = OLD.board_id) AND (h.held_at IS NOT NULL))) THEN
  PERFORM * FROM (SELECT cv_raise('board_retention_hold')) AS controle; END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retention_hold_board_attachments_delete BEFORE DELETE ON board_attachments FOR EACH ROW EXECUTE FUNCTION retention_hold_board_attachments_delete_fn();
CREATE FUNCTION retention_hold_board_versions_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_retention_holds AS h WHERE ((h.board_id = OLD.board_id) AND (h.held_at IS NOT NULL))) THEN
  PERFORM * FROM (SELECT cv_raise('board_retention_hold')) AS controle; END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retention_hold_board_versions_delete BEFORE DELETE ON board_versions FOR EACH ROW EXECUTE FUNCTION retention_hold_board_versions_delete_fn();
CREATE FUNCTION retention_hold_board_auto_versions_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_retention_holds AS h WHERE ((h.board_id = OLD.board_id) AND (h.held_at IS NOT NULL))) THEN
  PERFORM * FROM (SELECT cv_raise('board_retention_hold')) AS controle; END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER retention_hold_board_auto_versions_delete BEFORE DELETE ON board_auto_versions FOR EACH ROW EXECUTE FUNCTION retention_hold_board_auto_versions_delete_fn();
CREATE FUNCTION retention_hold_board_attachments_blob_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_retention_holds AS h WHERE ((h.board_id = OLD.board_id) AND (h.held_at IS NOT NULL))) THEN
  IF (OLD.blob_id IS NOT NULL) THEN
  IF (NEW.blob_id IS NULL) THEN
  PERFORM * FROM (SELECT cv_raise('board_retention_hold')) AS controle; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER retention_hold_board_attachments_blob BEFORE UPDATE OF blob_id ON board_attachments FOR EACH ROW EXECUTE FUNCTION retention_hold_board_attachments_blob_fn();
CREATE FUNCTION board_synced_copy_watch_source_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  INSERT INTO board_synced_copy_source_versions (board_id, id, generation, revision) SELECT original.board_id, original.id, original.created_revision, 1 FROM board_objects AS original WHERE (((((original.board_id = NEW.source_board_id) AND (original.id = NEW.source_object_id)) AND (original.created_revision = NEW.source_generation)) AND (original.deleted = 0)) AND (CASE WHEN EXISTS (SELECT 1 FROM board_synced_copy_source_versions WHERE (((board_id = original.board_id) AND (id = original.id)) AND (generation = original.created_revision))) THEN false WHEN cv_json_valid(original.payload) THEN (cv_json_extract(original.payload, '$.type') IN ('"sticky"', '"text"', '"rect"', '"ellipse"', '"document"', '"chart"', '"code"', '"table"')) ELSE false END)) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_synced_copy_watch_source AFTER INSERT ON board_synced_copies FOR EACH ROW EXECUTE FUNCTION board_synced_copy_watch_source_fn();
CREATE FUNCTION board_synced_copy_change_source_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_old_payload jsonb; cv_new_payload jsonb;
BEGIN
  IF (NEW.deleted = 0) THEN
  IF (OLD.deleted = 0) THEN
  IF (NEW.created_revision = OLD.created_revision) THEN
  cv_old_payload := cv_parsed_if_valid(OLD.payload);
  cv_new_payload := cv_parsed_if_valid(NEW.payload);
  IF (CASE WHEN EXISTS (SELECT 1 FROM board_synced_copy_source_versions WHERE (((board_id = NEW.board_id) AND (id = NEW.id)) AND (generation = NEW.created_revision))) THEN (CASE WHEN (cv_json_valid(OLD.payload) AND cv_json_valid(NEW.payload)) THEN (((((((((((((((cv_old_payload #> '{type}') IS DISTINCT FROM (cv_new_payload #> '{type}')) OR ((cv_old_payload #> '{text}') IS DISTINCT FROM (cv_new_payload #> '{text}'))) OR ((cv_old_payload #> '{color}') IS DISTINCT FROM (cv_new_payload #> '{color}'))) OR ((cv_old_payload #> '{fill}') IS DISTINCT FROM (cv_new_payload #> '{fill}'))) OR ((cv_old_payload #> '{stroke}') IS DISTINCT FROM (cv_new_payload #> '{stroke}'))) OR ((cv_old_payload #> '{textColor}') IS DISTINCT FROM (cv_new_payload #> '{textColor}'))) OR ((cv_old_payload #> '{shape}') IS DISTINCT FROM (cv_new_payload #> '{shape}'))) OR ((cv_old_payload #> '{strokeWidth}') IS DISTINCT FROM (cv_new_payload #> '{strokeWidth}'))) OR ((cv_old_payload #> '{opacity}') IS DISTINCT FROM (cv_new_payload #> '{opacity}'))) OR ((cv_old_payload #> '{fontWeight}') IS DISTINCT FROM (cv_new_payload #> '{fontWeight}'))) OR ((cv_old_payload #> '{fontStyle}') IS DISTINCT FROM (cv_new_payload #> '{fontStyle}'))) OR ((cv_old_payload #> '{textAlign}') IS DISTINCT FROM (cv_new_payload #> '{textAlign}'))) OR ((cv_old_payload #> '{fontSize}') IS DISTINCT FROM (cv_new_payload #> '{fontSize}')))) ELSE true END) ELSE false END) THEN
  UPDATE board_synced_copy_source_versions SET revision = (revision + 1) WHERE (((board_id = NEW.board_id) AND (id = NEW.id)) AND (generation = NEW.created_revision)); END IF; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_synced_copy_change_source AFTER UPDATE OF payload ON board_objects FOR EACH ROW EXECUTE FUNCTION board_synced_copy_change_source_fn();
CREATE FUNCTION board_synced_copy_retire_source_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((NEW.deleted <> OLD.deleted) OR (NEW.created_revision <> OLD.created_revision)) THEN
  DELETE FROM board_synced_copy_source_versions WHERE (((board_id = OLD.board_id) AND (id = OLD.id)) AND (generation = OLD.created_revision)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_synced_copy_retire_source AFTER UPDATE OF deleted, created_revision ON board_objects FOR EACH ROW EXECUTE FUNCTION board_synced_copy_retire_source_fn();
CREATE FUNCTION board_activity_typed_ballot_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_value jsonb;
BEGIN
  cv_new_value := cv_parsed_if_valid(NEW.value);
  IF EXISTS (SELECT 1 FROM board_activities AS activity WHERE ((((activity.board_id = NEW.board_id) AND (activity.id = NEW.activity_id)) AND (activity.kind IN ('quiz', 'matrix', 'poll'))) AND ((((CASE WHEN ((cv_json_valid(NEW.value))::integer::bigint IS DISTINCT FROM 1) THEN false WHEN (activity.kind = 'quiz') THEN ((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'integer') AND (cv_json_comparable(NEW.value, '$') BETWEEN 1 AND cv_json_array_length(activity.settings, '$.options'))) WHEN (activity.kind = 'poll') THEN (((((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'object') AND ((SELECT count(*) FROM LATERAL cv_json_each(NEW.value) AS json_each) = 1)) AND (jsonb_typeof(cv_new_value #> '{choices}') IS NOT DISTINCT FROM 'array')) AND (cv_json_array_length(NEW.value, '$.choices') BETWEEN 1 AND cv_json_comparable(activity.settings, '$.maxSelections'))) AND (cv_json_array_length(NEW.value, '$.choices') = (SELECT count(DISTINCT choice.value) FROM LATERAL cv_json_each(NEW.value, '$.choices') AS choice WHERE ((choice.type = 'integer') AND (cv_json_order(choice.value) BETWEEN 1 AND cv_json_array_length(activity.settings, '$.options')))))) ELSE ((((((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'object') AND ((SELECT count(*) FROM LATERAL cv_json_each(NEW.value) AS json_each) = 2)) AND (cv_json_kind(cv_new_value #> '{row}') IS NOT DISTINCT FROM 'integer')) AND (cv_json_kind(cv_new_value #> '{column}') IS NOT DISTINCT FROM 'integer')) AND (cv_json_order(cv_json_raw(cv_new_value #> '{row}', NEW.value, '$.row')) BETWEEN 0 AND ((cv_json_array_length(activity.settings, '$.rows') - 1)))) AND (cv_json_order(cv_json_raw(cv_new_value #> '{column}', NEW.value, '$.column')) BETWEEN 0 AND ((cv_json_array_length(activity.settings, '$.columns') - 1)))) END)))::integer::bigint IS DISTINCT FROM (true)::integer::bigint))) THEN
  PERFORM * FROM (SELECT cv_raise('Invalid activity ballot type')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_typed_ballot_insert BEFORE INSERT ON board_activity_responses FOR EACH ROW EXECUTE FUNCTION board_activity_typed_ballot_insert_fn();
CREATE FUNCTION board_activity_typed_ballot_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_value jsonb;
BEGIN
  cv_new_value := cv_parsed_if_valid(NEW.value);
  IF EXISTS (SELECT 1 FROM board_activities AS activity WHERE ((((activity.board_id = NEW.board_id) AND (activity.id = NEW.activity_id)) AND (activity.kind IN ('quiz', 'matrix', 'poll'))) AND ((((CASE WHEN ((cv_json_valid(NEW.value))::integer::bigint IS DISTINCT FROM 1) THEN false WHEN (activity.kind = 'quiz') THEN ((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'integer') AND (cv_json_comparable(NEW.value, '$') BETWEEN 1 AND cv_json_array_length(activity.settings, '$.options'))) WHEN (activity.kind = 'poll') THEN (((((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'object') AND ((SELECT count(*) FROM LATERAL cv_json_each(NEW.value) AS json_each) = 1)) AND (jsonb_typeof(cv_new_value #> '{choices}') IS NOT DISTINCT FROM 'array')) AND (cv_json_array_length(NEW.value, '$.choices') BETWEEN 1 AND cv_json_comparable(activity.settings, '$.maxSelections'))) AND (cv_json_array_length(NEW.value, '$.choices') = (SELECT count(DISTINCT choice.value) FROM LATERAL cv_json_each(NEW.value, '$.choices') AS choice WHERE ((choice.type = 'integer') AND (cv_json_order(choice.value) BETWEEN 1 AND cv_json_array_length(activity.settings, '$.options')))))) ELSE ((((((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'object') AND ((SELECT count(*) FROM LATERAL cv_json_each(NEW.value) AS json_each) = 2)) AND (cv_json_kind(cv_new_value #> '{row}') IS NOT DISTINCT FROM 'integer')) AND (cv_json_kind(cv_new_value #> '{column}') IS NOT DISTINCT FROM 'integer')) AND (cv_json_order(cv_json_raw(cv_new_value #> '{row}', NEW.value, '$.row')) BETWEEN 0 AND ((cv_json_array_length(activity.settings, '$.rows') - 1)))) AND (cv_json_order(cv_json_raw(cv_new_value #> '{column}', NEW.value, '$.column')) BETWEEN 0 AND ((cv_json_array_length(activity.settings, '$.columns') - 1)))) END)))::integer::bigint IS DISTINCT FROM (true)::integer::bigint))) THEN
  PERFORM * FROM (SELECT cv_raise('Invalid activity ballot type')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_typed_ballot_update BEFORE UPDATE OF board_id, activity_id, value ON board_activity_responses FOR EACH ROW EXECUTE FUNCTION board_activity_typed_ballot_update_fn();
CREATE FUNCTION board_activity_typed_ballot_guest_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_value jsonb;
BEGIN
  cv_new_value := cv_parsed_if_valid(NEW.value);
  IF EXISTS (SELECT 1 FROM board_activities AS activity WHERE ((((activity.board_id = NEW.board_id) AND (activity.id = NEW.activity_id)) AND (activity.kind IN ('quiz', 'matrix', 'poll'))) AND ((((CASE WHEN ((cv_json_valid(NEW.value))::integer::bigint IS DISTINCT FROM 1) THEN false WHEN (activity.kind = 'quiz') THEN ((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'integer') AND (cv_json_comparable(NEW.value, '$') BETWEEN 1 AND cv_json_array_length(activity.settings, '$.options'))) WHEN (activity.kind = 'poll') THEN (((((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'object') AND ((SELECT count(*) FROM LATERAL cv_json_each(NEW.value) AS json_each) = 1)) AND (jsonb_typeof(cv_new_value #> '{choices}') IS NOT DISTINCT FROM 'array')) AND (cv_json_array_length(NEW.value, '$.choices') BETWEEN 1 AND cv_json_comparable(activity.settings, '$.maxSelections'))) AND (cv_json_array_length(NEW.value, '$.choices') = (SELECT count(DISTINCT choice.value) FROM LATERAL cv_json_each(NEW.value, '$.choices') AS choice WHERE ((choice.type = 'integer') AND (cv_json_order(choice.value) BETWEEN 1 AND cv_json_array_length(activity.settings, '$.options')))))) ELSE ((((((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'object') AND ((SELECT count(*) FROM LATERAL cv_json_each(NEW.value) AS json_each) = 2)) AND (cv_json_kind(cv_new_value #> '{row}') IS NOT DISTINCT FROM 'integer')) AND (cv_json_kind(cv_new_value #> '{column}') IS NOT DISTINCT FROM 'integer')) AND (cv_json_order(cv_json_raw(cv_new_value #> '{row}', NEW.value, '$.row')) BETWEEN 0 AND ((cv_json_array_length(activity.settings, '$.rows') - 1)))) AND (cv_json_order(cv_json_raw(cv_new_value #> '{column}', NEW.value, '$.column')) BETWEEN 0 AND ((cv_json_array_length(activity.settings, '$.columns') - 1)))) END)))::integer::bigint IS DISTINCT FROM (true)::integer::bigint))) THEN
  PERFORM * FROM (SELECT cv_raise('Invalid activity ballot type')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_typed_ballot_guest_insert BEFORE INSERT ON board_activity_guest_responses FOR EACH ROW EXECUTE FUNCTION board_activity_typed_ballot_guest_insert_fn();
CREATE FUNCTION board_activity_typed_ballot_guest_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_value jsonb;
BEGIN
  cv_new_value := cv_parsed_if_valid(NEW.value);
  IF EXISTS (SELECT 1 FROM board_activities AS activity WHERE ((((activity.board_id = NEW.board_id) AND (activity.id = NEW.activity_id)) AND (activity.kind IN ('quiz', 'matrix', 'poll'))) AND ((((CASE WHEN ((cv_json_valid(NEW.value))::integer::bigint IS DISTINCT FROM 1) THEN false WHEN (activity.kind = 'quiz') THEN ((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'integer') AND (cv_json_comparable(NEW.value, '$') BETWEEN 1 AND cv_json_array_length(activity.settings, '$.options'))) WHEN (activity.kind = 'poll') THEN (((((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'object') AND ((SELECT count(*) FROM LATERAL cv_json_each(NEW.value) AS json_each) = 1)) AND (jsonb_typeof(cv_new_value #> '{choices}') IS NOT DISTINCT FROM 'array')) AND (cv_json_array_length(NEW.value, '$.choices') BETWEEN 1 AND cv_json_comparable(activity.settings, '$.maxSelections'))) AND (cv_json_array_length(NEW.value, '$.choices') = (SELECT count(DISTINCT choice.value) FROM LATERAL cv_json_each(NEW.value, '$.choices') AS choice WHERE ((choice.type = 'integer') AND (cv_json_order(choice.value) BETWEEN 1 AND cv_json_array_length(activity.settings, '$.options')))))) ELSE ((((((cv_json_type(NEW.value) IS NOT DISTINCT FROM 'object') AND ((SELECT count(*) FROM LATERAL cv_json_each(NEW.value) AS json_each) = 2)) AND (cv_json_kind(cv_new_value #> '{row}') IS NOT DISTINCT FROM 'integer')) AND (cv_json_kind(cv_new_value #> '{column}') IS NOT DISTINCT FROM 'integer')) AND (cv_json_order(cv_json_raw(cv_new_value #> '{row}', NEW.value, '$.row')) BETWEEN 0 AND ((cv_json_array_length(activity.settings, '$.rows') - 1)))) AND (cv_json_order(cv_json_raw(cv_new_value #> '{column}', NEW.value, '$.column')) BETWEEN 0 AND ((cv_json_array_length(activity.settings, '$.columns') - 1)))) END)))::integer::bigint IS DISTINCT FROM (true)::integer::bigint))) THEN
  PERFORM * FROM (SELECT cv_raise('Invalid activity ballot type')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_typed_ballot_guest_update BEFORE UPDATE OF board_id, activity_id, value ON board_activity_guest_responses FOR EACH ROW EXECUTE FUNCTION board_activity_typed_ballot_guest_update_fn();
CREATE FUNCTION board_activity_close_guest_count_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_results jsonb;
BEGIN
  IF (OLD.closed_at IS NULL) THEN
  IF (NEW.closed_at IS NOT NULL) THEN
  IF EXISTS (SELECT 1 FROM board_activity_guest_responses WHERE ((board_id = OLD.board_id) AND (activity_id = OLD.id))) THEN
  cv_new_results := cv_parsed(NEW.results);
  IF (((cv_json_kind(cv_new_results #> '{responseCount}') IS DISTINCT FROM 'integer') OR (cv_json_order(cv_json_raw(cv_new_results #> '{responseCount}', NEW.results, '$.responseCount')) <> (((SELECT count(*) FROM board_activity_responses WHERE ((board_id = OLD.board_id) AND (activity_id = OLD.id))) + (SELECT count(*) FROM board_activity_guest_responses WHERE ((board_id = OLD.board_id) AND (activity_id = OLD.id)))))))) THEN
  PERFORM * FROM (SELECT cv_raise('Activity closure must count guest responses')) AS controle; END IF; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_close_guest_count BEFORE UPDATE OF closed_at ON board_activities FOR EACH ROW EXECUTE FUNCTION board_activity_close_guest_count_fn();
CREATE FUNCTION quiz_publication_member_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE (((board_id = NEW.board_id) AND (run_id = NEW.run_id)) AND (inputs_changed = 0));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER quiz_publication_member_insert AFTER INSERT ON board_presentation_quiz_members FOR EACH ROW EXECUTE FUNCTION quiz_publication_member_insert_fn();
CREATE FUNCTION quiz_publication_member_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE (((board_id = OLD.board_id) AND (run_id = OLD.run_id)) AND (inputs_changed = 0));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER quiz_publication_member_delete AFTER DELETE ON board_presentation_quiz_members FOR EACH ROW EXECUTE FUNCTION quiz_publication_member_delete_fn();
CREATE FUNCTION quiz_publication_member_change_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE (((board_id = OLD.board_id) AND (run_id = OLD.run_id)) AND (inputs_changed = 0));
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE (((board_id = NEW.board_id) AND (run_id = NEW.run_id)) AND (inputs_changed = 0));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER quiz_publication_member_change AFTER UPDATE OF pseudonym, board_id, run_id, user_id ON board_presentation_quiz_members FOR EACH ROW EXECUTE FUNCTION quiz_publication_member_change_fn();
CREATE FUNCTION quiz_publication_ballot_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_presentation_quiz_publications WHERE ((board_id = NEW.board_id) AND (inputs_changed = 0))) THEN
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE (((board_id = NEW.board_id) AND (inputs_changed = 0)) AND (run_id = (SELECT run_id FROM board_presentation_quiz_rounds WHERE ((board_id = NEW.board_id) AND (activity_id = NEW.activity_id))))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER quiz_publication_ballot_insert AFTER INSERT ON board_activity_responses FOR EACH ROW EXECUTE FUNCTION quiz_publication_ballot_insert_fn();
CREATE FUNCTION quiz_publication_ballot_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_presentation_quiz_publications WHERE ((board_id = OLD.board_id) AND (inputs_changed = 0))) THEN
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE (((board_id = OLD.board_id) AND (inputs_changed = 0)) AND (run_id = (SELECT run_id FROM board_presentation_quiz_rounds WHERE ((board_id = OLD.board_id) AND (activity_id = OLD.activity_id))))); END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER quiz_publication_ballot_delete AFTER DELETE ON board_activity_responses FOR EACH ROW EXECUTE FUNCTION quiz_publication_ballot_delete_fn();
CREATE FUNCTION quiz_publication_ballot_change_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (EXISTS (SELECT 1 FROM board_presentation_quiz_publications WHERE ((board_id = OLD.board_id) AND (inputs_changed = 0))) OR EXISTS (SELECT 1 FROM board_presentation_quiz_publications WHERE ((board_id = NEW.board_id) AND (inputs_changed = 0)))) THEN
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE (((board_id = OLD.board_id) AND (inputs_changed = 0)) AND (run_id = (SELECT run_id FROM board_presentation_quiz_rounds WHERE ((board_id = OLD.board_id) AND (activity_id = OLD.activity_id)))));
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE (((board_id = NEW.board_id) AND (inputs_changed = 0)) AND (run_id = (SELECT run_id FROM board_presentation_quiz_rounds WHERE ((board_id = NEW.board_id) AND (activity_id = NEW.activity_id))))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER quiz_publication_ballot_change AFTER UPDATE OF board_id, activity_id, user_id, value ON board_activity_responses FOR EACH ROW EXECUTE FUNCTION quiz_publication_ballot_change_fn();
CREATE FUNCTION board_activity_audience_organization_sponsor_ended_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_activity_audiences WHERE (id IN (SELECT audience_id FROM board_activity_audience_organization WHERE (sponsor_session_hash = OLD.token_hash)));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_activity_audience_organization_sponsor_ended AFTER DELETE ON sessions FOR EACH ROW EXECUTE FUNCTION board_activity_audience_organization_sponsor_ended_fn();
CREATE FUNCTION board_activity_audience_organization_catalog_changed_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.published_version IS DISTINCT FROM NEW.published_version) THEN
  DELETE FROM board_activity_audiences WHERE (id IN (SELECT audience_id FROM board_activity_audience_organization WHERE (organization_id = NEW.organization_id))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_audience_organization_catalog_changed AFTER UPDATE OF published_version ON organization_classifications FOR EACH ROW EXECUTE FUNCTION board_activity_audience_organization_catalog_changed_fn();
CREATE FUNCTION board_activity_audience_organization_classification_added_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_activity_audiences WHERE ((board_id = NEW.board_id) AND EXISTS (SELECT 1 FROM board_activity_audience_organization WHERE ((audience_id = board_activity_audiences.id) AND (organization_id = NEW.organization_id))));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_audience_organization_classification_added AFTER INSERT ON board_classifications FOR EACH ROW EXECUTE FUNCTION board_activity_audience_organization_classification_added_fn();
CREATE FUNCTION board_activity_audience_organization_classificatio_1i9og5g() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.version IS DISTINCT FROM NEW.version) THEN
  DELETE FROM board_activity_audiences WHERE ((board_id = NEW.board_id) AND EXISTS (SELECT 1 FROM board_activity_audience_organization WHERE ((audience_id = board_activity_audiences.id) AND (organization_id = NEW.organization_id)))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_audience_organization_classification_changed AFTER UPDATE OF version ON board_classifications FOR EACH ROW EXECUTE FUNCTION board_activity_audience_organization_classificatio_1i9og5g();
CREATE FUNCTION board_activity_audience_organization_attached_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_activity_audiences WHERE (board_id = NEW.board_id);
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_audience_organization_attached AFTER INSERT ON organization_boards FOR EACH ROW EXECUTE FUNCTION board_activity_audience_organization_attached_fn();
CREATE FUNCTION board_activity_audience_organization_moved_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((OLD.organization_id IS DISTINCT FROM NEW.organization_id) OR (OLD.space_id IS DISTINCT FROM NEW.space_id)) THEN
  DELETE FROM board_activity_audiences WHERE (board_id = NEW.board_id); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_audience_organization_moved AFTER UPDATE OF organization_id, space_id ON organization_boards FOR EACH ROW EXECUTE FUNCTION board_activity_audience_organization_moved_fn();
CREATE FUNCTION board_activity_audience_organization_detached_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_activity_audiences WHERE (board_id = OLD.board_id);
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_activity_audience_organization_detached AFTER DELETE ON organization_boards FOR EACH ROW EXECUTE FUNCTION board_activity_audience_organization_detached_fn();
CREATE FUNCTION board_activity_responses_quiz_deadline_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_presentation_quiz_rounds AS round INNER JOIN board_activities AS question ON ((question.board_id = round.board_id) AND (question.id = round.activity_id)) WHERE ((((round.board_id = NEW.board_id) AND (round.activity_id = NEW.activity_id)) AND (round.duration_seconds IS NOT NULL)) AND (cv_integer(cv_round((cv_now(true) * 1000))) >= ((question.opened_at + ((round.duration_seconds * 1000))))))) THEN
  PERFORM * FROM (SELECT cv_raise('Presentation quiz deadline reached')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_responses_quiz_deadline_insert BEFORE INSERT ON board_activity_responses FOR EACH ROW EXECUTE FUNCTION board_activity_responses_quiz_deadline_insert_fn();
CREATE FUNCTION board_activity_responses_quiz_deadline_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_presentation_quiz_rounds AS round INNER JOIN board_activities AS question ON ((question.board_id = round.board_id) AND (question.id = round.activity_id)) WHERE ((((round.board_id = NEW.board_id) AND (round.activity_id = NEW.activity_id)) AND (round.duration_seconds IS NOT NULL)) AND (cv_integer(cv_round((cv_now(true) * 1000))) >= ((question.opened_at + ((round.duration_seconds * 1000))))))) THEN
  PERFORM * FROM (SELECT cv_raise('Presentation quiz deadline reached')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_responses_quiz_deadline_update BEFORE UPDATE ON board_activity_responses FOR EACH ROW EXECUTE FUNCTION board_activity_responses_quiz_deadline_update_fn();
CREATE FUNCTION board_activity_guest_responses_quiz_deadline_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_presentation_quiz_rounds AS round INNER JOIN board_activities AS question ON ((question.board_id = round.board_id) AND (question.id = round.activity_id)) WHERE ((((round.board_id = NEW.board_id) AND (round.activity_id = NEW.activity_id)) AND (round.duration_seconds IS NOT NULL)) AND (cv_integer(cv_round((cv_now(true) * 1000))) >= ((question.opened_at + ((round.duration_seconds * 1000))))))) THEN
  PERFORM * FROM (SELECT cv_raise('Presentation quiz deadline reached')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_guest_responses_quiz_deadline_insert BEFORE INSERT ON board_activity_guest_responses FOR EACH ROW EXECUTE FUNCTION board_activity_guest_responses_quiz_deadline_insert_fn();
CREATE FUNCTION board_activity_guest_responses_quiz_deadline_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_presentation_quiz_rounds AS round INNER JOIN board_activities AS question ON ((question.board_id = round.board_id) AND (question.id = round.activity_id)) WHERE ((((round.board_id = NEW.board_id) AND (round.activity_id = NEW.activity_id)) AND (round.duration_seconds IS NOT NULL)) AND (cv_integer(cv_round((cv_now(true) * 1000))) >= ((question.opened_at + ((round.duration_seconds * 1000))))))) THEN
  PERFORM * FROM (SELECT cv_raise('Presentation quiz deadline reached')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_guest_responses_quiz_deadline_update BEFORE UPDATE ON board_activity_guest_responses FOR EACH ROW EXECUTE FUNCTION board_activity_guest_responses_quiz_deadline_update_fn();
CREATE FUNCTION board_presentation_quiz_members_deadline_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_presentation_quiz_rounds AS round INNER JOIN board_activities AS question ON ((question.board_id = round.board_id) AND (question.id = round.activity_id)) WHERE (((((round.board_id = NEW.board_id) AND (round.run_id = NEW.run_id)) AND (round.duration_seconds IS NOT NULL)) AND (question.closed_at IS NULL)) AND (cv_integer(cv_round((cv_now(true) * 1000))) >= ((question.opened_at + ((round.duration_seconds * 1000))))))) THEN
  PERFORM * FROM (SELECT cv_raise('Presentation quiz deadline reached')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_members_deadline BEFORE INSERT ON board_presentation_quiz_members FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_members_deadline_fn();
CREATE FUNCTION board_activity_responses_quiz_speed_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  INSERT INTO board_presentation_quiz_ballot_speed (board_id, run_id, activity_id, user_id, version, speed_points) SELECT NEW.board_id, round.run_id, NEW.activity_id, NEW.user_id, NEW.version, (500 + (((500 * (CASE WHEN 0 IS NULL OR (CASE WHEN ((round.duration_seconds * 1000)) IS NULL OR (((question.opened_at + ((round.duration_seconds * 1000)))) - cv_integer(cv_round((cv_now(true) * 1000)))) IS NULL THEN NULL ELSE LEAST(((round.duration_seconds * 1000)), (((question.opened_at + ((round.duration_seconds * 1000)))) - cv_integer(cv_round((cv_now(true) * 1000))))) END) IS NULL THEN NULL ELSE GREATEST(0, (CASE WHEN ((round.duration_seconds * 1000)) IS NULL OR (((question.opened_at + ((round.duration_seconds * 1000)))) - cv_integer(cv_round((cv_now(true) * 1000)))) IS NULL THEN NULL ELSE LEAST(((round.duration_seconds * 1000)), (((question.opened_at + ((round.duration_seconds * 1000)))) - cv_integer(cv_round((cv_now(true) * 1000))))) END)) END))) / ((round.duration_seconds * 1000)))) FROM board_presentation_quiz_rounds AS round INNER JOIN board_activities AS question ON ((question.board_id = round.board_id) AND (question.id = round.activity_id)) INNER JOIN board_presentation_quizzes AS run ON ((run.board_id = round.board_id) AND (run.id = round.run_id)) INNER JOIN board_presentation_quiz_members AS member ON (((member.board_id = round.board_id) AND (member.run_id = round.run_id)) AND (member.user_id = NEW.user_id)) WHERE ((((round.board_id = NEW.board_id) AND (round.activity_id = NEW.activity_id)) AND (round.speed_bonus = 1)) AND (run.status = 'draft')) ON CONFLICT (board_id, activity_id, user_id) DO UPDATE SET version = excluded.version, speed_points = excluded.speed_points;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_responses_quiz_speed_insert AFTER INSERT ON board_activity_responses FOR EACH ROW EXECUTE FUNCTION board_activity_responses_quiz_speed_insert_fn();
CREATE FUNCTION board_activity_responses_quiz_speed_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.version IS DISTINCT FROM OLD.version) THEN
  INSERT INTO board_presentation_quiz_ballot_speed (board_id, run_id, activity_id, user_id, version, speed_points) SELECT NEW.board_id, round.run_id, NEW.activity_id, NEW.user_id, NEW.version, (500 + (((500 * (CASE WHEN 0 IS NULL OR (CASE WHEN ((round.duration_seconds * 1000)) IS NULL OR (((question.opened_at + ((round.duration_seconds * 1000)))) - cv_integer(cv_round((cv_now(true) * 1000)))) IS NULL THEN NULL ELSE LEAST(((round.duration_seconds * 1000)), (((question.opened_at + ((round.duration_seconds * 1000)))) - cv_integer(cv_round((cv_now(true) * 1000))))) END) IS NULL THEN NULL ELSE GREATEST(0, (CASE WHEN ((round.duration_seconds * 1000)) IS NULL OR (((question.opened_at + ((round.duration_seconds * 1000)))) - cv_integer(cv_round((cv_now(true) * 1000)))) IS NULL THEN NULL ELSE LEAST(((round.duration_seconds * 1000)), (((question.opened_at + ((round.duration_seconds * 1000)))) - cv_integer(cv_round((cv_now(true) * 1000))))) END)) END))) / ((round.duration_seconds * 1000)))) FROM board_presentation_quiz_rounds AS round INNER JOIN board_activities AS question ON ((question.board_id = round.board_id) AND (question.id = round.activity_id)) INNER JOIN board_presentation_quizzes AS run ON ((run.board_id = round.board_id) AND (run.id = round.run_id)) INNER JOIN board_presentation_quiz_members AS member ON (((member.board_id = round.board_id) AND (member.run_id = round.run_id)) AND (member.user_id = NEW.user_id)) WHERE ((((round.board_id = NEW.board_id) AND (round.activity_id = NEW.activity_id)) AND (round.speed_bonus = 1)) AND (run.status = 'draft')) ON CONFLICT (board_id, activity_id, user_id) DO UPDATE SET version = excluded.version, speed_points = excluded.speed_points; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_activity_responses_quiz_speed_update AFTER UPDATE OF version ON board_activity_responses FOR EACH ROW EXECUTE FUNCTION board_activity_responses_quiz_speed_update_fn();
CREATE FUNCTION presentation_quiz_speed_publication_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.status = 'draft') THEN
  IF (NEW.status = 'published') THEN
  IF (NEW.score_version IS DISTINCT FROM 1) THEN
  IF EXISTS (SELECT 1 FROM board_presentation_quiz_rounds WHERE (((board_id = OLD.board_id) AND (run_id = OLD.id)) AND (speed_bonus = 1))) THEN
  PERFORM * FROM (SELECT cv_raise('Presentation quiz requires speed scoring')) AS controle; END IF; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER presentation_quiz_speed_publication BEFORE UPDATE OF status ON board_presentation_quizzes FOR EACH ROW EXECUTE FUNCTION presentation_quiz_speed_publication_fn();
CREATE FUNCTION presentation_quiz_speed_purge_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.status = 'draft') THEN
  IF (NEW.status IN ('published', 'abandoned')) THEN
  DELETE FROM board_presentation_quiz_ballot_speed WHERE ((board_id = NEW.board_id) AND (run_id = NEW.id)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER presentation_quiz_speed_purge AFTER UPDATE OF status ON board_presentation_quizzes FOR EACH ROW EXECUTE FUNCTION presentation_quiz_speed_purge_fn();
CREATE FUNCTION quiz_publication_speed_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE ((((board_id = NEW.board_id) AND (run_id = NEW.run_id)) AND (inputs_changed = 0)) AND EXISTS (SELECT 1 FROM board_presentation_quizzes WHERE (((board_id = NEW.board_id) AND (id = NEW.run_id)) AND (status = 'draft'))));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER quiz_publication_speed_insert AFTER INSERT ON board_presentation_quiz_ballot_speed FOR EACH ROW EXECUTE FUNCTION quiz_publication_speed_insert_fn();
CREATE FUNCTION quiz_publication_speed_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE ((((board_id = OLD.board_id) AND (run_id = OLD.run_id)) AND (inputs_changed = 0)) AND EXISTS (SELECT 1 FROM board_presentation_quizzes WHERE (((board_id = OLD.board_id) AND (id = OLD.run_id)) AND (status = 'draft'))));
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE ((((board_id = NEW.board_id) AND (run_id = NEW.run_id)) AND (inputs_changed = 0)) AND EXISTS (SELECT 1 FROM board_presentation_quizzes WHERE (((board_id = NEW.board_id) AND (id = NEW.run_id)) AND (status = 'draft'))));
  RETURN NEW;
END $canevif$;
CREATE TRIGGER quiz_publication_speed_update AFTER UPDATE ON board_presentation_quiz_ballot_speed FOR EACH ROW EXECUTE FUNCTION quiz_publication_speed_update_fn();
CREATE FUNCTION quiz_publication_speed_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE ((((board_id = OLD.board_id) AND (run_id = OLD.run_id)) AND (inputs_changed = 0)) AND EXISTS (SELECT 1 FROM board_presentation_quizzes WHERE (((board_id = OLD.board_id) AND (id = OLD.run_id)) AND (status = 'draft'))));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER quiz_publication_speed_delete AFTER DELETE ON board_presentation_quiz_ballot_speed FOR EACH ROW EXECUTE FUNCTION quiz_publication_speed_delete_fn();
CREATE FUNCTION board_presentation_quiz_guest_ballot_speed_sealed_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.publication_key IS NULL) THEN
  IF (NEW.publication_key IS NOT NULL) THEN
  DELETE FROM board_presentation_quiz_guest_ballot_speed WHERE ((board_id = NEW.board_id) AND (run_id = NEW.run_id)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_speed_sealed AFTER UPDATE OF publication_key ON board_presentation_quiz_guest_cohorts FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_speed_sealed_fn();
CREATE FUNCTION board_presentation_quiz_guest_ballot_speed_abandoned_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.status = 'abandoned') THEN
  DELETE FROM board_presentation_quiz_guest_ballot_speed WHERE ((board_id = NEW.board_id) AND (run_id = NEW.id)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_speed_abandoned AFTER UPDATE OF status ON board_presentation_quizzes FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_speed_abandoned_fn();
CREATE FUNCTION board_presentation_quiz_guest_ballot_speed_grant_retired_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_presentation_quiz_guest_ballot_speed WHERE ((board_id = OLD.board_id) AND (run_id = (SELECT run_id FROM board_presentation_quiz_guest_cohorts WHERE ((grant_id = OLD.id) AND (board_id = OLD.board_id)))));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_speed_grant_retired BEFORE DELETE ON board_activity_audiences FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_speed_grant_retired_fn();
CREATE FUNCTION board_presentation_quiz_guest_ballot_speed_cohort_retired_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_presentation_quiz_guest_ballot_speed WHERE ((board_id = OLD.board_id) AND (run_id = OLD.run_id));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_speed_cohort_retired BEFORE DELETE ON board_presentation_quiz_guest_cohorts FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_speed_cohort_retired_fn();
CREATE FUNCTION board_presentation_quiz_guest_enrollment_deadline_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_presentation_quiz_guest_cohorts AS cohort INNER JOIN board_activity_audiences AS "grant" ON (("grant".id = cohort.grant_id) AND ("grant".board_id = cohort.board_id)) INNER JOIN board_presentation_quiz_rounds AS round ON (((round.board_id = cohort.board_id) AND (round.run_id = cohort.run_id)) AND (round.activity_id = "grant".activity_id)) INNER JOIN board_activities AS question ON ((question.board_id = round.board_id) AND (question.id = round.activity_id)) WHERE (((((cohort.board_id = NEW.board_id) AND (cohort.run_id = NEW.run_id)) AND (round.duration_seconds IS NOT NULL)) AND (question.closed_at IS NULL)) AND (cv_integer(cv_round((cv_now(true) * 1000))) >= (question.opened_at + (round.duration_seconds * 1000))))) THEN
  PERFORM * FROM (SELECT cv_raise('Presentation quiz deadline reached')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_enrollment_deadline BEFORE INSERT ON board_presentation_quiz_guest_enrollments FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_enrollment_deadline_fn();
CREATE FUNCTION board_presentation_quiz_guest_ballot_bundles_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (((false OR (NOT EXISTS (SELECT 1 FROM board_presentation_quiz_guest_cohorts AS cohort INNER JOIN board_presentation_quizzes AS run ON ((run.board_id = cohort.board_id) AND (run.id = cohort.run_id)) WHERE ((((cohort.board_id = NEW.board_id) AND (cohort.run_id = NEW.run_id)) AND (cohort.publication_key IS NULL)) AND (run.status <> 'abandoned'))))) OR ((SELECT (((count(*) <= 20) AND (count(*) = count(DISTINCT key))))::integer::bigint FROM LATERAL cv_json_each(convert_from(NEW.payload, 'UTF8')) AS jsonb_each) IS DISTINCT FROM (true)::integer::bigint)) OR EXISTS (SELECT 1 FROM LATERAL cv_json_each(convert_from(NEW.payload, 'UTF8')) AS proof WHERE (((1)) <> 0 AND (((((((proof.type <> 'array') OR (cv_json_array_length(cv_text(proof.value)) <> 2)) OR ((((((length(cv_text(proof.key)) BETWEEN 1 AND 128) AND (cv_glob('[A-Za-z0-9]', cv_substr(cv_text(proof.key), 1, 1)))) AND (NOT cv_glob('*[^A-Za-z0-9_.:-]*', cv_text(proof.key))))))::integer::bigint IS DISTINCT FROM (true)::integer::bigint)) OR (((((cv_json_type(cv_text(proof.value), '$[0]') = 'integer') AND (cv_json_comparable(cv_text(proof.value), '$[0]') > 0))))::integer::bigint IS DISTINCT FROM (true)::integer::bigint)) OR (((((cv_json_type(cv_text(proof.value), '$[1]') = 'integer') AND (((cv_json_comparable(cv_text(proof.value), '$[1]') = 0) OR (cv_json_comparable(cv_text(proof.value), '$[1]') BETWEEN 500 AND 1000))))))::integer::bigint IS DISTINCT FROM (true)::integer::bigint)) OR (NOT EXISTS (SELECT 1 FROM board_activity_guest_responses AS ballot INNER JOIN board_presentation_quiz_rounds AS round ON ((round.board_id = ballot.board_id) AND (round.activity_id = ballot.activity_id)) WHERE ((((((ballot.board_id = NEW.board_id) AND (ballot.activity_id = cv_text(proof.key))) AND (ballot.participant_id = NEW.participant_id)) AND (round.run_id = NEW.run_id)) AND (round.speed_bonus = 1)) AND (ballot.version >= cv_json_comparable(cv_text(proof.value), '$[0]')))))))))) THEN
  PERFORM * FROM (SELECT cv_raise('Invalid guest quiz proof bundle')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_bundles_insert BEFORE INSERT ON board_presentation_quiz_guest_ballot_bundles FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_bundles_insert_fn();
CREATE FUNCTION board_presentation_quiz_guest_ballot_bundles_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((((((NEW.board_id <> OLD.board_id) OR (NEW.run_id <> OLD.run_id)) OR (NEW.participant_id <> OLD.participant_id)) OR (NOT EXISTS (SELECT 1 FROM board_presentation_quiz_guest_cohorts AS cohort INNER JOIN board_presentation_quizzes AS run ON ((run.board_id = cohort.board_id) AND (run.id = cohort.run_id)) WHERE ((((cohort.board_id = NEW.board_id) AND (cohort.run_id = NEW.run_id)) AND (cohort.publication_key IS NULL)) AND (run.status <> 'abandoned'))))) OR ((SELECT (((count(*) <= 20) AND (count(*) = count(DISTINCT key))))::integer::bigint FROM LATERAL cv_json_each(convert_from(NEW.payload, 'UTF8')) AS jsonb_each) IS DISTINCT FROM (true)::integer::bigint)) OR EXISTS (SELECT 1 FROM LATERAL cv_json_each(convert_from(NEW.payload, 'UTF8')) AS proof WHERE (((proof.value IS DISTINCT FROM cv_json_extract(convert_from(OLD.payload, 'UTF8'), (('$."' || cv_text(proof.key)) || '"')))) AND (((((((proof.type <> 'array') OR (cv_json_array_length(cv_text(proof.value)) <> 2)) OR ((((((length(cv_text(proof.key)) BETWEEN 1 AND 128) AND (cv_glob('[A-Za-z0-9]', cv_substr(cv_text(proof.key), 1, 1)))) AND (NOT cv_glob('*[^A-Za-z0-9_.:-]*', cv_text(proof.key))))))::integer::bigint IS DISTINCT FROM (true)::integer::bigint)) OR (((((cv_json_type(cv_text(proof.value), '$[0]') = 'integer') AND (cv_json_comparable(cv_text(proof.value), '$[0]') > 0))))::integer::bigint IS DISTINCT FROM (true)::integer::bigint)) OR (((((cv_json_type(cv_text(proof.value), '$[1]') = 'integer') AND (((cv_json_comparable(cv_text(proof.value), '$[1]') = 0) OR (cv_json_comparable(cv_text(proof.value), '$[1]') BETWEEN 500 AND 1000))))))::integer::bigint IS DISTINCT FROM (true)::integer::bigint)) OR (NOT EXISTS (SELECT 1 FROM board_activity_guest_responses AS ballot INNER JOIN board_presentation_quiz_rounds AS round ON ((round.board_id = ballot.board_id) AND (round.activity_id = ballot.activity_id)) WHERE ((((((ballot.board_id = NEW.board_id) AND (ballot.activity_id = cv_text(proof.key))) AND (ballot.participant_id = NEW.participant_id)) AND (round.run_id = NEW.run_id)) AND (round.speed_bonus = 1)) AND (ballot.version >= cv_json_comparable(cv_text(proof.value), '$[0]')))))))))) THEN
  PERFORM * FROM (SELECT cv_raise('Invalid guest quiz proof bundle')) AS controle; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_bundles_update BEFORE UPDATE ON board_presentation_quiz_guest_ballot_bundles FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_bundles_update_fn();
CREATE FUNCTION board_presentation_quiz_guest_ballot_bundles_ballo_avljid() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  UPDATE board_presentation_quiz_guest_ballot_bundles SET payload = convert_to(cv_json_remove(convert_from(payload, 'UTF8'), (('$."' || OLD.activity_id) || '"')), 'UTF8') WHERE (((board_id = OLD.board_id) AND (participant_id = OLD.participant_id)) AND (cv_json_type(convert_from(payload, 'UTF8'), (('$."' || OLD.activity_id) || '"')) IS NOT NULL));
  DELETE FROM board_presentation_quiz_guest_ballot_bundles WHERE (((board_id = OLD.board_id) AND (participant_id = OLD.participant_id)) AND (payload = convert_to('{}', 'UTF8')));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_bundles_ballot_deleted AFTER DELETE ON board_activity_guest_responses FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_bundles_ballo_avljid();
CREATE FUNCTION board_presentation_quiz_guest_ballot_bundles_ballot_moved_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF ((((NEW.board_id <> OLD.board_id) OR (NEW.activity_id <> OLD.activity_id)) OR (NEW.participant_id <> OLD.participant_id))) THEN
  IF EXISTS (SELECT 1 FROM board_presentation_quiz_guest_ballot_bundles WHERE (((board_id = OLD.board_id) AND (participant_id = OLD.participant_id)) AND (cv_json_type(convert_from(payload, 'UTF8'), (('$."' || OLD.activity_id) || '"')) IS NOT NULL))) THEN
  PERFORM * FROM (SELECT cv_raise('Guest quiz proof bundle references this ballot')) AS controle; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_bundles_ballot_moved BEFORE UPDATE OF board_id, activity_id, participant_id ON board_activity_guest_responses FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_bundles_ballot_moved_fn();
CREATE FUNCTION board_presentation_quiz_guest_ballot_bundles_sealed_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.publication_key IS NULL) THEN
  IF (NEW.publication_key IS NOT NULL) THEN
  DELETE FROM board_presentation_quiz_guest_ballot_bundles WHERE ((board_id = NEW.board_id) AND (run_id = NEW.run_id)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_bundles_sealed AFTER UPDATE OF publication_key ON board_presentation_quiz_guest_cohorts FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_bundles_sealed_fn();
CREATE FUNCTION board_presentation_quiz_guest_ballot_bundles_abandoned_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NEW.status = 'abandoned') THEN
  DELETE FROM board_presentation_quiz_guest_ballot_bundles WHERE ((board_id = NEW.board_id) AND (run_id = NEW.id)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_bundles_abandoned AFTER UPDATE OF status ON board_presentation_quizzes FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_bundles_abandoned_fn();
CREATE FUNCTION board_presentation_quiz_guest_ballot_bundles_grant_1lq91h() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_presentation_quiz_guest_ballot_bundles WHERE ((board_id = OLD.board_id) AND (run_id = (SELECT run_id FROM board_presentation_quiz_guest_cohorts WHERE ((grant_id = OLD.id) AND (board_id = OLD.board_id)))));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_bundles_grant_retired BEFORE DELETE ON board_activity_audiences FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_bundles_grant_1lq91h();
CREATE FUNCTION board_presentation_quiz_guest_ballot_bundles_cohor_ij4pvo() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  DELETE FROM board_presentation_quiz_guest_ballot_bundles WHERE ((board_id = OLD.board_id) AND (run_id = OLD.run_id));
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_presentation_quiz_guest_ballot_bundles_cohort_retired BEFORE DELETE ON board_presentation_quiz_guest_cohorts FOR EACH ROW EXECUTE FUNCTION board_presentation_quiz_guest_ballot_bundles_cohor_ij4pvo();
CREATE FUNCTION board_rich_text_require_update_permit_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb; cv_old_payload jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM board_rich_text AS r WHERE (((r.board_id = OLD.board_id) AND (r.object_id = OLD.id)) AND (r.created_revision = OLD.created_revision))) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_rich_text_permits AS p WHERE ((p.board_id = OLD.board_id) AND (p.object_id = OLD.id)))) THEN
  cv_new_payload := cv_parsed(NEW.payload);
  cv_old_payload := cv_parsed(OLD.payload);
  PERFORM * FROM (SELECT (CASE WHEN ((((((NEW.deleted IS DISTINCT FROM OLD.deleted) OR (NEW.created_revision IS DISTINCT FROM OLD.created_revision)) OR (NEW.board_id IS DISTINCT FROM OLD.board_id)) OR (NEW.id IS DISTINCT FROM OLD.id)) OR (((nullif(cv_new_payload #> '{text}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{text}', 'null')) AND cv_json_differs(NEW.payload, '$.text', OLD.payload, '$.text')))) OR (((nullif(cv_new_payload #> '{type}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{type}', 'null')) AND cv_json_differs(NEW.payload, '$.type', OLD.payload, '$.type')))) THEN cv_raise('board_rich_text_permit_required') END)) AS controle; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_rich_text_require_update_permit BEFORE UPDATE OF payload, created_revision, deleted, board_id, id ON board_objects FOR EACH ROW EXECUTE FUNCTION board_rich_text_require_update_permit_fn();
CREATE FUNCTION board_rich_text_require_delete_permit_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_rich_text AS r WHERE (((r.board_id = OLD.board_id) AND (r.object_id = OLD.id)) AND (r.created_revision = OLD.created_revision))) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_rich_text_permits AS p WHERE ((p.board_id = OLD.board_id) AND (p.object_id = OLD.id)))) THEN
  PERFORM * FROM (SELECT cv_raise('board_rich_text_permit_required')) AS controle; END IF; END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_rich_text_require_delete_permit BEFORE DELETE ON board_objects FOR EACH ROW EXECUTE FUNCTION board_rich_text_require_delete_permit_fn();
CREATE FUNCTION board_rich_cell_require_object_update_permit_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb; cv_old_payload jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM board_rich_table_cells AS r WHERE (((r.board_id = OLD.board_id) AND (r.object_id = OLD.id)) AND (r.created_revision = OLD.created_revision))) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_rich_text_permits AS p WHERE ((p.board_id = OLD.board_id) AND (p.object_id = OLD.id)))) THEN
  cv_new_payload := cv_parsed(NEW.payload);
  cv_old_payload := cv_parsed(OLD.payload);
  IF (((((((NEW.deleted IS DISTINCT FROM OLD.deleted) OR (NEW.created_revision IS DISTINCT FROM OLD.created_revision)) OR (NEW.board_id IS DISTINCT FROM OLD.board_id)) OR (NEW.id IS DISTINCT FROM OLD.id)) OR (((nullif(cv_new_payload #> '{text}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{text}', 'null')) AND cv_json_differs(NEW.payload, '$.text', OLD.payload, '$.text')))) OR (((nullif(cv_new_payload #> '{type}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{type}', 'null')) AND cv_json_differs(NEW.payload, '$.type', OLD.payload, '$.type'))))) THEN
  PERFORM * FROM (SELECT cv_raise('board_rich_cell_permit_required')) AS controle; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_rich_cell_require_object_update_permit BEFORE UPDATE OF payload, created_revision, deleted, board_id, id ON board_objects FOR EACH ROW EXECUTE FUNCTION board_rich_cell_require_object_update_permit_fn();
CREATE FUNCTION board_rich_cell_require_object_delete_permit_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_rich_table_cells AS r WHERE (((r.board_id = OLD.board_id) AND (r.object_id = OLD.id)) AND (r.created_revision = OLD.created_revision))) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_rich_text_permits AS p WHERE ((p.board_id = OLD.board_id) AND (p.object_id = OLD.id)))) THEN
  PERFORM * FROM (SELECT cv_raise('board_rich_cell_permit_required')) AS controle; END IF; END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_rich_cell_require_object_delete_permit BEFORE DELETE ON board_objects FOR EACH ROW EXECUTE FUNCTION board_rich_cell_require_object_delete_permit_fn();
CREATE FUNCTION board_rich_cell_require_layout_update_permit_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_rich_table_cells AS r WHERE (((r.board_id = OLD.board_id) AND (r.object_id = OLD.object_id)) AND (r.created_revision = OLD.created_revision))) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_rich_text_permits AS p WHERE ((p.board_id = OLD.board_id) AND (p.object_id = OLD.object_id)))) THEN
  PERFORM * FROM (SELECT cv_raise('board_rich_cell_permit_required')) AS controle; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_rich_cell_require_layout_update_permit BEFORE UPDATE ON board_table_fields FOR EACH ROW EXECUTE FUNCTION board_rich_cell_require_layout_update_permit_fn();
CREATE FUNCTION board_rich_cell_require_layout_delete_permit_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_rich_table_cells AS r WHERE (((r.board_id = OLD.board_id) AND (r.object_id = OLD.object_id)) AND (r.created_revision = OLD.created_revision))) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_rich_text_permits AS p WHERE ((p.board_id = OLD.board_id) AND (p.object_id = OLD.object_id)))) THEN
  PERFORM * FROM (SELECT cv_raise('board_rich_cell_permit_required')) AS controle; END IF; END IF;
  RETURN OLD;
END $canevif$;
CREATE TRIGGER board_rich_cell_require_layout_delete_permit BEFORE DELETE ON board_table_fields FOR EACH ROW EXECUTE FUNCTION board_rich_cell_require_layout_delete_permit_fn();
CREATE FUNCTION board_image_crops_replace_after_url_write_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  cv_new_payload := cv_parsed_if_valid(NEW.payload);
  IF (CASE WHEN cv_json_valid(NEW.payload) THEN ((nullif(cv_new_payload #> '{kind}', 'null') = '"update"') AND ((cv_new_payload #> '{patch,url}') IS NOT NULL)) ELSE false END) THEN
  DELETE FROM board_image_crops WHERE ((board_id = NEW.board_id) AND (object_id = (cv_new_payload #>> '{objectId}'))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_image_crops_replace_after_url_write AFTER INSERT ON board_operations FOR EACH ROW EXECUTE FUNCTION board_image_crops_replace_after_url_write_fn();
CREATE FUNCTION board_image_edit_stamp_after_write_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  cv_new_payload := cv_parsed_if_valid(NEW.payload);
  IF (CASE WHEN cv_json_valid(NEW.payload) THEN ((nullif(cv_new_payload #> '{kind}', 'null') = '"update"') AND ((((((((((((cv_new_payload #> '{patch,url}') IS NOT NULL) OR ((cv_new_payload #> '{patch,x}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,y}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,w}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,h}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,locked}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,groupId}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,frameParentId}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,opacity}') IS NOT NULL)) OR ((cv_new_payload #> '{patch,type}') IS NOT NULL)))) ELSE false END) THEN
  INSERT INTO board_image_edit_stamps (board_id, object_id, generation, revision) SELECT board_id, id, created_revision, NEW.revision FROM board_objects WHERE ((((board_id = NEW.board_id) AND (id = (cv_new_payload #>> '{objectId}'))) AND (deleted = 0)) AND (cv_json_extract(payload, '$.type') = '"image"')) ON CONFLICT (board_id, object_id) DO UPDATE SET generation = excluded.generation, revision = excluded.revision; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_image_edit_stamp_after_write AFTER INSERT ON board_operations FOR EACH ROW EXECUTE FUNCTION board_image_edit_stamp_after_write_fn();
CREATE FUNCTION board_image_crops_invalidate_incarnation_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM board_image_crops WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id))) THEN
  cv_new_payload := cv_parsed_if_valid(NEW.payload);
  IF ((((NEW.created_revision IS DISTINCT FROM OLD.created_revision) OR (NEW.deleted <> 0)) OR (CASE WHEN cv_json_valid(NEW.payload) THEN (nullif(cv_new_payload #> '{type}', 'null') IS DISTINCT FROM '"image"') ELSE true END))) THEN
  DELETE FROM board_image_crops WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_image_crops_invalidate_incarnation AFTER UPDATE OF created_revision, deleted, payload ON board_objects FOR EACH ROW EXECUTE FUNCTION board_image_crops_invalidate_incarnation_fn();
CREATE FUNCTION board_image_edit_stamp_invalidate_incarnation_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM board_image_edit_stamps WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id))) THEN
  cv_new_payload := cv_parsed_if_valid(NEW.payload);
  IF ((((NEW.created_revision IS DISTINCT FROM OLD.created_revision) OR (NEW.deleted <> 0)) OR (CASE WHEN cv_json_valid(NEW.payload) THEN (nullif(cv_new_payload #> '{type}', 'null') IS DISTINCT FROM '"image"') ELSE true END))) THEN
  DELETE FROM board_image_edit_stamps WHERE ((board_id = OLD.board_id) AND (object_id = OLD.id)); END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_image_edit_stamp_invalidate_incarnation AFTER UPDATE OF created_revision, deleted, payload ON board_objects FOR EACH ROW EXECUTE FUNCTION board_image_edit_stamp_invalidate_incarnation_fn();
CREATE FUNCTION board_grid_area_require_insert_permit_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_new_payload jsonb;
BEGIN
  IF (NEW.deleted = 0) THEN
  cv_new_payload := cv_parsed(NEW.payload);
  IF (((jsonb_typeof(cv_new_payload #> '{gridArea}') = 'object') OR (((jsonb_typeof(cv_new_payload #> '{frameParentId}') = 'string') AND EXISTS (SELECT 1 FROM board_objects AS f WHERE ((((f.board_id = NEW.board_id) AND (f.id = (cv_new_payload #>> '{frameParentId}'))) AND (f.deleted = 0)) AND (jsonb_typeof(cv_parsed(f.payload) -> 'gridArea') = 'object'))))))) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_grid_area_permits AS p WHERE ((p.board_id = NEW.board_id) AND (p.object_id = NEW.id)))) THEN
  PERFORM * FROM (SELECT cv_raise('board_grid_area_permit_required')) AS controle; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_grid_area_require_insert_permit BEFORE INSERT ON board_objects FOR EACH ROW EXECUTE FUNCTION board_grid_area_require_insert_permit_fn();
CREATE FUNCTION board_grid_area_require_update_permit_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_old_payload jsonb; cv_new_payload jsonb;
BEGIN
  IF (NOT (OLD.payload ~ 'gridArea|frameParentId|\\u' OR NEW.payload ~ 'gridArea|frameParentId|\\u')) OR EXISTS (SELECT 1 FROM board_grid_area_permits AS p WHERE p.board_id = OLD.board_id AND p.object_id = OLD.id) THEN RETURN NEW; END IF;
  cv_old_payload := cv_parsed(OLD.payload);
  cv_new_payload := cv_parsed(NEW.payload);
  IF (((((OLD.deleted = 0) AND (((jsonb_typeof(cv_old_payload #> '{gridArea}') = 'object') OR (((jsonb_typeof(cv_old_payload #> '{frameParentId}') = 'string') AND EXISTS (SELECT 1 FROM board_objects AS f WHERE ((((f.board_id = OLD.board_id) AND (f.id = (cv_old_payload #>> '{frameParentId}'))) AND (f.deleted = 0)) AND (jsonb_typeof(cv_parsed(f.payload) -> 'gridArea') = 'object'))))))))) OR (((NEW.deleted = 0) AND (((jsonb_typeof(cv_new_payload #> '{gridArea}') = 'object') OR (((jsonb_typeof(cv_new_payload #> '{frameParentId}') = 'string') AND EXISTS (SELECT 1 FROM board_objects AS f WHERE ((((f.board_id = NEW.board_id) AND (f.id = (cv_new_payload #>> '{frameParentId}'))) AND (f.deleted = 0)) AND (jsonb_typeof(cv_parsed(f.payload) -> 'gridArea') = 'object'))))))))))) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_grid_area_permits AS p WHERE ((p.board_id = OLD.board_id) AND (p.object_id = OLD.id)))) THEN
  PERFORM * FROM (SELECT (CASE WHEN (((((((((((((NEW.deleted IS DISTINCT FROM OLD.deleted) OR (NEW.created_revision IS DISTINCT FROM OLD.created_revision)) OR (NEW.board_id IS DISTINCT FROM OLD.board_id)) OR (NEW.id IS DISTINCT FROM OLD.id)) OR (((nullif(cv_new_payload #> '{type}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{type}', 'null')) AND cv_json_differs(NEW.payload, '$.type', OLD.payload, '$.type')))) OR (((nullif(cv_new_payload #> '{x}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{x}', 'null')) AND cv_json_differs(NEW.payload, '$.x', OLD.payload, '$.x')))) OR (((nullif(cv_new_payload #> '{y}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{y}', 'null')) AND cv_json_differs(NEW.payload, '$.y', OLD.payload, '$.y')))) OR (((nullif(cv_new_payload #> '{w}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{w}', 'null')) AND cv_json_differs(NEW.payload, '$.w', OLD.payload, '$.w')))) OR (((nullif(cv_new_payload #> '{h}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{h}', 'null')) AND cv_json_differs(NEW.payload, '$.h', OLD.payload, '$.h')))) OR (((nullif(cv_new_payload #> '{rotation}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{rotation}', 'null')) AND cv_json_differs(NEW.payload, '$.rotation', OLD.payload, '$.rotation')))) OR (((nullif(cv_new_payload #> '{frameParentId}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{frameParentId}', 'null')) AND cv_json_differs(NEW.payload, '$.frameParentId', OLD.payload, '$.frameParentId')))) OR (((nullif(cv_new_payload #> '{groupId}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{groupId}', 'null')) AND cv_json_differs(NEW.payload, '$.groupId', OLD.payload, '$.groupId')))) OR (((nullif(cv_new_payload #> '{gridArea}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{gridArea}', 'null')) AND cv_json_differs(NEW.payload, '$.gridArea', OLD.payload, '$.gridArea')))) THEN cv_raise('board_grid_area_permit_required') END)) AS controle; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_grid_area_require_update_permit BEFORE UPDATE OF payload, created_revision, deleted, board_id, id ON board_objects FOR EACH ROW EXECUTE FUNCTION board_grid_area_require_update_permit_fn();
CREATE FUNCTION board_grid_area_require_note_restore_permit_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (OLD.deleted = 1) THEN
  IF (NEW.deleted = 0) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_grid_area_permits AS p WHERE ((p.board_id = OLD.board_id) AND (p.object_id = OLD.id)))) THEN
  IF EXISTS (SELECT 1 FROM board_object_preimages AS r INNER JOIN board_operations AS o ON ((o.board_id = r.board_id) AND (o.revision = r.delete_revision)) WHERE (((r.board_id = OLD.board_id) AND (r.object_id = OLD.id)) AND (cv_json_comparable(o.payload, '$.gridAreaNoteUndo') IS NOT DISTINCT FROM 1))) THEN
  PERFORM * FROM (SELECT cv_raise('board_grid_area_permit_required')) AS controle; END IF; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_grid_area_require_note_restore_permit BEFORE UPDATE OF deleted ON board_objects FOR EACH ROW EXECUTE FUNCTION board_grid_area_require_note_restore_permit_fn();
CREATE FUNCTION board_shape_rotation_require_permit_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_old_payload jsonb; cv_new_payload jsonb;
BEGIN
  IF (OLD.deleted = 0) THEN
  IF (NEW.deleted = 0) THEN
  cv_old_payload := cv_parsed(OLD.payload);
  IF (nullif(cv_old_payload #> '{rotationActive}', 'null') IN ('1', 'true')) THEN
  cv_new_payload := cv_parsed(NEW.payload);
  IF (((((((((((((nullif(cv_new_payload #> '{rotation}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{rotation}', 'null')) AND cv_json_differs(NEW.payload, '$.rotation', OLD.payload, '$.rotation'))) OR (((nullif(cv_new_payload #> '{rotationActive}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{rotationActive}', 'null')) AND cv_json_differs(NEW.payload, '$.rotationActive', OLD.payload, '$.rotationActive')))) OR (((nullif(cv_new_payload #> '{type}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{type}', 'null')) AND cv_json_differs(NEW.payload, '$.type', OLD.payload, '$.type')))) OR (((nullif(cv_new_payload #> '{shape}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{shape}', 'null')) AND cv_json_differs(NEW.payload, '$.shape', OLD.payload, '$.shape')))) OR (((nullif(cv_new_payload #> '{frameParentId}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{frameParentId}', 'null')) AND cv_json_differs(NEW.payload, '$.frameParentId', OLD.payload, '$.frameParentId')))) OR (((nullif(cv_new_payload #> '{groupId}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{groupId}', 'null')) AND cv_json_differs(NEW.payload, '$.groupId', OLD.payload, '$.groupId')))) OR (((nullif(cv_new_payload #> '{mindMapParentId}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{mindMapParentId}', 'null')) AND cv_json_differs(NEW.payload, '$.mindMapParentId', OLD.payload, '$.mindMapParentId')))) OR (((nullif(cv_new_payload #> '{prototypeTargetId}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{prototypeTargetId}', 'null')) AND cv_json_differs(NEW.payload, '$.prototypeTargetId', OLD.payload, '$.prototypeTargetId')))) OR (((nullif(cv_new_payload #> '{prototypeBranch}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{prototypeBranch}', 'null')) AND cv_json_differs(NEW.payload, '$.prototypeBranch', OLD.payload, '$.prototypeBranch')))) OR (((nullif(cv_new_payload #> '{prototypeControl}', 'null')) IS DISTINCT FROM (nullif(cv_old_payload #> '{prototypeControl}', 'null')) AND cv_json_differs(NEW.payload, '$.prototypeControl', OLD.payload, '$.prototypeControl'))))) THEN
  IF (NOT EXISTS (SELECT 1 FROM board_rich_text_permits AS p WHERE ((p.board_id = OLD.board_id) AND (p.object_id = OLD.id)))) THEN
  PERFORM * FROM (SELECT cv_raise('board_shape_rotation_permit_required')) AS controle; END IF; END IF; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_shape_rotation_require_permit BEFORE UPDATE OF payload ON board_objects FOR EACH ROW EXECUTE FUNCTION board_shape_rotation_require_permit_fn();
CREATE FUNCTION board_version_route_shape_format_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF EXISTS (SELECT 1 FROM board_versions AS v INNER JOIN boards AS b ON (b.id = v.board_id) WHERE (((v.id = NEW.version_id) AND (v.board_id = NEW.board_id)) AND (CASE WHEN (b.revision = v.revision) THEN ((SELECT cv_json_extract(o.payload, '$.type') FROM board_objects AS o WHERE (((o.board_id = v.board_id) AND (o.id = NEW.object_id)) AND (o.deleted = 0))) IN ('"rect"', '"ellipse"')) ELSE EXISTS (SELECT 1 FROM LATERAL cv_json_each(v.snapshot) AS o WHERE ((cv_json_text(cv_text(o.value), '$.id') = NEW.object_id) AND (cv_json_extract(cv_text(o.value), '$.type') IN ('"rect"', '"ellipse"')))) END))) THEN
  INSERT INTO board_version_shape_rich_text (board_id, version_id, object_id, format) VALUES (NEW.board_id, NEW.version_id, NEW.object_id, NEW.format);
  DELETE FROM board_version_rich_text WHERE (((board_id = NEW.board_id) AND (version_id = NEW.version_id)) AND (object_id = NEW.object_id)); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_version_route_shape_format AFTER INSERT ON board_version_rich_text FOR EACH ROW EXECUTE FUNCTION board_version_route_shape_format_fn();
CREATE FUNCTION board_auto_version_route_shape_formats_insert_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF (NOT EXISTS (SELECT 1 FROM board_auto_version_shape_rich_text AS s WHERE (s.version_id = NEW.version_id))) THEN
  INSERT INTO board_auto_version_shape_rich_text (version_id, formats, byte_count) SELECT NEW.version_id, formats, octet_length(formats) FROM (WITH shapes AS MATERIALIZED (SELECT cv_json_extract(cv_text(o.value), '$.id') AS id FROM board_auto_versions AS v CROSS JOIN LATERAL cv_json_each(v.snapshot) AS o WHERE ((v.id = NEW.version_id) AND (cv_json_extract(cv_text(o.value), '$.type') IN ('"rect"', '"ellipse"')))) SELECT cv_json_group_array(COALESCE(cv_json(cv_text(entry.value)), 'null') ORDER BY (entry.key IS NOT NULL), cv_json_order(entry.key), cv_text(entry.key)) AS formats FROM board_auto_versions AS v INNER JOIN boards AS b ON (b.id = v.board_id) CROSS JOIN LATERAL cv_json_each(NEW.formats) AS entry WHERE ((v.id = NEW.version_id) AND (CASE WHEN (b.revision = v.revision) THEN ((SELECT cv_json_extract(o.payload, '$.type') FROM board_objects AS o WHERE (((o.board_id = v.board_id) AND (o.id = cv_json_text(cv_text(entry.value), '$.objectId'))) AND (o.deleted = 0))) IN ('"rect"', '"ellipse"')) ELSE (cv_json_extract(cv_text(entry.value), '$.objectId') IN (SELECT id FROM shapes)) END))) AS derivee223 WHERE (formats <> '[]');
  DELETE FROM board_auto_version_rich_text WHERE ((version_id = NEW.version_id) AND (cv_json_array_length(NEW.formats) = (SELECT cv_json_array_length(s.formats) FROM board_auto_version_shape_rich_text AS s WHERE (s.version_id = NEW.version_id))));
  UPDATE board_auto_version_rich_text SET (formats, byte_count) = (SELECT formats, octet_length(formats) FROM (SELECT cv_json_group_array(COALESCE(cv_json(cv_text(entry.value)), 'null') ORDER BY (entry.key IS NOT NULL), cv_json_order(entry.key), cv_text(entry.key)) AS formats FROM LATERAL cv_json_each(NEW.formats) AS entry WHERE (cv_json_extract(cv_text(entry.value), '$.objectId') NOT IN (SELECT cv_json_extract(cv_text(shape.value), '$.objectId') FROM board_auto_version_shape_rich_text AS s CROSS JOIN LATERAL cv_json_each(s.formats) AS shape WHERE (s.version_id = NEW.version_id)))) AS derivee352) WHERE ((version_id = NEW.version_id) AND EXISTS (SELECT 1 FROM board_auto_version_shape_rich_text AS s WHERE (s.version_id = NEW.version_id))); END IF;
  RETURN NEW;
END $canevif$;
CREATE TRIGGER board_auto_version_route_shape_formats_insert AFTER INSERT ON board_auto_version_rich_text FOR EACH ROW EXECUTE FUNCTION board_auto_version_route_shape_formats_insert_fn();
DO $si_absent$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'temp_private_content_with_note' AND NOT tgisinternal) THEN
EXECUTE $texte$CREATE FUNCTION temp_private_content_with_note_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF position(',private_content_with_note,' in coalesce(current_setting('cv.temps', true), '')) > 0 THEN
  IF (OLD.status = 'pending') THEN
  IF (NEW.status <> 'pending') THEN
  DELETE FROM board_objects WHERE ((board_id = (SELECT board_id FROM private_workshop_rounds WHERE (id = NEW.round_id))) AND (id = ((((('~private:' || NEW.round_id) || ':') || NEW.user_id) || ':') || NEW.id))); END IF; END IF; END IF;
  RETURN NEW;
END $canevif$$texte$;
EXECUTE $texte$CREATE TRIGGER temp_private_content_with_note AFTER UPDATE OF status ON private_workshop_notes FOR EACH ROW EXECUTE FUNCTION temp_private_content_with_note_fn()$texte$;
END IF; END $si_absent$;
DO $si_absent$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'temp_private_content_with_round' AND NOT tgisinternal) THEN
EXECUTE $texte$CREATE FUNCTION temp_private_content_with_round_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
BEGIN
  IF position(',private_content_with_round,' in coalesce(current_setting('cv.temps', true), '')) > 0 THEN
  DELETE FROM board_objects WHERE (((board_id = OLD.board_id) AND (id >= (('~private:' || OLD.id) || ':'))) AND (id < (('~private:' || OLD.id) || ';'))); END IF;
  RETURN OLD;
END $canevif$$texte$;
EXECUTE $texte$CREATE TRIGGER temp_private_content_with_round BEFORE DELETE ON private_workshop_rounds FOR EACH ROW EXECUTE FUNCTION temp_private_content_with_round_fn()$texte$;
END IF; END $si_absent$;
DO $si_absent$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'temp_object_hold_update' AND NOT tgisinternal) THEN
EXECUTE $texte$CREATE FUNCTION temp_object_hold_update_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_old_payload jsonb;
BEGIN
  IF position(',object_hold_update,' in coalesce(current_setting('cv.temps', true), '')) > 0 THEN
  IF (OLD.deleted = 0) THEN
  cv_old_payload := cv_parsed(OLD.payload);
  IF EXISTS (SELECT 1 FROM board_objects AS hold WHERE ((((((hold.board_id = OLD.board_id) AND (hold.id = (':hold:' || OLD.id))) AND (hold.deleted = 1)) AND (cv_json_comparable(hold.payload, '$.generation') = OLD.created_revision)) AND (cv_json_type(hold.payload, '$.removed') IS NULL)) AND (nullif(cv_old_payload #> '{locked}', 'null') IN ('1', 'true')))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_facilitator_lock')) AS controle; END IF; END IF; END IF;
  RETURN NEW;
END $canevif$$texte$;
EXECUTE $texte$CREATE TRIGGER temp_object_hold_update BEFORE UPDATE ON board_objects FOR EACH ROW EXECUTE FUNCTION temp_object_hold_update_fn()$texte$;
END IF; END $si_absent$;
DO $si_absent$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'temp_object_hold_delete' AND NOT tgisinternal) THEN
EXECUTE $texte$CREATE FUNCTION temp_object_hold_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $canevif$
#variable_conflict use_column
DECLARE cv_old_payload jsonb;
BEGIN
  IF position(',object_hold_delete,' in coalesce(current_setting('cv.temps', true), '')) > 0 THEN
  IF (OLD.deleted = 0) THEN
  cv_old_payload := cv_parsed(OLD.payload);
  IF EXISTS (SELECT 1 FROM board_objects AS hold WHERE ((((((hold.board_id = OLD.board_id) AND (hold.id = (':hold:' || OLD.id))) AND (hold.deleted = 1)) AND (cv_json_comparable(hold.payload, '$.generation') = OLD.created_revision)) AND (cv_json_type(hold.payload, '$.removed') IS NULL)) AND (nullif(cv_old_payload #> '{locked}', 'null') IN ('1', 'true')))) THEN
  PERFORM * FROM (SELECT cv_raise('monapp_facilitator_lock')) AS controle; END IF; END IF; END IF;
  RETURN OLD;
END $canevif$$texte$;
EXECUTE $texte$CREATE TRIGGER temp_object_hold_delete BEFORE DELETE ON board_objects FOR EACH ROW EXECUTE FUNCTION temp_object_hold_delete_fn()$texte$;
END IF; END $si_absent$;
