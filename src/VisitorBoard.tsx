import { useCallback, useState } from 'react';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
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

  /** Changer de langue recharge la page : le lien, retiré de l’adresse à l’arrivée, y revient juste le temps d’être relu. */
  function keepLink(name: string) {
    rename(name);
    if (visit.token) window.history.replaceState(window.history.state, '', `/visiteur#${new URLSearchParams({ visiteur: visit.token, ...(boardId && { tableau: boardId }) })}`);
  }

  const messages = <VisitorMessages visit={visit} editing={editing} commentDraft={commentDraft} clearComment={() => setCommentDraft(undefined)} open={snapshot !== null}/>;
  if (!snapshot || !canvasModule) return <VisitorEntry key={String(asking)} visit={asking ? { ...visit, token: null, state: 'checking' } : visit} signIn={memberAddress(sharedBoard)} account={account} identity={identity} rename={rename} keepLink={keepLink}>{messages}</VisitorEntry>;
  return <VisitorThemeContext value={knownTheme(snapshot.board.avatars)}>
    <VisitorWorkspace visit={visit} snapshot={snapshot} module={canvasModule} editing={editing} identity={identity} rename={rename}
      commentDraft={commentDraft} setCommentDraft={setCommentDraft}/>
    {messages}
  </VisitorThemeContext>;
}
