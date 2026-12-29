import { memo } from 'react';
import { readBoardChart } from '../board-chart-view';
import { boardDocumentPreview } from '../board-document-preview';
import { isCardDependency } from '../card-dependencies';
import { isCardMirror } from '../card-mirrors';
import { shownShape } from '../figure-shapes';
import { fileFormat, isFileTile } from '../files/file-tiles';
import { isMindMapNode } from '../mind-map';
import { objectBodyFill } from '../canvas-object-style';
import type { BoardObject, DrawnShape } from '../model';
import { dynamicStyleOf, shownTableName } from '../dynamic-table/dynamic-table.ts';
import { shapeOptions } from '../shape-options';
import { parseTableText } from '../table';
import { Icon, type IconName } from '../ui';
import { t, tc } from '../i18n/text.ts';

export const objectLabels: Record<BoardObject['type'], string> = {
  sticky: t('Post-it'), rect: t('Rectangle'), ellipse: t('Ellipse'), text: t('Texte'), pen: t('Tracé'), line: t('Ligne'), arrow: t('Flèche'), frame: t('Zone'), image: t('Image'), connector: t('Connecteur'), card: t('Carte'), table: tc('à cases', 'Tableau'), code: t('Bloc de code'), document: t('Document'), chart: t('Graphique'), video: t('Vidéo'),
};
export const objectIcons: Record<BoardObject['type'], IconName> = {
  sticky: 'note', rect: 'rectangle', ellipse: 'ellipse', text: 'text', pen: 'pen', line: 'connector', arrow: 'arrow', frame: 'frame', image: 'rectangle', connector: 'connector', card: 'note', table: 'boards', code: 'code', document: 'document', chart: 'chart', video: 'video',
};

export function isShape(object: BoardObject) {
  return object.type === 'rect' || object.type === 'ellipse';
}

export function shapeOf(object: BoardObject): DrawnShape {
  return shownShape(object) ?? (object.type === 'ellipse' ? 'ellipse' : 'rounded-rectangle');
}

export function objectLabel(object: BoardObject) {
  if (isMindMapNode(object)) return t('Nœud de carte mentale');
  if (isCardDependency(object)) return t('Dépendance de carte');
  if (isCardMirror(object)) return t('Carte synchronisée');
  return isShape(object) ? shapeOptions[shapeOf(object)] : isFileTile(object) ? t('Fichier {label}', { label: fileFormat(object).label }) : objectLabels[object.type];
}

/** Titre d’un tableau dynamique ; un tableau simple n’en a pas. */
function tableName(object: BoardObject) {
  const dynamic = dynamicStyleOf(object);
  return dynamic && shownTableName(dynamic);
}

/** Première cellule d’un tableau où se trouve le texte cherché : deux tableaux ne portent plus le même nom dans les résultats. */
function foundCell(object: BoardObject, found?: (text: string) => boolean) {
  return found && parseTableText(object.text).flat().find(cell => found(cell))?.trim();
}

export function objectRowLabel(object: BoardObject, found?: (text: string) => boolean) {
  const type = objectLabel(object);
  return object.type === 'image' && object.imageAlt != null ? object.imageAlt || t('Image décorative')
    : object.type === 'document' ? boardDocumentPreview(object).title
    : object.type === 'chart' ? readBoardChart(object)?.title.trim() || type
    : object.type === 'table' ? foundCell(object, found) || (tableName(object) ?? type) : object.text?.trim() || type;
}

/** Un objet trouvé : le choisir, ou le montrer sur le canevas. */
export const ObjectRow = memo(function ObjectRow({ object, selected, select, reveal, play, editorLabel, found, unavailableCopy }: {
  object: BoardObject; selected: boolean; select: (id: string) => void; reveal: (id: string) => void;
  /** Absent pour qui n’ouvre pas les fichiers du tableau. */
  play?: (object: BoardObject, trigger: HTMLElement) => void;
  editorLabel?: string;
  /** Pendant une recherche : ce texte y répond-il ? */
  found?: (text: string) => boolean;
  unavailableCopy?: boolean;
}) {
  const type = unavailableCopy ? '' : objectLabel(object);
  const label = objectRowLabel(object, unavailableCopy ? undefined : found);
  const canPlay = play !== undefined && object.type === 'video' && !!object.attachmentId;
  const file = isFileTile(object);
  return <li className={`outline-row${canPlay ? ' outline-video' : ''}`}>
    <button type="button" className={selected ? 'is-selected' : ''} onClick={() => select(object.id)}>
      <span className="outline-icon" style={object.type === 'sticky' && (object.fill || object.color) ? { backgroundColor: objectBodyFill(object) } : undefined}><Icon name={objectIcons[object.type]} size={16}/></span>
      <span className="outline-label"><strong>{label}</strong>{type && <span>{type}</span>}
        {editorLabel && <span>{t('Dernier éditeur\u00a0: {name}', { name: editorLabel })}</span>}</span>
      <Icon name="chevron" size={13}/>
    </button>
    <button type="button" className="outline-reveal" aria-label={t('Afficher {label} sur le canevas', { label })} title={t('Afficher sur le canevas')}
      onClick={() => reveal(object.id)}><Icon name="expand" size={14}/>{' '}{t('Voir')}</button>
    {canPlay && <button type="button" className="outline-play" aria-label={file ? t('Ouvrir {label}', { label }) : t('Lire la vidéo {label}', { label })} title={file ? t('Ouvrir {label}', { label }) : t('Lire {label}', { label })} onClick={event => play(object, event.currentTarget)}><Icon name={file ? 'document' : 'play'} size={16}/></button>}
  </li>;
});
