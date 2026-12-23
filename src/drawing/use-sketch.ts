import { useLayoutEffect, useRef } from 'react';
import { newSketch, type Sketch } from './sketch';

/** Croquis en cours, de l’ouverture de l’outil Dessiner à sa fermeture ; `finished` reçoit alors ses traits. */
export function useSketch(drawing: boolean, finished: (ids: string[]) => void) {
  const sketch = useRef<Sketch>(undefined);
  const end = useRef(finished);
  useLayoutEffect(() => { end.current = finished; });
  useLayoutEffect(() => {
    if (drawing) { sketch.current = newSketch(); return; }
    const drawn = sketch.current?.ids;
    sketch.current = undefined;
    if (drawn?.size) end.current([...drawn]);
  }, [drawing]);
  return sketch;
}
