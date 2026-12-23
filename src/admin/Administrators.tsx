import { useRef } from 'react';
import type { Organization } from '../home/home-data';
import { organizationsPath } from '../home/workspace-api';
import { Dialog } from '../ui';
import { useHeldAddress } from './admin-place';
import type { AdminMember } from './AdminMembers';
import { accountRequest, Feedback, useAction, useRead } from './shared';

const organizationPath = (organization: Organization) => `${organizationsPath}/${encodeURIComponent(organization.id)}`;

type Change = 'administrator' | 'member' | 'owner' | 'guest';
type Text = { title: string; confirm: string; busy: string; effects: string[]; notice: string };

function wording(change: Change, name: string, space: string, self: boolean, current: AdminMember['role']): Text {
  if (change === 'administrator') return { title: `Nommer ${name} administrateur\u00a0?`, confirm: 'Nommer administrateur', busy: 'Nomination…',
    notice: `${name} administre maintenant l’espace.`, effects: [
      `Cette personne pourra gérer les membres, les salons et les réglages de «\u00a0${space}\u00a0», et nommer d’autres administrateurs.`,
      'Elle n’ouvre pas pour autant les tableaux des autres, et ne peut pas se donner un accès elle-même.',
      'Ouvrir l’espace aux visiteurs, lever un gel et céder l’espace restent à son propriétaire.',
    ] };
  if (change === 'guest') return { title: `Convertir ${name} en invité\u00a0?`, confirm: 'Convertir en invité', busy: 'Conversion…',
    notice: `${name} est maintenant invité.`, effects: [
      'Cette personne garde ses salons et les tableaux où elle travaille déjà.',
      'Elle ne pourra plus créer, dupliquer ni recevoir de tableau dans l’espace, ni inviter quelqu’un.',
      ...(current === 'administrator' ? ['Elle perd l’administration de l’espace, qui ne lui sera pas rendue.'] : []),
      'Si elle possède un tableau de l’espace, elle le transmet d’abord.',
    ] };
  if (change === 'member' && current === 'guest') return { title: `Convertir ${name} en membre\u00a0?`, confirm: 'Convertir en membre', busy: 'Conversion…',
    notice: `${name} est maintenant membre.`, effects: [
      'Cette personne pourra créer des tableaux dans les salons où elle écrit, et les partager.',
      'Elle pourra ouvrir les tableaux accessibles à tout l’espace.',
      'Ses salons ne changent pas.',
    ] };
  if (change === 'member') return { title: self ? 'Ne plus administrer cet espace\u00a0?' : `Retirer l’administration à ${name}\u00a0?`, confirm: 'Retirer l’administration', busy: 'Retrait…',
    notice: `${name} est de nouveau simple membre.`, effects: [
      self ? 'La page Administration se ferme tout de suite pour vous.' : 'La page Administration se ferme tout de suite pour cette personne.',
      'Ses salons et ses tableaux ne changent pas.',
    ] };
  return { title: `Proposer l’espace à ${name}\u00a0?`, confirm: 'Envoyer la proposition', busy: 'Envoi…',
    notice: `Proposition envoyée à ${name}.`, effects: [
      `Si cette personne accepte, elle devient propriétaire de «\u00a0${space}\u00a0» et vous en restez administrateur.`,
      'Rien ne change avant son accord. La proposition l’attend dans «\u00a0Mes espaces\u00a0» pendant 7\u00a0jours\u00a0: prévenez-la.',
      'Aucun tableau ne change de propriétaire.',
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
    <ul className="admin-consequences" aria-label="Ce qui change">{text.effects.map(effect => <li key={effect}>{effect}</li>)}</ul>
    <Feedback error={action.error}/>
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={action.busy} onClick={close}>Annuler</button>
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
  const until = new Date(offer.expiresAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  return <div className="admin-offer" role="group" aria-label={`Proposition pour ${organization.name}`}>
    <p>{offer.mine ? <><bdi>{offer.from}</bdi> vous propose de devenir propriétaire de «&nbsp;<bdi>{organization.name}</bdi>&nbsp;». Vous en gérerez les membres et les réglages.</>
      : <>Vous avez proposé cet espace à <bdi>{offer.to}</bdi>, qui n’a pas encore répondu.</>} Valable jusqu’au {until}.</p>
    <Feedback error={action.error}/>
    <span>{offer.mine && <button type="button" className="button button-primary" disabled={action.busy} onClick={() => void answer(true)}>Accepter</button>}
      <button type="button" className="button button-secondary" disabled={action.busy} onClick={() => void answer(false)}>{offer.mine ? 'Refuser' : 'Annuler la proposition'}</button></span>
  </div>;
}
