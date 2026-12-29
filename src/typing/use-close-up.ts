import { useEffect, useRef } from 'react';
import type { BoardObject, Point } from '../model';

type Camera = Point & { zoom: number };
type View = {
  /** Vue affichée, ou celle que rejoint le mouvement en cours. */
  target: () => Camera;
  move: (to: Camera) => void;
  /** Doigt ou souris sur le canevas : on attend la fin du geste. */
  touched: () => boolean;
};
type Room = { width: number; height: number; top: number };

/** Assez près pour lire ce que l’on tape, sans remplir l’écran d’une petite note. */
const closest = 2;
/** Part de l’écran qui reste visible au-dessus du clavier d’un téléphone. */
const aboveKeyboard = .52;
const margin = 16;
/** Entre la fin d’une saisie et le second appui qui en ouvre une autre, en millisecondes. */
const betweenObjects = 600;

const same = (first: Camera, second: Camera) => Math.abs(first.x - second.x) < 1 && Math.abs(first.y - second.y) < 1
  && Math.abs(first.zoom - second.zoom) < .001;

/** Téléphone : s’approche de la note que l’on commence, puis rend la vue d’avant si personne n’y a touché entre-temps. */
export function useCloseUp(edited: string | undefined, view: View) {
  const latest = useRef(view);
  latest.current = view;
  const closeUp = useRef<{ id: string; note?: BoardObject; before: Camera; camera: Camera; keyboard?: boolean }>(undefined);

  useEffect(() => {
    const active = closeUp.current;
    if (!active || edited === active.id) return;
    // Clavier ouvert : toucher un autre objet finit cette saisie, puis en commence une. La vue d’avant attend que plus rien ne s’écrive.
    if (active.keyboard) {
      if (edited) { closeUp.current = { ...active, id: edited }; return; }
      const timer = window.setTimeout(() => {
        closeUp.current = undefined;
        const { target, move, touched } = latest.current;
        if (!touched() && same(target(), active.camera)) move(active.before);
      }, betweenObjects);
      return () => window.clearTimeout(timer);
    }
    closeUp.current = undefined;
    const leave = () => {
      const { target, move } = latest.current;
      if (same(target(), active.camera)) move(active.before);
    };
    if (!latest.current.touched()) { leave(); return; }
    // Toucher le tableau termine la saisie : ce geste peut aussi déplacer la vue.
    const controller = new AbortController();
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => {
      controller.abort();
      window.setTimeout(leave);
    }, { capture: true, signal: controller.signal });
    return () => controller.abort();
  }, [edited]);

  const approach = (note: BoardObject, before: Camera, { width, height, top }: Room) => {
    const highest = top + margin;
    const lowest = height * aboveKeyboard;
    const zoom = Math.max(before.zoom, Math.min(closest, (width - 2 * margin) / note.w, (lowest - highest) / note.h));
    latest.current.move({ zoom, x: width / 2 - (note.x + note.w / 2) * zoom, y: (highest + lowest) / 2 - (note.y + note.h / 2) * zoom });
    // Copiées : le canevas déplace la sienne sur place quand l’écran change de taille.
    closeUp.current = { id: note.id, note, before: { ...before }, camera: { ...latest.current.target() } };
  };
  /** La page elle-même a déplacé la vue, pour le clavier : celle d’avant revient quand même à la fin, pour une note neuve comme pour un objet déjà là. */
  const moved = (id: string, before: Camera) => {
    const active = closeUp.current;
    // Une vue que la personne a déplacée entre-temps est la sienne : c’est elle qui revient.
    const kept = active?.id === id && same(before, active.camera) ? active : undefined;
    closeUp.current = { id, note: kept?.note, before: { ...kept?.before ?? before }, camera: { ...latest.current.target() }, keyboard: true };
  };
  return {
    approach,
    moved,
    /** Appareil tourné : la vue vient de glisser de `x`, `y` pour garder son centre, et la vue à rendre fait de même. */
    shift({ x, y }: Point) {
      const active = closeUp.current;
      if (!active) return;
      for (const camera of ['before', 'camera'] as const) active[camera] = { ...active[camera], x: active[camera].x + x, y: active[camera].y + y };
    },
    /** Reprend la note de près à la nouvelle taille. Faux si rien n’était approché, ou si la vue a bougé depuis. */
    again(room: Room) {
      const active = closeUp.current;
      if (!active?.note || !same(latest.current.target(), active.camera)) return false;
      approach(active.note, active.before, room);
      if (active.keyboard) closeUp.current = { ...closeUp.current!, keyboard: true };
      return true;
    },
  };
}
