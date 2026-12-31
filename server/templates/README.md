# Modèles livrés avec Canevif

Un fichier `.json` par modèle ; son nom, en minuscules et tirets, sert d’identifiant et ne change plus.

La voie normale, sans développeur, est « Publier comme modèle » dans le menu d’un tableau. Ce dossier sert seulement aux modèles proposés à tout le monde.

1. Dessiner le tableau dans Canevif : contenu original, sans donnée réelle, 200 objets au plus, rien de verrouillé (une pose verrouillée ne s’annule pas).
2. Menu du tableau › Exporter › JSON, puis déposer le fichier ici.
3. Ajouter au premier niveau :
   - `"description"` : une phrase ;
   - `"category"` : une clé de `server/template-categories.mjs`, la section où il se montre ;
   - `"also"`, facultatif : ses autres catégories ;
   - `"guide"`, facultatif : durée et nombre de personnes conseillés, « 45 min · 4 à 10 personnes » ;
   - `"keywords"`, facultatif : des mots voisins pour la recherche, 200 caractères au plus. Chaque langue a les siens, et tous servent dans toutes les langues.
4. Écrire ses textes dans les autres langues : `<langue>/<même nom>.json`, avec `name`, `description`, `guide`, `keywords` et `texts`, du français vers cette langue. Les étiquettes s’y traduisent comme les textes. Un texte oublié est refusé, comme un modèle avec mise en forme partielle ou champs de tableau : leur traduction n’est pas encore prévue.
5. Lancer `node --test tests/product/template-*.test.mjs`. Un fichier invalide empêche le serveur de démarrer : ces essais le disent avant, et signalent un texte qui déborde ou qui se lit mal.

## Modèles dessinés par script

La plupart de ces fichiers sont écrits par `node scripts/templates/build.mjs`, d’après `scripts/templates/drawings/`. Pour les corriger, modifier le dessin et relancer la commande, jamais le fichier : un essai compare les deux.

- `scripts/templates/kit.mjs` range les grilles, attache les liaisons et refuse un texte trop long dans l’une des deux langues. Un texte s’écrit `'français|anglais'`.
- `time` (minutes, `[de, à]` ou `'ongoing'`) et `people` donnent la durée et le nombre de personnes, écrits sous la consigne et dans la fenêtre.
- `scripts/templates/overlaps.mjs` refuse ce qui se recouvre : texte caché, post-it à cheval sur le bord d’une zone, trait qui barre des mots.
- `node scripts/templates/captures.mjs <dossier> [nom…]` photographie les modèles sur un vrai tableau, dans les deux langues. Regarder chaque image avant de livrer : aucun essai ne juge si un dessin est beau.

Avant de nommer une méthode, vérifier que son nom n’est pas une marque et que son gabarit n’est pas sous une licence restrictive ; sinon, un nom descriptif et une composition à soi. Exemples et sources : [lot 146](../../specs/018-experience-mural/lots/146-bibliotheque-de-modeles.md).
