import { ArrowLeft, ChartNoAxesColumn, FolderInput, KeyRound, Palette, ScrollText, Share2, ShieldCheck, Users, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { adminHref, adminSections, type AdminSection } from './admin-place';
import { t } from '../i18n/text.ts';

const icons: Record<AdminSection, LucideIcon> = {
  apercu: ChartNoAxesColumn, membres: Users, connexion: KeyRound, partage: Share2, donnees: ShieldCheck, couleurs: Palette, mural: FolderInput, journal: ScrollText,
};

/** Colonne de l’administration, à la place de celle de l’accueil. Le nom de l’espace ouvre le même menu qu’à l’accueil. */
export default function AdminSidebar({ organizationId, colors, menu, section, leave, close }: {
  organizationId: string; /** Le serveur connaît les couleurs de l’espace. */ colors: boolean; menu: ReactNode; section: AdminSection; leave: () => void; close: () => void;
}) {
  return <>
    <button type="button" className="home-entry" onClick={leave}><ArrowLeft size={18} aria-hidden="true"/><span>{t('Retour à l’accueil')}</span></button>
    <div className="home-side-section">
      {menu}
      <ul>{adminSections.filter(({ id }) => colors || id !== 'couleurs').map(({ id, label }) => {
        const SectionIcon = icons[id];
        return <li key={id}><a className="home-entry" href={adminHref(organizationId, id)} aria-current={id === section ? 'page' : undefined} onClick={close}>
          <SectionIcon size={18} aria-hidden="true"/><span>{label}</span></a></li>;
      })}</ul>
    </div>
  </>;
}
