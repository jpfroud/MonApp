# Données — Appels de groupe

Le premier incrément utilise un état éphémère côté Canevif. Les tables, le volume SQLite et le format du tableau restent inchangés.

| Entité | Identité et invariants |
|---|---|
| Génération d’appel | Identifiant du tableau, génération unique, hôte, mode, nom opaque de la salle et état. Au plus une génération ouverte ou en création par tableau. Une génération fermée ne peut plus autoriser de transport. |
| Admission | `generation`, `accountId`, `sessionId`, `socket`, `mediaIdentity`, état local. Une réservation par compte est comptée dans la limite de 25. L’identité opaque est unique à l’admission, même si le compte, la session, le socket et la génération coïncident avec ceux d’une admission précédente. |
| État de contrôle | Génération ou identité média de l’admission, échéance effective, motif, opérations réseau en cours et état de confirmation. Les actions commencées avant une fermeture restent suivies jusqu’à leur annulation ou leur nettoyage. Les confirmations portent sur cette identité et génération capturées au début de l’opération. |
| Transition de tour privé | Tableau, identifiant opaque de transition, demandeur et génération ou création à fermer. Un verrou transitoire propre au tableau interdit toute ouverture, admission et reprise du mode groupe jusqu’à l’écriture confirmée du tour ou son abandon. Les retours asynchrones ne libèrent que leur propre verrou. |
| Autorisation média | Droits d’entrée et de piste sur une salle précise, identité opaque et échéance initiale bornée par les droits Canevif. Le jeton reste en mémoire et ne sert pas de preuve autonome de droit courant. |
| Transport actif | Admission, tentative de signalisation, sens du transport et état. Une reprise ne crée pas de deuxième place. Le contrôle Canevif invalide les ouvertures et reprises en course lors d’une coupure. |
| Métriques de recette | Durées et statuts normalisés, nombre de comptes et de pistes, compteurs de réception, motif agrégé et bilan de convergence. Les preuves omettent les identifiants réels, secrets, données de session et adresses réseau brutes. |

Une génération passe de **création** à **ouverte** après confirmation du relais, puis **coupure en cours** et **fermée** après confirmation de l’arrêt. Une création ou une coupure échouée ferme les admissions. Il faut nettoyer la génération avant de la retirer du suivi. Le retour du relais exige une nouvelle génération après un arrêt complet.

Une admission passe de **réservée** à **active** après contrôle courant. La marque **en retrait** interdit immédiatement la validation, la reprise et le renouvellement. La place reste comptée jusqu’à confirmation du retrait ou annulation des opérations encore en cours. Un retour ultérieur réserve une autre identité média. Les preuves SSO et les événements de la session sur le tableau peuvent raccourcir la validité d’une admission.
