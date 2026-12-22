import { ChevronDown, Eye, EyeOff, Megaphone, Settings2, Star, UserRoundPlus, UsersRound } from 'lucide-react';
import { useId, useState } from 'react';
import { foldSearch } from './fold-search';
import type { Role } from '../model';
import { Avatar, Icon } from '../ui';
import './people.css';

export type PanelPerson = {
  id: string;
  name: string;
  color?: string;
  role?: Role;
  own?: boolean;
  online: boolean;
  following?: boolean;
  follower?: boolean;
};

const searchFrom = 8;
const abilities: Record<Role, { title: string; detail: string }> = {
  owner: { title: 'Propriétaire', detail: 'Peut voir, modifier et animer' },
  editor: { title: 'Éditeur', detail: 'Peut voir et modifier' },
  commenter: { title: 'Commentateur', detail: 'Peut voir et commenter' },
  viewer: { title: 'Lecteur', detail: 'Peut voir' },
};

type Commands = {
  /** Raison pour laquelle personne ne peut être suivi en ce moment. */
  blocked?: string;
  /** Raison pour laquelle personne ne peut être appelé sur ma vue en ce moment. */
  callBlocked?: string;
  follow: (person: PanelPerson) => void;
  ask?: (person?: PanelPerson) => void;
  gather?: (person?: PanelPerson) => void;
  manageAccess?: () => void;
};

function PersonRow({ person, open, toggle, commands }: { person: PanelPerson; open: boolean; toggle: () => void; commands: Commands }) {
  const card = useId();
  const { name, role, own, online, following, follower } = person;
  const { blocked, callBlocked, follow, ask, gather, manageAccess } = commands;
  const ability = role && abilities[role];
  const state = [ability?.title, following && 'vous suivez sa vue', follower && 'suit votre vue'].filter(Boolean).join(' · ');
  const invite = gather ?? ask;
  const note = blocked ?? (invite && callBlocked);
  return <li className="person" data-online={online}>
    <button type="button" className="person__row" aria-expanded={open} aria-controls={open ? card : undefined} onClick={toggle}>
      <span className="person__avatar"><Avatar name={name} color={online ? person.color : undefined} decorative/></span>
      <span className="person__name"><strong>{name}{own && ' (vous)'}</strong>{state && <small>{state}</small>}</span>
      {role === 'owner' && <Star className="person__star" size={14} fill="currentColor" aria-hidden="true"/>}
      <ChevronDown className="person__chevron" size={16} aria-hidden="true"/>
    </button>
    {open && <div className="person__card" id={card}>
      <p>{ability?.detail ?? 'Accès donné par un groupe ou un espace'}</p>
      {online && !own && <>
        <button type="button" className="button button-secondary" disabled={Boolean(blocked) && !following} onClick={() => follow(person)}>
          {following ? <EyeOff size={16}/> : <Eye size={16}/>}{following ? 'Arrêter de suivre' : 'Suivre sa vue'}</button>
        {invite && <button type="button" className="button button-secondary" disabled={Boolean(callBlocked)} onClick={() => invite(person)}>
          <Megaphone size={16}/>{gather ? 'Amener ici' : 'Proposer de me suivre'}</button>}
        {note && <p className="person__note">{note}</p>}
      </>}
      {manageAccess && !own && <button type="button" className="button button-secondary" onClick={manageAccess}><Settings2 size={16}/>Gérer les accès</button>}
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
    .sort((a, b) => Number(b.own ?? false) - Number(a.own ?? false) || a.name.localeCompare(b.name, 'fr'));
  const groups = [
    { label: 'En ligne', people: found.filter(({ online }) => online) },
    { label: 'Hors ligne', people: found.filter(({ online }) => !online) },
  ].filter(group => group.people.length);
  const company = people.some(({ online, own }) => online && !own);
  const { callBlocked, ask, gather } = commands;
  const call = gather ?? ask;
  return <div className="panel-body people-panel">
    {searchable && <label className="panel-search"><Icon name="search" size={15}/><input type="search" value={query} maxLength={160}
      aria-label="Rechercher une personne" placeholder="Rechercher une personne" onChange={event => setQuery(event.target.value)}/></label>}
    {company && call && <button type="button" className="button button-primary people-panel__call" disabled={Boolean(callBlocked)} title={callBlocked} onClick={() => call()}>
      <Megaphone size={16}/>{gather ? 'Rassembler tout le monde ici' : 'Demander à être suivi'}</button>}
    {!found.length && <p className="panel-empty" role="status">Personne ne correspond à cette recherche.</p>}
    {groups.map(({ label, people: group }) => <section key={label} aria-label={label}>
      <h3>{label} <span>{group.length}</span></h3>
      <ul>{group.map(person => <PersonRow key={person.id} person={person} commands={commands} open={open === person.id}
        toggle={() => setOpen(open === person.id ? undefined : person.id)}/>)}</ul>
    </section>)}
    {!company && !query && <p className="people-panel__alone"><UsersRound size={16} aria-hidden="true"/>Vous êtes seul sur ce tableau pour le moment.</p>}
    {invite && <button type="button" className="button button-secondary people-panel__invite" onClick={invite}><UserRoundPlus size={16}/>Inviter des personnes</button>}
  </div>;
}
