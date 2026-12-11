# Convertir un paragraphe en post-it

## Parcours

- Un membre éditeur sélectionne un paragraphe libre. **Convertir en post-it** est accessible dans la barre de sélection et dans le menu contextuel. Après confirmation par le serveur, le post-it occupe le même emplacement et reste sélectionné. [Changement de type](https://support.mural.co/s/article/switch-object-type)
- L’objet conserve son identifiant et son incarnation, son texte, ses formats de plage, ses liens, ses commentaires membres et sa géométrie. Le rendu adopte la forme et l’apparence de post-it à partir des propriétés communes.
- **Annuler** restaure le type précédent. **Rétablir** restaure le post-it sur le même objet. Si l’objet, son texte, ses styles, son verrou ou ses rattachements ont changé, l’action d’historique est refusée. Le retour au paragraphe ne masque ni commentaire visiteur ni réaction apparue après conversion.
- La commande est réservée aux membres éditeurs. Les cibles ou sources de copies liées actives, les objets intégrés à un cadre ou à un groupe et l’atelier privé sont refusés. La conversion volontaire d’un post-it arbitraire, les autres familles et les sélections multiples restent ouvertes.

## Contrat et concurrence

- Écriture membre dédiée avec compte épinglé, session fraîche, mandat de tableau et preuve d’organisation. Une comparaison du type, de l’incarnation, de l’objet et de son format confirmé précède l’écriture. La fenêtre de journal vérifie qu’aucune mutation intervenue après l’observation ne concerne l’objet. La borne évite de relire tout l’historique pour une observation périmée.
- Après un changement de type, un brouillon de texte enrichi ouvert avant ce changement doit être relu, même si son texte et son format correspondent encore. La garde est propre à la conversion et laisse le texte enrichi cohabiter avec un déplacement de l’objet.
- Le type, le journal et l’index de recherche sont enregistrés dans la même transaction, sous le permis SQLite du texte enrichi. Le format existant reste rattaché à l’incarnation existante, sans copie de données. Le journal porte un reçu idempotent et les empreintes des états successifs. Les mises à jour ordinaires gardent leur ensemble de champs autorisés.
- La diffusion utilise un événement `update` avec le nouveau type et les valeurs nécessaires pour conserver l’encre des paragraphes historiques. Un binaire précédent peut relire le tableau et son journal. Le modèle membre historique applique ces champs et conserve le format courant. Les projections invitées repartent d’un instantané canonique si leur protocole delta ne peut pas représenter la conversion.

[Parcours navigateur](../../tests/browser/object-conversion.spec.mjs) · [Droits, concurrence et retour de version](../../tests/product/object-conversion.test.mjs)
