# Recette · Navigation conditionnelle

Utiliser Node 24, les dépendances verrouillées et un port isolé avec `CANEVIF_TEST_PORT`. La recette ne demande aucun compte réel.

1. Créer trois cadres et une case interactive. Sur un bouton direct, ouvrir la condition, vérifier l’ancienne destination proposée, annuler, puis appliquer une règle à deux cibles. Rejouer en lecture seule, avec un changement distant, avec un bouton recréé et avec une interruption avant confirmation. Vérifier la révision et le focus à chaque essai.
2. Ouvrir deux profils lecteurs. Cocher dans un profil et activer le même bouton dans les deux. Vérifier les destinations, le clavier et le toucher à 390 px, le reset, la révocation et les états après une mise à jour distante pendant un rendu. Observer absence d’écriture et de relance du raster au changement local.
3. Répéter avec la case sur un écran précédent. Vérifier le lien direct historique, la copie complète, le collage partiel et le retour sur une image antérieure. Relever les identités des deux images, la persistance, la validation atomique et les droits observés.

Construire avec `pnpm build`, lancer les tests produit des cibles et les spécifications navigateur du prototype. Activer `CANEVIF_ALL_BROWSERS=1` pour la recette Chromium, Firefox et WebKit. Associer les journaux au commit exact.
