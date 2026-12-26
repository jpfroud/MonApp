import { canvasInk, ownInk } from '../canvas-object-style';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { toggleBoardRichTextList } from '../board-rich-text-list-edit';
import type { FormatControl, TextInkAppearance } from '../board-rich-text-marks';
import { applyBoardRichTextSelectionLink, applyBoardRichTextSelectionStyle, type BoardRichTextSelectionPatch } from '../board-rich-text-selection';
import type { BoardObject } from '../model';
import { richTextTarget, type TextTarget } from './text-target';
import { t } from '../i18n/text.ts';

export type LabelStyle = Partial<Pick<BoardObject, 'fontWeight' | 'fontStyle' | 'textColor'>>;

/** Libellé d’un objet sélectionné, sans saisie en cours. */
export type LabelSource = {
  object: BoardObject;
  text: string;
  format: BoardLabelTextFormat | null;
  ink: TextInkAppearance;
  lists: boolean;
  links: boolean;
  /** Le surlignage se garde ; absent, il n’est pas proposé. */
  highlights?: boolean;
  unavailable: boolean;
  report: (message: string) => void;
  /** Recalcule la mise en forme depuis le dernier texte confirmé, puis l’enregistre. */
  edit: (change: (text: string, format: BoardLabelTextFormat | null) => BoardLabelTextFormat | null | undefined) => Promise<boolean>;
};

const styleFields: Partial<Record<FormatControl, (value: BoardRichTextSelectionPatch) => LabelStyle>> = {
  bold: ({ bold }) => ({ fontWeight: bold ? 'bold' : 'normal' }),
  italic: ({ italic }) => ({ fontStyle: italic ? 'italic' : 'normal' }),
  color: ({ color }) => color === undefined ? {} : { textColor: color ?? canvasInk },
};

export function labelStylePatch(patch: BoardRichTextSelectionPatch): LabelStyle {
  return Object.assign({}, ...(Object.keys(patch) as FormatControl[]).map(control => styleFields[control]?.(patch)));
}

const refusal = t('Ce changement ne peut pas conserver la mise en forme du texte.');

/** Libellé entier : un style simple reste sur l’objet tant qu’aucun passage ne porte le même réglage. */
export function labelTextTarget({ object, text, format, ink, lists, links, highlights, unavailable, report, edit }: LabelSource,
  update: (patch: LabelStyle) => void): TextTarget {
  const own = ownInk(object);
  const base = { bold: object.fontWeight === 'bold', italic: object.fontStyle === 'italic', color: own?.toLowerCase() };
  const whole = { start: 0, end: text.length };
  const shown = richTextTarget({ text, format, selection: whole, base, disabled: unavailable, ink, change: () => {}, report,
    toggleList: lists && text ? () => {} : undefined, changeLink: links && text ? () => false : undefined });
  const marked = (control: FormatControl) => !!format?.label.runs?.some(run => run[control] !== undefined);

  return { ...shown, disabled: unavailable,
    // Sans texte, seuls les réglages portés par l’objet ont un effet sur la prochaine saisie.
    supports: control => control === 'highlight' ? Boolean(highlights && text) : Boolean(text) || control in styleFields,
    apply(patch) {
      if (unavailable) return;
      const controls = Object.keys(patch) as FormatControl[];
      if (patch.color === null) {
        // L’encre automatique s’écrit en clair : le serveur ne sait pas effacer celle de l’objet.
        // Avec des passages colorés, elle s’écrit sur le texte entier : une seule écriture, donc une seule annulation.
        if (own && marked('color')) patch = { ...patch, color: canvasInk };
        else if (own) update({ textColor: canvasInk });
        if (controls.length === 1 && !marked('color')) return;
      }
      if (controls.every(control => control in styleFields && !marked(control))) { update(labelStylePatch(patch)); return; }
      void edit((current, currentFormat) => {
        const result = applyBoardRichTextSelectionStyle(current, currentFormat, { start: 0, end: current.length }, patch);
        if (result.ok) return result.format;
        report(refusal);
      });
    },
    lists: shown.lists && { state: shown.lists.state, toggle(kind) {
      if (unavailable) return;
      void edit((current, currentFormat) => {
        const result = toggleBoardRichTextList(current, currentFormat, { start: 0, end: current.length }, kind);
        if (result.ok) return result.format;
        report(t('Ce changement ne peut pas conserver la structure de la liste.'));
      });
    } },
    link: shown.link && { ...shown.link, async save(href) {
      let reason = t('L’enregistrement du lien n’a pas été confirmé. Relisez le texte avant de réessayer.');
      const saved = await edit((current, currentFormat) => {
        if (current !== text) { reason = t('Le texte a changé. Relisez-le avant d’y placer un lien.'); return; }
        const result = applyBoardRichTextSelectionLink(current, currentFormat, whole, href);
        if (result.ok) return result.format;
        reason = t('Ce lien dépasse les limites du texte.');
      });
      return saved ? undefined : reason;
    } },
  };
}
