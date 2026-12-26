// Les mots anglais d’une demande et le repère français qui leur répond dans `understand.ts`.

/** Mots de même sens, après leur repère français. */
// hors traduction : une seule liste, lue ligne par ligne.
const listed = `
ajouter: make put place
minuteur: stopwatch
zone: section
titre: header
commentaire: remark
ranger: organize organise tidy sort
espacer: space spread
tout: everything every
lancer: begin launch run
arreter: end finish
ouvrir: view see display go
masquer: conceal
rechercher: look locate
exporter: save
importer: load
dupliquer: clone
rassembler: gather bring
vote: voting poll
participant: person participant everyone everybody
verrouiller: freeze
deverrouiller: unfreeze
raccourci: hotkey
aide: documentation doc guide`;
export const synonyms: ReadonlyArray<readonly [word: string, meaning: string]> = listed.trim().split('\n')
  .flatMap(line => { const [meaning, words] = line.split(': '); return words.split(' ').map(word => [word, meaning] as const); });

/** Expressions lues comme un seul mot, dans l’ordre. */
export const phrases: ReadonlyArray<readonly [RegExp, string]> = [
  [/^((?:un)?(?:lock|freeze)) all$/gu, '$1 everything'],
  [/^((?:un)?(?:lock|freeze)) (?:(?:the|this|my) )?(?:whole |entire |full )?board\b/gu, '$1 tout'],
  // Au singulier, un verrou vise l’objet choisi. « the sticky notes » reste au pluriel.
  [/^((?:un)?(?:lock|freeze)) (?:an?|this|that|the|my) (?:sticky note|sticky(?! note)|note|object|item|heading|title|text|shape|area|frame|image|connector|card)$/gu, '$1 selection'],
  [/\b(?:text box(?:es)?)\b/gu, 'texte'],
  [/\boverview\b/gu, 'minicarte'],
  [/\bin (?:a )?(?:line|row)s?\b/gu, 'rangee'],
  [/\b(?:add|create|insert|make|set|put|new|start|begin|launch|run) (?:up )?(?:an? )?(?:new )?(?=(?:timer|countdown|stopwatch)\b)/gu, 'lancer '],
  [/\b(?:add|create|insert|make|set|put|start|begin|launch|run) (?:up )?(?:an? )?(?=[\w\d. -]*(?:hour|hr|minute|min|second|sec)s? (?:long )?(?:timer|countdown|stopwatch)\b)/gu, 'lancer '],
  // « Duplicate board » n’a pas d’article : sans ce mot, la copie de la sélection passerait devant.
  [/^(duplicate|clone|rename) (?:the|this|my) (?:whole |entire |full )?board$/gu, '$1 board'],
  [/\b(?:the|this|my) (?:whole |entire |full )?board\b/gu, ' '],
];

// hors traduction : mots d’une demande, jamais affichés.
export const emptyWords = 'i me you we us it want would like need can could will this that these those some with for from at by as be is are let lets give and or more long up please thank thanks';

export const numbers: Readonly<Record<string, number>> = {
  one: 1, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** Ce que l’anglais écrit autrement, ramené à ce que l’analyse sait lire. */
export const beforeNumbers = (text: string) => text.replace(/\b(\d+),(?=\d{3}\b)/gu, '$1').replace(/\ban? (?=(?:hundred|thousand)\b)/gu, 'one ')
  .replace(/\bone hundred\b/gu, 'hundred').replace(/\bone thousand\b/gu, 'thousand').replace(/\bhundred and (?=\w)/gu, 'hundred ').replace(/\bhundred\b/gu, 'cent').replace(/\bthousand\b/gu, 'mille')
  .replace(/\b(two|three|four|five|six|seven|eight) dozens?\b/gu, (_, count: string) => String({ two: 24, three: 36, four: 48, five: 60, six: 72, seven: 84, eight: 96 }[count]))
  .replace(/\b(?:an? )?dozen\b/gu, '12').replace(/\bminus (?=\w)/gu, '-');

/** « half an hour », « an hour and a half », « 5-minute ». Les nombres sont déjà en chiffres. */
export const durations = (text: string) => text
  .replace(/(\d) more (?=(?:hour|hr|minute|min|second|sec)s?\b)/gu, '$1 ').replace(/(\d)-(?=(?:hour|hr|minute|min|second|sec)s?\b)/gu, '$1 ').replace(/\bhrs?\b/gu, 'h')
  // hors traduction : durées réécrites en chiffres.
  .replace(/\b(?:an? )?half(?: an| a)?[ -]hour\b/gu, '30 minutes').replace(/\b(?:an? )?quarter(?: of)?(?: an)? hour\b/gu, '15 minutes')
  .replace(/\b(?:an?) (?=(?:hour|minute|second)\b)/gu, '1 ').replace(/\b(\d+) and a half (?=(?:hour|minute)s?\b)/gu, '$1.5 ')
  .replace(/\b(\d+) hours? and a half\b/gu, '$1 h 30').replace(/\b(\d+) minutes? and a half\b/gu, '$1 min 30');

export const single = /\b(?:an?|one)\b/u;
