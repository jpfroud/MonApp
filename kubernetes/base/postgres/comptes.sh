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
# La sauvegarde de nuit a son compte, qui lit tout et n’écrit rien. Sans son mot de passe, comme avec compose, il n’existe pas ou n’entre plus.
if [ -e /run/canevif-postgres/accounts/backup-password ]; then
  psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 postgres <<'SQL'
SET log_min_error_statement = panic;
\set proprietaire `cat /run/canevif-postgres/accounts/owner-password`
\set service `cat /run/canevif-postgres/accounts/service-password`
\set sauvegarde `cat /run/canevif-postgres/accounts/backup-password`
SELECT length(:'sauvegarde') >= 24 AND :'sauvegarde' NOT IN (:'proprietaire', :'service') AS solide \gset
\if :solide
SELECT 'CREATE ROLE canevif_sauvegarde' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'canevif_sauvegarde') \gexec
ALTER ROLE canevif_sauvegarde LOGIN PASSWORD :'sauvegarde';
ALTER ROLE canevif_sauvegarde SET default_transaction_read_only = on;
GRANT pg_read_all_data TO canevif_sauvegarde;
GRANT CONNECT ON DATABASE canevif TO canevif_sauvegarde;
\else
\warn 'backup-password doit différer des deux autres et compter au moins 24 caractères.'
SELECT 1 / 0;
\endif
SQL
else
  psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 postgres <<'SQL'
SELECT 'ALTER ROLE canevif_sauvegarde NOLOGIN' WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'canevif_sauvegarde') \gexec
SQL
fi
# La base note la version des règles de tri du système et avertit à chaque connexion quand elles changent, ce que fait un changement d’image. Aucun index à refaire :
# Canevif trie tout selon « C », qui ne change jamais, et aucun index ne dépend du classement « und-x-icu » (tests/postgres/tri.test.mjs).
export PGOPTIONS='-c client_min_messages=error'
psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 postgres -c 'ALTER DATABASE postgres REFRESH COLLATION VERSION' -c 'ALTER DATABASE template1 REFRESH COLLATION VERSION'
psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 canevif -c 'ALTER COLLATION pg_catalog."und-x-icu" REFRESH VERSION'
unset PGOPTIONS
