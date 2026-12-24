# Modèles livrés avec Canevif

Un fichier `.json` par modèle ; son nom, en minuscules et tirets, sert d’identifiant et ne change plus.

La voie normale, sans développeur, est « Publier comme modèle » dans le menu d’un tableau. Ce dossier sert seulement aux modèles proposés à tout le monde.

1. Dessiner le tableau dans Canevif : contenu original, sans donnée réelle, 200 objets au plus.
2. Menu du tableau › Exporter › JSON, puis déposer le fichier ici.
3. Ajouter au premier niveau `"description"` (une phrase) et `"category"` (une clé de `server/template-categories.mjs`).
4. Écrire ses textes dans les autres langues : `<langue>/<même nom>.json`, avec `name`, `description` et `texts`, du français vers cette langue. Un texte d’objet oublié est refusé, comme un modèle avec mise en forme partielle, étiquettes ou champs de tableau : leur traduction n’est pas encore prévue.
5. Lancer `node --test tests/product/template-catalog.test.mjs`. Un fichier invalide empêche le serveur de démarrer : cet essai le dit avant.
