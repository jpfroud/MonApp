import { adminHref } from '../admin/admin-place';
import type { SpaceRequests } from '../model';
import { plural, t } from '../i18n/text.ts';

/** L’administration déjà ouverte sur ces demandes ne change pas d’adresse : ce signal la fait relire. */
export const spaceRequestsOpened = 'canevif:space-requests-opened';

/** Demandes pour rejoindre un espace que l’on administre. Les noms se lisent dans l’administration ; un tableau ouvert reste en place. */
export default function SpaceRequestNotices({ requests = [], close }: { requests?: SpaceRequests[]; close: () => void }) {
  const onBoard = new URLSearchParams(window.location.search).has('board');
  return requests.length > 0 && <section aria-labelledby="inbox-space-requests"><h3 id="inbox-space-requests" className="inbox-period">{t('Demandes pour rejoindre un espace')}</h3>
    <ul className="inbox-list">{requests.map(({ organizationId, organizationName, count }) => <li key={organizationId} className="inbox-unread">
      <a className="inbox-entry" href={`/${adminHref(organizationId, 'membres')}`} {...(onBoard ? { target: '_blank', rel: 'noopener' } : { onClick: () => { close(); window.dispatchEvent(new Event(spaceRequestsOpened)); } })}>
        <strong>{organizationName}</strong>
        <span>{plural(count, '1 demande à examiner', '{count} demandes à examiner', { count })}{onBoard && t(' · autre onglet')}</span>
      </a></li>)}</ul></section>;
}
