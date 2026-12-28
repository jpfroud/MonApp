import { sealedName } from './former-name.mjs';
import { createHash } from 'node:crypto';
import { invalid, RequestError } from './validation.mjs';
import { inviteAuthor } from './board-inviters.mjs';
import { personalInvite } from './general-access.mjs';

const isOwner = role => role === 'owner';
const mostInvitees = 8;
const hour = 60 * 60 * 1000;
const durations = new Set([24, 168]);

/** Repère public d’une invitation : il désigne la ligne sans rien donner de l’empreinte ni du jeton. */
export const invitationId = tokenHash => createHash('sha256').update(`${sealedName}:invitation-id:`).update(tokenHash).digest('hex').slice(0, 32);
export const isInvitationId = value => typeof value === 'string' && /^[a-f0-9]{32}$/u.test(value);

/** Durée d’une invitation : un jour, ou sept. */
export function invitationLifetime(durationHours = 24) {
  if (!durations.has(durationHours)) throw invalid('Durée d’invitation invalide.');
  return durationHours * hour;
}

export function inviteeQuery(input) {
  const { query, ...rest } = input ?? {};
  if (Object.keys(rest).length || typeof query !== 'string' || query.length > 254) throw invalid('Recherche de membre invalide.');
  return query;
}

/** Assez pour distinguer deux homonymes, pas pour relever les adresses de l’espace. */
export const maskedAddress = email => `${[...email][0]}…${email.slice(email.lastIndexOf('@'))}`;
const folded = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');

/**
 * Inviter sans adresse : les membres de l’espace où vit le tableau, désignés par leur identifiant. Une adresse saisie n’est
 * jamais vérifiée à l’inscription ; elle ne donne donc aucun accès ici.
 */
export function createBoardInvitees(db, { inviters, boardScope, canJoinBoard, accountActive, access, members, updateMembership, transaction }) {
  const people = db.prepare(`SELECT u.id, u.name, u.email FROM organization_members m JOIN users u ON u.id = m.user_id
    WHERE m.organization_id = ? AND m.user_id <> ? AND (? OR NOT EXISTS (SELECT 1 FROM board_members b WHERE b.board_id = ? AND b.user_id = m.user_id))
    ORDER BY u.name COLLATE NOCASE, u.id`);
  const nameOf = db.prepare('SELECT name FROM users WHERE id = ?');
  const pending = db.prepare(`SELECT token_hash, role, expires_at FROM board_invites
    WHERE board_id = ? AND expires_at > ? AND ${personalInvite} ORDER BY expires_at, token_hash`);

  return {
    /**
     * Membres de l’espace encore sans accès ; une adresse exacte rend aussi une personne déjà présente, dont la liste masque l’adresse. Un tableau personnel n’en propose aucun. Un nom rend une adresse masquée ;
     * une adresse ne désigne que son compte exact, jamais une adresse qui la contient ni un nom qui l’imite.
     */
    search(boardId, userId, query, principal) {
      return transaction(() => {
        inviters.require(boardId, userId, principal);
        const scope = boardScope(boardId);
        const address = query.includes('@') ? query.trim().toLowerCase() : '';
        const words = folded(query).split(/\s+/u).filter(Boolean);
        if (!scope || words.join('').length < 2) return [];
        const found = [];
        for (const { id, name, email } of people.iterate(scope.organization_id, userId, Number(Boolean(address)), boardId)) {
          const text = folded(name);
          if (!(address ? email.toLowerCase() === address : words.every(word => text.includes(word))) || !accountActive(id)) continue;
          found.push({ userId: id, name, email: address ? email : maskedAddress(email) });
          if (found.length === mostInvitees) break;
        }
        return found;
      }, 'DEFERRED');
    },
    /** Donne accès à un membre de l’espace. Tout autre identifiant reçoit la même réponse, qu’un compte existe ou non. */
    add(boardId, userId, memberId, role, principal) {
      return transaction(() => {
        const { role: ownRole } = inviters.require(boardId, userId, principal, role);
        if (!boardScope(boardId) || memberId === userId || !canJoinBoard(boardId, memberId) || !accountActive(memberId)) {
          throw new RequestError(404, 'invitee_unavailable', 'Cette personne n’est pas membre de l’espace de travail.');
        }
        // Un accès reçu entre-temps ne baisse pas : la liste des personnes sert à le changer.
        const already = Boolean(access(boardId, memberId));
        if (!already) updateMembership(boardId, memberId, role, { auditActorId: userId });
        return { members: members(boardId, userId, ownRole), already };
      });
    },
    invitations(boardId, userId, principal) {
      return transaction(() => {
        const board = inviters.require(boardId, userId, principal);
        return pending.all(boardId, Date.now()).filter(({ token_hash }) => inviters.concerns(board, userId, token_hash)).map(({ token_hash, role, expires_at }) => {
          const author = inviteAuthor(token_hash);
          return { id: invitationId(token_hash), role, expiresAt: new Date(expires_at).toISOString(), ...(author && author !== userId && { by: nameOf.get(author)?.name }) };
        });
      }, 'DEFERRED');
    },
  };
}
