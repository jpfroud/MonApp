-- Ce que le pont d’essai ajoute à chaque base (sqlite.mjs) : le journal du schéma SQLite et les compteurs de version.
CREATE TABLE cv_log (seq bigint PRIMARY KEY, sql text NOT NULL);
CREATE TABLE cv_meta (slot integer PRIMARY KEY, writes bigint NOT NULL DEFAULT 0);
INSERT INTO cv_meta (slot) VALUES (0);
-- Sans clés étrangères (PRAGMA foreign_keys = OFF), les déclencheurs du produit jouent encore : session_replication_role les couperait tous.
CREATE FUNCTION cv_always() RETURNS void LANGUAGE plpgsql AS $$
  DECLARE item record;
  BEGIN
    FOR item IN SELECT tgname, tgrelid::regclass::text AS owner FROM pg_trigger WHERE NOT tgisinternal AND tgenabled <> 'A' LOOP
      EXECUTE format('ALTER TABLE %s ENABLE ALWAYS TRIGGER %I', item.owner, item.tgname);
    END LOOP;
  END $$;
-- L’horloge qu’un essai remplace, pour sa seule connexion.
CREATE OR REPLACE FUNCTION cv_now(precise boolean) RETURNS double precision LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN precise THEN found ELSE floor(found) END FROM (SELECT coalesce(nullif(current_setting('cv.clock', true), '')::double precision,
    round(extract(epoch FROM statement_timestamp()), 3)::double precision)) AS clock(found) $$;
