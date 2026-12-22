import { createHash } from 'node:crypto';
import { normalizeImportedObjects } from './board-batch-import-plan.mjs';
import { normalizeNativeGridAreas } from './board-native-grid-areas.mjs';
import { normalizeNativeRichTextFormats, normalizeNativeTableTextFormats } from './board-native-rich-text.mjs';
import { validateCardDependencyArchive } from './card-dependencies.mjs';
import { validateCardMirrorArchive } from './card-mirrors.mjs';
import { validateFrameHierarchyArchive } from './frame-hierarchy.mjs';
import { normalizeMindMapArchive } from './mind-map.mjs';
import { validatePrototypeArchive } from './prototype-targets.mjs';
import { normalizeTableFieldArchive, portableTableFields } from './table-field-data.mjs';
import { identifier, invalid, RequestError, requiredText, requireRecord } from './validation.mjs';

// Bibliothèque de contenu : ce qu’un compte garde pour le reposer dans ses tableaux.
// Un contenu est une ligne de `boards` à l’état 3, sans membre, sans organisation et hors de la recherche, comme un
// import en attente emploie l’état 2. Aucune lecture de tableau ne le voit ; les versions précédentes l’ignorent et
// le gardent. Son identifiant contient celui du compte : celui d’un autre compte ou d’un vrai tableau ne désigne rien ici.
const libraryState = 3;
export const contentLibraryLimits = Object.freeze({
  items: 100, bytes: 100 * 1024 * 1024, objects: 200, itemBytes: 8 * 1024 * 1024, name: 80,
});
/** Place pour la scène, le nom et le tableau d’origine. */
export const contentLibraryBodyLimit = contentLibraryLimits.itemBytes + 16 * 1024;
const sceneVersion = 1;
const sceneFields = new Set(['objects', 'textFormats', 'gridAreas', 'tableFields', 'tableFormulas', 'tableRowLayouts', 'tableTextFormats']);

const missing = () => new RequestError(404, 'library_item_not_found', 'Ce contenu n’est plus dans votre bibliothèque.');
const megabytes = bytes => Math.round(bytes / (1024 * 1024));

/** Vérifie une scène comme une archive de tableau et la rend sous sa forme enregistrée. */
export function contentLibraryScene(input) {
  const scene = requireRecord(input);
  if (Object.keys(scene).some(field => !sceneFields.has(field))) throw invalid('Le contenu à enregistrer est invalide.');
  if (!Array.isArray(scene.objects) || !scene.objects.length) throw invalid('Sélectionnez au moins un objet à enregistrer.');
  if (scene.objects.length > contentLibraryLimits.objects) {
    throw new RequestError(413, 'library_item_too_large', `Un contenu réunit jusqu’à ${contentLibraryLimits.objects} objets.`);
  }
  const portable = normalizeImportedObjects(scene.objects);
  if (portable.some(object => object.type === 'video' || object.gridArea !== undefined)) {
    throw invalid('Ce contenu dépend de son tableau et ne peut pas être enregistré.');
  }
  const objects = normalizeMindMapArchive(portable);
  validateCardDependencyArchive(objects);
  validateCardMirrorArchive(objects);
  validateFrameHierarchyArchive(objects);
  validatePrototypeArchive(objects, { allowMissingBranches: false });
  let fields;
  try { fields = normalizeTableFieldArchive(scene.tableFields, objects, scene.tableFormulas, scene.tableRowLayouts); }
  catch (error) { throw invalid(error.message); }
  const textFormats = normalizeNativeRichTextFormats(scene.textFormats ?? [], objects, { shapeLabels: true });
  const tableTextFormats = normalizeNativeTableTextFormats(scene.tableTextFormats ?? [], objects, fields);
  const gridAreas = scene.gridAreas === undefined ? [] : normalizeNativeGridAreas(scene.gridAreas, objects);
  return {
    version: sceneVersion, objects,
    ...(textFormats.length && { textFormats }),
    ...(gridAreas.length && { gridAreas }),
    ...(fields?.length && portableTableFields(fields)),
    ...(tableTextFormats.length && { tableTextFormats }),
  };
}

export function contentLibraryName(value) {
  const name = requiredText(typeof value === 'string' ? value.replace(/\s+/gu, ' ') : value, 'Le nom du contenu', contentLibraryLimits.name);
  if (/\p{Cc}/u.test(name)) throw invalid('Le nom du contenu contient un caractère invalide.');
  return name;
}

export function createContentLibrary(db, { transaction, requireCurrentSession, requireCopy, requireOrganizationSso }) {
  const owned = `b.owner_id = :userId AND b.archived = ${libraryState}`;
  const item = `SELECT b.id, b.name, b.created_at, b.updated_at, about.payload AS about FROM boards b
    JOIN board_objects about ON about.board_id = b.id AND about.id = 'about'`;
  const statement = {
    // Bornes sur la clé primaire : la liste d’un compte ne parcourt pas les tableaux des autres.
    list: db.prepare(`${item} WHERE b.id > :first AND b.id < :last AND ${owned} ORDER BY b.created_at DESC, b.id`),
    find: db.prepare(`${item} WHERE b.id = :id AND ${owned}`),
    scene: db.prepare(`SELECT content.payload FROM boards b JOIN board_objects content ON content.board_id = b.id AND content.id = 'scene'
      WHERE b.id = :id AND ${owned}`),
    insert: db.prepare(`INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived)
      VALUES (?, ?, ?, ?, ?, '#ffffff', ${libraryState})`),
    write: db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 0)'),
    rename: db.prepare(`UPDATE boards SET name = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND archived = ${libraryState}`),
    clear: db.prepare('DELETE FROM board_objects WHERE board_id = ?'),
    remove: db.prepare(`DELETE FROM boards WHERE id = ? AND owner_id = ? AND archived = ${libraryState}`),
  };
  const prefix = userId => `content:${userId}`;
  const key = (userId, id) => `${prefix(userId)}:${identifier(id)}`;
  const about = row => JSON.parse(row.about);

  function summary(userId, row) {
    const { objects, bytes } = about(row);
    return { id: row.id.slice(prefix(userId).length + 1), name: row.name, createdAt: row.created_at, updatedAt: row.updated_at, objects, bytes };
  }

  function rows(userId) {
    return statement.list.all({ userId, first: `${prefix(userId)}:`, last: `${prefix(userId)};` });
  }

  function find(userId, id) {
    const row = statement.find.get({ userId, id: key(userId, id) });
    if (!row) throw missing();
    return row;
  }

  /** Un contenu venu d’une organisation garde l’exigence d’identité de celle-ci. */
  function requireOrigin(userId, row, principal) {
    const { organizationId } = about(row);
    if (organizationId) requireOrganizationSso(organizationId, userId, principal);
  }

  return {
    list(userId, sessionHash, principal) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const withheld = new Map();
        const items = [];
        let restricted = 0;
        for (const row of rows(userId)) {
          const { organizationId = null } = about(row);
          if (!withheld.has(organizationId)) {
            let refused = false;
            try { requireOrigin(userId, row, principal); }
            catch (error) {
              if (error.code !== 'organization_sso_required') throw error;
              refused = true;
            }
            withheld.set(organizationId, refused);
          }
          if (withheld.get(organizationId)) restricted += 1;
          else items.push(summary(userId, row));
        }
        return { items, ...(restricted && { restricted }) };
      }, 'DEFERRED');
    },
    read(userId, sessionHash, id, principal) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const row = find(userId, id);
        requireOrigin(userId, row, principal);
        // Le texte enregistré est rendu tel quel : une scène de 8 Mo n’est ni relue ni réécrite.
        return { item: summary(userId, row), scene: statement.scene.get({ userId, id: row.id }).payload };
      }, 'DEFERRED');
    },
    save(userId, sessionHash, id, input, principal) {
      const { name: requestedName, boardId, scene: requestedScene, ...rest } = requireRecord(input);
      if (Object.keys(rest).length) throw invalid('Le contenu à enregistrer est invalide.');
      const name = contentLibraryName(requestedName);
      const source = identifier(boardId);
      const target = key(userId, id);
      const scene = contentLibraryScene(requestedScene);
      const payload = JSON.stringify(scene);
      const bytes = Buffer.byteLength(payload);
      if (bytes > contentLibraryLimits.itemBytes) {
        throw new RequestError(413, 'library_item_too_large', `Un contenu ne peut pas dépasser ${megabytes(contentLibraryLimits.itemBytes)} Mo.`);
      }
      const digest = createHash('sha256').update(JSON.stringify([name, source])).update(payload).digest('hex');
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const previous = statement.find.get({ userId, id: target });
        if (previous) {
          requireOrigin(userId, previous, principal);
          if (about(previous).digest !== digest) {
            throw new RequestError(409, 'library_request_changed', 'Cette tentative désigne un autre contenu.');
          }
          return { item: summary(userId, previous), created: false };
        }
        const { organizationId } = requireCopy(source, userId, principal);
        const kept = rows(userId);
        if (kept.length >= contentLibraryLimits.items) {
          throw new RequestError(409, 'library_full', `Votre bibliothèque contient déjà ${contentLibraryLimits.items} contenus. Retirez-en un pour enregistrer celui-ci.`);
        }
        if (kept.reduce((total, row) => total + about(row).bytes, bytes) > contentLibraryLimits.bytes) {
          throw new RequestError(409, 'library_full', `Votre bibliothèque atteint ${megabytes(contentLibraryLimits.bytes)} Mo. Retirez un contenu pour enregistrer celui-ci.`);
        }
        const time = new Date().toISOString();
        statement.insert.run(target, name, userId, time, time);
        statement.write.run(target, 'about', JSON.stringify({ objects: scene.objects.length, bytes, digest, ...(organizationId && { organizationId }) }));
        statement.write.run(target, 'scene', payload);
        return { item: summary(userId, statement.find.get({ userId, id: target })), created: true };
      });
    },
    rename(userId, sessionHash, id, input, principal) {
      const { name: requestedName, ...rest } = requireRecord(input);
      if (Object.keys(rest).length) throw invalid('Le nouveau nom est invalide.');
      const name = contentLibraryName(requestedName);
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const row = find(userId, id);
        requireOrigin(userId, row, principal);
        if (row.name !== name) statement.rename.run(name, new Date().toISOString(), row.id, userId);
        return { item: summary(userId, find(userId, id)) };
      });
    },
    remove(userId, sessionHash, id) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const row = find(userId, id);
        // Les clés étrangères demandent d’effacer le contenu avant sa ligne.
        statement.clear.run(row.id);
        if (statement.remove.run(row.id, userId).changes !== 1) throw missing();
        return { removed: true };
      });
    },
  };
}
