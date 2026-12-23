import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter, AlignStartHorizontal,
  AlignStartVertical, AlignVerticalDistributeCenter, Columns3, Frame, Funnel, Grid3x3, LayoutGrid, Rows3, Scaling, Shapes, type LucideIcon,
} from 'lucide-react';
import type { Arrangement } from '../arrange';
import type { BoardObject, DrawnShape } from '../model';
import { countKinds, objectKind, objectKindLabels } from '../object-kinds';
import { offeredShapes, shapeGroups, shapeOptions } from '../shape-options';
import { usePressAction } from '../use-press-action';
import { navigateChoiceGrid } from '../board-shell/grid-navigation';
import ShapeIcon from '../board-shell/ShapeIcon';
import { BarMenu, BarPanel, ChoiceList, moveInMenu, typePanel, useReadyChoices, useWhenReady, type BarChoice } from './ObjectBar';

const commandIcons: Partial<Record<Arrangement, LucideIcon>> = {
  'pack-row': Columns3, 'pack-column': Rows3, 'pack-grid': Grid3x3, 'pack-type': Shapes,
  left: AlignStartVertical, center: AlignCenterVertical, right: AlignEndVertical, 'spread-x': AlignHorizontalDistributeCenter,
  top: AlignStartHorizontal, middle: AlignCenterHorizontal, bottom: AlignEndHorizontal, 'spread-y': AlignVerticalDistributeCenter,
};
export type ArrangementCommand = readonly [command: Arrangement, label: string, group?: string];

/** Rangements puis regroupements d’une sélection, ou alignements ; chaque icône montre le résultat. */
export function ArrangeControl({ kind, commands, more = [], busy, run }: {
  kind: 'arrange' | 'align';
  commands: readonly ArrangementCommand[];
  more?: readonly BarChoice[];
  busy?: boolean;
  run: (command: Arrangement) => void;
}) {
  const arrange = kind === 'arrange';
  const Current = arrange ? LayoutGrid : AlignStartVertical;
  return <BarMenu id={kind} label={arrange ? 'Ranger la sélection' : 'Aligner la sélection'} chevron icon={<Current size={17} aria-hidden="true"/>} busy={busy}
    choices={[...commands.map(([command, label, group = 'arrange']) => {
      const Command = commandIcons[command] ?? Frame;
      return { label, group, icon: <Command size={17} aria-hidden="true"/>, run: () => run(command) };
    }), ...more]}/>;
}

/** Ne garde dans la sélection que les objets du type choisi. */
export function FilterControl({ objects, choose }: { objects: readonly BoardObject[]; choose: (ids: string[]) => void }) {
  const counts = countKinds(objects);
  if (counts.size < 2) return null;
  return <BarMenu id="filter" label="Filtrer par type" icon={<Funnel size={17} aria-hidden="true"/>} aside
    choices={Array.from(counts, ([kind, count]) => ({ label: `${objectKindLabels[kind]} (${count})`,
      run: () => choose(objects.filter(object => objectKind(object) === kind).map(object => object.id)) }))}/>;
}

export function ResizeControl({ choices, busy, disabled, description }: { choices: readonly BarChoice[]; busy?: boolean; disabled?: boolean; description?: string }) {
  return <BarMenu id="resize" label="Redimensionner" icon={<Scaling size={17} aria-hidden="true"/>} busy={busy} disabled={disabled} description={description} choices={choices}/>;
}

export function TypeControl({ choices, busy }: { choices: readonly BarChoice[]; busy?: boolean }) {
  return <BarMenu id={typePanel} label="Changer de type" icon={<Shapes size={17} aria-hidden="true"/>} endsText busy={busy} choices={choices}/>;
}

/** Contour réduit d’un format, pour les listes de types. */
export const typeIcon = (shape: DrawnShape, w = 1, h = 1) => <ShapeIcon shape={shape} w={w} h={h}/>;

/** Changement de forme sur place ; les autres types suivent la grille. */
export function ShapeControl({ shape, figures = false, busy, change, choices }: {
  shape: DrawnShape;
  /** Bulles, cylindre et nuage. */
  figures?: boolean;
  busy?: boolean;
  change: (shape: DrawnShape) => void;
  choices: readonly BarChoice[];
}) {
  const press = usePressAction();
  const apply = useWhenReady((next: DrawnShape) => { if (next !== shape) change(next); }, { busy });
  const others = useReadyChoices(choices, { busy });
  return <BarPanel id={typePanel} label="Changer de type" panelLabel="Changer la forme" icon={<Shapes size={17} aria-hidden="true"/>} endsText
    panelClass="shape-switch">
    {close => <>
      {shapeGroups.map(group => ({ ...group, values: offeredShapes(group.values, figures) })).filter(group => group.values.length).map(group => <div key={group.label} className="shape-switch__group">
        <p>{group.label}</p>
        <div className="shape-switch__grid" role="group" aria-label={group.label} onKeyDown={navigateChoiceGrid}>
          {group.values.map(value => <button key={value} type="button" className="object-bar__button" aria-label={shapeOptions[value]} title={shapeOptions[value]}
            aria-pressed={value === shape} {...press(() => { close(true); apply(value); })}><ShapeIcon shape={value}/></button>)}
        </div>
      </div>)}
      {others.length > 0 && <div className="shape-switch__types" role="group" aria-label="Autres types" onKeyDown={moveInMenu}>
        <ChoiceList choices={others} tabbable done={() => close(true)}/></div>}
    </>}
  </BarPanel>;
}
