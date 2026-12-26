import { hasRichTextHighlights, projectEditableLabelFormat, type BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { t } from './i18n/text.ts';

/** Teintes claires : l’encre d’origine se lit sur chacune. */
export const highlightColors = [
  { label: t('Jaune'), value: '#ffe45c' },
  { label: t('Vert'), value: '#a8ec9c' },
  { label: t('Bleu'), value: '#9fd8ff' },
  { label: t('Rose'), value: '#ffb0d2' },
  { label: t('Orange'), value: '#ffc684' },
] as const;

let lastColor: string = highlightColors[0].value;

/** Dernière couleur choisie dans cette page : le raccourci la reprend. */
export const lastHighlight = () => lastColor;
export function rememberHighlight(color: string) { lastColor = color; }

/** Le raccourci pose la dernière couleur, ou l’enlève d’un passage qui la porte déjà en entier. */
export const toggledHighlight = (value: string | boolean) => typeof value === 'string' && value !== '' && value !== 'mixed' ? null : lastColor;

export const highlightShortcut = { keys: 'Control+Shift+H Meta+Shift+H', label: t('Ctrl / ⌘ + Maj + H') } as const;

/** Une disposition sans H latin garde la touche à sa place. */
export function isHighlightShortcut(event: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; key: string; code: string }) {
  return (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey
    && (event.key.toLowerCase() === 'h' || event.code === 'KeyH' && !/^[a-z]$/iu.test(event.key));
}

type FormattedCopy = { kind: 'create' | 'delete'; scene: { textFormats: { objectId: string; format: BoardLabelTextFormat }[] } };

/** Un contenu copié avant un retour du serveur à la version précédente se colle sans son surlignage, plutôt que d’être refusé. */
export function keepSavedHighlights<Copy extends FormattedCopy>(copy: Copy | undefined, supported: boolean): Copy | undefined {
  if (!copy || supported || copy.kind !== 'create' || !copy.scene.textFormats.some(({ format }) => hasRichTextHighlights(format))) return copy;
  return { ...copy, scene: { ...copy.scene, textFormats: copy.scene.textFormats.flatMap(({ objectId, format }) => {
    const base = projectEditableLabelFormat(format);
    return base ? [{ objectId, format: base }] : [];
  }) } };
}
