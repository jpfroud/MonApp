# Contribuer à Canevif

Merci. Un ticket clair aide autant que du code, en français ou en anglais.

- **Un défaut ou une idée** : [ouvrir un ticket](https://github.com/jpfroud/canevif/issues/new/choose). Inventez les noms et les contenus de vos captures.
- **Une faille de sécurité** : jamais dans un ticket public. Voir [SECURITY.md](SECURITY.md).
- **Un changement important** : en parler dans un ticket avant de l’écrire.

## Installer

Il faut Node.js 24, pnpm 11 et PostgreSQL 16, sous Linux ou WSL : les essais passent par des scripts Bash. Ailleurs, `POSTGRES_BIN` donne le dossier des programmes de PostgreSQL.

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev          # http://127.0.0.1:5173, avec sa propre base dans .local/postgres
```

`docker compose up --build` évite d’installer PostgreSQL.

## Vérifier

| Commande | Ce qu’elle contrôle |
|---|---|
| `pnpm check` | Les types |
| `pnpm check:texts` | Les textes de l’interface et leur traduction |
| `pnpm test` | Le serveur, sur un PostgreSQL jetable |
| `pnpm build` | La construction |
| `pnpm exec playwright install chromium`, puis `pnpm test:e2e` | Les parcours dans le navigateur |
| `python3 -m unittest discover -s tests/starter` | La structure du dépôt et les liens de la documentation |

La CI rejoue tout sous Chromium, Firefox et WebKit. `CI Success` doit être vert avant une fusion.

## Proposer un changement

1. Partir d’une branche, avec un seul sujet.
2. Écrire un essai qui échoue sans le changement. Aucun essai n’est retiré ni affaibli pour passer.
3. Écrire les textes de l’interface en français et en anglais : [mode d’emploi](docs/engineering/langues.md). Si l’aide change, relancer `node scripts/user-guide.mjs`.
4. Après une mise à jour de dépendance livrée, refaire les mentions : `pnpm list --prod --depth Infinity --json | node scripts/third-party-notices.mjs`.
5. N’ajouter ni secret, ni donnée réelle, ni adresse personnelle.
6. Remplir le modèle de la demande de fusion avec ce qui a vraiment été vérifié.

Une décision de structure s’écrit dans un [ADR](docs/adr/0000-template.md). [Architecture](docs/architecture/overview.md) · [Contrat de la CI](docs/engineering/ci-contract.md) · [Changer le schéma de la base](docs/operations/postgresql.md)

## Avec un agent de code

Une grande partie de Canevif a été écrite avec des agents d’IA. Leurs règles sont dans [AGENTS.md](AGENTS.md). Vous n’avez pas besoin de ces outils pour contribuer.

## Licence de votre contribution

En proposant un changement, vous le placez dans le domaine public sous [The Unlicense](LICENSE), et vous confirmez en avoir le droit. Un fichier repris d’un autre projet garde sa licence : dites-le, et joignez-la.
