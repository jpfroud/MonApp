import type { BoardObject } from '../model';
import type { PageArea } from '../pdf-page-tiles.ts';
import { frameBox } from '../../server/frame-appearance.mjs';
import { stepBox } from '../outline/sketch-step.ts';

export type PlanStep = { id: string; title?: string | null };
/** Une page : son cadre, son titre, et l’objet qu’elle montre. */
export type PlanPage = PageArea & { id: string; title: string };

const breathing = 24;

/**
 * Les pages d’un export « dans l’ordre du plan » : chaque étape, un post-it ou un texte compris, puis les zones qui n’y sont pas, pour ne rien
 * laisser de côté. Sans plan, les zones seules, dans l’ordre donné. Une zone principale absente de `frames` a été écartée de la présentation :
 * elle ne revient pas par le plan. Un plan plus long que le fichier permis laisse la place aux zones ; l’export dit ce qui manque.
 * `shown` : ce que les limites du canevas laissent voir d’une page, ou rien.
 */
export function planPages(objects: readonly BoardObject[], frames: readonly BoardObject[], steps: readonly PlanStep[] = [],
  { limit = Infinity, shown = (area: PageArea): PageArea | undefined => area, label = (object: BoardObject) => object.text?.trim().split(/\r?\n/u)[0].slice(0, 100) ?? '' } = {}): PlanPage[] {
  const byId = new Map(objects.map(object => [object.id, object]));
  const waiting = new Map(frames.map(frame => [frame.id, frame]));
  const placed = new Set<string>();
  const page = (object: BoardObject, title?: string | null): PlanPage[] => {
    if (placed.has(object.id)) return [];
    placed.add(object.id);
    waiting.delete(object.id);
    const box = object.type === 'frame' ? frameBox(object) : stepBox(object, byId);
    if (!(box.w > 0 && box.h > 0)) return [];
    const margin = object.type === 'frame' ? 0 : breathing;
    // Avant de compter les pages : celles du dehors ne chassent pas une étape.
    const area = shown({ x: box.x - margin, y: box.y - margin, w: box.w + 2 * margin, h: box.h + 2 * margin });
    if (!area) return [];
    return [{ id: object.id, title: title?.trim() || (object.type === 'frame' ? object.text?.trim() : label(object)) || '',
      x: area.x, y: area.y, w: area.w, h: area.h }];
  };
  const kept = new Set(frames.map(({ id }) => id));
  /** Vrai pour une zone principale écartée, et pour tout ce qu’elle contient. */
  const setAside = (object: BoardObject) => {
    let root = object;
    // Une zone ne s’imbrique pas au-delà de douze niveaux ; la marge arrête une boucle dans des données abîmées.
    for (let level = 0; root.frameParentId != null && byId.has(root.frameParentId) && level < 64; level += 1) root = byId.get(root.frameParentId)!;
    return root.type === 'frame' && !kept.has(root.id);
  };
  const planned = steps.flatMap(({ id, title }) => {
    const object = byId.get(id);
    return !object || setAside(object) ? [] : page(object, title);
  });
  const pages = [...planned, ...[...waiting.values()].flatMap(frame => page(frame))];
  return pages.length > limit && kept.size ? pages.filter(({ id }) => kept.has(id)) : pages;
}

/** Rang de chaque zone dans le plan ; celles qui n’y sont pas suivent, dans leur ordre. */
export function inPlanOrder<Item extends { id: string }>(items: readonly Item[], steps: readonly PlanStep[]): Item[] {
  const ranks = new Map(steps.map(({ id }, index) => [id, index]));
  const rank = ({ id }: Item) => ranks.get(id) ?? steps.length;
  return [...items].sort((left, right) => rank(left) - rank(right));
}
