import { redirectWordLinks } from './table-extras.mjs';

/**
 * Liens internes d’une copie : l’adresse d’un endroit du tableau d’origine devient celle du même endroit de la copie.
 * Un lien vers un commentaire garde sa destination, car les commentaires ne sont pas copiés.
 */
export function boardCopyLinks(sourceId, copyId, origin) {
  function redirect(link) {
    let url;
    try { url = new URL(link); } catch { return link; }
    if (url.origin !== origin || url.pathname !== '/' || url.searchParams.size !== 1 || url.searchParams.get('board') !== sourceId
      || new URLSearchParams(url.hash.slice(1)).has('comment')) return link;
    url.searchParams.set('board', copyId);
    return url.href;
  }
  return function rewrite(value) {
    if (Array.isArray(value)) return value.map(rewrite);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, field]) =>
      [key, key === 'points' && Array.isArray(field) && value.type === 'table' ? redirectWordLinks(field, redirect) : (key === 'link' || key === 'linkUrl') && typeof field === 'string' ? redirect(field) : rewrite(field)]));
  };
}
