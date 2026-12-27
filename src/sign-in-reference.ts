const name = 'canevif-oidc-ref';

/** Code d’une connexion d’organisation refusée : il retrouve la ligne du journal, sans rien dire de la cause. Posé par le serveur au retour, lu une fois. */
function takeReference() {
  if (new URLSearchParams(window.location.search).get('oidc') !== 'error') return '';
  const reference = new RegExp(`(?:^|; )${name}=([0-9A-F]{6})(?:;|$)`, 'u').exec(document.cookie)?.[1] ?? '';
  if (reference) document.cookie = `${name}=; Path=/; Max-Age=0; Secure; SameSite=Lax`;
  return reference;
}
export const signInReference = takeReference();
