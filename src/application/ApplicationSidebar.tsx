import { ArrowLeft, Building2, KeyRound, ScrollText, Settings2, UserRoundX, Users, type LucideIcon } from 'lucide-react';
import { applicationHref, applicationSections, type ApplicationSection } from './application-place';
import { t } from '../i18n/text.ts';

const icons: Record<ApplicationSection, LucideIcon> = { visiteurs: UserRoundX, espaces: Building2, comptes: Users, connexion: KeyRound, journal: ScrollText };

/** Colonne de l’administration générale, à la place de celle de l’accueil. */
export default function ApplicationSidebar({ section, leave, close }: { section: ApplicationSection; leave: () => void; close: () => void }) {
  return <>
    <button type="button" className="home-entry" onClick={leave}><ArrowLeft size={18} aria-hidden="true"/><span>{t('Retour à l’accueil')}</span></button>
    <div className="home-side-section">
      <p className="application-side-title"><Settings2 size={18} aria-hidden="true"/><strong>{t('Administration générale')}</strong></p>
      <ul>{applicationSections.map(({ id, label }) => {
        const SectionIcon = icons[id];
        return <li key={id}><a className="home-entry" href={applicationHref(id)} aria-current={id === section ? 'page' : undefined} onClick={close}>
          <SectionIcon size={18} aria-hidden="true"/><span>{label}</span></a></li>;
      })}</ul>
    </div>
  </>;
}
