import { percentText } from '../percent.ts';
import { Focus, Map, Maximize, Minus, Plus } from 'lucide-react';
import { useCallback, useState, type Ref } from 'react';
import BoardContextMenu from '../BoardContextMenu';
import BarButton from './BarButton';
import { t } from '../i18n/text.ts';

const zoomLevels = [25, 50, 75, 100, 125, 150, 200];

export const focusModeStart = (touch: boolean) => touch ? t('Mode concentration. Touchez de nouveau ce bouton pour retrouver les barres.') : t('Mode concentration. Appuyez sur Échap pour retrouver les barres.');
export const focusModeEnd = t('Mode concentration terminé.');

/** Navigation, en bas à droite : tout afficher, vue d’ensemble, zoom et mode concentration. */
export default function NavigationBar({ percent, setZoom, zoomIn, zoomOut, fit, lost, minimap, focusMode }: {
  percent: number;
  setZoom: (percent: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  /** La vue ne montre aucun objet : le bouton le dit et ramène au contenu. */
  lost?: boolean;
  minimap?: { shown: boolean; toggle: () => void };
  focusMode?: { active: boolean; toggle: () => void; ref: Ref<HTMLButtonElement> };
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const close = useCallback((restoreFocus: boolean) => {
    if (restoreFocus) anchor?.focus({ preventScroll: true });
    setAnchor(undefined);
  }, [anchor]);
  return <div className="board-navigation-area" role="group" aria-label={t('Navigation dans le tableau')}>
    <div className="board-bar board-fit">
      <BarButton label={lost ? t('Cadrer le contenu') : t('Tout afficher (0)')} hint={lost ? t('Revenir au contenu du tableau (0)') : undefined} text={lost ? t('Cadrer le contenu') : undefined} icon={<Maximize size={19} aria-hidden="true"/>} onClick={fit}/>
    </div>
    <div className="board-bar board-navigation">
      {minimap && <BarButton label={t('Vue d’ensemble')} className="bar-wide" icon={<Map size={19} aria-hidden="true"/>} active={minimap.shown} onClick={minimap.toggle}/>}
      <BarButton label={t('Réduire le zoom')} className="bar-wide" icon={<Minus size={19} aria-hidden="true"/>} onClick={zoomOut}/>
      <button type="button" className="zoom-percent" aria-label={t('Niveau de zoom : {percent}%', { percent })} aria-haspopup="menu" aria-expanded={Boolean(anchor)}
        onClick={event => setAnchor(anchor ? undefined : event.currentTarget)}>{percent}%</button>
      {anchor && <BoardContextMenu anchor={anchor} label={t('Niveaux de zoom')} focusChecked close={close}
        actions={zoomLevels.map(level => ({
          label: level === 100 ? t('100 % · Taille réelle') : percentText(level), icon: null, checked: percent === level, run: () => setZoom(level),
        }))}/>}
      <BarButton label={t('Augmenter le zoom')} className="bar-wide" icon={<Plus size={19} aria-hidden="true"/>} onClick={zoomIn}/>
      {focusMode && <BarButton ref={focusMode.ref} className="focus-mode-button" label={t('Mode concentration')} icon={<Focus size={19} aria-hidden="true"/>}
        active={focusMode.active} onClick={focusMode.toggle}/>}
    </div>
  </div>;
}
