#!/usr/bin/env bash
# Moves an installation of version `aa058e7` or `4b48470` to the resources named "canevif", and can go back.
#   KUBECTL=oc scripts/passage-ancien-nom.sh check    <overlay>        changes nothing; says what prevents the move, and its likely duration
#   KUBECTL=oc scripts/passage-ancien-nom.sh move     <overlay>        a single, measured interruption
#   KUBECTL=oc scripts/passage-ancien-nom.sh rollback [--data-from-move]
#   KUBECTL=oc scripts/passage-ancien-nom.sh erase                     the former installation and its volumes, after asking: no more rollback
#   scripts/passage-ancien-nom.sh docker check|move|rollback|erase [docker compose options: -p, -f, --env-file]
# <overlay>: your own kustomize folder, already moved to the new names. Needs jq; the commands follow CONTEXTE if it is given.
# Except with "erase", the former installation stays whole: volumes only read, never erased. No secret is shown or passed as an argument.
# The French names still work: verifier, passer, revenir, effacer, --donnees-du-passage.
# Interrompu, même brutalement : « revenir » remet l’ancienne version en service depuis n’importe quelle étape.
# À retirer quand plus aucune installation ne porte l’ancien nom.
set -euo pipefail

dire() { printf '%s\n' "$*"; }
arreter() { printf 'STOPPED: %s\n' "$*" >&2; exit 1; }
command -v jq > /dev/null || arreter 'jq is required.'
postgres_image=quay.io/sclorg/postgresql-16-c10s@sha256:def1cb88216122bcce23b276c45b826260cdd750c2670bf56555b0296f270d96

# Dans le conteneur de copie. L’ancien est monté en lecture seule. Marque « commencée » d’abord, « finie » en dernier : PostgreSQL et l’essai suivant les lisent.
read -r -d '' copie <<'COPIE' || true
set -euo pipefail
cd /neuf
if [ -e .copie-en-cours ]; then find . -mindepth 1 -maxdepth 1 ! -name .copie-en-cours ! -name lost+found -exec rm -rf {} +
elif [ -n "$(find . -mindepth 1 -maxdepth 1 ! -name lost+found -print -quit)" ]; then echo 'The new volume already contains something: nothing was copied.' >&2; exit 3; fi
if [ -d /ancien/userdata ]; then
  [ ! -e /ancien/userdata/postmaster.pid ] || { echo 'The former database is still running, or did not stop cleanly.' >&2; exit 4; }
  LC_ALL=C pg_controldata /ancien/userdata | grep -q '^Database cluster state: *shut down$' || { echo 'The former database did not stop cleanly.' >&2; exit 4; }
fi
: > .copie-en-cours
garder=mode,timestamps,links
# Avec Docker, le dossier du volume lui-même doit garder son compte ; Kubernetes le règle seul.
[ "$(id -u)" != 0 ] || { garder=$garder,ownership; chown --reference=/ancien /neuf; chmod --reference=/ancien /neuf; }
find /ancien -mindepth 1 -maxdepth 1 ! -name lost+found ! -name .copie-canevif -exec cp -R --no-dereference --preserve=$garder -t /neuf {} +
releve() { cd "$1"; find . -mindepth 1 \( -name lost+found -o -name '.copie-*' \) -prune -o \( -type d -printf 'd %m %P\n' -o -type l -printf 'l %l %P\n' -o -type f -printf 'f %m %s %P\n' \) | LC_ALL=C sort
  find . \( -name lost+found -o -name '.copie-*' \) -prune -o -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum; }
[ "$(releve /ancien | sha256sum)" = "$(releve /neuf | sha256sum)" ] || { echo 'The copy differs from the original.' >&2; exit 5; }
date -u +%Y-%m-%dT%H:%M:%SZ > .copie-canevif
rm .copie-en-cours
sync -f .copie-canevif
echo "Copy compared: $(du -sh . | cut -f1)"
COPIE

# Le nom anglais d’une action mène à la sienne ; tout autre mot reste tel quel.
action_de() { case ${1:-} in check) echo verifier ;; move) echo passer ;; rollback) echo revenir ;; erase) echo effacer ;; *) printf '%s' "${1:-}" ;; esac; }

# --- Docker Compose ----------------------------------------------------------------------------------------------------------------------------

passage_docker() {
  local action nom debut; action=$(action_de "${1:-}"); shift || true
  compose() { docker compose "${options[@]}" "$@"; }
  options=("$@")
  projet=$(compose config --format json | jq -r .name)
  conteneur() { docker ps -aq --filter "label=com.docker.compose.project=$projet" --filter "label=com.docker.compose.service=$1" --filter 'label=com.docker.compose.oneoff=False' | head -1; }
  # Un conteneur fini retient ses volumes : l’exploitation ne pourrait pas les effacer.
  retirer_neuf() { compose rm --stop --force canevif schema postgres-cles > /dev/null 2>&1 || true; marquer; }
  # Les nouveaux volumes ne doivent plus servir : first-keys.mjs refuse alors un « docker compose up » lancé sans nouveau passage.
  marquer() {
    ! docker volume inspect "${projet}_canevif-cles" > /dev/null 2>&1 || docker run --rm --network none --user 0:0 -v "${projet}_canevif-cles:/neuf" --entrypoint touch "$postgres_image" /neuf/.retour \
      || dire 'Do not run "docker compose up" with the new version before erasing canevif-data and canevif-cles.' >&2
  }
  ancien=$(conteneur monapp) neuf=$(conteneur canevif)
  if [ "$action" = effacer ]; then effacer_docker; return 0; fi
  [ -n "$ancien" ] || arreter "no former Canevif service in the Compose project '$projet'."
  case $action in
    verifier | passer)
      compose config --services | grep -qx canevif || arreter 'these Compose files are not those of a version with the new name.'
      for nom in data cles; do
        docker volume inspect "${projet}_monapp-$nom" > /dev/null 2>&1 || arreter "volume ${projet}_monapp-$nom not found."
        # « docker compose up » lancé sans passage est refusé, mais laisse des volumes vides : ceux-là conviennent.
        ! docker volume inspect "${projet}_canevif-$nom" > /dev/null 2>&1 || [ -z "$(docker run --rm --network none --user 0:0 -v "${projet}_canevif-$nom:/neuf:ro" --entrypoint find "$postgres_image" /neuf -mindepth 1 -print -quit)" ] || arreter "${projet}_canevif-$nom already exists. If it comes from a move that was undone, look at it, then erase it yourself: nothing is overwritten here."
      done
      dire "Project $projet: two small volumes to copy, the database stays where it is. Expected interruption: less than a minute."
      [ "$action" = passer ] || return 0
      # Image déjà chargée sur le poste : SANS_CONSTRUCTION=1.
      [ "${SANS_CONSTRUCTION:-}" = 1 ] || compose build --quiet || arreter 'the new image cannot be built. The former service was not touched.'
      [ -n "$(compose ps --quiet --status running postgres)" ] || compose up --detach --no-deps --wait --wait-timeout 180 postgres
      # Avant la coupure : sauvegarde relue, dans le volume des sauvegardes.
      compose exec -T postgres bash /outils/sauvegarder.sh
      debut=$(date +%s)
      # Toute sortie avant la fin, Ctrl-C compris, rend le service à l’ancien.
      trap 'compose stop --timeout 45 canevif > /dev/null 2>&1 || true; docker start "$ancien" > /dev/null; retirer_neuf; dire "Move abandoned: the former service is started again. Before trying again, erase the volumes canevif-data and canevif-cles yourself." >&2' EXIT
      trap 'exit 130' INT; trap 'exit 143' TERM HUP
      docker stop --time 45 "$ancien" > /dev/null
      # Personne ne doit retrouver une session d’avant après un retour.
      compose exec -T postgres psql --no-psqlrc -q -v ON_ERROR_STOP=1 canevif -c 'DELETE FROM sessions'
      for nom in data cles; do
        docker volume create --label "com.docker.compose.project=$projet" --label "com.docker.compose.volume=canevif-$nom" "${projet}_canevif-$nom" > /dev/null
        docker run --rm --network none --user 0:0 --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add FSETID --security-opt no-new-privileges \
          -v "${projet}_monapp-$nom:/ancien:ro" -v "${projet}_canevif-$nom:/neuf" --entrypoint bash "$postgres_image" -c "$copie" || arreter 'the copy was refused.'
      done
      compose up --detach --wait --wait-timeout 180 canevif || arreter 'the new service did not answer.'
      trap - EXIT
      dire "Move done. Measured interruption: $(($(date +%s) - debut)) s. The former container is stopped, its volumes are kept." ;;
    revenir)
      if [ -z "$neuf" ]; then
        [ "$(docker inspect --format '{{.State.Running}}' "$ancien")" = false ] || arreter 'the new service does not exist: nothing to undo.'
        docker start "$ancien" > /dev/null; retirer_neuf; dire 'Move interrupted: the former service is started again. Before trying again, erase the volumes canevif-data and canevif-cles yourself.'; return 0
      fi
      reglages_docker() { docker inspect "$1" | jq "$normes"' .[0].Config.Env | map(select(test("^(MONAPP|CANEVIF)_")) | capture("^(?<key>[^=]+)=(?<value>.*)$")) | from_entries | normes'; }
      comparer <(reglages_docker "$neuf") <(reglages_docker "$ancien")
      debut=$(date +%s)
      trap 'docker start "$neuf" > /dev/null; dire "Rollback abandoned: the new version is started again." >&2' EXIT
      trap 'exit 130' INT; trap 'exit 143' TERM HUP
      docker stop --time 45 "$neuf" > /dev/null
      compose exec -T postgres psql --no-psqlrc -q -v ON_ERROR_STOP=1 canevif -c 'DELETE FROM sessions'
      docker start "$ancien" > /dev/null
      trap - EXIT
      retirer_neuf
      dire "Former version started again in $(($(date +%s) - debut)) s, on the same database: nothing done since is lost. The address of a visitor link created since may no longer be shown again: the link works, create another one if needed. Before a new move, erase the volumes canevif-data and canevif-cles yourself." ;;
    *) arreter 'docker check, move, rollback or erase.' ;;
  esac
}
# L’ancien conteneur et ses deux petits volumes. La base n’a jamais changé de volume : elle n’est pas concernée.
effacer_docker() {
  local nom vus=() montes combien tous
  [ -z "$ancien" ] || [ "$(docker inspect --format '{{.State.Running}}' "$ancien")" = false ] || arreter 'the former service is still running: nothing was erased.'
  [ -n "$neuf" ] && [ "$(docker inspect --format '{{.State.Health.Status}}' "$neuf")" = healthy ] || arreter 'the new version does not answer: nothing was erased.'
  montes=$(docker inspect --format '{{range .Mounts}}{{println .Name}}{{end}}' "$neuf")
  for nom in data cles; do
    grep -qx "${projet}_canevif-$nom" <<< "$montes" || arreter "the new version does not use the volume canevif-$nom: nothing was erased."
    # Posée une fois la copie comparée ; un retour en pose une autre.
    docker run --rm --network none --user 0:0 -v "${projet}_canevif-$nom:/neuf:ro" --entrypoint bash "$postgres_image" -c '[ -s /neuf/.copie-canevif ] && [ ! -e /neuf/.retour ] && [ ! -e /neuf/.copie-en-cours ]' \
      || arreter "canevif-$nom does not come from a move finished by this script: nothing was erased."
  done
  # Une liste demandée à part : une panne de Docker n’y passe pas pour une absence.
  tous=$(docker volume ls -q) || arreter 'Docker does not answer: nothing was erased.'
  for nom in data cles; do if grep -qx "${projet}_monapp-$nom" <<< "$tous"; then vus+=("${projet}_monapp-$nom"); fi; done
  if [ ${#vus[@]} = 0 ]; then [ -z "$ancien" ] || arreter 'the former container is there without its volumes: nothing was erased.'; dire 'No volume under the former name: nothing to erase.'; return 0; fi
  for nom in "${vus[@]}"; do
    [ -n "$(docker volume ls -q --filter "name=^$nom\$" --filter "label=com.docker.compose.project=$projet")" ] || arreter "the volume $nom does not carry the Canevif label: look at it, and erase it yourself if it is no longer used. Nothing was erased."
  done
  combien=$(compose exec -T postgres psql --no-psqlrc -q -At -v ON_ERROR_STOP=1 canevif -c "$compte_du_jour" < /dev/null) && [[ $combien =~ ^[1-9][0-9]*\ account ]] || arreter 'the database does not answer, or has no account: nothing was erased.'
  compose exec -T postgres bash /outils/sauvegarder.sh < /dev/null
  dire "In use: $combien. To be erased for good: the former container and ${vus[*]}, which keep former copies of the database password and of the key of the visitor links."
  accord_effacer
  { [ "$(docker inspect --format '{{.State.Health.Status}}' "$neuf")" = healthy ] && { [ -z "$ancien" ] || [ "$(docker inspect --format '{{.State.Running}}' "$ancien")" = false ]; }; } || arreter 'the installation changed during the question: nothing was erased.'
  [ -z "$ancien" ] || docker rm "$ancien" > /dev/null
  docker volume rm "${vus[@]}" > /dev/null || arreter 'a container still holds these volumes. The new version is not touched: remove that container, then run "docker erase" again.'
  dire 'Erased. Canevif was not stopped.'
}
compte_du_jour="SELECT (SELECT count(*) FROM users) || ' account(s), ' || (SELECT count(*) FROM boards) || ' board(s)'"
accord_effacer() {
  dire 'READ THIS: no copy of it is kept, and going back to a version from before the change of name will no longer be possible. What was only written in the former version disappears too.'
  local reponse=''; read -r -p 'Type ERASE to continue: ' reponse || true; [ "$reponse" = ERASE ] || [ "$reponse" = EFFACER ] || arreter 'nothing was erased.'
}

# Réglages comparés sans l’ancien ni le nouveau nom. Seuls les noms de ceux qui diffèrent s’affichent.
normes='def normes: tojson | gsub("MONAPP"; "CANEVIF") | gsub("monapp"; "canevif") | fromjson | with_entries(select(.key | test("^CANEVIF_(ANCIENS|NON_LUS)") | not));'
comparer() { # fichiers : aujourd’hui, avant
  local noms
  noms=$(jq -nr --slurpfile a "$1" --slurpfile b "$2" 'if ($a | length) != 1 or ($b | length) != 1 then error("unreadable settings") else [($a[0] + $b[0] | keys[]) | select($a[0][.] != $b[0][.])] | join(", ") end') || arreter 'the settings of the two versions could not be compared.'
  [ -z "$noms" ] || accord "these settings would go back to their value from before the move, and could open access again (registration, visitor links, SSO): $noms."
}

accord() { dire "READ THIS: $*"; local reponse=''; read -r -p 'Type YES to continue: ' reponse || true; [ "$reponse" = YES ] || [ "$reponse" = OUI ] || arreter 'nothing was changed.'; }

# --- Kubernetes et OpenShift -------------------------------------------------------------------------------------------------------------------

k() { "${KUBECTL:-kubectl}" ${CONTEXTE:+--context "$CONTEXTE"} -n "$espace" "$@"; }
# Le cluster du début jusqu’à la fin, même si une autre fenêtre en choisit un autre entre-temps. Dans un pod, il n’y a pas de contexte.
viser() { CONTEXTE=${CONTEXTE:-$("${KUBECTL:-kubectl}" config current-context 2> /dev/null || true)}; dire "Cluster: ${CONTEXTE:-the one of this pod}."; }
# Présent ou absent ; une erreur du cluster n’est jamais prise pour une absence.
a() { local vu; vu=$(k get "$@" --ignore-not-found -o name) || arreter "the cluster does not answer, or refuses to read: $1."; [ -n "$vu" ]; }
# Chaque écriture de Canevif avance ce compteur, dans la même transaction, et la copie l’emporte. Vide : la base ne répond pas.
ecritures() { local lu essai; for essai in 1 2 3 4 5; do if lu=$(sql "$1" canevif -c 'SELECT sum(writes) FROM cv_meta' 2> /dev/null) && [[ $lu =~ ^[0-9]+$ ]]; then echo "$lu"; return 0; fi; [ "$essai" = 5 ] || sleep 3; done; }
sql() { k exec "$1-0" -c postgres -- psql --no-psqlrc -q -At -v ON_ERROR_STOP=1 "$2" "${@:3}"; }
# Les objets à reposer au retour, sans ce que le cluster y a ajouté.
propre='del(.status, .metadata.uid, .metadata.resourceVersion, .metadata.creationTimestamp, .metadata.managedFields, .metadata.generation, .metadata.ownerReferences, .spec.clusterIP, .spec.clusterIPs, .metadata.annotations["kubectl.kubernetes.io/last-applied-configuration"])'
# Services, adresses publiques et autoscaler d’un nom : ils visent l’application ou la base de ce nom.
objets_de() {
  local genre genres='service horizontalpodautoscaler.autoscaling ingress.networking.k8s.io' groupes
  groupes=$(k get --raw /apis) || return 1
  if jq -e '[.groups[].name] | index("route.openshift.io")' <<< "$groupes" > /dev/null; then genres="$genres route.route.openshift.io"; fi
  for genre in $genres; do k get "$genre" -o json | jq -c --arg n "$1" '.items[] | select(.metadata.name == $n or .metadata.name == $n + "-postgres" or .spec.to.name? == $n
    or ([.spec.rules[]?.http?.paths[]?.backend.service.name, .spec.defaultBackend?.service?.name] | index($n)) or .spec.scaleTargetRef.name? == $n)' || return 1; done
}
retirer_objets_de() { local noms nom; noms=$(objets_de "$1" | jq -r '.kind + "/" + .metadata.name' | sort -u) || return 1; for nom in $noms; do k delete "$nom" --ignore-not-found > /dev/null || return 1; done; }
taille_de() { k get "$1" "$2" -o jsonpath='{.spec.replicas}'; }
sans_pod() { # une erreur fait réessayer, jamais conclure
  local limite=$((SECONDS + 180)) vus
  until vus=$(k get pods -l "app.kubernetes.io/name=$1" --field-selector=status.phase!=Succeeded,status.phase!=Failed -o name) && [ -z "$vus" ]; do [ $SECONDS -lt $limite ] || return 1; sleep 1; done
}
etat() { k get configmap canevif-passage -o jsonpath="{.data.$1}"; }
# Dans un Secret : une Route peut contenir la clé de son certificat.
anciens_objets() { k get secret canevif-passage-objets -o jsonpath='{.data.objets}' | base64 -d; }
noter() { k patch configmap canevif-passage --type merge -p "$(jq -nc --arg c "$1" --arg v "$2" '{data: {($c): $v}}')" > /dev/null; }

# La surcouche et tout ce qu’elle reprend ailleurs sur ce poste.
dossiers_de() { # dossier ou fichier
  local vus=$'\n' reste=("$1") lieu liste mot
  while [ ${#reste[@]} -gt 0 ]; do
    lieu=$(realpath -m "${reste[0]}"); reste=("${reste[@]:1}")
    case $vus in *$'\n'"$lieu"$'\n'*) continue ;; esac
    [ -e "$lieu" ] || continue
    vus+=$lieu$'\n'
    for liste in "$lieu"/kustomization.yaml "$lieu"/kustomization.yml "$lieu"/Kustomization; do
      [ -f "$liste" ] || continue
      while read -r mot; do reste+=("$lieu/$mot"); done < <(sed 's/#.*//' "$liste" | grep -oE '[A-Za-z0-9_.@/-]+' | grep / || true)
    done
  done
  printf '%s' "${vus#?}"
}

lire_surcouche() {
  local noms
  [ -d "$surcouche" ] || arreter "folder $surcouche not found."
  # kustomize ignore sans rien dire un correctif dont la cible n’existe plus.
  noms=$(dossiers_de "$surcouche" | sort -u | tr '\n' '\0' | { xargs -0 grep -rniHE 'monapp' || true; } | { grep -viE 'jpfroud/monapp' || true; } | cut -d: -f1,2 | sort -u | sed 's/^/  /')
  if [ -n "$noms" ] && [ "${NOMS_VUS:-}" != 1 ]; then
    printf '%s\n' "$noms"
    arreter 'these lines of the overlay still have the former name: rename them, kustomize would ignore them silently. If only the address of your site or of your database is left, run again with NOMS_VUS=1.'
  fi
  rendu=$("${KUBECTL:-kubectl}" kustomize "$surcouche") || arreter 'the overlay does not render.'
  espace=$(printf '%s\n' "$rendu" | sed -n 's/^  namespace: //p' | sort | uniq -c | sort -rn | awk 'NR == 1 { print $2 }')
  espace=${ESPACE:-${espace:-$("${KUBECTL:-kubectl}" ${CONTEXTE:+--context "$CONTEXTE"} config view --minify -o jsonpath='{..namespace}')}}
  [ -n "$espace" ] || arreter 'give the namespace: ESPACE=...'
  objets=$(printf '%s\n' "$rendu" | k create --dry-run=client -o json -f - | jq -sc '[.[] | if .kind == "List" then .items[] else . end]')
}
rendu_de() { jq -c "[.[] | select($1)]" <<< "$objets"; }
poser() { local liste; liste=$(cat); [ "$(jq length <<< "$liste")" != 0 ] || return 0; jq -c '{apiVersion: "v1", kind: "List", items: .}' <<< "$liste" | k apply -f - > /dev/null; }

# Volume → pod qui l’emploie dans le nouveau rendu : la copie prend son compte, tel que le cluster ou la surcouche le donne.
volumes() { jq -r '.[] | select(.kind == "PersistentVolumeClaim") | .metadata.name' <<< "$objets"; }
ancien_volume() { printf 'monapp%s' "${1#canevif}"; }

verifier() {
  viser
  lire_surcouche
  local volume octets=0 regles ligne manque partages changes
  if a configmap canevif-passage; then
    case $(etat etape) in copie | ouverture | demarrage | rendu | reprise) arreter 'a move was interrupted here: first run "rollback", which starts the former version again.' ;; esac
  fi
  a deployment monapp || arreter "no former installation in '$espace'."
  [ "$(jq '[.[] | select(.kind == "Deployment" and .metadata.name == "canevif")] | length' <<< "$objets")" = 1 ] || arreter 'this overlay is not the one of a version with the new name, `17b1daa` or later.'
  ! a deployment canevif || arreter 'an installation with the new name already exists here.'
  [ "$(taille_de deployment monapp)" -ge 1 ] || arreter 'the former application has zero pods: start it again first.'
  for ligne in 'create persistentvolumeclaims' 'create jobs' 'create networkpolicies' 'create secrets' 'create configmaps' 'delete services' 'delete deployments' 'delete horizontalpodautoscalers' 'delete statefulsets' 'patch cronjobs' 'delete cronjobs' 'delete ingresses' 'create deployments' 'create statefulsets' 'create services' 'create pods --subresource=exec' 'patch deployments --subresource=scale' 'patch statefulsets --subresource=scale'; do
    # shellcheck disable=SC2086
    k auth can-i $ligne > /dev/null 2>&1 || arreter "permission missing in '$espace': $ligne."
  done
  base=$(a statefulset monapp-postgres && echo oui || echo non)
  [ "$base" = non ] || [ "$(k get statefulset monapp-postgres -o jsonpath='{.status.readyReplicas}')" = 1 ] || arreter 'the former database does not answer: repair it first.'
  for volume in $(volumes); do
    a persistentvolumeclaim "$(ancien_volume "$volume")" || arreter "$(ancien_volume "$volume") does not exist: the overlay does not have the same shape as the current installation."
    ! a persistentvolumeclaim "$volume" || arreter "$volume already exists. If it comes from a move that was undone, look at it, then erase it yourself: nothing is overwritten here."
  done
  for volume in $(k get persistentvolumeclaim -o name | sed 's/.*\///' | grep '^monapp' || true); do volumes | grep -qx "canevif${volume#monapp}" || arreter "$volume has no equivalent in the overlay."; done
  if [ -n "$(volumes)" ]; then
    rendu_de '.kind == "PersistentVolumeClaim"' | jq -c '{apiVersion: "v1", kind: "List", items: .}' | k create --dry-run=server -f - > /dev/null || arreter 'the cluster would refuse the new volumes.'
    # Posés pour de faux, ils ne s’additionnent pas : le quota se compte ici.
    manque=$(k get resourcequota -o json | jq -r --argjson neufs "$(rendu_de '.kind == "PersistentVolumeClaim"')" '
      def octets: capture("^(?<n>[0-9.]+)(?<u>[A-Za-z]*)$") | (.n | tonumber) * ({"": 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12, Ki: 1024, Mi: 1048576, Gi: 1073741824, Ti: 1099511627776}[.u]);
      .items[] | .metadata.name as $nom | .status | . as $s | [["persistentvolumeclaims", ($neufs | length)], ["requests.storage", ([$neufs[].spec.resources.requests.storage | octets] | add)]][]
      | select($s.hard[.[0]] and (($s.hard[.[0]] | octets) - ($s.used[.[0]] // "0" | octets) < .[1])) | "\($nom) (\(.[0]): \($s.used[.[0]]) of \($s.hard[.[0]]))"')
    [ -z "$manque" ] || arreter "the project quota leaves no room for both sets of volumes: $manque."
  fi
  # Seuls les objets de Canevif lui-même sont remplacés ; une règle ajoutée par l’exploitant cesserait de protéger sans rien dire.
  regles=$(k get networkpolicy,service -o json | jq -r --argjson livres "$(jq -c '[.[] | select(.kind == "NetworkPolicy" or .kind == "Service") | .metadata.name | ., sub("^canevif"; "monapp")]' <<< "$objets")" '.items[] | select(.metadata.name as $n | $livres | index($n) | not) | select(tostring | test("monapp")) | .metadata.name')
  [ -z "$regles" ] || [ "${REGLES_VUES:-}" = 1 ] || arreter "these network policies or services of your project target the former name and would no longer apply: $(tr '\n' ' ' <<< "$regles"). Add the new name to them next to the former one, then run again with REGLES_VUES=1."
  partages=$(objets_de monapp | jq -r 'select([.spec.rules[]?.http?.paths[]?.backend.service.name, .spec.defaultBackend?.service?.name, .spec.alternateBackends[]?.name] | map(select(. != null and . != "monapp")) | length > 0) | .kind + "/" + .metadata.name')
  [ -z "$partages" ] || arreter "$(tr '\n' ' ' <<< "$partages")also serves another application, which would be cut off: give it its own address first."
  if [ "$base" = oui ] && [ "$(k get secret monapp-postgres-tls -o jsonpath='{.metadata.labels.app\.kubernetes\.io/name}')" != canevif-cles ] \
    && [ -z "$(k get service monapp-postgres -o jsonpath='{.metadata.annotations.service\.beta\.openshift\.io/serving-cert-secret-name}')" ] && ! a secret canevif-postgres-tls; then
    arreter "your organization provided monapp-postgres-tls: create canevif-postgres-tls, for the name canevif-postgres.$espace.svc. No certificate will be made in its place."
  fi
  if [ "$base" = oui ]; then octets=$(k exec monapp-postgres-0 -c postgres -- du -sm /var/lib/pgsql/data | cut -f1); [[ $octets =~ ^[0-9]+$ ]] || arreter 'the size of the database cannot be read.'; fi
  changes=$(jq -nr --slurpfile a <(reglages monapp) --slurpfile b <(reglages_prevus) '[($a[0] + $b[0] | keys[]) | select($a[0][.] != $b[0][.])] | join(", ")') || arreter 'the settings of the two versions could not be compared.'
  [ -z "$changes" ] || [ "${REGLAGES_VUS:-}" = 1 ] || arreter "these settings are not the same in the overlay and in the current installation: $changes. If this is intended, run again with REGLAGES_VUS=1."
  dire "Installation '$espace': $(volumes | grep -c . || true) volume(s) to copy, database of ${octets} MB. Likely interruption: $((1 + octets / 3000)) to $((3 + octets / 1200)) minutes, depending on the storage."
}

travail_de_copie() { # volume
  local volume=$1 qui
  case $volume in canevif-postgres) qui='.kind == "StatefulSet" and .metadata.name == "canevif-postgres"' ;; canevif-postgres-sauvegarde) qui='.kind == "CronJob"' ;; *) qui='.kind == "Deployment" and .metadata.name == "canevif"' ;; esac
  jq -c --arg v "$volume" --arg avant "$(ancien_volume "$volume")" --arg copie "$copie" --arg image "$image" --argjson pod "$(rendu_de "$qui" | jq -c '.[0].spec | (.jobTemplate.spec // .) | .template.spec | {securityContext, imagePullSecrets, nodeSelector, tolerations}')" -n '{
    apiVersion: "batch/v1", kind: "Job", metadata: {name: ("copie-" + $v), labels: {"app.kubernetes.io/name": "canevif-copie"}},
    spec: {backoffLimit: 0, activeDeadlineSeconds: 21600, template: {metadata: {labels: {"app.kubernetes.io/name": "canevif-copie"}}, spec: (($pod | del(..|nulls)) + {
      automountServiceAccountToken: false, enableServiceLinks: false, restartPolicy: "Never",
      containers: [{name: "copie", image: $image, imagePullPolicy: "IfNotPresent", command: ["bash", "-c", $copie],
        securityContext: {privileged: false, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: {drop: ["ALL"]}},
        resources: {requests: {cpu: "100m", memory: "128Mi"}, limits: {cpu: "2", memory: "512Mi"}},
        volumeMounts: [{name: "ancien", mountPath: "/ancien", readOnly: true}, {name: "neuf", mountPath: "/neuf"}]}],
      volumes: [{name: "ancien", persistentVolumeClaim: {claimName: $avant, readOnly: true}}, {name: "neuf", persistentVolumeClaim: {claimName: $v}}]})}}}'
}
fini() { # job délai [délai pour démarrer] : réussi, ou échoué sans attendre
  local limite=$((SECONDS + $2)) depart=$((SECONDS + ${3:-$2})) fin phases
  while :; do
    fin=$(k get job "$1" -o jsonpath='{.status.conditions[?(@.status=="True")].type}') || fin=
    case $fin in *Complete*) return 0 ;; *Failed*) k logs "job/$1" --tail 5 >&2 || true; return 1 ;; esac
    if [ $depart != 0 ] && [ $SECONDS -ge $depart ] && phases=$(k get pods -l "job-name=$1" -o jsonpath='{.items[*].status.phase}'); then
      case $phases in *Running* | *Succeeded*) depart=0 ;; *) printf '%s does not start.\n' "$1" >&2; return 1 ;; esac
    fi
    [ $SECONDS -lt $limite ] || return 1; sleep 1
  done
}

# Base de l’organisation : personne n’entre dans son pod. Un pod court, avec les accès de l’application, ferme les sessions. Lit le Deployment sur l’entrée.
fermer_sessions() {
  k delete job canevif-sessions --ignore-not-found > /dev/null || return 1
  jq -c '.spec.template.spec as $s | $s.containers[0] as $c | {apiVersion: "batch/v1", kind: "Job", metadata: {name: "canevif-sessions", labels: {"app.kubernetes.io/name": "canevif-sessions"}},
    spec: {backoffLimit: 1, activeDeadlineSeconds: 240, template: {metadata: {labels: {"app.kubernetes.io/name": "canevif-sessions"}}, spec: ({automountServiceAccountToken: false, enableServiceLinks: false, restartPolicy: "Never",
      securityContext: $s.securityContext, imagePullSecrets: $s.imagePullSecrets, nodeSelector: $s.nodeSelector, tolerations: $s.tolerations,
      volumes: [$s.volumes[] | select(.persistentVolumeClaim | not)],
      containers: [{name: "sessions", image: $c.image, imagePullPolicy: $c.imagePullPolicy, env: $c.env, envFrom: $c.envFrom, securityContext: $c.securityContext, resources: $s.initContainers[0].resources,
        volumeMounts: [$c.volumeMounts[] | select(.name as $n | [$s.volumes[] | select(.persistentVolumeClaim) | .name] | index($n) | not)],
        command: ["node", "--input-type=module", "-e", "const [{ clientOf }, { postgresLocation }] = await Promise.all([import(process.cwd() + \"/server/postgres/session.mjs\"), import(process.cwd() + \"/server/postgres/location.mjs\")]); const base = clientOf(postgresLocation(process.env.CANEVIF_DB)); await base.connect(); await base.query(\"DELETE FROM sessions\"); await base.end();"]}]} | del(..|nulls))}}}' | k apply -f - > /dev/null || return 1
  fini canevif-sessions 240 && k delete job canevif-sessions > /dev/null
}

# Le premier pod prêt sert déjà ; « rollout status » attendrait encore minReadySeconds.
servi() { local limite=$((SECONDS + ${2%s})); until [ "$(k get deployment "$1" -o jsonpath='{.status.readyReplicas}')" -ge 1 ] 2> /dev/null; do [ $SECONDS -lt $limite ] || return 1; sleep 1; done; }

# Un pod fini retient ses volumes : l’exploitation ne pourrait pas les effacer.
ranger() { k delete job -l 'app.kubernetes.io/name in (canevif-copie, canevif-sessions)' > /dev/null && k delete job avant-passage --ignore-not-found > /dev/null; }

# Remet l’ancienne version en service, tel que noté, et retire la nouvelle sauf ses volumes. Se relance sans risque, depuis toute étape où la nouvelle ne sert plus.
reprendre() { # étape finale
  local base pods
  base=$(etat base) && pods=$(etat pods) || return 1
  k delete horizontalpodautoscaler.autoscaling canevif --ignore-not-found > /dev/null || return 1
  k delete deployment canevif --ignore-not-found > /dev/null || return 1
  sans_pod canevif || return 1
  ranger && sans_pod canevif-copie || return 1 # Une copie en cours retiendrait l’ancien volume.
  retirer_objets_de canevif || return 1
  k delete job canevif-schema --ignore-not-found > /dev/null || return 1
  k delete cronjob canevif-postgres-sauvegarde --ignore-not-found > /dev/null || return 1
  anciens_objets | poser || return 1
  if [ "$base" = oui ]; then
    k scale statefulset/monapp-postgres --replicas=1 > /dev/null || return 1
    k rollout status statefulset/monapp-postgres --timeout=600s > /dev/null || return 1
  fi
  k scale deployment/monapp --replicas="$pods" > /dev/null || return 1
  servi monapp 600 || return 1
  if a cronjob monapp-postgres-sauvegarde; then k patch cronjob monapp-postgres-sauvegarde -p '{"spec":{"suspend":false}}' > /dev/null || return 1; fi
  k delete statefulset canevif-postgres --ignore-not-found > /dev/null || return 1
  noter etape "$1"
}

# À toute sortie imprévue de « passer ».
secours() {
  trap - EXIT
  case $etape in
    copie | ouverture)
      dire 'Move abandoned: the former version takes over again.' >&2
      if reprendre abandonne; then dire "The former version is running again${debut:+, after an interruption of $(($(date +%s) - debut)) s}. Before trying again, erase the canevif-... volumes yourself." >&2
      else dire "It could not take over by itself: run 'rollback' as soon as the cluster answers." >&2; fi ;;
    demarrage) dire 'Interrupted while opening. Look at the "canevif" pods: if they are running, everything is in place; otherwise, run "rollback".' >&2 ;;
  esac
}

passer() {
  verifier
  local volume image neuve genre copiees='' vues attente=${ATTENTE:-300}
  debut='' etape=prepare
  image=${IMAGE_COPIE:-$(jq -r '[.[] | select(.kind == "StatefulSet" or .kind == "CronJob") | .spec | (.jobTemplate.spec // .) | .template.spec.containers[0].image][0] // empty' <<< "$objets")}; image=${image:-$postgres_image}
  neuve=$(rendu_de '.kind == "Deployment"' | jq -r '.[0].spec.template.spec.containers[0].image')

  # Service ouvert : tout ce qui peut se préparer.
  k delete configmap canevif-passage --ignore-not-found > /dev/null
  k delete secret canevif-passage-objets --ignore-not-found > /dev/null
  objets_de monapp | jq -sc "[.[] | $propre] | unique_by(.kind + .metadata.name)" | k create secret generic canevif-passage-objets --from-file=objets=/dev/stdin > /dev/null
  k create configmap canevif-passage --from-literal=pods="$(taille_de deployment monapp)" --from-literal=base="$base" --from-literal=etape=prepare > /dev/null
  jq -nc '{apiVersion: "networking.k8s.io/v1", kind: "NetworkPolicy", metadata: {name: "canevif-copie", labels: {"app.kubernetes.io/name": "canevif-copie"}},
    spec: {podSelector: {matchLabels: {"app.kubernetes.io/name": "canevif-copie"}}, policyTypes: ["Ingress", "Egress"]}}' | k apply -f - > /dev/null
  # Là où le projet interdit toute sortie, le pod qui ferme les sessions doit joindre la base de l’organisation.
  [ "$base" = oui ] || jq -nc '{apiVersion: "networking.k8s.io/v1", kind: "NetworkPolicy", metadata: {name: "canevif-sessions", labels: {"app.kubernetes.io/name": "canevif-sessions"}},
    spec: {podSelector: {matchLabels: {"app.kubernetes.io/name": "canevif-sessions"}}, policyTypes: ["Ingress", "Egress"], egress: [{}]}}' | k apply -f - > /dev/null
  rendu_de '.kind == "PersistentVolumeClaim"' | poser || arreter 'a new volume is refused. The former installation was not touched.'
  # Un pod de chaque image, sans réseau ni secret : elles existent, elles démarrent, et le nœud les a déjà.
  k delete job copie-image copie-outils --ignore-not-found > /dev/null
  rendu_de '.kind == "Deployment"' | jq -c --arg neuve "$neuve" --arg outils "$image" '.[0].spec.template.spec as $s | [["copie-image", $neuve, ["node", "-e", "0"]], ["copie-outils", $outils, ["bash", "-c", "command -v cp find sha256sum xargs"]]]
    | map({apiVersion: "batch/v1", kind: "Job", metadata: {name: .[0], labels: {"app.kubernetes.io/name": "canevif-copie"}},
    spec: {backoffLimit: 2, template: {metadata: {labels: {"app.kubernetes.io/name": "canevif-copie"}}, spec: ({automountServiceAccountToken: false, restartPolicy: "Never", securityContext: $s.securityContext, imagePullSecrets: $s.imagePullSecrets,
      containers: [{name: "image", image: .[1], imagePullPolicy: "IfNotPresent", command: .[2], securityContext: $s.containers[0].securityContext, resources: $s.initContainers[0].resources}]} | del(..|nulls))}}})' | poser
  fini copie-image 600 || arreter 'the new image does not start. The former installation was not touched.'
  [ -z "$(volumes)" ] || fini copie-outils 300 || arreter "the image that copies does not start: $image. Give one that contains bash, with IMAGE_COPIE=... The former installation was not touched."
  if [ -n "$(rendu_de '.kind == "Job" and .metadata.name == "canevif-cles"' | jq -r '.[0].kind // empty')" ]; then
    k delete job canevif-cles --ignore-not-found > /dev/null
    rendu_de '(.metadata.name == "canevif-cles" or .metadata.name == "canevif-cles-script")' | poser
    fini canevif-cles 600 || arreter 'the Secrets could not be prepared. The former installation was not touched.'
  fi
  if a cronjob monapp-postgres-sauvegarde; then
    k delete job avant-passage --ignore-not-found > /dev/null
    k create job avant-passage --from=cronjob/monapp-postgres-sauvegarde > /dev/null
    fini avant-passage 7200 300 || arreter 'the backup before the move failed. The former installation was not touched.'
    dire 'Backup checked.'
  fi

  trap secours EXIT
  trap 'exit 130' INT; trap 'exit 143' TERM HUP
  noter etape copie; etape=copie
  dire 'The interruption starts.'
  if a cronjob monapp-postgres-sauvegarde; then
    k patch cronjob monapp-postgres-sauvegarde -p '{"spec":{"suspend":true}}' > /dev/null
    sans_pod monapp-postgres-sauvegarde || arreter 'a nightly backup is still running.'
  fi
  debut=$(date +%s)
  k delete horizontalpodautoscaler.autoscaling monapp --ignore-not-found > /dev/null
  k scale deployment/monapp --replicas=0 > /dev/null
  sans_pod monapp || arreter 'the former application does not stop.'
  # Aucune session d’avant ne revit après un retour.
  if [ "$base" = oui ]; then
    sql monapp-postgres canevif -c 'DELETE FROM sessions'
    copiees=$(ecritures monapp-postgres)
    [ -n "$copiees" ] || arreter 'the former database no longer answers.'
    k scale statefulset/monapp-postgres --replicas=0 > /dev/null
    sans_pod monapp-postgres || arreter 'the former database does not stop.'
  else rendu_de '.kind == "ConfigMap"' | poser; rendu_de '.kind == "Deployment"' | jq -c '.[0]' | fermer_sessions || arreter 'the sessions could not be closed in the database of the organization.'; fi
  for volume in $(volumes); do travail_de_copie "$volume" | k apply -f - > /dev/null; done
  for volume in $(volumes); do fini "copie-$volume" 21600 300 || arreter "$volume could not be copied."; dire "$volume: $(k logs "job/copie-$volume" --tail 1)"; done

  # Deux adresses publiques du même nom se gênent, et la préparation du schéma refuse tant que l’ancien nom répond.
  noter etape ouverture; etape=ouverture
  retirer_objets_de monapp
  # Le reste du rendu ; les Secrets et le Job des clés sont déjà là.
  k delete job canevif-schema --ignore-not-found > /dev/null
  rendu_de '(.kind != "Job" or .metadata.name != "canevif-cles") and .kind != "Deployment" and .kind != "HorizontalPodAutoscaler"' | poser
  [ "$base" = non ] || k rollout status statefulset/canevif-postgres --timeout="${attente}s" > /dev/null || arreter 'the new database does not start.'
  if a job canevif-schema; then fini canevif-schema 1800 300 || arreter 'preparing the schema failed.'; fi

  # Dès maintenant, quelqu’un peut écrire dans la nouvelle version.
  noter etape demarrage; etape=demarrage
  if ! rendu_de '.kind == "Deployment" or .kind == "HorizontalPodAutoscaler"' | poser; then
    ! a deployment canevif || arreter 'part of the new application is refused.'
    noter etape ouverture; etape=ouverture
    arreter 'the cluster refuses the new application.'
  fi
  if ! servi canevif "$attente"; then
    k logs deployment/canevif -c canevif --tail 8 >&2 || true
    # L’arrêter avant de compter : ouvert plus tard, il recevrait des écritures que le retour ignorerait.
    # Une version qui ne répond pas n’est pas à relancer si le retour échoue : notée à zéro.
    noter autoscaler '[]'; noter pods_neufs 0
    k delete horizontalpodautoscaler.autoscaling canevif --ignore-not-found > /dev/null
    k scale deployment/canevif --replicas=0 > /dev/null
    sans_pod canevif || arreter 'the new application does not stop.'
    # Un pod a pu servir entre deux regards, puis tomber : seule la base le sait. Celle de l’organisation est la même des deux côtés.
    if [ "$base" = oui ]; then
      vues=$(ecritures canevif-postgres)
      if [ "$vues" != "$copiees" ]; then
        [ -n "$vues" ] || arreter 'the new installation does not answer, nor does its database: someone may have written in it. "rollback" brings back what was written as soon as the canevif-postgres database answers; "rollback --data-from-move" leaves it in the canevif-postgres volume.'
        dire 'The new installation does not answer, but its database changed since the copy: going back with what was written in it.' >&2
        trap 'dire "Rollback not started, and nothing is running: run \"rollback\"." >&2' EXIT
        # Pas d’accord à demander : les réglages d’avant servaient il y a quelques minutes, et les données sont celles d’aujourd’hui.
        ESPACE=$espace tout_de_suite=oui
        revenir
        exit 1
      fi
    fi
    noter etape ouverture; etape=ouverture
    arreter 'the new installation does not answer.'
  fi
  dire "Move done. Measured interruption: $(($(date +%s) - debut)) s."
  noter etape passe; etape=passe
  ranger
  dire "Former volumes kept: $(k get persistentvolumeclaim -o name | sed 's/.*\///' | grep '^monapp' | tr '\n' ' ')"
}

# Lignes de l’ancienne base que la nouvelle n’a plus : ce qu’un retour aux données du passage ferait revivre. Des nombres seulement.
ecarts() {
  local paire table quoi avant apres
  for paire in 'users:accounts, or former passwords' 'board_members:access to a board' 'organization_members:members of a workspace' 'board_visitor_links:visitor links' 'board_read_grants:read tokens' 'board_note_grants:write tokens'; do
    table=${paire%%:*} quoi=${paire#*:}
    avant=$(sql monapp-postgres canevif -c "SELECT md5(t::text) FROM $table t" | sort) || arreter 'the former database could not be compared.'
    apres=$(sql canevif-postgres canevif -c "SELECT md5(t::text) FROM $table t" | sort) || arreter 'the new database could not be compared.'
    dire "  $quoi: $(comm -23 <(echo "$avant") <(echo "$apres") | grep -c . || true) in their former state, $(comm -13 <(echo "$avant") <(echo "$apres") | grep -c . || true) lost since"
  done
  dire '  suspensions, mandatory SSO and workspace settings also go back to the date of the move'
}

# Un Deployment sur l’entrée, ses ConfigMaps par la commande donnée : tous ses réglages, sans secret ni la version que l’API ajoute.
reglages_de() {
  local json nom
  json=$(cat) || return 1
  { for nom in $(jq -r '.spec.template.spec.containers[0].envFrom[]?.configMapRef.name // empty' <<< "$json"); do "$1" "$nom" | jq -ce '.data // {}' || return 1; done
    jq -c '.spec.template.spec.containers[0] | ([.envFrom[]? | select(.secretRef) | {("Secret " + .secretRef.name): true}] | add // {}) + ([.env[]? | {(.name): (.value // (.valueFrom | del(.fieldRef.apiVersion)) // "")}] | add // {})' <<< "$json"
  } | jq -s "$normes add | normes"
}
carte_en_place() { k get configmap "$1" -o json; }
carte_prevue() { jq -ce --arg n "$1" '.[] | select(.kind == "ConfigMap" and .metadata.name == $n)' <<< "$objets"; }
reglages() { local json; json=$(k get deployment "$1" -o json) && reglages_de carte_en_place <<< "$json"; }
reglages_prevus() { rendu_de '.kind == "Deployment" and .metadata.name == "canevif"' | jq -c '.[0]' | reglages_de carte_prevue; }

# « revenir » interrompu avant que l’ancienne base ait les données : la nouvelle version, intacte, reprend.
renoncer() {
  trap - EXIT
  if { [ "$base" = non ] || { k scale statefulset/monapp-postgres --replicas=0 > /dev/null && k delete service monapp-postgres --ignore-not-found > /dev/null; }; } \
    && { [ "$pods_neufs" = 0 ] || k scale deployment/canevif --replicas="$pods_neufs" > /dev/null; } && poser <<< "$autoscaler"; then
    if [ "$pods_neufs" = 0 ]; then dire 'Rollback interrupted, and nothing is running: run "rollback" again. Nothing is erased.' >&2; else dire 'Rollback abandoned: the new version takes over again.' >&2; fi
  else dire 'Rollback interrupted, and the cluster does not answer: run "rollback" again as soon as it does.' >&2; fi
}

revenir() {
  local jour=oui debut etape cote compter
  case ${1:-} in --donnees-du-passage | --data-from-move) jour=non ;; esac
  viser
  espace=${ESPACE:-$("${KUBECTL:-kubectl}" ${CONTEXTE:+--context "$CONTEXTE"} config view --minify -o jsonpath='{..namespace}')}
  [ -n "$espace" ] || arreter 'give the namespace: ESPACE=...'
  a configmap canevif-passage && a deployment monapp || arreter "no move to undo in '$espace'."
  etape=$(etat etape) base=$(etat base) debut=$(date +%s)
  case $etape in
    passe | demarrage) ;;
    copie | ouverture | rendu | reprise)
      dire "Move or rollback interrupted (step '$etape'): the former version takes over again."
      case $etape in copie | ouverture) etape=abandonne ;; *) etape=revenu ;; esac
      reprendre "$etape" || arreter 'it could not take over again. Look at the "monapp" pods, then run "rollback" again.'
      dire "Former version running. The new volumes are kept; before a new move, look at them, then erase them yourself."; return 0 ;;
    efface) arreter 'the former installation was erased, or is being erased: no rollback is possible. Running "erase" again finishes it.' ;;
    prepare) arreter 'the move had not started: the former installation was not touched.' ;;
    *) arreter 'the move was already undone.' ;;
  esac
  if [ "${tout_de_suite:-}" = oui ]; then :
  elif a deployment canevif; then comparer <(reglages canevif) <(reglages monapp)
  elif [ "$etape" = passe ]; then accord 'the "canevif" Deployment no longer exists: the settings could not be compared, and those from before the move could open access again. With a database of the organization, the sessions opened since stay valid.'; fi
  # Notés : un retour tué puis relancé les trouverait à zéro.
  if [ -z "$(etat pods_neufs)" ]; then
    noter autoscaler "$(k get horizontalpodautoscaler.autoscaling -o json | jq -c "[.items[] | select(.metadata.name == \"canevif\") | $propre]")"
    if a deployment canevif; then noter pods_neufs "$(taille_de deployment canevif)"; else noter pods_neufs 0; fi
  fi
  pods_neufs=$(etat pods_neufs) autoscaler=$(etat autoscaler)
  # Quelqu’un a pu lancer « effacer » pendant une question.
  [ "$(etat etape)" != efface ] || arreter 'the former installation is being erased: no rollback is possible.'
  trap renoncer EXIT
  trap 'exit 130' INT; trap 'exit 143' TERM HUP
  if [ "$base" = oui ]; then # Les deux bases ensemble : chacune a son volume.
    { [ "$(k get statefulset canevif-postgres -o jsonpath='{.status.readyReplicas}')" = 1 ] && [ -n "$(ecritures canevif-postgres)" ]; } || {
      [ $jour = non ] || arreter 'the new database does not answer: repair it, or run again with --data-from-move, which does not need it.'
      jour=sans; }
    k scale statefulset/monapp-postgres --replicas=1 > /dev/null; anciens_objets | jq -c '[.[] | select(.kind == "Service" and .metadata.name == "monapp-postgres")]' | poser
    k rollout status statefulset/monapp-postgres --timeout=600s > /dev/null
    if [ $jour != oui ]; then
      dire 'Going back to the data of the day of the move would bring back:'
      if [ $jour = sans ]; then dire '  everything closed since; the new database does not answer, nothing could be counted'; else ecarts; fi
      accord 'everything written since the move will be missing; it stays in the canevif-postgres volume.'
    fi
  fi
  debut=$(date +%s)
  k delete horizontalpodautoscaler.autoscaling canevif --ignore-not-found > /dev/null
  if a deployment canevif; then k scale deployment/canevif --replicas=0 > /dev/null; fi
  sans_pod canevif || arreter 'the new application does not stop.'
  if [ "$base" = non ]; then
    # Sans application créée, personne n’a rouvert de session depuis le passage ; effacée depuis, l’accord est déjà donné.
    if a deployment canevif; then k get deployment canevif -o json | fermer_sessions
    fi || arreter 'the sessions could not be closed in the database of the organization.'
  elif [ $jour = oui ]; then
    # D’une base à l’autre sans fichier : une archive coupée arrête tout avant l’échange des noms.
    sql canevif-postgres canevif -c 'DELETE FROM sessions'
    cote=canevif_avant_$(date -u +%Y%m%d_%H%M%S)
    sql monapp-postgres postgres -c 'SET client_min_messages = warning' -c 'DROP DATABASE IF EXISTS canevif_neuve' -c "CREATE DATABASE canevif_neuve OWNER canevif_proprietaire TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'"
    k exec canevif-postgres-0 -c postgres -- pg_dump --format=custom --no-owner canevif \
      | k exec -i monapp-postgres-0 -c postgres -- pg_restore --username=canevif_proprietaire --dbname=canevif_neuve --no-owner --exit-on-error --single-transaction
    sql monapp-postgres canevif_neuve -c ANALYZE
    compter="SELECT string_agg(format('%s %s', c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]), ',' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' AND n.nspname = 'public'"
    [ "$(sql canevif-postgres canevif -c "$compter")" = "$(sql monapp-postgres canevif_neuve -c "$compter")" ] || arreter 'the restored database differs: nothing was swapped.'
    sql monapp-postgres postgres -c 'BEGIN' -c "ALTER DATABASE canevif RENAME TO $cote" -c 'ALTER DATABASE canevif_neuve RENAME TO canevif' -c 'REVOKE ALL ON DATABASE canevif FROM PUBLIC' -c 'GRANT CONNECT ON DATABASE canevif TO canevif' \
      -c "DO \$\$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'canevif_sauvegarde') THEN GRANT CONNECT ON DATABASE canevif TO canevif_sauvegarde; END IF; END \$\$" -c 'COMMIT'
    dire "Current data given back to the former database; the data of the move stays next to it, under $cote."
  fi
  # Plus de marche arrière dès ici, même si la réponse du cluster se perd.
  trap - EXIT
  if [ $jour = oui ]; then etape=rendu; else etape=reprise; fi
  noter etape "$etape" || arreter 'the cluster no longer answers: run "rollback" again, it will go on from here.'
  reprendre revenu || arreter 'the former version could not take over again. Look at the "monapp" pods, then run "rollback" again: it will go on from here.'
  dire "Former version running. Measured interruption: $(($(date +%s) - debut)) s. The new volumes are kept; before a new move, look at them, then erase them yourself."
}

# L’ancienne installation arrêtée, objet par objet : ses étiquettes et ses noms à elle. Le reste, même nommé pareil, n’est pas touché.
anciens='app.kubernetes.io/name in (monapp, monapp-schema, monapp-postgres, monapp-postgres-sauvegarde)'
a_effacer() {
  local genre cites servent carte
  for genre in deployment statefulset cronjob job networkpolicy poddisruptionbudget persistentvolumeclaim; do
    k get "$genre" -l "$anciens" -o json | jq -r --arg g "$genre" '.items[].metadata.name | select(test("^monapp(-|$)")) | select($g != "persistentvolumeclaim" or test("^monapp-(data|postgres|postgres-sauvegarde)$")) | $g + "/" + .' || return 1
  done
  # Des réglages que seule l’ancienne version cite. « canevif-cles-script » n’était cité que par un Job fini : la 1.0.0 fabrique ses clés sans lui.
  cites=$(k get deployment,statefulset,cronjob -l "$anciens" -o json | jq '[.. | objects | (.configMapRef.name?, .configMap.name?) | strings]') || return 1
  servent=$(k get deployment,statefulset,cronjob,job,pod -o json | jq '[.items[] | select((.metadata.labels["app.kubernetes.io/name"] // "") | test("^monapp(-|$)") | not) | .. | objects | (.configMapRef.name?, .configMap.name?, .secretName?) | strings]') || return 1
  k get configmap -l app.kubernetes.io/name=canevif -o json | jq -r --argjson c "$cites" --argjson s "$servent" '.items[].metadata.name | select(. == "canevif-cles-script" or test("^(canevif|monapp-postgres|monapp-postgres-sauvegarde)-[0-9a-z]{10}$")) | . as $n | select((. == "canevif-cles-script" or ($c | index($n))) and ($s | index($n) | not)) | "configmap/" + .' || return 1
  # Seulement le certificat fabriqué par Canevif. Son contenu n’est pas lu.
  carte=$(k get secret -l app.kubernetes.io/name=canevif-cles --field-selector type=kubernetes.io/tls -o name) || return 1
  if grep -qx secret/monapp-postgres-tls <<< "$carte" && ! jq -e 'index("monapp-postgres-tls")' <<< "$servent" > /dev/null; then echo secret/monapp-postgres-tls; fi
}
# Pourquoi l’ancienne installation sert peut-être encore.
doute() {
  local pods
  case $(etat etape) in passe | efface) ;; *) echo 'a move or a rollback is not finished'; return ;; esac
  ! a deployment monapp || [ "$(taille_de deployment monapp)" = 0 ] || { echo 'the former application does not have zero pods'; return; }
  ! a statefulset monapp-postgres || [ "$(taille_de statefulset monapp-postgres)" = 0 ] || { echo 'the former database is not stopped, probably because of an interrupted rollback'; return; }
  pods=$(k get pods -l "$anciens" --field-selector=status.phase!=Succeeded,status.phase!=Failed -o name) || { echo 'the cluster does not answer'; return; }
  [ -z "$pods" ] || { echo 'pods of the former version are still running'; return; }
  k get deployment canevif -o json | jq -e '.spec.replicas as $n | $n > 0 and .status.readyReplicas == $n' > /dev/null || { echo 'the new application does not fully answer'; return; }
  k get deployment,statefulset,cronjob,job,pod -o json | jq -e '[.items[] | select((.metadata.labels["app.kubernetes.io/name"] // "") | test("^monapp(-|$)") | not) | .. | objects | .persistentVolumeClaim?.claimName? | strings | select(test("^monapp-(data|postgres|postgres-sauvegarde)$"))] | length == 0' > /dev/null || echo 'another program uses a former volume, or the cluster does not answer'
}

# Relancé après une coupure, ce qui avait été accepté et qui reste : les réglages ne se retrouvent plus une fois leurs programmes partis.
tout_a_effacer() {
  local vus notes un
  vus=$(a_effacer) || return 1
  notes=$(etat a_effacer) || return 1
  for un in $notes; do if a "${un%%/*}" "${un#*/}"; then vus+=$'\n'$un; fi; done
  awk 'NF && !deja[$0]++' <<< "$vus" # l’ordre reste : ce qui se sert des volumes part avant eux
}
# Le dernier arrêt de l’ancienne base, en secondes. Un pod court, l’ancien volume en lecture seule.
arret_de_lancienne() {
  local lu
  k delete job controle-ancien --ignore-not-found > /dev/null || return 1
  k get statefulset canevif-postgres -o json | jq -c '.spec.template.spec as $s | {apiVersion: "batch/v1", kind: "Job", metadata: {name: "controle-ancien", labels: {"app.kubernetes.io/name": "canevif-copie"}},
    spec: {backoffLimit: 0, activeDeadlineSeconds: 600, template: {metadata: {labels: {"app.kubernetes.io/name": "canevif-copie"}}, spec: ({securityContext: $s.securityContext, imagePullSecrets: $s.imagePullSecrets, nodeSelector: $s.nodeSelector, tolerations: $s.tolerations,
      automountServiceAccountToken: false, enableServiceLinks: false, restartPolicy: "Never",
      containers: [{name: "controle", image: $s.containers[0].image, imagePullPolicy: "IfNotPresent", command: ["bash", "-c", "stat -c arret=%Y /ancien/userdata/global/pg_control"],
        securityContext: {privileged: false, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: {drop: ["ALL"]}},
        resources: {requests: {cpu: "100m", memory: "128Mi"}, limits: {cpu: "1", memory: "256Mi"}}, volumeMounts: [{name: "ancien", mountPath: "/ancien", readOnly: true}]}],
      volumes: [{name: "ancien", persistentVolumeClaim: {claimName: "monapp-postgres", readOnly: true}}]} | del(..|nulls))}}}' | k apply -f - > /dev/null || return 1
  fini controle-ancien 600 300 || return 1
  lu=$(k logs job/controle-ancien) || return 1
  k delete job controle-ancien > /dev/null || return 1
  sed -n 's/^arret=\([0-9]*\)$/\1/p' <<< "$lu"
}

effacer() {
  local base liste combien='' encore droit arret copiee nom
  viser
  espace=${ESPACE:-$("${KUBECTL:-kubectl}" ${CONTEXTE:+--context "$CONTEXTE"} config view --minify -o jsonpath='{..namespace}')}
  [ -n "$espace" ] || arreter 'give the namespace: ESPACE=...'
  a configmap canevif-passage || arreter "no move made by this script in '$espace': nothing was erased. On Windows: canevif-kubernetes.ps1 -EraseOldName."
  a deployment canevif || arreter 'the new application does not exist: nothing was erased.'
  # Une fois passé, il ne reste d’une copie ou d’un contrôle raté que son Job : il cite l’ancien volume et passerait pour un autre programme.
  case $(etat etape) in passe | efface) k delete job -l app.kubernetes.io/name=canevif-copie --cascade=foreground > /dev/null || arreter 'what a check left could not be removed: nothing was erased.' ;; esac
  encore=$(doute); [ -z "$encore" ] || arreter "$encore: nothing was erased."
  for droit in deployments statefulsets cronjobs jobs networkpolicies poddisruptionbudgets persistentvolumeclaims configmaps secrets; do
    k auth can-i delete "$droit" > /dev/null 2>&1 || arreter "permission missing in '$espace': delete $droit. Nothing was erased."
  done
  base=$(etat base)
  if [ "$base" = oui ]; then
    [ "$(k get statefulset canevif-postgres -o jsonpath='{.spec.template.spec.volumes[*].persistentVolumeClaim.claimName}')" = canevif-postgres ] || arreter 'the running database is not in the canevif-postgres volume: nothing was erased.'
    # Posée une fois la copie comparée.
    k exec canevif-postgres-0 -c postgres -- bash -c '[ -s /var/lib/pgsql/data/.copie-canevif ] && [ ! -e /var/lib/pgsql/data/.copie-en-cours ]' || arreter 'the running database does not come from a finished copy, or does not answer: nothing was erased.'
    if a persistentvolumeclaim monapp-postgres; then
      # L’ancienne base, arrêtée avant la copie, ne doit pas avoir servi de son côté depuis.
      arret=$(arret_de_lancienne) && copiee=$(k exec canevif-postgres-0 -c postgres -- bash -c 'date -u -d "$(cat /var/lib/pgsql/data/.copie-canevif)" +%s') && [[ $arret =~ ^[0-9]+$ && $copiee =~ ^[0-9]+$ ]] || arreter 'the former database could not be checked: nothing was erased.'
      dire "Former database stopped on $(date -u -d "@$arret" '+%Y-%m-%d %H:%M UTC'), copied on $(date -u -d "@$copiee" '+%Y-%m-%d %H:%M UTC')."
      [ "$arret" -le "$copiee" ] || [ "${ANCIENNE_VUE:-}" = 1 ] || arreter 'the former database ran after the copy: what was written in it may be only there. Nothing was erased. If that was an abandoned rollback with nothing to keep, run again with ANCIENNE_VUE=1.'
    fi
    combien=$(sql canevif-postgres canevif -c "$compte_du_jour") && [[ $combien =~ ^[1-9][0-9]*\ account ]] || arreter 'the running database does not answer, or has no account: nothing was erased.'
  fi
  if a persistentvolumeclaim monapp-data; then
    k exec deployment/canevif -c canevif -- node -e 'const { statSync, existsSync } = require("node:fs"); if (!statSync("/var/lib/canevif/.copie-canevif").size || existsSync("/var/lib/canevif/.copie-en-cours")) process.exit(1)' > /dev/null 2>&1 || arreter 'canevif-data does not come from a finished copy, or the application does not answer: nothing was erased.'
  fi
  liste=$(tout_a_effacer) || arreter 'the cluster does not answer: nothing was erased.'
  if a cronjob canevif-postgres-sauvegarde; then
    k delete job avant-effacement --ignore-not-found > /dev/null
    k create job avant-effacement --from=cronjob/canevif-postgres-sauvegarde > /dev/null
    fini avant-effacement 7200 300 || arreter 'the backup failed: nothing was erased.'
    k delete job avant-effacement > /dev/null
    dire 'Backup checked.'
  else dire 'WARNING: no backup was made here, this installation has none. Check yours before answering.'; fi
  dire "In use in '$espace'${combien:+: $combien}. To be erased for good:"
  sed 's/^/  /' <<< "$liste"
  accord_effacer
  encore=$(doute); [ -z "$encore" ] && [ "$(tout_a_effacer)" = "$liste" ] || arreter "the installation changed during the question${encore:+: $encore}. Nothing was erased."
  # Noté d’abord : coupé ensuite, « revenir » refuse et « effacer » termine. Ce qui se sert des volumes part avant eux.
  noter a_effacer "$liste"
  noter etape efface
  # shellcheck disable=SC2086
  [ -z "$liste" ] || k delete $liste --ignore-not-found --timeout=300s > /dev/null || arreter 'not everything could be erased. The new version is not touched: run "erase" again.'
  for nom in data postgres postgres-sauvegarde; do
    ! a persistentvolumeclaim "monapp-$nom" || arreter "the volume monapp-$nom is still there, without the Canevif labels or held: look at it, erase it yourself, then run 'erase' again."
  done
  k delete networkpolicy canevif-copie canevif-sessions --ignore-not-found > /dev/null
  k delete secret canevif-passage-objets --ignore-not-found > /dev/null
  k delete configmap canevif-passage > /dev/null
  dire 'Erased. Canevif was not stopped. Depending on the storage class, the cluster may keep the disk of an erased volume: "kubectl get pv" shows it.'
}

case $(action_de "${1:-}") in
  docker) shift; passage_docker "$@" ;;
  verifier | passer) surcouche=${2:?Give the overlay folder} base=; "$(action_de "$1")" ;;
  revenir) revenir "${2:-}" ;;
  effacer) effacer ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
