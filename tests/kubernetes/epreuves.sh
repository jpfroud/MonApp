#!/usr/bin/env bash
# Épreuves à plusieurs pods sur un cluster jetable : tests/kubernetes/epreuves.sh [prepare|joue|efface]. Demande docker, kind et kubectl.
# IMAGE nomme l’image de Canevif, déjà construite ; la « version suivante » en est une copie avec une étape de schéma de plus. SUIVANTE nomme une vraie version suivante, à la place de cette copie. Guide : docs/operations/plusieurs-pods.md.
set -euo pipefail
cd "$(dirname "$0")/../.."
image=${IMAGE:-canevif:epreuves}
suivante=${SUIVANTE:-canevif:epreuves-suivante}
cluster=canevif-epreuves
noeud=$cluster-control-plane
travail=.local/epreuves
nom=canevif.test
port=30443
k() { kubectl --context "kind-$cluster" "$@"; }

surcouche() { # surcouche DOSSIER ÉTIQUETTE ÉTIQUETTE-D’AVANT
  mkdir -p "$travail/$1"
  cat > "$travail/$1/kustomization.yaml" <<YAML
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: canevif
resources: [../../../kubernetes/overlays/docker-desktop-plusieurs-pods]
components: [../../../kubernetes/components/version-precedente, ../../../kubernetes/components/adresse]
images:
  - { name: canevif, newName: ${2%:*}, newTag: ${2#*:} }
  - { name: canevif-precedent, newName: ${3%:*}, newTag: ${3#*:} }
  - { name: quay.io/sclorg/postgresql-16-c10s, newName: canevif-postgres, newTag: epreuves }
configMapGenerator:
  - { name: canevif, behavior: merge, literals: ['CANEVIF_PUBLIC_ORIGIN=https://$nom:$port'] }
patches:
  - { target: { kind: Service, name: canevif }, patch: '- { op: replace, path: /spec/ports/0, value: { name: http, port: $port, nodePort: $port, targetPort: http, protocol: TCP } }' }
  - patch: |
      apiVersion: batch/v1
      kind: Job
      metadata: { name: canevif-cles }
      spec: { template: { spec: { containers: [{ name: cles, env: [{ name: CANEVIF_HTTPS_NOM, value: $nom }] }] } } }
  - { target: { kind: HorizontalPodAutoscaler, name: canevif }, patch: '- { op: replace, path: /spec/maxReplicas, value: 4 }' }
YAML
}

prepare() {
  # La version d’après, telle qu’elle serait : une étape déclarée additive de plus, une table neuve.
  [ -n "${SUIVANTE:-}" ] || docker build -q -t "$suivante" --build-arg "IMAGE=$image" -f - tests/kubernetes <<'DOCKER' > /dev/null
ARG IMAGE
FROM ${IMAGE}
USER 0:0
RUN ["node", "-e", "const fs = require('node:fs'); const at = 'server/postgres/'; fs.writeFileSync(at + 'schema/9999-essai.sql', 'CREATE TABLE essais (id text PRIMARY KEY);\\n'); fs.writeFileSync(at + 'schema/9999-essai.sqlite.json', JSON.stringify({ statements: ['CREATE TABLE essais (id TEXT PRIMARY KEY) STRICT'] })); fs.appendFileSync(at + 'frozen.mjs', \"\\nmigrations.push('9999-essai'); order.splice(migrations.length - 1, 0, '9999-essai'); additive.push('9999-essai');\\n\")"]
USER 1000:0
DOCKER
  # Le dernier réglage sert aux postes qui sont eux-mêmes des conteneurs : ils n’ont pas le droit de protéger un pod système du manque de mémoire.
  kind get clusters 2> /dev/null | grep -qx "$cluster" || kind create cluster --name "$cluster" --wait 120s ${NODE_IMAGE:+--image "$NODE_IMAGE"} --config - <<'YAML'
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
containerdConfigPatches:
  - |-
    [plugins."io.containerd.cri.v1.runtime"]
      restrict_oom_score_adj = true
YAML
  local postgres mesures=registry.k8s.io/metrics-server/metrics-server:v0.8.0
  postgres=$(kubectl kustomize kubernetes/base | sed -n 's/.*image: \(quay.io[^ ]*\)/\1/p' | head -1)
  for name in "$image" "$suivante"; do docker save "$name" | docker exec -i "$noeud" ctr -n k8s.io images import - > /dev/null; done
  # Le nœud ne joint pas toujours les registres : ce poste télécharge, puis copie. Une image nommée par son empreinte garde ce nom.
  docker pull -q "$mesures" > /dev/null; docker save "$mesures" | docker exec -i "$noeud" ctr -n k8s.io images import - > /dev/null
  docker pull -q "$postgres" > /dev/null; docker tag "$postgres" canevif-postgres:epreuves
  docker save canevif-postgres:epreuves | docker exec -i "$noeud" ctr -n k8s.io images import - > /dev/null
  surcouche premiere "$image" "$suivante"
  surcouche suivante "$suivante" "$image"
  # Le serveur de mesures que Docker Desktop n’a pas ; un cluster kind signe lui-même ses certificats.
  k apply -f https://github.com/kubernetes-sigs/metrics-server/releases/download/v0.8.0/components.yaml > /dev/null
  k -n kube-system patch deployment metrics-server --type json -p '[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]' > /dev/null
  k apply -k "$travail/premiere" > /dev/null
  k -n canevif wait --for=condition=complete job/canevif-cles --timeout=300s
  k -n canevif rollout status statefulset/canevif-postgres --timeout=600s
  k -n canevif wait --for=condition=complete job/canevif-schema --timeout=600s
  k -n canevif rollout status deployment/canevif --timeout=600s
  k -n kube-system rollout status deployment/metrics-server --timeout=300s
  # Il démarre parfois sans pouvoir répondre : l’autoscaler n’ajouterait alors jamais de pod. Mieux vaut le savoir ici.
  k wait --for=condition=Available apiservice/v1beta1.metrics.k8s.io --timeout=90s
}
joue() {
  local ip pont prefixe rang
  ip=$(docker inspect -f '{{.NetworkSettings.Networks.kind.IPAddress}}' "$noeud")
  k -n canevif get secret canevif-https -o jsonpath='{.data.tls\.crt}' | base64 -d > "$travail/ca.crt"
  # Quarante postes, chacun son adresse : le Service les répartit d’après elle. Demande d’être administrateur de ce poste.
  prefixe=${ip%.*}
  pont=$(ip -o -4 route show to match "$ip" | awk '/br-/{print $3; exit}')
  for rang in $(seq 101 140); do ip address add "$prefixe.$rang/32" dev "$pont" 2> /dev/null || true; done
  grep -q " $nom\$" /etc/hosts || echo "$ip $nom" >> /etc/hosts
  CANEVIF_URL="https://$nom:$port" NODE_EXTRA_CA_CERTS="$travail/ca.crt" EPREUVES_NOEUD="$noeud" EPREUVES_ADRESSES="$prefixe" \
    EPREUVES_VERSIONS="$travail/suivante $travail/premiere" NO_PROXY="$nom" node tests/kubernetes/epreuves.mjs
}
efface() { kind delete cluster --name "$cluster"; rm -rf "$travail"; sed -i "/ $nom\$/d" /etc/hosts 2> /dev/null || true; }
case "${1:-tout}" in tout) prepare; joue; efface ;; prepare | joue | efface) "$1" ;; *) echo 'prepare, joue ou efface' >&2; exit 2 ;; esac
