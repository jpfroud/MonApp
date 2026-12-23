# Publier une préversion avec le bouton

Réservé au propriétaire du dépôt. Aucune session ne lance ce bouton.

## Une seule fois : poser le bouton

1. Connecté à GitHub, ouvrir [cette page préremplie](https://github.com/jpfroud/MonApp/new/codex/monapp-apercu?filename=.github/workflows/publier-preversion.yml&value=name%3A%20Publier%20une%20pr%C3%A9version%0A%23%20Bouton%20du%20propri%C3%A9taire.%20Aucune%20session%20ne%20le%20lance.%20Guide%20%3A%20docs%2Foperations%2Fbouton-preversion.md.%0Aon%3A%0A%20%20workflow_dispatch%3A%0A%20%20%20%20inputs%3A%0A%20%20%20%20%20%20version%3A%0A%20%20%20%20%20%20%20%20description%3A%20Version%20%C3%A0%20publier%0A%20%20%20%20%20%20%20%20type%3A%20choice%0A%20%20%20%20%20%20%20%20default%3A%20Derni%C3%A8re%20pr%C3%A9version%20contr%C3%B4l%C3%A9e%0A%20%20%20%20%20%20%20%20options%3A%0A%20%20%20%20%20%20%20%20%20%20-%20Derni%C3%A8re%20pr%C3%A9version%20contr%C3%B4l%C3%A9e%0A%20%20%20%20%20%20%20%20%20%20-%20Dernier%20%C3%A9tat%20du%20d%C3%A9veloppement%2C%20non%20contr%C3%B4l%C3%A9%0Apermissions%3A%0A%20%20contents%3A%20write%0A%20%20actions%3A%20read%0Ajobs%3A%0A%20%20preversion%3A%0A%20%20%20%20uses%3A%20jpfroud%2FMonApp%2F.github%2Fworkflows%2Fpublication-preversion.yml%40codex%2Fcanevif-suite-v3%0A%20%20%20%20with%3A%0A%20%20%20%20%20%20version%3A%20%24%7B%7B%20inputs.version%20%7D%7D%0A).
2. Vérifier que le nom du fichier est `.github/workflows/publier-preversion.yml`, puis appuyer sur **Commit changes…**, en haut à droite.
3. Garder **Commit directly to the `codex/monapp-apercu` branch**, puis **Commit changes**.

Ce fichier ne change plus ensuite : il appelle le flux de la branche `codex/canevif-suite-v3`. Si la page s’ouvre vide, copier le texte de [publier-preversion.yml](../../.github/workflows/publier-preversion.yml).

## Chaque fois : publier

1. Dans le dépôt, onglet **Actions**, puis **Publier une préversion** dans la liste de gauche.
2. **Run workflow**, à droite. Laisser la branche proposée. Choisir la version :
   - **Dernière préversion contrôlée** : celle que la session a essayée, avec ses résultats ;
   - **Dernier état du développement, non contrôlé** : la page commence par ce qui n’a pas été vérifié.
3. Appuyer sur le bouton vert **Run workflow**. Quand la passe est verte, l’ouvrir : son résumé donne le lien de la page. Elle est aussi dans **Releases**.

## Si la passe est rouge

Rien n’est en ligne, sauf si le message dit le contraire. Le message d’erreur est en haut de la passe.

| Message | Que faire |
|---|---|
| L’étiquette existe déjà | Cette version est déjà en ligne. Rien n’a été remplacé. |
| Un brouillon existe déjà | Le supprimer dans **Releases**, puis recommencer. |
| Faille sans accord, correctif paru, accord terminé | Le dire à la session : il faut une décision ou une nouvelle image. |
| Les résultats, la page ou l’image ne sont pas ceux du commit | Le dire à la session : une préversion est en cours de préparation. |

## À savoir

- L’étiquette créée par le bouton est posée sur la branche par défaut, pas sur le commit publié : GitHub interdit au jeton d’Actions de la poser sur un commit dont les flux diffèrent de cette branche ([règle de GitHub](https://docs.github.com/en/rest/releases/releases#create-a-release)). La page donne le lien du code exact ; les archives « Source code » ne sont pas celles de la version.
- Le bouton exécute les scripts de `codex/canevif-suite-v3` au moment du clic. Qui peut écrire sur cette branche peut donc changer ce qu’il publie.
