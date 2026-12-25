#!/usr/bin/env bash
# Prépare dans le PostgreSQL jetable de start.sh une base de service vide et ses deux comptes : service.sh DOSSIER BASE.
set -euo pipefail
folder=$1 base=$2
psql -q -h "$folder" -U canevif -v ON_ERROR_STOP=1 postgres <<SQL
-- Deux fichiers d’essai créent ces comptes en même temps : chacun son tour.
SELECT pg_advisory_lock(815) \g /dev/null
SELECT 'CREATE ROLE service_proprietaire LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_proprietaire') \gexec
SELECT 'CREATE ROLE service_canevif LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_canevif') \gexec
CREATE DATABASE $base OWNER service_proprietaire TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C';
SQL
