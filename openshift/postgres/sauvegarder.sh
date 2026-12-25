#!/usr/bin/env bash
# Sauvegarde la base en service dans le volume des sauvegardes, et relit l’archive avant de l’annoncer. Sur un cluster, chaque nuit (render-postgres.mjs) ; avec compose :
#   docker compose exec postgres bash /outils/sauvegarder.sh
# Rien ne passe par « > » : Windows PowerShell récrit ce qu’il redirige et abîmerait l’archive. Guide : docs/operations/postgresql.md.
set -euo pipefail
umask 077
name=canevif-$(date -u +%Y%m%d-%H%M%S).dump
cd /sauvegardes
# Sauvegardes de nuit seulement. Avant d’écrire, sinon un volume plein le resterait ; les trois dernières bonnes ne partent jamais, même si la panne dure.
if [ -n "${CANEVIF_SAUVEGARDES_JOURS:-}" ]; then
  find . -maxdepth 1 -type f -name '.canevif-*.dump' -mmin +180 -delete # Laissées par un arrêt brutal.
  ls -1 | grep -E '^canevif-[0-9]{8}-[0-9]{6}[.]dump$' | sort -r | tail -n +4 | while read -r old; do find "./$old" -mtime "+$CANEVIF_SAUVEGARDES_JOURS" -delete; done || true
fi
trap 'rm -f ".$name"' EXIT
pg_dump --format=custom --no-owner --no-privileges --file=".$name" canevif
pg_restore --file=/dev/null ".$name" # Décompresse tout : une archive tronquée se voit ici, pas le jour où elle sert.
mv --no-clobber ".$name" "$name"
[ ! -e ".$name" ] || { echo 'Une sauvegarde porte déjà ce nom : recommencer.' >&2; exit 1; }
echo "Sauvegarde vérifiée : $name, $(du -h "$name" | cut -f1)"
