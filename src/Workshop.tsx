import { useId, useRef, useState, type FormEvent } from 'react';
import { useWorkshop, type VoteState, type WorkshopAction } from './use-workshop';
import { workshopTitles } from './workshop-sections';
import './workshop.css';
import { locale, plural, t } from './i18n/text.ts';
import { useUnsavedWriting } from './unsaved-writing';

const icons = {
  plus: <path d="M12 5v14M5 12h14"/>,
  check: <path d="m5 12 4 4 10-10"/>,
  vote: <path d="m3 7 2 2 3-4m-5 9 2 2 3-4m3-5h9m-9 7h9m-9 6h9"/>,
  remove: <path d="m6 6 12 12M18 6 6 18"/>,
};

function Icon({ name, size }: { name: keyof typeof icons; size: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>;
}

interface Controls {
  facilitator: boolean;
  /** Le serveur sait reconnaître le vote à fermer. */
  shared: boolean;
  busy: boolean;
  perform: (action: WorkshopAction) => Promise<boolean>;
}

function NewVoteForm({ busy, finish, perform }: Pick<Controls, 'busy' | 'perform'> & { finish: () => void }) {
  const nextId = useRef(2);
  const [options, setOptions] = useState([{ id: 0, value: '' }, { id: 1, value: '' }]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const writing = useUnsavedWriting([title, ...options.map(option => option.value)].filter(text => text.trim()).join('\n'));

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = options.map(option => option.value.trim());
    if (!title.trim() || values.some(value => !value)) {
      setError(t('Saisissez une question et complétez chaque option.'));
      return;
    }
    if (new Set(values.map(value => value.toLocaleLowerCase(locale))).size !== values.length) {
      setError(t('Chaque option doit être différente.'));
      return;
    }
    setError('');
    writing.done();
    if (await perform({ action: 'vote-start', title: title.trim(), options: values })) finish();
    else writing.again();
  }

  return (
    <form className="workshop-form workshop-vote-form" onSubmit={start}>
      <label>{t('Question')}<input maxLength={140} required autoFocus value={title} disabled={busy} placeholder={t('Quel sujet prioriser ?')} onChange={event => setTitle(event.target.value)}/></label>
      <fieldset>
        <legend>{t('Options')}</legend>
        <div className="workshop-options">
          {options.map((option, index) => (
            <div className="workshop-option-input" key={option.id}>
              <input aria-label={t('Option {number}', { number: index + 1 })} maxLength={100} required value={option.value} placeholder={t('Option {number}', { number: index + 1 })} disabled={busy} onChange={event => setOptions(current => current.map(item => item.id === option.id ? { ...item, value: event.target.value } : item))}/>
              {options.length > 2 && <button className="workshop-icon-button" aria-label={t('Retirer l’option {number}', { number: index + 1 })} type="button" disabled={busy} onClick={() => setOptions(current => current.filter(item => item.id !== option.id))}><Icon name="remove" size={15}/></button>}
            </div>
          ))}
        </div>
      </fieldset>
      {options.length < 10 && <button className="workshop-text-button" type="button" disabled={busy} onClick={() => {
        const id = nextId.current++;
        setOptions(current => [...current, { id, value: '' }]);
      }}><Icon name="plus" size={15}/>{' '}{t('Ajouter une option')}</button>}
      {error && <p className="workshop-error" role="alert">{error}</p>}
      <div className="workshop-actions">
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => { writing.done(); finish(); }}>{t('Annuler')}</button>
        <button className="button button-primary" type="submit" disabled={busy}>{t('Ouvrir le vote')}</button>
      </div>
    </form>
  );
}

function OpenVote({ vote, facilitator, shared, busy, perform }: Controls & { vote: VoteState }) {
  const name = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const chosen = draft ?? vote.myOptionId;
  const saved = Boolean(vote.myOptionId) && (draft === null || draft === vote.myOptionId);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosen && await perform({ action: 'vote-cast', optionId: chosen })) setDraft(null);
  }

  return (
    <>
      <form className="workshop-form" onSubmit={submit}>
        <fieldset className="workshop-choices">
          <legend>{vote.title}</legend>
          {vote.options.map(option => (
            <label className="workshop-choice" key={option.id}>
              <input type="radio" name={name} value={option.id} checked={chosen === option.id} disabled={busy} onChange={() => setDraft(option.id)}/>
              <span>{option.label}</span>
            </label>
          ))}
        </fieldset>
        {saved && <p className="workshop-vote-saved" role="status"><Icon name="check" size={15}/>{' '}{t('Votre vote a été enregistré.')}</p>}
        {!saved && <button className="button button-primary workshop-button" type="submit" disabled={busy || !chosen}>{vote.myOptionId ? t('Modifier mon vote') : t('Voter')}</button>}
      </form>
      {facilitator && <button className="button button-secondary workshop-button" type="button" disabled={busy}
        onClick={() => void perform({ action: 'vote-close', ...(shared && { expectedVoteId: vote.id }) })}>{t('Clore le vote')}</button>}
    </>
  );
}

function VoteResults({ vote }: { vote: VoteState }) {
  const total = vote.options.reduce((sum, option) => sum + option.count, 0);
  return (
    <div className="workshop-results">
      <h4>{vote.title}</h4>
      <p className="workshop-muted">{total === 0 ? t('Aucune voix') : plural(total, '1 voix exprimée', '{count} voix exprimées', { count: total })}</p>
      <ul>
        {vote.options.map(option => (
          <li key={option.id}>
            <div><span>{option.label}</span><strong aria-label={plural(option.count, '{count} voix', '{count} voix', { count: option.count })}>{option.count}</strong></div>
            <div className="workshop-result-track" aria-hidden="true"><span style={{ transform: `scaleX(${total ? option.count / total : 0})` }}/></div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function VoteSection({ vote, facilitator, shared, busy, perform }: Controls & { vote: VoteState | null }) {
  const titleId = useId();
  const [creating, setCreating] = useState(false);
  return (
    <section className="workshop-card" aria-labelledby={titleId}>
      <header className="workshop-card-heading">
        <span className="workshop-icon workshop-vote-icon"><Icon name="vote" size={17}/></span>
        <h3 id={titleId}>{t('Vote')}</h3>
        {vote && <span className={`workshop-state${vote.active ? ' is-running' : ''}`} role="status">{vote.active ? t('Ouvert') : t('Clos')}</span>}
      </header>
      {vote?.active ? <OpenVote key={vote.id} vote={vote} facilitator={facilitator} shared={shared} busy={busy} perform={perform}/> : (
        <>
          {vote && <VoteResults vote={vote}/>}
          {!vote && !creating && <p className="workshop-muted">{t('Aucun vote ouvert.')}</p>}
          {facilitator && (creating ? <NewVoteForm busy={busy} perform={perform} finish={() => setCreating(false)}/> : (
            <button className="button button-secondary workshop-button" type="button" disabled={busy} onClick={() => setCreating(true)}><Icon name="plus" size={15}/>{' '}{t('Créer un vote')}</button>
          ))}
        </>
      )}
    </section>
  );
}

export default function Workshop({ boardId, accountId, facilitator, shared }: { boardId: string; accountId: string; facilitator: boolean; shared: boolean }) {
  const { snapshot, syncError, actionError, busy, perform, refresh } = useWorkshop(boardId, accountId);
  const controls = { facilitator, shared, busy, perform };
  return (
    <div className="workshop" role="group" aria-label={workshopTitles.vote}>
      {!snapshot && !syncError && <p className="workshop-muted" role="status">{t('Connexion aux outils d’atelier…')}</p>}
      {syncError && (
        <div className="workshop-sync-error" role="status">
          <span>{snapshot ? t('La synchronisation est interrompue.') : t('L’atelier est indisponible.')}</span>
          <button className="workshop-text-button" type="button" onClick={refresh}>{t('Réessayer')}</button>
        </div>
      )}
      {actionError && <p className="workshop-error" role="alert">{actionError}</p>}
      {snapshot && <VoteSection vote={snapshot.vote} {...controls}/>}
    </div>
  );
}
