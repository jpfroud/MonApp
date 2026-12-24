# Lu par l’image à chaque démarrage, avant l’ouverture du réseau. Crée la base et ses deux comptes s’ils manquent, et remet les mots de passe du Secret :
# en changer demande donc de changer le Secret, puis de redémarrer PostgreSQL et Canevif.
psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 postgres <<'SQL'
SET log_min_error_statement = panic;
\set proprietaire `cat /run/canevif-postgres/accounts/owner-password`
\set service `cat /run/canevif-postgres/accounts/service-password`
SELECT 'CREATE ROLE canevif_proprietaire LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'canevif_proprietaire') \gexec
SELECT 'CREATE ROLE canevif LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'canevif') \gexec
SELECT length(:'proprietaire') >= 24 AND length(:'service') >= 24 AND :'proprietaire' <> :'service' AS solides \gset
\if :solides
ALTER ROLE canevif_proprietaire PASSWORD :'proprietaire';
ALTER ROLE canevif PASSWORD :'service';
\else
\warn 'owner-password et service-password doivent différer et compter au moins 24 caractères.'
SELECT 1 / 0;
\endif
SELECT 'CREATE DATABASE canevif OWNER canevif_proprietaire TEMPLATE template0 ENCODING ''UTF8'' LOCALE ''C''' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'canevif') \gexec
REVOKE ALL ON DATABASE canevif FROM PUBLIC;
GRANT CONNECT ON DATABASE canevif TO canevif;
SQL
