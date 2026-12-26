import { ChevronDown, Eye, EyeOff, LayoutGrid, Megaphone, Settings2, Star, UserRoundPlus, UsersRound } from 'lucide-react';
import { useId, useState } from 'react';
import { foldSearch } from './fold-search';
import type { Role } from '../model';
import { Icon } from '../ui';
import { PersonAvatar, type AvatarPerson } from '../visitor/identity';
import './people.css';
import { locale, t } from '../i18n/text.ts';

export type PanelPerson = AvatarPerson & {
  id: string;
  role?: Role;
  /** Remplace le rôle : une personne venue sans compte, ou vue par elle. */
  ability?: { title: string; detail: string };
  /** Anime le tableau : son propriétaire, ou une personne qu’il a désignée. */
  animator?: boolean;
  own?: boolean;
  online: boolean;
  following?: boolean;
  follower?: boolean;
};

const searchFrom = 8;
const abilities: Record<Role, { title: string; detail: string }> = {
  owner: { title: t('Propriétaire'), detail: t('Peut voir, modifier et animer') },
  editor: { title: t('Éditeur'), detail: t('Peut voir et modifier') },
  commenter: { title: t('Commentateur'), detail: t('Peut voir et commenter') },
  viewer: { title: t('Lecteur'), detail: t('Peut voir') },
};
const animates = { title: t('Animateur'), detail: t('Peut voir, modifier et animer') };

type Commands = {
  /** Raison pour laquelle personne ne peut suivre ni être appelé en ce moment. */
  blocked?: string;
  /** Quelqu’un guide ma vue : je ne peux pas non plus arrêter de suivre. */
  held?: boolean;
  follow: (person: PanelPerson) => void;
  ask?: (person?: PanelPerson) => void;
  gather?: (person?: PanelPerson) => void;
  manageAccess?: () => void;
  /** Page de la personne, dans un nouvel onglet : le tableau reste ouvert. */
  page?: (person: PanelPerson) => string;
  /** Donner ou retirer le rôle d’animateur ; la personne propriétaire seulement. */
  designate?: (person: PanelPerson, animator: boolean) => void;
};

function PersonRow({ person, open, toggle, commands }: { person: PanelPerson; open: boolean; toggle: () => void; commands: Commands }) {
  const card = useId();
  const { name, role, animator, own, online, following, follower } = person;
  const { blocked, held, follow, ask, gather, manageAccess, designate, page } = commands;
  const ability = person.ability ?? (role && (animator && role !== 'owner' ? animates : abilities[role]));
  const state = [ability?.title, following && t('vous suivez sa vue'), follower && t('suit votre vue')].filter(Boolean).join(' · ');
  const invite = gather ?? ask;
  return <li className="person" data-online={online}>
    <button type="button" className="person__row" aria-expanded={open} aria-controls={open ? card : undefined} onClick={toggle}>
      <span className="person__avatar"><PersonAvatar name={name} color={online ? person.color : undefined} animal={person.animal}/></span>
      <span className="person__name"><strong>{own ? t('{name} (vous)', { name }) : name}</strong>{state && <small>{state}</small>}</span>
      {animator && <Star className="person__star" size={14} fill="currentColor" aria-hidden="true"/>}
      <ChevronDown className="person__chevron" size={16} aria-hidden="true"/>
    </button>
    {open && <div className="person__card" id={card}>
      <p>{ability?.detail ?? t('Accès donné par un groupe ou un espace')}</p>
      {online && !own && <>
        <button type="button" className="button button-secondary" disabled={Boolean(blocked) && (held || !following)} onClick={() => follow(person)}>
          {following ? <EyeOff size={16}/> : <Eye size={16}/>}{following ? t('Arrêter de suivre') : t('Suivre sa vue')}</button>
        {invite && <button type="button" className="button button-secondary" disabled={Boolean(blocked)} onClick={() => invite(person)}>
          <Megaphone size={16}/>{gather ? t('Amener ici') : t('Proposer de me suivre')}</button>}
        {blocked && <p className="person__note">{blocked}</p>}
      </>}
      {designate && role === 'editor' && <label className="person__animator">
        <input type="checkbox" checked={Boolean(animator)} onChange={() => designate(person, !animator)}/>{t('Peut animer')}</label>}
      {page && !person.ability && <a className="button button-secondary" href={page(person)} target="_blank" rel="noopener"><LayoutGrid size={16} aria-hidden="true"/>{own ? t('Voir vos tableaux') : t('Voir ses tableaux')}</a>}
      {manageAccess && !own && !person.ability && <button type="button" className="button button-secondary" onClick={manageAccess}><Settings2 size={16}/>{t('Gérer les accès')}</button>}
    </div>}
  </li>;
}

/** Volet Personnes : qui est là, qui a accès, le rôle de chacun et les gestes de suivi. */
export default function PeoplePanel({ people, invite, ...commands }: Commands & { people: PanelPerson[]; invite?: () => void }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string>();
  const searchable = people.length >= searchFrom;
  const wanted = searchable ? foldSearch(query.trim()) : '';
  const found = people.filter(({ name }) => foldSearch(name).includes(wanted))
    .sort((a, b) => Number(b.own ?? false) - Number(a.own ?? false) || a.name.localeCompare(b.name, locale));
  const groups = [
    { label: t('En ligne'), people: found.filter(({ online }) => online) },
    { label: t('Hors ligne'), people: found.filter(({ online }) => !online) },
  ].filter(group => group.people.length);
  const company = people.some(({ online, own }) => online && !own);
  const { blocked, ask, gather } = commands;
  const call = gather ?? ask;
  return <div className="panel-body people-panel">
    {searchable && <label className="panel-search"><Icon name="search" size={15}/><input type="search" value={query} maxLength={160}
      aria-label={t('Rechercher une personne')} placeholder={t('Rechercher une personne')} onChange={event => setQuery(event.target.value)}/></label>}
    {company && call && <button type="button" className="button button-primary people-panel__call" disabled={Boolean(blocked)} onClick={() => call()}>
      <Megaphone size={16}/>{gather ? t('Rassembler tout le monde ici') : t('Demander à être suivi')}</button>}
    {company && call && blocked && <p className="person__note">{blocked}</p>}
    {!found.length && <p className="panel-empty" role="status">{t('Personne ne correspond à cette recherche.')}</p>}
    {groups.map(({ label, people: group }) => <section key={label} aria-label={label}>
      <h3>{label} <span>{group.length}</span></h3>
      <ul>{group.map(person => <PersonRow key={person.id} person={person} commands={commands} open={open === person.id}
        toggle={() => setOpen(open === person.id ? undefined : person.id)}/>)}</ul>
    </section>)}
    {!company && !query && <p className="people-panel__alone"><UsersRound size={16} aria-hidden="true"/>{t('Vous êtes seul sur ce tableau pour le moment.')}</p>}
    {invite && <button type="button" className="button button-secondary people-panel__invite" onClick={invite}><UserRoundPlus size={16}/>{t('Inviter des personnes')}</button>}
  </div>;
}
