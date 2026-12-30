import type { PageArea } from '../pdf-page-tiles.ts';
import { fullPictureSides } from './largest-image.ts';
import { t } from '../i18n/text.ts';

export type ExportFormat = 'png' | 'pdf' | 'pptx' | 'pptx-editable' | 'svg' | 'csv' | 'json' | 'org-chart' | 'mermaid' | 'visio';
/** Tout le tableau, la sélection, une partie cadrée à la souris, ou le plan : une page par zone. */
export type ExportContent = 'board' | 'selection' | 'part' | 'zones';
export type ImageSize = 'normal' | 'high';
export type ImageFill = 'white' | 'board' | 'transparent';
export type ExportChoice = { format: ExportFormat; content: ExportContent; size: ImageSize; fill: ImageFill };

/** Ce que le tableau, les droits et la sélection permettent maintenant. `drawnSelection` : elle peut se dessiner, et pas seulement s’écrire en CSV. */
export type ExportOffer = { selection: number; drawnSelection: boolean; zones: number; slides: boolean; editable: boolean; diagram: boolean };

/** Côté le plus long et nombre de pixels par unité, au plus. La plus grande dépend de l’appareil. */
export const imageSize = (size: ImageSize) => size === 'normal' ? { side: 4_096, scale: 2 } : { side: fullPictureSides()[0], scale: 4 };

/** Dimensions d’une image : celles que la fenêtre annonce sont celles que le canevas dessine. */
export function rasterSize({ w, h }: Pick<PageArea, 'w' | 'h'>, side: number, scale: number) {
  const ratio = Math.min(scale, side / w, side / h);
  const pixels = (length: number) => Math.min(side, Math.max(1, Math.ceil(length * ratio)));
  return { scale: ratio, width: pixels(w), height: pixels(h) };
}

const formats: Record<ExportFormat, { label: string; hint: string; contents: readonly ExportContent[] }> = {
  png: { label: 'PNG', hint: t('Une image, à coller dans un message ou un document.'), contents: ['board', 'selection', 'part'] },
  pdf: { label: 'PDF', hint: t('Pour imprimer ou envoyer. Net jusqu’à un fort grossissement.'), contents: ['board', 'selection', 'part', 'zones'] },
  pptx: { label: 'PowerPoint', hint: t('Des diapositives en image, fidèles au tableau.'), contents: ['board', 'selection', 'part', 'zones'] },
  'pptx-editable': { label: t('PowerPoint modifiable'), hint: t('Une diapositive par zone, avec des textes, des formes, des images et des connecteurs que l’on peut retoucher.'), contents: ['zones'] },
  svg: { label: 'SVG', hint: t('Une image nette à toute taille, pour un logiciel de dessin.'), contents: ['board', 'selection', 'part'] },
  csv: { label: 'CSV', hint: t('Les textes, une ligne par objet, pour un tableur.'), contents: ['board', 'selection', 'part'] },
  json: { label: 'JSON', hint: t('Une copie de sauvegarde, à rouvrir avec « Importer » sur l’accueil.'), contents: ['board'] },
  'org-chart': { label: t('Organigramme (CSV)'), hint: t('Les rectangles et les liens sélectionnés, pour réimporter l’organigramme.'), contents: ['selection'] },
  mermaid: { label: 'Mermaid', hint: t('Les formes et les liens sélectionnés, ou une branche de carte mentale complète. Places et couleurs sont recalculées à l’import.'), contents: ['selection'] },
  visio: { label: 'Visio', hint: t('Les formes simples et les liens droits ou coudés sélectionnés, modifiables.'), contents: ['selection'] },
};
const allFormats = Object.keys(formats) as ExportFormat[];

export const formatLabel = (format: ExportFormat) => formats[format].label;
export const formatHint = (format: ExportFormat) => formats[format].hint;
export const sizedFormat = (format: ExportFormat) => format === 'png';
export const filledFormat = (format: ExportFormat) => format === 'png' || format === 'pdf' || format === 'pptx';

export function offeredContents(format: ExportFormat, offer: ExportOffer): ExportContent[] {
  return formats[format].contents.filter(content => content === 'selection'
    ? offer.selection > 0 && (format === 'csv' || offer.drawnSelection) : content === 'zones' ? offer.zones > 0 : true);
}

export function offeredFormats(offer: ExportOffer): ExportFormat[] {
  return allFormats.filter(format => {
    if (format === 'pptx' && !offer.slides || format === 'pptx-editable' && !offer.editable) return false;
    if ((format === 'org-chart' || format === 'mermaid' || format === 'visio') && !offer.diagram) return false;
    return offeredContents(format, offer).length > 0;
  });
}

/** Ramène un choix à ce qui est possible : rien n’est exporté qu’on n’ait lu à l’écran. */
export function possibleChoice(choice: ExportChoice, offer: ExportOffer): ExportChoice {
  const format = offeredFormats(offer).includes(choice.format) ? choice.format : 'png';
  const contents = offeredContents(format, offer);
  return {
    ...choice, format,
    content: contents.includes(choice.content) ? choice.content : contents[0],
    fill: choice.fill === 'transparent' && format !== 'png' ? 'white' : choice.fill,
  };
}

/** Choix à l’ouverture : une sélection demandée l’emporte sur un dernier format qui ne sait pas la porter. */
export function openingChoice(kept: ExportChoice, opening: Partial<ExportChoice> | undefined, offer: ExportOffer): ExportChoice {
  const choice = { ...kept, ...opening };
  return choice.content === 'selection' && !offeredContents(choice.format, offer).includes('selection') ? { ...choice, format: 'png' } : choice;
}

/** La sélection voulue n’existe plus : la fenêtre le dit, au lieu d’élargir l’export à tout le tableau. */
export function lostSelection({ format, content }: ExportChoice, offer: ExportOffer) {
  return content === 'selection' && formats[format].contents.includes('selection') && !offeredContents(format, offer).includes('selection');
}

/** Nom de la commande, qui dit le contenu et le format : c’est aussi celui de la palette d’actions. */
export function exportCommand(format: ExportFormat, content: ExportContent, framesOnly = false): string {
  if (format === 'json') return t('Exporter le tableau (JSON)');
  if (format === 'org-chart') return t('Exporter l’organigramme en CSV');
  const { label } = formats[format];
  if (format === 'pptx-editable') return t('Exporter en {label}', { label });
  if (content === 'zones') return t('Exporter les zones en {label}', { label });
  if (content === 'part') return t('Exporter cette partie en {label}', { label });
  if (content === 'selection') return format === 'pdf' && framesOnly ? t('Exporter les zones sélectionnées en PDF') : t('Exporter la sélection en {label}', { label });
  return t('Exporter en {label}', { label });
}

const storageKey = 'canevif-export';
const firstChoice: ExportChoice = { format: 'png', content: 'board', size: 'normal', fill: 'white' };

/** Dernier choix de ce navigateur. Une sélection ou une partie cadrée ne valent que pour leur tableau : elles ne reviennent pas. */
export function readExportChoice(): ExportChoice {
  try {
    const { format, content, size, fill } = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    return {
      format: allFormats.includes(format) ? format : firstChoice.format,
      content: content === 'zones' ? content : firstChoice.content,
      size: size === 'high' ? size : firstChoice.size,
      fill: fill === 'board' || fill === 'transparent' ? fill : firstChoice.fill,
    };
  } catch { return firstChoice; }
}

export function keepExportChoice({ format, content, size, fill }: ExportChoice) {
  try { localStorage.setItem(storageKey, JSON.stringify({ format, content, size, fill })); }
  catch { /* Navigation privée ou stockage plein : la fenêtre s’ouvrira sur le premier choix. */ }
}
