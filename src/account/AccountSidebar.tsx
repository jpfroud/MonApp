import { ArrowLeft, Bell, Building2, MonitorSmartphone, Mouse, UserRound, type LucideIcon } from 'lucide-react';
import type { User } from '../model';
import { Avatar } from '../ui';
import { accountHref, accountSections, type AccountSection } from './account-place';
import { t } from '../i18n/text.ts';

const icons: Record<AccountSection, LucideIcon> = { profil: UserRound, navigation: Mouse, notifications: Bell, espaces: Building2, sessions: MonitorSmartphone };

/** Colonne des réglages du compte, à la place de celle de l’accueil. */
export default function AccountSidebar({ user, section, leave, close }: { user: User; section: AccountSection; leave: () => void; close: () => void }) {
  return <>
    <button type="button" className="home-entry" onClick={leave}><ArrowLeft size={18} aria-hidden="true"/><span>{t('Retour à l’accueil')}</span></button>
    <div className="home-side-section">
      <p className="account-side-person"><Avatar name={user.name} small decorative/><span><strong>{user.name}</strong><small>{t('Réglages du compte')}</small></span></p>
      <ul>{accountSections.map(({ id, label }) => {
        const SectionIcon = icons[id];
        return <li key={id}><a className="home-entry" href={accountHref(id)} aria-current={id === section ? 'page' : undefined} onClick={close}>
          <SectionIcon size={18} aria-hidden="true"/><span>{label}</span></a></li>;
      })}</ul>
    </div>
  </>;
}
