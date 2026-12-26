import { createHash, randomUUID } from 'node:crypto';
import { isHiddenToolList, orderedTools } from './participant-tools.mjs';
import { invalid, requireRecord, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';

/**
 * Fiche d’animation d’un tableau : qui anime avec le propriétaire, quels outils restent aux participants, quel son
 * annonce la fin du minuteur.
 *
 * Deux versions du serveur se relaient sur la même base, et la nouvelle refuse de démarrer si le schéma diffère d’un
 * octet. La fiche tient donc dans une ligne close de `board_activities`. Son rang négatif l’empêche d’être prise pour
 * l’activité en cours, et `voting: false` l’écarte des activités comme des votes.
 */
export const facilitatorLimit = 50;
export const timerSounds = Object.freeze(['chime', 'bell', 'marimba', 'none']);
const defaultTimerSound = timerSounds[0];

const title = 'Réglages de l’animation';
const noResult = JSON.stringify({ responseCount: 0, entries: [] });
const fingerprint = scope => createHash('sha256').update(scope).digest('hex');

export function timerSoundInput(value) {
  if (!timerSounds.includes(value)) throw invalid('Ce son de fin n’existe pas.');
  return value;
}

export function facilitatorInput(value) {
  const { facilitator } = requireRecord(value);
  if (typeof facilitator !== 'boolean' || Object.keys(value).length !== 1) throw invalid('Le rôle d’animateur demandé est invalide.');
  return facilitator;
}

export function createFacilitation(db) {
  const stored = db.prepare(`SELECT b.owner_id AS ownerId, a.ordinal, json_extract(a.settings, '$.facilitation') AS sheet,
    coalesce((SELECT id FROM board_ownership_transfers WHERE board_id = b.id ORDER BY id DESC LIMIT 1), 0) AS transfer FROM boards b
    LEFT JOIN board_activities a ON a.board_id = b.id AND a.ordinal < 0 AND json_type(a.settings, '$.facilitation') = 'object'
    WHERE b.id = ? ORDER BY a.ordinal DESC LIMIT 1`);
  const insert = db.prepare(`INSERT INTO board_activities (ordinal, board_id, id, kind, prompt, settings, opened_at, closed_at, results)
    SELECT min(coalesce((SELECT ordinal FROM board_activities ORDER BY ordinal LIMIT 1), 0), 0) - 1, ?, ?, 'text', ?, ?, ?, ?, ?`);
  const update = db.prepare('UPDATE board_activities SET settings = ? WHERE ordinal = ?');
  const remove = db.prepare('DELETE FROM board_activities WHERE ordinal = ?');
  // Une portée d’écriture n’existe que pour un membre actif qui peut modifier le tableau.
  const scopes = db.prepare(`SELECT s.user_id AS userId, s.draft_scope AS scope FROM json_each(?) entry
    CROSS JOIN board_draft_scopes s ON s.board_id = ? AND s.user_id = entry.value`);

  /**
   * Une désignation vaut pour le propriétaire qui l’a faite, jusqu’à la prochaine transmission : elle tombe si une version
   * précédente transmet le tableau, même quand il revient ensuite à cette personne.
   */
  function read(boardId) {
    const { ownerId, ordinal, sheet, transfer } = stored.get(boardId) ?? {};
    const { owner, since, members, ...settings } = sheet ? JSON.parse(sheet) : {};
    return { ownerId, ordinal, transfer, ...settings, members: owner === ownerId && since === transfer && members ? members : {} };
  }

  function save(boardId, current, change) {
    const { ownerId, ordinal, transfer, members, tools, timerSound } = { ...current, ...change };
    const next = { ...(Object.keys(members).length && { owner: ownerId, since: transfer, members }), ...(tools && { tools }), ...(timerSound && { timerSound }) };
    if (!Object.keys(next).length) {
      if (typeof ordinal === 'number') remove.run(ordinal);
      return;
    }
    const settings = JSON.stringify({ voting: false, facilitation: next });
    if (typeof ordinal === 'number') return void update.run(settings, ordinal);
    const time = Date.now();
    insert.run(boardId, randomUUID(), title, settings, time, time, noResult);
  }

  /**
   * Personnes désignées qui ont gardé leur droit de modification depuis leur désignation. Un droit perdu puis rendu
   * donne une autre portée : le rôle ne revient jamais tout seul, même si une version précédente a fait le retrait.
   */
  function designated(boardId, members) {
    const ids = Object.keys(members);
    if (!ids.length) return [];
    return scopes.all(JSON.stringify(ids), boardId).filter(({ userId, scope }) => members[userId] === fingerprint(scope))
      .map(({ userId }) => userId);
  }

  function isDesignated(boardId, userId) {
    const { members } = read(boardId);
    return Object.hasOwn(members, userId) && designated(boardId, { [userId]: members[userId] }).length === 1;
  }

  return {
    /** `board` vient d’une lecture des droits de `userId` faite dans la même transaction. */
    canFacilitate: (board, userId) => board.role === 'owner' || board.role === 'editor' && isDesignated(board.id, userId),
    isDesignated,
    facilitators: boardId => new Set(designated(boardId, read(boardId).members)),
    /** Rend vrai si la désignation a changé. Les entrées sans effet sont retirées au passage. */
    designate(boardId, userId, scope, facilitator) {
      const sheet = read(boardId);
      const valid = designated(boardId, sheet.members);
      if (valid.includes(userId) === facilitator) return false;
      const members = Object.fromEntries(valid.filter(id => id !== userId).map(id => [id, sheet.members[id]]));
      if (facilitator) {
        if (valid.length >= facilitatorLimit) {
          throw new RequestError(409, 'facilitator_limit', phrase('Un tableau accepte {max} animateurs au plus.', { max: facilitatorLimit }));
        }
        members[userId] = fingerprint(scope);
      }
      save(boardId, sheet, { members });
      return true;
    },
    /** Retire ces personnes de la fiche, ou toutes si aucune n’est nommée. */
    forget(boardId, ...userIds) {
      const sheet = read(boardId);
      const members = userIds.length ? Object.fromEntries(Object.entries(sheet.members).filter(([id]) => !userIds.includes(id))) : {};
      if (Object.keys(members).length !== Object.keys(sheet.members).length) save(boardId, sheet, { members });
    },
    /** `change` transmet le tableau, dans la même transaction : ces deux personnes sortent de la fiche, les autres y restent. */
    transfer(boardId, people, change) {
      const { members } = read(boardId);
      change();
      const kept = Object.fromEntries(Object.entries(members).filter(([id]) => !people.includes(id)));
      if (Object.keys(members).length) save(boardId, read(boardId), { members: kept });
    },
    /** Outils masqués enregistrés avec cette version du réglage ; une version précédente a pu le changer sans la fiche. */
    hiddenTools(boardId, version) {
      const { tools } = read(boardId);
      return tools?.version === version && isHiddenToolList(tools.hidden) ? orderedTools(tools.hidden) : null;
    },
    saveHiddenTools(boardId, tools) {
      const sheet = read(boardId);
      if (tools || sheet.tools) save(boardId, sheet, { tools });
    },
    /** Son commun choisi ; rien tant que c’est celui d’origine. */
    timerSound(boardId) {
      const { timerSound } = read(boardId);
      return timerSounds.includes(timerSound) ? timerSound : undefined;
    },
    saveTimerSound(boardId, timerSound) {
      save(boardId, read(boardId), { timerSound: timerSound === defaultTimerSound ? undefined : timerSound });
    },
  };
}
