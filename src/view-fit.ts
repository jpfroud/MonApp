type Size = { w: number; h: number };
export type PhoneView = { x: number; y: number; zoom: number; width: number; height: number };

/** Sur un petit écran, un objet neuf garde ses proportions mais tient dans la vue. */
export function fitToView({ w, h }: Size, view: PhoneView | undefined, canvas?: Size): Size {
  // Sur un petit canevas borné, une zone garde de la place autour d’elle.
  const within = canvas ? Math.min(1, canvas.w * .6 / w, canvas.h * .6 / h) : 1;
  const scale = view?.width && view.height ? Math.min(within, view.width * .88 / view.zoom / w, view.height * .55 / view.zoom / h) : within;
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

export const canvasSize = (bounds: { width: number; height: number } | undefined) => bounds && { w: bounds.width, h: bounds.height };
