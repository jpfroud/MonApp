import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';

/** Une saisie en cours, telle que la page la voit : son texte, vide quand il n’y a rien à perdre. */
type Entry = { text: string; taken: boolean; brief?: boolean;
  /** Texte parti avec le dernier envoi : le tableau le montre déjà, un refus doit pourtant le rendre. */
  sent?: string };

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
/** Session finie dans un autre onglet : plus aucun tableau n’est là pour les recevoir. Elles restent en mémoire, le temps de les rendre. */
let waiting: readonly string[] = [];
const watchers = new Set<() => void>();
/** Personne n’est là pour les reprendre : après une déconnexion voulue, jusqu’à l’entrée d’un compte. */
let closed = false;
function keepWaiting(next: readonly string[]) { waiting = closed ? [] : next; watchers.forEach(watcher => watcher()); }
/** L’écran de connexion rend ces textes ; une déconnexion voulue les oublie. */
export const lostWriting = {
  read: () => waiting,
  add: (texts: readonly string[]) => { const written = texts.filter(text => text.trim()); if (written.length) keepWaiting([...waiting, ...written]); },
  watch: (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; },
  forget: () => { if (waiting.length) keepWaiting([]); },
  /** Déconnexion voulue : ce qui se ferme ensuite, tableau démonté compris, s’oublie aussi. */
  close: () => { closed = true; lostWriting.forget(); },
  /** Un compte entre : il ne reçoit rien de ce qui précède. */
  open: () => { lostWriting.forget(); closed = false; },
};
/** Le tableau ouvert reçoit les saisies fermées par autre chose que leur auteur. */
export function receiveWriting(next: (text: string) => void) {
  receive = next;
  const texts = waiting;
  lostWriting.forget();
  texts.forEach(next);
  return () => { if (receive === next) receive = undefined; };
}
function give(entry: Entry) {
  entry.taken = true;
  giveWriting(entry.text);
}
/** Un texte envoyé par un champ déjà fermé, puis refusé : son auteur le retrouve. */
export function giveWriting(text: string) {
  if (receive) receive(text);
  else keepWaiting([...waiting, text]);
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
