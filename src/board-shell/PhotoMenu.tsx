import { Camera, Images } from 'lucide-react';
import BoardContextMenu from '../BoardContextMenu';
import { t } from '../i18n/text.ts';

/** Le bouton touché, ou « Plus d’outils » quand « Photo » n’a pas trouvé place dans la barre : son panneau vient de se fermer. */
export function photoAnchor(trigger: HTMLButtonElement, toolbar: HTMLElement | null) {
  return toolbar?.contains(trigger) ? trigger : toolbar?.querySelector<HTMLButtonElement>('[data-tool="more"]') ?? trigger;
}

/** Ce que « Photo » propose, au téléphone. */
export default function PhotoMenu({ anchor, pick, close }: { anchor: HTMLButtonElement; pick: (camera: boolean) => void; close: (restoreFocus: boolean) => void }) {
  return <BoardContextMenu anchor={anchor} label={t('Photo')} close={close} actions={[
    { label: t('Prendre une photo'), icon: <Camera size={18}/>, run: () => pick(true) },
    { label: t('Choisir des photos'), icon: <Images size={18}/>, run: () => pick(false) },
  ]}/>;
}
