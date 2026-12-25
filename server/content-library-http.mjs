import { contentLibraryBodyLimit } from './content-library.mjs';
import { RequestError } from './validation.mjs';

const route = /^\/api\/content-library(?:\/([^/]+))?$/u;
const notFound = () => new RequestError(404, 'not_found', 'Ressource introuvable.');

export const isContentLibraryPath = path => route.test(path);

/** Bibliothèque du compte connecté : liste, lecture, enregistrement, nouveau nom et retrait. */
export async function answerContentLibrary({ request, response, url, user, hash, principal, library, withinBudget, heavyReads, json, readJson, segment }) {
  const [, encoded] = route.exec(url.pathname) ?? [];
  const { method } = request;
  if (url.search) throw notFound();
  // Le compte attendu accompagne chaque appel : un onglet resté ouvert après un changement de compte n’écrit pas chez l’autre.
  if (principal.accountPins?.length !== 1 || principal.accountPins[0] !== user.id) {
    throw new RequestError(403, 'library_account_changed', 'Le compte actif a changé. Rouvrez la bibliothèque avec ce compte.');
  }
  if (encoded === undefined) {
    if (method !== 'GET') throw notFound();
    return json(response, 200, library.list(user.id, hash, principal));
  }
  const id = segment(encoded);
  if (method === 'GET') {
    await heavyReads.take(user.id);
    const { item, scene, highlights } = library.read(user.id, hash, id, principal);
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(`{"item":${JSON.stringify(item)},"scene":${scene}${highlights ? `,"textHighlights":${highlights}` : ''}}`);
    return;
  }
  if (method === 'PUT') {
    library.prepare(user.id, hash, id);
    const { item, created } = await withinBudget(user.id, request, contentLibraryBodyLimit, async () =>
      library.save(user.id, hash, id, await readJson(request, false, contentLibraryBodyLimit), principal));
    return json(response, created ? 201 : 200, { item });
  }
  if (method === 'PATCH') return json(response, 200, library.rename(user.id, hash, id, await readJson(request, false, 4096), principal));
  if (method === 'DELETE') return json(response, 200, library.remove(user.id, hash, id));
  throw notFound();
}
