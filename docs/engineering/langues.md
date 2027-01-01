# Langues de l’interface

Le français s’écrit dans le code. Chaque autre langue est un dossier de `src/i18n/`. [Raisons du choix](../adr/0008-langues-de-l-interface.md).

## Une seule langue possible

Un texte qui ne peut exister que dans une langue s’écrit **en anglais** : demande du propriétaire, 1er janvier 2027. Cela vaut pour les scripts livrés, les journaux du serveur, les erreurs de démarrage et de réglages, les commandes d’administration, une réponse dont la langue de la personne est inconnue, et le repli de l’interface.

- Dès que la langue se connaît, le texte la suit : l’interface reste en plusieurs langues, et le français reste la langue source des catalogues.
- Ce qui s’affiche avant la langue, comme une page d’erreur, se dit dans les deux, sinon en anglais.
- Court et clair, sans accent ni guillemet français dans un script PowerShell.
- Les noms ne se traduisent pas : options, fichiers, volumes, variables, ressources. Une option française garde son nom et reçoit un alias anglais ; une réponse attendue au clavier accepte aussi l’ancienne.
- Avant de changer une sortie, chercher qui la lit, versions précédentes comprises.

`tests/product/programs-in-english.test.mjs` refuse du français dans ces sorties. [Ancien et nouveau texte de chaque message](langues-messages.md).

## Écrire un texte

```tsx
import { plural, t, tc } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

t('Créer un tableau')
t('Tableau « {name} » archivé', { name })
plural(count, '{count} objet choisi', '{count} objets choisis', { count })
tc('verbe', 'Copie')                                  // même mot, autre sens
rich('Voir <link>le guide</link>', { link: text => <a href={guide}>{text}</a> })
```

- **Une phrase entière par appel.** Ne pas coller deux morceaux : l’ordre des mots change d’une langue à l’autre.
- **Le texte s’écrit sur place**, jamais dans une variable : le contrôle doit pouvoir le lire.
- **Dates, nombres, tris** : `locale`, de `src/i18n/text.ts`, à la place de `'fr-FR'`.
- **Identifiant qui ressemble à un texte** (catégorie, clé de stockage) : le garder brut, traduire à l’affichage, et l’excuser par `// hors traduction : raison`.
- **Zéro** : « 1 tableau », qui écrit son nombre, ne s’affiche que pour un ; « {count} tableau » s’affiche aussi pour zéro, comme le veut le français.
- **Contenu des tableaux** : jamais traduit. Un modèle livré s’écrit dans la langue de qui le pose, puis ne change plus ([modèles](../../server/templates/README.md)).
- **Choix retenu d’une visite à l’autre** : le garder sous `frenchSources(libellé)`, pas sous le texte affiché.
- **Aide** : une traduction de `src/help/topics.ts` cite une commande par son nom français, `«Partager»`, ou `«Tableau ⟦à cases⟧»` avec son contexte. La page affiche la traduction du moment. Les touches se traduisent entre accents graves.

### Sur le serveur

- Phrase sans trou : rien à faire, `new RequestError(409, 'code', 'Ce tableau a changé.')`.
- Phrase à trous : `phrase('Un salon accepte jusqu’à {count} groupes.', { count })`, de `server/phrase.mjs`. La réponse porte alors `message`, lu par une page plus ancienne, et `phrase`, traduite par la page.
- Raison ou libellé écrit hors d’un refus : `spoken(phrase(…))` envoie `message` et `phrase` ; `spokenReason` fait de même sous le nom `reason`. Un nom gardé dans une table s’écrit `named('Zone')`.
- **Mot écrit sur le tableau par le serveur** (« Groupe 1 ») : `boardWord`, de `server/board-words.mjs`. Il suit l’en-tête `X-Canevif-Language` de la page. Ne pas importer ce module dans un fichier que la page charge aussi.
- **Mot que le serveur montre à toute une salle** (« Visiteur 1A2B… ») : le garder en français et le traduire à l’affichage, comme `readName` dans `src/visitor/visitor-names.ts`.
- Ce qu’un trou contient ne doit rien dire de plus en anglais qu’en français.
- Dans la page, `getApiError` et la connexion en direct traduisent déjà. Ailleurs, passer la réponse à `serverText`.

## Traduire

```bash
node scripts/texts.mjs list src/Activities.tsx        # ce qui reste écrit en dur
node scripts/texts.mjs wrap src/Activities.tsx        # enrobe les cas simples, liste les autres
node scripts/texts.mjs missing en                     # numérote les phrases sans traduction
node scripts/texts.mjs add en animation < textes.tsv  # « numéro<tabulation>traduction »
node scripts/texts.mjs record                         # abaisse la liste d’attente, y compris après une fusion
pnpm check:texts                                      # le contrôle de la CI
```

- `list` et `wrap` acceptent des lignes : `src/App.tsx:3180-4200`.
- **Relire le résultat de `wrap`.** Il signale « zéro ? » quand le code d’origine testait `=== 1` : vérifier que le français affiché pour zéro ne change pas.
- Un pluriel se traduit par « one | other ».
- Les numéros valent jusqu’au prochain `missing`.
- **Un catalogue par domaine**, pour que deux sessions n’écrivent pas dans le même fichier.

### Longues listes de mots

Les icônes et les émojis se cherchent avec les mots de `src/i18n/<code>/words/<liste>.json`, écrits « Nom|mots cherchés ». `loadWords`, de `src/i18n/language.ts`, ne charge que la liste de la langue affichée, avec le volet qui s’en sert. En anglais, les noms français trouvent encore.

- `emojis.json` s’écrit par `scripts/generate-emoji-list.mjs`.
- `icons.json` se tient à la main, à partir des mots de Lucide et de Tabler. Un essai signale une icône sans nom.

## Ce que le contrôle refuse

- un texte nouveau écrit en dur, dans un fichier traduit ou au-delà du nombre admis dans un fichier en attente ;
- une phrase sans traduction anglaise, une traduction qui ne sert plus, des trous différents, une forme de pluriel absente ;
- une liste d’attente, `src/i18n/pending.json`, qui remonte. Elle se compare à toutes ses versions dans l’historique Git.

**Français sans accent.** Le contrôle le reconnaît à ses mots courants (`frenchWords`, dans `scripts/texts.mjs`), au nom d’un composant, aux deux mots entre lesquels une phrase choisit et au texte posé dans du SVG ou du XML. S’il apprend à voir davantage de textes, augmenter `searchRules` puis lancer `record` : la liste d’attente repart une seule fois de ce qu’il trouve.

**Limites.** Un mot seul en minuscules, hors d’une balise, peut lui échapper. Un texte du serveur rangé dans une table ou une constante aussi : l’écrire avec `phrase(…)`. `tests/browser/languages.spec.mjs` cherche le français resté à l’écran et dans les noms accessibles des parcours traduits : y ajouter chaque parcours terminé.

## Langue inachevée

Le champ `unfinished` de `language.json` porte la mention de la liste et l’avis. Tant qu’il est là, la langue se choisit à la main et ne se prend jamais d’après le navigateur. L’anglais est complet : il ne l’a plus. `check` refuse qu’une langue se dise complète avec une liste d’attente.

**Essais.** `playwright.config.mjs` fixe `locale: 'fr-FR'`, contextes ouverts à la main compris. Un essai en anglais écrit `test.use({ locale: 'en-US' })` ou pose le cookie. Un outil hors de Playwright Test passe `locale` à `newContext`.

## Ajouter une langue

1. Créer `src/i18n/<code>/language.json` : `name`, `locale`, et `unfinished` tant qu’elle n’est pas complète.
2. `node scripts/texts.mjs missing <code>`, puis `add`.

Une langue autre que l’anglais peut arriver par morceaux : une phrase absente s’affiche en français.

## Réglages

- **Personne** : sous la connexion, ou Réglages du compte, Profil. Cookie `canevif_language`, un an, par navigateur.
- **Exploitation** : `CANEVIF_DEFAULT_LANGUAGE`, un code de langue. Il sert quand la personne n’a rien choisi et que son navigateur ne demande aucune langue offerte. Sans lui, c’est le français.

[Glossaire français-anglais](glossaire-anglais.md)
