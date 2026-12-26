import { identityVerificationLifetime, isIdentityInvitation, type IdentityInvitation } from '../identity-verification-intent.ts';

const intentKey = 'canevif-invitation-sign-in';

/** Lit l’invitation gardée. Tout ce qui n’est pas exactement une invitation encore valable est ignoré. */
export function readInvitationSignIn(raw: string, now: number): IdentityInvitation | undefined {
  try {
    const { invitation, expiresAt } = JSON.parse(raw);
    if (!isIdentityInvitation(invitation) || !Number.isSafeInteger(expiresAt)
      || expiresAt <= now || expiresAt > now + identityVerificationLifetime) return;
    return { kind: invitation.kind, token: invitation.token };
  } catch { /* Une invitation illisible est ignorée. */ }
}

export function forgetInvitationSignIn() {
  try { window.sessionStorage.removeItem(intentKey); } catch { /* Le lien d’origine peut toujours être rouvert. */ }
}

/**
 * Garde l’invitation le temps d’aller chez le fournisseur d’identité et d’en revenir. Elle reste dans cet onglet, quelques minutes :
 * jamais dans l’adresse de retour, dans `state` ni dans une requête.
 */
export function rememberInvitationSignIn(invitation: IdentityInvitation) {
  if (!isIdentityInvitation(invitation)) return;
  try {
    window.sessionStorage.setItem(intentKey, JSON.stringify({
      invitation: { kind: invitation.kind, token: invitation.token }, expiresAt: Date.now() + identityVerificationLifetime,
    }));
    return forgetInvitationSignIn;
  } catch { /* Le lien d’origine peut toujours être rouvert. */ }
}

/** Rend l’invitation une seule fois : si l’effacement échoue, elle n’est pas reprise. */
export function takeInvitationSignIn(): IdentityInvitation | undefined {
  try {
    const saved = window.sessionStorage.getItem(intentKey);
    window.sessionStorage.removeItem(intentKey);
    return saved === null ? undefined : readInvitationSignIn(saved, Date.now());
  } catch { /* Le lien d’origine peut toujours être rouvert. */ }
}

/**
 * Une invitation passée par l’écran de connexion attend un accord explicite. La marque suit cette page de l’historique, sans le jeton :
 * recharger ou revenir en arrière n’accepte rien.
 */
export const invitationAwaitsConsent = () => window.history.state?.canevifInvitationConsent === true;
export function holdInvitationForConsent(url = new URL(window.location.href)) {
  window.history.replaceState({ ...window.history.state, canevifInvitationConsent: true }, '', url);
}
