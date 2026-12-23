import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { cleanVisitorName, visitorName, visitorNameLimit, VisitorAvatar, type VisitorIdentity } from './identity';
import type { VisitorVisit } from './use-visitor-visit';

function Card({ children }: { children: ReactNode }) {
  return <main className="visitor-landing"><div className="visitor-card">
    <div className="visitor-wordmark">Canevif</div>
    {children}
  </div></main>;
}

/** Entrée sans compte : un nom si l’on veut, la phrase secrète si le lien en demande une. */
export default function VisitorEntry({ visit, signIn, account, contributes, identity, rename, children }: {
  visit: Pick<VisitorVisit, 'token' | 'state' | 'busy' | 'failure' | 'needsPassphrase' | 'redeem' | 'retry'>;
  /** Page de connexion ; elle ramène au tableau quand le lien le nomme. */
  signIn: string;
  /** Compte ouvert dans ce navigateur, sans accès au tableau. */
  account: string | null;
  contributes: boolean;
  identity: VisitorIdentity;
  rename: (name: string) => void;
  /** Textes que la visite n’a pas pu enregistrer. */
  children?: ReactNode;
}) {
  const { token, state, busy, failure, needsPassphrase } = visit;
  const [name, setName] = useState(identity.name);
  const passphraseField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const clear = () => { if (passphraseField.current) passphraseField.current.value = ''; };
    window.addEventListener('pagehide', clear);
    return () => { window.removeEventListener('pagehide', clear); clear(); };
  }, []);
  // Le champ est inactif pendant l’envoi : il reprend le focus à la première demande comme après un refus.
  useEffect(() => { if (needsPassphrase && !busy) passphraseField.current?.focus(); }, [needsPassphrase, busy]);

  function enter(event: FormEvent) {
    event.preventDefault();
    const field = passphraseField.current;
    const passphrase = needsPassphrase ? field?.value : undefined;
    if (needsPassphrase && !passphrase) return;
    // La phrase ne reste jamais dans la page après son envoi.
    if (field) field.value = '';
    rename(cleanVisitorName(name));
    void visit.redeem(passphrase);
  }

  const alert = failure && <p id="visitor-landing-feedback" className="form-error" role="alert">{failure}</p>;
  if (token) return <Card>
    <h1>{contributes ? 'Rejoindre le tableau' : 'Ouvrir un tableau partagé'}</h1>
    <p>{contributes ? 'Contribuez sans créer de compte.' : 'Accès en lecture seule par lien visiteur.'}</p>
    <form className="visitor-redeem" autoComplete="off" onSubmit={enter}>
      <div className="visitor-identity">
        <VisitorAvatar animal={identity.animal} size="large"/>
        <label>Votre nom (facultatif)
          <input value={name} maxLength={visitorNameLimit} autoComplete="off" disabled={busy} placeholder={visitorName({ ...identity, name: '' })}
            onChange={event => setName(event.currentTarget.value)}/>
        </label>
      </div>
      {needsPassphrase && <label>Phrase secrète du lien
        <input ref={passphraseField} type="password" autoComplete="off" autoCapitalize="none" spellCheck={false}
          aria-describedby={failure ? 'visitor-landing-feedback' : undefined} required disabled={busy}/>
      </label>}
      <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Ouverture…' : contributes ? 'Entrer en visiteur' : 'Ouvrir en lecture seule'}</button>
    </form>
    {alert}
    {children}
    <p className="visitor-account">{account ? <>Connecté : {account}. <a href={signIn}>Entrer avec mon compte</a>. Votre nom sera visible des membres du tableau.</>
      : <>Vous avez un compte Canevif ? <a href={signIn}>Se connecter</a></>}</p>
  </Card>;
  return <Card>
    {state === 'closed' ? <><h1>Visite indisponible</h1><p>Ce lien a expiré ou a été retiré.</p></>
      : <><h1>Ouverture du tableau</h1>{state === 'retry'
        ? <button type="button" className="button button-secondary" onClick={visit.retry}>Réessayer</button>
        : <p role="status">Chargement de la visite…</p>}</>}
    {alert}
    {children}
    <a href="/" className="text-button">Mes tableaux</a>
  </Card>;
}
