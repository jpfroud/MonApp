import { createContext } from 'react';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { canvasInk } from '../canvas-object-style';
import { boardRichTextLinks } from '../board-rich-text-links';
import { caretValue, selectedListState, selectedValue, type BaseMarks, type FormatControl, type ListKind, type TextInkAppearance, type TextSelection } from '../board-rich-text-marks';
import { applyBoardRichTextSelectionLink, applyBoardRichTextSelectionStyle, type BoardRichTextSelectionPatch } from '../board-rich-text-selection';
import { t } from '../i18n/text.ts';

/** Lien du passage visé, observé à l’ouverture du formulaire. */
export type TextLink = {
  address: string;
  removable: boolean;
  disabled: boolean;
  /** Renvoie le motif d’un refus. */
  save: (href: string | null) => string | undefined | Promise<string | undefined>;
};

/** Ce que règlent les commandes de texte : un passage en cours de saisie, un libellé entier ou une sélection d’objets. */
export type TextTarget = {
  value: (control: FormatControl) => string | boolean;
  supports: (control: FormatControl) => boolean;
  disabled: boolean;
  /** Une confirmation est attendue : la commande partira ensuite. */
  busy?: boolean;
  apply: (patch: BoardRichTextSelectionPatch) => void;
  ink?: TextInkAppearance;
  lists?: { state: (kind: ListKind) => boolean | 'mixed'; toggle: (kind: ListKind) => void };
  link?: TextLink;
};

export type TextEditing = {
  objectId: string;
  target?: TextTarget;
  focus: () => void;
  commit: () => void;
};

export const TextEditingContext = createContext<TextEditing | undefined>(undefined);

const styleRefusal = (reason: string) => reason === 'invalid-selection' ? t('Sélectionnez des caractères entiers.')
  : t('Cette mise en forme dépasse les limites du texte.');

export type RichPassage = { text: string; format: BoardLabelTextFormat | null; selection: TextSelection };

export function richTextTarget({ text, format, selection, base = {}, typing, disabled, ink, highlights = false, change, setTyping, toggleList, changeLink, report }: RichPassage & {
  base?: BaseMarks;
  /** Style choisi sans passage sélectionné, appliqué à la prochaine frappe. */
  typing?: BoardRichTextSelectionPatch;
  disabled: boolean;
  ink?: TextInkAppearance;
  highlights?: boolean;
  change: (format: BoardLabelTextFormat | null) => void;
  setTyping?: (patch: BoardRichTextSelectionPatch) => void;
  toggleList?: (kind: ListKind) => void;
  changeLink?: (previous: RichPassage, format: BoardLabelTextFormat | null) => boolean | Promise<boolean>;
  report: (message: string) => void;
}): TextTarget {
  const range = selection.start < selection.end;
  const links = changeLink ? boardRichTextLinks(text, format) : [];
  const linked = links.find(link => range ? link.start <= selection.start && selection.end <= link.end
    : link.start <= selection.start && selection.start <= link.end);
  const span = range ? selection : linked && { start: linked.start, end: linked.end };
  return {
    disabled: disabled || !range && !setTyping,
    supports: control => control !== 'highlight' || highlights,
    value: control => range ? selectedValue(format, base, selection, control)
      : caretValue(format, base, selection.start, control, typing),
    apply(chosen) {
      if (disabled) return;
      // Une couleur portée par l’objet reviendrait sous le passage : l’encre d’origine s’écrit alors en clair.
      const patch = chosen.color === null && base.color ? { ...chosen, color: canvasInk } : chosen;
      if (!range) { setTyping?.(patch); return; }
      const result = applyBoardRichTextSelectionStyle(text, format, selection, patch);
      if (result.ok) change(result.format);
      else report(styleRefusal(result.reason));
    },
    ink,
    lists: toggleList && { state: kind => selectedListState(format, text, selection, kind), toggle: toggleList },
    link: changeLink && {
      address: linked?.href ?? '',
      removable: Boolean(span && links.some(link => link.start < span.end && link.end > span.start)),
      disabled: disabled || !span,
      async save(href) {
        if (!span) return t('Sélectionnez le texte à lier.');
        const result = applyBoardRichTextSelectionLink(text, format, span, href);
        if (!result.ok) return result.reason === 'invalid-selection' ? t('Sélectionnez des caractères entiers.') : t('Ce lien dépasse les limites du texte.');
        const answer = changeLink({ text, format, selection }, result.format);
        if (typeof answer === 'boolean') return answer ? undefined : t('Le texte a changé. Sélectionnez de nouveau le passage.');
        return await answer.catch(() => false) ? undefined
          : t('L’enregistrement du lien n’a pas été confirmé. Relisez le texte avant de réessayer.');
      },
    },
  };
}

/** Style simple d’un ou de plusieurs objets : seuls les réglages renseignés sont proposés, « mixed » signale des valeurs différentes. */
export function styledTextTarget({ busy, ink, apply, ...values }: Partial<Record<FormatControl, string | boolean>> & Pick<TextTarget, 'busy' | 'ink'> & {
  apply: (patch: BoardRichTextSelectionPatch) => unknown;
}): TextTarget {
  return { busy, ink, disabled: false, supports: control => values[control] !== undefined, value: control => values[control] ?? '', apply: patch => { apply(patch); } };
}
