# Ajouter directement la sélection au plan de présentation

Le [parcours de Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline) crée une zone lorsque l’on ajoute plusieurs objets au plan. Le propriétaire ou un éditeur de Canevif doit pouvoir faire de même sans devoir rechercher puis épingler une zone qu’il vient de créer.

## Parcours et critères d’acceptation

- **SP1** Au clic droit ou avec Maj + F10, proposer **Ajouter au plan de présentation** à côté de la création de zone simple pour une sélection compatible. Vérifier les conditions de [création de zone](parent-area.md) et d’[ajout au plan](outline-areas.md), le droit d’édition, la portée, la sélection depuis le début de l’appui et la compatibilité du service. Conserver les gestes sur un objet unique.
- **SP2** Le dialogue **Ajouter au plan de présentation** affiche le titre proposé, modifiable, et **Prévisualiser la zone**. Annoncer la création de la zone et son ajout à la fin du plan. Afficher ses dimensions, le nombre de racines, le changement de statut des cadres et le nombre de repères qui ne seront plus affichés séparément. Autoriser l’annulation sans écriture. **Créer la zone et ajouter au plan** fait les deux opérations ensemble. Sélectionner la zone confirmée. Garder la position des objets et l’ordre des repères existants, y compris les repères masqués et leurs consignes.
- **SP3** Au retour du service, les autres membres peuvent retrouver la zone depuis le plan. Revalider avant écriture les droits, la version complète du plan, le contexte d’atelier, le plafond de repères, la classification et les objets prévus. Refuser toute action périmée ou partielle. Reprendre une réponse perdue avec la demande initiale sans doubler zone ni repère.
- **SP4** Retirer le repère avant d’annuler le regroupement. Une fois la zone retirée, les anciens repères admissibles réapparaissent dans leur ordre. Le rétablissement recrée la zone seule puisque l’utilisateur a retiré le repère explicitement. Les menus et les messages expliquent la procédure. Préserver la protection des plans sur les anciens serveurs et le rendu des anciens clients.

## Contrat et plan technique

- Négocier par WebSocket `parentAreaOutline=1` et la capacité `parentAreaOutline: true` avec les zones parentes et les repères de cadre. Pour l’API de regroupement manuel existante, accepter `addToOutline: true` uniquement avec `parentArea: true` à l’aperçu et à la validation. Le client et le serveur conservent le format de la commande de zone seule et de l’historique.
- À l’aperçu, renvoyer en plus des champs habituels `addToOutline: true` et `nestedStepCount` (nombre de repères actifs concernés). Lier au jeton le choix d’ajout au plan et sa version complète avant rattachement. À l’application, relire la liste des repères avant de modifier les racines. Conserver leur ordre et ajouter le nouveau cadre en dernier avec sa génération de création. Réutiliser les contrôles d’écriture du plan et la transaction immédiate du regroupement. Rejeter en bloc toute erreur d’enregistrement. Ne jamais inclure les consignes ou les identifiants des repères cachés dans les réponses supplémentaires.
- Le reçu de création reste celui du regroupement. Vérifier l’égalité de la demande, y compris l’option. En cas de succès diffuser les opérations confirmées puis l’invalidation du plan. Aucun changement de schéma ni de permissions. La diffusion en direct du cadrage et le plan arborescent restent hors de ce lot.

Une modification reçue pendant l’appui sur la commande ne transforme pas une sélection multiple en épinglage individuel. Une conversion temporaire de note ou de texte conserve sa place, son titre et sa consigne hors de la vue du plan, tant que l’objet garde la même génération. Un nouvel épinglage volontaire au nouveau format remplace ce repère et démarre sans titre ni consigne.

## Tâches

- [x] SP1 à SP2 · Commande, aperçu, confirmation et reprise.
- [x] SP3 à SP4 · Transaction, compatibilité, reprise et historique.
- [x] SP1 à SP4 · Contrôles de service, essais ciblés dans les navigateurs et revue indépendante.
