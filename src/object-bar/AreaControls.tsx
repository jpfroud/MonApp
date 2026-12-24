import { Eye, EyeOff, LayoutGrid, SquareDashed } from 'lucide-react';
import { frameAppearance, type FrameAppearance } from '../../server/frame-appearance.mjs';
import { canonicalFillColor } from '../canvas-object-style';
import { isGridArea } from '../grid-area';
import type { BoardObject } from '../model';
import ColorControl from './ColorControl';
import FontSizeControl from './FontSizeControl';
import { PatternControl, WidthControl } from './LineControls';
import { BarAction, BarGroup, BarMenu } from './ObjectBar';
import { t } from '../i18n/text.ts';

/** Titre, fond, contour et disposition d’une zone. */
export default function AreaControls({ frame, busy, change, layout }: {
  frame: BoardObject;
  busy: boolean;
  change: (patch: Partial<FrameAppearance>) => void;
  /** Donne à la zone la disposition choisie, en grille ou libre ; absent si le tableau ne le permet pas. */
  layout?: (grid: boolean) => void;
}) {
  const style = frameAppearance(frame);
  const hidden = style.frameTitleHidden;
  const grid = isGridArea(frame);
  return <>
    <BarGroup><FontSizeControl label={t('Taille du titre')} title maximum={96} value={style.fontSize} busy={busy}
      change={fontSize => { if (fontSize !== null) change({ fontSize }); }}/></BarGroup>
    <BarGroup>
      <ColorControl id="fill" label={t('Couleur du fond de la zone')} kind="fill" transparent opacity value={canonicalFillColor(style.fill)} busy={busy}
        choose={fill => change({ fill })}/>
      <ColorControl id="stroke" label={t('Couleur du contour de la zone')} kind="stroke" transparent opacity value={canonicalFillColor(style.stroke)} busy={busy}
        choose={stroke => change({ stroke })}/>
      <WidthControl label={t('Épaisseur du contour')} value={style.strokeWidth} none widths={[1, 2, 4, 8]} busy={busy} change={strokeWidth => change({ strokeWidth })}/>
      <PatternControl label={t('Style du contour')} value={style.linePattern} busy={busy} change={linePattern => change({ linePattern })}/>
    </BarGroup>
    <BarGroup><BarAction label={hidden ? t('Afficher le titre') : t('Masquer le titre')} toggles busy={busy}
      icon={hidden ? <EyeOff size={17} aria-hidden="true"/> : <Eye size={17} aria-hidden="true"/>}
      run={() => change({ frameTitleHidden: !hidden })}/></BarGroup>
    {layout && <BarGroup><BarMenu id="layout" label={t('Disposition de la zone')} busy={busy}
      icon={grid ? <LayoutGrid size={17} aria-hidden="true"/> : <SquareDashed size={17} aria-hidden="true"/>}
      choices={[
        { label: t('Disposition libre'), checked: !grid, run: () => { if (grid) layout(false); } },
        { label: t('Disposition en grille'), checked: grid, run: () => { if (!grid) layout(true); } },
      ]}/></BarGroup>}
  </>;
}
