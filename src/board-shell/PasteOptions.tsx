import { useId, useRef, useState } from 'react';
import type { ExternalBoardPaste, ExternalPasteKind, ExternalPasteMode } from '../external-board-paste';
import { Dialog, Icon } from '../ui';
import { navigateChoiceGrid } from './grid-navigation';
import './tool-panel.css';
import './paste-options.css';
import { t } from '../i18n/text.ts';

const kinds: readonly ExternalPasteKind[] = ['link-cards', 'table', 'cell-notes', 'row-notes', 'paragraphs', 'block'];
/** Des lignes sans colonnes sont d’abord des idées : un post-it chacune. */
const lineKinds: readonly ExternalPasteKind[] = ['link-cards', 'row-notes', 'paragraphs', 'block', 'table'];

const cards: Record<ExternalPasteKind, { action: string; detail: string }> = {
  'link-cards': { action: t('Coller en cartes'), detail: t('Chaque adresse devient une carte à ouvrir.') },
  table: { action: t('Coller en tableau'), detail: t('Garde les lignes et les colonnes.') },
  'cell-notes': { action: t('Un post-it par cellule'), detail: t('Chaque cellule remplie devient un post-it.') },
  'row-notes': { action: t('Coller en post-it'), detail: t('Chaque ligne devient un post-it.') },
  paragraphs: { action: t('Coller en paragraphes'), detail: t('Chaque ligne devient un bloc de texte.') },
  block: { action: t('Coller en un paragraphe'), detail: t('Tout le texte reste dans un seul bloc.') },
};

/** Traits qui figurent le texte : x, y, longueur. */
function Lines({ at, className }: { at: readonly (readonly [number, number, number])[]; className?: string }) {
  return <path className={className} d={at.map(([x, y, length]) => `M${x} ${y}h${length}`).join('')}/>;
}

function Notes({ at, side }: { at: readonly (readonly [number, number])[]; side: number }) {
  return <>
    {at.map(([x, y]) => <rect key={`${x} ${y}`} className="paste-art__note" x={x} y={y} width={side} height={side} rx="2"/>)}
    <Lines className="paste-art__ink" at={at.flatMap(([x, y], index) => [[x + side * .2, y + side * .42, side * (index % 2 ? .44 : .6)],
      [x + side * .2, y + side * .64, side * (index % 3 ? .5 : .34)]] as const)}/>
  </>;
}

function Drawing({ kind, headers }: { kind: ExternalPasteKind; headers: boolean }) {
  return <svg className="paste-card__art" viewBox="0 0 150 92" aria-hidden="true">
    {kind === 'link-cards' && <>
      {[15, 49].map(y => <rect key={y} className="paste-art__sheet" x="33" y={y} width="84" height="27" rx="5"/>)}
      <Lines className="paste-art__title" at={[[42, 25, 46], [42, 59, 36]]}/>
      <Lines at={[[42, 33.5, 28], [42, 67.5, 34]]}/>
    </>}
    {kind === 'table' && <>
      <rect className="paste-art__sheet" x="25" y="12" width="100" height="68" rx="5"/>
      <path className={`paste-art__header${headers ? '' : ' is-neutral'}`} d="M30 12h90a5 5 0 0 1 5 5v12H25V17a5 5 0 0 1 5-5Z"/>
      <path className="paste-art__grid" d="M25 29h100M25 46h100M25 63h100M58.5 12v68M91.5 12v68"/>
      <Lines className={headers ? 'paste-art__title' : undefined} at={[[32, 20.5, 18], [65, 20.5, 15], [98, 20.5, 19]]}/>
      <Lines at={[[32, 37.5, 14], [65, 37.5, 19], [98, 37.5, 11], [32, 54.5, 19], [65, 54.5, 12], [98, 54.5, 17], [32, 71.5, 12], [65, 71.5, 17], [98, 71.5, 14]]}/>
    </>}
    {kind === 'cell-notes' && <Notes side={25} at={[[31, 18], [62.5, 18], [94, 18], [31, 49], [62.5, 49], [94, 49]]}/>}
    {kind === 'row-notes' && <Notes side={33} at={[[38, 10], [78, 10], [38, 50]]}/>}
    {kind === 'paragraphs' && <>
      {[11, 36, 61].map(y => <rect key={y} className="paste-art__sheet" x="33" y={y} width="84" height="20" rx="3"/>)}
      <Lines at={[[40, 18, 62], [40, 24.5, 38], [40, 43, 68], [40, 49.5, 24], [40, 68, 54], [40, 74.5, 44]]}/>
    </>}
    {kind === 'block' && <>
      <rect className="paste-art__sheet" x="33" y="13" width="84" height="66" rx="4"/>
      <Lines at={[[42, 25, 66], [42, 35.5, 58], [42, 46, 66], [42, 56.5, 62], [42, 67, 34]]}/>
    </>}
  </svg>;
}

/** Choix de la forme d’un texte collé : une carte par format, celles que ce texte dépasse gardent leur place et disent pourquoi. */
export default function PasteOptions({ plan, error, restoreFocus, choose, pasteImage, close, dynamic }: {
  plan: ExternalBoardPaste; error?: string; restoreFocus?: HTMLElement | null; choose: (mode: ExternalPasteMode) => void;
  /** Le presse-papiers porte aussi une image de ce contenu. */
  pasteImage?: () => void; close: () => void;
  /** Ce tableau reçoit des tableaux dynamiques. */
  dynamic?: boolean;
}) {
  const id = useId();
  const first = useRef<HTMLButtonElement>(null);
  const [headers, setHeaders] = useState(true);
  const [live, setLive] = useState(false);
  const offered = new Map(plan.modes.map(mode => [mode.kind, mode]));
  const refused = new Map(plan.refused.map(({ kind, reason }) => [kind, reason]));
  const table = offered.get('table');
  const unheaded = table?.kind === 'table' ? table.unheaded : undefined;
  const listed = (kind: ExternalPasteKind) => offered.has(kind) || refused.has(kind);
  const cells = listed('cell-notes');
  const shown = (cells ? kinds : lineKinds).filter(listed);
  const preferred = shown.find(kind => offered.has(kind));

  function pick(mode: ExternalPasteMode) {
    choose(mode.kind === 'table' ? { ...mode, ...(!headers && mode.unheaded), ...(dynamic && live && { dynamic: true }) } : mode);
  }

  return <Dialog title={t('Options de collage')} icon="paste" wide initialFocus={first} restoreFocus={restoreFocus} onClose={close}>
    <div className="paste-options__intro">
      <p>{t('Choisissez la forme de votre texte.')}</p>
      <p className="paste-options__preview">{plan.preview}</p>
      {plan.notice && <p className="paste-options__notice" role="note">{plan.notice}</p>}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <ul className="paste-options" data-cards={shown.length} onKeyDown={navigateChoiceGrid}>
      {shown.map(kind => {
        const mode = offered.get(kind);
        const { action, detail } = cards[kind];
        return <li key={kind} className={`paste-card${mode ? '' : ' is-refused'}`} data-kind={kind}>
          <Drawing kind={kind} headers={headers}/>
          <p id={`${id}-${kind}`}>{refused.get(kind) ?? (mode?.kind === 'paragraphs' && mode.grouped
            ? t('Long document\u00a0: ses paragraphes se suivent dans {count} textes.', { count: mode.texts.length }) : detail)}{mode?.kind === 'table' && !unheaded && t(' Une ligne d’en-têtes en plus n’y tient pas.')}
            {mode && 'styles' in mode && mode.styles?.some(({ lost }) => lost) && t(' Sans la mise en forme, trop riche pour cette forme.')}</p>
          {mode?.kind === 'table' && <label className="tool-panel__switch paste-card__switch">
            <span>{t('Première ligne comme en-têtes')}</span>
            <input type="checkbox" role="switch" checked={headers || !unheaded} disabled={!unheaded}
              aria-describedby={unheaded ? undefined : `${id}-${kind}`} onChange={event => setHeaders(event.target.checked)}/>
          </label>}
          {mode?.kind === 'table' && dynamic && <label className="tool-panel__switch paste-card__switch">
            <span>{t('Tableau dynamique')}</span>
            <input type="checkbox" role="switch" checked={live} onChange={event => setLive(event.target.checked)}/>
          </label>}
          <button type="button" className="button button-secondary" ref={kind === preferred ? first : undefined} disabled={!mode}
            aria-describedby={`${id}-${kind}`} onClick={() => { if (mode) pick(mode); }}>
            {kind === 'row-notes' && cells ? t('Un post-it par ligne') : action}</button>
        </li>;
      })}
    </ul>
    {pasteImage && <button type="button" className="button button-secondary paste-options__image" onClick={pasteImage}><Icon name="image"/>{t('Coller comme image')}</button>}
  </Dialog>;
}
