import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ApiRequest, BoardSummary } from '../model';
import { Dialog } from '../ui';
import { createsRooms, proposedSpaceName, untitledBoard, type Organization, type Room, type RoomRecord } from './home-data';
import { createBoardFromTemplate, templateMessage, type BoardTemplate } from '../templates/template-data';
import TemplatesWindow from '../templates/TemplatesWindow';
import { organizationsPath, request as workspaceRequest, useWorkspaces } from './workspace-api';
import { t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

const message = (error: unknown) => error instanceof Error ? error.message : t('Une erreur est survenue.');

type CreateBoardProps = {
  request: ApiRequest; accountId: string; rooms: readonly Room[] | null; roomId?: string; restoreFocus?: HTMLElement | null;
  /** Espace choisi dans la colonne : le premier salon où l’on y crée est proposé, ou l’espace lui-même. */ organizationId?: string;
  /** Espaces où un tableau peut naître sans salon ; absent si le serveur ne le propose pas. */ spaces?: readonly Organization[];
  /** Tableau à dupliquer : même fenêtre, avec son nom et son salon proposés. */ copyOf?: Pick<BoardSummary, 'id' | 'name' | 'organizationId'>;
  /** Le serveur propose des modèles ; `first` : choisir le modèle avant le nom. */ templates?: 'offered' | 'first';
  /** Ce qui empêche de quitter le tableau ouvert. */ obstacle?: () => string | undefined; close: () => void; /** Rend `false` si l’ouverture est refusée. */ openBoard: (id: string, board?: BoardSummary) => boolean | void;
};

/** Salons rangés sous leur espace de travail, quand il y en a plusieurs. */
export function RoomOptions({ rooms }: { rooms: readonly { id: string; name: string; organizationName?: string }[] }) {
  const names = [...new Set(rooms.map(room => room.organizationName))];
  const list = (name?: string) => rooms.filter(room => room.organizationName === name).map(room => <option key={room.id} value={room.id}>{room.name}</option>);
  return names.length > 1 ? names.map(name => <optgroup key={name ?? ''} label={name ?? t('Cet espace')}>{list(name)}</optgroup>) : <>{list(names[0])}</>;
}

/** Chaque espace, d’abord sans salon, puis ses salons ; un salon d’un espace où l’on est invité garde le sien. */
function PlaceOptions({ spaces, rooms }: { spaces: readonly Organization[]; rooms: readonly Room[] }) {
  return <>
    {spaces.map(({ id, name }) => <optgroup key={id} label={name}><option value={id}>{t('{name}, sans salon', { name })}</option>
      {rooms.filter(room => room.organizationId === id).map(room => <option key={room.id} value={room.id}>{room.name}</option>)}</optgroup>)}
    <RoomOptions rooms={rooms.filter(room => !spaces.some(space => space.id === room.organizationId))}/>
  </>;
}

/** Création, ou copie, par nom et emplacement. */
export function CreateBoardDialog({ request, accountId, rooms, roomId, organizationId, spaces, copyOf, templates, restoreFocus, obstacle, close, openBoard }: CreateBoardProps) {
  const name = useRef<HTMLInputElement>(null);
  const [choosing, setChoosing] = useState(templates === 'first');
  const [template, setTemplate] = useState<BoardTemplate>();
  /** Nom saisi avant d’aller choisir un modèle. */
  const typed = useRef('');
  /** Demande en cours : réessayée telle quelle, elle rend le tableau déjà créé si seule la réponse s’est perdue. */
  const attempt = useRef({ wanted: '', requestId: '' });
  const [chosen, setChosen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState('');
  const [elsewhere, setElsewhere] = useState(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // La copie d’un tableau d’organisation reste dans cette organisation.
  const available = rooms?.filter(room => room.canCreate && (!copyOf?.organizationId || room.organizationId === copyOf.organizationId)) ?? [];
  // Une copie suit les règles de sa propre commande : « Sans salon » y désigne déjà l’espace du tableau.
  const open = copyOf ? [] : spaces?.filter(space => space.role !== 'guest') ?? [];
  const chosenSpace = organizationId ? available.find(room => room.organizationId === organizationId)?.id
    ?? open.find(space => space.id === organizationId)?.id : undefined;
  const wanted = chosen ?? roomId ?? chosenSpace ?? '';
  const space = open.find(({ id }) => id === wanted);
  const place = space || available.some(room => room.id === wanted) ? wanted : '';
  // Le salon attendu manque : le tableau ne part pas ailleurs sans un choix explicite.
  const missing = Boolean(wanted) && rooms !== null && !place;
  const copyName = copyOf && t('{name} (copie)', { name: copyOf.name.slice(0, 111).replace(/\p{Surrogate}$/u, '') });
  const noun = copyOf ? t('Dupliquer le tableau') : t('Nouveau tableau');

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get('name') ?? '').trim();
    if (busy || missing) return;
    const blocked = obstacle?.();
    if (blocked) { setError(blocked); return; }
    setBusy(true);
    setError('');
    const wantedBoard = { name: title || untitledBoard, ...(space ? { organizationId: space.id } : place && { spaceId: place }) };
    if (attempt.current.wanted !== JSON.stringify(wantedBoard)) attempt.current = { wanted: JSON.stringify(wantedBoard), requestId: crypto.randomUUID() };
    try {
      const { board } = await (copyOf
        ? request<{ board: BoardSummary }>(`/boards/${encodeURIComponent(copyOf.id)}/duplicate`, 'POST', { name: title || copyName, spaceId: place || null, requestId: attempt.current.requestId },
          AbortSignal.timeout(30_000), { 'X-Canevif-Account': accountId })
        : template ? createBoardFromTemplate(accountId, template.id, { name: title || template.name, ...(space ? { organizationId: space.id } : place && { spaceId: place }) }).then(board => ({ board }))
        : request<{ board: BoardSummary }>('/boards', 'POST', { ...wantedBoard, requestId: attempt.current.requestId },
          AbortSignal.timeout(15_000), { 'X-Canevif-Account': accountId }));
      if (!mounted.current) return;
      // Un serveur revenu à une version précédente range le tableau ailleurs : la personne l’apprend avant de l’ouvrir.
      if (space && board.organizationId !== space.id) { setElsewhere(true); setCreated(board.id); return; }
      if (openBoard(board.id, board) === false) setCreated(board.id);
    } catch (failure) { setError(template ? templateMessage(failure) : message(failure)); }
    finally { setBusy(false); }
  }

  if (choosing) return <TemplatesWindow accountId={accountId} restoreFocus={restoreFocus} hint={t('Choisissez un modèle : il devient le point de départ d’un nouveau tableau.')}
    choose={chosenTemplate => { setTemplate(chosenTemplate); setChoosing(false); setError(''); }}
    close={() => { if (templates === 'first' && !template) close(); else setChoosing(false); }}/>;
  if (created) return <Dialog title={noun} icon="boards" restoreFocus={restoreFocus} onClose={close}>
    <p role="status">{elsewhere ? t('Votre tableau est créé, mais dans vos tableaux personnels : l’espace n’a pas pu le recevoir.')
      : t('Votre tableau est créé. Des modifications de celui-ci restent à enregistrer avant de le quitter.')}</p>
    <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close}>{t('Rester ici')}</button>
      <button type="button" className="button button-primary" onClick={() => { openBoard(created); }}>{t('Ouvrir le nouveau tableau')}</button></div>
  </Dialog>;
  return <Dialog title={noun} icon="boards" initialFocus={name} restoreFocus={restoreFocus} dismissible={!busy} onClose={close}>
    <form className="stack-form" onSubmit={create}>
      <label>{t('Nom du tableau')}<input name="name" ref={name} maxLength={120} autoComplete="off" placeholder={template?.name ?? untitledBoard}
        defaultValue={copyOf ? copyName : typed.current} onFocus={copyOf && (event => event.currentTarget.select())}
        onChange={event => { typed.current = event.currentTarget.value; }}/></label>
      {templates && !copyOf && (template ? <div className="create-template"><span>{rich('Modèle : {name}', { name: <strong>{template.name}</strong> })}</span>
        <button type="button" className="text-button" disabled={busy} onClick={() => setChoosing(true)}>{t('Changer')}</button>
        <button type="button" className="text-button" disabled={busy} onClick={() => { setTemplate(undefined); name.current?.focus(); }}>{t('Tableau vierge')}</button></div>
        : <button type="button" className="button button-secondary" disabled={busy} onClick={() => setChoosing(true)}>{t('Partir d’un modèle')}</button>)}
      <label>{t('Emplacement')}<select value={missing ? 'missing' : place} disabled={!rooms || busy} onChange={event => setChosen(event.currentTarget.value)}>
        {missing && <option value="missing" disabled>{t('Choisir un emplacement')}</option>}
        <option value="">{copyOf?.organizationId ? t('Sans salon') : t('Tableaux personnels')}</option>
        {open.length ? <PlaceOptions spaces={open} rooms={available}/> : <RoomOptions rooms={available}/>}
      </select></label>
      <p className="field-hint">{missing ? copyOf ? t('Vous ne pouvez pas créer dans le salon de ce tableau. Choisissez où ranger la copie.') : t('Le salon actuel n’est pas disponible pour créer un tableau.') : space ? t('Il sera rangé dans {name}. Vous seul y aurez accès, jusqu’à ce que vous le partagiez. Si vous quittez l’espace, il y reste.', { name: space.name }) : place ? t('Les membres du salon y auront accès.') : t('Vous seul y aurez accès, jusqu’à ce que vous le partagiez.')}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={close}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={busy || !rooms || missing}>{busy ? copyOf ? t('Copie…') : t('Création…') : copyOf ? t('Dupliquer') : t('Créer le tableau')}</button></div>
    </form>
  </Dialog>;
}

/** La même création depuis un tableau ouvert, qui ne connaît pas encore les salons. */
export default function StandaloneCreateBoard(props: Omit<CreateBoardProps, 'rooms' | 'spaces'>) {
  const { rooms, organizations, boardSpaces } = useWorkspaces(props.accountId);
  return <CreateBoardDialog {...props} spaces={boardSpaces} rooms={rooms ?? (organizations.error ? [] : null)}/>;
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
  /** Même demande, même identifiant : après une réponse perdue, réessayer ne crée rien en double. */
  const asked = useRef(new Map<string, string>());
  function requestFor(kind: string, name: string) {
    const key = `${kind} ${name}`;
    const id = asked.current.get(key) ?? crypto.randomUUID();
    asked.current.set(key, id);
    return id;
  }
  return { busy, error, run, requestFor };
}

/** Un salon a besoin d’un espace de travail : la même fenêtre n’en crée un que pour qui n’est membre d’aucun. */
export function CreateRoomDialog({ accountId, userName, organizations, organizationId, restoreFocus, close, spaceCreated, created }: {
  accountId: string; userName: string; organizations: readonly Organization[]; organizationId: string; restoreFocus?: HTMLElement | null; close: () => void;
  /** L’espace existe dès cet instant, même si le salon échoue ensuite. */ spaceCreated: (organization: Organization) => void; created: (room: RoomRecord) => void;
}) {
  const space = useRef<HTMLInputElement>(null);
  /** Espace déjà créé quand le salon a échoué : un nouvel essai ne le crée pas deux fois. */
  const opened = useRef<Organization | undefined>(undefined);
  const name = useRef<HTMLInputElement>(null);
  const { busy, error, run, requestFor } = useCreation(close);
  const owned = organizations.filter(createsRooms);
  const reserved = !owned.length && organizations.some(({ role }) => role !== 'guest');
  const [chosen, setChosen] = useState(owned.some(item => item.id === organizationId) ? organizationId : owned[0]?.id ?? '');
  return <Dialog title={t('Nouveau salon')} icon="lock" initialFocus={name} restoreFocus={restoreFocus} onClose={close}>
    {reserved ? <><p>{t('Votre espace de travail réserve la création de salons aux personnes qui l’administrent. Demandez-leur ce salon.')}</p>
      <div className="dialog-actions"><button type="button" className="button button-primary" onClick={close}>{t('Fermer')}</button></div></> : <form className="stack-form" onSubmit={event => {
      event.preventDefault();
      const title = name.current?.value.trim();
      const spaceName = space.current?.value.trim();
      if (!title || (!chosen && !spaceName)) return;
      const headers = { 'X-Canevif-Account': accountId };
      void run(async signal => {
        if (!chosen && !opened.current) {
          opened.current = (await workspaceRequest<{ organization: Organization }>(organizationsPath, signal, 'POST', { name: spaceName, requestId: requestFor('space', spaceName!) }, headers)).organization;
          spaceCreated(opened.current);
        }
        return workspaceRequest<{ space: RoomRecord }>(`${organizationsPath}/${encodeURIComponent(chosen || opened.current!.id)}/spaces`, signal, 'POST', { name: title, requestId: requestFor(`room ${chosen}`, title) }, headers);
      }, ({ space: room }) => created(room));
    }}>
      <label>{t('Nom du salon')}<input ref={name} required maxLength={120} placeholder={t('Équipe design')} autoComplete="off"/></label>
      {chosen ? <label>{t('Organisation du salon')}<select value={chosen} disabled={busy} onChange={event => setChosen(event.currentTarget.value)}>
        {owned.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        : <label>{t('Nom de l’espace de travail')}<input ref={space} required maxLength={120} defaultValue={proposedSpaceName(userName)} readOnly={busy || Boolean(opened.current)}
          autoComplete="off"/></label>}
      <p className="field-hint">{t('Un salon est privé : seules les personnes ajoutées voient ses tableaux. Vous en serez éditeur : vous verrez et pourrez modifier tous ses tableaux.')}
        {!chosen && t(' Il se range dans un espace de travail, créé en même temps.')}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={busy}>{busy ? t('Création…') : t('Créer le salon')}</button></div>
    </form>}
  </Dialog>;
}

export function CreateOrganizationDialog({ accountId, restoreFocus, close, created }: {
  accountId: string; restoreFocus?: HTMLElement | null; close: () => void; created: (organization: Organization) => void;
}) {
  const name = useRef<HTMLInputElement>(null);
  const { busy, error, run, requestFor } = useCreation(close);
  return <Dialog title={t('Créer une organisation')} icon="people" initialFocus={name} restoreFocus={restoreFocus} onClose={close}>
    <form className="stack-form" onSubmit={event => {
      event.preventDefault();
      const title = name.current?.value.trim();
      if (title) void run(signal => workspaceRequest<{ organization: Organization }>(organizationsPath, signal, 'POST', { name: title, requestId: requestFor('space', title) },
        { 'X-Canevif-Account': accountId }), ({ organization }) => created(organization));
    }}>
      <label>{t('Nom de l’organisation')}<input ref={name} required maxLength={120} placeholder={t('Studio Horizon')} autoComplete="off"/></label>
      <p className="field-hint">{t('Une organisation réunit une équipe et ses salons. Vous en serez propriétaire.')}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={busy}>{busy ? t('Création…') : t('Enregistrer l’organisation')}</button></div>
    </form>
  </Dialog>;
}
