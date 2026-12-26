import { foldSearch } from '../board-panels/fold-search.ts';
import { frenchSources, language } from '../i18n/text.ts';
import type { ActionItem } from './action-item';
import * as english from './english-demand.ts';

/** Le français se lit toujours, et l’anglais courant aussi. Le reste de l’anglais ne s’ajoute que dans cette langue : une demande française garde ses réponses. */
const inEnglish = () => language === 'en';

/** Une commande proposée, avec le nombre compris dans la demande. */
export type OfferedAction = { item: ActionItem; label: string; amount?: number; unavailable?: string };

/** Mots de même sens, le premier servant de repère. */
const synonyms = [
  ['postit', 'note', 'sticky', 'stickie'],
  ['ajouter', 'creer', 'inserer', 'placer', 'mettre', 'add', 'create', 'insert', 'nouveau', 'nouvelle', 'new'],
  ['minuteur', 'minuterie', 'chrono', 'chronometre', 'timer', 'countdown'],
  ['zone', 'cadre', 'area', 'frame'],
  ['titre', 'title', 'heading'],
  ['texte', 'text'],
  ['forme', 'shape'],
  ['connecteur', 'connector'],
  ['commentaire', 'comment'],
  ['verrouiller', 'bloquer', 'figer', 'lock'],
  ['deverrouiller', 'debloquer', 'liberer', 'unlock'],
  ['ranger', 'organiser', 'arranger', 'disposer', 'arrange'],
  ['aligner', 'align'],
  ['espacer', 'repartir', 'distribuer', 'distribute'],
  ['colonne', 'column'],
  ['rangee', 'row'],
  ['grille', 'grid'],
  ['tout', 'toute', 'tou', 'all'],
  ['lancer', 'demarrer', 'commencer', 'start', 'activer'],
  ['arreter', 'stopper', 'stop', 'terminer', 'finir'],
  ['ouvrir', 'afficher', 'montrer', 'voir', 'open', 'show', 'aller'],
  ['masquer', 'cacher', 'hide'],
  ['rechercher', 'chercher', 'trouver', 'search', 'find'],
  ['exporter', 'telecharger', 'download', 'export'],
  ['importer', 'import', 'charger', 'televerser', 'upload'],
  ['dupliquer', 'duplicate'],
  ['rassembler', 'reunir', 'amener', 'summon'],
  ['prive', 'private'],
  ['vote', 'voter'],
  ['aide', 'help'],
  ['raccourci', 'shortcut'],
  ['participant', 'personne', 'people'],
];
const canonical = new Map(synonyms.flatMap(words => words.map(word => [word, words[0]] as const)));
const canonicalEnglish = new Map([...english.synonyms, ...canonical]);
const meaningsOf = () => inEnglish() ? canonicalEnglish : canonical;

/** Expressions lues comme un seul mot. */
const phrases: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bpost[\s-]*its?\b/gu, 'postit'],
  [/\bsticky[\s-]+notes?\b/gu, 'postit'],
  [/\bcomptes? a rebours\b/gu, 'minuteur'],
  [/\b(?:mini[\s-]?cartes?|minimap|vue d ensemble)\b/gu, 'minicarte'],
  [/\bzones? de textes?\b/gu, 'texte'],
  [/\ben lignes?\b/gu, 'rangee'],
  // « Ajouter un minuteur » en lance un ; « ajouter 5 minutes au minuteur » le prolonge.
  [/\b(?:ajoute[rz]?|mettre|mets|mettez|creer?|place[rz]?|insere[rz]?|nouveau|add) (?:une? )?(?=(?:minuteur|minuterie|chrono\w*|timer)\b)/gu, 'lancer '],
  // Le tableau ouvert est toujours celui dont on parle.
  [/\b(?:le|du|au|ce|mon) tableau\b/gu, ' '],
];
/** Au singulier, un verrou vise l’objet choisi, jamais tous ceux du tableau. */
const lockVerb = /^(?:tout )?(?:de)?(?:verrouill|bloqu|fige)|^(?:un)?lock\b|^liber/u;
const oneObject = /\b(?:une?|cet?|cette|le|la|l|mon|this) (?:postit|note|objet|titre|texte|forme|zone|image|connecteur|carte)\b/gu;

// hors traduction : mots d’une demande, jamais affichés.
const emptyWords = new Set(('le la les l un une des de du d a au aux en et ou sur dans pour par avec ce cet cette ces mon ma mes je veux voudrais '
  // hors traduction : suite de la même liste.
  + 'peux tu il moi svp stp merci the an of to in on my please').split(' '));

const emptyEnglish = new Set([...emptyWords, ...english.emptyWords.split(' ')]);

const smallNumbers: Record<string, number> = {
  zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13,
  quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60,
  dizaine: 10, douzaine: 12, quinzaine: 15, vingtaine: 20, trentaine: 30, cinquantaine: 50, centaine: 100,
  two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20,
};
const numberOf = (word: string): number | undefined => smallNumbers[word] ?? (inEnglish() ? english.numbers[word] : undefined);
const isNumberWord = (word: string) => numberOf(word) !== undefined || /^(?:cents?|mille)$/u.test(word);

/** Écrit en chiffres les nombres en lettres : « vingt-cinq » devient 25. Un article seul, « un » ou « une », reste un mot. */
function digits(text: string) {
  const words = text.split(' ');
  const written: string[] = [];
  for (let index = 0; index < words.length;) {
    if (!isNumberWord(words[index])) { written.push(words[index++]); continue; }
    const first = index;
    let total = 0;
    let part = 0;
    while (index < words.length) {
      const word = words[index];
      const value = numberOf(word);
      if (word === 'mille') { total += Math.max(part, 1) * 1000; part = 0; }
      else if (/^cents?$/u.test(word)) part = Math.max(part, 1) * 100;
      else if (value === 20 && part % 100 === 4) part += 76;
      else if (value !== undefined && (index === first || !part || part % 100 === 0 || part % 100 === 10 && value >= 7 && value <= 9 || part % 100 >= 20 && value < 20 && part % 10 === 0)) part += value;
      else if (word === 'et' && part >= 20 && /^(?:une?|onze)$/u.test(words[index + 1] ?? '')) { /* « vingt et un » */ }
      else break;
      index++;
    }
    const alone = index === first + 1 && /^une?$/u.test(words[first]);
    written.push(alone ? words[first] : String(total + part));
  }
  return written.join(' ');
}

/** Minuscules sans accents, expressions réunies, ponctuation retirée, sauf celle d’un nombre. */
function plain(value: string) {
  let text = foldSearch(value).replace(/[’'`«»"()!?:;/…]/gu, ' ').replace(/−/gu, '-').replace(/\s+/gu, ' ').trim();
  if (inEnglish()) for (const [phrase, word] of english.phrases) text = text.replace(phrase, word);
  for (const [phrase, word] of phrases) text = text.replace(phrase, word);
  if (lockVerb.test(text)) text = text.replace(oneObject, 'selection');
  return text.replace(/\s+/gu, ' ').trim();
}

type Word = { raw: string; meaning: string };
function toWord(value: string): Word {
  const raw = value.length > 3 ? value.replace(/[sx]$/u, '') : value;
  return { raw, meaning: meaningsOf().get(raw) ?? raw };
}
const toWords = (text: string) => text.split(/[\s,.-]+/u).filter(word => word && !(inEnglish() ? emptyEnglish : emptyWords).has(word)).map(toWord);

const amount = String.raw`(\d+(?:[.,]\d+)?)`;
const durationPatterns: ReadonlyArray<readonly [RegExp, number]> = [
  [new RegExp(String.raw`${amount} ?(?:heures?|hours?|h)\b`, 'u'), 3600],
  [new RegExp(String.raw`${amount} ?(?:minutes?|mins?|mn|m)\b`, 'u'), 60],
  [new RegExp(String.raw`${amount} ?(?:secondes?|seconds?|secs?|s)\b`, 'u'), 1],
];
const toNumber = (text: string) => Number(text.replace(',', '.'));

/** « 1 h 30 », « 2 min 30 », « une heure et demie », « 90 secondes ». */
function readDuration(text: string) {
  // hors traduction : durées réécrites en chiffres.
  let rest = (inEnglish() ? english.durations(text) : text).replace(/\b(?:une? )?demi[ -]?(?:heures?|h)\b/gu, '30 minutes').replace(/\bquart d heure\b/gu, '15 minutes')
    .replace(/\bune? (?=(?:heures?|minutes?|secondes?)\b)/gu, '1 ').replace(/(\d)(?=[a-z])/gu, '$1 ').replace(/\bh(?=\d)/gu, 'h ');
  rest = rest.replace(new RegExp(String.raw`${amount} (heures?|h) et demie?\b`, 'gu'), '$1 h 30').replace(new RegExp(String.raw`${amount} (minutes?|min) et demie?\b`, 'gu'), '$1 min 30');
  let seconds: number | undefined;
  let last = 0;
  for (const [pattern, unit] of durationPatterns) {
    rest = rest.replace(pattern, (_match, value: string) => {
      seconds = (seconds ?? 0) + toNumber(value) * unit;
      last = unit;
      return ' ;';
    });
  }
  // Le nombre qui suit l’unité compte dans l’unité suivante.
  if (last > 1) rest = rest.replace(/; ?(\d+)(?!\S)/u, (_match, value: string) => { seconds! += Number(value) * last / 60; return ''; });
  return { seconds, rest: rest.replace(/;/gu, ' ') };
}

type Reading = { words: Word[]; numbers: number[] };
export type Demand = {
  phrase: string;
  /** Mots et nombres écrits. */
  count: Reading;
  /** Les mêmes, les durées lues à part. */
  duration: Reading & { seconds?: number };
  /** « un », « une » : un seul objet, si la commande sait compter. */
  single: boolean;
};

function split(text: string): Reading {
  const numbers: number[] = [];
  const rest = text.replace(/(^| )(-|moins )? ?(\d+(?:[.,]\d+)?)(?![\d\w])/gu, (_match, _space, minus: string | undefined, value: string) => {
    numbers.push(toNumber(value) * (minus ? -1 : 1));
    return ' ';
  });
  return { numbers, words: toWords(rest) };
}

export function readDemand(query: string): Demand {
  const phrase = plain(query);
  // Le trait d’union de « vingt-cinq » sépare deux mots ; celui de « -5 » reste un signe.
  const spaced = phrase.replace(/([a-z])-(?=[a-z])/gu, '$1 ');
  const text = digits(inEnglish() ? english.beforeNumbers(spaced) : spaced).replace(/(\d) (?=\d{3}\b)/gu, '$1');
  const { seconds, rest } = readDuration(text);
  return { phrase, count: split(text), duration: { ...split(rest), seconds }, single: /\bune?\b/u.test(text) || inEnglish() && english.single.test(phrase) };
}

/** Sens que le mot commence à écrire : « chron » pour « chronomètre ». */
function startedMeanings(word: Word) {
  const meanings = new Set([word.meaning]);
  if (word.raw.length >= 3) for (const [known, meaning] of meaningsOf()) if (known.startsWith(word.raw)) meanings.add(meaning);
  return meanings;
}

function likeness(asked: Word, meanings: ReadonlySet<string>, words: readonly Word[]) {
  let best = 0;
  for (const { raw, meaning } of words) {
    best = Math.max(best, raw === asked.raw ? 10 : meaning === asked.meaning ? 7 : raw.startsWith(asked.raw) ? 6 : meanings.has(meaning) ? 4 : 0);
  }
  return best;
}

/** Mots qui valent pour toute une catégorie. */
const categoryWords = (group: ActionItem['group']) => toWords({
  // hors traduction : catégories et mots cherchés ; leurs synonymes servent aux autres langues.
  'Créer': 'creer', 'Ranger': 'ranger', 'Animer': 'animer lancer animation', 'Ouvrir': 'ouvrir panneau', 'Exporter': 'exporter', 'Apprendre': 'apprendre aide',
}[group]);

type Lexicon = { label: string; title: Word[]; more: Word[]; category: Word[] };
const lexicons = new WeakMap<ActionItem, Lexicon>();
function lexicon(item: ActionItem) {
  let known = lexicons.get(item);
  if (!known) {
    const label = plain(item.label);
    // Dans une autre langue, les mots français de la commande la trouvent encore.
    const french = [item.label, item.words ?? ''].flatMap(frenchSources).filter(text => text !== item.label && text !== item.words);
    lexicons.set(item, known = { label, category: categoryWords(item.group), title: toWords(label), more: [item.words ?? '', ...french].flatMap(text => toWords(plain(text))) });
  }
  return known;
}

function relevance(item: ActionItem, demand: Demand, { words, numbers }: Reading, numbered: boolean) {
  const { label, title, more, category } = lexicon(item);
  const whole = label === demand.phrase ? 100 : label.startsWith(demand.phrase) ? 30 : label.includes(` ${demand.phrase}`) ? 1 : 0;
  if (numbers.length && !numbered && !whole) return 0;
  // « 5 minutes », « 10 » : le nombre seul désigne ce qui se compte ainsi.
  if (!words.length) return whole || (!numbered ? 0 : demand.duration.seconds !== undefined ? 40 : numbers.length ? 1 : 0);
  let score = 0;
  for (const word of words) {
    const meanings = startedMeanings(word);
    const found = Math.max(likeness(word, meanings, title), likeness(word, meanings, more) - 3, Math.min(1, likeness(word, meanings, category)));
    if (found <= 0) return whole;
    score += found;
  }
  const covered = title.filter(({ meaning, raw }) => words.some(word => word.meaning === meaning || raw.startsWith(word.raw))).length;
  return whole + score / words.length + 9 * covered / Math.max(1, title.length) + (numbered ? 12 : 0);
}

/** La commande telle qu’on la propose, avec ce nombre ou celui de départ. */
export function offer(item: ActionItem, asked?: number): OfferedAction {
  if (!item.amount) return { item, label: item.label, unavailable: item.unavailable };
  const { max, initial, label, refusal } = item.amount;
  const amount = asked ?? initial;
  if (!Number.isInteger(amount) || amount < 1 || amount > max) return { item, label: item.label, unavailable: refusal };
  return { item, label: label(amount), amount, unavailable: item.unavailable };
}

/** Commandes qui répondent à la demande, la meilleure d’abord ; aucune pour une demande vide. Chaque mot écrit doit se retrouver dans la commande. */
export function findActions(items: readonly ActionItem[], query: string): OfferedAction[] {
  const demand = readDemand(query);
  if (!demand.phrase) return [];
  const found = items.flatMap(item => {
    const timed = item.amount?.kind === 'duration';
    const reading = timed ? demand.duration : demand.count;
    // Une durée se lit d’une seule façon : « 5 minutes 10 post-it » n’en est pas une.
    const { seconds } = demand.duration;
    const written = timed ? seconds !== undefined ? reading.numbers.length ? [] : [seconds] : reading.numbers.map(value => value * 60) : reading.numbers;
    if (item.amount && (written.length > 1 || timed && seconds !== undefined && !written.length)) return [];
    const score = relevance(item, demand, reading, Boolean(item.amount) && written.length === 1);
    if (!score) return [];
    const offered = offer(item, written[0] ?? (item.amount?.kind === 'count' && demand.single ? 1 : undefined));
    return [{ offered, score: score - (offered.unavailable && written.length !== 1 ? 2 : 0) }];
  });
  return found.sort((one, other) => other.score - one.score).map(({ offered }) => offered);
}
