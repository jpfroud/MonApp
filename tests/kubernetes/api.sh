#!/usr/bin/env bash
# Fait valider chaque surcouche par une vraie API Kubernetes, sans rien y laisser tourner : kubectl doit mener à un cluster jetable (kind en CI).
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
    echo "configMapGenerator: [{ name: canevif, behavior: merge, literals: ['MONAPP_PUBLIC_ORIGIN=https://canevif.example.test'] }]"; } > "$options/$1/kustomization.yaml"
}
essai tout-openshift overlays/openshift ia ia-autorite sso appels adresse
essai reprise-et-modeles overlays/openshift ia-modeles appels-reprise sans-sauvegarde adresse
essai kubernetes-ferme base ia sso sortie-fermee ingress adresse
essai base-fournie base base-fournie
essai pods-suivants overlays/openshift-plusieurs-pods version-precedente adresse
for overlay in ../../kubernetes/{base,exemple,overlays/*} "$options"/*; do
  said=$("$kubectl" kustomize "$overlay" | poser) || { echo "$said"; echo "REFUSÉ : $(basename "$overlay")"; exit 1; }
  if grep -i 'warning' <<< "$said"; then echo "AVERTI : $(basename "$overlay")"; exit 1; fi
  echo "Accepté : $(basename "$overlay"), $(wc -l <<< "$said") objets"
done
