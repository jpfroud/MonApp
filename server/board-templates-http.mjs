import { RequestError } from './validation.mjs';

const route = /^\/api\/templates(?:\/([^/]+)(?:\/(favorite|boards))?)?$/u;
const notFound = () => new RequestError(404, 'not_found', 'Ressource introuvable.');

export const isBoardTemplatesPath = path => route.test(path);

/** Modèles que le compte connecté peut lire, publier, modifier, retirer, garder en favori ou ouvrir en nouveau tableau. */
export async function answerBoardTemplates({ request, response, url, user, hash, principal, templates, breakoutActive, withinBudget, heavyReads, templateRate, creating, json, readJson, segment }) {
  const [, encoded, action] = route.exec(url.pathname) ?? [];
  const { method } = request;
  // Le contenu d’un modèle livré suit la langue de qui le pose. Une langue inconnue donne le français.
  const language = request.headers['x-canevif-language'];
  if (url.search) throw notFound();
  // Comme pour la bibliothèque : un onglet resté ouvert après un changement de compte n’écrit pas chez l’autre.
  if (principal.accountPins?.length !== 1 || principal.accountPins[0] !== user.id) {
    throw new RequestError(403, 'template_account_changed', 'Le compte actif a changé. Rouvrez les modèles avec ce compte.');
  }
  // La lecture d’une vignette a sa propre limite.
  if (method !== 'GET' || encoded === undefined) templateRate(user.id);
  // Relever ou recréer un tableau entier compte comme un envoi lourd, même pour une demande de quelques octets.
  const heavy = work => withinBudget(user.id, request, 4096, async charge => {
    charge(2 * 1024 * 1024);
    return work(await readJson(request, false, 4096));
  });
  if (encoded === undefined) {
    if (method === 'GET') return json(response, 200, templates.list(user.id, hash, principal, language));
    if (method !== 'POST') throw notFound();
    const { created, ...answer } = await heavy(input => templates.publish(user.id, hash, input, principal, breakoutActive));
    return json(response, created ? 201 : 200, answer);
  }
  const id = segment(encoded);
  if (action === 'favorite') {
    if (method !== 'PUT' && method !== 'DELETE') throw notFound();
    return json(response, 200, templates.favorite(user.id, hash, id, method === 'PUT', principal));
  }
  if (action === 'boards') {
    if (method !== 'POST') throw notFound();
    return json(response, 201, { board: await heavy(input => creating({ userId: user.id, sessionHash: hash }, { request, response },
      create => create('createFromTemplate', [hash, id, input, principal, request.headers.origin, language]))) });
  }
  if (method === 'GET') {
    // Les modèles livrés sont déjà en mémoire : parcourir toute la bibliothèque n’use pas la limite des lectures lourdes.
    if (!id.startsWith('canevif.')) await heavyReads.take(user.id);
    const { template, scene } = templates.read(user.id, hash, id, principal, language);
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(`{"template":${JSON.stringify(template)},"scene":${scene}}`);
    return;
  }
  if (method === 'PATCH') return json(response, 200, templates.update(user.id, hash, id, await readJson(request, false, 4096), principal));
  if (method === 'DELETE') return json(response, 200, templates.remove(user.id, hash, id, principal));
  throw notFound();
}
