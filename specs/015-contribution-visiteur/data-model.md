# Données et transitions

| Entité | Données et invariants |
|---|---|
| Lien visiteur | Un tableau, émetteur propriétaire, empreinte du jeton, date d’expiration, protection facultative. Une entrée additive de contribution référence le lien et porte une version d’admission. L’absence d’entrée définit la lecture seule. Les identifiants de contribution se distinguent au niveau cryptographique des identifiants historiques. |
| Capacité du lien | Une entrée additive `board_visitor_link_capacities` référence le lien avec suppression en cascade. Elle stocke seulement la capacité 120. Sans entrée, la limite vaut 50. La création du lien et de son éventuelle capacité partage la même transaction. |
| Session de contribution | Identifiant opaque stable pendant l’admission, empreinte du cookie, lien, échéance et pseudonyme local au tableau. Le compte membre, l’e-mail et les menus de gestion restent hors de cette session. Retirer un lien supprime les accès qu’il porte. |
| Écriture de scène | Un tableau, une révision, un identifiant d’opération, un auteur de session opaque et un résultat canonique. Le reçu compare aussi le contenu normalisé. L’attribution historique reste disponible après expiration du lien, dans la durée de conservation du tableau. |
| Connexion par lien | Un objet natif portant ses deux identifiants d’extrémité. Le journal visiteur conserve séparément les deux générations attestées. La pile v9 suit les reçus de création, d’annulation et de rétablissement. Les deux générations privées restent hors de l’objet et de ses projections. |
| Réglage de connecteur par lien | Un champ natif et sa valeur brute, avec préimage exacte et marqueur du champ dans le reçu privé. La pile v10 conserve les trois générations et la direction du changement. L’absence d’une propriété reste distincte d’une valeur explicite. |
| Politique d’organisation | Mode `closed`, `read` ou `contribute` et ensemble de classifications publiées explicitement admises, avec version incrémentée lors d’un changement. L’absence de règle vaut `closed`. Le lien conserve une garde comportant l’organisation, le placement, la version de politique, le régime SSO et les versions de classification. L’admission vérifie aussi le propriétaire actif et son appartenance. |

Les empreintes de liens de contribution protégés et non protégés emploient des domaines distincts. Pour les sessions, l’empreinte porte la classe du cookie et le serveur exige la même classe sur le lien. Une ligne de rôle ou de phrase secrète manquante ne donne pas une admission de remplacement.

Les liens et cookies d’organisation ont des domaines distincts des liens personnels. Ils exigent la garde d’organisation et la décision courante dans la même transaction. Une garde absente, devenue obsolète ou dont le rôle ne correspond plus ferme l’accès. La base du lien ne dépend plus de la session émettrice une fois l’émission confirmée. L’autorité du compte émetteur reste vérifiée jusqu’à l’échéance.

Le binaire historique lit la scène principale et ignore les tables additives. Il doit refuser les identifiants de contribution, et les transitions qu’il connaît doivent fermer durablement les autorisations devenues invalides. Garder les références d’audit utiles sans conserver les valeurs des identifiants d’accès. L’historique membre candidat rapproche les journaux par révision pour garder l’ordre et identifier clairement la source visiteur.

Les états sont **émis**, **admis** puis **fermé**. Une session expirée, révoquée ou rendue inéligible ne réapparaît pas si la politique, le placement ou le binaire revient en arrière. Un propriétaire doit émettre une nouvelle autorisation après fermeture. Une écriture acquittée reste dans la scène et dans l’historique du tableau.
