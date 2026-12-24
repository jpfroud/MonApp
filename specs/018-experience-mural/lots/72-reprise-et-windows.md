# Lot 72 · Reprendre où l’on était, installation Windows complète

**But.** Trois retours du propriétaire sur la septième préversion (`c2e490e9`), essayée sous Windows. Tâche T87.

- **A.** « Dans Mural, quand on quitte le board et qu’on revient dessus, on revient à l’endroit où on a quitté. »
- **B.** « je comprends pas pourquoi je ne peux pas inviter quelqu’un qui n’a pas de compte. J’avais demandé à ce que par défaut on puisse le faire. »
- **C.** « j’ai toujours pas vu l’interface d’admin général. L’admin de tout le produit, pas juste d’un espace. »

Cause de B et C : l’installation Windows du guide est en HTTP. Les liens visiteurs demandent HTTPS et `MONAPP_VISITOR_LINKS` ; l’administration générale demande une migration puis une désignation.

## Attendu

1. Dernière vue gardée par personne et par tableau : centre et zoom. Jamais visible par d’autres, effacée à la déconnexion, nombre de tableaux borné, aucun changement de schéma.
2. Priorités : lien vers un objet, un commentaire ou une présentation ; dernière vue ; vue de départ du tableau ; cadrage du contenu.
3. Rechargement, retour arrière, autre onglet, visiteur, suivi, présentation, recherche ; 1440 et 390 px ; trois moteurs ; aucun saut au premier affichage.
4. Un script PowerShell dans le ZIP de la préversion installe, met à jour et revient en arrière, en HTTPS local, visiteurs et administration générale compris. Il remet l’ancienne installation si une étape échoue.
5. La fenêtre Partager dit la vraie raison quand HTTPS manque ; l’administration générale a une entrée visible.
6. Limites gardées : cookies sûrs et origine HTTPS exacte pour les visiteurs, aucune désignation automatique, rien d’activé dans l’image seule. Relecture de sécurité.

## Résultat

### A · Reprendre où l’on était

- Un tableau se rouvre au même centre et au même zoom, dès la première image, même à un endroit vide ; « Cadrer le contenu » est alors affiché près du zoom. Vrai depuis l’accueil, la recherche, « Précédent », un rechargement et un autre onglet, et dans une fenêtre d’une autre taille.
- `src/last-view.ts` garde tout dans le navigateur : par compte pour un membre (100 tableaux, effacés à la déconnexion), par onglet pour un visiteur (effacé quand il ferme sa visite). Rien ne part au serveur.
- La vue de départ sert à la première visite, et tant que la personne n’a rien déplacé. Sa fenêtre et l’aide le disent.
- Une présentation ou la zone imposée d’un groupe ne remplace pas l’endroit quitté. Une vue suivie, elle, compte : c’est ce que l’on regardait en partant.

**Limites.** Avec une taille de tableau déclarée, un endroit hors de cette surface se rouvre à son bord. Recharger une adresse qui désigne un objet ramène à l’objet. Le même tableau dans deux onglets : le dernier déplacement l’emporte.

## Décisions prises en autonomie

- **Par navigateur, pas par compte.** L’aide publique de Mural ne dit ni où la dernière vue est gardée, ni ce que devient une vue de départ au retour (recherches du 24 décembre 2026 dans support.mural.co et learning.mural.co). Autre option : une table au serveur, donc un changement de schéma. Retour en arrière : retirer `readLastView` de `src/App.tsx` et de `src/visitor/use-visitor-visit.ts`.
- **Une session expirée garde les vues**, seule une déconnexion demandée les efface : la personne reprend où elle était après s’être reconnectée. Elles ne contiennent que des identifiants de tableaux et des coordonnées.
