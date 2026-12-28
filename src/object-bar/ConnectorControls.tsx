import { RotateCcw, Waypoints } from 'lucide-react';
import { canonicalFillColor } from '../canvas-object-style';
import { connectionStyle } from '../connection-line';
import { bendOf, canChooseBend } from '../line-bend';
import { automaticRoute } from '../shape-connector';
import type { BoardObject, ConnectionLook } from '../model';
import ColorControl from './ColorControl';
import { allDashes, allEnds, dashOf, dashPatch, endOf, endPatch } from './line-choices';
import { BendControl, EndControl, LabelPlaceControl, PatternControl, RouteControl, WidthControl } from './LineControls';
import { BarAction, BarGroup } from './ObjectBar';
import { t } from '../i18n/text.ts';

export type ConnectionAppearancePatch = Partial<Pick<BoardObject, 'stroke' | 'strokeWidth' | 'lineRoute' | 'linePattern'
  | 'lineStartArrow' | 'lineEndArrow' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'textColor' | 'points'>> & ConnectionLook;

/** Trait, extrémités et trajet d’un connecteur ; une liaison de carte mentale garde le trajet de sa carte. */
export default function ConnectorControls({ line, branch, shapes, labels, looks, busy, change }: {
  line: BoardObject;
  /** Rétablit l’apparence d’une liaison de carte mentale. */
  branch?: { reset?: () => void };
  /** Tracé façonné à la main : le serveur l’annonce. */
  shapes?: boolean;
  /** Le libellé peut quitter le milieu du trait. */
  labels?: boolean;
  /** Bouts variés, tirets espacés et courbure : le serveur les annonce. */
  looks?: boolean;
  busy?: boolean;
  change: (patch: ConnectionAppearancePatch) => unknown;
}) {
  const style = connectionStyle(line);
  return <>
    <BarGroup>
      <ColorControl id="stroke" label={branch ? t('Couleur de la liaison de carte mentale') : t('Couleur du trait')} kind="stroke"
        value={canonicalFillColor(line.stroke ?? line.color ?? '#8065e9')} busy={busy} choose={stroke => change({ stroke })}/>
      <PatternControl label={t('Style du trait')} value={dashOf(line)} choices={looks && !branch ? allDashes : undefined} busy={busy} change={dash => change(dashPatch(line, dash))}/>
      <WidthControl label={t('Épaisseur du trait')} value={line.strokeWidth ?? 2.5} busy={busy} change={strokeWidth => change({ strokeWidth })}/>
    </BarGroup>
    <BarGroup>
      <EndControl end="start" value={endOf(line, 'start')} choices={looks && !branch ? allEnds : undefined} busy={busy} change={tip => change(endPatch(line, 'start', tip))}/>
      <EndControl end="finish" value={endOf(line, 'finish')} choices={looks && !branch ? allEnds : undefined} busy={busy} change={tip => change(endPatch(line, 'finish', tip))}/>
      {!branch && (!line.fromId || line.fromId !== line.toId) && <RouteControl value={style.lineRoute} busy={busy} change={lineRoute => change({ lineRoute })}/>}
      {shapes && !branch && line.handRoute && <BarAction label={t('Tracé automatique')} icon={<Waypoints size={16} aria-hidden="true"/>} busy={busy} run={() => change(automaticRoute(line))}/>}
      {looks && !branch && canChooseBend(line) && <BendControl value={bendOf(line)} busy={busy} change={bend => change({ bend })}/>}
      {labels && line.text && <LabelPlaceControl value={line.labelPosition} busy={busy} change={labelPosition => change({ labelPosition })}/>}
      {branch?.reset && <BarAction label={t('Réinitialiser la liaison')} icon={<RotateCcw size={16} aria-hidden="true"/>} busy={busy} run={branch.reset}/>}
    </BarGroup>
  </>;
}

/** Style, bouts et trajet de plusieurs lignes choisies ensemble. Des réglages différents ne cochent aucun choix. */
export function LineGroupControls({ lines, looks, busy, change }: {
  lines: readonly BoardObject[]; looks?: boolean; busy?: boolean;
  change: (patchFor: (line: BoardObject) => ConnectionAppearancePatch | undefined) => void;
}) {
  const common = <T,>(read: (line: BoardObject) => T) => {
    const value = read(lines[0]);
    return lines.every(line => read(line) === value) ? value : null;
  };
  const routed = lines.filter(line => !line.fromId || line.fromId !== line.toId);
  const route = common(line => connectionStyle(line).lineRoute);
  return <BarGroup>
    <PatternControl label={t('Style du trait')} value={common(dashOf)} choices={looks ? allDashes : undefined} busy={busy} change={dash => change(line => dashPatch(line, dash))}/>
    <EndControl end="start" value={common(line => endOf(line, 'start'))} choices={looks ? allEnds : undefined} busy={busy} change={tip => change(line => endPatch(line, 'start', tip))}/>
    <EndControl end="finish" value={common(line => endOf(line, 'finish'))} choices={looks ? allEnds : undefined} busy={busy} change={tip => change(line => endPatch(line, 'finish', tip))}/>
    {routed.length > 0 && <RouteControl value={route} busy={busy} change={lineRoute => change(line => routed.includes(line) ? { lineRoute } : undefined)}/>}
  </BarGroup>;
}
