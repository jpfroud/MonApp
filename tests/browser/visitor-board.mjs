import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { temporaryDatabase } from '../product/support.mjs';
import { registerByApi } from './support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

export const visitorCertificates = process.env.MONAPP_OIDC_BROWSER_CERTS;

/**
 * Un tableau, son propriétaire et autant d’invités que voulu, sur l’origine HTTPS qu’exige un lien visiteur.
 * `hooks.intercept(request, response)` rend `true` quand le parcours répond lui-même à la place du serveur.
 */
export async function visitorBoard(browser, { objects = [], v13Styles = false, name = 'Atelier ouvert', viewport = { width: 1440, height: 900 }, startView = { x: 0, y: 0, zoom: 1 } } = {}) {
  const [key, cert, database] = await Promise.all([readFile(join(visitorCertificates, 'server.key')), readFile(join(visitorCertificates, 'server.pem')), temporaryDatabase()]);
  const contexts = [];
  const hooks = { intercept: undefined };
  let app;
  const tls = createServer({ key, cert }, (request, response) => {
    if (!hooks.intercept?.(request, response)) app.server.emit('request', request, response);
  });
  tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
  const listening = once(tls, 'listening');
  tls.listen(0, '127.0.0.1');
  await listening;
  const origin = `https://127.0.0.1:${tls.address().port}`;
  app = makeVisitorApp(origin, database.path, { v13Styles });

  async function open(options = {}) {
    const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport, ...options });
    contexts.push(context);
    return context.newPage();
  }
  async function close() {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app.close()]);
    await database.close();
  }

  const owner = await open();
  await registerByApi(owner, 'Lou Atelier');
  const { user } = await (await owner.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id, Origin: origin };
  const imported = await owner.request.post('/api/boards/import', { headers, data: { name, objects } });
  expect(imported.status()).toBe(201);
  const boardId = (await imported.json()).board.id;
  const boardPath = `/api/boards/${boardId}`;
  if (startView) expect((await owner.request.put(`${boardPath}/start-view`, { data: startView })).status()).toBe(200);
  /** Scène enregistrée, telle qu’un membre la relit. */
  const scene = async () => (await owner.request.get(boardPath)).json();
  async function link(options = {}) {
    const response = await owner.request.post(`${boardPath}/visitor-link`, { headers, data: { durationHours: 24, role: 'contribute', ...options } });
    expect(response.status()).toBe(201);
    const { token, link: { id } } = await response.json();
    return { id, address: `/visiteur#visiteur=${token}${options.role === 'read' ? '' : '&contribution=1'}` };
  }
  return { origin, hooks, owner, headers, boardId, boardPath, open, close, scene, link };
}

/** Entre sur le tableau comme le ferait une personne : l’adresse, puis le bouton. */
export async function enterVisit(page, address, { name } = {}) {
  await page.goto(address);
  if (name) await page.getByLabel('Votre nom (facultatif)').fill(name);
  await page.getByRole('button', { name: /^(Entrer en visiteur|Ouvrir en lecture seule)$/u }).click();
  await expect(page.getByTestId('board-canvas')).toBeVisible();
}

export const savedObject = (board, id) => async () => (await board.scene()).objects.find(object => object.id === id);
export const newId = () => randomUUID();
