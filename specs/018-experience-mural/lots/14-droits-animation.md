# Lot 14 · Droits et animation

**But.** Combler quatre écarts avec Mural ([référence, section 9](../reference-mural.md#9-animation)) qui demandent de toucher aux droits ou aux données. Tâche T29. Après les lots 04, 06 et 07.

**Accord.** Le propriétaire a accepté le 22 décembre 2026 d’ajouter ces quatre points, donc une commande de droits, un rôle et des champs nouveaux. Cet accord ne couvre ni une migration de données réelles, ni un déploiement.

1. **Quitter un tableau.** Un participant retire son propre accès, depuis le menu ⋮ de l’accueil et le menu du titre, après confirmation. Dire ce qui arrive à ses objets, à ses favoris et à ses brouillons. Un propriétaire seul ne peut pas quitter son tableau. Un accès reçu par un salon ou un groupe d’annuaire ne se retire pas ainsi : l’expliquer.
2. **Plusieurs animateurs.** Le propriétaire donne et retire ce rôle à des membres. Lister dans le plan chaque commande aujourd’hui réservée au propriétaire (minuteur, verrous, outils, mode privé, vote, présentation, rassemblement) et dire laquelle s’ouvre. Partage, suppression et gestion des rôles restent au propriétaire. Un visiteur n’anime pas.
3. **Une case par outil.** Post-it, texte, tableaux et import se masquent aussi, chacun séparément. Le serveur refuse ce qui est masqué ; l’interface ne fait pas que le cacher.
4. **Son commun du minuteur.** L’animateur le choisit pour tous ; chacun peut couper le son sur son appareil.

**Méthode.** Écrire d’abord un plan court dans cette fiche : matrice des droits, champs facultatifs absents des tableaux existants, compatibilité pendant une bascule et après un retour à la préversion précédente, copies et sauvegardes. Le faire relire par `enterprise-reviewer` avant le code, puis relire le code par `enterprise-security-reviewer`. Un ADR pour le rôle d’animateur.

**Vérifier.** Tests négatifs pour chaque droit, côté serveur : lecteur, commentateur, éditeur, animateur, visiteur, ancien membre, droit retiré pendant l’action. Concurrence entre deux animateurs. Parcours à trois navigateurs, à 1440 et 390 px.

**Résultat.** À remplir par la sous-session.
