# ADR-0008 — Langues de l’interface : la phrase française sert de clé, sans bibliothèque

Statut : accepté pour le socle, à confirmer par le propriétaire du projet
Date : 2026-12-24 ; auteur : agent de développement ; validateur : à renseigner

## Contexte et contraintes

Le propriétaire demande plusieurs langues, « au moins l’anglais ». L’interface compte environ 13 500 textes français écrits dans 716 fichiers, page et serveur. Le français reste la langue source et ne change pas d’un mot. Plusieurs sessions modifient les mêmes fichiers en même temps. Le schéma SQLite ne change pas, et une page ouverte pendant une mise à jour parle un moment avec un serveur d’une autre version.

## Options et compromis

Poids mesurés le 24 décembre 2026, minifié puis compressé, sans React :

| Option | Minifié | Compressé | Remarque |
|---|---|---|---|
| i18next 27.2.16 et react-i18next 18.0.4 | 69,7 Ko | 23,8 Ko | Clés à inventer, pluriels par suffixe ; trous vérifiés après réglage des types |
| react-intl 13.0.0 | 51,6 Ko | 15,0 Ko | Phrases ICU, analysées dans la page |
| @lingui/core 6.13.0 et @lingui/react | 10,9 Ko | 4,5 Ko | Phrase source comme clé, mais une étape de compilation et une macro en plus |
| **Solution maison** | 2,9 Ko | 1,3 Ko | Phrase source comme clé, trous vérifiés par TypeScript, rien à compiler |

- **Pluriels.** Toutes s’appuient sur `Intl.PluralRules`, fourni par le navigateur. La solution maison aussi.
- **Phrases à trous.** `t('{count} objets', { count })` : un trou oublié ou en trop ne compile pas. `rich` place un lien ou un nom en gras où la langue le veut.
- **Une seule langue chargée.** En français, aucun catalogue ne part. En anglais, le navigateur charge les seuls fichiers de `src/i18n/en/`.
- **Troisième langue.** Un dossier de plus dans `src/i18n/`, sans une ligne de code.

## Décision

1. La phrase française reste dans le code et sert de clé : `t`, `tc`, `plural` et `rich`, dans `src/i18n/`. Une clé inventée obligerait à déplacer 13 500 phrases, et chacun devrait ouvrir un second fichier pour relire un écran.
2. La langue se fixe avant le chargement de l’application. En changer recharge la page : aucun texte déjà écrit ne reste dans l’ancienne langue, et les modules peuvent lire leurs libellés en se chargeant.
3. Le choix tient dans un cookie du navigateur. Il vaut avant la connexion et sans compte, et le serveur peut le lire. Il ne suit pas la personne sur un autre appareil : une colonne le permettra avec PostgreSQL.
4. Le serveur envoie toujours `message`, la phrase française remplie, et ajoute `phrase` : le modèle et ses valeurs. Une page ancienne lit `message` ; une page nouvelle devant un serveur ancien traduit `message`. Le `code` d’erreur existant ne suffit pas : un même code porte plusieurs phrases.
5. Une langue inachevée le dit. Elle ne s’affiche jamais d’après le navigateur ; seule l’exploitation peut l’imposer comme repli. Elle porte « (in progress) » dans la liste et un avis dit ce qui reste en français.
6. Un contrôle joué par la CI refuse un texte nouveau en dur, une traduction manquante et des trous différents. La liste des fichiers en attente ne peut que rétrécir.

## Conséquences

- Corriger une phrase française change sa clé : la traduction se reprend au même moment, et le contrôle le rappelle.
- Deux sens pour un même mot français demandent `tc('contexte', …)`.
- Le format des dates suit la région du navigateur quand elle existe pour la langue (`en-US`), sinon `en-GB`.
- Le contrôle lit le code, pas l’écran : un mot seul en minuscules hors d’une balise peut lui échapper. L’essai navigateur en anglais couvre ce trou pour les parcours traduits.

## Retour arrière

Retirer `src/i18n/en/` rend l’interface entièrement française, sans toucher au code ni aux données. Les catalogues sont de simples paires de phrases : ils se convertissent vers une bibliothèque si le besoin change.

[Mode d’emploi](../engineering/langues.md) · [Fiche du lot](../../specs/018-experience-mural/lots/69-langues.md)
