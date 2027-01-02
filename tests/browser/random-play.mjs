/**
 * Gestes au hasard sur un tableau, rejouables par leur graine : la même graine donne le même tableau et les mêmes gestes.
 * Les places, tailles, angles et zooms sont quelconques, jamais ronds : c’est ce qui manquait aux parcours écrits à la main.
 * Essai court : random-gestures.spec.mjs. Longue durée, à la main : scripts/agent/hasard.mjs.
 */
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

/** Tirages d’une graine. Chaque geste a les siens : en retirer un ne change pas les autres. */
export function dice(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = state + 0x6d2b79f5 >>> 0;
    let mixed = Math.imul(state ^ state >>> 15, 1 | state);
    mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed;
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
  };
  for (let turn = 0; turn < 4; turn++) next();
  const between = (low, high) => low + next() * (high - low);
  const pick = list => list[Math.floor(next() * list.length)];
  return { next, between, pick, chance: share => next() < share, whole: (low, high) => Math.floor(between(low, high + 1)),
    weighted: entries => {
      let left = next() * entries.reduce((sum, [weight]) => sum + weight, 0);
      return entries.find(([weight]) => (left -= weight) < 0)?.[1] ?? entries.at(-1)[1];
    },
    id: () => [8, 4, 4, 4, 12].map((length, at) => {
      const digits = Array.from({ length }, () => Math.floor(next() * 16).toString(16)).join('');
      return at === 2 ? `4${digits.slice(1)}` : at === 3 ? `a${digits.slice(1)}` : digits;
    }).join('-') };
}

const words = ['idée', 'été', 'Straße', 'مرحبا بالعالم', 'שלום עולם', 'عربي English مختلط', '👩‍👩‍👧‍👦', '🏳️‍🌈', '🇫🇷', '1️⃣', '日本語テキスト', 'ภาษาไทย', 'e\u0301\u0302\u0303', '«\u202f!\u202f»',
  'anticonstitutionnellement', 'https://exemple.test/chemin?x=1&y=2', 'a', '—', '\t', '100\u00a0%', '<b>&amp;</b>', '\u200b', '\u200f', '=1+1', '- point', '1. un'];
export function someText(roll) {
  return roll.weighted([[2, () => ''], [1, () => '   '], [1, () => '\n\n'], [6, () => Array.from({ length: roll.whole(1, 9) }, () => roll.pick(words)).join(roll.pick([' ', ' ', '\n']))],
    [1, () => 'M'.repeat(roll.whole(40, 400))], [1, () => Array.from({ length: roll.whole(100, 500) }, () => roll.pick(words)).join(' ')],
    [1, () => '👩‍👩‍👧‍👦'.repeat(roll.whole(2, 60))]])();
}

const paints = ['#ffdd57', '#ff8fab', '#9bf6c3', '#8ecbff', '#ffffff', '#111827', '#c9b6ff'];
const plainShapes = ['rectangle', 'rounded-rectangle', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star', 'parallelogram', 'trapezoid', 'pentagon', 'chevron', 'octagon', 'block-arrow',
  'bpmn-start', 'bpmn-timer', 'bpmn-user-task', 'bpmn-exclusive'];
const figures = ['cylinder', 'cloud', 'bubble-round-left', 'bubble-thought-right', 'documents', 'internal-storage', 'subprocess', 'manual-input', 'delay', 'or', 'collate', 'stored-data', 'direct-data',
  'brackets', 'braces', 'arrow-turn', 'arrow-return', 'ribbon', 'banner-wave', 'banner-notched'];

/** Une image PNG d’une seule couleur. */
export function plainPng(width, height, [red, green, blue]) {
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: width }, () => Buffer.from([red, green, blue]))]);
  const chunk = (kind, data) => {
    const body = Buffer.concat([Buffer.from(kind), data]);
    const size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

/** Un tableau de départ. `span` : demi-largeur où la plupart des objets se posent. */
export function randomScene(seed, count, { span = Math.max(500, Math.sqrt(count) * 160), extremes = true } = {}) {
  const roll = dice(seed);
  const objects = [];
  // Un seul objet perdu au loin fait dézoomer au plus petit : un tableau sur quatre seulement en a.
  const far = extremes && roll.chance(0.25) ? 0.03 : 0;
  const size = () => roll.weighted([[8, () => roll.between(40, 320)], [extremes ? 1 : 0, () => roll.between(0.3, 12)], [extremes ? 1 : 0, () => roll.between(1200, 7000)]])();
  const place = () => roll.chance(far) ? roll.pick([-1, 1]) * roll.between(1e5, 9e7) : roll.between(-span, span);
  const style = () => ({ ...(roll.chance(0.5) && { fill: roll.pick(paints) }), ...(roll.chance(0.2) && { opacity: roll.next() }), ...(roll.chance(0.2) && { stroke: roll.pick(paints), strokeWidth: roll.between(0, 32) }),
    ...(roll.chance(0.2) && { fontSize: roll.between(1, 140) }), ...(roll.chance(0.2) && { textAlign: roll.pick(['left', 'center', 'right']), fontWeight: roll.pick(['normal', 'bold']) }) });
  const line = type => {
    const [w, h] = [size(), size()];
    const [a, b] = roll.chance(0.5) ? [{ x: 0, y: 0 }, { x: w, y: h }] : [{ x: w, y: 0 }, { x: 0, y: h }];
    return { type, w, h, points: [a, b], stroke: roll.pick(paints), strokeWidth: roll.between(0.5, 14), lineRoute: roll.pick(['straight', 'elbow', 'curve']),
      ...(roll.chance(0.3) && { linePattern: roll.pick(['dashed', 'dotted']) }), ...(roll.chance(0.3) && { endTip: roll.pick(['triangle', 'open-triangle', 'circle', 'diamond', 'bar']) }), ...(roll.chance(0.4) && { text: someText(roll).slice(0, 400) }) };
  };
  const shapes = {
    sticky: () => { const side = size(); return { type: 'sticky', w: side, h: roll.chance(0.7) ? side : size(), text: someText(roll), ...style() }; },
    rect: () => ({ type: 'rect', w: size(), h: size(), text: someText(roll), shape: roll.pick(plainShapes), ...style() }),
    figure: () => ({ type: 'rect', w: size(), h: size(), text: someText(roll), figure: roll.pick(figures), ...style() }),
    ellipse: () => ({ type: 'ellipse', w: size(), h: size(), text: someText(roll), ...style() }),
    text: () => ({ type: 'text', w: size(), h: size(), text: someText(roll) || 'texte', textColor: roll.pick(paints) }),
    pen: () => {
      const [w, h] = [size(), size()];
      const points = Array.from({ length: roll.whole(2, 60) }, () => ({ x: roll.between(0, w), y: roll.between(0, h) }));
      points[0] = { x: 0, y: 0 };
      points[1] = { x: w, y: h };
      return { type: 'pen', w, h, points, stroke: roll.pick(paints), strokeWidth: roll.between(0.5, 24) };
    },
    line: () => line(roll.pick(['line', 'arrow'])),
    frame: () => ({ type: 'frame', w: roll.between(150, 1100), h: roll.between(150, 900), text: someText(roll).replace(/\s+/gu, ' ').slice(0, 100) }),
    card: () => ({ type: 'card', w: roll.between(160, 400), h: roll.between(90, 300), text: someText(roll), cardStatus: roll.pick(['todo', 'doing', 'done']) }),
    table: () => ({ type: 'table', w: roll.between(120, 900), h: roll.between(80, 600),
      text: JSON.stringify(Array.from({ length: roll.whole(1, 6) }, (_, row, columns = 3) => Array.from({ length: columns }, () => roll.chance(0.4) ? '' : roll.pick(words)))) }),
    code: () => ({ type: 'code', w: roll.between(120, 600), h: roll.between(60, 400), text: someText(roll) }),
  };
  const kinds = [[10, 'sticky'], [6, 'rect'], [3, 'figure'], [2, 'ellipse'], [4, 'text'], [3, 'pen'], [3, 'line'], [2, 'frame'], [1, 'card'], [2, 'table'], [1, 'code']];
  while (objects.length < count) {
    const kind = roll.weighted(kinds);
    const object = shapes[kind]();
    object.id = roll.id();
    object.x = place();
    object.y = place();
    if (roll.chance(0.15) && ['sticky', 'rect', 'ellipse', 'text'].includes(object.type)) Object.assign(object, { rotation: roll.between(-179, 179), ...(!object.figure && ['sticky', 'text', 'ellipse'].includes(object.type) || !object.figure && ['rectangle', 'rounded-rectangle'].includes(object.shape) ? { rotationActive: true } : { turned: true }) });
    if (roll.chance(0.05) && object.type !== 'frame') object.locked = true;
    objects.push(object);
    if (object.type === 'frame' && Math.abs(object.x) < 1e5) for (const inside of objects) {
      if (inside !== object && !['frame', 'connector'].includes(inside.type) && !inside.frameParentId && !inside.rotation && inside.x > object.x && inside.y > object.y && inside.x + inside.w < object.x + object.w && inside.y + inside.h < object.y + object.h) inside.frameParentId = object.id;
    }
    if (roll.chance(0.06)) {
      const alone = objects.filter(({ type, groupId, rotationActive }) => !groupId && !rotationActive && !['frame', 'connector', 'table'].includes(type)).slice(-3);
      const groupId = roll.id();
      if (alone.length > 1 && new Set(alone.map(({ frameParentId }) => frameParentId)).size === 1) for (const member of alone) member.groupId = groupId;
    }
    if (roll.chance(0.03) && objects.length + 6 < count) {
      const [x, y] = [roll.between(-span, span), roll.between(-span, span)];
      const branches = Array.from({ length: 5 }, () => ({ id: roll.id(), type: 'rect', x, y, w: roll.between(180, 260), h: roll.between(56, 110), text: roll.pick(['Idée', 'שלום', 'Suite 👩‍👩‍👧‍👦', '']), mindMapParentId: null }));
      for (const [at, node] of branches.entries()) if (at) Object.assign(node, { mindMapParentId: branches[at < 4 ? 0 : 1].id, x: x + (at < 4 ? 380 : 760) + roll.between(0, 9), y: y + at * 140 - 280 });
      objects.push(...branches);
    }
    const others = objects.filter(({ type, x, y }) => ['sticky', 'rect', 'ellipse', 'card'].includes(type) && Math.max(Math.abs(x), Math.abs(y)) < 1e5);
    if (others.length > 2 && roll.chance(0.12) && objects.length < count) {
      const [from, to] = [roll.pick(others), roll.pick(others)];
      const [start, end] = [from, to].map(({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 }));
      const [x, y] = [Math.min(start.x, end.x), Math.min(start.y, end.y)];
      if (from.id !== to.id) objects.push({ ...line('connector'), id: roll.id(), x, y, w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y),
        points: [{ x: start.x - x, y: start.y - y }, { x: end.x - x, y: end.y - y }], fromId: from.id, toId: to.id, lineAnchors: roll.pick(['center', 'outline']) });
    }
  }
  return objects;
}

/** Lit ce que la page a en mémoire et l’état de sa liaison, sans rien ajouter au produit : les propriétés du canevas, par React. */
const readPage = page => page.evaluate(() => {
  const canvas = document.querySelector('[data-testid="board-canvas"]');
  if (!canvas) return undefined;
  let node = canvas[Object.keys(canvas).find(key => key.startsWith('__reactFiber$'))];
  while (node.return) node = node.return;
  // React garde deux arbres : seul celui de la racine dit ce qui est affiché.
  const found = fiber => {
    for (; fiber; fiber = fiber.sibling) {
      const { memoizedProps: props } = fiber;
      if (Array.isArray(props?.objects) && Array.isArray(props.selectedIds) && 'layoutObjects' in props) return fiber;
      const inside = found(fiber.child);
      if (inside) return inside;
    }
    return undefined;
  };
  node = found(node.stateNode.current);
  if (!node) return undefined;
  const { objects, layoutObjects, selectedIds } = node.memoizedProps;
  let view;
  for (let hook = node.memoizedState; hook && !view; hook = hook.next) {
    const held = hook.memoizedState?.current;
    if (held && typeof held.zoom === 'number' && typeof held.x === 'number' && Object.keys(held).length === 3) view = { ...held };
  }
  return { objects: JSON.parse(JSON.stringify(layoutObjects ?? objects)), selectedIds: [...selectedIds], view };
});

/** Ce qui compte d’un objet. Un champ vide, absent ou à sa valeur d’origine dit la même chose. */
const untold = new Set(['revision', 'updatedAt', 'createdAt', 'createdBy', 'updatedBy', 'layer']);
/** Ce qu’« Annuler » écrit à la place d’un champ absent : la même chose à l’écran. */
const lines = new Set(['line', 'arrow', 'connector']);
const atRest = {
  fontSize: ({ type }) => [{ text: 23, frame: 14, table: 15 }[type] ?? (lines.has(type) ? 15 : 17)],
  stroke: ({ type, color }) => [{ card: '#d7d9e9', table: '#d7d9e9', frame: '#cfd2e4', sticky: '#25244614' }[type] ?? color ?? '#8065e9'],
  strokeWidth: ({ type }) => [type === 'sticky' || type === 'frame' ? 1 : type === 'pen' || lines.has(type) ? 2.5 : 1.8],
  fill: ({ type }) => type === 'sticky' ? ['#fff1a5'] : ['#ffffff', '#fff'],
  // Une forme aligne son texte au centre, à gauche ou selon sa figure : l’annulation écrit cet alignement en clair.
  textAlign: ({ type }) => type === 'text' || type === 'table' ? ['left'] : ['left', 'center'],
  textColor: () => ['#29263d'], fontWeight: () => ['normal'], fontStyle: () => ['normal'], linePattern: () => ['solid'], lineRoute: () => ['straight'], lineAnchors: () => ['center'],
  lineStartArrow: () => ['none'], lineEndArrow: ({ type }) => type === 'arrow' || type === 'connector' ? ['arrow'] : ['none'], shape: ({ type }) => [type === 'ellipse' ? 'ellipse' : 'rounded-rectangle'], opacity: () => [1],
};
/** Un trait droit sans points va d’un coin à l’autre de son cadre ; « Annuler » écrit ces deux points en clair. */
const straight = ({ type, w, h, points }) => lines.has(type) && points?.length === 2 && points[0].x === 0 && points[0].y === 0 && points[1].x === w && points[1].y === h;
const usual = (key, value, object) => key === 'points' && straight(object) || value === null || value === undefined || value === '' || value === false || Array.isArray(value) && !value.length || Boolean(atRest[key]?.(object).includes(value));
/** Un angle s’écrit de deux façons ; sans aucune des deux, l’objet est droit. */
const fieldsOf = ({ rotationActive, turned, rotation, ...object }) => Object.entries({ ...object, rotation: (rotationActive || turned) && rotation || null }).filter(([key, value]) => !untold.has(key) && !usual(key, value, object)).sort(([a], [b]) => a < b ? -1 : 1);
const meaning = object => JSON.stringify(fieldsOf(object));
/** Le contenu sans les identifiants : un objet rétabli peut en avoir un nouveau, avec ses liaisons. La hauteur d’un texte suit son contenu. */
const content = object => JSON.stringify(fieldsOf(object).filter(([key]) => object.type !== 'text' || key !== 'h').map(([key, value]) => [key, ['id', 'fromId', 'toId', 'groupId', 'frameParentId', 'mindMapParentId'].includes(key) ? '·' : value]));
export function differences(expected, actual, { sameIds = true } = {}) {
  const [first, second] = [expected, actual].map(list => new Map(list.map(object => [object.id, object])));
  const found = [];
  const missing = [...first.values()].filter(({ id }) => !second.has(id)), added = [...second.values()].filter(({ id }) => !first.has(id));
  if (!sameIds) for (const object of [...missing]) {
    const twin = added.findIndex(other => content(other) === content(object));
    if (twin >= 0) { added.splice(twin, 1); missing.splice(missing.indexOf(object), 1); }
  }
  for (const [id, object] of first) {
    const other = second.get(id);
    if (!other || (sameIds ? meaning(object) === meaning(other) : content(object) === content(other))) continue;
    const keys = [...new Set([...Object.keys(object), ...Object.keys(other)])].filter(key => meaning({ [key]: object[key] }) !== meaning({ [key]: other[key] }));
    found.push(`${object.type} ${id} : ${keys.map(key => `${key} ${JSON.stringify(object[key])?.slice(0, 120)} → ${JSON.stringify(other[key])?.slice(0, 120)}`).join(' ; ')}`);
  }
  for (const [list, word] of [[missing, 'absent'], [added, 'en trop']]) for (const object of list) found.push(`${object.type} ${object.id} ${word} : ${content(object).slice(0, 300)}`);
  return found;
}

/** Le tableau tel qu’il est peint, en points bruts. */
const painted = page => page.evaluate(() => {
  const canvas = document.querySelector('[data-testid="board-canvas"]');
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let text = '';
  for (let from = 0; from < data.length; from += 32_768) text += String.fromCharCode(...data.subarray(from, from + 32_768));
  return { width: canvas.width, height: canvas.height, data: btoa(text) };
});
/** Carrés de 20 points dont l’image a nettement changé. */
function changedSquares(before, after) {
  if (before.width !== after.width || before.height !== after.height) return [];
  const [first, second] = [before, after].map(({ data }) => Buffer.from(data, 'base64'));
  const squares = new Map();
  for (let at = 0; at < first.length; at += 4) {
    if (Math.abs(first[at] - second[at]) + Math.abs(first[at + 1] - second[at + 1]) + Math.abs(first[at + 2] - second[at + 2]) < 120) continue;
    const key = `${Math.floor(at / 4 % before.width / 20) * 20},${Math.floor(at / 4 / before.width / 20) * 20}`;
    squares.set(key, (squares.get(key) ?? 0) + 1);
  }
  return [...squares].filter(([, count]) => count > 60).map(([key]) => key);
}

export class Defect extends Error {
  constructor(kind, detail) { super(`${kind} : ${detail}`); this.kind = kind; }
}

/** Commandes de menu qui quittent le tableau, ouvrent un fichier ou n’ont pas de sens ici. */
const avoided = /export|télécharger|imprimer|partager|présent|quitter|ouvrir le lien|copier (?:le lien|l’adresse|comme)|image de l’ordinateur|importer|fichier|enregistrer dans|bibliothèque|vote|minuteur|mode privé|appel/iu;
const answerLimit = 20_000;

/**
 * Joue `steps` gestes. `slow` : durée au-delà de laquelle une réponse de la page est un défaut.
 * `meet(travail)` : à plusieurs sur le même tableau. Attend que tout le monde ait fini son tour, puis fait le travail de chacun l’un après l’autre ; rend les objets que les autres ont nommés depuis le tour d’avant.
 * `pictures` : début du chemin où garder les images différentes. `only` : ne jouer que ces gestes, pour réduire un défaut trouvé. `tools` ajoute les outils glissés depuis la barre. `log` reçoit chaque geste avant qu’il parte.
 */
export async function playRandomly(page, { seed, steps, boardId, slow = 1000, round = 20, only, tools = false, log = () => {}, start, pictures, meet }) {
  const problems = [];
  const wire = [];
  let trail;
  const note = (kind, detail) => { trail ??= [...wire]; problems.push({ kind, detail }); };
  // WebKit annonce ainsi une demande que le rechargement de l’essai vient de couper.
  const cut = text => page.context().browser()?.browserType().name() === 'webkit' && /due to access control checks/u.test(text);
  page.on('pageerror', error => cut(error.message) || note('erreur de page', `${error.message}\n${error.stack?.split('\n').slice(0, 6).join('\n')}`));
  page.on('console', message => { if (message.type() === 'error' && !cut(message.text()) && !/Failed to load resource|status of 4\d\d/u.test(message.text()) && !(meet && /WebSocket|establish a connection|ERR_INTERNET_DISCONNECTED|NetworkError/u.test(message.text()))) note('console', message.text().slice(0, 600)); });
  page.on('response', response => { if (response.status() >= 500) note('serveur', `${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`); });
  page.on('crash', () => note('page plantée', ''));
  // Derniers messages du direct, pour comprendre un écart entre la page et le serveur.
  const keep = way => ({ payload }) => { if (/"type":"(?:op|ops|ack|error|op-[a-z-]+)"/u.test(String(payload))) { wire.push(`${way} ${String(payload).slice(0, 700)}`); if (wire.length > 160) wire.shift(); } };
  page.on('websocket', socket => { socket.on('framesent', keep('→')); socket.on('framereceived', keep('←')); });
  page.on('requestfinished', request => { if (request.method() !== 'GET') keep(request.method())({ payload: `"type":"op" ${new URL(request.url()).pathname} ${request.postData()?.slice(0, 300)}` }); });
  // À plusieurs : les objets que cette page a nommés dans ses écritures.
  let named = new Set();
  const collect = payload => { for (const [id] of String(payload).matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gu)) named.add(id); };
  if (meet) {
    page.on('websocket', socket => socket.on('framesent', ({ payload }) => { if (/"type":"(?:op|ops|op-[a-z-]+|batch[a-z-]*)"|"op":|"operations":/u.test(String(payload))) collect(payload); }));
    page.on('request', request => { if (request.method() !== 'GET') collect(`${request.url()} ${request.postData() ?? ''}`); });
  }
  await page.reload();
  await page.locator('#connection-status').filter({ hasText: 'En direct' }).waitFor({ timeout: 30_000 });
  const slowest = { time: 0, step: -1, name: '' };
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const stored = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects;
  /** La page répond-elle ? Un appel qui ne revient pas dit une page figée. */
  const answer = async (work, name) => {
    let timer;
    const frozen = new Promise((_, reject) => { timer = setTimeout(() => reject(new Defect('page figée', `${name} : aucune réponse en ${answerLimit / 1000} s`)), answerLimit); });
    try { return await Promise.race([work, frozen]); } finally { clearTimeout(timer); }
  };
  /** Un long geste sur une machine chargée n’est pas une page figée : seule une page qui ne répond plus du tout l’est. */
  const alive = async (work, name) => {
    let over = false;
    const beat = (async () => { while (!over) { await answer(page.evaluate(() => 1), name); await new Promise(resolve => { setTimeout(resolve, 500); }); } })();
    try { return await Promise.race([work, beat.then(() => work)]); } finally { over = true; beat.catch(() => {}); }
  };
  const settle = async name => {
    const started = performance.now();
    await answer(page.evaluate(() => new Promise(resolve => { requestAnimationFrame(() => setTimeout(resolve)); })), name);
    return performance.now() - started;
  };
  const agree = async when => {
    let left;
    for (const limit = Date.now() + 15_000; ;) {
      const [here, there] = [await answer(readPage(page), 'lecture'), await stored()];
      if (here) left = differences(there, here.objects);
      if (here && !left.length) return there;
      if (Date.now() > limit) throw new Defect('page et serveur différents', `${when}, serveur → page : ${left ? left.slice(0, 6).join('\n') : 'tableau absent'}`);
      await page.waitForTimeout(250);
    }
  };
  const at = roll => [box.x + roll.between(70, box.width - 10), box.y + roll.between(70, box.height - 90)];
  /** Un point sur un objet visible, s’il y en a un. */
  const onObject = async roll => {
    const scene = await answer(readPage(page), 'lecture');
    const view = scene?.view;
    if (!scene?.objects.length || !view) return at(roll);
    const seen = scene.objects.filter(({ x, y, w, h }) => {
      const [left, top] = [x * view.zoom + view.x, y * view.zoom + view.y];
      return left + w * view.zoom > 70 && top + h * view.zoom > 70 && left < box.width - 20 && top < box.height - 100;
    });
    if (!seen.length) return at(roll);
    const { x, y, w, h } = roll.pick(seen);
    const inside = (low, high, start, length) => Math.min(high, Math.max(low, start + length * roll.between(0.1, 0.9)));
    return [box.x + inside(70, box.width - 20, x * view.zoom + view.x, w * view.zoom), box.y + inside(70, box.height - 100, y * view.zoom + view.y, h * view.zoom)];
  };
  const aim = roll => roll.chance(0.8) ? onObject(roll) : at(roll);
  const drag = async (from, to, turns = 4) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: turns });
    await page.mouse.up();
  };
  const press = keys => page.keyboard.press(keys);
  // Firefox refuse d’écrire un texte vide, ou sans champ ouvert.
  const write = async text => { if (text) await page.keyboard.insertText(text).catch(error => { if (!/insertText/u.test(error.message)) throw error; }); };
  const paste = data => page.evaluate(({ text, html, image }) => {
    const transfer = new DataTransfer();
    if (text !== undefined) transfer.setData('text/plain', text);
    if (html) transfer.setData('text/html', html);
    if (image) transfer.items.add(new File([Uint8Array.from(atob(image), sign => sign.charCodeAt(0))], 'image.png', { type: 'image/png' }));
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: transfer });
    (document.activeElement ?? document.body).dispatchEvent(event);
  }, data);
  // Une fenêtre qui garde une saisie demande avant de se fermer : sans réponse, elle resterait ouverte par-dessus tout ce qui suit.
  const discard = async () => {
    const question = page.getByRole('dialog', { name: 'Fermer sans enregistrer ?', exact: true }).getByRole('button', { name: 'Fermer sans enregistrer', exact: true });
    if (await question.isVisible()) await question.click();
  };
  /** Un texte rendu à la personne n’a pas été enregistré : seule sur son tableau et en ligne, cela n’a pas à arriver. */
  const returned = async () => {
    const dialog = page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
    if (!await dialog.isVisible()) return;
    if (!meet) note('texte non enregistré', (await dialog.innerText()).slice(0, 300));
    else log(`    texte rendu : ${(await dialog.innerText()).replace(/\s+/gu, ' ').slice(0, 200)}`);
    await dialog.getByRole('button', { name: 'Fermer', exact: true }).last().click({ timeout: 1500 }).catch(() => {});
  };
  const release = async () => { await returned(); await press('Escape'); await discard(); await press('Escape'); await discard(); };
  const actions = {
    'choisir': async roll => { await page.mouse.click(...await aim(roll)); },
    'ajouter au choix': async roll => { await page.keyboard.down('Shift'); await page.mouse.click(...await aim(roll)); await page.keyboard.up('Shift'); },
    'entourer': async roll => { await page.keyboard.down('Shift'); await drag(at(roll), at(roll)); await page.keyboard.up('Shift'); },
    'tout choisir': async roll => { await press(roll.chance(0.5) ? 'Control+a' : 'Control+Shift+a'); },
    'tirer': async roll => { await drag(await onObject(roll), at(roll), roll.whole(1, 8)); },
    'tirer une copie': async roll => { await page.keyboard.down('Alt'); await drag(await onObject(roll), at(roll)); await page.keyboard.up('Alt'); },
    // Les poignées sont au bord de la sélection : partir d’un coin de l’objet tombe dessus, ou tout près.
    'étirer ou tourner': async roll => {
      const scene = await answer(readPage(page), 'lecture');
      const chosen = scene?.objects.filter(({ id }) => scene.selectedIds.includes(id)) ?? [];
      if (!chosen.length || !scene.view) return;
      const { x, y, zoom } = scene.view;
      const [left, top] = [Math.min(...chosen.map(object => object.x)) * zoom + x, Math.min(...chosen.map(object => object.y)) * zoom + y];
      const spot = { x: left, y: top, w: Math.max(...chosen.map(object => object.x + object.w)) * zoom + x - left, h: Math.max(...chosen.map(object => object.y + object.h)) * zoom + y - top };
      const from = [box.x + spot.x + (roll.chance(0.5) ? spot.w : roll.chance(0.5) ? 0 : spot.w / 2), box.y + spot.y + (roll.chance(0.5) ? spot.h : roll.chance(0.5) ? 0 : spot.h / 2)];
      if (from[0] < box.x + 70 || from[1] < box.y + 70 || from[0] > box.x + box.width - 10 || from[1] > box.y + box.height - 90) return;
      await drag(from, [from[0] + roll.between(-260, 260), from[1] + roll.between(-260, 260)], roll.whole(1, 8));
    },
    'agrandir au clavier': async roll => { await press(roll.chance(0.5) ? 'Control+Alt+Shift+Equal' : 'Control+Alt+Shift+Minus'); },
    'pousser': async roll => { for (let left = roll.whole(1, 5); left > 0; left--) await press(`${roll.chance(0.5) ? 'Shift+' : ''}Arrow${roll.pick(['Left', 'Right', 'Up', 'Down'])}`); },
    'grouper': () => press('Control+g'),
    'dissocier': () => press('Control+Shift+g'),
    'verrouiller': () => press('Control+Shift+l'),
    'copier et coller': async roll => { await press(roll.chance(0.8) ? 'Control+c' : 'Control+x'); await page.mouse.move(...at(roll)); await press('Control+v'); },
    'dupliquer': () => press('Control+d'),
    'supprimer': () => press('Delete'),
    'annuler': async roll => { for (let left = roll.whole(1, 3); left > 0; left--) await press('Control+z'); },
    'rétablir': async roll => { for (let left = roll.whole(1, 3); left > 0; left--) await press('Control+Shift+z'); },
    'molette': async roll => {
      await page.mouse.move(...at(roll));
      const zoom = roll.chance(0.6);
      if (zoom) await page.keyboard.down('Control');
      await page.mouse.wheel(zoom ? 0 : roll.between(-500, 500), roll.between(-400, 400));
      if (zoom) await page.keyboard.up('Control');
    },
    'cadrer': async roll => { await press(roll.pick(['Alt+1', 'Alt+2', 'Control+Alt+0'])); },
    'plan': async roll => { await press(roll.pick(['Control+BracketRight', 'Control+BracketLeft'])); },
    'clic droit': async roll => {
      await page.mouse.click(...await aim(roll), { button: 'right' });
      await settle('menu ouvert');
      for (let depth = 0; depth < 2; depth++) {
        const items = await answer(page.locator('.board-context-menu [role^="menuitem"]:not([disabled]):visible').evaluateAll(list => list.map(item => item.getAttribute('aria-label') ?? item.textContent)), 'menu');
        const usable = items.map((label, index) => ({ label, index })).filter(({ label }) => !avoided.test(label));
        if (!usable.length || roll.chance(0.25)) break;
        const { label, index } = roll.pick(usable);
        log(`    menu : ${label}`);
        await page.locator('.board-context-menu [role^="menuitem"]:not([disabled]):visible').nth(index).click({ timeout: 1500 }).catch(() => {});
        await settle(`menu ${label}`);
        if (!await page.locator('.board-context-menu').count()) break;
      }
    },
    'barre de l’objet': async roll => {
      const buttons = page.locator('.object-bar button:not([disabled]):visible');
      const labels = await answer(buttons.evaluateAll(list => list.map(item => item.getAttribute('aria-label') ?? item.textContent)), 'barre');
      const usable = labels.map((label, index) => ({ label, index })).filter(({ label }) => !avoided.test(label));
      if (!usable.length) return;
      const { label, index } = roll.pick(usable);
      log(`    barre : ${label}`);
      await buttons.nth(index).click({ timeout: 1500 }).catch(() => {});
      await settle(`barre ${label}`);
      const inside = page.locator('[role="dialog"] button:not([disabled]):visible, .object-bar__panel button:not([disabled]):visible, [role="menu"] [role^="menuitem"]:visible');
      const choices = (await answer(inside.evaluateAll(list => list.map(item => item.getAttribute('aria-label') ?? item.textContent)), 'barre')).map((text, place) => ({ text, place })).filter(({ text }) => !avoided.test(text));
      if (!choices.length) return;
      const choice = roll.pick(choices);
      log(`    barre : ${label} › ${choice.text}`);
      await inside.nth(choice.place).click({ timeout: 1500 }).catch(() => {});
    },
    'écrire': async roll => { await page.mouse.dblclick(...await onObject(roll)); await write(someText(roll).slice(0, 300)); if (roll.chance(0.3)) await press(roll.pick(['Enter', 'Backspace', 'Control+a', 'Control+b', 'Tab'])); },
    'créer au clavier': async roll => { await release(); await page.mouse.move(...at(roll)); await press(`Control+Alt+${roll.pick(['n', 'm', 'x', 'h', 't', 'r', 'o', 'l'])}`); if (roll.chance(0.5)) await write(someText(roll).slice(0, 200)); },
    'créer en tirant': async roll => { await release(); await press(roll.pick(['n', 'r', 't', 'f', 'l'])); await drag(at(roll), at(roll)); if (roll.chance(0.3)) await write(someText(roll).slice(0, 200)); },
    'double-clic dans le vide': async roll => { await release(); await page.mouse.dblclick(...at(roll)); await write(someText(roll).slice(0, 200)); },
    'dessiner': async roll => {
      await release();
      await press('d');
      await page.mouse.move(...at(roll));
      await page.mouse.down();
      for (let left = roll.whole(1, 14); left > 0; left--) await page.mouse.move(...at(roll), { steps: roll.whole(1, 4) });
      await page.mouse.up();
      await release();
    },
    'relier': async roll => { await release(); const [from, to] = [await onObject(roll), await onObject(roll)]; await page.keyboard.down('c'); await drag(from, to); await page.keyboard.up('c'); await release(); },
    'objet suivant relié': async roll => { await press(`Alt+Shift+Arrow${roll.pick(['Left', 'Right', 'Up', 'Down'])}`); },
    'coller du texte': async roll => { await page.mouse.move(...at(roll)); await paste(roll.pick([{ text: someText(roll) }, { text: 'a\tb\n1\t2', html: '<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>' }])); },
    'coller une image': async roll => { await page.mouse.move(...at(roll)); await paste({ image: plainPng(roll.whole(1, 90), roll.whole(1, 90), [roll.whole(0, 255), roll.whole(0, 255), roll.whole(0, 255)]).toString('base64') }); },
    'parcourir au clavier': async roll => { await press(roll.pick(['Alt+ArrowRight', 'Alt+ArrowLeft', 'Alt+Home', 'Alt+End', 'Tab', 'Tab', 'Enter'])); },
    'échapper': release,
    'outil glissé': async roll => {
      await release();
      const names = ['Post-it (N)', 'Texte (T)', 'Formes et connecteurs', 'Icônes', 'Carte mentale', 'Tableaux et zones'];
      const tool = roll.pick(names);
      const from = await page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button', { name: tool, exact: true }).boundingBox({ timeout: 1500 });
      if (!from) return;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(...at(roll), { steps: roll.whole(1, 6) });
      const key = roll.chance(0.3) && roll.pick(['Escape', 'n', 'v', 'Tab', 'Shift', 'Control+z', 'Alt+1', 'Delete']);
      if (key) await press(key);
      const wheel = roll.chance(0.1);
      if (wheel) await page.mouse.wheel(0, 120);
      log(`    outil : ${tool}${key ? `, ${key} pendant le geste` : ''}${wheel ? ', molette' : ''}`);
      await page.mouse.move(...at(roll), { steps: roll.whole(1, 6) });
      await page.mouse.up();
      await settle('outil lâché');
      await page.waitForTimeout(100);
      if (await page.getByTestId('placement-preview').count()) note('outil resté collé', 'l’aperçu reste après le lâcher');
      if (roll.chance(0.4)) await write(someText(roll).slice(0, 100));
    },
  };
  const weights = [[10, 'choisir'], [4, 'ajouter au choix'], [5, 'entourer'], [1, 'tout choisir'], [10, 'tirer'], [2, 'tirer une copie'], [9, 'étirer ou tourner'], [1, 'agrandir au clavier'], [3, 'pousser'], [3, 'grouper'], [2, 'dissocier'],
    [2, 'verrouiller'], [3, 'copier et coller'], [2, 'dupliquer'], [2, 'supprimer'], [5, 'annuler'], [3, 'rétablir'], [9, 'molette'], [2, 'cadrer'], [2, 'plan'], [12, 'clic droit'], [8, 'barre de l’objet'], [6, 'écrire'],
    [4, 'créer au clavier'], [4, 'créer en tirant'], [2, 'double-clic dans le vide'], [3, 'dessiner'], [3, 'relier'], [2, 'objet suivant relié'], [2, 'coller du texte'], [1, 'coller une image'], [2, 'parcourir au clavier'], [3, 'échapper'], ...tools ? [[12, 'outil glissé'], [6, 'rétablir'], [6, 'annuler']] : []];
  const undoButton = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
  const redoButton = page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true });
  /** Tout annuler, puis tout rétablir : le tableau doit revenir à ses deux états. */
  const walkHistory = async (button, keys, said = []) => {
    let count = 0;
    for (; count < 60; count++) {
      let enabled = false;
      for (let wait = 0; wait < 20 && !(enabled = await answer(button.isEnabled(), 'historique')); wait++) await page.waitForTimeout(50);
      if (!enabled) return count;
      await press(keys);
      await settle('historique');
      await page.waitForTimeout(60);
      const words = await answer(page.locator('.toast').allTextContents(), 'historique');
      for (const text of words) if (said.at(-1) !== text) said.push(text);
      log(`    ${keys} : ${words.join(' | ')}`);
    }
    return count;
  };
  let base = start ?? await agree('au départ');
  let opened;
  let done = 0;
  /** Fin d’un tour à plusieurs : chacun annule puis rétablit ses seules actions pendant que les autres regardent. */
  const closeTogether = async (from, step) => {
    await release();
    await press('Escape');
    const quiet = async () => { for (let wait = 0; wait < 200 && !/En direct/u.test(await answer(page.locator('#connection-status').textContent(), 'fin de tour')); wait++) await page.waitForTimeout(100); };
    await quiet();
    await meet(async others => {
      // Des gestes annulés au hasard peuvent encore se rétablir : l’état de référence est la fin de l’historique.
      await walkHistory(redoButton, 'Control+Shift+z');
      const before = await agree(`à plusieurs, après ${step}`);
      const mine = new Set(named);
      const said = [];
      const undone = await walkHistory(undoButton, 'Control+z', said);
      const back = await agree(`à plusieurs, tout annulé après ${step}`);
      const spared = list => list.filter(({ id }) => !mine.has(id));
      const harmed = differences(spared(before), spared(back).filter(({ id }) => before.some(object => object.id === id) || !named.has(id)));
      if (harmed.length) note('annuler touche le travail d’un autre', `gestes ${from} à ${step}, ${undone} annulations :\n${harmed.slice(0, 6).join('\n')}\nannoncé : ${said.join(' | ')}`);
      const redone = await walkHistory(redoButton, 'Control+Shift+z', said);
      const again = await agree(`à plusieurs, tout rétabli après ${step}`);
      const own = list => list.filter(({ id }) => !others.has(id));
      const lost = undone < 45 ? differences(own(before), own(again), { sameIds: false }) : [];
      if (lost.length) note('rétablir ne revient pas à la fin', `à plusieurs, gestes ${from} à ${step}, ${undone} annulations, ${redone} rétablissements, avant → après :\n${lost.slice(0, 6).join('\n')}\nannoncé : ${said.join(' | ')}`);
    }, named);
    await meet(async () => { await agree(`à plusieurs, tout le monde au repos après ${step}`); await page.reload(); await quiet(); await agree(`à plusieurs, rechargé après ${step}`); }, named);
    named = new Set();
    await meet(async () => {}, named);
  };
  /** Fin d’un tour : page et serveur d’accord, tout annuler, tout rétablir, recharger. */
  const closeRound = async (from, step) => {
    await release();
    await press('Escape');
    await settle('fin de tour');
    // Un geste sur beaucoup d’objets s’enregistre encore, et l’annulation qui le suit attend : l’historique ne se lit qu’après.
    for (let wait = 0; wait < 100 && !/En direct/u.test(await answer(page.locator('#connection-status').textContent(), 'fin de tour')); wait++) await page.waitForTimeout(100);
    // Des gestes annulés au hasard peuvent encore se rétablir : l’état de référence est la fin de l’historique.
    await walkHistory(redoButton, 'Control+Shift+z');
    const after = await agree(`après ${step}`);
    const said = [];
    const undone = await walkHistory(undoButton, 'Control+z', said);
    if (undone < 45) {
      const back = await agree(`tout annulé après ${step}`);
      const left = differences(base, back, { sameIds: false });
      if (left.length) note('annuler ne revient pas au départ', `gestes ${from} à ${step}, ${undone} annulations, départ → arrivée :\n${left.slice(0, 6).join('\n')}\nannoncé : ${said.join(' | ')}`);
      const redone = await walkHistory(redoButton, 'Control+Shift+z', said);
      const again = await agree(`tout rétabli après ${step}`);
      const lost = differences(after, again, { sameIds: false });
      if (lost.length) note('rétablir ne revient pas à la fin', `gestes ${from} à ${step}, ${undone} annulations, ${redone} rétablissements, avant → après :\n${lost.slice(0, 6).join('\n')}\nannoncé : ${said.join(' | ')}`);
    }
    // L’historique repart de zéro : la page se recharge, et doit retrouver le tableau, peint de la même façon.
    await release();
    await page.mouse.move(box.x + box.width - 4, box.y + 4);
    await page.waitForTimeout(700);
    const [shown, view] = [await answer(painted(page), 'image'), (await answer(readPage(page), 'lecture'))?.view];
    const picture = pictures && await page.screenshot();
    await page.reload();
    await page.locator('#connection-status').filter({ hasText: 'En direct' }).waitFor({ timeout: 20_000 });
    base = await agree(`rechargé après ${step}`);
    const same = (await answer(readPage(page), 'lecture'))?.view;
    log(`    vue ${JSON.stringify(view)} → ${JSON.stringify(same)}`);
    if (view && same && Math.abs(view.zoom - same.zoom) < 1e-9 && Math.hypot(view.x - same.x, view.y - same.y) < 0.01) {
      let squares = [];
      // Les polices et les images arrivent après la page.
      await release();
      await page.mouse.move(box.x + box.width - 4, box.y + 4);
      for (let wait = 0; wait < 6; wait++) { await page.waitForTimeout(400); squares = changedSquares(shown, await answer(painted(page), 'image')); if (!squares.length) break; }
      log(`    image comparée, ${squares.length} carrés différents`);
      if (squares.length) {
        note('image différente après rechargement', `gestes ${from} à ${step}, zoom ${view.zoom}, ${squares.length} carrés : ${squares.slice(0, 12).join(' ')}`);
        if (pictures) { writeFileSync(`${pictures}-${step}-avant.png`, picture); writeFileSync(`${pictures}-${step}-apres.png`, await page.screenshot()); }
      }
    }
  };
  try {
    for (let step = 0; step < steps; step++) {
      // Un tour finit toujours au même geste, même quand on n’en rejoue qu’une partie.
      if (opened !== undefined && step >= opened - opened % round + round) { await (meet ? closeTogether : closeRound)(opened, step - 1); opened = undefined; }
      if (only && !only.has(step)) continue;
      opened ??= step;
      const roll = dice(Math.imul(seed, 7919) + step);
      const name = roll.weighted(weights);
      log(`${step} ${name}`);
      const started = performance.now();
      try { await alive(actions[name](roll), `${step} ${name}`); } catch (error) {
        if (error instanceof Defect) throw error;
        // Un bouton disparu entre la lecture et le clic n’est pas un défaut.
        if (!/Timeout|not attached|not visible|intercepts/u.test(error.message)) throw error;
      }
      const wait = await settle(`${step} ${name}`);
      await returned();
      if (wait > slowest.time) Object.assign(slowest, { time: wait, step, name });
      if (wait > slow) note('lenteur', `${step} ${name} : ${Math.round(wait)} ms avant de répondre, ${Math.round(performance.now() - started)} ms en tout`);
      done = step + 1;
    }
    if (opened !== undefined) await (meet ? closeTogether : closeRound)(opened, steps - 1);
    await release();
    await agree('à la fin');
  } catch (error) {
    if (error instanceof Defect) note(error.kind, error.message);
    else note('essai interrompu', `${error.message.split('\n')[0]}\n${error.stack?.split('\n').slice(1, 4).join('\n')}`);
  }
  return { problems, slowest, done, wire: trail ?? wire };
}
