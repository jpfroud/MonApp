import { useEffect, useRef, useState } from 'react';
import type { ApiRequest, BoardSummary, Member, Snapshot } from '../model';
import { OwnerAccessRequests, RequestBoardAccess } from '../AccessRequests';
import BoardOwnership from '../BoardOwnership';
import { Dialog, Icon } from '../ui';
import { useBoardModule } from '../use-board-module';
import { roleOf } from './access';
import { GeneralAccessRow } from './GeneralAccess';
import { InviteForm } from './InviteForm';
import { useInvitations } from './invitations';
import { PendingInvitations } from './PendingInvitations';
import { PeopleList } from './PeopleList';
import { SingleUseInvitation } from './SingleUseInvitation';
import { linkEffect, useGeneralAccess } from './use-general-access';
import { useVisitorLink } from './use-visitor-link';
import { VisitorAccessRow, VisitorLinkSettings } from './VisitorAccess';
import './sharing.css';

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
  close: () => void;
  onMembers: (members: Member[]) => void;
  onBoard: (board: BoardSummary) => void;
  notify: (message: string) => void;
  /** Retour affiché dans la fenêtre, quand rien d’autre ne le montre. */
  message?: string;
}

/** Dans une organisation, la politique de liens se relit à chaque ouverture : l’instantané du tableau peut dater. */
function useVisitorPolicy({ board, accountId, request, canShare, allowVisitorLinks, allowVisitorContribution, visitorAccessRevision }: ShareDialogProps) {
  const [policy, setPolicy] = useState<{ scope: string; links: boolean; contribution: boolean } | { scope: string; failed: true }>();
  const organization = canShare && Boolean(board.organizationId);
  const scope = JSON.stringify([board.id, board.organizationId, board.spaceId, board.classification?.id, board.classification?.restrictReplication, accountId, visitorAccessRevision]);
  useEffect(() => {
    if (!organization) return;
    const controller = new AbortController();
    void request<Pick<Snapshot, 'visitorLinks' | 'visitorContribution'>>(`/boards/${encodeURIComponent(board.id)}?metadata=1&members=0`, 'GET', undefined,
      AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-MonApp-Account': accountId })
      .then(data => { if (!controller.signal.aborted) setPolicy({ scope, links: data.visitorLinks === true, contribution: data.visitorContribution === true }); })
      .catch(() => { if (!controller.signal.aborted) setPolicy({ scope, failed: true }); });
    return () => controller.abort();
  }, [accountId, board.id, organization, request, scope]);
  if (!board.organizationId) return { links: canShare && allowVisitorLinks, contribution: allowVisitorContribution,
    unavailable: allowVisitorLinks ? undefined : 'Les liens sans compte sont désactivés sur cette instance.' };
  if (policy?.scope !== scope) return { links: false, contribution: false, unavailable: 'Vérification de l’accès sans compte…' };
  if ('failed' in policy) return { links: false, contribution: false, unavailable: 'Impossible de vérifier l’accès sans compte.' };
  return { links: canShare && policy.links, contribution: policy.contribution,
    unavailable: policy.links ? undefined : 'Les liens sans compte sont indisponibles pour ce tableau d’organisation.' };
}

/** Partager : inviter avec un droit, revoir les accès, ouvrir le tableau à « toute autre personne avec le lien », copier le lien. */
export default function ShareDialog(props: ShareDialogProps) {
  const { board, accountId, request, boardUrl, members, memberReadFailed, canShare, directGrants, memberInvitations, embed, roleChanges, generalAccess, canDesignate, accessRequestRevision, close, onMembers, onBoard, notify, message } = props;
  const policy = useVisitorPolicy(props);
  const visitor = useVisitorLink({ boardId: board.id, accountId, request, enabled: policy.links, canContribute: policy.contribution });
  const general = useGeneralAccess({ boardId: board.id, accountId, request, supported: generalAccess });
  const openEntry = general.state?.general?.active ? general.state.general.audience : undefined;
  const canManageGroups = canShare && Boolean(board.organizationId);
  const [groupModule, groupLoadError] = useBoardModule(canManageGroups, loadBoardGroupGrants);
  const BoardGroupGrants = groupModule?.default;
  const invitations = useInvitations({ boardId: board.id, accountId, request, enabled: canShare && memberInvitations });
  const [copied, setCopied] = useState<'board' | 'visitor' | null>(null);
  const [copyError, setCopyError] = useState('');
  const openedAsOwner = useRef(canShare);

  useEffect(() => {
    if (canShare) { openedAsOwner.current = true; return; }
    if (!openedAsOwner.current) return;
    openedAsOwner.current = false;
    notify('Propriété transférée. Vous avez le rôle éditeur.');
    close();
  }, [canShare, close, notify]);

  useEffect(() => { setCopied(current => current === 'visitor' ? null : current); }, [visitor.address]);

  async function copy(kind: 'board' | 'visitor') {
    setCopyError('');
    try { await navigator.clipboard.writeText(kind === 'visitor' ? visitor.address : boardUrl); setCopied(kind); }
    catch {
      setCopied(null);
      setCopyError(kind === 'visitor' ? 'Sélectionnez et copiez le lien visiteur affiché.' : 'Le lien est disponible dans la barre d’adresse.');
    }
  }

  const copyButton = (kind: 'board' | 'visitor', label: string, primary: boolean) => <button type="button" aria-describedby={kind === 'board' ? 'share-board-link-hint' : undefined}
    className={`button ${primary ? 'button-primary' : 'button-secondary'}`} onClick={() => void copy(kind)}>
    <Icon name={copied === kind ? 'check' : 'link'} size={16}/><span aria-live="polite">{copied === kind ? kind === 'visitor' ? 'Lien visiteur copié' : 'Lien copié' : label}</span></button>;

  return <Dialog title="Partager le tableau" icon="share" onClose={close}><div className="share-dialog">
    <p className="dialog-subtitle">{board.name}</p>
    {canShare && generalAccess && <GeneralAccessRow access={general} classification={board.classification}/>}
    {canShare ? <InviteForm boardId={board.id} accountId={accountId} request={request} directGrants={directGrants} workspace={memberInvitations && Boolean(board.organizationId)} members={members} invitations={invitations} onMembers={onMembers} notify={notify}/>
      : <p className="share-active-role">Votre rôle <strong>{roleOf(members?.find(({ userId }) => userId === accountId) ?? board)}</strong></p>}
    {canShare && <PendingInvitations state={invitations} boardName={board.name} notify={notify}/>}
    {(board.role === 'viewer' || board.role === 'commenter') && <RequestBoardAccess boardId={board.id} accountId={accountId} currentRole={board.role}/>}
    {canShare && <OwnerAccessRequests boardId={board.id} accountId={accountId} revision={accessRequestRevision}/>}
    <PeopleList boardId={board.id} accountId={accountId} request={request} members={members} unavailable={memberReadFailed} canManage={canShare} canChangeRoles={roleChanges} canDesignate={canDesignate} openRole={!generalAccess ? null : general.state ? general.state.general?.active ? general.state.general.role : null : 'unknown'} checkEntry={general.refresh} onEntryClosed={general.closed} onMembers={onMembers} notify={notify}/>
    {canShare && <VisitorAccessRow visitor={visitor} canContribute={policy.contribution} unavailable={policy.unavailable} openEntry={openEntry}/>}
    {canShare && <details className="share-advanced">
      <summary>Réglages avancés</summary>
      <div className="share-advanced-content">
        {policy.links && <VisitorLinkSettings visitor={visitor}/>}
        <SingleUseInvitation invitations={invitations}/>
        {embed && <section className="share-embed" aria-label="Intégrer dans une page"><h3>Intégrer dans une page</h3>
          <p className="field-hint">Un cadre en lecture seule, toujours à jour, sur le site de votre choix.</p>
          <button type="button" className="button button-secondary" onClick={embed}>Intégrer le tableau</button></section>}
        {canManageGroups && (BoardGroupGrants ? <BoardGroupGrants boardId={board.id} accountId={accountId}/>
          : groupLoadError ? <p className="form-error" role="alert">Les accès par groupe n’ont pas pu être chargés.</p>
            : <p className="field-hint" role="status">Chargement des accès par groupe…</p>)}
        <BoardOwnership boardId={board.id} accountId={accountId} members={members ?? noMembers} onTransferred={result => {
          onBoard(result.board);
          onMembers(result.members);
          notify('Propriété transférée. Vous avez le rôle éditeur.');
          close();
        }}/>
      </div>
    </details>}
    {message !== undefined && <p className="field-hint" role="status">{message}</p>}
    {copyError && <p className="form-error" role="alert">{copyError}</p>}
    <p id="share-board-link-hint" className="field-hint share-link-hint">{visitor.address ? `Le lien visiteur ouvre le tableau à toute personne qui l’a. ${openEntry ? `Lien du tableau : ${linkEffect(general)}` : 'Le lien privé est réservé aux personnes ayant accès.'}` : linkEffect(general)}</p>
    <div className="share-actions">
      {visitor.address && copyButton('visitor', 'Copier le lien visiteur', true)}
      {copyButton('board', visitor.address ? openEntry ? 'Copier le lien du tableau' : 'Copier le lien privé' : 'Copier le lien', false)}
      <button type="button" className={`button ${visitor.address ? 'button-secondary' : 'button-primary'} share-done`} onClick={close}>Terminé</button>
    </div>
  </div></Dialog>;
}
