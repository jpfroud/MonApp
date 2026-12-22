import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ApiRequest, BoardSummary } from '../model';
import { Dialog } from '../ui';
import type { Organization, Room, RoomRecord } from './home-data';
import { organizationsPath, request as workspaceRequest, useWorkspaces } from './workspace-api';

const message = (error: unknown) => error instanceof Error ? error.message : 'Une erreur est survenue.';

type CreateBoardProps = {
  request: ApiRequest; accountId: string; rooms: readonly Room[] | null; roomId?: string; restoreFocus?: HTMLElement | null;
  mayLeave?: () => boolean; close: () => void; /** Rend `false` si l’ouverture est refusée. */ openBoard: (id: string) => boolean | void;
};

/** Création par nom et emplacement. */
export function CreateBoardDialog({ request, accountId, rooms, roomId, restoreFocus, mayLeave, close, openBoard }: CreateBoardProps) {
  const name = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState('');
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const available = rooms?.filter(room => room.canCreate) ?? [];
  const wanted = chosen ?? roomId ?? '';
  const place = available.some(room => room.id === wanted) ? wanted : '';
  // Le salon attendu manque : le tableau ne part pas ailleurs sans un choix explicite.
  const missing = Boolean(roomId) && chosen === undefined && rooms !== null && !place;
  const several = new Set(available.map(room => room.organizationId)).size > 1;

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get('name') ?? '').trim();
    if (busy || missing || !title || mayLeave?.() === false) return;
    setBusy(true);
    setError('');
    try {
      const { board } = await request<{ board: BoardSummary }>('/boards', 'POST', { name: title, ...(place && { spaceId: place }) },
        AbortSignal.timeout(15_000), { 'X-MonApp-Account': accountId });
      if (!mounted.current) return;
      if (openBoard(board.id) === false) setCreated(board.id);
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }

  if (created) return <Dialog title="Nouveau tableau" icon="boards" restoreFocus={restoreFocus} onClose={close}>
    <p role="status">Votre tableau est créé. Des modifications de celui-ci restent à enregistrer avant de le quitter.</p>
    <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close}>Rester ici</button>
      <button type="button" className="button button-primary" onClick={() => { openBoard(created); }}>Ouvrir le nouveau tableau</button></div>
  </Dialog>;
  return <Dialog title="Nouveau tableau" icon="boards" initialFocus={name} restoreFocus={restoreFocus} dismissible={!busy} onClose={close}>
    <form className="stack-form" onSubmit={create}>
      <label>Nom du tableau<input name="name" ref={name} required maxLength={120} placeholder="Atelier produit" autoComplete="off"/></label>
      <label>Emplacement<select value={missing ? 'missing' : place} disabled={!rooms || busy} onChange={event => setChosen(event.currentTarget.value)}>
        {missing && <option value="missing" disabled>Choisir un emplacement</option>}
        <option value="">Tableaux personnels</option>
        {available.map(room => <option key={room.id} value={room.id}>{several ? `${room.name} · ${room.organizationName}` : room.name}</option>)}
      </select></label>
      <p className="field-hint">{missing ? 'Le salon actuel n’est pas disponible pour créer un tableau.' : place ? 'Les membres du salon y auront accès.' : 'Vous seul y aurez accès, jusqu’à ce que vous le partagiez.'}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={close}>Annuler</button>
        <button className="button button-primary" disabled={busy || !rooms || missing}>{busy ? 'Création…' : 'Créer le tableau'}</button></div>
    </form>
  </Dialog>;
}

/** La même création depuis un tableau ouvert, qui ne connaît pas encore les salons. */
export default function StandaloneCreateBoard(props: Omit<CreateBoardProps, 'rooms'>) {
  const { rooms, organizations } = useWorkspaces(props.accountId);
  return <CreateBoardDialog {...props} rooms={rooms ?? (organizations.error ? [] : null)}/>;
}

function useCreation(close: () => void) {
  const lifetime = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  async function run<T>(work: (signal: AbortSignal) => Promise<T>, done: (result: T) => void) {
    const signal = lifetime.current?.signal;
    if (busy || !signal) return;
    setBusy(true);
    setError('');
    try {
      const result = await work(signal);
      if (signal.aborted) return;
      done(result);
      close();
    } catch (failure) {
      if (!signal.aborted) { setError(message(failure)); setBusy(false); }
    }
  }
  return { busy, error, run };
}

export function CreateRoomDialog({ accountId, organizations, organizationId, restoreFocus, close, created }: {
  accountId: string; organizations: readonly Organization[]; organizationId: string; restoreFocus?: HTMLElement | null; close: () => void; created: (room: RoomRecord) => void;
}) {
  const name = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useCreation(close);
  const owned = organizations.filter(item => item.role === 'owner');
  const [chosen, setChosen] = useState(owned.some(item => item.id === organizationId) ? organizationId : owned[0]?.id ?? '');
  return <Dialog title="Nouveau salon" icon="lock" initialFocus={name} restoreFocus={restoreFocus} onClose={close}>
    <form className="stack-form" onSubmit={event => {
      event.preventDefault();
      const title = name.current?.value.trim();
      if (title && chosen) void run(signal => workspaceRequest<{ space: RoomRecord }>(`${organizationsPath}/${encodeURIComponent(chosen)}/spaces`, signal, 'POST',
        { name: title }, { 'X-MonApp-Account': accountId }), ({ space }) => created(space));
    }}>
      <label>Nom du salon<input ref={name} required maxLength={120} placeholder="Équipe design" autoComplete="off"/></label>
      <label>Organisation du salon<select value={chosen} disabled={busy} onChange={event => setChosen(event.currentTarget.value)}>
        {owned.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <p className="field-hint">Un salon est privé : seules les personnes que vous y ajoutez voient ses tableaux.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close}>Annuler</button>
        <button className="button button-primary" disabled={busy || !chosen}>{busy ? 'Création…' : 'Créer le salon'}</button></div>
    </form>
  </Dialog>;
}

export function CreateOrganizationDialog({ accountId, restoreFocus, close, created }: {
  accountId: string; restoreFocus?: HTMLElement | null; close: () => void; created: (organization: Organization) => void;
}) {
  const name = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useCreation(close);
  return <Dialog title="Créer une organisation" icon="people" initialFocus={name} restoreFocus={restoreFocus} onClose={close}>
    <form className="stack-form" onSubmit={event => {
      event.preventDefault();
      const title = name.current?.value.trim();
      if (title) void run(signal => workspaceRequest<{ organization: Organization }>(organizationsPath, signal, 'POST', { name: title },
        { 'X-MonApp-Account': accountId }), ({ organization }) => created(organization));
    }}>
      <label>Nom de l’organisation<input ref={name} required maxLength={120} placeholder="Studio Horizon" autoComplete="off"/></label>
      <p className="field-hint">Une organisation réunit une équipe et ses salons. Vous en serez propriétaire.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close}>Annuler</button>
        <button className="button button-primary" disabled={busy}>{busy ? 'Création…' : 'Enregistrer l’organisation'}</button></div>
    </form>
  </Dialog>;
}
