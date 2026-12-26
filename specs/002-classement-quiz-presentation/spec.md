# Classement cumulatif des quiz en présentation commune

Un éditeur choisit 2 à 20 cadres racines inclus dans une présentation commune et un cadre de résultats distinct. Depuis chaque cadre choisi, il ouvre une question de type quiz. Un membre peut répondre normalement ou accepter de participer au classement sous un pseudonyme propre à cette exécution avant sa première réponse. Chaque dernière réponse correcte vaut 1 000 points. Une manche manquée ou une réponse incorrecte vaut zéro. Une personne volontaire ayant répondu figure dans le classement, même à zéro. Les ex æquo partagent leur rang. Les totaux deviennent visibles après publication depuis le cadre final, lorsque toutes les manches sont clôturées. Le lecteur retrouve son score même hors de la page courante.

## Critères d’acceptation

- C01. Créer une exécution avec des cadres vivants, distincts et inclus. Une préparation à la fois sur le tableau. La reprendre après redémarrage en relançant la présentation commune. Pouvoir abandonner une préparation. Rejeter une génération obsolète, une omission, un cadre imbriqué, un autre tableau et un appel depuis une autre étape de présentation.
- C02. L’ouverture associe une seule activité inédite au cadre dans la même transaction. Le rejeu exact ne crée ni double activité ni double manche. Répondre, corriger ou clôturer avec les règles du quiz existant. Une manche ordinaire ou issue d’un autre tableau ne peut compter dans cette exécution.
- C03. Enregistrer l’inscription volontaire avant le premier bulletin dans les manches liées. Utiliser un pseudonyme aléatoire par exécution. Une réponse ordinaire reste privée et n’inscrit personne automatiquement. Les invités continuent à répondre aux activités ordinaires.
- C04. Publier depuis le cadre final quand toutes les manches attendues sont fermées et encore valides. Calculer et figer rangs et scores une fois, avec pagination stable. Tenir compte de la dernière réponse confirmée. Garder les scores hors des exports, scènes, copies et relectures publiques.
- C05. Vérifier session, compte épinglé, rôle et preuve SSO de l’organisation à chaque lecture et mutation. Interdire la consultation en cas de révocation ou de cadre masqué. Jusqu’à la publication, aucune réponse d’autrui, identité, solution active ou score ne transite. Les résultats publiés exposent pseudonyme, rang et total seulement.
- C06. Réussir un aller-retour du paquet avec le schéma SQLite additif sur une base de recette. Vérifier tests HTTP/WS, Firefox, Chromium et WebKit, clavier et petit écran. Mesurer séparément la publication au plafond des réponses.

## Périmètre de cet incrément

Le barème de cet incrément est fixe et la participation classée se fait depuis un compte membre. Les incréments de durée et de vitesse sont décrits séparément. Le classement multi-manches pour invités reste un écart documenté. Le code et les essais utilisent des données fictives. [Chronométrage](../004-quiz-chronometre/spec.md) · [Barème de vitesse](../010-quiz-vitesse/spec.md)
