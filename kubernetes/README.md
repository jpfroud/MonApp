# Canevif sur Kubernetes, OpenShift et Docker Desktop

Une base commune, et des surcouches qui n’écrivent que les différences. `kubectl` ou `oc` suffit : ni Node, ni autre outil.

| Dossier | Contenu |
|---|---|
| [`base/`](base/kustomization.yaml) | Canevif à un pod, PostgreSQL, sauvegarde de nuit, règles réseau, sondes. Marche seule sur un Kubernetes ordinaire |
| [`overlays/`](overlays) | `openshift` : Route, identités données par le projet, certificat de la base donné par le cluster. `docker-desktop` : un PC, `https://localhost:8443`. `openshift-plusieurs-pods` et `docker-desktop-plusieurs-pods` : [un choix à préparer](../docs/operations/plusieurs-pods.md) |
| [`components/`](components) | Les options, à ajouter à une surcouche |
| [`exemple/`](exemple/kustomization.yaml) | Le seul fichier à copier et à remplir pour une installation |

**Un seul pod, sauf choix contraire.** Un second Canevif refuse alors la base déjà servie, et une mise à jour coupe le service le temps d’un redémarrage. Avec une surcouche `-plusieurs-pods`, le service continue.

## Docker Desktop, sous Windows

Dans Docker Desktop : Settings, Kubernetes, « Enable Kubernetes ». Puis coller la [ligne d’installation](../README.md#essayer) et choisir Kubernetes. Les commandes de cette page se lancent ensuite depuis le dossier `Canevif\canevif-1.0.0` de votre compte :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1
```

| Pour | Ajouter |
|---|---|
| Un autre port, si 8443 est pris par l’installation de `canevif.ps1` | `-Port 8444` |
| Confier l’administration générale à un compte déjà créé | `-Administrateur moi@exemple.fr` |
| Mettre à jour | `-MettreAJour`. La base est d’abord sauvegardée |
| Revenir à la version d’avant, et inversement | `-Retour`. Les données restent celles d’aujourd’hui |
| Sauvegarder la base dans le cluster | `-Sauvegarder`. Une archive se fait aussi chaque nuit, ou au retour du PC s’il était éteint |
| Retirer Canevif en gardant ses données | `-Desinstaller`. Relancer sans option les reprend |

Le script n’agit que sur le contexte `docker-desktop` dont l’adresse est ce PC. Il ne lit ni ne touche l’installation faite par `canevif.ps1` : les deux ont chacune leurs données, et peuvent tourner ensemble sur deux ports.

- **Mémoire** : donner au moins 4 Go à Docker Desktop.
- **« Reset Kubernetes Cluster »**, ou passer de kubeadm à kind, peut effacer les données. Aucune commande d’ici ne les efface.
- **kubeadm ou kind** : en kubeadm, le cluster voit les images de Docker. En kind, chaque nœud a les siennes ; si l’image manque, le script l’y copie. En cas de refus, il conseille kubeadm.
- **Autres postes du réseau** : le script essaie le port sur l’adresse du PC et avertit s’il y répond. Sur un réseau partagé, le fermer alors dans le pare-feu Windows : n’importe qui pourrait s’y créer un compte.
- **Restaurer une archive** : pas encore de commande Windows. [Sortir l’archive](../docs/operations/plusieurs-pods.md#surveiller) du volume `canevif-postgres-sauvegarde`, puis [la rendre](../docs/operations/postgresql.md#sur-openshift-ou-kubernetes), depuis un terminal Bash (WSL). PowerShell 5.1 abîmerait l’archive.
- **Port fermé** : si Docker Desktop n’ouvre pas le port, le script donne la commande `kubectl port-forward` à lancer.

## OpenShift

### Installer

Copier `exemple/` à côté, par exemple `kubernetes/chez-nous/`, et remplir l’image avec son empreinte, l’adresse, le projet, puis la classe de stockage si celle du cluster ne convient pas. Stockage bloc, en `ReadWriteOnce`.

```bash
oc apply -k kubernetes/chez-nous --dry-run=server
oc apply -k kubernetes/chez-nous
oc -n canevif rollout status deployment/canevif --timeout=10m
```

- **Mots de passe.** Le Job `canevif-cles` les tire au sort dans le cluster et crée le Secret `canevif-base`. Il ne remplace jamais un Secret présent. Son compte peut créer un Secret, pas en lire un. Si le projet n’autorise pas à créer un Role, [les créer soi-même](../docs/operations/postgresql.md#openshift) et ajouter la pièce `cles-fournies`.
- **Adresse.** Elle s’écrit une fois, dans `CANEVIF_PUBLIC_ORIGIN`, sans port. La Route, l’Ingress et les sondes la suivent grâce à `components/adresse`, à garder en dernier.
- **Réglages.** Tous vont dans `configMapGenerator`. En changer un redémarre Canevif, et lui seul. Leur liste : [runbook](../docs/operations/runbook.md).
- **Adresse des clients.** Mettre dans `CANEVIF_TRUSTED_PROXY_IPS` les adresses exactes des routeurs vues par le pod. Vide, toute l’organisation compte pour une seule adresse dans les limites d’essais. Vérifier depuis deux postes avant la production.
- **Liens visiteurs.** Ouverts par cette surcouche. `CANEVIF_VISITOR_LINKS=0` et `CANEVIF_VISITOR_CONTRIBUTION=0` les coupent ; le second seul les limite à la lecture.

Les pods passent sans identité écrite, pour l’accès `restricted-v2`. Contrôlé contre les types de l’API et le type Route d’OpenShift, **jamais sur un vrai cluster**.

### Reprendre une installation faite avec les anciens rendus

Les noms, les étiquettes et les volumes n’ont pas changé : la nouvelle version se pose par-dessus.

Regarder d’abord où sont les données :

```bash
oc -n canevif get statefulset/canevif-postgres --ignore-not-found
```

**Aucune réponse** : elles sont dans SQLite. C’est le cas de `52b40a9`, installée d’après son guide, et des versions plus anciennes. **Elles ne se reprennent pas.** Installer dans un projet neuf, à une autre adresse, et garder l’ancienne installation pour les relire. Poser la nouvelle par-dessus donnerait un Canevif vide ; l’ancien fichier resterait dans le volume `canevif-data`, et l’ancien manifeste le rouvrirait.

**Une réponse** : `52b40a9` a été installée avec PostgreSQL, son option. Elle se met à jour sur place :

1. Sauvegarder : [commandes](../docs/operations/postgresql.md#sauvegarder-et-restaurer).
2. Ajouter le mot de passe du compte de sauvegarde, que `52b40a9` n’avait pas. Sans lui, PostgreSQL ne démarre pas.
   ```bash
   (set -o pipefail; openssl rand -hex 32 | tr -d '\n' | base64 -w0 | sed 's/.*/{"data":{"backup-password":"&"}}/' \
     | oc -n canevif patch secret canevif-base --type merge --patch-file /dev/stdin)
   ```
3. Dans la copie d’`exemple/`, **garder la classe de stockage et les tailles d’origine** : elles ne se changent pas ainsi. Les lire avec `oc -n canevif get pvc`, puis décommenter le bloc `patches`. Y reprendre aussi chaque réglage de l’ancien manifeste.
4. `oc diff -k kubernetes/chez-nous`, relire, puis appliquer.

Pour revenir, appliquer de nouveau l’ancien manifeste. L’ancienne version ne démarre que si elle connaît le schéma en place : [revenir à la version précédente](../docs/operations/runbook.md#revenir-à-la-version-précédente).

## Un autre Kubernetes

`kubectl apply -k` sur une copie d’`exemple/` qui part de `../base`. Sans adresse publique, Canevif s’ouvre par `kubectl port-forward service/canevif 4173:4173`, à `http://localhost:4173`, sans liens visiteurs. Avec une adresse, ajouter `ingress`, le Secret TLS `canevif-tls` et les deux réglages des liens. [Ce que l’Ingress doit garantir](../docs/operations/plusieurs-pods.md#ce-que-lingress-doit-faire).

**Les règles réseau ne valent que si le réseau du cluster les applique** : le vérifier. Le Job fabrique aussi le certificat de la base, valable dix ans. Pour le vôtre, créer d’avance le Secret `canevif-postgres-tls` avec `tls.crt`, `tls.key` et `ca.crt`, au nom `canevif-postgres.<espace>.svc`.

## Options

À lister sous `components`, avant `adresse`.

| Pièce | Effet | À fournir |
|---|---|---|
| `ia` | [IA compatible OpenAI](../docs/operations/ia-installation.md) | Secret `canevif-ai`, clé `api-key` ; `CANEVIF_AI_BASE_URL`, `CANEVIF_AI_MODEL` |
| `ia-autorite` | Autorité propre au serveur de modèles | ConfigMap `autorite-ia`, clé `ca.crt` |
| `ia-modeles` | Plusieurs modèles, à la place de `ia` | ConfigMap `modeles-ia`, clé `models.json` ; clés dans `canevif-ai` |
| `sso` | [Connexion d’organisation](../docs/operations/sso-installation.md) | Secret `canevif-oidc`, clé `client-secret` ; `CANEVIF_OIDC_ISSUER`, `CANEVIF_OIDC_CLIENT_ID` |
| `sortie-fermee` | Canevif ne sort plus que vers sa base et les noms du cluster | Une règle de plus pour l’IA et le fournisseur d’identité |
| `base-fournie` | PostgreSQL de l’organisation, aucun ici. À plusieurs pods, prendre `base-fournie-plusieurs-pods` à la place | [Trois objets et deux adresses](../docs/operations/postgresql.md#openshift) |
| `base-fournie-plusieurs-pods` | La même chose à plusieurs pods : le Job `canevif-schema` prépare cette base. Leur partie commune est `base-fournie-commun`, à ne pas prendre seule | Les mêmes objets, l’adresse à trois endroits, 16 connexions par pod |
| `cles-fournies` | Ni Job, ni compte, ni Role pour les mots de passe | [Les Secrets créés à la main](../docs/operations/postgresql.md#openshift). Hors OpenShift, qui fournit le certificat de la base, créer aussi `canevif-postgres-tls` : `tls.crt` au nom `canevif-postgres.<espace>.svc`, `tls.key` et `ca.crt` |
| `sans-sauvegarde` | Pas de sauvegarde de nuit | Une autre sauvegarde |
| `ingress` | Adresse publique sans Route | Secret `canevif-tls`, et la classe du contrôleur si ce n’est pas `nginx` |
| `adresse` | Recopie l’adresse publique partout | `CANEVIF_PUBLIC_ORIGIN`, obligatoire : sans adresse publique, retirer cette pièce, sinon le rendu échoue |
| `appels` | Appels de groupe, relais dans le pod, un seul pod | Secrets `canevif-appels` et `canevif-relais`, image `canevif-relais` |
| `appels-reprise` | Les mêmes, le relais fabriquant ses identifiants | Secret `canevif-relais`, image `canevif-relais` |
| `plusieurs-pods`, `version-precedente` | Service à plusieurs pods, mise à jour sans coupure | [Plusieurs pods](../docs/operations/plusieurs-pods.md) |

Ouvrir une sortie de plus, avec `sortie-fermee` :

```yaml
patches:
  - target: { kind: NetworkPolicy, name: canevif-egress }
    patch: |
      - op: add
        path: /spec/egress/-
        value: { to: [{ ipBlock: { cidr: 10.0.0.8/32 } }], ports: [{ protocol: TCP, port: 443 }] }
```

### Appels de groupe

- `livekit.yaml`, dans `canevif-relais`, est un **objet JSON** : `"port": 7880`, `"bind_addresses": ["127.0.0.1"]`, et les mêmes clés que `canevif-appels`. Avec `appels-reprise`, sans clés.
- Quatre identités sont écrites : `12021:12001` pour Canevif, `12020:12000` pour le relais, `12000` pour le volume. Un projet OpenShift en admet d’autres : les changer **ensemble**, par un patch. Si l’accès du projet impose un espace d’identités propre au pod, y ajouter `hostUsers: false`.
- Le Secret du relais absent n’empêche pas les tableaux de s’ouvrir : seuls les appels manquent. Les ports média se publient à part.
- L’image se construit depuis ce dépôt : `docker build -f Dockerfile.call-relay -t canevif-relais:<version> .`, puis la pousser dans votre registre.
- Si le relais perd son superviseur, ou si le conteneur `canevif` redémarre seul, les appels manquent alors que le pod reste prêt. Le journal de Canevif le dit, avec la commande : remplacer le pod. Le relais ne se relance pas seul, exprès : il garde la clé des entrées déjà données, et une personne retirée pourrait revenir dans l’appel. [Vérifier les appels](../specs/006-appels-groupe/quickstart.md#5-qualification-openshift-distincte).

## Plusieurs pods sur Docker Desktop

Pour voir Canevif continuer quand un pod tombe, puis quand tous sont remplacés. C’est **une installation de plus**, dans l’espace `canevif-pods`, avec sa propre base, vide : les deux autres ne changent pas. Prévoir 6 Go de mémoire pour Docker Desktop.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -PlusieursPods
```

Canevif s’ouvre sur <https://localhost:8445>. Créer un compte et un tableau, l’ouvrir dans deux fenêtres, puis lancer la démonstration :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -PlusieursPods -Demonstration
```

1. Elle montre les deux pods, puis attend **Entrée**.
2. Elle arrête net le pod qui tient ce tableau. Continuer d’écrire : la page se reconnecte seule, le plus souvent en moins de dix secondes. Un pod neuf arrive.
3. **Entrée** encore : elle remplace tous les pods, un par un, comme une mise à jour. Compter deux à trois minutes.
4. Vérifier que tout ce qui a été écrit est là, une seule fois.

Une vraie mise à jour : lancer le script du ZIP suivant avec `-PlusieursPods`. `-Retour`, `-Desinstaller` et `-Administrateur` valent aussi, avec cette option. `-Port` ne se donne qu’à l’installation, jamais avec une de ces trois.

- **Deux pods, sans plus** : l’autoscaler demande metrics-server, que Docker Desktop ne fournit pas. Pour voir un troisième pod arriver sous charge, appliquer son manifeste officiel et lui ajouter `--kubelet-insecure-tls`, réservé à un PC.

## Vérifier un changement

`node --test tests/kubernetes/*.test.mjs` demande `kubectl` et Python avec PyYAML. `tests/kubernetes/api.sh` fait valider chaque surcouche par un cluster jetable. La CI joue les deux.
