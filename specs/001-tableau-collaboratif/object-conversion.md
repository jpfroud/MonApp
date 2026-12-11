# Changer le type d’un paragraphe ou d’un post-it

## Parcours

- Un membre éditeur sélectionne un paragraphe ou un post-it libre. **Convertir en post-it** et **Convertir en paragraphe** sont accessibles selon le type actuel, dans la barre de sélection et le menu contextuel. Après confirmation, l’objet garde le même emplacement et la sélection. [Changement de type](https://support.mural.co/s/article/switch-object-type)
- L’objet conserve son identifiant et son incarnation, son texte, ses formats de plage, ses liens, ses commentaires membres et sa géométrie. Le style texte explicite suit le nouveau type. Le fond de l’ancien post-it et les étiquettes vides sont traités sans devenir de l’encre ni des propriétés actives du paragraphe.
- **Annuler** restaure le type et les valeurs de style du départ. **Rétablir** applique de nouveau la conversion sur le même objet. Si son texte, ses styles, son verrou ou ses rattachements ont changé, l’action d’historique est refusée.
- La commande est réservée aux membres éditeurs. Les cibles ou sources de copies liées actives, les objets intégrés à un cadre ou à un groupe et l’atelier privé sont refusés. Lors du passage de post-it à paragraphe, un croquis, une étiquette, une réaction, un commentaire invité, un badge de dernier éditeur, un jeton de gestion actif ou un connecteur créé par un invité bloque la conversion avant toute écriture. Les autres familles et les sélections multiples restent ouvertes.

## Contrat et concurrence

- Écriture membre dédiée avec compte épinglé, session fraîche, mandat de tableau et preuve d’organisation. Une comparaison du type, de l’incarnation, de l’objet et de son format confirmé précède l’écriture. La fenêtre de journal vérifie qu’aucune mutation intervenue après l’observation ne concerne l’objet. La borne évite de relire tout l’historique pour une observation périmée.
- Après un changement de type, un brouillon de texte enrichi ouvert avant ce changement doit être relu, même si son texte et son format correspondent encore. La garde est propre à la conversion et laisse le texte enrichi cohabiter avec un déplacement de l’objet.
- Le type, le journal et l’index de recherche sont enregistrés dans la même transaction, sous le permis SQLite du texte enrichi. Le format existant reste rattaché à l’incarnation existante, sans copie de données. Le journal porte un reçu idempotent et les empreintes des états successifs. Les mises à jour ordinaires gardent leur ensemble de champs autorisés.
- La diffusion utilise un événement `update` avec le nouveau type et les valeurs nécessaires pour préserver l’encre. Un ancien client reçoit un instantané canonique quand une liste vide d’étiquettes doit disparaître. Un binaire précédent peut relire le tableau et son journal. Les projections invitées repartent d’un instantané canonique si leur protocole delta ne peut pas représenter la conversion.

[Parcours navigateur](../../tests/browser/object-conversion.spec.mjs) · [Droits, concurrence et retour de version](../../tests/product/object-conversion.test.mjs)
