import { ArrowLeft, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ApiRequest, BoardSummary, Member, Snapshot } from '../model';
import { OwnerAccessRequests, RequestBoardAccess } from '../AccessRequests';
import BoardOwnership from '../BoardOwnership';
import { Avatar, Dialog, Icon } from '../ui';
import { adminHref } from '../admin/admin-place';
import { useBoardModule } from '../use-board-module';
import { roleOf } from './access';
import { AdvancedSettings, type AdvancedTab } from './AdvancedSettings';
import { GeneralAccessRow } from './GeneralAccess';
import { InviteForm } from './InviteForm';
import { InviteList } from './InviteList';
import { useInvitations } from './invitations';
import { PendingInvitations } from './PendingInvitations';
import { PeopleList } from './PeopleList';
import { SingleUseInvitation } from './SingleUseInvitation';
import { linkEffect, useGeneralAccess } from './use-general-access';
import { useVisitorLink } from './use-visitor-link';
import { LinkAddress, LostLinkPrompt, VisitorAccessRow, VisitorLinkSettings } from './VisitorAccess';
import { installationRefusal, opensInAdministration, refusalText, shortRefusal, type VisitorRefusals } from './visitor-refusal';
import './sharing.css';
import { plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

const loadBoardGroupGrants = () => import('../BoardGroupGrants');
const noMembers: Member[] = [];

export interface ShareDialogProps {
  board: BoardSummary;
  accountId: string;
  request: ApiRequest;
  /** Adresse du tableau pour les personnes qui ont déjà accès. */
  boardUrl: string;
  members?: Member[];
  memberReadFailed: boolean;
  canShare: boolean;
  /** Un éditeur qui peut inviter, sans rien changer aux accès des autres. */
  canInvite: boolean;
  allowVisitorLinks: boolean;
  allowVisitorContribution: boolean;
  visitorAccessRevision: number;
  /** L’instance accepte l’ajout direct par adresse ; sinon elle impose une invitation à usage unique. */
  directGrants: boolean;
  /** Le serveur propose les membres de l’espace et liste les invitations en attente. */
  memberInvitations: boolean;
  /** Ouvre « Intégrer dans une page », quand ce tableau le permet. */
  embed?: () => void;
  /** Le serveur sait changer le droit d’une personne déjà présente. */
  roleChanges: boolean;
  /** Le serveur connaît l’accès général du tableau. */
  generalAccess: boolean;
  /** Le propriétaire peut désigner des animateurs sur ce serveur. */
  canDesignate: boolean;
  accessRequestRevision: number;
  /** S’ouvre sur les personnes qui ont accès. */
  people?: boolean;
  close: () => void;
  onMembers: (members: Member[]) => void;
  onBoard: (board: BoardSummary) => void;
  /** Pour ce qui ferme la fenêtre ; le reste s’affiche dedans. */
  notify: (message: string) => void;
}

/** Dans une organisation, la politique de liens se relit à chaque ouverture : l’instantané du tableau peut dater. */
function useVisitorPolicy({ board, accountId, request, canShare, allowVisitorLinks, allowVisitorContribution, visitorAccessRevision }: ShareDialogProps) {
  const [policy, setPolicy] = useState<{ scope: string; links: boolean; contribution: boolean; refusals?: VisitorRefusals } | { scope: string; failed: true }>();
  const organization = canShare && Boolean(board.organizationId);
  const scope = JSON.stringify([board.id, board.organizationId, board.spaceId, board.classification?.id, board.classification?.restrictReplication, accountId, visitorAccessRevision]);
  useEffect(() => {
    if (!organization) return;
    const controller = new AbortController();
    void request<Pick<Snapshot, 'visitorLinks' | 'visitorContribution' | 'visitorRefusals'>>(`/boards/${encodeURIComponent(board.id)}?metadata=1&members=0`, 'GET', undefined,
      AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-Canevif-Account': accountId })
      .then(data => { if (!controller.signal.aborted) setPolicy({ scope, links: data.visitorLinks === true, contribution: data.visitorContribution === true, refusals: data.visitorRefusals }); })
      .catch(() => { if (!controller.signal.aborted) setPolicy({ scope, failed: true }); });
    return () => controller.abort();
  }, [accountId, board.id, organization, request, scope]);
  if (!board.organizationId) return { links: canShare && allowVisitorLinks, contribution: allowVisitorContribution,
    unavailable: allowVisitorLinks ? undefined : installationRefusal(), noContribution: shortRefusal('installation') };
  if (policy?.scope !== scope) return { links: false, contribution: false, checking: true, unavailable: t('Vérification de l’accès sans compte…') };
  if ('failed' in policy) return { links: false, contribution: false, unavailable: t('Impossible de vérifier l’accès sans compte.') };
  return { links: canShare && policy.links, contribution: policy.contribution,
    unavailable: policy.links ? undefined : refusalText(policy.refusals?.links), noContribution: shortRefusal(policy.refusals?.contribution),
    settings: policy.refusals?.manages && opensInAdministration(policy.refusals.links ?? policy.refusals.contribution) ? `/${adminHref(board.organizationId, 'partage')}` : undefined };
}

type View = 'share' | 'people' | 'advanced';

/** Partager, d’un coup d’œil : inviter, deux droits à choisir, un lien à copier. Les personnes et les réglages ont chacun leur vue, derrière. */
export default function ShareDialog(props: ShareDialogProps) {
  const { board, accountId, request, boardUrl, members, memberReadFailed, canShare, canInvite, directGrants, memberInvitations, embed, roleChanges, generalAccess, canDesignate, accessRequestRevision, close, onMembers, onBoard, notify } = props;
  const [view, setView] = useState<View>(props.people ? 'people' : 'share');
  const [tab, setTab] = useState<AdvancedTab>('link');
  const showSettings = useCallback(() => { setTab('link'); setView('advanced'); }, []);
  const policy = useVisitorPolicy(props);
  const visitor = useVisitorLink({ boardId: board.id, accountId, request, enabled: policy.links, canContribute: policy.contribution, showSettings });
  const general = useGeneralAccess({ boardId: board.id, accountId, request, supported: generalAccess });
  const openEntry = general.state?.general?.active ? general.state.general.audience : undefined;
  const canManageGroups = canShare && Boolean(board.organizationId);
  const [groupModule, groupLoadError] = useBoardModule(canManageGroups, loadBoardGroupGrants);
  const BoardGroupGrants = groupModule?.default;
  const invitations = useInvitations({ boardId: board.id, accountId, request, enabled: (canShare || canInvite) && memberInvitations, members: members?.length });
  const [prepared, setPrepared] = useState<ReadonlySet<string>>(() => new Set());
  const onPrepared = (id: string) => setPrepared(current => new Set(current).add(id));
  const workspace = memberInvitations && Boolean(board.organizationId);
  const [requests, setRequests] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [copied, setCopied] = useState(false);
  const [refused, setRefused] = useState('');
  const [choosing, setChoosing] = useState(false);
  const openedAsOwner = useRef(canShare);
  const origin = useRef<HTMLElement | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  const peopleHint = useId();
  const visitorHint = useId();

  useEffect(() => {
    if (canShare) { openedAsOwner.current = true; return; }
    if (!openedAsOwner.current) return;
    openedAsOwner.current = false;
    notify(t('Propriété transférée. Vous avez le rôle éditeur.'));
    close();
  }, [canShare, close, notify]);

  function show(next: View) {
    if (next !== 'share') origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFeedback('');
    setChoosing(false);
    setView(next);
  }
  const shownView = useRef(view);
  useLayoutEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    (view === 'share' ? origin.current : back.current)?.focus();
  }, [view]);

  // Un lien visiteur en service est celui qu’on copie. S’il n’est plus connu ici, la fenêtre demande : elle ne donne jamais l’autre en silence.
  const visitorOpen = visitor.access === 'read' || visitor.access === 'contribute' && policy.contribution;
  const lost = visitorOpen && !visitor.address;
  const checking = canShare && (policy.checking || visitor.loading || visitor.busy);
  const address = visitorOpen ? visitor.address : boardUrl;

  // Le nouveau lien créé à la demande de copie : il ne reste qu’à le copier.
  useEffect(() => {
    if (!choosing || !visitor.address) return;
    setChoosing(false);
    copyButton.current?.focus();
  }, [choosing, visitor.address]);

  useEffect(() => { setCopied(false); setRefused(''); }, [address]);

  async function copy(url: string) {
    setChoosing(false);
    setRefused('');
    setCopied(false);
    try {
      await navigator.clipboard.writeText(url);
      if (url === address) setCopied(true);
      else setFeedback(t('Lien des membres copié : il n’ouvre rien sans compte.'));
    } catch { setRefused(url); }
  }
  function askToCopy() {
    if (checking) return;
    if (!lost) { void copy(address); return; }
    visitor.cancel();
    setChoosing(true);
  }

  const place = general.state?.organizationName ?? (board.organizationId ? t('l’espace de travail') : undefined);
  const waiting = [requests > 0 && plural(requests, '{requests} demande d’accès', '{requests} demandes d’accès', { requests }),
    invitations.invitations.length > 0 && plural(invitations.invitations.length, '{count} invitation en attente', '{count} invitations en attente', { count: invitations.invitations.length })].filter(Boolean).join(' · ');
  const feedbackLine = feedback && <p className="field-hint" role="status">{feedback}</p>;
  const heading = (title?: string) => <div className="share-view-heading">
    <button ref={back} type="button" className="text-button share-back" onClick={() => show('share')}><ArrowLeft size={16} aria-hidden="true"/>{' '}{t('Retour')}</button>
    {title && <h3>{title}</h3>}
  </div>;

  return <Dialog title={t('Partager « {name} »', { name: board.name })} onClose={close}><div className="share-dialog">
    <div className="share-view" hidden={view !== 'share'}>
      {(canShare || canInvite) && <InviteForm boardId={board.id} accountId={accountId} request={request} directGrants={directGrants} workspace={workspace} members={members} invitations={invitations} onMembers={onMembers}
        onPrepared={onPrepared} notify={setFeedback}/>}
      {view === 'share' && feedbackLine}
      {canInvite && <p className="field-hint">{t('Vous donnez au plus votre propre droit. Seul le propriétaire change ensuite un accès.')}</p>}
      {(canShare || canInvite) && <PendingInvitations state={invitations} only={prepared} boardName={board.name} notify={setFeedback}/>}
      <button type="button" className="share-who" onClick={() => show('people')}>
        <span className="share-faces" aria-hidden="true">{members?.slice(0, 4).map(member => <Avatar key={member.userId} name={member.name} small decorative/>)}</span>
        <span><strong>{members ? plural(members.length, '{count} personne a accès', '{count} personnes ont accès', { count: members.length }) : memberReadFailed ? t('Liste des accès indisponible') : t('Personnes ayant accès')}</strong>
          <small>{place ? t('Tableau de {place}', { place }) : t('Tableau personnel')}</small>
          {waiting && <small className="share-waiting">{waiting}</small>}</span>
        <ChevronRight size={17} aria-hidden="true"/>
      </button>
      {!canShare && <p className="share-active-role">{rich('Votre rôle {roleOf}', { roleOf: <strong>{roleOf(members?.find(({ userId }) => userId === accountId) ?? board)}</strong> })}</p>}
      {(board.role === 'viewer' || board.role === 'commenter') && <RequestBoardAccess boardId={board.id} accountId={accountId} currentRole={board.role}/>}
      <section className="share-link" aria-labelledby={`${peopleHint}-title`}>
        <h3 id={`${peopleHint}-title`}>{t('Accès par le lien')}</h3>
        <div className="share-link-card">
          {canShare && generalAccess ? <GeneralAccessRow access={general} classification={board.classification} hintId={peopleHint}/>
            : <p id={peopleHint} className="field-hint">{linkEffect(general)}</p>}
          {canShare && <VisitorAccessRow visitor={visitor} canContribute={policy.contribution} unavailable={policy.unavailable} noContribution={policy.noContribution} settings={policy.settings} openEntry={openEntry} hintId={visitorHint}/>}
        </div>
      </section>
      {choosing && lost && !visitor.replacement && <LostLinkPrompt visitor={visitor} copyBoardLink={() => { void copy(boardUrl); copyButton.current?.focus(); }} cancel={() => { setChoosing(false); copyButton.current?.focus(); }}/>}
      {refused && <div role="alert"><LinkAddress label={t('La copie a été refusée par le navigateur. Sélectionnez ce lien :')} address={refused}/></div>}
      <div className="share-actions">
        {canShare && <button type="button" className="text-button" onClick={() => show('advanced')}><SlidersHorizontal size={16} aria-hidden="true"/>{' '}{t('Réglages avancés')}</button>}
        <button ref={copyButton} type="button" className="button button-primary" aria-disabled={checking || undefined}
          aria-describedby={visitorOpen ? `${peopleHint} ${visitorHint}` : peopleHint} onClick={askToCopy}>
          <Icon name={copied ? 'check' : 'link'} size={16}/><span aria-live="polite">{copied ? t('Lien copié') : t('Copier le lien')}</span></button>
      </div>
    </div>
    <div className="share-view" hidden={view !== 'people'}>
      {view === 'people' && heading()}
      {canShare && <OwnerAccessRequests boardId={board.id} accountId={accountId} revision={accessRequestRevision} onPending={setRequests}/>}
      {(canShare || canInvite) && <PendingInvitations state={invitations} boardName={board.name} notify={setFeedback}/>}
      {view === 'people' && feedbackLine}
      <PeopleList boardId={board.id} accountId={accountId} request={request} members={members} unavailable={memberReadFailed} canManage={canShare} canChangeRoles={roleChanges} canDesignate={canDesignate} openRole={!generalAccess ? null : general.state ? general.state.general?.active ? general.state.general.role : null : 'unknown'} checkEntry={() => void general.refresh()} onEntryClosed={general.closed} onMembers={onMembers}/>
    </div>
    {canShare && <div className="share-view" hidden={view !== 'advanced'}>
      {view === 'advanced' && heading(t('Réglages avancés'))}
      <AdvancedSettings tab={tab} choose={setTab}>{{ link: policy.links ? <VisitorLinkSettings visitor={visitor}/>
        : <section className="share-link-settings"><h3>{t('Réglages du lien visiteur')}</h3><p className="field-hint">{policy.unavailable}</p></section>,
      invitations: <>
        <SingleUseInvitation invitations={invitations}/>
        <InviteList boardId={board.id} accountId={accountId} request={request} directGrants={directGrants} workspace={workspace} members={members} invitations={invitations} onMembers={onMembers} onPrepared={onPrepared}/>
        {canManageGroups && (BoardGroupGrants ? <BoardGroupGrants boardId={board.id} accountId={accountId}/>
          : groupLoadError ? <p className="form-error" role="alert">{t('Les accès par groupe n’ont pas pu être chargés.')}</p>
            : <p className="field-hint" role="status">{t('Chargement des accès par groupe…')}</p>)}
      </>,
      board: <>
        {embed && <section className="share-embed" aria-label={t('Intégrer dans une page')}><h3>{t('Intégrer dans une page')}</h3>
          <p className="field-hint">{t('Un cadre en lecture seule, toujours à jour, sur le site de votre choix.')}</p>
          <button type="button" className="button button-secondary" onClick={embed}>{t('Intégrer le tableau')}</button></section>}
        <BoardOwnership boardId={board.id} accountId={accountId} members={members ?? noMembers} onTransferred={result => {
          onBoard(result.board);
          onMembers(result.members);
          notify(t('Propriété transférée. Vous avez le rôle éditeur.'));
          close();
        }}/>
      </> }}</AdvancedSettings>
    </div>}
  </div></Dialog>;
}
