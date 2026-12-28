/** Les gestes au hasard des pages de together-storm.spec.mjs, puis la lecture de ce qui en reste. */
import { expect } from '@playwright/test';

const canvasOf = page => page.getByTestId('board-canvas');
const live = page => page.locator('#connection-status').filter({ hasText: 'En direct' });

export async function enter(person, board, again = false, tries = 2) {
  const { page } = person;
  if (person.visitor) {
    for (let left = 8; ; left--) try { if (again) await page.reload({ timeout: 60_000 }); else await page.goto(person.address, { timeout: 60_000 }); break; } catch (error) { if (!left) throw error; await page.waitForTimeout(1500); }
    const door = page.getByRole('button', { name: 'Entrer en visiteur', exact: true });
    await expect(door.or(canvasOf(page))).toBeVisible({ timeout: 60_000 });
    if (await door.isVisible()) {
      await page.getByLabel('Votre nom (facultatif)').fill(person.name).catch(() => {});
      await door.click();
    }
  } else {
    // Le serveur peut manquer à cet instant : une personne recharge.
    for (let left = 8; ; left--) try { await page.goto(`/?board=${board}`, { timeout: 60_000 }); break; } catch (error) { if (!left) throw error; await page.waitForTimeout(1500); }
  }
  // Une ouverture qui n’aboutit pas propose de réessayer : la personne le fait.
  const retry = page.getByRole('button', { name: 'Réessayer', exact: true });
  for (const limit = Date.now() + 30_000; !await canvasOf(page).isVisible() && Date.now() < limit; await page.waitForTimeout(500)) if (await retry.isVisible()) await retry.click().catch(() => {});
  // Page restée blanche, son programme n’ayant pas pu venir : la personne recharge.
  if (tries > 0 && !await canvasOf(page).isVisible() && await page.evaluate(() => !document.querySelector('#root')?.childElementCount || Boolean(document.querySelector('#root .tarde'))).catch(() => true)) { person.blank = (person.blank ?? 0) + 1; return enter(person, board, true, tries - 1); }
  await expect(canvasOf(page)).toBeVisible();
  await expect(live(page)).toBeAttached({ timeout: 60_000 });
  await page.evaluate(() => window.storm.watch());
}

/** Une page qui ne répond plus est un défaut à dire, pas une attente sans fin. */
export const within = (work, limit, what) => {
  let timer;
  return Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`sans réponse : ${what}`)), limit); })]).finally(() => clearTimeout(timer));
};

const watchFrames = `(() => {
  // Chaque état montré par objet, image par image.
  const last = new Map(); const seen = window.storm.scene = [];
  const tick = () => {
    const objects = window.storm.objects();
    if (objects) {
      const now = new Set();
      for (const { id, x, y, text, fill } of objects) { now.add(id); const state = JSON.stringify([x, y, text, fill]); if (last.get(id) !== state) { last.set(id, state); seen.push([Date.now(), id, state]); } }
      for (const id of last.keys()) if (!now.has(id)) { last.delete(id); seen.push([Date.now(), id, null]); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})()`;

export async function storm({ people, server, board, seed, turns, accidents, random, pause }) {
  const start = Date.now();
  if (process.env.STORM_TELL) setInterval(() => console.log(Math.round((Date.now() - start) / 1000), JSON.stringify(journal.slice(-3))), 10_000).unref();
  const journal = [], frames = {}, logs = {}, said = {};
  const note = (who, kind, more) => journal.push({ at: Date.now() - start, who, kind, ...more });
  let marks = 0;
  for (const person of people) {
    const sent = frames[person.name] = [], heard = person.heard = [];
    logs[person.name] = { scene: [], painted: [] };
    said[person.name] = [];
    person.view = { x: 0, y: 0, zoom: 1 };
    person.page.on('websocket', socket => {
      if (!/\/live(?:\?|$)/u.test(socket.url())) return;
      sent.push([Date.now() - start, 'open']);
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'view') person.view = message.view;
        else if (message.type === 'visitor-view') person.view = { x: message.x, y: message.y, zoom: message.zoom };
        else if (!['cursor', 'motion', 'typing', 'laser', 'object-motion'].includes(message.type)) sent.push([Date.now() - start, '>', message]);
      });
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (/§|"text"/u.test(payload)) heard.push([Date.now() - start, String(payload)]);
        if (/motion|^(?:op|ops|error|snapshot)/u.test(message.type)) sent.push([Date.now() - start, '<', message.type === 'snapshot' ? { type: 'snapshot', revision: message.revision } : message]);
      });
      socket.on('close', () => sent.push([Date.now() - start, 'close']));
    });
    person.page.on('request', request => { if (person.visitor && request.method() === 'POST') sent.push([Date.now() - start, 'post', request.url().replace(server.origin, ''), request.postDataJSON?.()]); });
    person.page.on('response', async response => { if (person.visitor && response.request().method() === 'POST') sent.push([Date.now() - start, 'answer', response.status(), await response.text().then(text => text.slice(0, 600), () => '?')]); });
    person.page.on('requestfailed', request => { const { pathname } = new URL(request.url()); if (!pathname.startsWith('/api/')) note(person.name, 'missing', { text: `${pathname} ${request.failure()?.errorText}` }); });
    person.page.on('response', async response => {
      if (!/\/api\/(?:boards|visitors)\//u.test(response.url())) return;
      const at = Date.now() - start, text = await response.text().catch(() => '');
      if (text.includes('§')) heard.push([at, text]);
    });
    person.page.on('pageerror', error => note(person.name, 'pageerror', { text: String(error.stack ?? error).slice(0, 600) }));
    person.page.on('dialog', dialog => { note(person.name, 'dialog', { text: dialog.message() }); void dialog.accept().catch(() => {}); });
    await person.context.addInitScript(watchFrames);
  }
  await Promise.all(people.map(person => enter(person, board)));

  /** Ce que la page a relevé disparaît avec elle : à prendre avant chaque rechargement. */
  async function collect(person) {
    const seen = await within(person.page.evaluate(() => ({ scene: window.storm.scene, said: window.storm.said, painted: window.storm.log, keys: window.storm.keys, start: performance.timeOrigin })), 10_000, 'relevé')
      .catch(error => note(person.name, 'mute', { text: String(error).slice(0, 200) }));
    if (!seen) return;
    logs[person.name].scene.push(seen.scene.map(([at, ...rest]) => [at - start, ...rest]));
    logs[person.name].painted.push(seen.painted.map(([at, ...rest]) => [Math.round(at + seen.start - start), ...rest]));
    (logs[person.name].keys ??= []).push(...seen.keys.map(([at, ...rest]) => [at - start, ...rest]));
    said[person.name].push(...seen.said.map(([at, text]) => [at - start, text]));
  }

  async function act(person, dice) {
    const { page, name } = person;
    const retry = page.getByRole('button', { name: 'Réessayer', exact: true });
    if (!await canvasOf(page).isVisible() && await retry.isVisible()) { await retry.click(); return note(name, 'retried'); }
    // Page qui n’a pas pu s’ouvrir : après un moment, la personne la recharge, autant de fois qu’il le faut.
    if (await page.locator('#root .tarde').isVisible()) {
      note(name, 'late');
      return void await enter(person, board, true).then(() => note(name, 'reopened'), () => note(name, 'still-late'));
    }
    const box = await canvasOf(page).boundingBox();
    if (!box) return note(name, 'nothing', { why: 'pas de tableau' });
    const at = (x, y) => [box.x + box.width / 2 + (x - person.view.x) * person.view.zoom, box.y + box.height / 2 + (y - person.view.y) * person.view.zoom];
    const inside = ([x, y]) => x > box.x + 110 && x < box.x + box.width - 60 && y > box.y + 110 && y < box.y + box.height - 110;
    const all = await page.evaluate(() => window.storm.objects() ?? []);
    const middle = object => [object.x + object.w / 2, object.y + object.h * 0.8];
    const covers = (object, [x, y]) => x > object.x - 10 && x < object.x + object.w + 10 && y > object.y - 10 && y < object.y + object.h + 10;
    const reachable = all.filter((object, index) => object.type === 'sticky' && inside(at(...middle(object))) && !all.slice(index + 1).some(above => covers(above, middle(object))));
    const target = reachable.length ? dice.pick(process.env.STORM_FOCUS === 'undo' ? reachable.slice(0, 2) : reachable) : undefined;
    /** Le journal date un geste de sa fin ; sa manche est celle qui durait à son début. */
    const began = Date.now() - start;
    const hidden = await page.evaluate(() => window.storm.privately());
    // STORM_FOCUS=undo : annuler et rétablir sans cesse, chacun sur les objets de l’autre.
    const kind = dice.weigh(process.env.STORM_FOCUS === 'undo' ? { write: 24, move: 20, colour: 10, erase: 5, several: 5, undo: 24, redo: 16 } : { write: 34, move: 22, create: 16, erase: 6, undo: 9, redo: 3, look: 5, colour: 5, double: 5, several: 4, arrow: 4 });
    const mark = () => `${name[0].toLowerCase()}${++marks}`;
    /** Le champ est ouvert et reçoit les touches ; un champ laissé ouvert ailleurs ne compte pas. */
    const opened = () => page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA' && document.activeElement.dataset.testid !== 'canvas-typing-field' && !document.activeElement.readOnly, undefined, { timeout: 2500 }).then(() => true, () => false);
    const type = async () => {
      if (!await opened()) return undefined;
      const text = mark();
      await page.keyboard.press('Control+End');
      await page.keyboard.type(` ${text}`, { delay: dice.pick([0, 20, 90]) });
      if (dice.next() < 0.3) await pause(dice.between(100, 2500));
      if (dice.next() < 0.7) await page.keyboard.press('Escape'); else await page.mouse.click(...at(-470, 330));
      return text;
    };
    await page.keyboard.press('Escape').catch(() => {});
    if (kind === 'create') {
      const place = [dice.between(-430, 430), dice.between(-210, 210)];
      if (all.some(object => covers(object, place)) || !inside(at(...place))) return note(name, 'nothing', { why: 'place prise' });
      await page.mouse.dblclick(...at(...place));
      if (!await opened()) return note(name, 'create', { place, refused: true });
      const text = `§${mark()}`;
      await page.keyboard.type(text, { delay: dice.pick([0, 20]) });
      await page.keyboard.press('Escape');
      return note(name, 'create', { mark: text.slice(1), place, hidden, began });
    }
    if (kind === 'undo' || kind === 'redo') {
      await canvasOf(page).focus();
      await page.keyboard.press(kind === 'undo' ? 'Control+z' : 'Control+Shift+z');
      return note(name, kind);
    }
    if (!target) return note(name, 'nothing', { why: 'aucun objet' });
    const point = at(...middle(target));
    if (kind === 'write') {
      await page.mouse.dblclick(...point);
      const text = await type();
      return note(name, 'write', { mark: text, id: target.id, over: target.text, hidden, began });
    }
    if (kind === 'move') {
      const [dx, dy] = [dice.between(-200, 200), dice.between(-130, 130)];
      const end = at(middle(target)[0] + dx, middle(target)[1] + dy);
      if (!inside(end)) return note(name, 'nothing', { why: 'hors de la vue' });
      await page.mouse.move(...point);
      await page.mouse.down();
      await page.mouse.move(...end, { steps: dice.pick([2, 6, 15]) });
      if (dice.next() < 0.3) await pause(dice.between(50, 1500));
      await page.mouse.up();
      return note(name, 'move', { id: target.id, text: target.text, from: [target.x, target.y], by: [dx, dy] });
    }
    if (kind === 'arrow') {
      const other = dice.pick(reachable);
      if (other.id === target.id) return note(name, 'nothing', { why: 'un seul objet' });
      // Un bouton d’un volet peut avoir reçu l’Échap d’avant : la note encore choisie prendrait la lettre dans son texte.
      await canvasOf(page).press('Escape');
      await canvasOf(page).press('l');
      await page.mouse.move(...point);
      await page.mouse.down();
      await page.mouse.move(...at(...middle(other)), { steps: 5 });
      if (dice.next() < 0.3) await pause(dice.between(50, 1500));
      await page.mouse.up();
      await page.keyboard.press('Escape');
      return note(name, 'arrow', { from: target.id, to: other.id });
    }
    if (kind === 'several') {
      // Deux objets ensemble : un lot, accepté ou refusé d’un bloc.
      const other = dice.pick(reachable);
      if (other.id === target.id) return note(name, 'nothing', { why: 'un seul objet' });
      const [dx, dy] = [dice.between(-60, 60), dice.between(-60, 60)];
      await page.mouse.click(...at(...middle(other)));
      await page.keyboard.down('Shift');
      await page.mouse.click(...point);
      await page.keyboard.up('Shift');
      await page.mouse.move(...point);
      await page.mouse.down();
      await page.mouse.move(point[0] + dx, point[1] + dy, { steps: 4 });
      if (dice.next() < 0.3) await pause(dice.between(50, 1500));
      await page.mouse.up();
      await page.keyboard.press('Escape');
      return note(name, 'several', { ids: [target.id, other.id], by: [dx, dy] });
    }
    await page.mouse.click(...point);
    if (kind === 'double') {
      await canvasOf(page).focus();
      await page.keyboard.press('ControlOrMeta+d');
      return note(name, 'double', { id: target.id, text: target.text });
    }
    if (kind === 'erase') {
      await canvasOf(page).focus();
      await page.keyboard.press('Delete');
      return note(name, 'erase', { id: target.id, text: target.text });
    }
    if (kind === 'colour') {
      const control = page.getByRole('button', { name: 'Couleur du post-it', exact: true });
      if (!await control.isVisible()) return note(name, 'colour', { refused: true });
      await control.click({ timeout: 1500 }).catch(() => {});
      const colour = dice.pick(['Menthe', 'Rose', 'Bleu']);
      const choice = page.getByRole('button', { name: new RegExp(`Appliquer la couleur ${colour}`, 'u') }).first();
      const done = await choice.click({ timeout: 1500 }).then(() => true, () => false);
      return note(name, 'colour', { id: target.id, colour, done });
    }
    return note(name, 'look', { id: target.id });
  }

  const weathers = {
    calm: () => () => 0,
    slow: dice => { const base = dice.between(100, 900); return () => base * (0.7 + Math.random() * 0.6); },
    rough: () => () => Math.random() < 0.08 ? Math.random() * 5000 : Math.random() * 400,
  };
  let ended = false;
  const storms = people.map(async (person, index) => {
    const dice = random(seed * 1000 + index);
    for (let turn = 0; turn < turns; turn++) {
      if (dice.next() < 0.2) { const weather = dice.pick(Object.keys(weathers)); person.line.delay = weathers[weather](dice); note(person.name, 'weather', { weather }); }
      const accident = accidents ? dice.weigh({ none: 90, cut: 3, offline: 3, reload: 2, asleep: 2 }) : 'none';
      if (accident === 'cut') { note(person.name, 'cut'); person.line.home = dice.between(0, server.pods.length - 1); person.line.cut(); }
      if (accident === 'offline') {
        const length = dice.between(300, 6000);
        note(person.name, 'offline', { length });
        await person.context.setOffline(true); person.line.down = true; person.line.cut();
        setTimeout(() => { person.line.down = false; void person.context.setOffline(false).catch(() => {}); }, length);
      }
      if (accident === 'reload') {
        // Lu avant de demander : une réponse arrivée entre la demande et le départ laisserait un texte que la page aurait signalé.
        await collect(person);
        // La page prévient qu’une modification attend encore : la personne reste, puis réessaiera.
        const warned = await within(person.page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true }))), 10_000, 'départ').catch(() => false);
        note(person.name, warned ? 'stayed' : 'reload');
        if (warned) continue;
        person.line.down = false;
        await person.context.setOffline(false);
        await enter(person, board, true).catch(error => note(person.name, 'closed', { text: String(error).slice(0, 300) }));
      }
      if (accident === 'asleep') {
        note(person.name, 'asleep');
        const session = await person.context.newCDPSession(person.page);
        await session.send('Page.setWebLifecycleState', { state: 'frozen' });
        await pause(dice.between(1000, 9000));
        await session.send('Page.setWebLifecycleState', { state: 'active' });
        await session.detach();
      }
      await within(act(person, dice), 45_000, 'geste').catch(error => note(person.name, 'failed', { text: String(error).split('\n')[0].slice(0, 300) }));
      await pause(dice.pick([0, 50, 300, 900, 2000]));
    }
  });
  const houses = (async () => {
    const dice = random(seed * 1000 + 999);
    if (!accidents) return;
    for (;;) {
      for (let wait = dice.between(6, 25) * 10; wait > 0 && !ended; wait--) await pause(100);
      if (ended) return;
      const index = dice.between(0, server.pods.length - 1);
      const accident = dice.weigh({ freeze: 5, kill: 3, leave: 3 });
      const length = dice.pick([400, 1500, 3500, 7000, 12_000]);
      note('serveur', accident, { index, length: accident === 'freeze' ? length : undefined });
      if (accident === 'freeze') { server.freeze(index); await pause(length); server.thaw(index); }
      else { await server.stop(index, accident === 'kill' ? 'SIGKILL' : 'SIGTERM'); await pause(dice.pick([0, 1000, 5000])); await server.start(index); }
      note('serveur', 'back', { index });
    }
  })();
  /** La personne propriétaire anime : manche privée, vote, droit retiré puis rendu. Ses demandes passent par son réseau, comme sa page. */
  const lead = (async () => {
    if (!accidents) return;
    const [owner] = people, dice = random(seed * 1000 + 998), path = `/api/boards/${board}`;
    const call = (address, data, method = 'post') => owner.page.request[method](address, { headers: { 'X-Canevif-Account': owner.id, Origin: server.origin }, data, timeout: 20_000 });
    const until = async work => { for (let left = 40; left; left--) { const answer = await work().catch(() => undefined); if (answer && (answer.ok() || [404, 409].includes(answer.status()))) return answer; await pause(1000); } throw new Error('animation sans réponse'); };
    const calm = async (low, high) => { for (let wait = dice.between(low, high) * 10; wait > 0 && !ended; wait--) await pause(100); };
    try {
      while (!ended) {
        await calm(3, 9);
        if (ended) return;
        const kind = dice.weigh({ private: 4, vote: 3, role: 3 });
        if (kind === 'private') {
          const answer = await call(`${path}/private-workshop`, { action: 'start', anonymous: false, allowOthersToClose: false }).catch(() => undefined);
          const round = answer?.ok() && (await answer.json()).round;
          note('animation', 'private-start', { id: round?.id });
          if (round) {
            await calm(5, 14);
            // Fin demandée : ce qui se montre après cet instant n’est plus privé.
            note('animation', 'private-stop', { id: round.id });
            await until(() => call(`${path}/private-workshop`, { action: 'close', roundId: round.id }));
          } else {
            // La réponse a pu se perdre après l’enregistrement.
            const state = await until(() => call(`${path}/private-workshop`, undefined, 'get'));
            const lost = (await state.json()).round;
            if (lost) { note('animation', 'private-stop', { id: lost.id }); await until(() => call(`${path}/private-workshop`, { action: 'close', roundId: lost.id })); }
          }
          note('animation', 'private-end');
        } else if (kind === 'vote') {
          const id = crypto.randomUUID();
          note('animation', 'vote-start', { id });
          await call(`${path}/voting`, { action: 'start', id, name: 'Choix', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null }).catch(() => {});
          await calm(3, 8);
          note('animation', 'vote-stop', { id });
          await until(() => call(`${path}/voting`, { action: 'close', id }));
        } else if (people[1] && !people[1].visitor) {
          note('animation', 'role-viewer');
          await until(() => call(`${path}/share`, { userId: people[1].id, role: 'viewer', expectedRole: 'editor' }, 'patch'));
          await calm(2, 6);
          await until(() => call(`${path}/share`, { userId: people[1].id, role: 'editor', expectedRole: 'viewer' }, 'patch'));
          note('animation', 'role-editor');
        }
      }
    } catch (error) { note('animation', 'failed', { text: String(error).slice(0, 200) }); }
  })();
  await Promise.all(storms);
  ended = true;
  await Promise.all([houses, lead]);
  note('fin', 'calm');
  for (const person of people) { person.line.delay = () => 0; person.line.down = false; await person.context.setOffline(false); }
  // Le réseau est revenu : une page restée fermée se rouvre, et rend ce qui y était écrit avant la coupure.
  for (const person of people) if (!await canvasOf(person.page).isVisible()) await enter(person, board, true).then(() => note(person.name, 'reopened'), error => note(person.name, 'closed', { text: String(error).slice(0, 300) }));
  const shown = {};
  const same = async () => {
    const saved = await savedScene(people[0], board);
    const different = [];
    for (const person of people) {
      const state = await within(person.page.evaluate(() => ({ objects: window.storm.objects(), status: window.storm.status() })), 10_000, 'état').catch(error => ({ error: String(error) }));
      shown[person.name] = state;
      const gap = difference(state.objects, saved);
      if (gap.length || !/En direct/u.test(state.status ?? '')) different.push(`${person.name} (${state.status}) : ${gap.slice(0, 6).join(' ; ')}`);
    }
    return different;
  };
  let different = ['jamais comparé'];
  // Deux lectures d’accord à une seconde d’écart : une écriture encore en route ne passe pas pour un écart, ni l’inverse.
  for (let agreed = 0, limit = Date.now() + 45_000; agreed < 2 && Date.now() < limit;) {
    different = await same().catch(error => [String(error).slice(0, 300)]);
    agreed = different.length ? 0 : agreed + 1;
    await pause(1000);
  }
  for (const person of people) {
    await collect(person);
    // Un texte rendu à son auteur n’est pas perdu : il est dans un champ de la page.
    person.kept = await person.page.evaluate(() => [...document.querySelectorAll('textarea:not([data-testid^="canvas-"]), [role="dialog"]')].map(node => node.value ?? node.textContent).join('\n')).catch(() => '');
  }
  return { journal, frames, logs, said, different, shown };
}

async function savedScene(person, board) {
  const response = await person.page.request.get(`/api/boards/${board}`, { timeout: 10_000 });
  return (await response.json()).objects;
}
const fields = ['type', 'x', 'y', 'w', 'h', 'text', 'fill', 'color', 'locked', 'parentId', 'groupId'];
function difference(shown, saved) {
  if (!shown || !saved) return ['illisible'];
  const gaps = [];
  const left = new Map(shown.map(object => [object.id, object]));
  for (const object of saved) {
    const other = left.get(object.id);
    left.delete(object.id);
    if (!other) gaps.push(`manque ${object.text}`);
    else for (const field of fields) if ((object[field] ?? null) !== (other[field] ?? null)) gaps.push(`${object.text} ${field} : ${JSON.stringify(other[field])} au lieu de ${JSON.stringify(object[field])}`);
  }
  for (const object of left.values()) gaps.push(`en trop ${object.text}`);
  return gaps;
}

const holds = (text, mark) => new RegExp(`(?:^|[\\s§"])${mark}(?:$|[\\s"\\\\])`, 'u').test(text);
const words = text => new Set(String(text ?? '').split(/\s+|(?=§)/u).filter(Boolean));

export function judge({ people, result, history, stored, initial }) {
  const problems = [], notes = [];
  for (const line of result.different) problems.push(`écran différent : ${line}`);
  for (const { who, kind, text, at } of result.journal) {
    if (kind === 'pageerror') problems.push(`erreur dans la page de ${who} : ${text}`);
    if (kind === 'failed' && /sans réponse/u.test(text)) problems.push(`page de ${who} sans réponse : ${text}`);
    // Fermée par un réseau encore mauvais, puis rouverte : la suite juge ce qu’elle a gardé.
    if (kind === 'closed' && !result.journal.some(later => later.who === who && later.kind === 'reopened' && later.at > at)) problems.push(`tableau pas rouvert par ${who} : ${text}`);
  }
  // Ce qu’une page a reçu comme enregistré l’est, au même rang.
  const byRevision = new Map(history.map(row => [row.revision, row]));
  let confirmed = 0;
  for (const [name, frames] of Object.entries(result.frames)) for (const [, way, message, more] of frames) {
    if (way === 'answer' && message === 200) {
      const { operationId, revision } = JSON.parse(/^\{"operationId":"[^"]+","revision":\d+/u.exec(more ?? '')?.[0].concat('}') ?? '{}');
      if (operationId && byRevision.get(revision)?.operation_id !== operationId && !JSON.stringify(byRevision.get(revision)?.payload ?? '').includes(operationId)) problems.push(`${name} a reçu la réponse de ${operationId} au rang ${revision}, absente de la base`);
    }
    if (way !== '<') continue;
    for (const { op, revision } of message.type === 'ops' ? message.operations : message.type === 'op' ? [message] : []) {
      confirmed++;
      if (byRevision.get(revision)?.operation_id !== op.id) problems.push(`${name} a reçu l’opération ${op.id} au rang ${revision}, absente de la base`);
    }
  }
  // L’histoire de chaque texte.
  const texts = new Map(initial.map(object => [object.id, object.text])), places = new Map(initial.map(object => [object.id, [[object.x, object.y]]]));
  const removed = new Map(), written = new Set();
  const names = new Map(people.filter(({ id }) => id).map(({ id, name }) => [id, name]));
  const authorOf = mark => people.find(({ name }) => name[0].toLowerCase() === mark.replace('§', '')[0])?.name;
  for (const { payload, user_id: user, revision } of history) {
    const op = typeof payload === 'string' ? JSON.parse(payload) : payload;
    const id = op.objectId ?? op.object?.id;
    const before = words(texts.get(id));
    let after = before;
    if (op.kind === 'create') { after = words(op.object.text); texts.set(id, op.object.text); places.set(id, [...places.get(id) ?? [], [op.object.x, op.object.y]]); }
    if (op.kind === 'update' && op.patch?.text !== undefined) { after = words(op.patch.text); texts.set(id, op.patch.text); }
    if (op.kind === 'update' && (op.patch?.x !== undefined || op.patch?.y !== undefined)) { const last = places.get(id)?.at(-1) ?? []; places.set(id, [...places.get(id) ?? [], [op.patch.x ?? last[0], op.patch.y ?? last[1]]]); }
    if (op.kind === 'delete') { removed.set(id, revision); places.set(id, [...places.get(id) ?? [], null]); continue; }
    if (op.kind === 'create') removed.delete(id);
    for (const mark of after) written.add(mark);
    if (op.kind === 'update') for (const mark of before) if (!after.has(mark) && !mark.startsWith('§n')) {
      const by = names.get(user) ?? 'visiteur';
      const author = authorOf(mark);
      if (by !== author && !(by === 'visiteur' && people.find(({ name }) => name === author)?.visitor)) problems.push(`« ${mark} » de ${author} effacé par ${by} au rang ${revision} : ${[...before].join(' ')} → ${[...after].join(' ')}`);
    }
  }
  const finals = stored.map(({ id, payload }) => ({ id, ...(typeof payload === 'string' ? JSON.parse(payload) : payload) }));
  const counted = new Map();
  for (const { text } of finals) for (const mark of String(text ?? '').split(/\s+|(?=§)/u).filter(Boolean)) counted.set(mark, (counted.get(mark) ?? 0) + 1);
  // Écrire sur une note commune pendant une manche en pose une copie privée à côté, montrée à la fin.
  const copied = new Set(result.journal.filter(({ who, at, hidden, over }) => over && (hidden || result.said[who].some(([time, text]) => time > at && /post-it privé, à côté/u.test(text)))).flatMap(({ over }) => [...words(over)]));
  // Une copie demandée double ses mots, y compris ceux arrivés entre-temps.
  const doubled = new Set(result.journal.filter(({ kind }) => kind === 'double').flatMap(({ text }) => [...words(text)]));
  for (const { text } of finals) if ([...words(text)].some(mark => doubled.has(mark))) for (const mark of words(text)) copied.add(mark);
  for (const [mark, count] of counted) if (count > 1 && !copied.has(mark)) problems.push(`« ${mark} » est ${count} fois sur le tableau`);
  // Chaque texte validé arrive en base, ou revient à la personne qui l’a tapé.
  let kept = 0;
  for (const { who, kind, mark, at } of result.journal) {
    if (!mark || kind !== 'write' && kind !== 'create') continue;
    const full = kind === 'create' ? `§${mark}` : mark;
    if (written.has(full)) { kept++; continue; }
    const person = people.find(({ name }) => name === who);
    // Un champ de la page qui rend un texte, et non une annonce de l’objet choisi, qui montre aussi ce qui n’est pas encore enregistré.
    const told = holds(person.kept, mark) || result.said[who].some(([, text]) => text.startsWith('RENDU') && holds(text, mark));
    // La fenêtre qui rend un texte s’est ouverte entre deux lettres : le début y est.
    if (!told && result.said[who].some(([time, text]) => time > at - 4000 && time < at + 500 && text.startsWith('RENDU') && text.endsWith(mark.slice(0, -1)))) { notes.push(`« ${full} » de ${who} coupé par la fenêtre des textes rendus`); continue; }
    // Son auteur a ensuite supprimé la note.
    if (!told && result.journal.some(other => other.who === who && other.kind === 'erase' && other.at > at && holds(other.text ?? '', mark))) { notes.push(`« ${full} » de ${who} supprimé avec sa note`); continue; }
    // La barre du mode privé garde ces textes, à copier ; elle n’en montre que le nombre.
    if (!told && result.said[who].some(([time, text]) => time > at && /Texte non confirmé/u.test(text))) { notes.push(`« ${full} » de ${who} sans doute dans la barre du mode privé`); continue; }
    // Écrit pendant que la manche commençait : la copie privée s’annule avec le geste.
    if (!told && result.said[who].some(([time, text]) => time > at && time < at + 40_000 && /la suite de votre texte est dans un post-it privé/u.test(text))) { notes.push(`« ${full} » de ${who} passé dans un post-it privé`); continue; }
    // Contribution suspendue pendant la frappe : le champ refuse les lettres, et la page le dit.
    if (!told && person.visitor && result.logs[who].keys?.some(([time, , , closed]) => closed && time > at - 1500 && time <= at)
      && result.said[who].some(([time, text]) => time > at - 5000 && time < at + 5000 && /reprend à la fin/u.test(text))) { notes.push(`« ${full} » de ${who} tapé dans un champ fermé, annoncé`); continue; }
    const undone = result.journal.some(other => other.who === who && other.kind === 'undo' && other.at >= at);
    const sent = result.frames[who].some(([, way, ...rest]) => ['>', 'post'].includes(way) && holds(JSON.stringify(rest), mark));
    const taken = result.frames[who].some(([, way, message]) => way === '>' && (message.op ? [message.op] : message.operations ?? []).some(op => op?.kind === 'update' && holds(op.expectedText ?? '', mark) && typeof op.patch?.text === 'string' && !holds(op.patch.text, mark)));
    if (!told && undone && (!sent || taken) && !person.visitor) { notes.push(`« ${full} » de ${who} annulé avant son envoi`); continue; }
    const later = result.said[who].filter(([time]) => time > at - 4000 && time < at + 20_000).map(([, text]) => text);
    (told ? notes : problems).push(`« ${full} » de ${who} (${kind}, ${at} ms) jamais enregistré${told ? ', rendu à son auteur' : ` ; la page a dit : ${JSON.stringify(later)}`}`);
  }
  // Écrit pendant la manche privée : rien n’en arrive chez une autre personne avant la demande de fin.
  let secrets = 0;
  for (const { who, mark, at, began, hidden, kind } of result.journal) {
    if (!mark || !hidden) continue;
    const stop = result.journal.find(other => other.kind === 'private-stop' && other.at > began)?.at;
    if (stop === undefined) continue;
    secrets++;
    // La fin est tombée pendant la frappe : ce banc ne sait pas quelles lettres l’ont précédée. late-private-writing.test.mjs juge ce cas.
    if (stop < at) notes.push(`« ${mark} » de ${who} écrit à cheval sur la fin de la manche (${began}, ${stop}, ${at} ms)`);
    for (const other of people) if (other.name !== who) {
      const leak = other.heard.find(([time, text]) => time < stop && holds(text, mark));
      if (leak) problems.push(`PRIVÉ : « ${mark} » de ${who} (${kind}, ${at} ms) reçu par ${other.name} à ${leak[0]} ms, avant la fin (${stop} ms)`);
    }
  }
  for (const { who, text } of result.journal.filter(({ who, kind }) => who === 'animation' && kind === 'failed')) problems.push(`${who} : ${text}`);
  // Un état quitté ne revient pas à l’écran, sauf si la base y est revenue.
  for (const [name, { scene }] of Object.entries(result.logs)) for (const part of scene) {
    const shown = new Map();
    for (const [at, id, state] of part) {
      const list = shown.get(id) ?? [];
      shown.set(id, list);
      list.push([at, state && JSON.stringify(JSON.parse(state).slice(0, 2))]);
    }
    for (const [id, list] of shown) {
      const steps = list.filter(([, place], index) => place !== list[index - 1]?.[1]);
      const saved = (places.get(id) ?? []).map(place => JSON.stringify(place));
      for (const place of new Set(steps.map(([, place]) => place))) {
        if (!place) continue;
        const shownTimes = steps.filter(([, other]) => other === place);
        const savedTimes = saved.filter((other, index) => other === place && saved[index - 1] !== place).length;
        if (shownTimes.length > Math.max(1, savedTimes)) notes.push(`RETOUR ${name} : ${texts.get(id)} à ${place} montré ${shownTimes.length} fois (${shownTimes.map(([at]) => at)}), en base ${savedTimes} ; suite ${steps.map(([at, other]) => `${at}:${other}`).join(' ')}`);
      }
    }
  }
  // Peint à une place, puis à 80 pixels de là, puis revenu : un retour en arrière, sauf annulation ou suppression juste avant.
  const undoing = result.journal.filter(({ kind }) => ['undo', 'redo', 'erase'].includes(kind)).map(({ at }) => at);
  for (const [name, { painted }] of Object.entries(result.logs)) for (const part of painted) {
    const trails = new Map();
    for (const [at, mark, x, y] of part) if (x !== undefined) trails.set(mark, [...trails.get(mark) ?? [], [at, x, y]]);
    for (const [mark, trail] of trails) trail.forEach(([at, x, y], index) => {
      const far = trail.slice(0, index).findLast(([, a, b]) => Math.abs(a - x) + Math.abs(b - y) > 80);
      const first = far && trail.slice(0, trail.indexOf(far)).findLast(([, a, b]) => Math.abs(a - x) + Math.abs(b - y) < 4);
      if (first && at - far[0] < 2500 && !undoing.some(time => time > at - 9000 && time < at + 200)) notes.push(`ÉCRAN ${name} : « ${mark} » ${first[0]} → ${far[0]} → ${at} (${x},${y}), (${far[1]},${far[2]})`);
    });
  }
  const messages = {};
  for (const [name, list] of Object.entries(result.said)) for (const [, text] of list) (messages[text] ??= new Set()).add(name);
  return { problems, notes, messages: Object.fromEntries(Object.entries(messages).map(([text, who]) => [text, [...who].join(', ')])),
    summary: `${result.journal.length} gestes, ${kept} textes gardés, ${history.length} écritures, ${confirmed} reçues, ${secrets} privés, ${problems.length} défauts, ${notes.length} remarques` };
}
