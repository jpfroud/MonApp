# Plan des périphériques d’appel

## Contexte

Le contrôleur WebRTC initialise deux emplacements d’envoi par pair. Le changement de périphérique réutilise ces emplacements et la file de signalisation existante. Le navigateur divulgue les libellés et les identifiants selon ses permissions. [Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/) · [WebRTC](https://www.w3.org/TR/webrtc/#dom-rtcrtpsender-replacetrack)

## Mise en œuvre

1. Étendre l’état de l’appel avec les entrées visibles, les choix confirmés et la liste des sorties accessibles. Actualiser après capture et changement de périphérique. Les numéros de requête existants expirent à la coupure de la source et à la fermeture de l’appel.
2. Capturer une piste candidate avec la contrainte de périphérique exacte. Garder la piste active jusqu’à la fin des remplacements dans les files par pair. La candidate reste désactivée pendant la préparation. Une barrière courte empêche un autre travail de remplacer son emplacement avant la décision. Restaurer les expéditeurs après un refus. Fermer une liaison devenue inutilisable si sa restauration échoue. Arrêter immédiatement une candidate déjà acquise à la révocation.
3. Mettre les sélecteurs natifs dans le volet de l’appel. Appliquer la sortie aux éléments audio distants via les API disponibles. Conserver un choix confirmé en mémoire et rétablir les lecteurs déjà modifiés en cas de refus. [API de sortie audio](https://www.w3.org/TR/audio-output/)
4. Tester le moteur avec des pistes et expéditeurs contrôlés, puis prolonger la recette Chromium avec le vrai moteur navigateur, une liste de périphériques synthétique et le serveur normal sur boucle locale. Exécuter le contrôle TypeScript et les tests produit des appels existants.

## Revue des invariants

Les listes vides et les identités masquées ont des conséquences distinctes pour le choix précédent. Pendant un partage confirmé, une nouvelle caméra peut être sélectionnée pour un usage ultérieur. Une capture vidée par la fin du bail dispose seulement de sa propre piste. La politique de capture, les droits serveur, le signal WebSocket, les données et le runtime de déploiement réutilisent ceux du paquet T273.

## GSTACK REVIEW REPORT

| Revue | État | Décision |
|---|---|---|
| plan-eng-review | Revue du plan local | Utiliser les emplacements WebRTC existants. La piste candidate reste désactivée pendant les remplacements. Rétablir les expéditeurs en cas de refus. |
| Confidentialité | Invariants établis | Aucun identifiant de périphérique dans le protocole, les journaux ou la persistance. Couper la source à la disparition confirmée et respecter le retrait d’accès. |
| Recette | Définie | Vérifier les courses avec des pistes contrôlées et les actions dans Chromium avec un vrai appel local et une liste synthétique de périphériques. |

Les appels à 25 participants et la qualification des sorties sur des périphériques physiques restent des vérifications distinctes. [Appels vidéo Miro](https://help.miro.com/hc/en-us/articles/21992143796754-Video-calls)
