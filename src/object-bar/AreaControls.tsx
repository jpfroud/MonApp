import { Eye, EyeOff } from 'lucide-react';
import { frameAppearance, type FrameAppearance } from '../../server/frame-appearance.mjs';
import { canonicalFillColor } from '../canvas-object-style';
import type { BoardObject } from '../model';
import ColorControl from './ColorControl';
import FontSizeControl from './FontSizeControl';
import { PatternControl, WidthControl } from './LineControls';
import { BarAction, BarGroup } from './ObjectBar';

/** Titre, fond et contour d’une zone. */
export default function AreaControls({ frame, busy, change }: {
  frame: BoardObject;
  busy: boolean;
  change: (patch: Partial<FrameAppearance>) => void;
}) {
  const style = frameAppearance(frame);
  const hidden = style.frameTitleHidden;
  return <>
    <BarGroup><FontSizeControl label="Taille du titre" name="titre" maximum={96} value={style.fontSize} busy={busy}
      change={fontSize => { if (fontSize !== null) change({ fontSize }); }}/></BarGroup>
    <BarGroup>
      <ColorControl id="fill" label="Couleur du fond de la zone" kind="fill" transparent value={canonicalFillColor(style.fill)} busy={busy}
        choose={fill => change({ fill })}/>
      <ColorControl id="stroke" label="Couleur du contour de la zone" kind="stroke" transparent value={canonicalFillColor(style.stroke)} busy={busy}
        choose={stroke => change({ stroke })}/>
      <WidthControl label="Épaisseur du contour" value={style.strokeWidth} none widths={[1, 2, 4, 8]} busy={busy} change={strokeWidth => change({ strokeWidth })}/>
      <PatternControl label="Style du contour" value={style.linePattern} busy={busy} change={linePattern => change({ linePattern })}/>
    </BarGroup>
    <BarGroup><BarAction label={hidden ? 'Afficher le titre' : 'Masquer le titre'} busy={busy}
      icon={hidden ? <EyeOff size={17} aria-hidden="true"/> : <Eye size={17} aria-hidden="true"/>}
      run={() => change({ frameTitleHidden: !hidden })}/></BarGroup>
  </>;
}
