# Activités ouvertes aux invités d’une organisation

Sur une installation HTTPS qui a activé la participation par code, le propriétaire d’une organisation peut autoriser explicitement l’invitation à une activité. Cette règle est initialement désactivée. Le propriétaire courant d’un tableau éligible ouvre un code temporaire depuis l’atelier. L’invité utilise le même lien, le même QR et la même page mobile que pour les tableaux personnels.

## Critères d’acceptation

- C01. Le propriétaire de l’organisation peut lire et modifier la règle avec le compte épinglé, une session courante et les contrôles d’organisation applicables. Une version par organisation empêche l’écrasement concurrent. Le changement est journalisé sans code ni cookie.
- C02. Le propriétaire courant et actif du tableau partage seulement une activité ouverte, avec une politique autorisée, une classification qui permet la réplication et sans obligation SSO. Le code est remis une fois. Le propriétaire peut faire avancer ou retirer un code autorisé.
- C03. En HTTPS, un invité ouvre la page de participation sur mobile, rejoint avec le code et répond. Le cookie sécurisé et la portée distincte permettent uniquement la question, sa réponse et les résultats agrégés après clôture. L’accès au tableau, à sa liste d’objets et aux APIs membres reste protégé par le compte.
- C04. Chaque admission, lecture conditionnelle et réponse relit la politique, la classification, la portée, le propriétaire actif et la session émettrice. Un transfert, un changement de portée, une restriction, une révocation ou une obligation SSO retire l’accès. Un retour à la configuration précédente ne réactive pas l’ancien code ou ses sessions.
- C05. Les tableaux personnels gardent le parcours existant. Une rétrogradation vers T273 refuse les codes des tableaux d’organisation et conserve les données. Un nouveau démarrage reprend seulement les invitations encore valides. Prouver l’intégrité SQLite et la recette sur trois moteurs.
