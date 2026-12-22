# Lot 23 · Liens en carte

**But.** Une adresse collée devient une carte lisible, et tout lien s’ouvre d’un clic. Lignes « 23 » du [relevé](../../../docs/project/ecarts-mural.md). Après le lot 16, qui décide de ce que devient un collage ; avant les lots 25 et 40. Aucune sortie réseau.

**Zone de l’interface.** Collage et objets qui portent un lien. **Ce qui se voit le plus** : l’adresse d’un site ou d’une vidéo collée donne un simple texte de 320 px.

**Référence publique.** [Liens](https://support.mural.co/s/article/add-links-to-a-mural) : une adresse collée devient une vignette, « Voir » ou double-clic l’ouvre, un avertissement précède la sortie vers un autre site. [Lien sur un objet](https://support.mural.co/s/article/link-an-object) : un bouton en bas à droite de l’objet, qui ouvre une nouvelle fenêtre.

1. **Adresse seule, collée ou lâchée : une carte** faite avec l’adresse seule, sélectionnée, une annulation. Première ligne : un titre qu’on peut récrire, tiré de la fin de l’adresse ; seconde ligne : le nom du site.
2. **« Ouvrir »** en bas à droite de tout objet qui porte un lien, pour tous, lecteurs compris. Le survol montre l’adresse. Nouvelle fenêtre, avec un avertissement la première fois qu’on va vers un site. Le double-clic l’ouvre aussi sur une carte, une image ou une icône.
3. **Lien vers Canevif** : la carte montre le nom du tableau à qui y a accès, « Tableau Canevif » sinon. Il s’ouvre sur place.
4. **Plusieurs adresses**, une par ligne : une carte chacune, par la fenêtre de collage du lot 16. Adresse mêlée à une phrase : du texte, avec un lien.
5. **Clic droit** sur une carte : modifier le lien, copier l’adresse, convertir en texte.
6. **Adresse sans `https://`** complétée ; `javascript:` et `data:` refusées. Une adresse écrite dans une consigne du plan se clique.

**À part, éteint, après accord du propriétaire.** Titre et vignette lus par le serveur : interdire les adresses internes, limiter taille, durée et redirections, accepter que le site voie la demande. Lecteur sur place (YouTube, Vimeo, Figma) : ouvrir `frame-src`, domaine par domaine ; chaque participant charge alors le site, qui peut le suivre. Ne pas les construire dans ce lot.

**Dans le code.** `pasteBoardContent` (`src/App.tsx`, 11 113), avant `prepareExternalBoardPaste`. La carte est un rectangle arrondi ordinaire, avec deux lignes de texte mis en forme et `linkUrl`, champ existant : aucune donnée nouvelle, la version précédente l’affiche. `linkUrl` n’est jamais dessiné dans `src/Canvas.tsx` ; ouverture par `ObjectDestinationLink` (`src/ObjectDestination.tsx`, 6), contrôle par `normalizeObjectLink` (`server/object-link.mjs`, 7). Politique de sécurité inchangée : `frame-src 'none'` (`server/index.mjs`, 247 et 598). Consigne : `src/OutlineInstruction.tsx`.

**Décisions prises en autonomie.**
- Une carte sobre, sans lire la page. Écarté : attendre l’accord pour tout livrer. L’adresse nue se voit dès le premier collage ; la vignette s’ajoutera à la même carte.
- Un rectangle avec un lien. Écarté : un nouveau type d’objet, que la version précédente refuserait.
- Le lien reste possible sur tous les objets qui l’acceptent déjà. Écarté : le retirer des formes. La fonction en plus ne gêne pas.

**Vérifier.** Adresses avec et sans `https://`, avec paramètres, très longues, accentuées, collées dans une saisie ouverte, à côté d’une image. Aucune requête réseau vers le site au collage ni à l’affichage : le prouver dans le navigateur. Bouton « Ouvrir » sur chaque type d’objet, tourné, dans une zone, verrouillé, de 10 à 400 % ; lecteur et visiteur ; nouvelle fenêtre sans accès à la page d’origine. Exports, copie, recherche. Clavier, 390 px. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`.

**Résultat.** À remplir par la sous-session.
