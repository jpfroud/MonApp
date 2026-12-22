# Lot 23 · Liens en carte

**But.** Une adresse collée devient une carte lisible, et tout lien s’ouvre d’un clic. Lignes « 23 » du [relevé](../../../docs/project/ecarts-mural.md). Après le lot 16, qui décide de ce que devient un collage ; avant les lots 25 et 40. Aucune sortie réseau.

**Zone de l’interface.** Collage et objets qui portent un lien. **Ce qui se voit le plus** : l’adresse d’un site ou d’une vidéo collée donne un simple texte de 320 px.

**Référence publique.** [Liens](https://support.mural.co/s/article/add-links-to-a-mural) : une adresse collée devient une vignette, « Voir » ou double-clic l’ouvre, un avertissement précède la sortie vers un autre site. [Lien sur un objet](https://support.mural.co/s/article/link-an-object) : un bouton en bas à droite de l’objet, qui ouvre une nouvelle fenêtre.

1. **Adresse seule, collée ou lâchée : une carte**, sélectionnée, une annulation. Seconde ligne : le nom du site. Première ligne : un titre tiré du dernier morceau du chemin, décodé, 80 caractères au plus. Jamais les paramètres ni ce qui suit `#` : la fin d’une invitation est son jeton, et les visiteurs lisent ce texte. Longue suite de lettres et de chiffres : le nom du site seul.
2. **« Ouvrir »** en bas à droite de tout objet qui porte un lien, pour tous les membres, lecteurs compris. Nouvelle fenêtre, avec un avertissement la première fois qu’on va vers un site. Le survol et l’avertissement montrent le site lu dans `linkUrl`, sous sa forme `xn--`, jamais le texte de la carte, qui peut mentir. Le double-clic l’ouvre aussi sur une carte, une image ou une icône ; le titre d’une carte se récrit par Entrée ou le clic droit. Une carte se reconnaît à sa seconde ligne, égale au site de son lien.
3. **Lien vers Canevif** : le texte enregistré est toujours « Tableau Canevif ». Le navigateur montre à la place le nom que le serveur donne à cette personne ; ce nom n’est jamais enregistré, envoyé aux autres, exporté ni cherché. Il s’ouvre sur place s’il porte `?board=` seul, avec au plus une ancre d’objet ou de commentaire. Tout autre lien Canevif s’ouvre dans une nouvelle fenêtre, après avertissement : ouvrir une invitation la consomme.
4. **Plusieurs adresses**, une par ligne : une carte chacune, par la fenêtre de collage du lot 16. Adresse mêlée à une phrase : du texte, avec un lien.
5. **Clic droit** sur une carte : modifier le lien, ce qui récrit aussi la seconde ligne ; modifier le titre ; copier l’adresse ; convertir en texte.
6. **Adresse sans `https://`** complétée ; `javascript:` et `data:` refusées. Une adresse écrite dans une consigne du plan se clique.
7. **Là où la carte serait refusée.** Sans réseau, dans un sous-groupe ou sous une étiquette qui réserve la copie, la mise en forme est refusée : créer la carte en texte simple. Formes retirées par l’animateur, ou mode privé : garder le collage d’aujourd’hui.

**À part, éteint, après accord du propriétaire.** Titre et vignette lus par le serveur : interdire les adresses internes, limiter taille, durée et redirections, accepter que le site voie la demande. Lecteur sur place (YouTube, Vimeo, Figma) : ouvrir `frame-src`, domaine par domaine ; chaque participant charge alors le site, qui peut le suivre. Ne pas les construire dans ce lot.

**Dans le code.** `pasteBoardContent` (`src/App.tsx`, 11 113), avant `prepareExternalBoardPaste`. `onLocalFileDrop` (`src/Canvas.tsx`, 4 213) n’accepte que des fichiers : lire aussi `text/uri-list`. La carte est un rectangle arrondi ordinaire, avec deux lignes de texte mis en forme et `linkUrl`, champ existant : aucune donnée nouvelle, la version précédente l’affiche. `linkUrl` n’est jamais dessiné dans `src/Canvas.tsx` ; ouverture par `ObjectDestinationLink` (`src/ObjectDestination.tsx`, 6), contrôle par `normalizeObjectLink` (`server/object-link.mjs`, 7). Visiteurs et pages intégrées ne reçoivent pas `linkUrl` (`server/visitor-links.mjs`, 284) : ils voient la carte sans bouton, ne pas ouvrir leur vue. Lien interne : `parseObjectLink` (`src/BoardSyncedCopies.tsx`, 508). Copie : `authorizeTextClipboardCopy` (`src/App.tsx`, 11 218). Politique de sécurité inchangée : `default-src 'self'` (`server/index.mjs`, 248) bloque déjà les cadres extérieurs. Consigne : `src/OutlineInstruction.tsx`.

**Décisions prises en autonomie.**
- Une carte sobre, sans lire la page. Écarté : attendre l’accord pour tout livrer. L’adresse nue se voit dès le premier collage ; la vignette s’ajoutera à la même carte.
- Un rectangle avec un lien. Écarté : un nouveau type d’objet, que la version précédente refuserait.
- Le lien reste possible sur tous les objets qui l’acceptent déjà. Écarté : le retirer des formes. La fonction en plus ne gêne pas.

**Vérifier.** Adresses avec et sans `https://`, avec paramètres, très longues, accentuées, collées dans une saisie ouverte, à côté d’une image. Aucune requête réseau vers le site au collage ni à l’affichage : le prouver dans le navigateur. Adresse trompeuse (`xn--`, texte de carte récrit) ; invitation collée : son jeton n’apparaît nulle part. Nom d’un tableau inaccessible jamais visible, à l’écran, sur le réseau, dans un export ou une recherche. Chaque cas du point 7. Bouton « Ouvrir » sur chaque type d’objet, tourné, dans une zone, verrouillé, de 10 à 400 % ; lecteur ; visiteur, sans bouton ; nouvelle fenêtre sans accès à la page d’origine. Exports, copie, recherche. Clavier, 390 px. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`.

**Résultat.** À remplir par la sous-session.
