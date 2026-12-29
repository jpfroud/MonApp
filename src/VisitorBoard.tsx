import { useCallback, useEffect, useState } from 'react';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { keepForReload } from './i18n/reload-link.ts';
import type { BoardObject } from './model';
import type { VisitorCommentDraft } from './VisitorNoteComments';
import type { VisitorEdit, VisitorScene } from './visitor/edits';
import { knownTheme, readVisitorIdentity, saveVisitorIdentity, VisitorThemeContext } from './visitor/identity';
import { memberAddress, useMemberEntry, visitedBoard } from './visitor/member-entry';
import { fittedEdits } from './visitor/scene';
import { useVisitorEdits } from './visitor/use-visitor-edits';
import { useVisitorVisit } from './visitor/use-visitor-visit';
import VisitorEntry from './visitor/VisitorEntry';
import VisitorMessages from './visitor/VisitorMessages';
import VisitorWorkspace from './visitor/VisitorWorkspace';
import './visitor-board.css';

/** Page d’un lien visiteur : l’entrée, puis le tableau dans la coquille des membres. */
export default function VisitorBoard({ initialToken, boardId = null, invalidLink }:
{ initialToken: string | null; boardId?: string | null; invalidLink: boolean }) {
  const sharedBoard = visitedBoard(boardId);
  const { asking, account } = useMemberEntry(sharedBoard);
  const visit = useVisitorVisit({ initialToken, invalidLink });
  const { snapshot, canvasModule } = visit;
  // Rendue telle quelle par le navigateur, l’entrée montrerait encore le lien : rechargée, elle repasse par ce qui a été gardé.
  const waiting = visit.token !== null;
  useEffect(() => {
    if (!waiting) return;
    const shown = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, [waiting]);
  const fit = useCallback((edits: readonly VisitorEdit[], { objects, formats }: VisitorScene) => canvasModule
    ? fittedEdits(edits, objects, formats, (object: BoardObject, format?: BoardLabelTextFormat | null) => canvasModule.fittedTextHeight(object, format ?? undefined),
      canvasModule.fittedMindMapNode) : [...edits], [canvasModule]);
  const editing = useVisitorEdits({ snapshot, reads: visit.reads, connection: visit.connection, refresh: visit.refresh, confirmed: visit.confirmed,
    closeVisit: visit.closeVisit, fit });
  const [identity, setIdentity] = useState(readVisitorIdentity);
  // Un texte que la visite n’a pas pu enregistrer reste lisible, même une fois le lien fermé.
  const [commentDraft, setCommentDraft] = useState<VisitorCommentDraft>();
  function rename(name: string) {
    const next = { ...identity, name };
    setIdentity(next);
    saveVisitorIdentity(next);
  }

  /** Changer de langue recharge la page, qui n’a plus le lien dans son adresse. */
  function keepLink(name: string) {
    rename(name);
    if (visit.token) keepForReload({ visiteur: visit.token, ...(boardId && { tableau: boardId }) });
  }

  const messages = <VisitorMessages visit={visit} editing={editing} commentDraft={commentDraft} clearComment={() => setCommentDraft(undefined)} open={snapshot !== null}/>;
  if (!snapshot || !canvasModule) return <VisitorEntry key={String(asking)} visit={asking ? { ...visit, token: null, state: 'checking' } : visit} signIn={memberAddress(sharedBoard)} account={account} identity={identity} rename={rename} keepLink={keepLink}>{messages}</VisitorEntry>;
  return <VisitorThemeContext value={knownTheme(snapshot.board.avatars)}>
    <VisitorWorkspace visit={visit} snapshot={snapshot} module={canvasModule} editing={editing} identity={identity} rename={rename}
      commentDraft={commentDraft} setCommentDraft={setCommentDraft}/>
    {messages}
  </VisitorThemeContext>;
}
