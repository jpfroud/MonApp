import { createHash } from 'node:crypto';
import { projectEditableLabelFormat, richTextHighlights } from './board-rich-text.mjs';
import { portableScene, portableSceneLimits } from './portable-scene.mjs';
import { sceneBounds } from './shape-rotation.mjs';
import { portableTableFields } from './table-field-data.mjs';
import { identifier, invalid, RequestError, requiredText, requireRecord } from './validation.mjs';
import { phrase } from './phrase.mjs';

// Bibliothèque de contenu : ce qu’un compte garde pour le reposer dans ses tableaux.
// Un contenu est une ligne de `boards` à l’état 3, sans membre, sans organisation et hors de la recherche, comme un
// import en attente emploie l’état 2. Aucune lecture de tableau ne le voit ; les versions précédentes l’ignorent et
// le gardent. Son identifiant contient celui du compte : celui d’un autre compte ou d’un vrai tableau ne désigne rien ici.
const libraryState = 3;
export const contentLibraryLimits = Object.freeze({
  items: 100, bytes: 100 * 1024 * 1024, objects: portableSceneLimits.objects, itemBytes: portableSceneLimits.bytes, name: 80,
});
/** Place pour la scène, le nom et le tableau d’origine. */
export const contentLibraryBodyLimit = contentLibraryLimits.itemBytes + 16 * 1024;
const sceneVersion = 1;

const missing = () => new RequestError(404, 'library_item_not_found', 'Ce contenu n’est plus dans votre bibliothèque.');
const megabytes = bytes => Math.round(bytes / (1024 * 1024));

/** Un contenu vérifié, sans ses listes vides, surlignages compris. */
export function wholeScene(input) {
  const { objects, textFormats, gridAreas, tableFields, tableTextFormats, stickyTags, textBackgrounds } = portableScene(input);
  return {
    version: sceneVersion, objects,
    ...(textFormats.length && { textFormats }),
    ...(gridAreas.length && { gridAreas }),
    ...(tableFields.length && portableTableFields(tableFields)),
    ...(tableTextFormats.length && { tableTextFormats }),
    ...(stickyTags.length && { stickyTags }),
    ...(textBackgrounds.length && { textBackgrounds }),
  };
}

function storedScene(input) {
  const { textFormats: formats = [], ...whole } = wholeScene(input);
  const textFormats = formats.flatMap(({ objectId, format }) => {
    const base = projectEditableLabelFormat(format);
    return base ? [{ objectId, format: base }] : [];
  });
  // Dans une ligne à part : la version précédente refuserait de poser un contenu dont un format porte un champ inconnu.
  const highlights = formats.flatMap(({ objectId, format }) => {
    const marks = richTextHighlights(format);
    return marks.length ? [{ objectId, marks }] : [];
  });
  const { version, objects, ...rest } = whole;
  const scene = { version, objects, ...(textFormats.length && { textFormats }), ...rest };
  return { scene, highlights: highlights.length ? JSON.stringify(highlights) : null };
}

export function contentLibraryName(value) {
  const name = requiredText(typeof value === 'string' ? value.replace(/\s+/gu, ' ') : value, 'Le nom du contenu', contentLibraryLimits.name);
  if (/\p{Cc}/u.test(name)) throw invalid('Le nom du contenu contient un caractère invalide.');
  return name;
}

export function createContentLibrary(db, { transaction, requireCurrentSession, requireCopy, requireOrganizationSso, recordBoardEvent }) {
  const owned = `b.owner_id = :userId AND b.archived = ${libraryState}`;
  const item = `SELECT b.id, b.name, b.created_at, b.updated_at, about.payload AS about FROM boards b
    JOIN board_objects about ON about.board_id = b.id AND about.id = 'about'`;
  const statement = {
    // Bornes sur la clé primaire : la liste d’un compte ne parcourt pas les tableaux des autres.
    list: db.prepare(`${item} WHERE b.id > :first AND b.id < :last AND ${owned} ORDER BY b.created_at DESC, b.id`),
    find: db.prepare(`${item} WHERE b.id = :id AND ${owned}`),
    scene: db.prepare(`SELECT content.payload FROM boards b JOIN board_objects content ON content.board_id = b.id AND content.id = 'scene'
      WHERE b.id = :id AND ${owned}`),
    highlights: db.prepare("SELECT payload FROM board_objects WHERE board_id = ? AND id = 'highlights'"),
    insert: db.prepare(`INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived)
      VALUES (?, ?, ?, ?, ?, '#ffffff', ${libraryState})`),
    write: db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 0)'),
    rename: db.prepare(`UPDATE boards SET name = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND archived = ${libraryState}`),
    clear: db.prepare('DELETE FROM board_objects WHERE board_id = ?'),
    remove: db.prepare(`DELETE FROM boards WHERE id = ? AND owner_id = ? AND archived = ${libraryState}`),
    recorded: db.prepare(`SELECT 1 FROM organization_audit WHERE organization_id = ? AND type = 'board.content_saved'
      AND actor_id = ? AND board_id = ? AND created_at > ? LIMIT 1`),
  };
  const prefix = userId => `content:${userId}`;
  const key = (userId, id) => `${prefix(userId)}:${identifier(id)}`;
  const about = row => JSON.parse(row.about);

  /** La taille permet de poser un contenu avant de l’avoir lu ; les tout premiers enregistrés n’en ont pas, une taille courante suffit. */
  function summary(userId, row) {
    const { objects, bytes, w = 240, h = 240 } = about(row);
    return { id: row.id.slice(prefix(userId).length + 1), name: row.name, createdAt: row.created_at, updatedAt: row.updated_at, objects, bytes, w, h };
  }

  function rows(userId) {
    return statement.list.all({ userId, first: `${prefix(userId)}:`, last: `${prefix(userId)};` });
  }

  function find(userId, id) {
    const row = statement.find.get({ userId, id: key(userId, id) });
    if (!row) throw missing();
    return row;
  }

  function requireRoom(kept, bytes) {
    if (kept.length >= contentLibraryLimits.items) {
      throw new RequestError(409, 'library_full', phrase('Votre bibliothèque contient déjà {max} contenus. Retirez-en un pour enregistrer celui-ci.', { max: contentLibraryLimits.items }));
    }
    if (kept.reduce((total, row) => total + about(row).bytes, bytes) > contentLibraryLimits.bytes) {
      throw new RequestError(409, 'library_full', phrase('Votre bibliothèque atteint {max} Mo. Retirez un contenu pour enregistrer celui-ci.', { max: megabytes(contentLibraryLimits.bytes) }));
    }
  }

  /**
   * Le journal de l’organisation d’origine dit qui a copié depuis quel tableau, sans le nom ni le contenu. Il ne garde que ses
   * derniers événements et un simple lecteur peut enregistrer à volonté : une ligne par jour, par personne et par tableau.
   */
  function recordCopy(organizationId, boardId, userId, time) {
    const since = new Date(Date.parse(time) - 24 * 60 * 60 * 1000).toISOString();
    if (organizationId && !statement.recorded.get(organizationId, userId, boardId, since)) recordBoardEvent(boardId, 'board.content_saved', userId);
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
        // Le texte enregistré est rendu tel quel : une scène de 6 Mo n’est ni relue ni réécrite.
        return { item: summary(userId, row), scene: statement.scene.get({ userId, id: row.id }).payload,
          highlights: statement.highlights.get(row.id)?.payload ?? null };
      }, 'DEFERRED');
    },
    /** Une bibliothèque pleine se dit avant de lire plusieurs mégaoctets. */
    prepare(userId, sessionHash, id) {
      transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        if (!statement.find.get({ userId, id: key(userId, id) })) requireRoom(rows(userId), 0);
      }, 'DEFERRED');
    },
    save(userId, sessionHash, id, input, principal) {
      const { name: requestedName, boardId, scene: requestedScene, ...rest } = requireRecord(input);
      if (Object.keys(rest).length) throw invalid('Le contenu à enregistrer est invalide.');
      const name = contentLibraryName(requestedName);
      const source = identifier(boardId);
      const target = key(userId, id);
      // Le droit de copier se vérifie avant l’examen du contenu, puis de nouveau pour l’écrire.
      transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        if (!statement.find.get({ userId, id: target })) requireCopy(source, userId, principal);
      }, 'DEFERRED');
      const { scene, highlights } = storedScene(requestedScene);
      const payload = JSON.stringify(scene);
      const bytes = Buffer.byteLength(payload) + Buffer.byteLength(highlights ?? '');
      if (bytes > contentLibraryLimits.itemBytes) {
        throw new RequestError(413, 'library_item_too_large', phrase('Un contenu ne peut pas dépasser {max} Mo.', { max: megabytes(contentLibraryLimits.itemBytes) }));
      }
      const digest = createHash('sha256').update(JSON.stringify([name, source])).update(payload).update(highlights ?? '').digest('hex');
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
        requireRoom(rows(userId), bytes);
        const time = new Date().toISOString();
        const { w, h } = sceneBounds(scene.objects);
        statement.insert.run(target, name, userId, time, time);
        statement.write.run(target, 'about', JSON.stringify({ objects: scene.objects.length, bytes, w, h, digest, boardId: source, ...(organizationId && { organizationId }) }));
        statement.write.run(target, 'scene', payload);
        if (highlights) statement.write.run(target, 'highlights', highlights);
        recordCopy(organizationId, source, userId, time);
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
