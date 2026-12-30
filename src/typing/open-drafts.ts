import { t } from '../i18n/text.ts';

/** Texte tapé dans un champ de la page et pas encore enregistré. `missed` : une manche anonyme est passée depuis sans que la page l’ait vue. */
type Draft = { value: string; missed: boolean };

/** Les plus anciens s’oublient. */
const draftLimit = 200;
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
const clean = (text: string) => text.replaceAll('\r\n', '\n').normalize().trim();
/** Lignes d’une liste, ou cellules collées d’un tableur, parfois entre guillemets. */
const parts = (value: string) => value.split(/[\n\t]/u).map(part => part.trim().replace(/^"(.*)"$/u, '$1').replaceAll('""', '"').trim());

/** Ce texte écrit reprend-il cette saisie ? Une fenêtre l’enregistre telle quelle, par ligne, par cellule, ou rangée dans un tableau. */
export const carriesDraft = (written: string, draft: string) => repeats(clean(written), clean(draft));
function repeats(text: string, value: string) {
  if (!text || !value) return false;
  return text === value || /[\n\t]/u.test(value) && parts(value).includes(text)
    || text.startsWith('canevif/') && text.includes(JSON.stringify(value)) || value.length > 3 && text.includes(value);
}

/**
 * Une seule règle pour tous les champs, fenêtres comprises : ce qui s’y tape se retient jusqu’à son enregistrement, et l’écriture qui le
 * reprend après une manche manquée revient à son auteur. Ce refus lève la marque : l’enregistrer de nouveau est un choix.
 */
export function createOpenDrafts() {
  const drafts = new Set<Draft>();
  let byField = new WeakMap<HTMLElement, Draft>();
  /** Rempli par la page depuis la dernière frappe, un champ commence une autre saisie. Complété par elle, il garde sa marque. */
  function begin({ target }: Event) {
    const known = typed(target) ? byField.get(target) : undefined;
    if (known && known.value !== valueOf(target as HTMLElement) && !(known.missed && valueOf(target as HTMLElement).trim())) byField.delete(target as HTMLElement);
  }
  function change({ target }: Event) {
    if (!typed(target)) return;
    const draft = byField.get(target) ?? { value: '', missed: false };
    draft.value = valueOf(target);
    byField.set(target, draft);
    // La dernière saisie passe en fin de file.
    drafts.delete(draft);
    drafts.add(draft);
    if (drafts.size > draftLimit) drafts.delete([...drafts].find(({ missed }) => !missed) ?? drafts.values().next().value!);
  }
  const carried = (operation: unknown, which: (draft: Draft) => boolean) => {
    const wanted = [...drafts].filter(which);
    if (!wanted.length) return [];
    const texts = writtenTexts(operation).map(clean).filter(Boolean);
    return texts.length ? wanted.filter(draft => { const value = clean(draft.value); return texts.some(text => repeats(text, value)); }) : [];
  };
  const missedIn = (operation: unknown) => carried(operation, ({ missed }) => missed);
  const book = {
    watch(page: Pick<Document, 'addEventListener' | 'removeEventListener'> = document) {
      page.addEventListener('beforeinput', begin, true);
      page.addEventListener('input', change, true);
      current = book;
      return () => {
        page.removeEventListener('beforeinput', begin, true);
        page.removeEventListener('input', change, true);
        drafts.clear();
        byField = new WeakMap();
        if (current === book) current = undefined;
      };
    },
    miss() { for (const draft of drafts) draft.missed = true; },
    carries: (operation: unknown) => missedIn(operation).length > 0,
    /** Enregistrée, une saisie n’attend plus rien. */
    saved(operation: unknown) { for (const draft of carried(operation, () => true)) { drafts.delete(draft); draft.missed = false; } },
    returned(operation: unknown, code?: string) { if (code && refusals.has(code)) for (const draft of missedIn(operation)) draft.missed = false; },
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
