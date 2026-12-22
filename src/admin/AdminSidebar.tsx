import { ArrowLeft, ChartNoAxesColumn, KeyRound, ScrollText, Share2, ShieldCheck, Users, type LucideIcon } from 'lucide-react';
import type { Organization } from '../home/home-data';
import { adminHref, adminSections, type AdminSection } from './admin-place';

const icons: Record<AdminSection, LucideIcon> = {
  apercu: ChartNoAxesColumn, membres: Users, connexion: KeyRound, partage: Share2, donnees: ShieldCheck, journal: ScrollText,
};

/** Colonne de l’administration, à la place de celle de l’accueil. */
export default function AdminSidebar({ organization, section, leave, close }: {
  organization: Organization; section: AdminSection; leave: () => void; close: () => void;
}) {
  return <>
    <button type="button" className="home-entry" onClick={leave}><ArrowLeft size={18} aria-hidden="true"/><span>Retour à l’accueil</span></button>
    <div className="home-side-section">
      <p className="admin-space"><i aria-hidden="true">{organization.name.trim()[0]?.toLocaleUpperCase('fr')}</i>
        <span><strong>{organization.name}</strong><small>Administration</small></span></p>
      <ul>{adminSections.map(({ id, label }) => {
        const SectionIcon = icons[id];
        return <li key={id}><a className="home-entry" href={adminHref(organization.id, id)} aria-current={id === section ? 'page' : undefined} onClick={close}>
          <SectionIcon size={18} aria-hidden="true"/><span>{label}</span></a></li>;
      })}</ul>
    </div>
  </>;
}
