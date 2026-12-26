import AccountSessions from '../AccountSessions';
import type { ApiRequest, User } from '../model';
import type { AccountSection } from './account-place';
import { ProfileSettings } from './AccountProfile';
import { LanguageSettings } from '../i18n/LanguageChoice';
import NavigationSettings from './NavigationSettings';
import NotificationSettings from './NotificationSettings';

/** Une page des réglages du compte. « Espaces » est la page de l’accueil qui les liste. */
export default function AccountPage({ user, request, section, onUser }: { user: User; request: ApiRequest; section: AccountSection; onUser: (user: User) => void }) {
  return <div className="account-page">
    {section === 'navigation' ? <NavigationSettings accountId={user.id}/>
      : section === 'notifications' ? <NotificationSettings accountId={user.id} request={request}/>
        : section === 'sessions' ? <div className="account-block"><AccountSessions request={request} accountId={user.id}/></div>
          : <><div className="account-block"><ProfileSettings user={user} request={request} onUser={onUser}/></div><LanguageSettings/></>}
  </div>;
}
