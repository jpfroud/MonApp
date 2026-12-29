#!/usr/bin/env bash
# Sauvegarde la base en service dans le volume des sauvegardes, et relit l’archive avant de l’annoncer. Sur un cluster, chaque nuit ; avec compose :
#   docker compose exec postgres bash /outils/sauvegarder.sh
# Rien ne passe par « > » : Windows PowerShell récrit ce qu’il redirige et abîmerait l’archive. Guide : docs/operations/postgresql.md.
set -euo pipefail
umask 077
name=canevif-$(date -u +%Y%m%d-%H%M%S).dump
draft=.${name%.dump}-$$-$RANDOM.dump # À elle seule : deux sauvegardes de la même seconde ne se gênent pas.
cd /sauvegardes
# Sauvegardes de nuit seulement. Avant d’écrire, sinon un volume plein le resterait ; les trois dernières bonnes ne partent jamais, même si la panne dure.
if [[ ${CANEVIF_SAUVEGARDES_JOURS:-} =~ ^[1-9][0-9]{0,4}$ ]]; then
  find . -maxdepth 1 -type f -name '.canevif-*.dump' -mmin +180 -delete # Laissées par un arrêt brutal.
  ls -1 | grep -E '^canevif-[0-9]{8}-[0-9]{6}[.]dump$' | sort -r | tail -n +4 | while read -r old; do find "./$old" -mtime "+$CANEVIF_SAUVEGARDES_JOURS" -delete; done || true
elif [ -n "${CANEVIF_SAUVEGARDES_JOURS:-}" ]; then
  echo 'CANEVIF_SAUVEGARDES_JOURS doit être un nombre de jours, 1 au moins : aucune archive n’est effacée.' >&2
fi
trap 'rm -f "$draft"' EXIT
pg_dump --format=custom --no-owner --no-privileges --file="$draft" canevif
pg_restore --file=/dev/null "$draft" # Décompresse tout : une archive tronquée se voit ici, pas le jour où elle sert.
mv --no-clobber "$draft" "$name"
[ ! -e "$draft" ] || { echo 'Une sauvegarde porte déjà ce nom : recommencer.' >&2; exit 1; }
echo "Sauvegarde vérifiée : $name, $(du -h "$name" | cut -f1)"
