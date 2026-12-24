import { Ellipsis } from 'lucide-react';
import { useLayoutEffect, useState, type ComponentProps, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { usePlacementDrag, type PlaceChoice } from '../use-placement-drag';
import PlacementPreview from './PlacementPreview';
import type { ToolDrag } from './quick-place';
import ArmedPlacement from './ArmedPlacement';
import './board-shell.css';
import { t } from '../i18n/text.ts';

export type BoardTool = {
  id: string;
  label: string;
  shortcut?: string;
  icon: ReactNode;
  /** L’outil est en cours d’usage sur le canevas. */
  active?: boolean;
  /** Renseigné seulement pour les outils qui ouvrent un panneau. */
  expanded?: boolean;
  disabled?: boolean;
  run: (trigger: HTMLButtonElement, keyboard: boolean) => void;
  /** Appui long, pour un outil qui se glisse aussi. */
  hold?: (trigger: HTMLButtonElement) => void;
  /** Glisser le bouton vers le tableau y pose le dernier objet choisi avec cet outil. */
  drag?: () => ToolDrag;
  /** L’objet attend sous le pointeur que l’on clique le tableau ; à appeler quand il est posé ou abandonné. */
  disarm?: () => void;
};

const toolName = ({ label, shortcut }: BoardTool) => shortcut ? `${label} (${shortcut})` : label;

function ToolButton({ tool, ...drag }: { tool: BoardTool } & ComponentProps<'button'>) {
  const name = toolName(tool);
  return <button type="button" className="tool-button" aria-label={name} data-tool={tool.id} data-tooltip={name}
    aria-pressed={tool.active} aria-expanded={tool.expanded} disabled={tool.disabled} data-draggable={Boolean(tool.drag) || undefined}
    data-open={tool.expanded || undefined} onClick={event => tool.run(event.currentTarget, event.detail === 0)} {...drag}>{tool.icon}</button>;
}

/**
 * Barre d’outils du tableau : un bloc pour naviguer, un bloc pour créer.
 * Les outils qui ne tiennent pas dans la fenêtre passent dans « Plus d’outils ».
 */
/** Ce qui reste en mode concentration ; les autres outils passent dans « Plus d’outils ». */
const focusTools = ['sticky', 'shapes', 'icons', 'draw'];

export default function BoardToolbar({ navigation, tools, more, focused, horizontal, surface, ref }: {
  navigation: BoardTool[];
  tools: BoardTool[];
  /** Absent en lecture seule. Le bouton ne se montre que s’il reste quelque chose à offrir : un outil rangé, ou `extras`, ce que la barre n’a pas. */
  more?: { expanded: boolean; extras: boolean; close: () => void; toggle: (trigger: HTMLButtonElement, keyboard: boolean) => void; onOverflow: (hidden: string[]) => void };
  /** Mode concentration. */
  focused?: boolean;
  horizontal: boolean;
  /** Zone du tableau où l’aperçu d’un glisser se dessine. */
  surface: HTMLElement | null;
  ref: RefObject<HTMLDivElement | null>;
}) {
  const [room, setRoom] = useState(Infinity);
  const offered = focused && more ? tools.filter(({ id }) => focusTools.includes(id)) : tools;
  // Une barre très courte garde ses places pour écrire et dessiner : « Modèles » passe après.
  const kept = room < 6 ? [...offered.filter(({ id }) => id !== 'templates'), ...offered.filter(({ id }) => id === 'templates')] : offered;
  const visible = kept.length > room ? kept.slice(0, Math.max(0, room)) : kept;
  const hiddenIds = tools.filter(tool => !visible.includes(tool)).map(tool => tool.id).join(' ');
  const onOverflow = more?.onOverflow;
  const offersMore = Boolean(more && (hiddenIds || more.extras));
  const emptied = more?.expanded && !offersMore ? more.close : undefined;

  useLayoutEffect(() => {
    const element = ref.current;
    const area = element?.parentElement;
    if (!element || !area) return;
    const measure = () => {
      const button = element.querySelector<HTMLButtonElement>('.tool-button');
      const size = horizontal ? button?.offsetWidth : button?.offsetHeight;
      const available = horizontal ? area.clientWidth : area.clientHeight;
      if (!size || !available) return;
      // Marges internes des deux blocs, espace entre eux et bouton « Plus d’outils ».
      const fixed = 8 + 6 + 8 + (navigation.length + 1) * size;
      setRoom(Math.floor((available - fixed) / size));
      area.style.setProperty('--tool-panel-top', `${Math.max(0, element.offsetTop - 20)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(element);
    return () => observer.disconnect();
  }, [horizontal, navigation.length, ref]);

  useLayoutEffect(() => { onOverflow?.(hiddenIds ? hiddenIds.split(' ') : []); }, [hiddenIds, onOverflow]);

  // Le panneau part avec son bouton : il ne se rouvre pas seul quand un outil y revient.
  useLayoutEffect(() => { emptied?.(); }, [emptied]);

  const dragOf = (id: string) => tools.find(tool => tool.id === id && !tool.disabled)?.drag?.();
  const place: PlaceChoice<string> = (id, position, commit) => position && dragOf(id)?.place(position, commit);
  const { preview, handlers, cancel } = usePlacementDrag(place, { allowed: id => Boolean(dragOf(id)) });
  const armed = tools.find(tool => tool.disarm && tool.drag && !tool.disabled);
  const silhouette = preview && dragOf(preview.choice)?.silhouette(preview);
  useLayoutEffect(() => {
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || !cancel()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [cancel]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const previous = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    const next = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const edge = event.key === 'Home' || event.key === 'End';
    if (!previous && !next && !edge) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
    const index = buttons.findIndex(button => button === event.target);
    if (index < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const target = edge ? event.key === 'Home' ? 0 : buttons.length - 1 : (index + (previous ? -1 : 1) + buttons.length) % buttons.length;
    buttons[target].focus();
  }

  return <div ref={ref} className="board-toolbar" role="toolbar" aria-label={t('Outils de tableau')}
    aria-orientation={horizontal ? 'horizontal' : 'vertical'} onKeyDown={navigate}>
    <div className="board-toolbar__block">{navigation.map(tool => <ToolButton key={tool.id} tool={tool}/>)}</div>
    {(tools.length > 0) && <div className="board-toolbar__block">
      {visible.map(tool => <ToolButton key={tool.id} tool={tool}
        {...tool.drag && handlers(tool.id, { click: event => tool.run(event.currentTarget, event.detail === 0), hold: tool.hold })}/>)}
      {more && offersMore && <button type="button" className="tool-button" aria-label={t('Plus d’outils')} data-tool="more" data-tooltip={t('Plus d’outils')}
        aria-expanded={more.expanded} data-open={more.expanded || undefined}
        onClick={event => more.toggle(event.currentTarget, event.detail === 0)}><Ellipsis size={20} aria-hidden="true"/></button>}
    </div>}
    {armed && surface && !preview && <ArmedPlacement key={armed.id} toolId={armed.id} label={armed.label} drag={armed.drag!()} surface={surface} cancel={armed.disarm!}/>}
    {silhouette && <PlacementPreview surface={surface} box={preview} {...silhouette}/>}
  </div>;
}
