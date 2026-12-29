import { restingField } from '../typing/typed-keys';

/**
 * Au clavier, un bouton se désactive pendant l’envoi, ou s’en va avec ce qu’il vient de fermer : le navigateur laisse alors le clavier à la page,
 * et Tab repart du début. Le clavier revient au bouton dès qu’il répond, sinon à ce qui l’entoure, sinon au tableau.
 * À la souris rien ne bouge : c’est le dernier endroit touché qui compte (`board-keys.ts`).
 */
const reachable = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
/** Ce qui garde un sens une fois son bouton parti. Ailleurs sur le tableau, le clavier revient au canevas. */
const places = 'dialog, [role="dialog"], [role="region"], [role="menu"], aside, form, main, header, nav, section, [role="toolbar"]';
/** Ceux dont Tab ne doit pas sortir. */
const enclosed = 'dialog, [role="dialog"], aside, form';

const typing = 'input, textarea, [contenteditable="true"]';
const modifiers = ['Control', 'Meta', 'Shift', 'Alt', 'AltGraph'];

const visible = (element: HTMLElement) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
const usable = (element: Element | null | undefined): element is HTMLElement =>
  element instanceof HTMLElement && element.matches(reachable) && !element.matches(':disabled, [tabindex="-1"], [aria-hidden="true"] *, [inert] *') && visible(element);
const firstIn = (element: Element | null | undefined) => element ? usable(element) ? element : [...element.querySelectorAll(reachable)].find(usable) : undefined;
const nobody = () => !document.activeElement || document.activeElement === document.body;
const board = () => [...document.querySelectorAll<HTMLElement>('.canvas-area canvas[tabindex="0"]')].find(visible);

/** Le clavier vient d’arriver ici sans que la personne l’ait demandé : effacer, couper, dupliquer et une touche restée enfoncée attendent son prochain geste. */
let unasked = false;
/** Elle vient de fermer une fenêtre pour revenir au tableau : `Suppr` y vaut aussitôt. */
export const boardAsked = () => { unasked = false; };

/** Élément qui garde le clavier en attendant, sans que la personne l’ait choisi. */
let holder: Element | undefined;
export const heldForNow = (element: Element) => holder === element;

/** `dimmed` : éteint depuis qu’il a le clavier, même le temps d’une réponse immédiate. */
interface Kept { element: HTMLElement; dimmed?: boolean; path: { parent: Element; index: number }[] }

export function keepFocus() {
  let keyboard = false;
  let kept: Kept | undefined;
  /** Bouton désactivé qui reprendra le clavier, et ce qui le tient en attendant. */
  let waiting: { element: HTMLElement; holder: HTMLElement | null; timer: number } | undefined;
  let frame = 0;
  /** Ce module déplace lui-même le clavier. */
  let holding = false;

  const forget = () => { window.clearTimeout(waiting?.timer); waiting = undefined; };
  function remember(element: EventTarget | null) {
    if (!(element instanceof HTMLElement) || waiting?.holder === element) return;
    forget();
    // Un champ de texte a ses propres règles (`src/typing/`) : le reprendre ici couperait une frappe qui passe d’un objet au suivant.
    if (element.matches('textarea, [contenteditable="true"]')) { kept = undefined; return; }
    const path: Kept['path'] = [];
    for (let child: Element = element; child.parentElement && child.parentElement !== document.body; child = child.parentElement) {
      path.push({ parent: child.parentElement, index: [...child.parentElement.children].indexOf(child) });
    }
    kept = { element, path };
  }
  function hold(element: HTMLElement) {
    if (!element.matches(reachable) && !element.hasAttribute('tabindex')) {
      element.tabIndex = -1;
      element.dataset.holdsFocus = '';
    }
    holding = true;
    element.focus({ preventScroll: true });
    holding = false;
    holder = document.activeElement ?? undefined;
    unasked = !element.matches(typing);
  }
  /** Voisin de ce qui est parti : ce qui a pris sa place, puis ce qui le précédait, puis le reste du même endroit. */
  function around({ path }: Kept) {
    const top = [...document.querySelectorAll('dialog:modal')].at(-1);
    for (const { parent, index } of path) {
      if (!parent.isConnected) continue;
      const nearest = parent.closest(places);
      // Ce qui contient tout le tableau n’est pas un endroit : une barre voisine n’a rien à voir avec ce qui est parti.
      const place = nearest?.querySelector('.canvas-area') ? null : nearest;
      if (!place || top && !top.contains(parent)) break;
      const found = firstIn(parent.children[index]) ?? firstIn(parent.children[index - 1]) ?? firstIn(parent);
      if (found) return found;
      if (parent === place) break;
    }
    return firstIn(top) ?? (top ? undefined : board()) ?? path.find(({ parent }) => parent.isConnected && firstIn(parent))?.parent.querySelector<HTMLElement>('h1, h2') ?? firstIn(document.querySelector('main'));
  }
  function check() {
    frame = 0;
    if (waiting) {
      const { element, holder } = waiting;
      if (!element.isConnected) { const lost = kept; forget(); if (lost && (nobody() || document.activeElement === holder)) { const next = around(lost); if (next) hold(next); } return; }
      if (element.matches(':disabled')) return;
      const free = nobody() || document.activeElement === holder;
      forget();
      if (free) element.focus({ preventScroll: true });
      return;
    }
    if (!keyboard || !kept) return;
    const { element }: Kept = kept;
    const disabled = element.isConnected && element.matches(':disabled');
    // Rendu exprès à la page : ce qui part plus tard n’y est pour rien.
    if (element.isConnected && !disabled) {
      if (!nobody()) { kept.dimmed = false; return; }
      if (kept.dimmed) { kept.dimmed = false; element.focus({ preventScroll: true }); } else kept = undefined;
      return;
    }
    if (!(nobody() || document.activeElement === element)) return;
    if (!disabled) {
      const next = around(kept);
      if (next) hold(next);
      return;
    }
    // Éteint, il laisse le clavier à ce qui l’entoure, jamais à son voisin : une touche de plus ferait tout autre chose, comme reprendre un vote.
    // Une fenêtre ou un volet le garde aussitôt, sinon Tab en sortirait. Ailleurs, la page a d’abord le temps de le donner elle-même à sa réponse.
    const lost: Kept = kept, nearest = element.parentElement?.closest<HTMLElement>(places);
    const place = nearest && !nearest.querySelector('.canvas-area') ? nearest : null, now = place?.matches(enclosed) ? place : null;
    waiting = { element, holder: now, timer: window.setTimeout(() => {
      if (now || !waiting || waiting.element !== element || !(nobody() || document.activeElement === element)) return;
      const next = place ?? around(lost);
      if (next) { waiting.holder = next; hold(next); }
    }, 600) };
    if (now) hold(now);
  }
  const plan = () => { if (!frame && (waiting || kept)) frame = requestAnimationFrame(() => { frame = requestAnimationFrame(check); }); };

  window.addEventListener('focusin', event => {
    // Le tableau passe aussitôt le clavier à son champ d’attente : c’est encore le même endroit.
    if (holder instanceof HTMLCanvasElement && event.target instanceof Element && event.target.hasAttribute(restingField)) holder = event.target;
    else if (!holding) holder = undefined;
    // Dans un champ, effacer ne touche que son texte. Le champ d’attente du tableau, lui, rend ses touches au tableau.
    if (event.target instanceof Element && event.target.matches(typing) && !event.target.hasAttribute(restingField)) unasked = false;
    // La page rend elle-même le clavier au tableau, une fois finie la commande demandée.
    else if (!holding && event.target instanceof HTMLCanvasElement) unasked = false;
    remember(event.target);
  }, true);
  window.addEventListener('keydown', event => {
    if (!modifiers.includes(event.key)) holder = undefined;
    // Un bouton pris à la souris, puis parti : la touche qui suit reste au tableau. S’il a encore le clavier, elle le vise (plus bas).
    if (!keyboard) kept = undefined;
    keyboard = true;
    if (unasked) {
      if (event.repeat && !modifiers.includes(event.key) || event.key === 'Delete' || event.key === 'Backspace' || (event.ctrlKey || event.metaKey) && ['x', 'd'].includes(event.key.toLowerCase())) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (!modifiers.includes(event.key)) unasked = false;
    }
    if (!modifiers.includes(event.key)) forget();
    if (document.activeElement !== kept?.element && !nobody()) remember(document.activeElement);
  }, true);
  window.addEventListener('focusout', plan, true);
  window.addEventListener('pointerdown', () => { holder = undefined; keyboard = unasked = false; kept = undefined; forget(); }, true);
  new MutationObserver(() => {
    if (kept?.element.matches(':disabled')) kept.dimmed = true;
    plan();
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] });
}
