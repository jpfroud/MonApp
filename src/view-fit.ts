type Size = { w: number; h: number };
export type PhoneView = { x: number; y: number; zoom: number; width: number; height: number };

/** Sur un petit écran, un objet neuf garde ses proportions mais tient dans la vue. */
export function fitToView({ w, h }: Size, view: PhoneView | undefined): Size {
  if (!view?.width || !view.height) return { w, h };
  const scale = Math.min(1, view.width * .88 / view.zoom / w, view.height * .55 / view.zoom / h);
  return scale === 1 ? { w, h } : { w: Math.max(1, Math.floor(w * scale)), h: Math.max(1, Math.floor(h * scale)) };
}

/** Garde à l’écran un objet posé près du bord, depuis un menu ouvert sous le doigt. */
export function keepInView<Box extends Size & { x: number; y: number }>(box: Box, view: PhoneView | undefined): Box {
  if (!view?.width || !view.height) return box;
  const place = (start: number, size: number, center: number, room: number) =>
    Math.max(center - room / 2, Math.min(start, center + room / 2 - size));
  const margin = 12 / view.zoom;
  return { ...box, x: place(box.x, box.w, view.x, view.width / view.zoom - margin * 2), y: place(box.y, box.h, view.y, view.height / view.zoom - margin * 2) };
}
