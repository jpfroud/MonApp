import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MuralError } from './client.mjs';

const api = '/api/public/v1';
export const exportFormat = 'canevif-mural-export';
export const muralFormat = 'canevif-mural';
const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 32);
const segment = encodeURIComponent;

/** Écrit à côté puis renomme : une coupure laisse l’ancien fichier ou le nouveau, jamais une moitié. */
async function writeAtomic(path, content) {
  const draft = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(draft, content, { mode: 0o600 });
    await rename(draft, path);
  } catch (error) {
    await rm(draft, { force: true });
    throw error;
  }
}

async function readSaved(path, format) {
  let content;
  try { content = await readFile(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  try {
    const value = JSON.parse(content);
    return value?.format === format && value.version === 1 ? value : undefined;
  } catch { return undefined; }
}

async function collect(pages) {
  const items = [];
  for await (const item of pages) items.push(item);
  return items;
}

const reason = error => error instanceof MuralError ? { message: error.message, ...(error.status && { status: error.status }), ...(error.code && { code: error.code }) } : undefined;

/** Un renseignement annexe absent n’empêche pas de reprendre le tableau : il est noté. */
async function optional(missing, part, read) {
  try { return await read(); }
  catch (error) {
    // Une connexion perdue ou une panne arrête le tableau : il sera repris, plutôt que gardé incomplet.
    if (!reason(error) || ![400, 403, 404].includes(error.status)) throw error;
    missing.push({ part, ...reason(error) });
    return [];
  }
}

const person = { id: 1, firstName: 1, lastName: 1, alias: 1 };
const textStyle = { fontFamily: 1, font: 1, fontSize: 1, bold: 1, italic: 1, underline: 1, strike: 1, textAlign: 1, color: 1 };
/**
 * Les seuls champs gardés. Les adresses signées des images et des fichiers ouvrent leur contenu sans connexion : elles ne
 * sont pas dans cette liste, et un champ que la documentation ne montre pas n’est jamais écrit.
 */
const widgetFields = {
  id: 1, type: 1, x: 1, y: 1, width: 1, height: 1, rotation: 1, stackingOrder: 1, parentId: 1, presentationIndex: 1,
  hidden: 1, invisible: 1, hideEditor: 1, hideOwner: 1, locked: 1, lockedByFacilitator: 1, instruction: 1,
  createdOn: 1, updatedOn: 1, contentEditedOn: 1, createdBy: person, updatedBy: person,
  title: 1, text: 1, htmlText: 1, hyperlink: 1, hyperlinkTitle: 1, shape: 1, minLines: 1, tags: [1], fixedWidth: 1,
  style: { ...textStyle, backgroundColor: 1, borderColor: 1, borderStyle: 1, borderWidth: 1, border: 1, fontColor: 1, titleFontSize: 1,
    strokeColor: 1, strokeStyle: 1, strokeWidth: 1 },
  layout: 1, showTitle: 1, arrowType: 1, tip: 1, stackable: 1, points: [{ x: 1, y: 1 }], startRefId: 1, endRefId: 1,
  label: { format: textStyle, labels: [{ x: 1, y: 1, width: 1, height: 1, text: 1 }] },
  message: 1, replies: [{ created: 1, message: 1, user: person }], timestamp: 1, referenceWidgetId: 1, resolvedBy: person, resolvedOn: 1,
  name: 1, aspectRatio: 1, border: 1, caption: 1, description: 1, showCaption: 1, naturalWidth: 1, naturalHeight: 1,
  mask: { top: 1, left: 1, width: 1, height: 1 },
};
const muralFields = { id: 1, title: 1, workspaceId: 1, roomId: 1, folderId: 1, status: 1, createdOn: 1, updatedOn: 1, createdBy: person, updatedBy: person,
  backgroundColor: 1, width: 1, height: 1, infinite: 1 };
const userFields = { type: 1, id: 1, email: 1, firstName: 1, lastName: 1, permissions: { owner: 1, facilitator: 1 } };
const tagFields = { id: 1, text: 1, backgroundColor: 1, borderColor: 1, color: 1 };
const briefFields = { id: 1, title: 1, workspaceId: 1, roomId: 1, status: 1, updatedOn: 1 };
const resultFields = { widgetId: 1, totalVotes: 1, uniqueVoters: 1 };
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function pick(value, fields) {
  if (fields === 1) return ['string', 'number', 'boolean'].includes(typeof value) ? value : undefined;
  if (Array.isArray(fields)) return Array.isArray(value) ? value.map(item => pick(item, fields[0])).filter(item => item !== undefined) : undefined;
  if (!isRecord(value)) return undefined;
  return Object.fromEntries(Object.entries(fields).flatMap(([key, kept]) => {
    const picked = Object.hasOwn(value, key) ? pick(value[key], kept) : undefined;
    return picked === undefined ? [] : [[key, picked]];
  }));
}

/** Le lien qu’une personne a posé sur une image est gardé ; celui d’un fichier peut ouvrir son contenu, il ne l’est pas. */
function savedWidget(widget) {
  return { ...pick(widget, widgetFields), ...(widget.type === 'image' && typeof widget.link === 'string' && { link: widget.link }) };
}

async function exportMural(client, folder, brief, room) {
  const base = `${api}/murals/${segment(brief.id)}`;
  const missing = [];
  const { value: mural } = await client.json(base);
  if (mural?.id !== brief.id) throw new MuralError('Réponse inattendue.', { code: 'UNEXPECTED' });
  const widgets = (await collect(client.pages(`${base}/widgets`))).filter(isRecord);
  const tags = await optional(missing, 'étiquettes', () => collect(client.pages(`${base}/tags`)));
  const users = await optional(missing, 'personnes', () => collect(client.pages(`${base}/users`)));
  const sessions = await optional(missing, 'votes', () => collect(client.pages(`${base}/voting-sessions`)));
  const votes = [];
  for (const { id, title } of sessions.filter(isRecord)) {
    votes.push({ title: pick(title, 1), results: pick(await optional(missing, 'résultats d’un vote', () => collect(client.pages(`${base}/voting-sessions/${segment(id)}/results`))), [resultFields]) });
  }

  const imagesFolder = join(folder, 'images');
  await mkdir(imagesFolder, { recursive: true, mode: 0o700 });
  const present = new Map((await readdir(imagesFolder)).filter(name => /^[\da-f]{32}\.[a-z]{3,4}$/u.test(name)).map(name => [name.slice(0, 32), name]));
  const images = {};
  for (const widget of widgets) {
    if (widget.type !== 'image' || typeof widget.id !== 'string') continue;
    // Le nom change avec l’image : une image déjà là, même d’un passage interrompu, n’est pas redemandée.
    const key = digest(`${widget.id}\n${widget.contentEditedOn ?? ''}\n${widget.updatedOn ?? ''}`);
    if (!present.has(key)) {
      try {
        if (typeof widget.url !== 'string') throw new MuralError('Mural ne donne pas cette image : le téléchargement est peut-être restreint.', { code: 'IMAGE_RESTRICTED' });
        const { bytes, extension } = await downloadImage(client, base, widget);
        await writeAtomic(join(imagesFolder, `${key}.${extension}`), bytes);
        present.set(key, `${key}.${extension}`);
      } catch (error) {
        // Une image refusée ou injoignable n’arrête rien : le tableau est gardé, noté incomplet et repris au prochain passage.
        if (!reason(error) || error.code === 'SIGN_IN') throw error;
        missing.push({ part: 'image', widgetId: widget.id, ...reason(error) });
        continue;
      }
    }
    images[widget.id] = present.get(key);
  }

  await writeAtomic(join(folder, 'mural.json'), JSON.stringify({
    format: muralFormat, version: 1, mural: pick(mural, muralFields), room, users: pick(users, [userFields]),
    widgets: widgets.map(savedWidget), tags: pick(tags, [tagFields]), votes, images, missing,
  }));
  const used = new Set(Object.values(images));
  for (const name of await readdir(imagesFolder)) if (!used.has(name)) await rm(join(imagesFolder, name), { force: true });
  return { widgets: widgets.length, images: used.size, missing: missing.length };
}

/** L’adresse d’une image expire : une seule nouvelle demande, avec une adresse fraîche. */
async function downloadImage(client, base, widget) {
  try { return await client.image(widget.url); }
  catch (error) {
    if (![401, 403, 404, 410].includes(error.status)) throw error;
    const { value } = await client.json(`${base}/widgets/${segment(widget.id)}`);
    if (typeof value?.url !== 'string') throw error;
    return client.image(value.url);
  }
}

/** Le tableau enregistré est entier : son contenu et toutes ses images sont là. */
async function isComplete(folder) {
  const saved = await readSaved(join(folder, 'mural.json'), muralFormat);
  if (!saved) return false;
  const present = new Set(await readdir(join(folder, 'images')).catch(() => []));
  return Object.values(saved.images).every(name => present.has(name));
}

/**
 * Remplit `folder` : `export.json` et un dossier par tableau. Relancer reprend où l’outil s’est arrêté et ne redemande
 * que les tableaux dont la date de modification a changé.
 */
export async function exportMurals({ client, enterprise, folder, workspaceIds, log = () => {}, now = () => new Date().toISOString() }) {
  await mkdir(join(folder, 'murals'), { recursive: true, mode: 0o700 });
  const indexPath = join(folder, 'export.json');
  const previous = await readSaved(indexPath, exportFormat);
  const murals = new Map((previous?.murals ?? []).map(entry => [entry.id, entry]));
  const index = { format: exportFormat, version: 1, workspaces: [], rooms: [], murals: [], unreachable: previous?.unreachable ?? [] };
  const save = () => writeAtomic(indexPath, JSON.stringify({ ...index, savedAt: now(), murals: [...murals.values()] }, null, 1));

  const workspaces = (await collect(client.pages(`${api}/workspaces`))).filter(({ id }) => !workspaceIds?.length || workspaceIds.includes(id));
  index.workspaces = workspaces.map(workspace => pick(workspace, { id: 1, name: 1 }));
  const listed = new Map();
  for (const { id } of workspaces) {
    for await (const raw of client.pages(`${api}/workspaces/${segment(id)}/rooms`)) {
      const room = pick(raw, { id: 1, name: 1, type: 1, confidential: 1 });
      if (room) index.rooms.push({ ...room, id: String(room.id), workspaceId: id });
    }
    for (const status of ['active', 'archived']) {
      for await (const brief of client.pages(`${api}/workspaces/${segment(id)}/murals`, { query: { status } })) {
        if (typeof brief?.id === 'string') listed.set(brief.id, pick(brief, briefFields));
      }
    }
  }
  const total = { murals: listed.size, saved: 0, unchanged: 0, failed: 0, incomplete: 0, unreachable: 0 };
  // Un tableau supprimé ou devenu inaccessible garde son dossier, mais l’import ne doit pas le croire à jour.
  const read = new Set(workspaces.map(({ id }) => id));
  for (const [id, entry] of murals) {
    if (!listed.has(id) && (!workspaceIds?.length || read.has(entry.workspaceId))) murals.set(id, { ...entry, state: 'absent' });
  }
  log(`${listed.size} tableaux à lire dans ${workspaces.length} espaces.`);

  if (enterprise) {
    index.unreachable = [];
    const chosen = new Set(workspaceIds ?? []);
    for await (const row of enterprise.pages('/enterprise/v1/reports/murals', { items: 'data', token: 'nextToken', parameter: 'nextToken', most: 1_000_000 })) {
      if (listed.has(row.muralId) || String(row.deleted) === 'true' || chosen.size && !chosen.has(row.workspaceId)) continue;
      index.unreachable.push(pick({ id: row.muralId, name: row.muralName, workspaceName: row.workspaceName, roomName: row.roomName, ownerEmail: row.ownerIdEmail },
        { id: 1, name: 1, workspaceName: 1, roomName: 1, ownerEmail: 1 }));
    }
    total.unreachable = index.unreachable.length;
  }

  for (const brief of listed.values()) {
    const directory = digest(brief.id);
    const target = join(folder, 'murals', directory);
    const known = murals.get(brief.id);
    const entry = { id: brief.id, directory, title: brief.title, workspaceId: brief.workspaceId, roomId: String(brief.roomId), status: brief.status, updatedOn: brief.updatedOn };
    if (known?.state === 'saved' && !known.missing && brief.updatedOn !== undefined && known.updatedOn === brief.updatedOn && await isComplete(target)) {
      murals.set(brief.id, { ...known, ...entry });
      total.unchanged += 1;
      continue;
    }
    try {
      await mkdir(target, { recursive: true, mode: 0o700 });
      const room = index.rooms.find(({ id }) => id === entry.roomId);
      const saved = await exportMural(client, target, brief, room);
      murals.set(brief.id, { ...entry, state: 'saved', ...saved });
      if (saved.missing) total.incomplete += 1;
      total.saved += 1;
    } catch (error) {
      if (!reason(error) || error.code === 'SIGN_IN' || error.code === 'NETWORK') {
        await save();
        throw error;
      }
      // Le contenu d’un passage précédent reste dans le dossier ; l’état dit qu’il est à reprendre.
      murals.set(brief.id, { ...entry, state: 'failed', error: reason(error) });
      total.failed += 1;
    }
    await save();
    // Un rang plutôt qu’un titre : le journal ne révèle pas le contenu.
    log(`${total.saved + total.unchanged + total.failed} sur ${listed.size}`);
  }
  await save();
  return total;
}
