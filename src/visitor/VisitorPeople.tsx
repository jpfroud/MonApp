import { useLayoutEffect, useRef } from 'react';
import BoardPanel from '../board-panels/BoardPanel';
import PeoplePanel, { type PanelPerson } from '../board-panels/PeoplePanel';
import { visitorAbility, type VisitorIdentity } from './identity';
import type { VisitorPresence } from './use-visitor-presence';
import { t } from '../i18n/text.ts';

const animatorAbility = { title: t('Anime la séance'), detail: t('Vous pouvez suivre sa vue') };
const memberAbility = { title: t('Membre'), detail: t('Participe avec son compte') };

/** Volet Personnes d’un visiteur : qui est là et les gestes de suivi. Les rôles et les accès restent entre membres. */
export default function VisitorPeople({ presence, name, identity, blocked, compact, close }: {
  presence: VisitorPresence;
  name: string;
  identity: VisitorIdentity;
  blocked?: string;
  /** Au téléphone, le volet couvre le tableau : suivre quelqu’un le referme. */
  compact: boolean;
  close: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const { people, following, followers, follow } = presence;
  const listed: PanelPerson[] = [
    { id: 'visitor', name, animal: identity.animal, color: presence.ownColor, ability: visitorAbility, own: true, online: true },
    ...people.map(person => ({ ...person, ability: person.animal ? visitorAbility : presence.watching ? animatorAbility : memberAbility, online: true,
      following: following?.id === person.id, follower: followers.some(({ id }) => id === person.id) })),
  ];
  return <BoardPanel title={t('Personnes')} icon="people" heading={heading} blockShortcuts="plain" closeOnEscape="idle" close={close}>
    <PeoplePanel people={listed} blocked={blocked} held={following?.held} follow={person => {
      follow(person.following ? null : person);
      if (compact) close();
    }}/>
  </BoardPanel>;
}
