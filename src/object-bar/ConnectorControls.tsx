import { RotateCcw } from 'lucide-react';
import { canonicalFillColor } from '../canvas-object-style';
import { connectionStyle } from '../connection-line';
import type { BoardObject } from '../model';
import ColorControl from './ColorControl';
import { EndControl, LabelPlaceControl, PatternControl, RouteControl, WidthControl } from './LineControls';
import { BarAction, BarGroup } from './ObjectBar';

export type ConnectionAppearancePatch = Partial<Pick<BoardObject, 'stroke' | 'strokeWidth' | 'lineRoute' | 'linePattern'
  | 'lineStartArrow' | 'lineEndArrow' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'textColor'>> & { labelPosition?: number | null };

/** Trajet, trait et extrémités d’un connecteur ; une liaison de carte mentale garde le trajet de sa carte. */
export default function ConnectorControls({ line, branch, labels, busy, change }: {
  line: BoardObject;
  /** Rétablit l’apparence d’une liaison de carte mentale. */
  branch?: { reset?: () => void };
  /** Le libellé peut quitter le milieu du trait. */
  labels?: boolean;
  busy?: boolean;
  change: (patch: ConnectionAppearancePatch) => unknown;
}) {
  const style = connectionStyle(line);
  return <>
    <BarGroup>
      {!branch && (!line.fromId || line.fromId !== line.toId) && <RouteControl value={style.lineRoute} busy={busy} change={lineRoute => change({ lineRoute })}/>}
      <WidthControl label="Épaisseur du trait" value={line.strokeWidth ?? 2.5} busy={busy} change={strokeWidth => change({ strokeWidth })}/>
      <PatternControl label="Style du trait" value={style.linePattern} busy={busy} change={linePattern => change({ linePattern })}/>
      <ColorControl id="stroke" label={branch ? 'Couleur de la liaison de carte mentale' : 'Couleur du trait'} kind="stroke"
        value={canonicalFillColor(line.stroke ?? line.color ?? '#8065e9')} busy={busy} choose={stroke => change({ stroke })}/>
    </BarGroup>
    <BarGroup>
      <EndControl end="start" value={style.lineStartArrow} busy={busy} change={lineStartArrow => change({ lineStartArrow })}/>
      <EndControl end="finish" value={style.lineEndArrow} busy={busy} change={lineEndArrow => change({ lineEndArrow })}/>
      {labels && line.text && <LabelPlaceControl value={line.labelPosition} busy={busy} change={labelPosition => change({ labelPosition })}/>}
      {branch?.reset && <BarAction label="Réinitialiser la liaison" icon={<RotateCcw size={16} aria-hidden="true"/>} busy={busy} run={branch.reset}/>}
    </BarGroup>
  </>;
}
