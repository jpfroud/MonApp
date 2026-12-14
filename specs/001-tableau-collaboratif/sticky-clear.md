# Réutiliser les post-it d’une sélection

## Usage

Un éditeur conserve les supports et l’organisation de son atelier. Il peut vider en une action les libellés, les styles de plage, les étiquettes et les liens de ses post-it, puis récupérer le lot avec Annuler. Le [geste décrit par Mural](https://www.mural.co/blog/product-release-notes) inclut aussi le retrait des réactions. Dans cette étape Canevif, les réactions restent attachées à leur auteur et à la note. Aucune délégation pour effacer celles d’un autre participant. Les commentaires, croquis et liaisons restent en place.

## Critères et limites

- **VC1** Le clic droit, Maj + F10 et Ctrl ou ⌘ + Retour arrière sur le canevas proposent **Vider le contenu** à un éditeur dont la sélection comporte de 1 à 200 post-it modifiables. Hors d’un champ d’édition, le raccourci ne supprime jamais les objets, même si la commande n’est pas disponible. Conserver le raccourci de suppression habituel. Ne pas solliciter un aperçu ou une nouvelle confirmation pour cette commande annulable. Décrire ce qui est conservé.
- **VC2** L’action préserve les positions, dimensions, formes, fonds, styles du papier, groupes complets et cadres. Un lot déjà vide ne crée ni révision ni étape d’historique. Une sélection mixte, protégée, liée, partielle ou en conflit ne provoque aucune modification. Respecter les restrictions de copie, de session, d’atelier, de classement et les valeurs anciennes non restaurables.
- **VC3** Le texte brut et enrichi, les listes, étiquettes et liens sont effacés ensemble. Les autres personnes voient le résultat en direct et après rechargement. Une seule étape d’annulation restitue les valeurs de chaque note. Le rétablissement efface à nouveau tout le lot.
- **VC4** L’action garde la sélection et la révision connues lors de l’appui. Refuser toute modification concurrente d’une cible depuis cette observation, y compris si elle semble à nouveau identique. Pour l’historique, utiliser la révision confirmée. Un changement extérieur au lot n’invalide pas une sélection stable.
- **VC5** Vérifier les deux sens avant la première écriture. Si le service ne reconnaît pas l’extension, ne pas proposer la commande. Après une perte de réponse, le même lot doit être reconnu avant toute nouvelle écriture. Aucune donnée à placer dans la file hors ligne d’un ancien client.

## Plan après revue technique

Négocier `stickyClearBatches=1` et la capacité `stickyClearBatches: true` sur la connexion membre. Enveloppe spécifique `{type:'op-batch-sticky-clear', id, draftScope, operations, stickyClear:{direction, observedRevision, items}}`. Le sens est `clear` ou `restore`. Chaque entrée, dans le même ordre que les opérations, conserve `{objectId, text, tags, linkUrl, textFormat}` avec le texte source (chaîne vide si absent), la liste d’étiquettes (vide si absente), le lien (ou null) et le format enrichi complet (ou null). Chaque opération ne contient que `{id, kind:'update', objectId, patch:{text,tags,linkUrl}}` avec les nouvelles valeurs (chaîne vide, liste vide et null pour le vidage). Le serveur vérifie et normalise chaque direction sans élargir le lot standard. Vérifier le format et les valeurs observées, la taille des messages dans les deux sens et les protections du lot avant d’appliquer la transaction avec son empreinte. La diffusion respecte les capacités de chaque lecteur et contient le format explicite, y compris null. Ne pas publier les anciennes données du vidage. Conserver une seule entrée d’historique dans le client à confirmation du lot. Aucun nouveau droit ni changement de schéma.

## Vérifications

- [x] VC1 à VC5 · Service, refus, transaction sans écriture partielle, reprise et compatibilité.
- [x] VC1 à VC5 · Gestes, menu, clavier, sélection, historique, essais avec deux personnes et contrôles de concurrence.
- [x] Relecture indépendante et intégration des constats.

Le scénario de perte de réponse couvre aussi l’entrée en séance avant le rejeu. Une indisponibilité temporaire ne retire plus la commande de l’historique. Le relâchement du modificateur avant Retour arrière et le déplacement du menu pendant l’appui disposent de tests de régression.
