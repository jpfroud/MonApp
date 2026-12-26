import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { PlacementBox } from '../use-placement-drag';

/** Silhouette de l’objet pendant le glisser, dessinée dans la zone du canevas et non dans le panneau. */
export default function PlacementPreview({ surface, box, className, style, children }: {
  surface: HTMLElement | null;
  box: PlacementBox | undefined;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  if (!surface || !box) return null;
  return createPortal(<div className={`placement-preview${className ? ` ${className}` : ''}`} data-testid="placement-preview" aria-hidden="true"
    style={{ left: box.x, top: box.y, width: box.width, height: box.height, ...style }}>{children}</div>, surface);
}
