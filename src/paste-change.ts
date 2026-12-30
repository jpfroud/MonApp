import type { BoardObject } from './model';
import { placeExternalBoardPaste, type ExternalBoardPaste, type ExternalPasteKind, type ExternalPasteMode } from './external-board-paste.ts';
import { t } from './i18n/text.ts';

/** Collage que l’on vient de poser. Son texte d’origine ne vit que dans cette page, tant que la sélection ne change pas. */
export type PastedForm = {
  plan: ExternalBoardPaste;
  kind: ExternalPasteKind;
  /** Zone d’atelier où le collage a été posé. */
  frame?: BoardObject;
  objects: readonly BoardObject[];
};
export type PasteChangeStep = { plan: ExternalBoardPaste; frame?: BoardObject; from: ExternalPasteKind; to: ExternalPasteKind };

const names: readonly (readonly [ExternalPasteKind, string])[] = [
  ['block', t('Un seul paragraphe')],
  ['row-notes', t('Plusieurs post-it')],
  ['cell-notes', t('Un post-it par cellule')],
  ['paragraphs', t('Plusieurs paragraphes')],
];

/** Formes proposées après coup. Le tableau se choisit dans la fenêtre de collage ; une annulation y ramène. */
export function pasteForms({ modes, refused }: ExternalBoardPaste) {
  return names.flatMap(([kind, label]): { kind: ExternalPasteKind; label: string; mode?: ExternalPasteMode }[] => {
    const mode = modes.find(candidate => candidate.kind === kind);
    if (mode) return [{ kind, label, mode }];
    const reason = refused.find(candidate => candidate.kind === kind)?.reason;
    return reason ? [{ kind, label: `${label} (${reason})` }] : [];
  });
}

/** Déplacer un collage ou en régler l’espacement ne change ni son texte ni son style. */
const layoutFields = new Set<string>(['x', 'y', 'frameParentId'] satisfies (keyof BoardObject)[]);

/**
 * `undone` donne la valeur que l’annulation d’un réglage laisse sur l’objet. Elle est écrite en clair, même quand l’objet posé
 * n’en portait pas : un réglage annulé vaut un réglage jamais posé.
 */
export function pasteUntouched(laid: BoardObject, current: BoardObject | undefined, undone: (field: string) => unknown = () => undefined) {
  if (!current) return false;
  // Un réglage remis à zéro vaut un réglage jamais posé.
  const [before, after] = [laid, current].map(object => new Map(Object.entries(object).filter(([, value]) => value != null && value !== false)));
  // La hauteur d’un texte s’ajuste toute seule à son contenu.
  const same = (first: unknown, second: unknown) => JSON.stringify(first) === JSON.stringify(second);
  return [...new Set([...before.keys(), ...after.keys()])].every(key => layoutFields.has(key) || key === 'h' && laid.type === 'text'
    || same(after.get(key), before.get(key)) || after.has(key) && same(after.get(key), undone(key)));
}

/** Pose le même texte sous une autre forme, au coin haut gauche de celle qu’elle remplace. */
export function placePastedForm(mode: ExternalPasteMode, current: readonly BoardObject[], color: string, frame?: BoardObject,
  fit?: (object: BoardObject) => number, textWidth?: number) {
  const { bounds: { w, h } } = placeExternalBoardPaste(mode, { x: 0, y: 0 }, color, frame, fit, textWidth);
  const left = Math.min(...current.map(object => object.x));
  const top = Math.min(...current.map(object => object.y));
  return placeExternalBoardPaste(mode, { x: left + w / 2, y: top + h / 2 }, color, frame, fit, textWidth);
}
