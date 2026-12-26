# Réglages GitHub à faire une fois

Pour le propriétaire du dépôt. Cinq gestes, dans l’ordre, environ dix minutes. Aucun ne déploie Canevif ni ne touche à des données.

**Pourquoi.** GitHub ne lance la surveillance et les mises à jour que depuis la branche de référence. La vôtre date d’avant Canevif v3. La recommandation : y faire entrer la v3, l’appeler `main`, puis la protéger. Les sessions continuent sur `codex/canevif-suite-v3`, et le bouton de publication ne change pas.

## 1. Faire entrer la v3

Ouvrir la [PR nº 5](https://github.com/jpfroud/MonApp/pull/5). En bas, choisir **Create a merge commit** (surtout pas « Squash »), puis **Merge pull request** et **Confirm merge**. Ne pas supprimer la branche ensuite.

## 2. L’appeler `main`

Ouvrir les [branches](https://github.com/jpfroud/MonApp/branches). Sur la ligne `codex/monapp-apercu`, sous **Default** : menu **…**, **Rename branch**, écrire `main`, valider.

## 3. La protéger

1. Ouvrir [ce fichier](https://github.com/jpfroud/MonApp/raw/codex/canevif-suite-v3/docs/operations/regle-main.json) et l’enregistrer (Ctrl + S).
2. Ouvrir les [règles](https://github.com/jpfroud/MonApp/settings/rules), puis **New ruleset**, **Import a ruleset**, choisir ce fichier, et **Create** en bas de page.

Désormais, rien n’entre dans `main` sans une CI entièrement verte. **Ce geste allume aussi la fusion automatique des correctifs.** L’option « Allow auto-merge » de GitHub n’est pas nécessaire : la laisser éteinte.

## 4. Allumer les alertes

Ouvrir [Advanced Security](https://github.com/jpfroud/MonApp/settings/security_analysis) et appuyer sur **Enable** pour :

- **Private vulnerability reporting** : `SECURITY.md` y renvoie déjà ;
- **Dependabot alerts** et **Dependabot security updates** ;
- la détection de secrets (**Secret scanning** ou **Secret Protection**), puis **Push protection**.

Conseillé, au même endroit : **CodeQL analysis**, **Set up**, **Default**. Il montrera 12 signalements déjà lus, sans défaut réel ([détail](../adr/0009-mises-a-jour-et-surveillance.md)).

## 5. Vérifier

Dans **Actions**, ouvrir [Surveillance quotidienne](https://github.com/jpfroud/MonApp/actions/workflows/surveillance.yml), puis **Run workflow**. Après une dizaine de minutes, un ticket dit ce qui reste à régler. Il aura des lignes dès le premier jour : c’est normal.

## Ce qui change ensuite

- Une session ouvrira une nouvelle PR de `codex/canevif-suite-v3` vers `main` pour la suite du travail. Vous la fusionnez quand vous voulez, toujours avec **Create a merge commit**.
- Vous recevez les mises à jour mineures et majeures sous forme de PR à accepter. Les correctifs entrent seuls.
- Les anciennes PR nº 2 et 6 peuvent être fermées.

Règles complètes : [mises à jour et surveillance](mises-a-jour.md).
