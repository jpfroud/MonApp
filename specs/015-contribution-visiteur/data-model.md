# Données et transitions

| Entité | Données et invariants |
|---|---|
| Lien visiteur | Un tableau, émetteur propriétaire, empreinte du jeton, date d’expiration, protection facultative. Une entrée additive de contribution référence le lien et porte une version d’admission. L’absence d’entrée définit la lecture seule. Les identifiants de contribution se distinguent au niveau cryptographique des identifiants historiques. |
| Session de contribution | Identifiant opaque stable pendant l’admission, empreinte du cookie, lien, échéance et pseudonyme local au tableau. Le compte membre, l’e-mail et les menus de gestion restent hors de cette session. Retirer un lien supprime les accès qu’il porte. |
| Écriture de scène | Un tableau, une révision, un identifiant d’opération, un auteur de session opaque et un résultat canonique. Le reçu compare aussi le contenu normalisé. L’attribution historique reste disponible après expiration du lien, dans la durée de conservation du tableau. |
| Politique d’organisation | Autorisation dédiée et désactivée initialement, version de politique et preuves applicables à la portée courante. L’admission vérifie l’émetteur, l’organisation, le placement, le résultat de classification et le régime SSO. |

Les empreintes de liens de contribution protégés et non protégés emploient des domaines distincts. Pour les sessions, l’empreinte porte la classe du cookie et le serveur exige la même classe sur le lien. Une ligne de rôle ou de phrase secrète manquante ne donne pas une admission de remplacement.

Le binaire historique lit la scène principale et ignore les tables additives. Il doit refuser les identifiants de contribution, et les transitions qu’il connaît doivent fermer durablement les autorisations devenues invalides. Garder les références d’audit utiles sans conserver les valeurs des identifiants d’accès. L’historique membre candidat rapproche les journaux par révision pour garder l’ordre et identifier clairement la source visiteur.

Les états sont **émis**, **admis** puis **fermé**. Une session expirée, révoquée ou rendue inéligible ne réapparaît pas si la politique, le placement ou le binaire revient en arrière. Un propriétaire doit émettre une nouvelle autorisation après fermeture. Une écriture acquittée reste dans la scène et dans l’historique du tableau.
