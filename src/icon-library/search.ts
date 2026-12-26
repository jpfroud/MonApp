import { language } from '../i18n/text.ts';
import { commonIcons, iconCategories, type LibraryIcon } from './catalog.ts';
import { englishSmallWords, englishSingular } from './english-words.ts';

/** Une icône, son nom réduit aux mots utiles et son rang à score égal. */
type Entry = { icon: LibraryIcon; name: string; rank: number };

// Poids d’un mot selon l’endroit où il se trouve.
// L’identifiant est un nom anglais : dans cette langue, il vaut presque le nom affiché.
const weights = { label: 10, synonym: 7, french: 5, id: language === 'en' ? 8 : 4, family: 3, category: 2 };
/** Au-delà, c’est un texte collé : chaque mot de plus reparcourt tout l’index. */
const longest = 12;
// hors traduction : les mots de liaison d’une autre langue s’y ajoutent.
const french = 'a à au aux avec d dans de des du en entre et l la le les ou par pour que qui sans se sur un une vers ce ces cette leur leurs ma mes mon nos notre sa ses ta tes ton vos votre'.split(' ');
const small = new Set(language === 'en' ? [...french.filter(word => word.length > 1), ...englishSmallWords] : french);

/** Sans casse, accent, ligature ni ponctuation : « Cœur brisé » devient « coeur brise ». */
function plain(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('œ', 'oe').replaceAll('æ', 'ae')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Mots utiles d’un texte, accents compris : « dé » compte, « de » non. */
const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word && !small.has(word));

/** Même clé au singulier et au pluriel : bulle et bulles, bureau et bureaux, cheval et chevaux, travail et travaux. */
function singular(word: string) {
  const bare = word.length > 3 ? word.replace(/[sx]$/u, '') : word;
  return bare.length > 3 ? bare.replace(/a(?:il|l|u)$/u, 'a') : bare;
}
/** En anglais, les mots français restent dans l’index : chaque mot porte la clé de l’une et de l’autre langue. */
const other = language === 'en' ? englishSingular : singular;

function buildIndex() {
  const index = new Map<string, [Entry, number][]>();
  const icons = iconCategories.flatMap(category => category.icons);
  /** Un mot composé se trouve aussi écrit d’un seul tenant : « post-it » et « postit ». */
  const spellings = (text: string) => [...wordsOf(text),
    ...(text.toLowerCase().match(/\p{L}+(?:-\p{L}+)+/gu) ?? []).map(word => word.replaceAll('-', ''))];
  const synonyms = new Map(icons.map(icon => [icon.id, icon.synonyms.split(',').map(spellings)]));
  const categories = new Map(iconCategories.map(category => [category.id, wordsOf(category.label)]));
  /** Les synonymes d’une icône valent aussi pour ses variantes : ceux de « calendar » pour « calendar-check ». */
  const inherited = (id: string) => {
    for (let end = id.lastIndexOf('-'); end > 0; end = id.lastIndexOf('-', end - 1)) {
      const found = synonyms.get(id.slice(0, end));
      if (found) return found.flat();
    }
    return [];
  };
  for (const icon of icons) {
    const label = wordsOf(icon.label);
    // Une icône courante passe devant ses variantes. À score égal, le nom le plus simple d’abord, puis le plus court.
    const entry = { icon, name: plain(label.join(' ')), rank: (commonIcons.includes(icon) ? 5 : 0) - label.length / 4 - icon.label.length / 1000 };
    const add = (words: readonly string[], weight: number) => {
      for (const word of words) {
        const owners = index.get(word);
        if (owners) owners.push([entry, weight]);
        else index.set(word, [[entry, weight]]);
      }
    };
    add(spellings(icon.label), weights.label);
    synonyms.get(icon.id)!.forEach((words, position) => {
      add(words, weights.synonym - (words.length > 1 ? 1.5 : 0) - Math.min(position, 10) / 10);
    });
    add(icon.id.replace(/^tb-/u, '').split('-'), weights.id);
    if (icon.french) add(spellings(icon.french), weights.french);
    add(inherited(icon.id), weights.family);
    add(categories.get(icon.category)!, weights.category);
  }
  const rows = Array.from(index, ([accented, owners]) => {
    const word = plain(accented);
    return { word, key: singular(word), other: other(word), accented: singular(accented), owners };
  });
  const keys = new Set(rows.map(({ key }) => key));
  return { rows, spelled: (word: string) => keys.has(singular(plain(word))) };
}

let index: ReturnType<typeof buildIndex> | undefined;
/** Range les mots à l’avance : la première lettre tapée n’attend pas. */
export const prepareSearch = () => { index ??= buildIndex(); };

/**
 * Icônes qui répondent à tous les mots, les meilleures d’abord. Si aucune ne les réunit, `near` est vrai
 * et la liste donne celles qui en réunissent le plus.
 */
export function searchIcons(query: string): { icons: readonly LibraryIcon[]; near: boolean } {
  const { rows, spelled } = index ??= buildIndex();
  const typedWords = query.normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}-]+/u);
  // « back-up » se cherche d’un seul tenant quand une icône l’écrit « backup ».
  const useful = typedWords.flatMap(typed => {
    // Seul, « or » est le métal du français ; entre deux mots anglais, une liaison.
    if (language === 'en' && typed === 'or' && typedWords.filter(Boolean).length > 1) return [];
    const joined = typed.replaceAll('-', '');
    return joined !== typed && spelled(joined) ? joined : wordsOf(typed);
  });
  const terms = new Set((useful.length ? useful : plain(query).split(' ').filter(Boolean)).slice(0, longest));
  const phrase = plain(wordsOf(typedWords.join(' ')).slice(0, longest).join(' '));
  const found = new Map<Entry, { terms: number; score: number }>();
  for (const typed of terms) {
    const term = plain(typed), key = singular(term), otherKey = other(term);
    const accented = typed === term ? undefined : singular(typed);
    const best = new Map<Entry, number>();
    for (const row of rows) {
      // Des accents tapés départagent « marché » et « marche ». Sans accent, les deux conviennent.
      const quality = row.key === key || row.other === otherKey ? !accented || row.accented === accented ? 1 : 0.5 : row.word.startsWith(term) ? 0.6 : 0;
      // Un mot entier passe toujours devant un début de mot : « or » trouve le lingot avant l’ordinateur.
      const base = quality === 1 ? 20 : 0;
      if (quality) for (const [entry, weight] of row.owners) best.set(entry, Math.max(base + quality * weight, best.get(entry) ?? 0));
    }
    for (const [entry, score] of best) {
      const sum = found.get(entry);
      found.set(entry, { terms: (sum?.terms ?? 0) + 1, score: (sum?.score ?? 0) + score });
    }
  }
  const most = Math.max(0, ...Array.from(found.values(), match => match.terms));
  const icons = Array.from(found).filter(([, match]) => match.terms === most)
    .map(([{ icon, name, rank }, { score }]) => ({ icon, score: score + rank + (name === phrase ? 12 : name.startsWith(phrase + ' ') ? 1.5 : 0) }))
    .sort((a, b) => b.score - a.score).map(match => match.icon);
  return { icons, near: most < terms.size };
}
