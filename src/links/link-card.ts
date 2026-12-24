import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { normalizeObjectLink } from '../../server/object-link.mjs';
import type { BoardObject, Point } from '../model.ts';
import { addressEnd, siteOf, splitWebAddresses } from './web-address.ts';
import { locale, t } from '../i18n/text.ts';

export const canevifCardTitle = t('Tableau Canevif');
// hors traduction : le même titre dans chaque langue, tel qu’une carte a pu l’enregistrer
const canevifCardTitles = ['Tableau Canevif', 'Canevif board'];
export const linkCardTitleLimit = 80;
const cardWidth = 300;
const lineHeight = 22;
const lineLength = 30;

const identifier = /^[a-z0-9][a-z0-9_.:-]{0,127}$/iu;
/** Derniers morceaux de chemin qui ne disent rien de la page. */
const emptyNames = /^(?:edit|view|watch|preview|home|(?:index|default)(?:\.\w+)?)$/iu;

export type CanevifLink = { kind: 'board'; boardId: string } | { kind: 'other' };

/**
 * Lien vers ce Canevif. `board` s’ouvre sur place : un tableau seul, avec au plus une ancre d’objet ou de commentaire.
 * Tout le reste peut porter un jeton (invitation, lien visiteur) et ne doit jamais se lire à l’écran.
 */
export function canevifLink(href: string, origin: string): CanevifLink | undefined {
  const url = new URL(href);
  if (url.origin !== origin) return;
  const boardId = url.searchParams.get('board');
  const anchor = [...new URLSearchParams(url.hash.slice(1))];
  const known = !url.hash || anchor.length === 1 && (anchor[0][0] === 'object' || anchor[0][0] === 'comment') && identifier.test(anchor[0][1]);
  return url.pathname === '/' && url.searchParams.size === 1 && boardId && identifier.test(boardId) && known
    ? { kind: 'board', boardId } : { kind: 'other' };
}

/** Lien vers cette page de Canevif qui peut porter un jeton. */
export const secretLink = (href: string) => canevifLink(href, window.location.origin)?.kind === 'other';

const trailingMarks = new Set('.,;:!?…\'’*)]');
export const maskedInvitationNotice = t('Une invitation Canevif est remplacée par « Tableau Canevif », sans son lien. Collez son adresse seule sur le tableau pour en faire une carte.');

/**
 * Lien collé que d’autres peuvent lire. Une adresse de ce Canevif, même en `http`, n’est gardée que si elle désigne un tableau ;
 * une adresse d’un autre site qui en cache une (redirection d’une messagerie) est refusée.
 */
export function sharedLink(href: string, origin: string) {
  if (!origin || origin === 'null') return href;
  const url = new URL(href);
  const hostname = new URL(origin).hostname;
  if (url.hostname.replace(/\.$/u, '') === hostname) {
    const own = new URL(url.pathname + url.search + url.hash, origin).href;
    return canevifLink(own, origin)?.kind === 'board' || url.pathname === '/' && !url.search && !url.hash ? own : undefined;
  }
  let hidden = href;
  for (let turn = 0; turn < 4; turn += 1) {
    if (hidden.toLowerCase().includes(hostname)) return;
    try {
      const next = decodeURIComponent(hidden);
      if (next === hidden) break;
      hidden = next;
    } catch { break; }
  }
  return href;
}

/**
 * Remplace par « Tableau Canevif » toute adresse de ce site qui peut porter un jeton, avec ou sans `https://`.
 * Le texte d’un objet part aux lecteurs, aux visiteurs, à la recherche et aux exports.
 */
export function withoutSecretLinks(text: string, origin: string) {
  if (!origin || origin === 'null') return text;
  const site = new URL(origin).host.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  // hors traduction : motif de recherche
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}.@-])(?:https?://)?${site}(?=[/?#])[^\\s<>"«»“”]*`, 'giu'), found => {
    const address = found.slice(0, addressEnd(found, trailingMarks));
    const rest = address.replace(/^https?:\/\//iu, '').replace(/^[^/?#]*/u, '');
    if (!rest || rest === '/') return found;
    let secret = true;
    try { secret = canevifLink(new URL(rest, origin).href, origin)?.kind !== 'board'; } catch { /* Illisible : on la masque. */ }
    return secret ? canevifCardTitle + found.slice(address.length) : found;
  });
}

/** Une longue suite de lettres et de chiffres peut être un jeton : elle ne sert pas de titre. */
function opaque(name: string) {
  if (/[=&]|\S@\S+\.\S/u.test(name)) return true;
  const words = name.split(/[\s\-_.+~]+/u).filter(Boolean);
  if (words.some(word => word.length > 25 || /^\d{9,}$/u.test(word) || word.length >= 8 && /\p{L}/u.test(word) && /\d/u.test(word))) return true;
  const joined = words.join('');
  if (joined.length < 10) return false;
  // Majuscules, minuscules et chiffres qui alternent sans cesse. Une majuscule en tête de mot ne compte pas.
  const changes = Array.from(joined.matchAll(/(?<=\p{Ll})[\p{Lu}\d]|(?<=\d)\p{L}|(?<=\p{Lu})\d/gu)).length;
  return changes / joined.length > 0.27;
}

/** Titre tiré du dernier morceau du chemin. Jamais des paramètres ni de ce qui suit `#`. */
function pageTitle(href: string) {
  const segment = new URL(href).pathname.split('/').filter(Boolean).at(-1)?.split(';')[0];
  if (!segment) return;
  let name: string;
  try { name = decodeURIComponent(segment); } catch { return; }
  // Les marques invisibles et de sens d’écriture feraient lire un autre titre.
  name = name.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/gu, '').normalize('NFC');
  if (/[/\\]|:\/\//u.test(name) || emptyNames.test(name) || opaque(name)) return;
  const title = name.replace(/[\s_+-]+/gu, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(title)) return;
  const letters = Array.from(new Intl.Segmenter(locale, { granularity: 'grapheme' }).segment(title), part => part.segment);
  const cut = letters.length > linkCardTitleLimit ? `${letters.slice(0, linkCardTitleLimit - 1).join('').trimEnd()}…` : title;
  return cut.charAt(0).toLocaleUpperCase(locale) + cut.slice(1);
}

/** Texte d’une carte : son titre, puis le site. Sans titre lisible, le site seul. */
export function linkCardText(href: string, origin: string, title = canevifLink(href, origin) ? canevifCardTitle : pageTitle(href)) {
  const site = siteOf(href);
  return title ? `${title}\n${site}` : site;
}

/** Une carte se reconnaît à sa dernière ligne, égale au site de son lien. Rend le lien et le titre, vide s’il n’y en a pas. */
export function readLinkCard(object: Pick<BoardObject, 'type' | 'text' | 'linkUrl'> | undefined) {
  const href = object?.type === 'rect' ? normalizeObjectLink(object.linkUrl) : undefined;
  if (!href) return;
  const lines = (object?.text ?? '').split(/\r?\n/u);
  return lines.length <= 2 && lines.at(-1) === siteOf(href) ? { href, title: lines.length === 2 ? lines[0] : '' } : undefined;
}

/** Texte d’une carte dont le lien change : un titre écrit à la main reste, un titre tiré de l’ancienne adresse suit la nouvelle. */
export function relinkedCardText(card: { href: string; title: string }, href: string, origin: string) {
  const automatic = !card.title || canevifLink(card.href, origin) && canevifCardTitles.includes(card.title) || linkCardText(card.href, origin) === `${card.title}\n${siteOf(card.href)}`;
  return linkCardText(href, origin, automatic || canevifLink(href, origin) ? undefined : card.title);
}

/** Titre en gras, site en gris. */
export function linkCardFormat(text: string): BoardLabelTextFormat {
  const end = text.indexOf('\n');
  return { version: 1, label: { basis: text, runs: end < 1 ? [{ start: 0, end: text.length, bold: true }]
    : [{ start: 0, end, bold: true }, { start: end + 1, end: text.length, color: '#52606f' }] } };
}

/** Hauteur où tient ce texte, à la largeur et à la taille de départ d’une carte. */
export function cardHeight(text: string) {
  return 36 + lineHeight * text.split('\n').reduce((lines, line) => lines + Math.ceil(line.length / lineLength), 0);
}

function card(href: string, text: string): BoardObject {
  return { id: crypto.randomUUID(), type: 'rect', shape: 'rounded-rectangle', text, linkUrl: href, x: 0, y: 0, w: cardWidth, h: cardHeight(text),
    fill: '#ffffff', stroke: '#c3cedb', strokeWidth: 1, textColor: '#25313f', fontSize: 16, textAlign: 'left' };
}

export function linkCardAt(href: string, origin: string, center: Point): BoardObject {
  const object = card(href, linkCardText(href, origin));
  return { ...object, x: center.x - object.w / 2, y: center.y - object.h / 2 };
}

/** Plusieurs cartes en rangées régulières, de même hauteur, centrées sur un point ; dans une zone, elles y tiennent. */
export function linkCardRows(hrefs: readonly string[], origin: string, center: Point,
  area?: { id: string; left: number; top: number; right: number; bottom: number }) {
  const gap = 24;
  const cards = hrefs.map(href => card(href, linkCardText(href, origin)));
  const room = area ? Math.max(1, Math.floor((area.right - area.left + gap) / (cardWidth + gap))) : cards.length;
  const columns = Math.min(room, Math.ceil(Math.sqrt(cards.length)));
  const height = Math.max(...cards.map(({ h }) => h));
  const w = columns * (cardWidth + gap) - gap;
  const h = Math.ceil(cards.length / columns) * (height + gap) - gap;
  if (area && (w > area.right - area.left || h > area.bottom - area.top)) {
    throw new Error(t('La zone est trop petite pour ces cartes. Collez moins d’adresses à la fois.'));
  }
  const x = area ? Math.max(area.left, Math.min(area.right - w, center.x - w / 2)) : center.x - w / 2;
  const y = area ? Math.max(area.top, Math.min(area.bottom - h, center.y - h / 2)) : center.y - h / 2;
  const objects: BoardObject[] = cards.map((object, index) => ({ ...object, h: height, ...(area && { frameParentId: area.id }),
    x: x + index % columns * (cardWidth + gap), y: y + Math.floor(index / columns) * (height + gap) }));
  return { bounds: { x, y, w, h }, objects };
}

/** Texte collé en une ligne avec des adresses : celles-ci deviennent des liens, une invitation n’y montre jamais son jeton. */
export function linkedSentence(raw: string, origin: string): { text: string; format: BoardLabelTextFormat } | undefined {
  let text = '';
  const runs: { start: number; end: number; link: string }[] = [];
  for (const part of splitWebAddresses(raw)) {
    const start = text.length;
    text += withoutSecretLinks(part.text, origin);
    if (part.href) runs.push({ start, end: text.length, link: part.href });
  }
  if (!runs.length || new Set(runs.map(({ link }) => link)).size > 32 || runs.length > 128) return;
  return { text, format: { version: 1, label: { basis: text, runs } } };
}
