#!/usr/bin/env bash
# Fait valider chaque surcouche par une vraie API Kubernetes, y pose une huitième préversion à mettre à jour, et y joue le Job des mots de passe : kubectl doit mener à un cluster jetable (kind en CI).
# Le type Route d’OpenShift y est posé d’abord. Rien ici ne prouve qu’un vrai OpenShift accepte les pods : ses règles d’identité n’y sont pas.
set -euo pipefail
cd "$(dirname "$0")"
kubectl=${KUBECTL:-kubectl}
"$kubectl" apply --server-side -f route-openshift.yaml > /dev/null
"$kubectl" wait --for=condition=Established crd/routes.route.openshift.io --timeout=60s > /dev/null
"$kubectl" create namespace canevif 2> /dev/null || true
"$kubectl" label namespace canevif pod-security.kubernetes.io/warn=restricted --overwrite > /dev/null
trace=$(mktemp)
poser() { "$kubectl" --namespace canevif apply --server-side --force-conflicts --dry-run=server --validate=strict -f - 2>&1; }
# Le contrôle lui-même : une faute de frappe et un pod trop puissant doivent se voir.
"$kubectl" kustomize ../../kubernetes/base | sed 's/readOnlyRootFilesystem/readOnlyRootFileSystem/' | poser > /dev/null && { echo 'Une faute de frappe est passée.'; exit 1; }
"$kubectl" kustomize ../../kubernetes/base | sed 's/allowPrivilegeEscalation: false/allowPrivilegeEscalation: true/' | poser > "$trace" || true
grep -q 'would violate PodSecurity' "$trace" || { echo 'Un pod trop puissant est passé.'; exit 1; }
# Les options, que les surcouches ne contiennent pas : celles qui vont ensemble, ensemble.
options=$(mktemp -d)
essai() {
  mkdir "$options/$1"
  { echo "resources: [$(realpath --relative-to="$options/$1" "../../kubernetes/$2")]"; echo 'components:'
    for piece in "${@:3}"; do echo "  - $(realpath --relative-to="$options/$1" "../../kubernetes/components/$piece")"; done
    echo "configMapGenerator: [{ name: canevif, behavior: merge, literals: ['CANEVIF_PUBLIC_ORIGIN=https://canevif.example.test'] }]"; } > "$options/$1/kustomization.yaml"
}
essai tout-openshift overlays/openshift ia ia-autorite sso appels adresse
essai reprise-et-modeles overlays/openshift ia-modeles appels-reprise sans-sauvegarde adresse
essai kubernetes-ferme base ia sso sortie-fermee ingress adresse
essai base-fournie base base-fournie
essai base-fournie-pods overlays/openshift-plusieurs-pods base-fournie-plusieurs-pods adresse
essai cles-fournies overlays/openshift cles-fournies adresse
essai pods-suivants overlays/openshift-plusieurs-pods version-precedente adresse
for overlay in ../../kubernetes/{base,exemple,overlays/*} "$options"/*; do
  said=$("$kubectl" kustomize "$overlay" | poser) || { echo "$said"; echo "REFUSÉ : $(basename "$overlay")"; exit 1; }
  if grep -i 'warning' <<< "$said"; then echo "AVERTI : $(basename "$overlay")"; exit 1; fi
  echo "Accepté : $(basename "$overlay"), $(wc -l <<< "$said") objets"
done

# Une huitième préversion avec PostgreSQL, posée pour de vrai (ses pods n’ont pas d’image et ne démarrent pas), puis la nouvelle par-dessus.
# Un champ qui ne se modifie pas ne se voit qu’ainsi.
finir() { "$kubectl" delete namespace canevif-huit canevif-cles --ignore-not-found --wait=false > /dev/null; rm -r "$options" "$trace"; }
trap finir EXIT
"$kubectl" create namespace canevif-huit > /dev/null
"$kubectl" --namespace canevif-huit apply -f avant/huitieme-postgresql.json > /dev/null
suite() {
  mkdir "$options/$1"
  { echo 'namespace: canevif-huit'; echo "resources: [$(realpath --relative-to="$options/$1" ../../kubernetes/exemple)]"
    echo "patches: [{ target: { kind: PersistentVolumeClaim }, patch: '- { op: add, path: /spec/storageClassName, value: $2 }' }"
    # Les tailles du rendu d’avant, comme le guide le demande.
    echo ", { target: { kind: PersistentVolumeClaim, name: canevif-data }, patch: '- { op: replace, path: /spec/resources/requests/storage, value: 10Gi }' }]"; } > "$options/$1/kustomization.yaml"
  "$kubectl" apply -k "$options/$1" --dry-run=server 2>&1
}
said=$(suite mise-a-jour bloc) || { echo "$said"; echo 'REFUSÉ : mise à jour de la huitième'; exit 1; }
echo "Accepté : mise à jour de la huitième, $(grep -c configured <<< "$said") objets repris"
suite autre-stockage autre > "$trace" && { echo 'Un changement de stockage est passé.'; exit 1; }
grep -qi 'immutable' "$trace" || { cat "$trace"; echo 'Refus inattendu.'; exit 1; }

# Le Job des mots de passe, pour de vrai et deux fois : le second passage ne change rien. Il lui faut l’image de Canevif, construite ici si elle manque, puis copiée dans le nœud.
docker image inspect canevif:a-choisir > /dev/null 2>&1 || docker build --quiet --target production --tag canevif:a-choisir ../.. > /dev/null
docker save canevif:a-choisir | docker exec -i "${NOEUD:-canevif-control-plane}" ctr -n k8s.io images import - > /dev/null
"$kubectl" create namespace canevif-cles > /dev/null
"$kubectl" label namespace canevif-cles pod-security.kubernetes.io/enforce=restricted > /dev/null
ici=("$kubectl" --namespace canevif-cles)
secrets() { "${ici[@]}" get secrets -o jsonpath='{range .items[*]}{.metadata.name}={.metadata.resourceVersion} {end}'; }
for passage in 1 2; do
  "$kubectl" kustomize ../../kubernetes/base | "${ici[@]}" apply -l app.kubernetes.io/name=canevif-cles -f - > /dev/null
  "${ici[@]}" wait --for=condition=complete job/canevif-cles --timeout=300s > /dev/null || { "${ici[@]}" describe pods; exit 1; }
  "${ici[@]}" logs job/canevif-cles > "$trace" 2>&1
  [ "$passage" = 1 ] && premiers=$(secrets) || [ "$premiers" = "$(secrets)" ] || { echo 'Le second passage a changé un Secret.'; exit 1; }
  "${ici[@]}" get secrets -o json | python3 -I -c '
import base64, json, sys
journal = open(sys.argv[1]).read()
values = {s["metadata"]["name"]: {k: base64.b64decode(v).decode() for k, v in s["data"].items()} for s in json.load(sys.stdin)["items"]}
assert sorted(values) == ["canevif-base", "canevif-cles", "canevif-postgres-tls"], sorted(values)
assert len({*values["canevif-base"].values()}) == 3 and all(len(v) >= 24 for v in values["canevif-base"].values())
assert not any(v.strip() in journal for s in values.values() for v in s.values()), "une valeur est au journal"' "$trace"
  "${ici[@]}" delete job canevif-cles > /dev/null
done
compte=system:serviceaccount:canevif-cles:canevif-cles
[ "$("${ici[@]}" auth can-i create secrets --as="$compte")" = yes ]
for verbe in get list update patch delete; do [ "$("${ici[@]}" auth can-i "$verbe" secrets --as="$compte" || true)" = no ] || { echo "Le compte du Job peut faire : $verbe"; exit 1; }; done
echo 'Mots de passe : créés une fois, gardés ensuite, absents du journal, illisibles pour le compte du Job'
