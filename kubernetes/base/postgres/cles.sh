#!/usr/bin/env bash
# Pour compose.yaml, et pour le Job de Kubernetes (cles-kubernetes.sh) : fabrique une fois les mots de passe et le certificat, et ne donne à chaque conteneur que les siens.
# Sur OpenShift, les mots de passe viennent d’un Secret et le certificat du cluster.
set -euo pipefail
umask 027
chmod 2770 /cles/sauvegardes # Le compte de PostgreSQL y écrit par son groupe ; le volume naît réservé à root.
# Un retour à l’ancienne version, ou un passage interrompu, laisse ici des volumes à ne plus servir.
for marque in .retour .copie-en-cours; do
  [ ! -e "/cles/service/$marque" ] || { echo 'Ces volumes viennent d’un passage défait ou interrompu : les effacer soi-même, puis lancer scripts/passage-ancien-nom.sh docker passer.' >&2; exit 1; }
done
if [ ! -s /cles/service/ca.crt ]; then
  # La base a déjà ses clés, pas Canevif : ses petits volumes portent encore l’ancien nom. En fabriquer d’autres le couperait de sa base.
  [ ! -e /cles/schema/ca.crt ] || { echo 'Une installation à l’ancien nom est là : lancer scripts/passage-ancien-nom.sh docker passer.' >&2; exit 1; }
  work=$(mktemp -d)
  cd "$work"
  openssl rand -hex 32 > owner-password
  openssl rand -hex 32 > service-password
  curve=(-newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes)
  openssl req -x509 "${curve[@]}" -days 3650 -subj '/CN=Canevif local' -keyout ca.key -out ca.crt
  openssl req "${curve[@]}" -subj "/CN=${CANEVIF_NOM_BASE:-postgres}" -keyout tls.key -out tls.csr
  openssl x509 -req -in tls.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 3650 -extfile <(echo "subjectAltName=DNS:${CANEVIF_NOM_BASE:-postgres}") -out tls.crt
  # L’autorité n’a signé que ce certificat ; sa clé disparaît avec ce conteneur.
  install -d -m 0750 /cles/base/tls /cles/base/accounts
  install -m 0440 tls.key tls.crt /cles/base/tls/
  install -m 0440 owner-password service-password /cles/base/accounts/
  install -m 0440 owner-password ca.crt /cles/schema/
  install -m 0440 service-password /cles/service/
  install -m 0440 ca.crt /cles/service/ # En dernier : sa présence dit que tout est en place.
fi
