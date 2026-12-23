import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { temporaryDatabase } from '../product/support.mjs';
import { registerByApi } from './support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

export const visitorCertificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
export const visitorNotesPath = '/api/visitors/notes';

/**
 * Un tableau, son propriétaire et autant d’invités que voulu, sur l’origine HTTPS qu’exige un lien visiteur.
 * `hooks.intercept(request, response)` rend `true` quand le parcours répond lui-même à la place du serveur ;
 * `hooks.refuseLive` coupe toute nouvelle liaison en direct d’un invité.
 */
export async function visitorBoard(browser, { objects = [], textFormats = [], gridAreas = [], v13Styles = false, name = 'Atelier ouvert', viewport = { width: 1440, height: 900 }, startView = { x: 0, y: 0, zoom: 1 } } = {}) {
  const [key, cert, database] = await Promise.all([readFile(join(visitorCertificates, 'server.key')), readFile(join(visitorCertificates, 'server.pem')), temporaryDatabase()]);
  const contexts = [];
  const members = [];
  const retired = [];
  const hooks = { intercept: undefined, refuseLive: false };
  /** Le serveur traite la prochaine commande d’un invité, mais sa réponse se coupe avant d’arriver. */
  function loseNextReply() {
    const lost = {};
    hooks.intercept = (request, response) => {
      if (request.method !== 'POST' || request.url !== visitorNotesPath) return false;
      hooks.intercept = undefined;
      response.end = body => {
        Object.assign(lost, { status: response.statusCode, data: JSON.parse(String(body)) });
        const { socket } = response;
        response.write('{', () => socket.end());
        return response;
      };
      return false;
    };
    return lost;
  }
  /** Le serveur enregistre la prochaine commande d’un invité, mais sa réponse attend `release()`. */
  function holdNextReply() {
    const held = { saved: false, release: () => {} };
    hooks.intercept = (request, response) => {
      if (request.method !== 'POST' || request.url !== visitorNotesPath) return false;
      hooks.intercept = undefined;
      const end = response.end.bind(response);
      response.end = (...body) => {
        held.saved = true;
        held.release = () => end(...body);
        return response;
      };
      return false;
    };
    return held;
  }
  /** Retient la prochaine commande d’un invité jusqu’à `release()`. */
  function holdNextWrite() {
    const held = { arrived: false, release: () => {} };
    hooks.intercept = (request, response) => {
      if (request.method !== 'POST' || request.url !== visitorNotesPath) return false;
      hooks.intercept = undefined;
      held.arrived = true;
      held.release = () => app.server.emit('request', request, response);
      return true;
    };
    return held;
  }
  /** Retient la prochaine lecture du tableau par un invité jusqu’à `release()`. */
  function holdNextRead() {
    const held = { arrived: false, release: () => {} };
    hooks.intercept = (request, response) => {
      if (request.method !== 'GET' || !request.url.startsWith('/api/visitors/board')) return false;
      hooks.intercept = undefined;
      held.arrived = true;
      held.release = () => app.server.emit('request', request, response);
      return true;
    };
    return held;
  }
  let app;
  const tls = createServer({ key, cert }, (request, response) => {
    if (!hooks.intercept?.(request, response)) app.server.emit('request', request, response);
  });
  /** Liaisons en direct des invités, dans l’ordre : couper l’une d’elles simule une panne de réseau. */
  const liveSockets = [];
  tls.on('upgrade', (request, socket, head) => {
    if (request.url.startsWith('/api/visitors/live')) {
      liveSockets.push(socket);
      if (hooks.refuseLive) return socket.destroy();
    }
    app.server.emit('upgrade', request, socket, head);
  });
  const listening = once(tls, 'listening');
  tls.listen(0, '127.0.0.1');
  await listening;
  const origin = `https://127.0.0.1:${tls.address().port}`;
  app = makeVisitorApp(origin, database.path, { v13Styles });
  /** Une autre version du serveur prend le relais sur les mêmes données, avec d’autres réglages. */
  function switchServer(options) {
    const previous = app;
    app = makeVisitorApp(origin, database.path, options);
    retired.push(previous.close());
  }

  async function open(options = {}) {
    const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport, ...options });
    contexts.push(context);
    return context.newPage();
  }
  async function close() {
    for (const socket of members) socket.terminate();
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app.close(), ...retired]);
    await database.close();
  }

  const owner = await open();
  await registerByApi(owner, 'Lou Atelier');
  const { user } = await (await owner.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id, Origin: origin };
  const imported = await owner.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 3, name,
    scene: { objects, textFormats, gridAreas } } });
  expect(imported.status(), await imported.text()).toBe(201);
  const boardId = (await imported.json()).board.id;
  const boardPath = `/api/boards/${boardId}`;
  if (startView) expect((await owner.request.put(`${boardPath}/start-view`, { data: startView })).status()).toBe(200);
  /** Commandes d’écriture envoyées par une page invitée, dans l’ordre. */
  function watchWrites(page) {
    const writes = [];
    page.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === visitorNotesPath) writes.push(request.postDataJSON());
    });
    return writes;
  }
  /** Scène enregistrée, telle qu’un membre la relit. */
  const scene = async () => (await owner.request.get(boardPath)).json();
  /** Mise en forme enregistrée d’un objet, liens compris : ni un invité ni la lecture simple d’un membre ne la donnent en entier. */
  function savedLabel(objectId) {
    const stored = new DatabaseSync(database.path, { readOnly: true });
    try {
      const row = stored.prepare(`SELECT format FROM board_rich_text WHERE board_id = ? AND object_id = ?
        ORDER BY created_revision DESC LIMIT 1`).get(boardId, objectId);
      return row?.format ? JSON.parse(row.format).label : null;
    } finally { stored.close(); }
  }
  async function link(options = {}) {
    const response = await owner.request.post(`${boardPath}/visitor-link`, { headers, data: { durationHours: 24, role: 'contribute', ...options } });
    expect(response.status()).toBe(201);
    const { token, link: { id } } = await response.json();
    return { id, address: `/visiteur#visiteur=${token}${options.role === 'read' ? '' : '&contribution=1'}` };
  }
  /** Une personne membre qui écrit au moment voulu, sans page à piloter : `write(objectId, patch)`, `erase`, `restore`. */
  async function member() {
    const cookie = (await owner.context().cookies(origin)).map(({ name, value }) => `${name}=${value}`).join('; ');
    const socket = new WebSocket(`${origin.replace('https', 'wss')}${boardPath}/live?account=${user.id}&richText=1&richTextLinks=1&richTextLists=1`, {
      headers: { Cookie: cookie, Origin: origin }, rejectUnauthorized: false });
    members.push(socket);
    const answers = new Map();
    const { draftScope } = await new Promise((resolve, reject) => {
      socket.on('error', reject);
      socket.on('message', raw => {
        const message = JSON.parse(raw.toString());
        if (message.type === 'snapshot') resolve(message);
        // L’auteur relit sa propre opération dans la diffusion, seule ou dans un lot.
        for (const { op } of message.type === 'ops' ? message.operations : [message]) answers.get(op?.id ?? message.opId)?.(message);
      });
    });
    const send = (operation, type = 'op') => new Promise((resolve, reject) => {
      const id = newId();
      answers.set(id, answer => answer.type === 'error' ? reject(new Error(answer.code)) : resolve(answer));
      socket.send(JSON.stringify({ type, draftScope, op: { id, ...operation } }));
    });
    const erase = objectId => send({ kind: 'delete', objectId });
    return { write: (objectId, patch, expected) => send({ kind: 'update', objectId, patch, ...expected }), create: object => send({ kind: 'create', object }), erase,
      /** Une mise en forme, liens compris : `from` et `to` sont les formats avant et après, sans changer le texte. */
      async format(objectId, from, to) {
        const { revision, objects } = await scene();
        const { text } = objects.find(({ id }) => id === objectId);
        return send({ kind: 'update', objectId, observedRevision: revision, expectedText: text, expectedTextFormat: from, patch: {}, textFormat: to }, 'op-rich-text');
      },
      /** Même identifiant, nouvel objet : ce que laisse une suppression annulée. */
      async replace(object) { await erase(object.id); await send({ kind: 'create', object }); } };
  }
  /** Une personne membre qui anime par sa liaison, sans page à piloter : présenter, pointer au laser, réagir. */
  async function animator() {
    const cookie = (await owner.context().cookies(origin)).map(({ name, value }) => `${name}=${value}`).join('; ');
    const socket = new WebSocket(`${origin.replace('https', 'wss')}${boardPath}/live?account=${user.id}&presentationVeil=1&presentationOutline=1&presentationOutlineParagraphs=1&presentationOutlineFrames=1&presentationPlan=1`, {
      headers: { Cookie: cookie, Origin: origin }, rejectUnauthorized: false });
    members.push(socket);
    const frames = [];
    socket.on('message', raw => frames.push(JSON.parse(raw.toString())));
    const last = type => frames.findLast(message => message.type === type);
    await expect.poll(() => Boolean(last('snapshot'))).toBe(true);
    const send = message => socket.send(JSON.stringify(message));
    const { draftScope } = last('snapshot');
    const presented = () => last('shared-presentation')?.presentation;
    return { send, frames, async present() {
      send({ type: 'shared-presentation-start', draftScope });
      await expect.poll(() => Boolean(presented())).toBe(true);
    }, async command(name, fields) {
      const { id, step } = presented();
      send({ type: `shared-presentation-${name}`, id, ...(name !== 'stop' && { step }), draftScope, ...fields });
      if (name !== 'stop') await expect.poll(() => presented()?.step > step || presented()?.veiled !== undefined).toBe(true);
    } };
  }
  const revoke = linkId => owner.request.delete(`${boardPath}/visitor-link/${linkId}`, { headers });
  return { origin, hooks, liveSockets, loseNextReply, holdNextReply, holdNextWrite, holdNextRead, switchServer, member, animator, owner, headers, boardId, boardPath, open, close, scene, savedLabel, link, revoke, watchWrites };
}

/** Un téléphone tactile : la page des invités y reprend les barres compactes des membres. */
export const phoneContext = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Entre sur le tableau comme le ferait une personne : l’adresse, puis le bouton. */
export async function enterVisit(page, address, { name } = {}) {
  await page.goto(address);
  if (name) await page.getByLabel('Votre nom (facultatif)').fill(name);
  await page.getByRole('button', { name: /^(Entrer en visiteur|Ouvrir en lecture seule)$/u }).click();
  await expect(page.getByTestId('board-canvas')).toBeVisible();
}

/** Gestes à la souris dans le repère du tableau, à la vue de départ des parcours : zoom 1, origine au centre. */
export async function canvasStage(page) {
  const canvas = page.getByTestId('board-canvas');
  const { x: left, y: top, width, height } = await canvas.boundingBox();
  const at = (x, y) => ({ x: left + width / 2 + x, y: top + height / 2 + y });
  async function grab(from, to) {
    const [start, end] = [at(...from), at(...to)];
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 3 });
    await page.mouse.move(end.x, end.y, { steps: 3 });
  }
  return { canvas, at, grab,
    click: (x, y, options) => page.mouse.click(at(x, y).x, at(x, y).y, options),
    dblclick: (x, y) => page.mouse.dblclick(at(x, y).x, at(x, y).y),
    async drag(from, to) { await grab(from, to); await page.mouse.up(); },
    /** Couleur réellement peinte à un point du tableau, ou 0 entre deux dessins. */
    painted: (x, y) => canvas.evaluate((element, point) => {
      const { width, height } = element.getBoundingClientRect();
      const [r, g, b, alpha] = element.getContext('2d').getImageData(Math.floor((width / 2 + point.x) * element.width / width),
        Math.floor((height / 2 + point.y) * element.height / height), 1, 1).data;
      return alpha && '#' + [r, g, b].map(channel => channel.toString(16).padStart(2, '0')).join('');
    }, { x, y }) };
}

/** Trait au doigt : Playwright n’a pas de glisser tactile, donc les mêmes événements partent vers le canevas, quel que soit le moteur. */
export async function fingerStroke(page, from, to, pointerType = 'touch') {
  await page.getByTestId('board-canvas').evaluate((surface, { from, to, pointerType }) => {
    const { left, top, width, height } = surface.getBoundingClientRect();
    const captures = new Set();
    const own = ['setPointerCapture', 'hasPointerCapture', 'releasePointerCapture'];
    surface.setPointerCapture = id => captures.add(id);
    surface.hasPointerCapture = id => captures.has(id);
    surface.releasePointerCapture = id => captures.delete(id);
    const steps = 6;
    for (let step = 0; step <= steps + 1; step++) {
      const progress = Math.min(step, steps) / steps;
      const type = step === 0 ? 'pointerdown' : step > steps ? 'pointerup' : 'pointermove';
      surface.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: pointerType === 'pen' ? 72 : 71, pointerType, isPrimary: true,
        button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, pressure: type === 'pointerup' ? 0 : 0.5,
        clientX: left + width / 2 + from[0] + (to[0] - from[0]) * progress, clientY: top + height / 2 + from[1] + (to[1] - from[1]) * progress }));
    }
    for (const name of own) delete surface[name];
  }, { from, to, pointerType });
}

/** Commande de la barre d’outils, la même que celle des membres. */
export const visitorTool = (page, name) => page.locator(`[data-tool="${name}"]`);

/** Le raccourci arme le post-it ; le clic ou le toucher suivant choisit sa place et ouvre la saisie. */
export async function placeVisitorNote(page, position, { touch = false } = {}) {
  const canvas = page.getByTestId('board-canvas');
  await canvas.press('n');
  await (touch ? canvas.tap({ position }) : canvas.click({ position }));
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
}

/** Au téléphone, deux touchers rapprochés posent un post-it et ouvrent la saisie. */
export async function tapVisitorNote(page, { x, y }) {
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
  // Sous Playwright, seul Chromium émet `dblclick` après deux touchers, comme le font tous les navigateurs d’un téléphone.
  if (page.context().browser().browserType().name() !== 'chromium') {
    await page.getByTestId('board-canvas').dispatchEvent('dblclick', { clientX: x, clientY: y, button: 0, detail: 2 });
  }
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
}

/** La visite se ferme depuis le menu de l’avatar. */
export async function leaveVisit(page) {
  await page.getByRole('button', { name: /^Votre visite : /u }).click();
  await page.getByRole('menuitem', { name: 'Fermer la visite', exact: true }).click();
}

export const savedObject = (board, id) => async () => (await board.scene()).objects.find(object => object.id === id);
export const newId = () => randomUUID();
