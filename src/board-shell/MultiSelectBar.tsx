import './multi-select-bar.css';
import { plural, t } from '../i18n/text.ts';

/** Remplace les barres du bas pendant « Choisir plusieurs ». */
export default function MultiSelectBar({ count, done }: { count: number; done: () => void }) {
  return <div className="multi-select-bar" role="group" aria-label={t('Choisir plusieurs objets')}>
    <p role="status">{count ? plural(count, '{count} objet choisi', '{count} objets choisis', { count }) : t('Touchez les objets à choisir')}</p>
    <button type="button" onClick={done}>{t('Terminé')}</button>
  </div>;
}
