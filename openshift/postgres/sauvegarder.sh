#!/usr/bin/env bash
# Pour compose : sauvegarde la base en service dans le volume des sauvegardes, et relit l’archive avant de l’annoncer.
#   docker compose exec postgres bash /outils/sauvegarder.sh
# Rien ne passe par « > » : Windows PowerShell récrit ce qu’il redirige et abîmerait l’archive. Guide : docs/operations/postgresql.md.
set -euo pipefail
umask 077
name=canevif-$(date -u +%Y%m%d-%H%M%S).dump
cd /sauvegardes
trap 'rm -f ".$name"' EXIT
pg_dump --format=custom --no-owner --no-privileges --file=".$name" canevif
pg_restore --file=/dev/null ".$name" # Décompresse tout : une archive tronquée se voit ici, pas le jour où elle sert.
mv --no-clobber ".$name" "$name"
[ ! -e ".$name" ] || { echo 'Une sauvegarde porte déjà ce nom : recommencer.' >&2; exit 1; }
echo "Sauvegarde vérifiée : $name, $(du -h "$name" | cut -f1)"
