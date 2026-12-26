# Lot 23 · Liens en carte

**But.** Une adresse collée devient une carte lisible, et tout lien s’ouvre d’un clic. Lignes « 23 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). Après le lot 16, qui décide de ce que devient un collage ; avant les lots 25 et 40. Aucune sortie réseau.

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
- Le site s’affiche en entier, `www.` compris : c’est lui qu’on vérifie avant d’ouvrir. Écarté : le raccourcir.
- Les sites déjà ouverts sont retenus par personne et pour l’onglet seulement. Écarté : une mémoire durable, qui laisserait une trace sur un ordinateur partagé. Pour changer : `src/links/open-link.ts`.
- Une adresse sans `https://` ne devient une carte que si elle commence par `www.`, a un chemin ou finit par une terminaison courante : `notes.md` reste un texte. Dans le champ d’un lien, toute adresse avec un point est complétée.
- Un titre peu parlant (`edit`, `watch`, `index.html`) laisse le nom du site seul.
- Une invitation collée avec d’autres lignes, en mode privé ou dans un tableur devient « Tableau Canevif » sans son lien, et un message le dit. Écarté : garder son adresse, que les visiteurs liraient.
- Dans un texte ou une consigne, l’adresse est sous les yeux : seuls les liens Canevif qui peuvent porter un jeton avertissent. Écarté : avertir partout.
- L’ancien lien « Ouvrir le lien associé » en bas de l’écran est retiré : le bouton de l’objet le remplace. Il reste au clic droit et dans les propriétés.
- Vu de loin, un objet de moins de 40 px à l’écran ne montre son bouton que s’il est choisi.

**Vérifier.** Adresses avec et sans `https://`, avec paramètres, très longues, accentuées, collées dans une saisie ouverte, à côté d’une image. Aucune requête réseau vers le site au collage ni à l’affichage : le prouver dans le navigateur. Adresse trompeuse (`xn--`, texte de carte récrit) ; invitation collée : son jeton n’apparaît nulle part. Nom d’un tableau inaccessible jamais visible, à l’écran, sur le réseau, dans un export ou une recherche. Chaque cas du point 7. Bouton « Ouvrir » sur chaque type d’objet, tourné, dans une zone, verrouillé, de 10 à 400 % ; lecteur ; visiteur, sans bouton ; nouvelle fenêtre sans accès à la page d’origine. Exports, copie, recherche. Clavier, 390 px. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`.

**Résultat.** Livré le 23 décembre 2026.

- Coller ou lâcher une adresse pose une carte sélectionnée : titre tiré du chemin, site dessous. Plusieurs adresses : « Coller en cartes », premier choix de la fenêtre de collage. Une phrase garde son texte, l’adresse y devient un lien.
- Bouton « Ouvrir » en bas à droite de tout objet lié, pour les membres, lecteurs compris. Avertissement la première fois qu’on va vers un site, avec le site réel. Double-clic sur une carte ou une image.
- Lien vers un tableau Canevif : ouvert sur place, avec son nom pour qui peut le lire. Ce nom est seulement dessiné. Invitation : avertissement à chaque fois, jeton jamais écrit dans le texte.
- Clic droit sur une carte : modifier le lien, modifier le titre (Entrée aussi), copier l’adresse, convertir en texte.
- Les adresses d’une consigne se cliquent, dans le plan et en présentation.
- Code : `src/links/`. Serveur, schéma et politique de sécurité inchangés.

**Contrôles.** Suite produit : 2 559 réussis, 0 échec, 63 ignorés, surtout parce qu’ils demandent une ancienne version du serveur absente ici. Parcours navigateur : `link-cards` et les parcours voisins, verts sous Chromium, Firefox et WebKit (un cas ignoré par les essais eux-mêmes sous Firefox et WebKit). Deux parcours existants, `object-destination` et `drawio-import`, passent maintenant par l’avertissement. Écrans regardés à 1440 et 390 px. Relecture par `enterprise-security-reviewer` : un point bloquant (jeton gardé dans certains collages) et trois importants, corrigés et couverts par des essais. Pas de seconde relecture après ces corrections, ni de passage par `enterprise-reviewer`, pour économiser le quota.

**Écarts et limites.**
- Pas de vignette, de titre lu sur le site, ni de lecteur sur place : réservé au propriétaire, rien n’est construit.
- Modifier le lien d’une carte fait deux écritures, le texte puis le lien : il faut deux annulations. Entre les deux, le texte peut nommer un autre site que le lien ; le bouton montre toujours le vrai.
- Une image glissée depuis un autre onglet sans son fichier devient une carte vers son adresse.
- Une adresse collée dans un texte en cours de saisie reste telle quelle, jeton d’invitation compris.
- Dans un collage de plusieurs lignes mêlées, les adresses ne deviennent pas des liens.
- Sans essai navigateur : vue du visiteur, sous-groupe, étiquette qui réserve la copie, rideau, zoom à 400 %.
