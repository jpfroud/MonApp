import { Check } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { placeCallout, type Box, type Side, type StepId, type StepPlace } from './first-steps';
import StepArt from './StepArt';
import type { FirstStepsGuide } from './use-first-steps';
import './first-steps.css';

const edge = 8;

const titles: Record<StepPlace, string> = {
  name: 'Nommez le tableau',
  note: 'Posez un post-it',
  shape: 'Ajoutez une forme ou une image',
  move: 'Déplacez-vous, zoomez',
  share: 'Invitez les autres',
  end: 'À vous de jouer',
};
const praises: Record<StepId, string> = {
  name: 'Le tableau a son nom',
  note: 'Premier post-it posé',
  shape: 'Le tableau prend forme',
  move: 'Vous savez vous repérer',
  share: 'Le partage, c’est ici',
};

/** Le bouton montré par chaque étape, puis ses remplaçants quand la place manque, et les côtés où poser la bulle. */
const anchors: Record<StepPlace, { find: readonly string[]; sides: readonly Side[]; compactSides?: readonly Side[] }> = {
  name: { find: ['.board-title-input', '.board-title button'], sides: ['below'] },
  note: { find: ['.board-toolbar [data-tool="sticky"]', '.board-toolbar [data-tool="more"]'], sides: ['right'], compactSides: ['above'] },
  shape: { find: ['.board-toolbar [data-tool="shapes"]', '.board-toolbar [data-tool="images"]', '.board-toolbar [data-tool="more"]'], sides: ['right'], compactSides: ['above'] },
  move: { find: ['.board-navigation-area'], sides: ['above'] },
  share: { find: ['#share-board'], sides: ['below'] },
  end: { find: ['#board-help'], sides: ['below'] },
};

/** `panel` est le panneau d’outil ouvert : la phrase parle alors de ce qu’il contient. */
function explain(step: StepPlace, { owner, touch, compact, panel }: { owner: boolean; touch: boolean; compact: boolean; panel?: string | null }) {
  const press = touch ? 'Touchez' : 'Cliquez sur';
  switch (step) {
    case 'name': return `${touch ? 'Touchez le nom, écrivez, puis validez' : 'Cliquez sur le nom, écrivez, puis Entrée'} : c’est lui que vous chercherez dans vos tableaux.`;
    case 'note':
      if (panel === 'sticky') return `Faites glisser une couleur sur le tableau, ou ${touch ? 'touchez-la' : 'cliquez dessus'} : la note se pose au milieu, prête à écrire.`;
      if (compact) return `${press} ce bouton et écrivez. Une idée par post-it : ils se rangent mieux ensuite.`;
      return `Faites glisser ce bouton sur le tableau, ou ${touch ? 'touchez-le' : 'cliquez dessus'} pour choisir une couleur. ${
        touch ? 'Une idée par post-it : ils se rangent mieux ensuite.' : 'Plus vite encore : un double-clic dans le vide.'}`;
    case 'shape':
      if (panel === 'shapes') return `Faites glisser une forme sur le tableau, ou ${touch ? 'touchez-la' : 'cliquez dessus'}. Une flèche se trace ensuite d’un objet à l’autre.`;
      if (compact) return 'Les formes et les flèches sont ici. L’appareil photo ajoute une image, les trois points ouvrent le reste.';
      return `Les formes et les flèches sont ici, les icônes et les images juste à côté.${touch ? '' : ' Une image se dépose aussi depuis votre ordinateur.'}`;
    case 'move': return touch ? 'Deux doigts font glisser le tableau et règlent le zoom. Le premier bouton montre tout d’un coup.'
      : 'Gardez Espace enfoncé et faites glisser. Zoomez avec la molette ou ces boutons ; le premier montre tout d’un coup.';
    case 'share': return owner ? 'Donnez accès par e-mail ou par lien, et choisissez qui peut modifier. Chacun voit le tableau changer en direct.'
      : 'Copiez le lien du tableau et voyez qui y a accès. Chacun voit le tableau changer en direct.';
    case 'end': return `Ce guide et les raccourcis vous attendent ici, dans ${compact ? 'la rubrique Aide' : 'l’Aide'}.`;
  }
}

/** La ponctuation double ne commence jamais une ligne. */
const typeset = (text: string) => text.replace(/ (?=[:;?!»])/gu, '\u00a0');

const boxOf = (element: Element): Box => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
};

/** Bulle du guide de démarrage, posée contre le vrai bouton sans jamais le cacher ni prendre le focus d’elle-même. */
export default function FirstSteps({ guide, compact, owner, panel }: { guide: FirstStepsGuide; compact: boolean; owner: boolean; panel: string | null }) {
  const { shown, step, steps, done, praised, go, next, close, takesFocus } = guide;
  const bubble = useRef<HTMLElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  const [spoken, setSpoken] = useState('');
  const number = step === 'end' ? steps.length : steps.indexOf(step) + 1;
  const title = titles[step];
  const context = { owner, touch, compact };
  const text = typeset(explain(step, context));

  useLayoutEffect(() => {
    const element = bubble.current;
    const halo = ring.current;
    const board = element?.closest<HTMLElement>('.board-app');
    if (!shown || !element || !halo || !board) return;
    const settle = () => {
      const { find, sides, compactSides } = anchors[step];
      const target = find.map(selector => board.querySelector(selector)).find(found => found && found.getBoundingClientRect().width > 0);
      element.toggleAttribute('data-lost', !target);
      halo.toggleAttribute('data-lost', !target);
      if (!target) return;
      const button = boxOf(target);
      Object.assign(halo.style, { left: `${button.left}px`, top: `${button.top}px`, width: `${button.width}px`, height: `${button.height}px` });
      const openPanel = board.querySelector('.board-tools .tool-panel');
      // La bulle reste entre les barres du haut et le bas de l’écran, à droite des outils quand ils sont sur le côté.
      const top = (board.querySelector('.board-header')?.getBoundingClientRect().bottom ?? 0) + edge;
      const left = compact ? edge : (board.querySelector('.board-toolbar')?.getBoundingClientRect().right ?? 0) + edge;
      element.style.maxHeight = '';
      // Le panneau d’un outil a la première place : la bulle n’en garde que le texte.
      element.toggleAttribute('data-brief', Boolean(openPanel));
      const place = placeCallout({
        target: button,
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
  }, [compact, panel, shown, step]);

  useEffect(() => {
    if (!shown || !takesFocus.current) return;
    takesFocus.current = false;
    primary.current?.focus({ preventScroll: true });
  }, [shown, takesFocus]);

  // Une région d’annonce doit exister avant son texte pour être lue.
  const announcement = praised && step !== 'end' ? `${praises[step]}.`
    : step === 'end' ? `Guide de démarrage terminé. ${text}` : `Guide de démarrage, étape ${number} sur ${steps.length} : ${title}. ${text}`;
  const introduced = useRef(false);
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => {
      const reached = introduced.current || bubble.current?.contains(document.activeElement);
      introduced.current = true;
      setSpoken(reached ? announcement : `${announcement} Maj + Tab mène au guide depuis le tableau, Échap le ferme.`);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [announcement, shown]);

  const leave = () => close(Boolean(bubble.current?.contains(document.activeElement)));
  return <>
    <p className="sr-only" role="status">{spoken}</p>
    <section ref={bubble} className="first-steps" aria-label="Guide de démarrage" hidden={!shown} data-praised={praised || undefined}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        leave();
      }}>
      <div className="first-steps__card">
        <div className="first-steps__art" key={`art-${step}`}>
          <StepArt step={step}/>
          {praised && step !== 'end' && <p className="first-steps__praise"><span><Check size={20} strokeWidth={3} aria-hidden="true"/></span>{praises[step]}</p>}
        </div>
        <div className="first-steps__text" key={`text-${step}`}>
          <h2>{title}</h2>
          <p>{panel ? typeset(explain(step, { ...context, panel })) : text}</p>
        </div>
        <div className="first-steps__footer">
          <ol aria-label="Étapes du guide">{steps.map((id, index) => <li key={id}>
            <button type="button" aria-label={`Étape ${index + 1} : ${titles[id]}${done.includes(id) ? ', faite' : ''}`} aria-current={step === id ? 'step' : undefined}
              data-done={done.includes(id) || undefined} onClick={() => go(id)}><i aria-hidden="true">{done.includes(id) && <Check size={10} strokeWidth={4}/>}</i></button>
          </li>)}</ol>
          {step !== 'end' && <button type="button" className="text-button" onClick={leave}>Passer</button>}
          <button ref={primary} type="button" className="button button-primary" onClick={step === 'end' ? leave : next}>{step === 'end' ? 'Terminer' : 'Suivant'}</button>
        </div>
      </div>
    </section>
    <div ref={ring} className="first-steps__ring" hidden={!shown} key={`ring-${step}`} aria-hidden="true"/>
  </>;
}
