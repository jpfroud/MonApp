import { useState } from 'react';
import type { Member } from '../model';
import { designateFacilitator } from './facilitators';
import './facilitation.css';

/** Droit d’une personne dans « Partager ». Le propriétaire choisit ici qui, parmi les éditeurs, anime avec lui. */
export default function MemberRole({ member, label, boardId, accountId, canDesignate, onMembers, onError }: {
  member: Member; label: string; boardId: string; accountId: string; canDesignate: boolean;
  onMembers: (members: Member[]) => void; onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const animator = Boolean(member.facilitator);
  if (!canDesignate || member.role !== 'editor') return <span className="access-role">{animator ? 'Animateur' : label}</span>;

  async function choose(facilitator: boolean) {
    setBusy(true);
    onError('');
    try { onMembers(await designateFacilitator(boardId, accountId, member.userId, facilitator)); }
    catch (failure) { onError(failure instanceof Error ? failure.message : 'Le rôle n’a pas pu être modifié. Réessayez.'); }
    finally { setBusy(false); }
  }
  return <select className="access-role access-role--choice" aria-label={`Rôle de ${member.name}`} value={animator ? 'facilitator' : 'editor'} aria-busy={busy}
    onChange={event => { if (!busy) void choose(event.target.value === 'facilitator'); }}>
    <option value="editor">{label}</option>
    <option value="facilitator">Animateur</option>
  </select>;
}
