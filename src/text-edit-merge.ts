/** Limite du texte d’un objet, imposée par le serveur. */
export const objectTextLimit = 8192;

type Change = { start: number; end: number; text: string };
/** D’où vient un morceau du texte réuni : le départ, moi, ou l’autre. `at` est sa place dans son propre texte ; `null` marque une séparation ajoutée. */
export type MergedPiece = { from: 'base' | 'local' | 'confirmed' | null; at: number; length: number };
/** `pieces` manque quand le résultat est l’un des deux textes, tel quel. */
type MergedText = { text: string; pieces?: MergedPiece[] };

const isSpace = (character: string | undefined) => character === undefined || /\s/u.test(character);

/** Seule modification qui mène de `base` à `next`, élargie aux mots entiers : deux moitiés de mot ne se réunissent pas. */
function changeBetween(base: string, next: string): Change {
  const shared = Math.min(base.length, next.length);
  let start = 0;
  while (start < shared && base[start] === next[start]) start++;
  let kept = 0;
  while (kept < shared - start && base[base.length - 1 - kept] === next[next.length - 1 - kept]) kept++;
  let end = base.length - kept;
  const added = next.slice(start, next.length - kept);
  const apart = start === end && (isSpace(base[start - 1]) || isSpace(added[0])) && (isSpace(base[end]) || isSpace(added.at(-1)));
  if (apart) return { start, end, text: added };
  while (!isSpace(base[start - 1])) start--;
  while (!isSpace(base[end])) end++;
  return { start, end, text: next.slice(start, next.length - (base.length - end)) };
}

/** `words`, entiers et à la suite, sont dans ce texte. */
function holdsWords(value: string, words: string) {
  const sought = words.trim();
  for (let at = sought ? value.indexOf(sought) : -1; at >= 0; at = value.indexOf(sought, at + 1)) if (isSpace(value[at - 1]) && isSpace(value[at + sought.length])) return true;
  return false;
}

/** Ces mots sont déjà enregistrés à cette place, d’un envoi dont la réponse s’est perdue : les ajouter encore les doublerait. */
function alreadyThere(base: string, { start, end, text }: Change, confirmed: string) {
  if (!text.trim()) return false;
  const around = (/\S+\s*$/u.exec(base.slice(0, start))?.[0] ?? '') + text + (/^\s*\S+/u.exec(base.slice(end))?.[0] ?? '');
  return holdsWords(confirmed, around) && !holdsWords(base, around);
}

/** Deux ajouts au même endroit se suivent, sans jamais coller le dernier mot de l’un au premier de l’autre. */
function separator(first: string, second: string, alone: boolean) {
  if (isSpace(first.at(-1)) || isSpace(second[0])) return '';
  return alone || /\n/u.test(first + second) ? '\n' : ' ';
}

/**
 * Réunit deux modifications du même texte : `confirmed`, déjà enregistrée, passe la première.
 * Rend `null` dès qu’un mot de l’un pourrait disparaître ou se mêler à un mot de l’autre.
 */
export const mergeTextEdits = (base: string, local: string, confirmed: string) => mergeTextPieces(base, local, confirmed)?.text ?? null;

/** La même réunion, avec la provenance de chaque morceau : la mise en forme de chacun reste sur ses mots. */
export function mergeTextPieces(base: string, local: string, confirmed: string): MergedText | null {
  if (local === base || local === confirmed) return { text: confirmed };
  if (confirmed === base) return { text: local };
  if (!local.trim() || !confirmed.trim()) return null;
  const mine = changeBetween(base, local);
  const theirs = changeBetween(base, confirmed);
  if (alreadyThere(base, mine, confirmed)) return null;
  const part = (from: 'local' | 'confirmed', { start, text }: Change): MergedPiece => ({ from, at: start, length: text.length });
  const kept = (at: number, end: number): MergedPiece => ({ from: 'base', at, length: end - at });
  const between = (text: string): MergedPiece => ({ from: null, at: 0, length: text.length });
  let merged: string, pieces: MergedPiece[];
  if (mine.start === mine.end && theirs.start === theirs.end && mine.start === theirs.start) {
    // Le même ajout déjà enregistré, par un autre onglet de cette personne : le répéter doublerait ses mots.
    const [added, saved] = [mine.text.trim(), theirs.text.trim()];
    if (saved.endsWith(added) && isSpace(saved[saved.length - added.length - 1])) return null;
    // Un envoi de mon texte, parti plus tôt et arrivé tard : le mien le contient déjà, avec sa suite.
    if (saved && added.startsWith(saved) && isSpace(added[saved.length])) return { text: local };
    // La fin de cette ligne se complète avant la ligne que l’autre ajoute dessous.
    const ahead = /^[^\S\n]*\n/u.test(theirs.text) && !/\n/u.test(mine.text) && !!base.slice(0, mine.start).trim();
    const [first, second] = ahead ? [mine, theirs] : [theirs, mine], space = separator(first.text, second.text, !base.trim());
    merged = base.slice(0, mine.start) + first.text + space + second.text + base.slice(mine.end);
    pieces = [kept(0, mine.start), part(ahead ? 'local' : 'confirmed', first), between(space), part(ahead ? 'confirmed' : 'local', second), kept(mine.end, base.length)];
  } else {
    const [first, second] = theirs.end <= mine.start ? [theirs, mine] : [mine, theirs];
    // Bout à bout, mes mots peuvent déjà suivre ceux que l’autre vient de changer.
    if (first.end > second.start || first.end === second.start && holdsWords(theirs.text, mine.text)) return null;
    const before = base.slice(0, first.start) + first.text, after = second.text + base.slice(second.end);
    // L’un a remplacé jusqu’à l’espace où l’autre ajoutait : il n’en reste plus entre leurs mots.
    const space = first.end === second.start ? separator(before, after, false) : '';
    merged = before + base.slice(first.end, second.start) + space + after;
    const [one, two] = first === mine ? ['local', 'confirmed'] as const : ['confirmed', 'local'] as const;
    pieces = [kept(0, first.start), part(one, first), kept(first.end, second.start), between(space), part(two, second), kept(second.end, base.length)];
  }
  return merged.length <= objectTextLimit ? { text: merged, pieces: pieces.filter(({ length }) => length > 0) } : null;
}
