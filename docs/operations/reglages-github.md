# Réglages GitHub à faire une fois

Pour le propriétaire du dépôt. Cinq gestes, dans l’ordre, environ dix minutes. Aucun ne déploie Canevif ni ne touche à des données.

**Pourquoi.** GitHub ne lance la surveillance et les mises à jour que depuis la branche de référence. La vôtre date d’avant Canevif v3. La recommandation : y faire entrer la v3, l’appeler `main`, puis la protéger. Les sessions continuent sur `codex/canevif-suite-v3`, et le bouton de publication s’appelle désormais « Publier une version ».

## 1. Faire entrer la v3

Ouvrir la [PR nº 5](https://github.com/jpfroud/canevif/pull/5). Vérifier en bas que **CI Success** est vert ; sinon, attendre. Ensuite, choisir **Create a merge commit** (surtout pas « Squash »), puis **Merge pull request** et **Confirm merge**. Ne pas supprimer la branche ensuite.

## 2. L’appeler `main`

Ouvrir les [branches](https://github.com/jpfroud/canevif/branches). Sur la ligne `codex/monapp-apercu`, sous **Default** : menu **…**, **Rename branch**, écrire `main`, valider.

**Pour la 1.0.0, publier ici**, avant les gestes suivants : [le bouton](publier-une-version.md). L’étiquette `v1.0.0` montre alors exactement le code de l’image. Un changement des fichiers `.github/workflows` entré avant la publication l’en empêcherait.

## 3. La protéger

1. Ouvrir [ce fichier](https://github.com/jpfroud/canevif/raw/main/docs/operations/regle-main.json) et l’enregistrer (Ctrl + S).
2. Ouvrir les [règles](https://github.com/jpfroud/canevif/settings/rules), puis **New ruleset**, **Import a ruleset**, choisir ce fichier.
3. Avant **Create**, vérifier : **Active** ; aucune ligne dans **Bypass list** ; cible **Default** ; **Require status checks** avec **CI Success** et **Require branches to be up to date** cochés.

Désormais, rien n’entre dans `main` sans une CI entièrement verte. **Ce geste allume aussi la fusion automatique des correctifs.** L’option « Allow auto-merge » de GitHub n’est pas nécessaire : la laisser éteinte.

## 4. Allumer les alertes

Ouvrir [Advanced Security](https://github.com/jpfroud/canevif/settings/security_analysis) et appuyer sur **Enable** pour :

- **Private vulnerability reporting** : `SECURITY.md` y renvoie déjà ;
- **Dependabot alerts** et **Dependabot security updates** ;
- la détection de secrets (**Secret scanning** ou **Secret Protection**), puis **Push protection**.

Ne pas appuyer sur **Set up** à côté de **CodeQL analysis** : il est déjà fourni par un fichier, et l’onglet **Security** montrera ses 12 signalements, déjà lus, sans défaut réel.

## 5. Vérifier

Dans **Actions**, ouvrir [Surveillance quotidienne](https://github.com/jpfroud/canevif/actions/workflows/surveillance.yml), puis **Run workflow**. Après une dizaine de minutes, un ticket dit ce qui reste à régler. Il aura des lignes dès le premier jour : c’est normal.

## Ce qui change ensuite

- Une session ouvrira une nouvelle PR de `codex/canevif-suite-v3` vers `main` pour la suite du travail. Vous la fusionnez avec **Create a merge commit**, une fois la CI verte. Si un correctif est entré entre-temps, GitHub demande d’abord de la mettre à jour, puis rejoue la CI.
- Vous recevez les mises à jour mineures et majeures sous forme de PR à accepter. Les correctifs entrent seuls.
- Si GitHub Actions tombe en panne et qu’il faut agir : [règles](https://github.com/jpfroud/canevif/settings/rules), passer **Enforcement status** à **Disabled**, puis le remettre aussitôt après.
- **Ne jamais recréer un dépôt nommé `MonApp`** sur ce compte. Le dépôt s’appelait ainsi jusqu’au 27 décembre 2026, et les versions 1.0.0 à 1.0.2 y cherchent encore leurs mises à jour : GitHub les renvoie ici tant que l’ancien nom reste libre.
- L’ancienne PR nº 2 peut être fermée : sa mise à jour est déjà dans `main`.

Règles complètes : [mises à jour et surveillance](mises-a-jour.md).
