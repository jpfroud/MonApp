import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { applyOperation, type BoardObject, type BoardOperation } from '../model';
import { workshopToolUnavailable } from '../facilitation/participant-limits';
import { t } from '../i18n/text.ts';

/** `h` : hauteur d’une zone de texte, enregistrée avec le contenu qui la fixe. */
export type VisitorLabel = { text: string | null; format: BoardLabelTextFormat | null; h?: number };
export type VisitorTextEdit = { kind: 'text'; objectId: string; before: VisitorLabel; after: VisitorLabel };
export type VisitorPatch = Extract<BoardOperation, { kind: 'update' }>['patch'];
/** Un geste du canevas, tel qu’un membre le produit, ou un texte mis en forme. */
export type VisitorEdit = Exclude<BoardOperation, { kind: 'create' }> | VisitorTextEdit
  | { id: string; kind: 'create'; object: BoardObject; format?: BoardLabelTextFormat };
export type VisitorHistoryHeads = { undo: string | null; redo: string | null };
export type VisitorEditReceipt = { operationId: string; revision: number; objects: [string, number][]; history: VisitorHistoryHeads };
export interface VisitorScene { objects: BoardObject[]; formats: ReadonlyMap<string, BoardLabelTextFormat> }

/** Même plafond que le serveur : un geste plus long part en plusieurs fois, sauf s’il doit rester entier. */
export const visitorEditLimit = 200;
const keepsNull = new Set(['frameParentId', 'mindMapParentId', 'groupId']);

export const editedObject = (edit: VisitorEdit) => edit.kind === 'create' ? edit.object.id : edit.objectId;

function withoutClearedFields(object: BoardObject, patch: object): BoardObject {
  const cleared = Object.entries(patch).filter(([field, value]) => value === null && !keepsNull.has(field)).map(([field]) => field);
  if (!cleared.length) return object;
  return Object.fromEntries(Object.entries(object).filter(([field]) => !cleared.includes(field))) as unknown as BoardObject;
}

export function projectVisitorEdits(scene: VisitorScene, edits: readonly VisitorEdit[]): VisitorScene {
  if (!edits.length) return scene;
  // Un objet absent garde sa place vide : les rangs restent justes d’un geste à l’autre.
  const objects: (BoardObject | undefined)[] = [...scene.objects];
  const places = new Map(scene.objects.map(({ id }, place) => [id, place]));
  let formats: Map<string, BoardLabelTextFormat> | undefined;
  const writable = () => formats ??= new Map(scene.formats);
  for (const edit of edits) {
    if (edit.kind === 'create') {
      if (places.has(edit.object.id)) continue;
      places.set(edit.object.id, objects.push(edit.object) - 1);
      if (edit.format) writable().set(edit.object.id, edit.format);
      continue;
    }
    const place = places.get(edit.objectId);
    const object = place === undefined ? undefined : objects[place];
    if (place === undefined || !object) continue;
    if (edit.kind === 'delete') {
      objects[place] = undefined;
      places.delete(edit.objectId);
    } else if (edit.kind === 'text') {
      const { text, format, h } = edit.after;
      objects[place] = { ...object, text: text ?? undefined, ...(h !== undefined && { h }) };
      if (format) writable().set(edit.objectId, format);
      else writable().delete(edit.objectId);
    } else objects[place] = withoutClearedFields(applyOperation([object], edit)[0], edit.patch);
  }
  return { objects: objects.filter(object => object !== undefined), formats: formats ?? scene.formats };
}

/**
 * Traduit un geste pour le serveur. Chaque champ part avec la valeur que cette page a lue en dernier : le serveur refuse
 * ce qui a changé entre-temps. Rend l’identifiant d’un objet absent ou protégé quand le geste ne peut plus partir.
 */
export function visitorEditOperations(edits: readonly VisitorEdit[], { objects }: VisitorScene, generations: ReadonlyMap<string, number>):
  { operations: object[] } | { unavailable: string } {
  const byId = new Map(objects.map(object => [object.id, object]));
  const operations: object[] = [];
  for (const edit of edits) {
    if (edit.kind === 'create') {
      operations.push({ kind: 'create', object: edit.object, ...(edit.format && { format: edit.format }) });
      continue;
    }
    const { objectId } = edit;
    const object = byId.get(objectId);
    const createdRevision = generations.get(objectId);
    if (!object || createdRevision === undefined) return { unavailable: objectId };
    if (edit.kind === 'delete') operations.push({ kind: 'delete', objectId, createdRevision });
    else if (edit.kind === 'text') {
      const { before, after } = edit;
      operations.push({ kind: 'text', objectId, createdRevision, expected: { text: before.text, format: before.format }, ...after });
    } else {
      const { frameParentId, ...patch } = edit.patch;
      const values = new Map<string, unknown>(Object.entries(object));
      const expected = Object.fromEntries(Object.keys(patch).map(field => [field,
        field === 'text' && edit.expectedText !== undefined ? edit.expectedText : values.get(field) ?? null]));
      if (!Object.keys(patch).length) {
        // Le serveur décide de la zone d’après la position : elle accompagne la proposition.
        Object.assign(patch, { x: object.x, y: object.y });
        Object.assign(expected, { x: object.x, y: object.y });
      }
      operations.push({ kind: 'update', objectId, createdRevision, expected, patch, ...(frameParentId !== undefined && { frameParentId }) });
    }
  }
  return { operations };
}

const messages = new Map(Object.entries({
  visitor_edit_changed: t('Un objet vient de changer. Vérifiez sa version actuelle avant de recommencer.'),
  visitor_edit_unavailable: t('Cet objet n’est plus sur le tableau.'),
  object_replaced: t('Cet objet a été remplacé. Reprenez à partir de sa version actuelle.'),
  object_locked: t('Cet objet est verrouillé.'),
  visitor_edit_protected: t('Cet objet est protégé pendant votre visite.'),
  visitor_edit_refused: t('Cette modification n’est pas ouverte aux visiteurs.'),
  visitor_edit_referenced: t('Un commentaire ou un autre objet dépend encore de cet objet.'),
  visitor_edit_bounds: t('Déposez l’objet entièrement dans le canevas.'),
  workshop_tool_restricted: workshopToolUnavailable,
  visitor_connector_anchor_unavailable: t('Cette extrémité n’est plus disponible.'),
  visitor_private_workshop: t('La contribution par lien reprend à la fin de l’atelier privé.'),
  visitor_board_full: t('Ce tableau a atteint la taille prévue pour ses visiteurs. Supprimez du contenu, puis recommencez.'),
  visitor_link_full: t('Ce lien a enregistré tout ce qu’il pouvait. Demandez un nouveau lien à la personne qui partage le tableau.'),
  visitor_table_cells: t('Les colonnes ou les cellules de ce tableau ont un format : elles se modifient avec un compte.'),
  rich_cell_edit_required: t('Ce tableau contient des cellules mises en forme : il reste en place pendant votre visite.'),
  visitor_edit_unrecoverable: t('Supprimez moins d’objets à la fois : au-delà, la suppression ne pourrait pas être annulée.'),
  visitor_history_conflict: t('Cette action ne peut plus être reprise : un objet a changé depuis.'),
  visitor_rich_text_read_only: t('Ce texte contient un lien : seul son style peut changer pendant la visite.'),
  synced_copy_read_only: t('Cet objet est lié à un autre tableau : il reste en lecture seule.'),
  grid_area_managed: t('Cet objet est rangé dans un tableau : son animateur le déplace.'),
  frame_move_incomplete: t('Cette zone contient un objet protégé et ne peut pas être déplacée.'),
  frame_has_children: t('Cette zone contient encore des objets.'),
  presentation_outline_step_hidden: t('Une étape est masquée ici. Seules les personnes qui animent le tableau peuvent la supprimer ou en sortir un objet.'),
  body_too_large: t('Cet envoi est trop volumineux.'),
}));

/** Supprimer soi-même du contenu effacerait ce qu’on veut rétablir, ou passerait devant ce qu’on veut annuler. */
const historyFull = t('Ce tableau a atteint la taille prévue pour ses visiteurs. Cette action pourra être reprise quand une autre personne aura supprimé du contenu.');

export const visitorRefusal = (code: string | undefined, resumes = false) =>
  (code && (resumes && code === 'visitor_board_full' ? historyFull : messages.get(code))) ?? t('Cette modification n’a pas été enregistrée.');
