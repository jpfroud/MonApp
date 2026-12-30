/** Texte tapé dans un champ de la page, où qu’il soit. `missed` : une manche anonyme est passée depuis sans que la page l’ait vue. */
type Draft = { value: string; missed: boolean };

/** Les plus anciens s’oublient. */
const draftLimit = 200;
const fieldTypes = new Set(['text', 'search', 'url', 'textarea']);
const valueOf = (field: HTMLElement) => field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : field.innerText;
const typed = (target: EventTarget | null): target is HTMLElement => target instanceof HTMLTextAreaElement
  || target instanceof HTMLInputElement && fieldTypes.has(target.type) || target instanceof HTMLElement && target.isContentEditable;

function textsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(textsOf) : [];
}
const clean = (text: string) => text.replaceAll('\r\n', '\n').normalize().trim();

/** Ce texte écrit reprend-il cette saisie ? Une fenêtre l’enregistre telle quelle, une ligne par objet, ou rangée dans un tableau. */
export function carriesDraft(written: string, draft: string) {
  const text = clean(written), value = clean(draft);
  if (!text || !value) return false;
  return text === value || value.includes('\n') && value.split('\n').some(line => line.trim() === text)
    || text.startsWith('canevif/') && text.includes(JSON.stringify(value)) || value.length > 3 && text.includes(value);
}

/**
 * Une seule règle pour tous les champs, fenêtres comprises : ce qui s’y tape se retient, et l’écriture qui le reprend après une manche
 * manquée revient à son auteur. Son refus lève la marque : l’enregistrer de nouveau est un choix.
 */
export function createOpenDrafts() {
  const drafts = new Set<Draft>();
  let byField = new WeakMap<HTMLElement, Draft>();
  /** Rempli par la page depuis la dernière frappe, un champ commence une autre saisie. */
  function begin({ target }: Event) {
    if (typed(target) && byField.get(target)?.value !== valueOf(target)) byField.delete(target);
  }
  function change({ target }: Event) {
    if (!typed(target)) return;
    const value = valueOf(target), known = byField.get(target);
    if (known) { known.value = value; return; }
    const draft = { value, missed: false };
    byField.set(target, draft);
    drafts.add(draft);
    if (drafts.size > draftLimit) drafts.delete(drafts.values().next().value!);
  }
  const carried = (operation: unknown) => {
    const missed = [...drafts].filter(draft => draft.missed);
    if (!missed.length) return [];
    const texts = textsOf(operation);
    return missed.filter(({ value }) => texts.some(text => carriesDraft(text, value)));
  };
  return {
    watch(page: Pick<Document, 'addEventListener' | 'removeEventListener'> = document) {
      page.addEventListener('beforeinput', begin, true);
      page.addEventListener('input', change, true);
      return () => {
        page.removeEventListener('beforeinput', begin, true);
        page.removeEventListener('input', change, true);
        drafts.clear();
        byField = new WeakMap();
      };
    },
    miss() { for (const draft of drafts) draft.missed = true; },
    carries: (operation: unknown) => carried(operation).length > 0,
    returned(operation: unknown) { for (const draft of carried(operation)) draft.missed = false; },
  };
}
