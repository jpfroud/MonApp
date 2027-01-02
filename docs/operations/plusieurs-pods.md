# Several pods and updates without interruption

> **A single pod remains the rule.** Several is a choice made by operations: another overlay, shared keys, a larger database. The trials were passed on a throwaway Kubernetes, **never on a real OpenShift or with real people**: [what is proven, and what is not](../../specs/018-experience-mural/lots/44-d8-epreuves.md). Start with a trial.

Choose several pods to update without stopping the service, to continue when a pod goes down, or beyond 750 people at the same time. Do not choose them with **group calls**: Canevif then refuses to start.

| | One pod | Several pods |
|---|---|---|
| Overlay | `openshift`, `docker-desktop` or the base | The same one, followed by `-plusieurs-pods` |
| Update | `Recreate`: the old one stops, then the new one starts. 8 to 10 s without service, measured on a throwaway Kubernetes | One more pod, then one fewer, never fewer than planned |
| Number of pods | 1 | From 2 to 10, set by the load |
| Application volume | One, for the visitor link key | None |

## On a Kubernetes without OpenShift

[Install](../../kubernetes/README.md#another-kubernetes). The pods pass the Kubernetes `restricted` standard.

### What the Ingress must do

No setting applies to all controllers: give them as annotations of the `canevif` Ingress, through a patch.

| Need | Otherwise |
|---|---|
| Keep the public `Host` | Canevif refuses the request |
| WebSocket, and at least 310 s of inactivity without a response | Live updates are cut off and resume constantly |
| Request body as large as the accepted files | An import or an image fails with 413 |
| Remove `Forwarded` and `X-Real-IP`, **replace** `X-Forwarded-For` with the client’s address | Canevif ignores these headers: the whole organization counts as a single address in the attempt limits. Appending, without replacing, has the same effect |
| With several pods: a cookie that keeps the browser on its pod | During an update, a page opens empty: the old pod does not know the files of the new version |

The controller’s addresses are declared in `CANEVIF_TRUSTED_PROXY_IPS`, one by one; a controller whose pods change address means coming back to this. `nginx`, for example, adds `X-Real-IP` by default: remove it in its configuration.

The OpenShift Route sets this cookie itself. Without the Route, check that the cookie is in place **before** moving to several pods: nothing checks it for you. A browser that blocks third-party cookies does not have this guarantee for a board embedded in another page.

## Move to several pods

### Prepare once

The shared keys go into the `canevif-cles` Secret. `current`, 64 hexadecimal digits, is required; the installation Job creates it. An installation that moves from one to several pods also puts `visitor-link-key` there, the key from its `canevif-data` volume: without it, visitor links already sent still open, but their address can no longer be shown again. [Details and key change](postgresql.md#shared-keys).

This move requires a stop: Canevif scaled to zero, then the new overlay. PostgreSQL also restarts, with 250 connections instead of 100.

### Update

The order matters, and `oc apply` does not wait for a Job to finish.

```bash
copie=sauvegarde-$(date -u +%Y%m%d-%H%M%S)
# 1. back up, under a new name; 2. the database and its schema; 3. the pods, one by one. A failure stops everything that follows.
oc create job --from=cronjob/canevif-postgres-sauvegarde "$copie" \
  && oc wait --for=condition=complete --timeout=30m "job/$copie" && oc logs "job/$copie" \
  && oc delete job/canevif-schema job/canevif-cles --ignore-not-found \
  && oc apply -k kubernetes/our-site -l 'app.kubernetes.io/name in (canevif-postgres,canevif-schema,canevif-reglages,canevif-cles)' \
  && oc wait --for=condition=complete --timeout=30m job -l app.kubernetes.io/name=canevif-schema \
  && oc apply -k kubernetes/our-site \
  && oc rollout status deployment/canevif
```

- **The schema is changed while the old version is serving, if the step only adds.** Otherwise the Job fails and nothing changes: the service must be stopped for that version. [Details](postgresql.md#change-the-schema).
- The schema owner account is read only by this Job. The Canevif pods no longer have it, and the backup has its own, read-only.
- `version-precedente` component, with the `canevif-precedent` image under `images`: each new pod copies the interface files of the previous image. Pages opened before the update finish loading. A page open for two versions must be reloaded.
- An open page learns within 10 to 24 minutes that a version is out: a discreet line, “Reload” or “Later”. It never reloads on its own, and warns if a text is not saved.

**Go back to a single pod**: after the one-pod overlay, remove what the other one had set up, otherwise the autoscaler asks for two pods again.

```bash
oc delete hpa/canevif pdb/canevif networkpolicy/canevif-pods networkpolicy/canevif-schema job/canevif-schema --ignore-not-found
```

**Roll back**: put the old image back, with `canevif-precedent` equal to the image being left, then apply. The old version starts only if it tolerates the schema steps applied since: [go back to the previous version](runbook.md#go-back-to-the-previous-version).

**After scaling to zero**, the autoscaler does not start any pod again: `oc scale deployment/canevif --replicas=2`.

### Sizing in service

| Setting | Value | Why |
|---|---|---|
| Measure | Processor, average of 400 thousandths of a core per pod | An overloaded pod levels off at around 0.6 core, because it is waiting for its database: a threshold as a percentage of a core would never be triggered |
| Add | 2 pods per minute at most, after 1 min of load | A new pod is ready in less than a minute |
| Remove | 1 pod every 5 min, after 15 quiet min | A removal moves its boards |
| `minReplicas`, `maxReplicas` | 2 and 10 | 11 pods at most: 16 fit together (`CANEVIF_PODS_MAX`), and an update temporarily adds up to 5 more |
| `POSTGRESQL_MAX_CONNECTIONS` | 250 | 16 connections per pod at worst, 5 temporary pods, 10 kept for operations, 3 of them reserved by PostgreSQL. Each one takes memory from the database: measure it. With a provided database, check its real `max_connections` |

Memory is not used as a measure: Node keeps it, and no pod would ever be removed. Measurements of one pod on PostgreSQL: [Capacity](capacite.md#one-pod-on-postgresql). **The threshold must be readjusted** on the cluster and with real usage: read `oc get hpa canevif` and the load at the moment when confirmation exceeds 100 ms, then aim for about two thirds.

Adding pods serves more boards, not a larger board: a board lives in a single pod.

### Serve more than 11 pods

No schema step and no stop: the schema allows 64. **Never tried with real pods beyond 8**; do it first on a trial installation.

1. Check that PostgreSQL keeps up: processor, disk, memory. It is the only one that writes.
2. Raise `POSTGRESQL_MAX_CONNECTIONS` to 16 per pod, temporary pods included, plus 10. Changing this setting restarts PostgreSQL.
3. Put `CANEVIF_PODS_MAX` in the `canevif` ConfigMap, from 2 to 64, at least 5 more than `maxReplicas`. The same value for all pods.
4. Raise `maxReplicas`.

**Go back to a version without `CANEVIF_PODS_MAX`** (one that does not know the `0005-places` schema step): first bring `maxReplicas` back to 10 and wait for the extra pods to leave. That version can only enter the first sixteen slots.

Beyond the limit, a pod refuses to start and says so: “16 pods already use this database”. The others continue.

### Recorded durations

On a throwaway single-node Kubernetes, with the real image, while 120 people write on a board and a workshop is under way. No confirmed change lost or duplicated.

| Event | Longest wait for a confirmation |
|---|---|
| Pod added | 0.5 s |
| Pod removed cleanly | 3.2 s |
| Pod killed | 8 s |
| Pod frozen | 22 s |
| Pod isolated from the database | 23 s |
| Network cut between the pods, database still reachable | As long as the cut for the pages that arrive at the wrong pod, nothing for the others |
| PostgreSQL restarted | 11 s |
| Everything stopped at once, database included, with no grace period | 20 s |
| Node lost, with another node in service | 45 s, without doing anything |
| Lost node that was running PostgreSQL | No recovery on its own; 20 to 25 s after the action below |
| Update with a schema step, then rollback | 3.9 s, then 3.5 s; no request refused |

**Lost node that was running PostgreSQL**: Kubernetes does not move the database on its own, because it does not know whether the old one is still writing. First make sure that this node is powered off, then `oc delete pod canevif-postgres-0 --force --grace-period=0`. **Never on a node that is merely unreachable**: two PostgreSQL would open the same data. The volume must also be able to follow to another node. Tried on three nodes, with shared storage: all confirmed writes were there.

**The 22 to 23 s of a frozen or isolated pod come from the page**, which waits for 20 s of silence before opening another connection; the other pod, for its part, takes over the board in about 5 s. This wait is not shortened: PostgreSQL takes up to 11 s to restart, and all pages would reconnect at once at the worst moment.

Removing a permission gets its response in 0.5 s; in 5 s if a pod has just died; up to 16 s when requested from an isolated pod. Details: [trials](../../specs/018-experience-mural/lots/44-d8-epreuves.md).

### What can still cause an interruption

- **PostgreSQL is alone in its pod.** Its update, a change to its settings or the stop of its node interrupts writes for the duration of a restart. A high-availability database provided by the organization avoids this.
- **Draining a node**: one Canevif pod at a time. The PostgreSQL pod is not protected.
- Two pods are placed on different nodes and zones if possible. On a single node, they go down together.
- A pod whose main thread is blocked loses its boards after 45 s. If only its connection to the database does not come back, it keeps them until the liveness probe stops it, two minutes.
- **Measure an interruption from several machines.** When nothing answers, a Kubernetes node sends one refusal per second to each machine; its other attempts stay silent and are retried after 1, 3, 7, 15, 31 then 63 s. A single machine that probes quickly can therefore show 47 or 71 s for an interruption of 15 to 40 s.
- A request of more than 12 s, such as a large download or an AI response, can be cut off when its pod stops.

## Monitor

| Signal | Alert when |
|---|---|
| `kube_cronjob_status_last_successful_time` of `canevif-postgres-sauvegarde` | More than 26 h: the backup failed or did not take place |
| Usage of the `canevif-postgres` and `canevif-postgres-sauvegarde` volumes | More than 80% |
| `kube_deployment_status_replicas_unavailable` of `canevif` | More than 10 min |
| Autoscaler at its maximum | More than 15 min |
| `canevif-schema` Job failed | Immediately: do not apply what follows |

None of these alerts is set up here: they depend on the cluster’s monitoring.

**Take the archives out of the cluster.** They are unencrypted in their volume, next to the database. As long as they do not leave it, losing the storage takes everything away. The location, the frequency and the encryption key are up to operations. A temporary pod reads them:

```bash
image=$(oc get statefulset/canevif-postgres -o jsonpath='{.spec.template.spec.containers[0].image}')
oc apply -f - <<YAML
apiVersion: v1
kind: Pod
metadata: { name: lecture-sauvegardes }
spec:
  automountServiceAccountToken: false
  restartPolicy: Never
  activeDeadlineSeconds: 3600
  securityContext: { runAsNonRoot: true, seccompProfile: { type: RuntimeDefault } }
  containers:
    - name: lecture
      image: $image
      command: [sleep, '3600']
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
      volumeMounts: [{ name: sauvegardes, mountPath: /sauvegardes, readOnly: true }]
  volumes: [{ name: sauvegardes, persistentVolumeClaim: { claimName: canevif-postgres-sauvegarde } }]
YAML
oc wait --for=condition=Ready pod/lecture-sauvegardes
archive=$(oc exec lecture-sauvegardes -- bash -c 'ls -1 /sauvegardes | sort | tail -1')
set -o pipefail
oc exec lecture-sauvegardes -- cat "/sauvegardes/$archive" | gpg --encrypt --recipient "$CLE_EXPLOITATION" --output "$archive.gpg"
oc delete pod lecture-sauvegardes
```

Nothing is written unencrypted on the computer. On a Kubernetes without OpenShift, add `runAsUser: 26`, `runAsGroup: 0` and `fsGroup: 26` to the pod’s `securityContext`. Try a restore from this copy before relying on it.
