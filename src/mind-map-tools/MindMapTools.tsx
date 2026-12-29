import { useImperativeHandle, useLayoutEffect, useMemo, useState, type PointerEvent, type Ref } from 'react';
import { Minus, Plus } from 'lucide-react';
import { isMindMapNode, mindMapDescendantCount, type MindMapNode, type MindMapRelation } from '../mind-map';
import type { BoardObject } from '../model';
import type { MindMapSide } from './branch-layout';
import './mind-map-tools.css';
import { plural, t } from '../i18n/text.ts';

export interface MindMapToolsHandle { hover: (id: string | null) => void }

export interface MindMapToolsControl {
  /** Branches repliées pour cette personne. */
  collapsed: ReadonlySet<string>;
  /** Tout le tableau, nœuds repliés compris. */
  objects: readonly BoardObject[];
  toggle: (id: string) => void;
  /** Absent pour qui ne peut qu’ouvrir une branche repliée. */
  writable?: (node: MindMapNode) => boolean;
  /** Sous une étape masquée : ils ne se montrent pas en dépliant, et leur nombre ne se dit pas. */
  covered?: ReadonlySet<string>;
}

const sides: readonly { side: MindMapSide; label: string }[] = [
  { side: 'top', label: t('Ajouter un nœud enfant au-dessus') },
  { side: 'right', label: t('Ajouter un nœud enfant à droite') },
  { side: 'bottom', label: t('Ajouter un nœud enfant en dessous') },
  { side: 'left', label: t('Ajouter un nœud enfant à gauche') },
];

// Le clavier reste au tableau, ou au texte en cours : Tab et Entrée y font déjà ces ajouts.
const keepFocus = (event: PointerEvent) => { if (event.button === 0) event.preventDefault(); };

/** « + » autour du nœud survolé ou choisi, « − » pour replier, et le nombre de nœuds cachés sur chaque branche repliée. */
export default function MindMapTools({ handle, layer, control, nodes, selectedIds, add, placed }: {
  handle: Ref<MindMapToolsHandle>;
  layer: Ref<HTMLDivElement>;
  control: MindMapToolsControl;
  nodes: readonly BoardObject[];
  selectedIds: readonly string[];
  add: (id: string, relation: MindMapRelation, side?: MindMapSide) => void;
  /** Le calque vient de changer : le canevas le replace. */
  placed: () => void;
}) {
  const { collapsed, objects, toggle, writable, covered } = control;
  const chosen = selectedIds.length === 1 ? selectedIds[0] : undefined;
  const [hover, setHover] = useState<{ id: string | null; chosen?: string }>({ id: null });
  // Le pointeur resté sur place ne compte plus après un nouveau choix : les « + » suivent le nœud qui vient d’être ajouté.
  const hovered = hover.chosen === chosen ? hover.id : null;
  useImperativeHandle(handle, () => ({ hover: id => setHover(current => current.id === id && current.chosen === chosen ? current : { id, chosen }) }), [chosen]);
  // Un seul nœud à la fois : les « + » de deux voisins se toucheraient.
  const active = writable ? [nodes.some(({ id }) => id === hovered) ? hovered! : chosen] : [];
  const shown = [...new Set([...collapsed, ...active])].flatMap(id => {
    const node = id === undefined ? undefined : nodes.find(object => object.id === id);
    return isMindMapNode(node) ? [node] : [];
  });
  const key = shown.map(({ id }) => id).join();
  const counts = useMemo(() => new Map(key ? key.split(',').map(id => [id, mindMapDescendantCount(objects, id, covered)] as const) : []), [covered, key, objects]);
  // Sans bouton à placer, aucun dessin de plus : il montrerait la barre des autres objets entre deux états.
  useLayoutEffect(() => { if (key) placed(); }, [key, nodes]);
  if (!shown.length) return null;

  return <div className="mind-map-tools" ref={layer} onPointerLeave={event => {
    if (!(event.relatedTarget instanceof HTMLCanvasElement)) setHover({ id: null });
  }}>
    {shown.map(node => {
      const { id } = node;
      const count = counts.get(id) ?? 0;
      const folded = collapsed.has(id);
      const growing = active.includes(id) && !node.locked && writable?.(node);
      const name = node.text?.trim().split('\n')[0] || t('nœud sans texte');
      return <div key={id} className="mind-map-tools__node" data-node-id={id} role="group" aria-label={t('Branche : {name}', { name })}>
        {growing && sides.map(({ side, label }) => <button key={side} type="button" tabIndex={-1} className="mind-map-tools__add" data-side={side}
          aria-label={label} title={label} onPointerDown={keepFocus} onClick={() => add(id, 'child', side)}><Plus aria-hidden="true"/></button>)}
        {growing && node.mindMapParentId !== null && <button type="button" tabIndex={-1} className="mind-map-tools__add mind-map-tools__add--sibling"
          aria-label={t('Ajouter un nœud au même niveau')} title={t('Ajouter un nœud au même niveau')} onPointerDown={keepFocus}
          onClick={() => add(id, 'sibling')}><Plus aria-hidden="true"/></button>}
        {folded && count > 0 ? <button type="button" className="mind-map-tools__fold" data-folded aria-expanded={false}
          aria-label={plural(count, 'Afficher 1 nœud caché', 'Afficher {count} nœuds cachés', { count })} title={t('Afficher les nœuds enfants')}
          onPointerDown={keepFocus} onClick={event => {
            // Le bouton disparaît avec le repli : le clavier revient au tableau.
            if (document.activeElement === event.currentTarget) event.currentTarget.closest('.canevif-canvas')?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')?.focus({ preventScroll: true });
            toggle(id);
          }}>{count}</button>
          : count > 0 && node.mindMapParentId !== null && active.includes(id) && <button type="button" tabIndex={-1} className="mind-map-tools__fold" aria-expanded
            aria-label={t('Replier cette branche')} title={t('Masquer les nœuds enfants')} onPointerDown={keepFocus}
            onClick={() => toggle(id)}><Minus aria-hidden="true"/></button>}
      </div>;
    })}
  </div>;
}
