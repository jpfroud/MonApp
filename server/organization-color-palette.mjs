import { accountColorPaletteInput } from './account-color-palette.mjs';
import { RequestError } from './validation.mjs';

const none = Object.freeze({ colors: [], revision: 0 });

/**
 * Les couleurs d’un espace, rangées par qui l’administre et proposées dans les sélecteurs de ses tableaux.
 * Contrat facultatif absent : ni réglage, ni couleur proposée.
 */
export function createOrganizationColorPalette(db, { transaction, installed, organizations, requireCurrentSession, requireBoard, canEdit, recordEvent }) {
  const statements = new Map();
  const run = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  function current(organizationId) {
    const row = run('SELECT colors, revision FROM organization_color_palettes WHERE organization_id = ?').get(organizationId);
    return row ? { colors: JSON.parse(row.colors), revision: row.revision } : none;
  }
  function requireInstalled() {
    if (!installed()) throw new RequestError(404, 'not_found', 'Ressource introuvable.');
  }
  function authorize(organizationId, principal) {
    requireInstalled();
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    organizations.requireMembership(organizationId, principal.accountId, principal, 'administrator');
  }

  return {
    /** Vrai si le tableau a un espace dont les couleurs peuvent être demandées. */
    offered: boardId => installed() && Boolean(organizations.boardScope(boardId)),
    /** Pour qui écrit dans le tableau, invité compris. L’espace est celui du tableau, jamais un choix de l’appelant. */
    forBoard(boardId, userId, principal) {
      return transaction(() => {
        requireInstalled();
        requireBoard(boardId, userId, canEdit, principal);
        const scope = organizations.boardScope(boardId);
        return scope ? current(scope.organization_id).colors : [];
      }, 'DEFERRED');
    },
    read(organizationId, principal) {
      return transaction(() => {
        authorize(organizationId, principal);
        return current(organizationId);
      }, 'DEFERRED');
    },
    change(organizationId, principal, input) {
      const { colors, revision } = accountColorPaletteInput(input);
      return transaction(() => {
        authorize(organizationId, principal);
        const previous = current(organizationId);
        if (previous.revision !== revision) {
          throw new RequestError(409, 'color_palette_changed', 'Les couleurs de l’espace ont changé. Vérifiez-les avant d’enregistrer de nouveau.');
        }
        const serialized = JSON.stringify(colors);
        if (serialized === JSON.stringify(previous.colors)) return previous;
        run(`INSERT INTO organization_color_palettes (organization_id, revision, colors) VALUES (?, ?, ?)
          ON CONFLICT (organization_id) DO UPDATE SET revision = excluded.revision, colors = excluded.colors`).run(organizationId, revision + 1, serialized);
        recordEvent(organizationId, { type: 'organization.color_palette.changed', actorId: principal.accountId });
        return { colors, revision: revision + 1 };
      });
    },
  };
}
