import { useRef } from 'react';
import type { Organization } from '../home/home-data';
import { organizationsPath } from '../home/workspace-api';
import { Dialog } from '../ui';
import { useHeldAddress } from './admin-place';
import type { AdminMember } from './AdminMembers';
import { accountRequest, Feedback, useAction, useRead } from './shared';
import { locale, t, tc } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

const organizationPath = (organization: Organization) => `${organizationsPath}/${encodeURIComponent(organization.id)}`;

type Change = 'administrator' | 'member' | 'owner' | 'guest';
type Text = { title: string; confirm: string; busy: string; effects: string[]; notice: string };

function wording(change: Change, name: string, space: string, self: boolean, current: AdminMember['role']): Text {
  if (change === 'administrator') return { title: t('Nommer {name} administrateur\u00a0?', { name }), confirm: t('Nommer administrateur'), busy: t('Nomination…'),
    notice: t('{name} administre maintenant l’espace.', { name }), effects: [
      t('Cette personne pourra gérer les membres, les salons et les réglages de «\u00a0{space}\u00a0», et nommer d’autres administrateurs.', { space }),
      t('Elle n’ouvre pas pour autant les tableaux des autres, et ne peut pas se donner un accès elle-même.'),
      t('Ouvrir l’espace aux visiteurs, lever un gel et céder l’espace restent à son propriétaire.'),
    ] };
  if (change === 'guest') return { title: t('Convertir {name} en invité\u00a0?', { name }), confirm: t('Convertir en invité'), busy: t('Conversion…'),
    notice: t('{name} est maintenant invité.', { name }), effects: [
      t('Cette personne garde ses salons et les tableaux où elle travaille déjà.'),
      t('Elle ne pourra plus créer, dupliquer ni recevoir de tableau dans l’espace, ni inviter quelqu’un.'),
      ...(current === 'administrator' ? [t('Elle perd l’administration de l’espace, qui ne lui sera pas rendue.')] : []),
      t('Si elle possède un tableau de l’espace, elle le transmet d’abord.'),
    ] };
  if (change === 'member' && current === 'guest') return { title: t('Convertir {name} en membre\u00a0?', { name }), confirm: t('Convertir en membre'), busy: t('Conversion…'),
    notice: t('{name} est maintenant membre.', { name }), effects: [
      t('Cette personne pourra créer des tableaux dans les salons où elle écrit, et les partager.'),
      t('Elle pourra ouvrir les tableaux accessibles à tout l’espace.'),
      t('Ses salons ne changent pas.'),
    ] };
  if (change === 'member') return { title: self ? t('Ne plus administrer cet espace\u00a0?') : t('Retirer l’administration à {name}\u00a0?', { name }), confirm: t('Retirer l’administration'), busy: t('Retrait…'),
    notice: t('{name} est de nouveau simple membre.', { name }), effects: [
      self ? t('La page Administration se ferme tout de suite pour vous.') : t('La page Administration se ferme tout de suite pour cette personne.'),
      t('Ses salons et ses tableaux ne changent pas.'),
    ] };
  return { title: t('Proposer l’espace à {name}\u00a0?', { name }), confirm: tc('espace', 'Envoyer la proposition'), busy: t('Envoi…'),
    notice: t('Proposition envoyée à {name}.', { name }), effects: [
      t('Si cette personne accepte, elle devient propriétaire de «\u00a0{space}\u00a0» et vous en restez administrateur.', { space }),
      t('Rien ne change avant son accord. La proposition l’attend dans «\u00a0Mes espaces\u00a0» pendant 7\u00a0jours\u00a0: prévenez-la.'),
      t('Aucun tableau ne change de propriétaire.'),
    ] };
}

/** Nommer ou retirer un administrateur, ou proposer de céder l’espace : les effets d’abord, la confirmation ensuite. */
export function RoleDialog({ member, change, organization, accountId, restoreFocus, refresh, saved, close }: {
  member: AdminMember; change: Change; organization: Organization; accountId: string; restoreFocus: HTMLElement;
  refresh: () => void; saved: (notice: string) => void; close: () => void;
}) {
  const action = useAction();
  useHeldAddress(action.busy);
  const cancel = useRef<HTMLButtonElement>(null);
  const text = wording(change, member.name, organization.name, member.userId === accountId, member.role);
  const base = organizationPath(organization);
  async function confirm() {
    const done = await action.run(signal => change === 'owner'
      ? accountRequest(accountId)(`${base}/ownership`, signal, 'PUT', { userId: member.userId })
      : accountRequest(accountId)(`${base}/administrators/${encodeURIComponent(member.userId)}`, signal, 'PUT', { role: change, expectedRole: member.role }),
    () => saved(text.notice));
    if (!done) refresh();
  }
  return <Dialog title={text.title} icon="people" initialFocus={cancel} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <p className="dialog-subtitle"><bdi>{member.email}</bdi></p>
    <ul className="admin-consequences" aria-label={t('Ce qui change')}>{text.effects.map(effect => <li key={effect}>{effect}</li>)}</ul>
    <Feedback error={action.error}/>
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={action.busy} onClick={close}>{t('Annuler')}</button>
      <button type="button" className="button button-primary" disabled={action.busy} onClick={() => void confirm()}>{action.busy ? text.busy : text.confirm}</button></div>
  </Dialog>;
}

type Offer = { from: string; to: string; mine: boolean; expiresAt: string };

/** La proposition de céder l’espace, chez la personne qui l’a faite et chez celle qui peut l’accepter. */
export function OwnershipOffer({ organization, accountId, revision = 0, changed }: { organization: Organization; accountId: string; revision?: number; changed: () => void }) {
  const base = `${organizationPath(organization)}/ownership`;
  const reading = useRead<{ offer: Offer | null }>(base, 'ownership', accountId, true, revision);
  const action = useAction();
  const offer = reading.data?.offer;
  if (!offer) return null;
  const answer = (accept: boolean) => action.run(signal => accountRequest(accountId)(accept ? `${base}/accept` : base, signal, accept ? 'POST' : 'DELETE', {}),
    () => { reading.refresh(); changed(); });
  const until = new Date(offer.expiresAt).toLocaleDateString(locale, { day: 'numeric', month: 'long' });
  return <div className="admin-offer" role="group" aria-label={t('Proposition pour {name}', { name: organization.name })}>
    <p>{offer.mine ? <>{rich('{from} vous propose de devenir propriétaire de «\u00a0{name}\u00a0». Vous en gérerez les membres et les réglages.', { from: <bdi>{offer.from}</bdi>, name: <bdi>{organization.name}</bdi> })}</>
      : <>{rich('Vous avez proposé cet espace à {to}, qui n’a pas encore répondu.', { to: <bdi>{offer.to}</bdi> })}</>}{' '}{t('Valable jusqu’au {until}.', { until })}</p>
    <Feedback error={action.error}/>
    <span>{offer.mine && <button type="button" className="button button-primary" disabled={action.busy} onClick={() => void answer(true)}>{t('Accepter')}</button>}
      <button type="button" className="button button-secondary" disabled={action.busy} onClick={() => void answer(false)}>{offer.mine ? t('Refuser') : t('Annuler la proposition')}</button></span>
  </div>;
}
