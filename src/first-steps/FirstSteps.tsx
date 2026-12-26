import { Check } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { around, placeCallout, type Box, type Side, type StepPlace } from './first-steps';
import StepArt from './StepArt';
import { praises, stepText, stepTitle, type StepContext } from './texts';
import type { FirstStepsGuide } from './use-first-steps';
import './first-steps.css';
import { t, tc } from '../i18n/text.ts';

const edge = 8;
const dragStart = 5;

/** Le bouton montré par chaque étape, puis ses remplaçants quand la place manque, et les côtés où poser la bulle. */
const anchors: Record<StepPlace, { find: readonly string[]; /** Ouvert par la cible, à laisser libre aussi. */ opened?: string; sides: readonly Side[]; compactSides?: readonly Side[] }> = {
  name: { find: ['.board-title-input', '.board-title button'], sides: ['below'] },
  note: { find: ['.board-toolbar [data-tool="sticky"]', '.board-toolbar [data-tool="more"]'], sides: ['right'], compactSides: ['above'] },
  shape: { find: ['shapes', 'images', 'photo', 'more'].map(tool => `.board-toolbar [data-tool="${tool}"]`), sides: ['right'], compactSides: ['above'] },
  move: { find: ['.board-navigation-area'], opened: '.canevif-minimap', sides: ['above'] },
  share: { find: ['#share-board'], sides: ['below'] },
  end: { find: ['#board-help'], sides: ['below'] },
};

const boxOf = (element: Element): Box => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
};

/** Un objet ou un fichier qu’on fait glisser passe là où se trouve la bulle : elle s’efface jusqu’à ce qu’il soit posé. */
function stepAside(bubble: HTMLElement) {
  let start: { x: number; y: number } | undefined;
  let timer = 0;
  const leave = () => {
    window.clearTimeout(timer);
    bubble.toggleAttribute('data-aside', true);
  };
  const comeBack = (delay: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => bubble.removeAttribute('data-aside'), delay);
  };
  const press = (event: PointerEvent) => { start = bubble.contains(event.target as Node) ? undefined : { x: event.clientX, y: event.clientY }; };
  const move = (event: PointerEvent) => { if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) >= dragStart) leave(); };
  // L’endroit du dépôt est lu pendant cet événement : la bulle ne revient qu’après.
  const release = () => {
    if (!start) return;
    start = undefined;
    comeBack(0);
  };
  // Un fichier venu de l’ordinateur ne signale pas toujours sa sortie : son survol se répète tant qu’il est là.
  const hover = () => {
    leave();
    comeBack(500);
  };
  window.addEventListener('pointerdown', press, { capture: true });
  window.addEventListener('pointermove', move, { capture: true, passive: true });
  window.addEventListener('pointerup', release, { capture: true });
  window.addEventListener('pointercancel', release, { capture: true });
  window.addEventListener('dragover', hover, { capture: true, passive: true });
  return () => {
    window.clearTimeout(timer);
    bubble.removeAttribute('data-aside');
    window.removeEventListener('pointerdown', press, { capture: true });
    window.removeEventListener('pointermove', move, { capture: true });
    window.removeEventListener('pointerup', release, { capture: true });
    window.removeEventListener('pointercancel', release, { capture: true });
    window.removeEventListener('dragover', hover, { capture: true });
  };
}

/** Bulle du guide de démarrage, posée contre le vrai bouton sans jamais le cacher ni prendre le focus d’elle-même. */
export default function FirstSteps({ guide, compact, panel, minimap, ...rights }: {
  guide: FirstStepsGuide; compact: boolean; panel: string | null; minimap: boolean;
} & Pick<StepContext, 'owner' | 'shapes' | 'images' | 'icons'>) {
  const { shown, step, steps, done, praised, go, next, close, focusBoard, takesFocus } = guide;
  const bubble = useRef<HTMLElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  const [spoken, setSpoken] = useState('');
  const number = step === 'end' ? steps.length : steps.indexOf(step) + 1;
  const context: StepContext = { ...rights, touch, compact };
  const title = stepTitle(step, context);
  const text = stepText(step, context);

  useLayoutEffect(() => {
    const element = bubble.current;
    const halo = ring.current;
    const board = element?.closest<HTMLElement>('.board-app');
    if (!shown || !element || !halo || !board) return;
    const settle = () => {
      const { find, opened, sides, compactSides } = anchors[step];
      const target = find.map(selector => board.querySelector(selector)).find(found => found && found.getBoundingClientRect().width > 0);
      element.toggleAttribute('data-lost', !target);
      halo.toggleAttribute('data-lost', !target);
      if (!target) return;
      const button = boxOf(target);
      Object.assign(halo.style, { left: `${button.left}px`, top: `${button.top}px`, width: `${button.width}px`, height: `${button.height}px` });
      const openPanel = board.querySelector('.board-tools .tool-panel');
      const beside = opened && board.querySelector(opened);
      // La bulle reste entre les barres du haut et le bas de l’écran, à droite des outils quand ils sont sur le côté.
      const top = (board.querySelector('.board-header')?.getBoundingClientRect().bottom ?? 0) + edge;
      const left = compact ? edge : (board.querySelector('.board-toolbar')?.getBoundingClientRect().right ?? 0) + edge;
      element.style.maxHeight = '';
      // Le panneau d’un outil a la première place : la bulle n’en garde que le texte.
      element.toggleAttribute('data-brief', Boolean(openPanel));
      const place = placeCallout({
        target: beside ? around(button, boxOf(beside)) : button,
        panel: openPanel ? boxOf(openPanel) : undefined,
        size: { width: element.offsetWidth, height: element.offsetHeight },
        area: { left, top, width: window.innerWidth - edge - left, height: window.innerHeight - edge - top },
        sides: compact && compactSides ? compactSides : sides,
      });
      element.dataset.side = place.side;
      element.style.setProperty('--arrow', `${place.arrow}px`);
      Object.assign(element.style, { left: `${place.left}px`, top: `${place.top}px`, maxHeight: `${place.maxHeight}px` });
    };
    settle();
    const resized = new ResizeObserver(settle);
    for (const watched of [element, ...board.querySelectorAll('.board-header > *, .board-toolbar, .board-navigation-area, .tool-panel')]) resized.observe(watched);
    // Le nom laisse place à un champ pendant qu’on l’écrit.
    const swapped = new MutationObserver(settle);
    const identity = board.querySelector('.board-identity');
    if (identity) swapped.observe(identity, { childList: true });
    window.addEventListener('resize', settle);
    return () => {
      resized.disconnect();
      swapped.disconnect();
      window.removeEventListener('resize', settle);
    };
  }, [compact, minimap, panel, shown, step]);

  useEffect(() => shown && bubble.current ? stepAside(bubble.current) : undefined, [shown]);

  // Le clavier ne se perd ni quand la bulle s’efface, ni quand le bouton qu’il tenait disparaît à la fin.
  const held = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!shown && bubble.current?.contains(document.activeElement)) focusBoard();
    else if (shown && held.current && !held.current.isConnected) {
      held.current = null;
      primary.current?.focus({ preventScroll: true });
    }
  }, [focusBoard, shown, step]);

  useEffect(() => {
    if (!shown || !takesFocus.current) return;
    takesFocus.current = false;
    primary.current?.focus({ preventScroll: true });
  }, [shown, takesFocus]);

  // Une région d’annonce doit exister avant son texte pour être lue.
  const announcement = praised && step !== 'end' ? `${praises[step]}.`
    : step === 'end' ? t('Guide de démarrage terminé. {text}', { text })
      : t('Guide de démarrage, étape {number} sur {total} : {title}. {text}', { number, total: steps.length, title, text });
  const introduced = useRef(false);
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => {
      const reached = introduced.current || bubble.current?.contains(document.activeElement);
      introduced.current = true;
      setSpoken(reached ? announcement : t('{announcement} Maj + Tab mène au guide depuis le tableau, Échap le ferme.', { announcement }));
    }, 120);
    return () => window.clearTimeout(timer);
  }, [announcement, shown]);

  /** Au clavier, le focus revient d’où il venait ; un clic de souris le rend toujours au tableau. */
  const leave = (event: MouseEvent) => close(event.detail === 0);
  return <>
    <p className="sr-only" role="status">{spoken}</p>
    <section ref={bubble} className="first-steps" aria-label={t('Guide de démarrage')} hidden={!shown} data-praised={praised || undefined}
      onFocus={event => { held.current = event.target; }}
      onBlur={event => { if (event.relatedTarget) held.current = null; }}
      onClick={event => { if (event.detail > 0 && event.target instanceof Element && event.target.closest('button')) focusBoard(); }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }}>
      <div className="first-steps__card">
        <div className="first-steps__art" key={`art-${step}`}>
          <StepArt step={step}/>
          {praised && step !== 'end' && <p className="first-steps__praise"><span><Check size={20} strokeWidth={3} aria-hidden="true"/></span>{praises[step]}</p>}
        </div>
        <div className="first-steps__text" key={`text-${step}`}>
          <h2>{title}</h2>
          <p>{panel ? stepText(step, context, panel) : text}</p>
        </div>
        <div className="first-steps__footer">
          <ol aria-label={t('Étapes du guide')}>{steps.map((id, index) => <li key={id}>
            <button type="button" aria-label={done.includes(id) ? t('Étape {number} : {title}, faite', { number: index + 1, title: stepTitle(id, context) }) : t('Étape {number} : {title}', { number: index + 1, title: stepTitle(id, context) })} aria-current={step === id ? 'step' : undefined}
              data-done={done.includes(id) || undefined} onClick={() => go(id)}><i aria-hidden="true">{done.includes(id) && <Check size={10} strokeWidth={4}/>}</i></button>
          </li>)}</ol>
          {step !== 'end' && <button type="button" className="text-button" onClick={leave}>{t('Passer')}</button>}
          <button ref={primary} type="button" className="button button-primary" onClick={step === 'end' ? leave : next}>{step === 'end' ? tc('guide', 'Terminer') : t('Suivant')}</button>
        </div>
      </div>
    </section>
    {/* L’anneau entoure un bouton d’une barre : il passe au-dessus d’elle, alors que la bulle reste sous les infobulles des barres. */}
    {createPortal(<div ref={ring} className="first-steps__ring" hidden={!shown} key={`ring-${step}`} aria-hidden="true"/>, document.getElementById('board-app') ?? document.body)}
  </>;
}
