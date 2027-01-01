import { createHash } from 'node:crypto';
import { wholeScene } from './content-library.mjs';
import { portableSceneLimits } from './portable-scene.mjs';
import { sceneBounds } from './shape-rotation.mjs';
import { portableTableFields } from './table-field-data.mjs';
import { readTemplateCatalog } from './template-catalog.mjs';
import { templateCategories, templateLimits } from './template-categories.mjs';
import { identifier, invalid, nameText, RequestError, requireRecord } from './validation.mjs';
import { phrase } from './phrase.mjs';

// Modèles de tableaux : ceux livrés avec Canevif (server/templates), ceux d’un compte et ceux d’un espace.
// Un modèle publié est une ligne de `boards` à l’état 4, comme la bibliothèque emploie l’état 3 : sans membre, sans organisation
// et hors de la recherche. Aucune lecture de tableau ne le voit ; les versions précédentes l’ignorent et le gardent.
// Le serveur relève lui-même le tableau publié : la page ne peut ni y glisser un contenu, ni annoncer une autre origine.
const templateState = 4;
/** Relever un tableau le lit et le reconstruit en entier : au-delà, le refus vient avant. */
const sourceObjects = 2_000;
const sourceBytes = 4 * portableSceneLimits.bytes;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const kinds = { mine: 'user', space: 'space' };
const favoritesId = userId => `template:favorites:${userId}`;
const missing = () => new RequestError(404, 'template_not_found', 'Ce modèle n’est plus disponible.');
const forbidden = (code, message) => new RequestError(403, code, message);
const full = message => new RequestError(409, 'templates_full', message);
const megabytes = bytes => Math.round(bytes / (1024 * 1024));

function details(input) {
  const { name, description = '', category, ...rest } = input;
  const oneLine = value => typeof value === 'string' ? value.replace(/\s+/gu, ' ') : value;
  if (typeof description !== 'string' || description.trim().length > templateLimits.description) {
    throw invalid(phrase('La description contient au plus {max} caractères.', { max: templateLimits.description }));
  }
  if (!templateCategories.some(({ id }) => id === category)) throw invalid('Choisissez une catégorie.');
  return {
    rest, name: nameText(oneLine(name), 'Le nom du modèle', templateLimits.name),
    description: description.trim() && nameText(oneLine(description), 'La description', templateLimits.description), category,
  };
}

/**
 * `capture(board)` relève un tableau ; `createBoard` en crée un dans la transaction en cours. `spaces(userId, principal)` rend les
 * espaces de ce compte dont la preuve d’identité est valable, avec son rôle.
 */
export function createBoardTemplates(db, {
  transaction, requireCurrentSession, requireCopy, requireOrganizationSso, requireMembership, administers, roleOf, spaces, reservesCopies, nowReserved, opens,
  privateRound, capture, createBoard, audit, catalog = readTemplateCatalog(),
}) {
  const delivered = new Map(catalog.map(template => [template.id, template]));
  const item = `SELECT b.id, b.name, b.owner_id, b.created_at, b.updated_at, about.payload AS about FROM boards b
    JOIN board_objects about ON about.board_id = b.id AND about.id = 'about'`;
  const statement = {
    // Bornes sur la clé primaire : la liste d’un compte ou d’un espace ne parcourt pas les autres.
    list: db.prepare(`${item} WHERE b.id > :first AND b.id < :last AND b.archived = ${templateState} ORDER BY b.created_at DESC, b.id`),
    find: db.prepare(`${item} WHERE b.id = ? AND b.archived = ${templateState}`),
    part: db.prepare(`SELECT part.payload FROM boards b JOIN board_objects part ON part.board_id = b.id AND part.id = ? WHERE b.id = ? AND b.archived = ${templateState}`),
    insert: db.prepare(`INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived) VALUES (?, ?, ?, ?, ?, '#ffffff', ${templateState})`),
    write: db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 0)
      ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`),
    rename: db.prepare(`UPDATE boards SET name = ?, updated_at = ? WHERE id = ? AND archived = ${templateState}`),
    clear: db.prepare('DELETE FROM board_objects WHERE board_id = ?'),
    remove: db.prepare(`DELETE FROM boards WHERE id = ? AND archived = ${templateState}`),
    weight: db.prepare('SELECT count(*) AS count, coalesce(sum(length(CAST(payload AS BLOB))), 0) AS bytes FROM board_objects WHERE board_id = ? AND deleted = 0'),
    recorded: db.prepare(`SELECT 1 FROM organization_audit WHERE organization_id = ? AND type = ? AND actor_id = ? AND board_id IS ? AND created_at > ? LIMIT 1`),
  };
  const about = row => JSON.parse(row.about);
  const prefix = (scope, holder) => `template:${kinds[scope]}:${holder}`;
  const rows = (scope, holder) => statement.list.all({ first: `${prefix(scope, holder)}:`, last: `${prefix(scope, holder)};` });

  /** Un modèle suit le tableau d’où il vient : tant que celui-ci interdit la copie, il ne sert plus. La restriction levée, il revient tel quel. */
  const suspended = row => nowReserved(about(row).boardId);
  /** La cause ne se dit qu’à l’auteur qui ouvre encore ce tableau : pour un autre, elle en dirait le niveau. */
  const knowsWhy = (row, userId, principal) => opens(about(row).boardId, userId, principal);
  const heldBack = (row, userId, principal) => knowsWhy(row, userId, principal) ? new RequestError(409, 'template_suspended', 'Ce modèle est suspendu : le tableau d’où il vient ne permet plus la copie.')
    : new RequestError(409, 'template_unavailable', 'Ce modèle n’est pas disponible pour le moment.');

  function summary(row, userId, principal, scope, organizationId) {
    const { description, category, objects, bytes, w, h } = about(row);
    const uuid = row.id.slice(row.id.lastIndexOf(':') + 1);
    return {
      ...(suspended(row) && { [knowsWhy(row, userId, principal) ? 'suspended' : 'unavailable']: true }),
      id: scope === 'mine' ? `mine.${uuid}` : `space.${organizationId}.${uuid}`, scope, ...(organizationId && { organizationId }),
      name: row.name, description, category, createdAt: row.created_at, objects, bytes, w, h,
      // Le nom de l’auteur n’accompagne pas un modèle ; l’espace retrouve son geste au journal.
      ...((scope === 'mine' || row.owner_id === userId || administers(organizationId, userId)) && { manage: true }),
    };
  }
  /** Un modèle suspendu occupe toujours la place de l’espace : l’administration en voit la place, pas le nom, l’auteur ni le poids. */
  const withheld = (row, organizationId) => ({ id: `space.${organizationId}.${row.id.slice(row.id.lastIndexOf(':') + 1)}`, scope: 'space', organizationId, unavailable: true, withheld: true, manage: true,
    name: 'Modèle indisponible', description: '', category: 'other', objects: 0, bytes: 0, w: 0, h: 0 });
  const deliveredSummary = ({ payload, background, translations, ...template }) => ({ ...template, scope: 'canevif' });
  /** Un modèle livré, dans la langue demandée s’il l’a ; son identifiant reste le même. */
  const spoken = (template, language) => language === 'fr' ? template
    : Object.hasOwn(template.translations ?? {}, language ?? '') ? template.translations[language] : template.translations?.en ?? template;

  /** Un invité ne voit, ne publie et ne retire aucun modèle de l’espace. */
  function requireSpaceMember(organizationId, userId, principal) {
    if (requireMembership(organizationId, userId, principal).role === 'guest') throw missing();
  }

  /** Le modèle désigné, si ce compte peut le lire. Un refus ne dit pas s’il existe. */
  function readable(id, userId, principal, { prove = true, language, held = false, removing = false } = {}) {
    const text = identifier(id);
    const found = delivered.get(text);
    const known = found && spoken(found, language);
    if (known) return { scope: 'canevif', template: deliveredSummary(known), payload: () => known.payload, background: known.background };
    const [scope, ...path] = text.split('.');
    let row;
    let organizationId;
    if (scope === 'mine' && path.length === 1) row = statement.find.get(`${prefix(scope, userId)}:${path[0]}`);
    else if (scope === 'space' && path.length === 2) {
      [organizationId] = path;
      try { requireSpaceMember(organizationId, userId, principal); }
      catch (error) { throw error.code === 'organization_sso_required' ? error : missing(); }
      row = statement.find.get(`${prefix(scope, organizationId)}:${path[1]}`);
    }
    if (!row) throw missing();
    const { boardId, organizationId: origin, background } = about(row);
    // Une copie personnelle garde l’exigence d’identité de l’organisation d’où elle vient.
    if (prove && scope === 'mine' && origin) requireOrganizationSso(origin, userId, principal);
    // Son auteur l’apprend et peut le renommer ou le retirer. L’administration ne peut que le retirer, sans savoir lequel. Pour les autres, il n’existe plus.
    if (suspended(row)) {
      if (row.owner_id !== userId && !(removing && scope === 'space' && administers(organizationId, userId))) throw missing();
      if (!held) throw heldBack(row, userId, principal);
    }
    return { scope, organizationId, row, boardId, background, template: summary(row, userId, principal, scope, organizationId),
      payload: () => statement.part.get('scene', row.id).payload };
  }

  function managed(id, userId, principal, { prove, removing } = {}) {
    const found = readable(id, userId, principal, { prove, removing, held: true });
    if (!found.template.manage) {
      throw forbidden('template_forbidden', found.row ? 'Seuls son auteur et les administrateurs de l’espace modifient ce modèle.' : 'Les modèles de Canevif ne se modifient pas.');
    }
    return found;
  }

  function favorites(userId) {
    const stored = statement.part.get('list', favoritesId(userId));
    return stored ? JSON.parse(stored.payload) : [];
  }

  /** Au journal de l’espace, une fois par jour, par personne et par tableau : publier en boucle n’en chasse pas le reste. */
  function record(organizationId, type, userId, boardId) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    if (!statement.recorded.get(organizationId, type, userId, boardId, since)) audit(organizationId, { type, actorId: userId, boardId });
  }

  /** Le geste d’un administrateur sur le modèle d’une autre personne laisse toujours sa ligne, avec son auteur. */
  function recordManagement(organizationId, type, userId, row, boardId) {
    if (row.owner_id === userId) record(organizationId, type, userId, boardId);
    else audit(organizationId, { type, actorId: userId, subjectId: row.owner_id, boardId });
  }

  /** Vérifie qui publie et pour qui, et rend le tableau. */
  function requirePublication(boardId, userId, organizationId, principal) {
    const board = requireCopy(boardId, userId, principal);
    if (board.organization_id && roleOf(board.organization_id, userId) === 'guest') {
      throw forbidden('template_guest', 'Un invité ne publie pas de modèle.');
    }
    // Même pour soi : le modèle deviendrait un tableau personnel sans classification, que plus rien n’empêcherait de publier.
    if (reservesCopies(board)) throw forbidden('board_replication_restricted', 'La classification de ce tableau ne permet pas de le publier comme modèle.');
    if (organizationId === null) return board;
    let member = true;
    try { requireSpaceMember(organizationId, userId, principal); }
    catch (error) {
      if (error.code === 'organization_sso_required') throw error;
      member = false;
    }
    // Donner à tout un espace demande plus que lire : modifier un tableau de cet espace, ou posséder un tableau personnel.
    const allowed = board.organization_id ? board.organization_id === organizationId && ['owner', 'editor'].includes(board.role) : board.role === 'owner';
    if (!member || !allowed) throw forbidden('template_space_forbidden', 'Vous ne pouvez pas publier ce tableau pour cet espace.');
    return board;
  }

  function requireRoom(scope, holder, userId, bytes) {
    const kept = rows(scope, holder);
    if (scope === 'mine' && kept.length >= templateLimits.personal) throw full(phrase('Vous avez déjà {max} modèles. Retirez-en un pour publier celui-ci.', { max: templateLimits.personal }));
    if (scope === 'space' && kept.length >= templateLimits.space) throw full(phrase('Cet espace a déjà {max} modèles. Retirez-en un pour publier celui-ci.', { max: templateLimits.space }));
    if (scope === 'space' && kept.filter(row => row.owner_id === userId).length >= templateLimits.spaceEach) {
      throw full(phrase('Vous avez déjà publié {max} modèles dans cet espace. Retirez-en un pour publier celui-ci.', { max: templateLimits.spaceEach }));
    }
    if (kept.reduce((total, row) => total + about(row).bytes, bytes) > templateLimits.bytes) {
      throw full(phrase('Ces modèles atteignent {max} Mo. Retirez-en un pour publier celui-ci.', { max: megabytes(templateLimits.bytes) }));
    }
  }

  return {
    /** `language` : langue de la page, pour les modèles livrés. */
    list(userId, sessionHash, principal, language) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const templates = [...delivered.values()].map(template => deliveredSummary(spoken(template, language)));
        let restricted = 0;
        for (const row of rows('mine', userId)) {
          const { organizationId: origin } = about(row);
          try {
            if (origin) requireOrganizationSso(origin, userId, principal);
            templates.push(summary(row, userId, principal, 'mine'));
          } catch (error) {
            if (error.code !== 'organization_sso_required') throw error;
            restricted += 1;
          }
        }
        const joined = spaces(userId, principal).filter(({ role }) => role !== 'guest').map(({ id, name }) => ({ id, name }));
        for (const { id } of joined) {
          const manages = administers(id, userId);
          for (const row of rows('space', id)) {
            if (row.owner_id === userId || !suspended(row)) templates.push(summary(row, userId, principal, 'space', id));
            else if (manages) templates.push(withheld(row, id));
          }
        }
        const shown = new Set(templates.filter(template => !template.withheld).map(({ id }) => id));
        return { templates, spaces: joined, favorites: favorites(userId).filter(id => shown.has(id)), ...(restricted && { restricted }) };
      }, 'DEFERRED');
    },
    read(userId, sessionHash, id, principal, language) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const { template, payload } = readable(id, userId, principal, { language });
        return { template, scene: payload() };
      }, 'DEFERRED');
    },
    /** `requestId` : la même demande renvoyée ne publie qu’une fois. */
    publish(userId, sessionHash, input, principal, breakoutActive) {
      const { rest: { requestId, boardId, organizationId = null, ...rest }, name, description, category } = details(requireRecord(input));
      if (Object.keys(rest).length) throw invalid('La demande de publication est invalide.');
      const source = identifier(boardId);
      const [scope, holder] = organizationId === null ? ['mine', userId] : ['space', identifier(organizationId)];
      const target = `${prefix(scope, holder)}:${identifier(requestId)}`;
      if (!uuid.test(requestId) || scope === 'space' && /[.:;]/u.test(holder)) throw invalid('La demande de publication est invalide.');
      const digest = createHash('sha256').update(JSON.stringify([name, description, category, source, holder])).digest('hex');
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requirePublication(source, userId, organizationId, principal);
        const previous = statement.find.get(target);
        if (previous) {
          if (previous.owner_id !== userId || about(previous).digest !== digest) {
            throw new RequestError(409, 'template_request_changed', 'Cette tentative désigne un autre modèle.');
          }
          return { template: summary(previous, userId, principal, scope, organizationId ?? undefined), omitted: about(previous).omitted, created: false };
        }
        if (privateRound(source) || breakoutActive(source)) {
          throw new RequestError(409, 'template_private_round', 'Attendez la fin du mode privé ou du travail en groupes pour publier ce tableau.');
        }
        // Le poids se lit sans analyser le contenu : un tableau d’images lourdes occuperait le serveur pour finir refusé.
        const weight = statement.weight.get(source);
        if (weight.bytes > sourceBytes) throw new RequestError(413, 'template_too_large', phrase('Le contenu de ce tableau est trop lourd. Un modèle ne peut pas dépasser {max} Mo.', { max: megabytes(portableSceneLimits.bytes) }));
        if (weight.count > sourceObjects) {
          throw new RequestError(413, 'template_too_large', phrase('Ce tableau réunit trop d’objets. Un modèle en garde jusqu’à {max}.', { max: portableSceneLimits.objects }));
        }
        const { scene: { layouts, ...parts }, background, omitted } = capture(board);
        if (!parts.objects.length) throw invalid('Ce tableau n’a rien à publier.');
        if (parts.objects.length > portableSceneLimits.objects) {
          throw new RequestError(413, 'template_too_large', phrase('Ce tableau réunit {count} objets. Un modèle en garde jusqu’à {max}.', { count: parts.objects.length, max: portableSceneLimits.objects }));
        }
        const scene = wholeScene({ ...parts, ...portableTableFields(layouts) });
        const payload = JSON.stringify(scene);
        const bytes = Buffer.byteLength(payload);
        if (bytes > portableSceneLimits.bytes) throw new RequestError(413, 'template_too_large', phrase('Un modèle ne peut pas dépasser {max} Mo.', { max: megabytes(portableSceneLimits.bytes) }));
        requireRoom(scope, holder, userId, bytes);
        const time = new Date().toISOString();
        const { w, h } = sceneBounds(scene.objects);
        statement.insert.run(target, name, userId, time, time);
        statement.write.run(target, 'about', JSON.stringify({ description, category, objects: scene.objects.length, bytes, w, h, omitted, digest, boardId: source,
          ...(background && { background }), ...(board.organization_id && { organizationId: board.organization_id }) }));
        statement.write.run(target, 'scene', payload);
        if (organizationId !== null) record(organizationId, 'board.template_published', userId, board.organization_id ? source : null);
        else if (board.organization_id) record(board.organization_id, 'board.content_saved', userId, source);
        return { template: summary(statement.find.get(target), userId, principal, scope, organizationId ?? undefined), omitted, created: true };
      });
    },
    update(userId, sessionHash, id, input, principal) {
      const { rest, name, description, category } = details(requireRecord(input));
      if (Object.keys(rest).length) throw invalid('Le modèle à modifier est invalide.');
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const { row, organizationId, boardId } = managed(id, userId, principal);
        statement.rename.run(name, new Date().toISOString(), row.id);
        statement.write.run(row.id, 'about', JSON.stringify({ ...about(row), description, category }));
        if (organizationId && row.owner_id !== userId) recordManagement(organizationId, 'board.template_updated', userId, row, about(row).organizationId ? boardId : null);
        return { template: readable(id, userId, principal, { held: true }).template };
      });
    },
    remove(userId, sessionHash, id, principal) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        // Retirer sa propre copie ne montre rien : aucune preuve n’est demandée.
        const { row, organizationId, boardId } = managed(id, userId, principal, { prove: false, removing: true });
        const hidden = suspended(row);
        // Les clés étrangères demandent d’effacer le contenu avant sa ligne.
        statement.clear.run(row.id);
        statement.remove.run(row.id);
        // Retiré sans savoir lequel : le journal ne nomme pas non plus son tableau.
        const blind = row.owner_id !== userId && hidden;
        if (organizationId) recordManagement(organizationId, 'board.template_removed', userId, row, about(row).organizationId && !blind ? boardId : null);
        return { removed: true };
      });
    },
    favorite(userId, sessionHash, id, chosen, principal) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        // Un modèle disparu se retire encore des favoris.
        const wanted = chosen ? readable(id, userId, principal).template.id : identifier(id);
        const others = favorites(userId).filter(entry => entry !== wanted);
        const next = chosen ? [wanted, ...others].slice(0, templateLimits.favorites) : others;
        const target = favoritesId(userId);
        if (!statement.part.get('list', target)) {
          if (!chosen) return { favorite: false };
          const time = new Date().toISOString();
          statement.insert.run(target, 'Favoris', userId, time, time);
        }
        statement.write.run(target, 'list', JSON.stringify(next));
        return { favorite: chosen };
      });
    },
    /** Un tableau neuf, propriété de ce compte, avec le contenu du modèle. `origin` : adresse des liens internes. */
    createBoard(userId, sessionHash, id, input, principal, origin, language) {
      const { name, spaceId = null, organizationId = null, ...rest } = requireRecord(input);
      if (Object.keys(rest).length || spaceId !== null && organizationId !== null) throw invalid('Le tableau à créer est invalide.');
      const title = nameText(name, 'Le nom du tableau', 120);
      const place = { spaceId: spaceId === null ? undefined : identifier(spaceId), organizationId: organizationId === null ? undefined : identifier(organizationId) };
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const { payload, boardId, background, organizationId: from } = readable(id, userId, principal, { language });
        const { version, ...scene } = JSON.parse(payload());
        const board = createBoard(userId, title, scene, { ...place, sourceId: boardId, background, origin, principal });
        // Le contenu quitte l’espace : comme pour la bibliothèque, son journal le dit.
        if (from && board.organizationId !== from) record(from, 'board.content_saved', userId, null);
        return board;
      });
    },
  };
}
