# Recherche technique · Contrôles de prototype

## D1 · Définition explicite dans un objet natif

**Décision** · Créer une entrée de palette interactive dédiée. Le rectangle porte sa propre définition et le libellé déjà éditable du tableau. Les formes décoratives restent valides, y compris les cases groupées existantes.

**Motif** · L’objet natif bénéficie déjà du cadrage, des droits, de l’annulation et de la manipulation de la géométrie. Le contrôle n’ajoute aucun identifiant dépendant à mettre à jour dans une copie.

**Autres approches examinées** · Déduire l’intention du dessin, de son texte ou d’un lien vers le cadre courant rendrait interactifs certains tableaux antérieurs. Réutiliser la forme groupée pour l’interaction imposerait de définir un ancrage et un libellé entre deux objets que l’éditeur peut séparer. [Palette existante](../../src/wireframe-components.ts#L37) · [Test de l’annulation](../../tests/browser/wireframe-components.spec.mjs#L118)

## D2 · Validation de l’objet et de ses restaurations

**Décision** · Valider la définition entière à la création, dans les archives et après application d’un patch qui touche son invariant. Utiliser le même prédicat pur pour produire les contrôles du lecteur.

**Motif** · Une validation de champ seule ne voit pas le type de l’objet ni les valeurs préexistantes. La restauration d’un objet effacé repasse par la validation native. La copie d’une version remet en place un tableau dans la transaction d’archive.

**Autres approches examinées** · Un filtre dans le lecteur cacherait une définition incohérente sans protéger les archives ou la reprise. Étendre l’ensemble des gardes d’objets dépasserait le changement requis. [Entrée objet](../../server/validation.mjs#L185) · [Archives](../../server/store.mjs#L1206) · [Récupération](../../server/store.mjs#L3492)

## D3 · État de jeu et rendu autorisé

**Décision** · Une case native liée à l’ouverture du lecteur donne le comportement clavier et le signal d’état. La projection et le bitmap portent l’identité du même travail. Une opération confirmée de retrait invalide l’incarnation du contrôle.

**Motif** · Le pipeline de rendu est asynchrone. Sa clé de navigation seule peut rester stable après une mise à jour des objets. Le flux existant expose déjà les créations et suppressions dans l’ordre requis pour détecter une recréation dans un lot.

**Autres approches examinées** · Stocker le choix par identifiant de tableau dans un cache partagé prolongerait le choix hors de sa session. Relancer le rendu après chaque activation ferait attendre un rendu et pourrait déplacer le focus. [Rendu](../../src/PrototypePlayer.tsx#L30) · [Lots confirmés](../../src/App.tsx#L3419)

## D4 · Retour sur image

**Décision** · Tester séparément l’entrée de JSON et le retour sur une copie de volume avec le prédécesseur épinglé par le plan.

**Motif** · La validation source refuse les propriétés inconnues. Le rendu d’un volume ou la copie d’un instantané ne suivent pas tous le même chemin. Une observation de parser ne prouve pas l’expérience de l’ancienne image ni la conservation de la définition au retour.

**Autres approches examinées** · Retirer le marqueur du JSON sans avertissement perdrait la définition. Généraliser la compatibilité à partir du démarrage seul omettrait les écritures et la récupération d’une suppression. [Qualification](plan.md#qualification-du-prédécesseur)
