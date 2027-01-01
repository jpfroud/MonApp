# Canevif on Kubernetes, OpenShift and Docker Desktop

A common base, and overlays that write only the differences. `kubectl` or `oc` is enough: neither Node nor any other tool.

| Folder | Content |
|---|---|
| [`base/`](base/kustomization.yaml) | Single-pod Canevif, PostgreSQL, nightly backup, network policies, probes. Works on its own on an ordinary Kubernetes |
| [`overlays/`](overlays) | `openshift`: Route, identities given by the project, database certificate given by the cluster. `docker-desktop`: one PC, `https://localhost:8443`. `openshift-plusieurs-pods` and `docker-desktop-plusieurs-pods`: [a choice to prepare](../docs/operations/plusieurs-pods.md) |
| [`components/`](components) | The options, to be added to an overlay |
| [`exemple/`](exemple/kustomization.yaml) | The only file to copy and fill in for an installation |

**A single pod, unless you choose otherwise.** A second Canevif then refuses the database already being served, and an update interrupts the service for the duration of a restart. With a `-plusieurs-pods` overlay, the service continues.

## Docker Desktop, on Windows

In Docker Desktop: Settings, Kubernetes, “Enable Kubernetes”. Then paste the [installation line](../README.md#try-it) and choose Kubernetes. The commands on this page are then run from the `Canevif\canevif-1.0.0` folder of your account:

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1
```

| To | Add |
|---|---|
| Use another port, if 8443 is taken by the `canevif.ps1` installation | `-Port 8444` |
| Entrust general administration to an account already created | `-Administrateur moi@exemple.fr` |
| Update | `-MettreAJour`. The database is backed up first |
| Go back to the previous version, and the other way round | `-Retour`. The data remains today’s data |
| Back up the database in the cluster | `-Sauvegarder`. An archive is also made every night, or when the PC comes back on if it was off |
| Remove Canevif while keeping its data | `-Desinstaller`. Running again without an option picks the data up again |

The script acts only on the `docker-desktop` context whose address is this PC. It neither reads nor touches the installation made by `canevif.ps1`: each has its own data, and both can run together on two ports.

- **Memory**: give Docker Desktop at least 4 GB.
- **“Reset Kubernetes Cluster”**, or moving from kubeadm to kind, can delete the data. No command here deletes it.
- **kubeadm or kind**: with kubeadm, the cluster sees Docker’s images. With kind, each node has its own; if the image is missing, the script copies it there. If this is refused, it recommends kubeadm.
- **Other computers on the network**: the script tries the port on the PC’s address and warns if it answers there. On a shared network, then close it in the Windows firewall: anyone could create an account there.
- **Restore an archive**: no Windows command yet. [Take the archive out](../docs/operations/plusieurs-pods.md#monitor) of the `canevif-postgres-sauvegarde` volume, then [restore it](../docs/operations/postgresql.md#on-openshift-or-kubernetes), from a Bash terminal (WSL). PowerShell 5.1 would damage the archive.
- **Port closed**: if Docker Desktop does not open the port, the script gives the `kubectl port-forward` command to run.

## OpenShift

### Install

Copy `exemple/` alongside, for example to `kubernetes/our-site/`, and fill in the image with its digest, the address, the project, then the storage class if the cluster’s own is not suitable. Block storage, in `ReadWriteOnce`.

```bash
oc apply -k kubernetes/our-site --dry-run=server
oc apply -k kubernetes/our-site
oc -n canevif rollout status deployment/canevif --timeout=10m
```

- **Passwords.** The `canevif-cles` Job draws them at random in the cluster and creates the `canevif-base` Secret. It never replaces an existing Secret. Its account can create a Secret, not read one. If the project does not allow creating a Role, [create them yourself](../docs/operations/postgresql.md#openshift) and add the `cles-fournies` component.
- **Address.** It is written once, in `CANEVIF_PUBLIC_ORIGIN`, without a port. The Route, the Ingress and the probes follow it thanks to `components/adresse`, to be kept last.
- **Settings.** All go into `configMapGenerator`. Changing one restarts Canevif, and only Canevif. Their list: [runbook](../docs/operations/runbook.md).
- **Client addresses.** Put in `CANEVIF_TRUSTED_PROXY_IPS` the exact addresses of the routers as seen by the pod. If empty, the whole organization counts as a single address in the attempt limits. Check from two computers before production.
- **Visitor links.** Opened by this overlay. `CANEVIF_VISITOR_LINKS=0` and `CANEVIF_VISITOR_CONTRIBUTION=0` turn them off; the second alone limits them to viewing.

The pods pass without a written identity, for `restricted-v2` access. Checked against the API types and the OpenShift Route type, **never on a real cluster**.

### Take over an installation made with the old renderings

The names, labels and volumes have not changed: the new version is applied on top.

First look at where the data is:

```bash
oc -n canevif get statefulset/canevif-postgres --ignore-not-found
```

**No answer**: it is in SQLite. This is the case for `52b40a9`, installed according to its guide, and for older versions. **This data cannot be carried over.** Install in a new project, at another address, and keep the old installation to reread it. Applying the new one on top would give an empty Canevif; the old file would remain in the `canevif-data` volume, and the old manifest would open it again.

**An answer**: `52b40a9` was installed with PostgreSQL, its option. It is updated in place:

1. Back up: [commands](../docs/operations/postgresql.md#back-up-and-restore).
2. Add the password of the backup account, which `52b40a9` did not have. Without it, PostgreSQL does not start.
   ```bash
   (set -o pipefail; openssl rand -hex 32 | tr -d '\n' | base64 -w0 | sed 's/.*/{"data":{"backup-password":"&"}}/' \
     | oc -n canevif patch secret canevif-base --type merge --patch-file /dev/stdin)
   ```
3. In the copy of `exemple/`, **keep the original storage class and sizes**: they cannot be changed this way. Read them with `oc -n canevif get pvc`, then uncomment the `patches` block. Also carry over there each setting of the old manifest.
4. `oc diff -k kubernetes/our-site`, review, then apply.

To go back, apply the old manifest again. The old version starts only if it knows the schema in place: [go back to the previous version](../docs/operations/runbook.md#go-back-to-the-previous-version).

## Another Kubernetes

`kubectl apply -k` on a copy of `exemple/` that starts from `../base`. Without a public address, Canevif is opened through `kubectl port-forward service/canevif 4173:4173`, at `http://localhost:4173`, without visitor links. With an address, add `ingress`, the `canevif-tls` TLS Secret and the two link settings. [What the Ingress must guarantee](../docs/operations/plusieurs-pods.md#what-the-ingress-must-do).

**The network policies are only worth something if the cluster’s network enforces them**: check this. The Job also makes the database certificate, valid for ten years. To use yours, create in advance the `canevif-postgres-tls` Secret with `tls.crt`, `tls.key` and `ca.crt`, for the name `canevif-postgres.<namespace>.svc`.

## Options

To be listed under `components`, before `adresse`.

| Component | Effect | To provide |
|---|---|---|
| `ia` | [OpenAI-compatible AI](../docs/operations/ia-installation.md) | Secret `canevif-ai`, key `api-key`; `CANEVIF_AI_BASE_URL`, `CANEVIF_AI_MODEL` |
| `ia-autorite` | Certificate authority specific to the model server | ConfigMap `autorite-ia`, key `ca.crt` |
| `ia-modeles` | Several models, instead of `ia` | ConfigMap `modeles-ia`, key `models.json`; keys in `canevif-ai` |
| `sso` | [Organization sign-in](../docs/operations/sso-installation.md) | Secret `canevif-oidc`, key `client-secret`; `CANEVIF_OIDC_ISSUER`, `CANEVIF_OIDC_CLIENT_ID` |
| `sortie-fermee` | Canevif can only go out to its database and the cluster’s names | One more rule for AI and the identity provider |
| `base-fournie` | The organization’s PostgreSQL, none here. With several pods, use `base-fournie-plusieurs-pods` instead | [Three objects and two addresses](../docs/operations/postgresql.md#openshift) |
| `base-fournie-plusieurs-pods` | The same with several pods: the `canevif-schema` Job prepares this database. Their common part is `base-fournie-commun`, not to be used alone | The same objects, the address in three places, 16 connections per pod |
| `cles-fournies` | No Job, account or Role for the passwords | [The Secrets created by hand](../docs/operations/postgresql.md#openshift). Outside OpenShift, which provides the database certificate, also create `canevif-postgres-tls`: `tls.crt` for the name `canevif-postgres.<namespace>.svc`, `tls.key` and `ca.crt` |
| `sans-sauvegarde` | No nightly backup | Another backup |
| `ingress` | Public address without a Route | Secret `canevif-tls`, and the controller’s class if it is not `nginx` |
| `adresse` | Copies the public address everywhere | `CANEVIF_PUBLIC_ORIGIN`, required: without a public address, remove this component, otherwise the rendering fails |
| `appels` | Group calls, relay in the pod, a single pod | Secrets `canevif-appels` and `canevif-relais`, image `canevif-relais` |
| `appels-reprise` | The same, with the relay making its own credentials | Secret `canevif-relais`, image `canevif-relais` |
| `plusieurs-pods`, `version-precedente` | Service on several pods, update without interruption | [Several pods](../docs/operations/plusieurs-pods.md) |

Open one more outbound destination, with `sortie-fermee`:

```yaml
patches:
  - target: { kind: NetworkPolicy, name: canevif-egress }
    patch: |
      - op: add
        path: /spec/egress/-
        value: { to: [{ ipBlock: { cidr: 10.0.0.8/32 } }], ports: [{ protocol: TCP, port: 443 }] }
```

### Group calls

- `livekit.yaml`, in `canevif-relais`, is a **JSON object**: `"port": 7880`, `"bind_addresses": ["127.0.0.1"]`, and the same keys as `canevif-appels`. With `appels-reprise`, without keys.
- Four identities are written: `12021:12001` for Canevif, `12020:12000` for the relay, `12000` for the volume. An OpenShift project allows others: change them **together**, through a patch. If the project’s access requires a user namespace specific to the pod, add `hostUsers: false`.
- A missing relay Secret does not prevent boards from opening: only the calls are missing. The media ports are published separately.
- The image is built from this repository: `docker build -f Dockerfile.call-relay -t canevif-relais:<version> .`, then push it to your registry.
- If the relay loses its supervisor, or if the `canevif` container restarts alone, calls are missing although the pod remains ready. The Canevif log says so, with the command: replace the pod. The relay does not restart on its own, on purpose: it keeps the key of the entries already given, and a removed person could come back into the call. [Check calls](../specs/006-appels-groupe/quickstart.md#5-qualification-openshift-distincte).

## Several pods on Docker Desktop

To see Canevif continue when a pod goes down, then when all are replaced. This is **one more installation**, in the `canevif-pods` namespace, with its own database, empty: the other two do not change. Allow 6 GB of memory for Docker Desktop.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -PlusieursPods
```

Canevif opens at <https://localhost:8445>. Create an account and a board, open it in two windows, then start the demonstration:

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -PlusieursPods -Demonstration
```

1. It shows the two pods, then waits for **Enter**.
2. It abruptly stops the pod that holds this board. Keep writing: the page reconnects on its own, most often in less than ten seconds. A new pod arrives.
3. **Enter** again: it replaces all the pods, one by one, like an update. Allow two to three minutes.
4. Check that everything that was written is there, only once.

A real update: run the script from the next ZIP with `-PlusieursPods`. `-Retour`, `-Desinstaller` and `-Administrateur` also apply, with this option. `-Port` is given only at installation, never with one of these three.

- **Two pods, no more**: the autoscaler requires metrics-server, which Docker Desktop does not provide. To see a third pod arrive under load, apply its official manifest and add `--kubelet-insecure-tls` to it, reserved for a PC.

## Check a change

`node --test tests/kubernetes/*.test.mjs` requires `kubectl` and Python with PyYAML. `tests/kubernetes/api.sh` has each overlay validated by a throwaway cluster. CI runs both.
