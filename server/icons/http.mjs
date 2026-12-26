import { iconPaths } from './library.mjs';

const list = /^[a-z\d-]{1,60}(?:,[a-z\d-]{1,60}){0,63}$/u;

/**
 * Tracés des icônes demandées, pour dessiner nettement celles d’un tableau sans charger la bibliothèque.
 * Ce sont des dessins publiés avec l’application : la réponse ne dépend ni du compte ni du tableau.
 * `undefined` pour une demande mal formée.
 */
export function iconPathsAnswer({ searchParams }) {
  const ids = searchParams.getAll('ids');
  if (searchParams.size !== 1 || ids.length !== 1 || !list.test(ids[0])) return;
  const asked = [...new Set(ids[0].split(','))];
  const known = asked.filter(id => iconPaths.has(id));
  return {
    body: JSON.stringify({ paths: Object.fromEntries(known.map(id => [id, iconPaths.get(id)])) }),
    // Un identifiant publié garde son tracé pour toujours. Une icône inconnue peut arriver avec la version suivante.
    cache: known.length === asked.length ? 'public, max-age=31536000, immutable' : 'no-store',
  };
}
