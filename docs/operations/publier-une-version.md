# Publier une version

Réservé au propriétaire du dépôt. Aucune session ni aucun agent ne lance ce bouton.

## Publier

1. Dans le dépôt, onglet **Actions**, puis **Publier une version** dans la liste de gauche.
2. **Run workflow**, à droite. Laisser la branche proposée, puis appuyer sur le bouton vert **Run workflow**.
3. Quand la passe est verte, l’ouvrir : son résumé donne le lien de la page. Elle est aussi dans **Releases**, marquée « Latest ».

Le bouton ne propose qu’une version : celle dont les contrôles sont terminés. Il reprend l’image contrôlée, relève de nouveau ses failles, puis met en ligne l’étiquette `vX.Y.Z` et ses fichiers. S’il n’y a rien à publier, il le dit et s’arrête.

**Tant que la PR nº 5 n’est pas fusionnée**, le bouton s’appelle encore « Publier une préversion ». Il publie la même version, mais son étiquette se pose alors sur l’ancien code de la branche par défaut. Fusionner d’abord : [réglages GitHub](reglages-github.md).

## Si la passe est rouge

Rien n’est en ligne, sauf si le message dit le contraire. Le message d’erreur est en haut de la passe.

| Message | Que faire |
|---|---|
| Aucune version n’est prête | Rien : les contrôles de la suivante ne sont pas terminés |
| L’étiquette existe déjà | Cette version est déjà en ligne. Rien n’a été remplacé |
| Un brouillon existe déjà | Le supprimer dans **Releases**, puis recommencer |
| Faille sans accord, correctif paru, accord terminé | Il faut une décision ou une nouvelle image |
| Les résultats, la page ou l’image ne sont pas ceux du commit | La version suivante est en cours de préparation |

## Préparer la version suivante

1. Changer `version` dans `package.json` et compléter [les nouveautés](../../CHANGELOG.md). Pousser. Toute la CI doit être verte sur ce commit.
2. Écrire son identifiant dans `suivante`, dans `scripts/agent/bouton/version.json`, et pousser : GitHub construit l’image et la garde 90 jours. Ce que le bouton propose ne change pas.
3. Contrôler cette image : failles, essais d’installation, de mise à jour et de retour (`scripts/agent/essais/`).
4. Remplir [la page](publication/page.md) et [les contrôles](publication/controles.md) avec les résultats de ce commit, et inscrire son empreinte au [registre](../security/controls.md).
5. Écrire le même identifiant dans `publiee`, et pousser. Le bouton propose alors cette version.

## À savoir

- GitHub ne laisse le bouton poser l’étiquette sur le commit exact que si ses flux d’automatisation sont ceux de la branche par défaut ([règle de GitHub](https://docs.github.com/en/rest/releases/releases#create-a-release)). Sinon, elle se pose sur cette branche, et la page donne le lien du code exact.
- Le bouton exécute les scripts de la branche par défaut au moment du clic. Qui peut écrire sur cette branche peut donc changer ce qu’il publie.
