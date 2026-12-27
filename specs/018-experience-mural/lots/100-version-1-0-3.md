# Lot 100 · T123 — Préparer la 1.0.3

**But.** Relire ensemble les lots 98 et 99, corriger, puis geler la 1.0.3 avec la rigueur de la [1.0.2](97-version-1-0-2.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Étape 1 en cours. Rien n’est gelé.

## Relecture de `71273bfd..679a75ff`

Deux agents neufs en lecture seule, produit et sécurité. Aucun bloquant.

| Corrigé | Cause | Essai qui échoue sans le correctif |
|---|---|---|
| **Texte de cellule perdu** : trois cellules refusées d’affilée | La fenêtre des textes rendus ne comptait comme ouverte qu’au rendu suivant | `table-cell-text-bar` |
| **Tableau impossible à quitter**, sans croquis ouvert : droits changés pendant qu’un croquis remplaçait un texte | L’envoi abandonné ne prévenait personne ; la page l’attendait sans fin | `sketch-kept` |
| Croquis enregistré, réponse perdue, puis droits changés : la page le proposait encore, en double | Comparé au croquis d’ouverture seulement | `sketch-kept` |
| Manche sans auteurs : un croquis repris gardait l’encre et l’épaisseur du post-it, un texte repris son papier et sa taille | Seule la place était changée. Pour le texte, déjà dans la 1.0.2 | `sketch-kept`, `private-workshop` |
| Croquis devenu privé : le refus du serveur cachait le message qui le dit | Second message sur la même réponse | `sketch-kept` |
| Double-clic, puis clic dans le vide pendant un enregistrement : le raccourci suivant devenait un « texte non ajouté » | Rien de choisi passait pour la note demandée | `typing-burst` |
| « A private sticky note must be a sticky note or an object » | Traduction | – |

**Dit, pas empêché** : si un dessin privé était arrivé au serveur sans que la page le sache, le reposer le signe. Le message prévient : « Reposé, il portera votre nom. »

## Reste

- pnpm est fixé par sa version, sans empreinte dans le dépôt. Situation d’avant ce lot ; sa signature a été vérifiée au lot 99.
- Accès retiré pendant un croquis : la page se ferme avec un message ; pas d’essai propre.
- Une relecture humaine reste à faire, surtout le mode privé.
