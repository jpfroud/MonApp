import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ClassificationLabel } from './board-classification';
import type { BoardSummary } from './model';
import { RoomOptions } from './home/CreateDialogs';
import './board-space-move.css';

type Space = { id: string; name: string };
type Level = Pick<ClassificationLabel, 'id' | 'name' | 'color' | 'restrictReplication'>;
type PreviewInput = { destinationSpaceId: string; draftScope: string };
type MoveInput = PreviewInput & { previewToken: string };

/** `source` est nul pour un tableau personnel ou hors de tout salon. */
export type BoardSpaceMoveOptions = { source: Space | null; destinations: (Space & { organizationName?: string })[] };
export type BoardSpaceMovePreview = {
  source: Space | null;
  /** Un tableau personnel entre dans une organisation. */
  entersOrganization?: boolean;
  /** Copies liées avec d’autres tableaux, coupées par cette entrée. */
  syncedCopiesToCut?: number;
  destination: Space;
  access: { gained: number; lost: number; promoted: number; demoted: number; unchanged: number };
  classification: { effective: Level | null; manual: Level | null };
  invitationsToExpire: number;
  /** L’accès général est ouvert : le déplacement le referme. */
  closesGeneralAccess?: true;
  destinationActiveBoards: number;
  destinationBoardLimit: number;
  canMove: boolean;
  token: string;
  expiresAt: string;
};
export type BoardSpaceMoveResult = { board: BoardSummary; changed: boolean };

type Props = {
  boardId: string;
  accountId: string;
  draftScope: string | null;
  /** Salon désigné d’avance, par exemple en y glissant la tuile du tableau. */
  destinationId?: string;
  connected: boolean;
  load: (signal: AbortSignal) => Promise<BoardSpaceMoveOptions>;
  preview: (input: PreviewInput, signal: AbortSignal) => Promise<{ preview: BoardSpaceMovePreview }>;
  move: (input: MoveInput, signal: AbortSignal) => Promise<BoardSpaceMoveResult>;
  onMoved: (result: BoardSpaceMoveResult) => void;
  onMoving?: (moving: boolean) => void;
  onClose: () => void;
};

type Action =
  | { kind: 'load' }
  | { kind: 'preview'; input: PreviewInput }
  | { kind: 'move'; input: MoveInput };

const accessLabels = {
  gained: 'Accès accordés',
  lost: 'Accès retirés',
  promoted: 'Rôles élargis',
  demoted: 'Rôles réduits',
  unchanged: 'Accès inchangés',
} satisfies Record<keyof BoardSpaceMovePreview['access'], string>;
const accessKeys = Object.keys(accessLabels) as (keyof typeof accessLabels)[];
const expired = 'L’aperçu a expiré. Actualisez-le avant de déplacer le tableau.';

function errorDetails(error: unknown) {
  if (typeof error !== 'object' || error === null) return {};
  const failure = error as { status?: number; code?: string; details?: { code?: string } };
  return { status: failure.status, code: failure.code ?? failure.details?.code };
}

function validSpace(space: Space | undefined) {
  return typeof space?.id === 'string' && space.id !== '' && typeof space.name === 'string' && space.name !== '';
}

function validatePreview(value: BoardSpaceMovePreview, destinationSpaceId: string) {
  if (value?.destination?.id !== destinationSpaceId || !validSpace(value.destination) || (value.source !== null && !validSpace(value.source))
    || !value.classification || !value.access
    || typeof value.canMove !== 'boolean' || typeof value.token !== 'string' || !value.token || !Number.isFinite(Date.parse(value.expiresAt))
    || ![...accessKeys.map(key => value.access[key]), value.invitationsToExpire, value.destinationActiveBoards,
      value.destinationBoardLimit].every(count => Number.isSafeInteger(count) && count >= 0)) {
    throw new Error('Aperçu incomplet');
  }
  return value;
}

function ClassificationLevel({ level }: { level: Level | null }) {
  return level ? <>
    <span className="board-classification" data-color={level.color}>{level.name}</span>
    {level.restrictReplication && <span className="field-hint">Réplication restreinte</span>}
  </> : <span>Aucun niveau</span>;
}

function MoveImpact({ review, heading }: { review: BoardSpaceMovePreview; heading: string }) {
  return <section className="board-space-move-impact" aria-labelledby={heading}>
    <h3 id={heading}>Impact du déplacement</h3>
    <p>De <strong>{review.source?.name ?? (review.entersOrganization ? 'Tableaux personnels' : 'Sans salon')}</strong> vers <strong>{review.destination.name}</strong></p>
    <dl>
      {accessKeys.map(key => <div key={key}><dt>{accessLabels[key]}</dt><dd>{review.access[key]}</dd></div>)}
      <div><dt>Liens d’invitation qui expireront</dt><dd>{review.invitationsToExpire}</dd></div>
      {review.closesGeneralAccess && <div><dt>Accès général</dt><dd>Repassera à « Restreint »</dd></div>}
      {Boolean(review.syncedCopiesToCut) && <div><dt>Copies liées avec d’autres tableaux qui s’arrêteront</dt><dd>{review.syncedCopiesToCut}</dd></div>}
      <div><dt>Tableaux actifs dans la destination</dt><dd>{review.destinationActiveBoards} / {review.destinationBoardLimit}</dd></div>
    </dl>
    <p className="field-hint">{review.entersOrganization
      ? 'Vos invités qui sont membres de cet espace de travail gardent leur accès ; les autres le perdent. Le lien visiteur, les intégrations et les jetons du tableau s’arrêtent.'
      : 'Les droits directs et les accès par groupe définis sur le tableau sont conservés. Le lien visiteur et les jetons de lecture du tableau s’arrêtent.'}</p>
    <dl>
      <div><dt>{review.entersOrganization ? 'Niveau de classification donné' : 'Niveau effectif conservé'}</dt><dd><ClassificationLevel level={review.classification.effective}/></dd></div>
      {!review.entersOrganization && <div><dt>Niveau manuel conservé</dt><dd><ClassificationLevel level={review.classification.manual}/></dd></div>}
    </dl>
    {!review.canMove && <p className="form-error">Ce salon ou son espace de travail a atteint sa limite de tableaux actifs.</p>}
  </section>;
}

function BoardSpaceMoveContent({ boardId, draftScope, destinationId = '', connected, load, preview, move, onMoved, onMoving, onClose }: Props) {
  const [options, setOptions] = useState<BoardSpaceMoveOptions>();
  const [destination, setDestination] = useState(destinationId);
  const [review, setReview] = useState<BoardSpaceMovePreview>();
  const [pending, setPending] = useState<Action['kind'] | null>('load');
  const [issue, setIssue] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [needsReview, setNeedsReview] = useState(false);
  const [needsDestinations, setNeedsDestinations] = useState(false);
  const active = useRef<{ controller: AbortController; kind: Action['kind'] } | null>(null);
  const handlers = useRef({ load, preview, move, onMoved, onMoving });
  handlers.current = { load, preview, move, onMoved, onMoving };
  const heading = useId();

  const perform = useCallback(async (action: Action) => {
    if (active.current) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
    active.current = { controller, kind: action.kind };
    setIssue('');
    setPending(action.kind);
    if (action.kind !== 'move') {
      setReview(undefined);
      setUncertain(false);
    } else handlers.current.onMoving?.(true);
    let completed: BoardSpaceMoveResult | undefined;
    try {
      if (action.kind === 'load') {
        const next = await handlers.current.load(signal);
        signal.throwIfAborted();
        if (!next || (next.source !== null && !validSpace(next.source)) || !Array.isArray(next.destinations) || !next.destinations.every(validSpace)) {
          throw new Error('Salons incomplets');
        }
        setOptions(next);
        setDestination(previous => next.destinations.some(space => space.id === previous) ? previous : '');
        setNeedsReview(false);
        setNeedsDestinations(false);
      } else if (action.kind === 'preview') {
        const { preview: next } = await handlers.current.preview(action.input, signal);
        signal.throwIfAborted();
        setReview(validatePreview(next, action.input.destinationSpaceId));
        setNeedsReview(false);
        setNeedsDestinations(false);
      } else {
        const result = await handlers.current.move(action.input, signal);
        signal.throwIfAborted();
        if (result?.board?.id !== boardId || result.board.spaceId !== action.input.destinationSpaceId
          || typeof result.changed !== 'boolean') throw new Error('Confirmation incomplète');
        completed = result;
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      const { status, code } = errorDetails(failure);
      if (action.kind === 'move' && (status === undefined || status >= 500 || status === 408 || status === 425 || status === 429)) {
        setUncertain(true);
        setIssue('La confirmation n’a pas été reçue. Réessayez le même déplacement ou actualisez son aperçu.');
      } else if (status === 401 || code === 'board_space_move_account_changed' || code === 'board_not_found') {
        setOptions(undefined);
        setDestination('');
        setReview(undefined);
        setUncertain(false);
        setNeedsReview(false);
        setNeedsDestinations(false);
        setIssue('Le tableau n’est plus accessible avec le compte actif. Rouvrez-le pour reprendre.');
      } else if (action.kind === 'load') {
        setOptions(undefined);
        setIssue(status === 403 || status === 404
          ? 'Les salons de destination ne sont plus accessibles.'
          : 'Les salons de destination n’ont pas pu être chargés.');
      } else {
        setReview(undefined);
        setUncertain(false);
        setNeedsReview(true);
        if (code === 'organization_limit') {
          setIssue('Le salon de destination a atteint sa limite. Actualisez l’aperçu ou choisissez un autre salon.');
        } else if (status === 409) {
          setIssue('Le tableau ou les accès ont changé. Actualisez l’aperçu avant de confirmer.');
        } else if (code === 'write_scope_changed') {
          setIssue('Votre droit d’édition a changé. Rouvrez le tableau pour reprendre.');
        } else if (status === 403 || status === 404) {
          setNeedsDestinations(true);
          setIssue('Le tableau ou le salon de destination n’est plus accessible pour ce déplacement. Actualisez les salons.');
        } else {
          setIssue('L’aperçu du déplacement est indisponible. Réessayez.');
        }
      }
    } finally {
      if (active.current?.controller === controller) {
        active.current = null;
        if (action.kind === 'move') handlers.current.onMoving?.(false);
        if (!controller.signal.aborted) setPending(null);
      }
    }
    if (completed) handlers.current.onMoved(completed);
  }, [boardId]);

  useEffect(() => {
    void perform({ kind: 'load' });
    return () => {
      const next = active.current;
      active.current = null;
      next?.controller.abort();
      if (next?.kind === 'move') handlers.current.onMoving?.(false);
    };
  }, [perform]);

  const requireFreshReview = useCallback(() => {
    setReview(undefined);
    setUncertain(false);
    setNeedsReview(true);
    setIssue(expired);
  }, []);

  useEffect(() => {
    if (!review || pending === 'move') return;
    const delay = Date.parse(review.expiresAt) - Date.now();
    const timeout = window.setTimeout(requireFreshReview, Math.max(0, Math.min(delay, 2_147_483_647)));
    return () => window.clearTimeout(timeout);
  }, [pending, requireFreshReview, review]);

  const selected = options?.destinations.find(space => space.id === destination);
  const busy = pending !== null;
  const canRequest = !busy && connected && !!draftScope && !!selected && !needsDestinations;
  function requestPreview() {
    if (canRequest && draftScope) void perform({ kind: 'preview', input: { destinationSpaceId: destination, draftScope } });
  }
  function confirm() {
    if (!canRequest || !draftScope || !review?.canMove) return;
    if (Date.parse(review.expiresAt) <= Date.now()) {
      requireFreshReview();
      return;
    }
    void perform({ kind: 'move', input: { destinationSpaceId: destination, draftScope, previewToken: review.token } });
  }

  return <form className="stack-form board-space-move" aria-busy={busy} onSubmit={event => {
    event.preventDefault();
    if (!review) requestPreview();
  }}>
    {pending === 'load' && <p role="status">Chargement des salons…</p>}
    {pending === 'preview' && <p role="status">Calcul de l’impact…</p>}
    {pending === 'move' && <p role="status">Déplacement en cours…</p>}
    {options && <>
      <p className="field-hint">Salon actuel <strong>{options.source?.name ?? 'Aucun'}</strong></p>
      {options.destinations.length > 0 ? <label>Salon de destination
        <select value={destination} disabled={busy || needsDestinations} onChange={event => {
          setDestination(event.target.value);
          setReview(undefined);
          setUncertain(false);
          setNeedsReview(false);
          setIssue('');
        }}>
          <option value="">Choisir un salon</option>
          <RoomOptions rooms={options.destinations}/>
        </select>
      </label> : <p role="status">{options.source ? 'Aucun autre salon privé disponible pour ce tableau.' : 'Aucun salon où vous pouvez ranger ce tableau. Créez-en un depuis l’accueil.'}</p>}
    </>}
    {!connected && <p role="status" className="field-hint">Attendez le retour de la connexion au tableau pour continuer.</p>}
    {!draftScope && connected && <p role="status" className="field-hint">Le droit d’édition doit être confirmé avant de poursuivre.</p>}
    {review && <MoveImpact review={review} heading={heading}/>}
    {issue && <p className="form-error" role="alert">{issue}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={pending === 'move'} onClick={onClose}>Annuler</button>
      {((!options && pending !== 'load') || needsDestinations) && <button type="button" className="button button-secondary" disabled={busy}
        onClick={() => void perform({ kind: 'load' })}>Actualiser les salons</button>}
      {review && <button type="button" className="button button-secondary" disabled={!canRequest}
        onClick={requestPreview}>Actualiser l’aperçu</button>}
      {selected && <button type={review ? 'button' : 'submit'} className="button button-primary" disabled={!canRequest || (review !== undefined && !review.canMove)}
        onClick={review ? confirm : undefined}>
        {review ? (uncertain ? 'Réessayer le déplacement' : 'Confirmer le déplacement')
          : needsReview ? 'Actualiser l’aperçu' : 'Examiner l’impact'}
      </button>}
    </div>
  </form>;
}

export default function BoardSpaceMove(props: Props) {
  const scope = [props.boardId, props.accountId, props.draftScope ?? ''].join(':');
  return <BoardSpaceMoveContent key={scope} {...props}/>;
}
