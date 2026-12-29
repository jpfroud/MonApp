import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { cleanVisitorName, visitorName, visitorNameLimit, VisitorAvatar, type VisitorIdentity } from './identity';
import type { VisitorAccount } from './member-entry';
import type { VisitClosure, VisitorVisit } from './use-visitor-visit';
import { t } from '../i18n/text.ts';
import { LanguageMenu } from '../i18n/LanguageChoice';
import { rich } from '../i18n/rich';

function Card({ children }: { children: ReactNode }) {
  return <main className="visitor-landing"><div className="visitor-card">
    <div className="visitor-wordmark">Canevif</div>
    {children}
  </div></main>;
}

const closures: Record<VisitClosure, string> = {
  left: t('Vous avez fermé cette visite. Rouvrez le lien reçu pour revenir au tableau.'),
  expired: t('Votre visite est arrivée à son terme. Rouvrez le lien reçu : s’il est encore ouvert, vous reviendrez au tableau.'),
  refused: t('Votre accès a été fermé : le lien a pu être retiré, ou sa phrase secrète changée. Rouvrez le lien reçu pour réessayer.'),
  forgotten: t('Par sécurité, cette page ne garde pas le lien longtemps, ni après une déconnexion. Rouvrez celui que vous avez reçu.'),
  invalid: t('Ce lien a expiré ou a été retiré.'),
};
/** La page connaît encore le lien : elle propose d’y revenir sans le rouvrir. */
const returns = (closure: VisitClosure, link: VisitorVisit['returning']) => closure === 'expired'
  ? link === 'protected' ? t('Votre visite est arrivée à son terme. Saisissez la phrase secrète du lien pour revenir au tableau.')
    : t('Votre visite est arrivée à son terme. Vous pouvez essayer de revenir au tableau.')
  : link === 'protected' ? t('Votre accès a été fermé. Ce lien demande sa phrase secrète : si elle a changé, saisissez la nouvelle.')
    : t('Votre accès a été fermé. Vous pouvez essayer de revenir au tableau.');

/** Entrée sans compte : un nom si l’on veut, la phrase secrète si le lien en demande une. */
export default function VisitorEntry({ visit, signIn, account, identity, rename, keepLink, children }: {
  visit: Pick<VisitorVisit, 'token' | 'returning' | 'state' | 'closure' | 'busy' | 'failure' | 'needsPassphrase' | 'redeem' | 'retry'>;
  /** Page de connexion ; elle ramène au tableau quand le lien le nomme. */
  signIn: string;
  /** Compte ouvert dans ce navigateur, sans accès au tableau. */
  account: VisitorAccount | null;
  identity: VisitorIdentity;
  rename: (name: string) => void;
  /** Garde le lien et le nom déjà saisi quand la page change de langue ou s’ouvre sur le compte. */
  keepLink: (name: string) => void;
  /** Textes que la visite n’a pas pu enregistrer. */
  children?: ReactNode;
}) {
  const { token, returning, state, closure, busy, failure, needsPassphrase } = visit;
  const [name, setName] = useState(identity.named ? identity.name : cleanVisitorName(account?.name ?? ''));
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

  /** L’adresse n’a plus le lien : gardé avec cette page, « Précédent » le retrouve au lieu d’annoncer un lien expiré. */
  const accountLink = (text: ReactNode) => <a href={signIn} onClick={() => keepLink(cleanVisitorName(name))}>{text}</a>;
  const alert = failure && <p id="visitor-landing-feedback" className="form-error" role="alert">{failure}</p>;
  if (token) return <Card>
    <h1>{returning ? t('Revenir au tableau') : t('Ouvrir un tableau partagé')}</h1>
    {returning ? <p role="alert">{returns(closure, returning)}</p> : <p>{t('Entrez sans créer de compte. Si ce lien permet de modifier, les personnes présentes voient votre nom.')}</p>}
    <form className="visitor-redeem" autoComplete="off" onSubmit={enter}>
      <div className="visitor-identity">
        <VisitorAvatar animal={identity.animal} size="large"/>
        <label>{t('Votre nom (facultatif)')}
          <input value={name} maxLength={visitorNameLimit} autoComplete="off" disabled={busy} placeholder={visitorName({ ...identity, name: '' })}
            onChange={event => setName(event.currentTarget.value)}/>
        </label>
      </div>
      {account && cleanVisitorName(name) === cleanVisitorName(account.name) && <p className="field-hint">{t('Nom repris de votre compte : les autres le verront si ce lien permet de modifier. Changez-le, ou videz-le pour entrer sans le montrer.')}</p>}
      {needsPassphrase && <label>{t('Phrase secrète du lien')}
        <input ref={passphraseField} type="password" autoComplete="off" autoCapitalize="none" spellCheck={false}
          aria-describedby={failure ? 'visitor-landing-feedback' : undefined} required disabled={busy}/>
      </label>}
      <button type="submit" className="button button-primary" disabled={busy}>{busy ? t('Ouverture…') : t('Entrer en visiteur')}</button>
    </form>
    {alert}
    {children}
    <p className="visitor-account">{account?.covered ? <>{rich('Connecté : {account}. <link>Entrer avec mon compte</link>. Votre nom sera visible des membres du tableau.', { account: account.name, link: accountLink })}</>
      : account ? <>{rich('Connecté : {account}. Ce compte n’a pas accès au tableau : entrez en visiteur, ou <link>demandez un accès</link>. Si le tableau s’est ouvert à vous entre-temps, vous y entrerez avec votre nom.', { account: account.name, link: accountLink })}</>
        : <>{rich('Vous avez un compte Canevif ? <link>Se connecter</link>', { link: accountLink })}</>}</p>
    <LanguageMenu keep={() => keepLink(cleanVisitorName(name))}/>
  </Card>;
  return <Card>
    {state === 'closed' ? <><h1>{closure === 'left' ? t('Visite terminée') : t('Visite indisponible')}</h1><p role={closure === 'left' ? 'status' : 'alert'}>{closures[closure]}</p></>
      : <><h1>{t('Ouverture du tableau')}</h1>{state === 'retry'
        ? <button type="button" className="button button-secondary" onClick={visit.retry}>{t('Réessayer')}</button>
        : <p role="status">{t('Chargement de la visite…')}</p>}</>}
    {alert}
    {children}
    <a href="/" className="text-button">{t('Mes tableaux')}</a>
    <LanguageMenu keep={() => keepLink(identity.name)}/>
  </Card>;
}
