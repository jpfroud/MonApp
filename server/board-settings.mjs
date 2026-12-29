import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';
import { visitorThemes } from './visitor-identity.mjs';

/**
 * Réglages communs d’un tableau : `{ version, avatars, linkContent, editorsInvite, animatorsShown }`.
 * `avatars` : thème des avatars de visiteurs ; `linkContent` : une adresse collée devient une carte ; `editorsInvite` : un éditeur peut inviter ;
 * `animatorsShown` : un visiteur en lecture voit le nom des animateurs présents, eux seuls, et peut les suivre.
 *
 * Le schéma SQLite est figé : ils occupent une ligne masquée de `board_objects`, comme les étiquettes (`board-tags.mjs`).
 * Une version plus ancienne garde la ligne sans la voir, et montre les réglages d’origine.
 */
export const boardSettingsRow = ':settings';
const defaults = { avatars: 'animals', linkContent: true, editorsInvite: true, animatorsShown: false };
const switches = ['linkContent', 'editorsInvite', 'animatorsShown'];
const isTheme = value => typeof value === 'string' && Object.hasOwn(visitorThemes, value);

export function isBoardSettings(value) {
  return Boolean(value && typeof value === 'object' && Number.isSafeInteger(value.version) && value.version >= 0
    && isTheme(value.avatars) && typeof value.linkContent === 'boolean'
    && ['editorsInvite', 'animatorsShown'].every(field => value[field] === undefined || typeof value[field] === 'boolean')); // Absents d’un serveur plus ancien.
}

export function boardSettingsInput(value) {
  const { expectedVersion, draftScope, ...settings } = requireRecord(value);
  const fields = Object.keys(settings);
  if (!fields.length || fields.some(field => field !== 'avatars' && !switches.includes(field)) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0
    || settings.avatars !== undefined && !isTheme(settings.avatars)
    || switches.some(field => settings[field] !== undefined && typeof settings[field] !== 'boolean')) throw invalid('Les réglages du tableau sont invalides.');
  return { settings, expectedVersion, draftScope: identifier(draftScope) };
}

export function createBoardSettings(db, { transaction, requireWriteBoard, invitesClosed }) {
  const select = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ?');
  const save = db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1)
    ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`);

  function stored(boardId) {
    const row = select.get(boardId, boardSettingsRow);
    return row && JSON.parse(row.payload);
  }

  function visible(stored) {
    // Un thème ajouté par une version plus récente se lit ici comme le thème d’origine.
    return { version: stored?.version ?? 0, avatars: isTheme(stored?.avatars) ? stored.avatars : defaults.avatars, linkContent: stored?.linkContent ?? defaults.linkContent, editorsInvite: stored?.editorsInvite ?? defaults.editorsInvite,
      animatorsShown: stored?.animatorsShown ?? defaults.animatorsShown };
  }

  const read = boardId => visible(stored(boardId));

  return {
    read,
    /** Un duplicata garde les réglages de sa source, comme son fond ; sa version repart de un. */
    copying(sourceId) {
      const source = stored(sourceId);
      return targetId => source && save.run(targetId, boardSettingsRow, JSON.stringify({ ...source, version: 1 }));
    },
    update(boardId, userId, { settings, expectedVersion, draftScope }, principal) {
      return transaction(() => {
        const board = requireWriteBoard(boardId, userId, draftScope, principal);
        if (board.role !== 'owner') throw new RequestError(403, 'forbidden', 'Seul le propriétaire peut changer les réglages du tableau.');
        const previous = stored(boardId);
        const current = visible(previous);
        if (current.version !== expectedVersion) throw new RequestError(409, 'board_settings_changed', 'Les réglages du tableau ont changé. Vérifiez-les, puis enregistrez de nouveau.');
        if (Object.entries(settings).every(([field, value]) => current[field] === value)) return { settings: current, changed: false, avatarsChanged: false };
        // Un thème inconnu ici reste écrit tel quel tant que personne n’en choisit un autre.
        const next = { ...current, ...previous, ...settings, version: current.version + 1 };
        save.run(boardId, boardSettingsRow, JSON.stringify(next));
        if (settings.editorsInvite === false) invitesClosed(boardId);
        return { settings: visible(next), changed: true, avatarsChanged: visible(next).avatars !== current.avatars };
      });
    },
  };
}
