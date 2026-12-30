import { t } from '../i18n/text.ts';

/** Texte tapé dans un champ de la page et pas encore enregistré. `missed` : une manche anonyme est passée depuis sans que la page l’ait vue. */
type Draft = { value: string; missed: boolean;
  /** Fenêtre, volet ou formulaire qui l’enregistre. */
  place: HTMLElement;
  /** Sa place était déjà fermée quand la manche a été manquée : seul le même texte, tel quel, le reprend. */
  gone?: boolean };

/** Les plus anciens s’oublient. */
const draftLimit = 1000;
/** Quitter un champ l’enregistre souvent aussitôt. */
const leavingTime = 1500;
const fieldTypes = new Set(['text', 'url', 'textarea']);
/** Ce qu’un objet donne à lire. Une couleur, une place ou un type ne reprennent aucune saisie. */
const writtenFields = new Set(['text', 'cardDescription', 'imageAlt', 'linkUrl', 'mindMapBranchLabel', 'tableFields']);
/** Refus qui apprennent à l’auteur qu’une manche est passée. Un verrou ou un serveur occupé n’en disent rien. */
const refusals = new Set(['text_private_workshop', 'sticky_private_workshop', 'rich_cell_private_workshop', 'sticky_sketch_private_workshop']);
const valueOf = (field: HTMLElement) => field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : field.innerText;
const typed = (target: EventTarget | null): target is HTMLElement => target instanceof HTMLTextAreaElement
  || target instanceof HTMLInputElement && fieldTypes.has(target.type) || target instanceof HTMLElement && target.isContentEditable;

export function textsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(textsOf) : [];
}
/** Les textes qu’une opération écrit, ou ceux d’un lot. */
export function writtenTexts(operation: unknown): string[] {
  if (typeof operation === 'string') return [operation];
  if (Array.isArray(operation)) return operation.flatMap(writtenTexts);
  // Une cellule mise en forme porte son texte sans `patch`.
  const { patch, object, text } = operation as { patch?: object; object?: object; text?: unknown } ?? {};
  return Object.entries({ text, ...object, ...patch }).flatMap(([field, value]) => writtenFields.has(field) ? textsOf(value) : []);
}
const placeOf = (field: HTMLElement) => field.closest<HTMLElement>('dialog, [role="dialog"], aside, [role="complementary"]') ?? field.closest<HTMLElement>('form') ?? field;
const clean = (text: string) => text.replaceAll('\r\n', '\n').normalize().trim();
/** Lignes d’une liste, ou cellules collées d’un tableur, parfois entre guillemets. */
const parts = (value: string) => value.split(/[\n\t]/u).map(part => part.trim().replace(/^"(.*)"$/u, '$1').replaceAll('""', '"').trim());

/** Le même texte, une de ses lignes, une de ses cellules, ou une cellule rangée dans un tableau. */
const same = (text: string, value: string) => Boolean(text && value) && (text === value || /[\n\t]/u.test(value) && parts(value).includes(text)
  || text.startsWith('canevif/') && text.includes(JSON.stringify(value)));
/** Ce texte écrit reprend-il cette saisie ? Une fenêtre l’enregistre telle quelle, par ligne, par cellule, ou rangée dans un tableau. */
export const carriesDraft = (written: string, draft: string) => repeats(clean(written), clean(draft));
const repeats = (text: string, value: string) => same(text, value) || value.length > 3 && text.includes(value);

/**
 * Une seule règle pour tous les champs, fenêtres comprises : ce qui s’y tape se retient jusqu’à son enregistrement, et l’écriture qui le
 * reprend après une manche manquée revient à son auteur. Son texte la désigne, ou l’endroit d’où elle part : la fenêtre où l’on vient
 * d’agir, ou le champ que l’on vient de quitter. Le refus lève la marque : l’enregistrer de nouveau est un choix.
 */
export function createOpenDrafts() {
  const drafts = new Set<Draft>();
  let byField = new WeakMap<HTMLElement, Draft>();
  /** Saisies que chaque écriture partie a reprises. */
  const taken = new Map<string, Draft[]>();
  /** Fenêtres, volets et champs où l’on vient d’agir, relevés au moment du geste : le bouton pressé peut quitter la page. */
  let acted = new Set<HTMLElement>();
  let left: { draft: Draft; at: number } | undefined;
  /** Rempli par la page depuis la dernière frappe, un champ commence une autre saisie. Complété par elle, il garde sa marque. */
  function begin({ target }: Event) {
    const known = typed(target) ? byField.get(target) : undefined;
    if (known && known.value !== valueOf(target as HTMLElement) && !(known.missed && valueOf(target as HTMLElement).trim())) byField.delete(target as HTMLElement);
  }
  function change({ target }: Event) {
    if (!typed(target)) return;
    const draft = byField.get(target) ?? { value: '', missed: false, place: placeOf(target) };
    draft.value = valueOf(target);
    byField.set(target, draft);
    // La dernière saisie passe en fin de file.
    drafts.delete(draft);
    drafts.add(draft);
    act({ target });
    if (drafts.size > draftLimit) drafts.delete([...drafts].find(({ missed }) => !missed) ?? drafts.values().next().value!);
  }
  const act = ({ target }: Pick<Event, 'target'>) => {
    if (target instanceof Node && target.isConnected !== false) acted = new Set([...drafts].flatMap(({ place }) => place.contains(target) ? [place] : []));
  };
  function leave({ target }: Event) {
    const draft = typed(target) ? byField.get(target) : undefined;
    if (draft) left = { draft, at: performance.now() };
  }
  const resembles = (texts: readonly string[], { value, gone }: Draft) => {
    const wanted = clean(value);
    return texts.some(text => gone ? text === wanted && Boolean(wanted) : repeats(text, wanted));
  };
  /** Les saisies marquées que cette écriture emporte. `alone` : jugées sur leur seul texte, l’endroit où l’on agit a pu changer. */
  function missedIn(operation: unknown, alone = false): Draft[] {
    const missed = [...drafts].filter(draft => draft.missed);
    if (!missed.length) return [];
    const texts = writtenTexts(operation).map(clean).filter(Boolean);
    if (!texts.length) return [];
    const alike = missed.filter(draft => resembles(texts, draft));
    if (alike.length || alone) return alike;
    const leaving = left && performance.now() - left.at < leavingTime ? left.draft : undefined;
    const fresh = [...drafts].filter(draft => !draft.missed);
    // Un texte tapé depuis n’emporte pas celui d’à côté, s’il est à lui seul tout ce qui s’écrit.
    const explained = (known: readonly Draft[]) => texts.every(text => known.some(({ value }) => {
      const wanted = clean(value);
      return same(text, wanted) || text.startsWith('canevif/') && repeats(text, wanted);
    }));
    return missed.filter(draft => !draft.gone && draft.value.trim() && (draft === leaving ? !explained(fresh)
      : acted.has(draft.place) && !explained(fresh.filter(({ place }) => place === draft.place))));
  }
  const ids = (operation: unknown): string[] => (Array.isArray(operation) ? operation : [operation]).flatMap(one => typeof one?.id === 'string' ? [one.id] : []);
  const book = {
    watch(page: Pick<Document, 'addEventListener' | 'removeEventListener'> = document) {
      const heard = [['beforeinput', begin], ['input', change], ['focusout', leave], ['pointerdown', act], ['keydown', act], ['click', act]] as const;
      for (const [name, listen] of heard) page.addEventListener(name, listen, true);
      current = book;
      return () => {
        for (const [name, listen] of heard) page.removeEventListener(name, listen, true);
        drafts.clear();
        taken.clear();
        byField = new WeakMap();
        acted = new Set();
        left = undefined;
        if (current === book) current = undefined;
      };
    },
    miss() {
      for (const draft of drafts) {
        draft.missed = true;
        draft.gone = !draft.place.isConnected;
      }
    },
    carries(operation: unknown) {
      const found = missedIn(operation);
      if (found.length) for (const id of ids(operation)) taken.set(id, found);
      return found.length > 0;
    },
    /** Enregistrée, une saisie n’attend plus rien. */
    saved(operation: unknown) {
      const texts = writtenTexts(operation).map(clean).filter(Boolean);
      // Un texte enregistré ailleurs qui en contient un autre, ou une seule de ses lignes, ne l’a pas enregistré.
      const kept = new Set(ids(operation).flatMap(id => taken.get(id) ?? []));
      const whole = (value: string) => texts.includes(value) || parts(value).filter(Boolean).every(part => texts.some(text => text === part || same(text, part)));
      for (const draft of texts.length ? [...drafts].filter(known => clean(known.value) && whole(clean(known.value)) || acted.has(known.place) && (kept.has(known) || resembles(texts, known))) : []) {
        drafts.delete(draft);
        draft.missed = false;
      }
      for (const id of ids(operation)) taken.delete(id);
    },
    returned(operation: unknown, code?: string) {
      const known = ids(operation), kept = known.flatMap(id => taken.get(id) ?? []);
      const found = kept.length ? kept : missedIn(operation, known.length > 0);
      for (const id of ids(operation)) taken.delete(id);
      if (code && refusals.has(code)) for (const draft of found) draft.missed = false;
    },
  };
  return book;
}

/** Celui du tableau ouvert. */
let current: ReturnType<typeof createOpenDrafts> | undefined;
/** Pour une écriture qui ne passe pas par la file du tableau : la phrase du refus, une seule fois, ou rien. */
export function heldWriting(...texts: string[]) {
  if (!current?.carries(texts)) return;
  current.returned(texts, 'text_private_workshop');
  return t('Le mode privé est terminé : ce texte, écrit avant sa fin, n’a pas été montré aux autres. Enregistrez-le de nouveau pour le montrer.');
}
export async function sendWriting<Answer>(texts: string[], send: () => Promise<Answer>): Promise<Answer> {
  const held = heldWriting(...texts);
  if (held) throw new Error(held);
  const answer = await send();
  current?.saved(texts);
  return answer;
}
export const savedWriting = (...texts: string[]) => current?.saved(texts);
