import { EyeOff } from 'lucide-react';
import { memo } from 'react';
import type { BoardObject } from '../model';
import { shownFrame } from '../../server/frame-appearance.mjs';
import { rotatedShapeBounds } from '../../server/shape-rotation.mjs';
import { hiddenStepLabel } from './step-label';
import './outline-covers.css';

/** Rideau posé sur chaque étape masquée, en coordonnées du tableau. */
export default memo(function OutlineCovers({ panels }: { panels: readonly BoardObject[] }) {
  return <>{panels.map(step => {
    const { x, y, w, h } = rotatedShapeBounds(shownFrame(step));
    return <div key={step.id} className="outline-cover" role="img" aria-label={hiddenStepLabel}
      style={{ left: x, top: y, width: w, height: h }}>
      <span aria-hidden="true"><EyeOff/>{hiddenStepLabel}</span>
    </div>;
  })}</>;
});
