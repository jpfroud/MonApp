# Mises à jour et surveillance

Rien de planifié ne tourne avant que la v3 soit dans la branche de référence, et rien ne se fusionne avant que celle-ci soit protégée : [réglages GitHub](reglages-github.md). Choix et raisons : [ADR 0009](../adr/0009-mises-a-jour-et-surveillance.md).

## Ce qui tourne

| Quand | Quoi | Où |
|---|---|---|
| Chaque PR | Tous les contrôles, résumés par `CI Success` | `product.yml` |
| Chaque jour | Failles et retards, même sans commit | `surveillance.yml` |
| Le samedi | Passe complète : trois navigateurs, serveur, Kubernetes, Windows | `product.yml` |
| Le dimanche, et à chaque entrée dans `main` | Analyse plus profonde du code, sans blocage, résultats privés dans l’onglet **Security** | `codeql.yml` |
| Le lundi | Mises à jour proposées par Dependabot | `dependabot.yml` |
| Après chaque CI verte d’une PR de Dependabot | Fusion des correctifs | `fusion-correctifs.yml` |

GitHub arrête les flux planifiés d’un dépôt public resté 60 jours sans activité. Ils se relancent dans l’onglet **Actions**.

L’heure d’un réveil n’est pas garantie : GitHub le retarde, parfois le saute, quand ses serveurs sont chargés ([documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)). Le 27 décembre 2026, les trois réveils du jour sont partis avec six à sept heures de retard ; celui de la surveillance, prévu à 3 h 41 UTC, à 10 h 41. Avant de le dire perdu, attendre la fin de la journée.

## Ce qui se fusionne seul

Uniquement des correctifs npm (x.y.**Z**) venus de Dependabot, publiés depuis au moins sept jours, quand **toute** la CI est verte sur leur commit exact et que la branche n’a pas avancé.

| Reste à une personne | Pourquoi |
|---|---|
| Mineures et majeures, même cachées dans un groupe | Elles peuvent changer un comportement |
| Tout ce que le serveur exécute (`jose`, `openid-client`, `@peculiar/x509`, `reflect-metadata`, `pg`, `ws`, `fflate`), `livekit-client`, et tout ce dont ils dépendent | Connexion, chiffrement, base de données, liaisons en direct, appels |
| Outils d’essai et de construction : `@playwright/test`, `@axe-core/playwright`, `typescript`, `vite`, `@vitejs/plugin-react` | Ils jugent ou fabriquent ce qui est livré |
| Images Docker, flux GitHub, Semgrep | Ce qui s’exécute, ou ce qui contrôle |
| Tout cas douteux ou illisible | Pas de fusion sans certitude |

Restent donc automatiques les paquets de la page et leurs types : React, PDF, icônes.

Un correctif entre dans `main`. Une version se publie depuis `codex/canevif-suite-v3` : y reporter `main` avant d’en préparer une.

Après une fusion automatique, `THIRD-PARTY-NOTICES.txt` garde les anciens numéros jusqu’à la prochaine mise à jour des mentions ; l’image, elle, le refait à chaque construction.

Délai avant de proposer une version neuve : 7 jours pour un correctif, 14 pour une mineure, 30 pour une majeure, 3 pour une image. Un correctif de sécurité est proposé sans délai ; s’il a moins de sept jours, une personne le fusionne.

Les PR de Dependabot passent la CI l’une après l’autre : chacune prend plus d’une heure, et ensemble elles bloquaient le travail d’une personne. **Un correctif de sécurité attend donc son tour.** S’il presse : **Actions**, **Canevif product checks**, annuler les passes de Dependabot qui le précèdent, puis les relancer après.

Dependabot ne propose pas ce qui n’est pas à prendre maintenant. Chaque refus porte sa raison et une date dans `dependabot.yml` ; la date passée, le ticket de surveillance le rappelle. Une faille corrigée d’un paquet npm reste proposée.

| Écarté | Jusqu’au | Pourquoi |
|---|---|---|
| `livekit-client` et l’image LiveKit | 31 janvier 2027 | À changer ensemble, après la tâche T103. Les failles du relais restent lues chaque jour |
| Mineures de `lucide-react` | 31 mars 2027 | Presque une par semaine, qui redessine des icônes sans rien corriger |
| Majeure de Node dans les images | 31 octobre 2027 | Se décide avec `engines` de `package.json` |

La liste des paquets réservés est dans `scripts/ci/correctifs.mjs`. Pour savoir pourquoi une PR attend : **Actions**, **Fusion automatique des correctifs**, dernière passe. **Pour tout arrêter** : au même endroit, menu **…**, **Disable workflow**.

## Le ticket de surveillance

Un seul ticket, tenu par `github-actions`. Il s’ouvre à la première alerte, se met à jour chaque jour, et se ferme quand tous les contrôles ont été joués sans rien trouver. Un commentaire prévient s’il y a du nouveau.

- Seules les failles **hautes et critiques** y sont. Les autres sont comptées dans la passe.
- « Contrôle interne » : un défaut possible dans le code de Canevif, ou un secret possible. Le ticket est public et n’en dit pas plus. Une session retrouve le détail avec `scripts/ci/semgrep.sh` et `scripts/agent/secrets.sh --tout` ; un vrai secret se révoque d’abord.
- « Déjà étudiées » : failles du système de la base lues une par une par un agent, sans chemin trouvé à travers Canevif ([lot 87](../../specs/018-experience-mural/lots/87-postgresql-16-16.md), liste dans `scripts/ci/failles-etudiees.json`). **Ce n’est pas un accord** : sans lui, elles gardent le ticket ouvert. Une autre version du paquet ou un correctif paru les remet parmi les alertes ordinaires.
- **Contrôle non joué** : rien ne prouve que tout va bien. Relancer la passe, puis en chercher la cause.
- Une faille acceptée disparaît du ticket jusqu’à la date de son accord, pour la version et l’image exactes. Aujourd’hui : EXC-06 pour les versions 1.0.x, EXC-07 pour 17 failles de l’image PostgreSQL livrée avec elles, EXC-08 et EXC-09 pour deux de plus dans `vim`, EXC-10 pour une de plus dans `sqlite` ; EXC-11, pour la même dans Node, n’écarte aucune alerte, et EXC-02 pour les versions d’essai d’avant. L’image reconstruite est couverte quand `package.json` porte une version 1.0.x ; le relais ne l’est jamais ([registre](../security/controls.md#exceptions)).

| Contrôle | Ce qu’il lit | Ce qu’il ne voit pas |
|---|---|---|
| Dépendances | Tout le verrou, dépendances des dépendances comprises | |
| Secrets | Tout l’historique | |
| Analyse du code | `server` et `src`, avec Semgrep | |
| Image reconstruite, dernière version publiée, relais d’appels | Système, paquets et programme Node de l’image exacte | |
| Base de données | Les images écrites dans `compose.yaml` et `kubernetes/base` : PostgreSQL avec OSV, le système avec Grype, et si une image plus récente existe | |
| Outils de la CI | Retard de Gitleaks, Trivy, pnpm et Node | |

Rejouer un contrôle : `node scripts/ci/surveillance.mjs <contrôle> releve.json`. État des réglages : `node scripts/ci/reglages.mjs`.
