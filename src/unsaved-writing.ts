import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';

/** Une saisie en cours, telle que la page la voit : son texte, vide quand il n’y a rien à perdre. */
type Entry = { text: string; taken: boolean; brief?: boolean;
  /** Texte parti avec le dernier envoi : le tableau le montre déjà, un refus doit pourtant le rendre. */
  sent?: string;
  /** Tableau protégé où elle s’écrit : fermée après lui, elle reste la sienne. */
  place?: ProtectedPlace };

/**
 * Le garde commun des saisies. Une fenêtre demande avant de fermer, le tableau avant de partir, et une saisie fermée
 * par autre chose que son auteur (objet supprimé, droit retiré, manche privée) lui revient.
 */
const open = new Set<Entry>();
const holds = (entry: Entry) => !entry.taken && entry.text.trim() !== '';
/** Une saisie longue attend encore quelque part sur la page. */
export const writingOpen = () => [...open].some(entry => !entry.brief && holds(entry));

/** Dernier geste qui ferme quelque chose : un clic, Échap, Entrée ou Tab. Un champ court fermé juste après l’a été par son auteur. */
let asked = Number.NEGATIVE_INFINITY;
if (typeof window !== 'undefined') {
  const note = () => { asked = performance.now(); };
  window.addEventListener('pointerdown', note, true);
  window.addEventListener('click', note, true);
  window.addEventListener('keydown', event => { if (['Escape', 'Enter', 'Tab'].includes(event.key) || event.ctrlKey || event.metaKey) note(); }, true);
}
const closedByAuthor = () => performance.now() - asked < 1000;

let receive: ((text: string) => void) | undefined;
let receiving: ProtectedPlace | undefined;
/** Le compte et le tableau protégé d’où vient un texte. */
export type ProtectedPlace = { accountId: string; boardId: string };
type Kept = { text: string; place?: ProtectedPlace;
  /** D’un tableau ordinaire : caché à la personne entrée depuis, sans s’effacer tant qu’elle ne prend pas cette page. */
  ordinary?: true;
  /** Caché le temps de savoir qui est devant l’écran. */
  unsure?: true };
const samePlace = (left?: ProtectedPlace, right?: ProtectedPlace) => !!left && left.accountId === right?.accountId && left.boardId === right.boardId;
/**
 * Session finie dans un autre onglet : plus aucun tableau n’est là pour les recevoir. Elles restent en mémoire, le temps de les rendre.
 * Celles d’un tableau protégé par son organisation portent sa place : rien ne les montre ailleurs que sur ce tableau, rouvert par le serveur au même compte.
 */
let kept: readonly Kept[] = [];
/** Celles qui peuvent se montrer. */
let waiting: readonly string[] = [];
const watchers = new Set<() => void>();
/** Personne n’est là pour les reprendre : après une déconnexion voulue, jusqu’à l’entrée d’un compte. */
let closed = false;
/** Tableau protégé qui vient de se cacher : ce qui se ferme avec lui lui appartient. */
let hiding: ProtectedPlace | undefined;
/** Tableau protégé ouvert en ce moment : les saisies qui s’y ouvrent lui appartiennent. */
let guarding: ProtectedPlace | undefined;
/** Un autre compte est entré : ce qui se ferme encore de ce tableau s’oublie. */
let erased: ProtectedPlace | undefined;
/** Tableau ordinaire fermé avec sa session, tant que le serveur n’a pas dit qui est entré : ce qui se ferme avec lui attend sans se montrer. */
let veiled: ProtectedPlace | undefined;
function warnHidden(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}
function keep(next: readonly Kept[]) {
  kept = closed ? [] : next;
  waiting = kept.filter(item => !item.place).map(item => item.text);
  if (typeof window !== 'undefined') {
    window.removeEventListener('beforeunload', warnHidden);
    // Rien ne les garde hors de cette page : la quitter les perd.
    if (kept.some(item => item.place)) window.addEventListener('beforeunload', warnHidden);
  }
  watchers.forEach(watcher => watcher());
}
/** L’écran de connexion rend ces textes ; une déconnexion voulue les oublie. */
export const lostWriting = {
  read: () => waiting,
  add: (texts: readonly string[], place = hiding, ordinary = false) => {
    if (samePlace(place, erased)) return;
    const unsure = !place && veiled;
    const written = texts.filter(text => text.trim()).map(text => ({ text, place: place ?? veiled, ...((ordinary || unsure) && { ordinary: true as const }), ...(unsure && { unsure: true as const }) }));
    if (written.length) keep([...kept, ...written]);
  },
  watch: (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; },
  forget: () => { if (waiting.length) keep(kept.filter(item => item.place)); },
  /** Le tableau protégé se cache : ses textes, ceux de ses fenêtres compris, attendent sans se montrer. */
  hide: (place: ProtectedPlace) => { hiding = place; erased = undefined; receive = undefined; },
  /** Le tableau ouvert se dit protégé. */
  guard: (place: ProtectedPlace) => { guarding = place; for (const entry of open) entry.place = place; },
  /** Le tableau protégé ouvert, à garder avec un texte qui peut survivre à son champ. */
  guarded: () => guarding,
  /** Le tableau du premier texte qui attend sans se montrer. */
  hidden: () => kept.find(item => item.place)?.place,
  /** Ce tableau s’est caché dans cette page, et elle lui a rendu ses textes : il est protégé, même avant de le redire. */
  guards: (place: ProtectedPlace) => samePlace(hiding, place),
  /** La session d’un tableau ordinaire finit : ses textes, ceux de ses fenêtres compris, ne se montrent pas avant que le serveur ait dit qui est là. */
  veil: (place: ProtectedPlace) => {
    veiled = place;
    if (waiting.length) keep(kept.map(item => item.place ? item : { ...item, place, ordinary: true, unsure: true }));
  },
  /** Ce tableau attend encore cette réponse. */
  veils: (place: ProtectedPlace) => veiled === place,
  /** Personne d’autre n’est entré : son auteur peut les reprendre sur l’écran de connexion. */
  reveal: () => {
    veiled = undefined;
    if (kept.some(item => item.unsure)) keep(kept.map(item => item.unsure ? { text: item.text } : item));
  },
  /** Des textes d’un tableau ordinaire attendent un autre compte que celui-ci : l’y faire entrer de soi-même les effacerait. */
  awaitsOther: (accountId: string) => kept.some(({ place, ordinary }) => ordinary && place?.accountId !== accountId),
  /** Son auteur renonce à ses textes cachés ; `place` : à ceux de ce tableau. */
  drop: (place?: ProtectedPlace) => { if (lostWriting.hidden()) keep(kept.filter(item => item.place && place ? !samePlace(item.place, place) : !item.place)); },
  /** Un autre compte a pris la place : les textes de ce tableau s’effacent, ceux qui se ferment ensuite aussi. */
  erase: (place: ProtectedPlace) => { erased = place; lostWriting.drop(place); },
  /** Ce navigateur appartient maintenant à ce compte : les textes cachés des autres s’effacent. */
  keepOnly: (accountId: string | undefined) => {
    const stays = ({ place, ordinary }: Kept) => !place || ordinary || place.accountId === accountId;
    if (!kept.every(stays)) keep(kept.filter(stays));
  },
  /** Déconnexion voulue : ce qui se ferme ensuite, tableau démonté compris, s’oublie aussi. */
  close: () => { closed = true; hiding = veiled = undefined; keep([]); },
  /** Un compte entre : il ne reçoit rien de ce qui précède, sauf ses propres textes cachés, qui attendent encore leur tableau. */
  open: (accountId: string) => {
    closed = false;
    erased = veiled = undefined;
    if (hiding?.accountId !== accountId) hiding = undefined;
    // Même page, même tableau, autre personne : ses saisies ne sont pas celles du compte d’avant.
    if (guarding?.accountId !== accountId) guarding = undefined;
    keep(kept.filter(item => item.place?.accountId === accountId));
  },
  /** Le tableau protégé est quitté : ce qui se ferme ensuite ne vient plus de lui. */
  leave: () => { hiding = guarding = undefined; },
};
/** Le tableau ouvert reçoit les saisies fermées par autre chose que leur auteur. `place` : le sien, que le serveur vient d’ouvrir à ce compte. */
export function receiveWriting(next: (text: string) => void, place?: ProtectedPlace) {
  receive = next;
  receiving = place;
  const mine = kept.filter(item => !item.place || samePlace(item.place, place));
  // Rendus, ils restent ceux d’un tableau protégé : la session peut finir avant que le direct le redise.
  if (mine.some(item => item.place && !item.ordinary)) hiding = place;
  else if (!samePlace(hiding, place)) hiding = undefined;
  if (mine.length) keep(kept.filter(item => !mine.includes(item)));
  mine.forEach(item => next(item.text));
  return () => { if (receive === next) receive = undefined; };
}
function give(entry: Entry) {
  entry.taken = true;
  giveWriting(entry.text, entry.place);
}
/** Un texte envoyé par un champ déjà fermé, puis refusé : son auteur le retrouve. `place` : le tableau protégé où il l’a écrit. */
export function giveWriting(text: string, place?: ProtectedPlace) {
  if (receive && (!place || samePlace(receiving, place))) receive(text);
  else lostWriting.add([text], place);
}

/** Les saisies d’une fenêtre : elle les consulte avant de se fermer. */
export class WindowWriting {
  readonly entries = new Set<Entry>();
  holds() { return [...this.entries].some(entry => !entry.brief && holds(entry)); }
  /** Son auteur renonce : rien ne lui sera rendu. */
  drop() { for (const entry of this.entries) entry.taken = true; }
}
export const WritingWindow = createContext<WindowWriting | null>(null);

function warn(event: BeforeUnloadEvent) {
  if (!writingOpen()) return;
  event.preventDefault();
  event.returnValue = true;
}

/**
 * Déclare une saisie. `text` : ce que la personne perdrait, vide si tout est enregistré.
 * `brief` : un nom court. Il se ferme sans question ; il ne revient que si autre chose que son auteur l’a fermé.
 * `done` : partie, enregistrée ou abandonnée par son auteur ; à appeler avant de fermer.
 */
export function useUnsavedWriting(text: string, { brief = false } = {}) {
  const home = useContext(WritingWindow);
  const entry = useRef<Entry>({ text, taken: false, brief });
  const [watched, setWatched] = useState(false);
  useLayoutEffect(() => {
    if (entry.current.text === text) return;
    entry.current.text = text;
    entry.current.taken = false;
  }, [text]);
  useLayoutEffect(() => {
    const own = entry.current;
    own.place = guarding;
    open.add(own);
    home?.entries.add(own);
    return () => {
      open.delete(own);
      home?.entries.delete(own);
      // Un composant seulement remonté se redéclare aussitôt.
      const chosen = own.brief && closedByAuthor();
      queueMicrotask(() => { if (!chosen && !open.has(own) && holds(own)) give(own); });
    };
  }, [home]);
  const held = !brief && (watched || text.trim() !== '');
  useEffect(() => {
    if (!held) return;
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [held]);
  const done = useCallback(() => {
    const own = entry.current;
    // Un envoi sans texte remplace aussi le précédent : son refus n’a rien à rendre.
    if (!own.taken) own.sent = own.text;
    own.taken = true;
  }, []);
  /** L’envoi a échoué après `done` : la saisie compte de nouveau, ou revient à son auteur si sa fenêtre a disparu entre-temps. */
  const again = useCallback(() => {
    const own = entry.current;
    if (!own.text.trim()) own.text = own.sent ?? '';
    own.taken = false;
    if (!open.has(own) && holds(own)) give(own);
  }, []);
  /** Ne peut plus être enregistrée ici : son auteur la reçoit tout de suite. */
  const giveBack = useCallback(() => {
    const own = entry.current;
    if (holds(own)) give(own);
  }, []);
  /** Pour un formulaire dont React ne suit pas les champs : à poser en `onInput`. */
  const watch = useCallback((event: FormEvent<HTMLFormElement>) => {
    const fields = event.currentTarget.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type=search], [type=radio], [type=checkbox]), textarea');
    entry.current.text = [...fields].filter(field => field.value !== field.defaultValue && field.value.trim()).map(field => field.value).join('\n\n');
    entry.current.taken = false;
    setWatched(true);
  }, []);
  /** Pour le composant qui rend lui-même la fenêtre : il se tient au-dessus d’elle, elle le prend par sa propriété `writing`. */
  const join = useCallback((own: WindowWriting) => {
    const { current } = entry;
    own.entries.add(current);
    return () => { own.entries.delete(current); };
  }, []);
  return useMemo(() => ({ done, again, giveBack, watch, join }), [again, done, giveBack, join, watch]);
}
