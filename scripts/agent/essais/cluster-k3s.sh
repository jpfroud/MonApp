#!/usr/bin/env bash
# Un vrai cluster Kubernetes jetable de trois nœuds, dans Docker, là où kind ne démarre pas (cgroup v1, priorité mémoire négative refusée).
#   scripts/agent/essais/cluster-k3s.sh creer <dossier> canevif:<version> [canevif:<autre>]   puis : export KUBECONFIG=<dossier>/kubeconfig
#   scripts/agent/essais/cluster-k3s.sh retirer <dossier>
# Le contexte s’appelle docker-desktop : canevif-kubernetes.ps1 l’accepte tel quel. Nœuds : k3s-a (serveur), k3s-b et k3s-c.
# Stockage : local-path d’office, lié à un nœud. La classe « partage » donne six volumes que chaque nœud voit, pour déplacer PostgreSQL.
# Perdre un nœud : docker pause k3s-c, ou docker kill k3s-b. Le port d’un Service : l’adresse de k3s-a et son nodePort. kubectl doit être dans le PATH.
set -euo pipefail
action=${1:?creer ou retirer} folder=${2:?dossier}; shift 2
nodes=(k3s-a k3s-b k3s-c) network=canevif-k3s version=v1.31.9-k3s1
postgres=$(sed -n 's/^ *image: \(quay.io[^ ]*@sha256:[0-9a-f]*\)$/\1/p' "$(dirname "$0")/../../../compose.yaml" | head -n 1)
if [ "$action" = retirer ]; then
  # Rien que ce script a fait : l’étiquette le dit.
  docker ps -aq --filter label=canevif.essai=k3s | xargs -r docker rm -fv > /dev/null; docker network rm "$network" > /dev/null 2>&1 || true
  echo "Cluster retiré. Reste le dossier $folder, à effacer soi-même."; exit
fi
[ "$action" = creer ] && [ $# -gt 0 ] || { echo 'Donner au moins une image de Canevif.' >&2; exit 2; }
[ ! -e "$folder" ] || { echo "$folder existe déjà." >&2; exit 1; }
[ -z "$(docker ps -aq --filter 'name=^/k3s-[abc]$')" ] || { echo 'Un cluster est déjà là.' >&2; exit 1; }
mkdir -p "$folder"/{images,partage}; folder=$(realpath "$folder"); for n in 1 2 3 4 5 6; do mkdir -m 777 "$folder/partage/v$n"; done
system=(rancher/mirrored-pause:3.6 rancher/mirrored-coredns-coredns:1.12.1 rancher/local-path-provisioner:v0.0.31 rancher/mirrored-library-busybox:1.36.1)
for one in "${system[@]}" "$postgres" "rancher/k3s:$version"; do docker image inspect "$one" > /dev/null 2>&1 || docker pull -q "$one" > /dev/null; done
docker save -o "$folder/images/systeme.tar" "${system[@]}"; docker save -o "$folder/images/canevif.tar" "$@"; docker save -o "$folder/postgres.tar" "$postgres"
# Cette machine refuse une priorité mémoire négative, que Kubernetes donne à ses pods : un relais la ramène à zéro devant runc.
cat > "$folder/runc" <<'RELAIS'
#!/bin/sh
bundle=; before=; for one; do [ "$before" = --bundle ] && bundle=$one; before=$one; done
[ -z "$bundle" ] || [ ! -f "$bundle/config.json" ] || sed -i 's/"oomScoreAdj":-[0-9]*/"oomScoreAdj":0/' "$bundle/config.json"
exec /bin/runc-vrai "$@"
RELAIS
chmod 755 "$folder/runc"; token=$(openssl rand -hex 16)
docker network create "$network" > /dev/null
# Le disque de la machine paraît plein à Kubernetes, qui effacerait les images inutilisées un instant ; aucun nœud ne peut les retélécharger.
keep=(--kubelet-arg=image-gc-high-threshold=100 --kubelet-arg=image-gc-low-threshold=99)
for node in "${nodes[@]}"; do
  role=(agent); more=(-e K3S_URL=https://k3s-a:6443)
  [ "$node" != k3s-a ] || { role=(server --disable traefik --disable metrics-server --tls-san 127.0.0.1); more=(-p 127.0.0.1:6443:6443); }
  docker create --name "$node" --hostname "$node" --label canevif.essai=k3s --privileged --network "$network" --tmpfs /run --tmpfs /var/run -e K3S_TOKEN="$token" "${more[@]}" \
    -v "$folder/images:/var/lib/rancher/k3s/agent/images:ro" -v "$folder/partage:/partage" "rancher/k3s:$version" "${role[@]}" "${keep[@]}" > /dev/null
  docker cp -q "$node:/bin/runc" "$folder/runc-vrai"; docker cp -q "$folder/runc-vrai" "$node:/bin/runc-vrai"; docker cp -q "$folder/runc" "$node:/bin/runc"
  docker start "$node" > /dev/null
done
export KUBECONFIG=$folder/kubeconfig
until docker exec k3s-a cat /etc/rancher/k3s/k3s.yaml 2> /dev/null | sed 's/default/docker-desktop/g' > "$KUBECONFIG" && [ -s "$KUBECONFIG" ]; do sleep 1; done; chmod 600 "$KUBECONFIG"
until [ "$(kubectl get nodes --no-headers 2> /dev/null | grep -cw Ready)" = 3 ]; do sleep 2; done
# Importée par une archive, l’image de PostgreSQL perd son nom par empreinte : le lui rendre dans chaque nœud.
for node in "${nodes[@]}"; do
  docker exec -i "$node" ctr -n k8s.io images import --digests --base-name "${postgres%@*}" - < "$folder/postgres.tar" > /dev/null
  found=$(docker exec "$node" ctr -n k8s.io images ls | awk -v digest="${postgres#*@}" 'index($0, digest) { print $1; exit }')
  [ "$found" = "$postgres" ] || docker exec "$node" ctr -n k8s.io images tag --force "$found" "$postgres" > /dev/null
done
{ printf 'apiVersion: storage.k8s.io/v1\nkind: StorageClass\nmetadata: { name: partage }\nprovisioner: kubernetes.io/no-provisioner\n'
  for n in 1 2 3 4 5 6; do printf -- '---\napiVersion: v1\nkind: PersistentVolume\nmetadata: { name: partage-%s }\nspec: { storageClassName: partage, capacity: { storage: 50Gi }, accessModes: [ReadWriteOnce], persistentVolumeReclaimPolicy: Retain, hostPath: { path: /partage/v%s } }\n' "$n" "$n"; done; } | kubectl apply -f - > /dev/null
kubectl -n kube-system rollout status deployment/coredns --timeout=180s > /dev/null; kubectl -n kube-system rollout status deployment/local-path-provisioner --timeout=180s > /dev/null
echo "Prêt : export KUBECONFIG=$KUBECONFIG"
