import { Globe } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { AccessSelect } from './AccessSelect';
import { LinkEndField } from './LinkEnd';
import type { Audience } from './use-general-access';
import { linkDate, type VisitorAccess, type VisitorLink, type VisitorLinkCapacity, type VisitorLinkState } from './use-visitor-link';
import { t } from '../i18n/text.ts';

const accessNames: Record<VisitorAccess, string> = { none: t('Aucun accès'), read: t('Peut voir'), contribute: t('Peut modifier') };

function PassphraseField({ visitor, disabled }: { visitor: VisitorLinkState; disabled: boolean }) {
  const hint = useId();
  return <div className="share-link-passphrase">
    <label>{t('Phrase secrète')}<input ref={visitor.passphrase} type="password" autoComplete="new-password" disabled={disabled} aria-describedby={hint}/></label>
    <p id={hint} className="field-hint">{t('Au moins 12 caractères visibles. Transmettez-la séparément du lien.')}</p>
  </div>;
}

function ReplacementPrompt({ visitor }: { visitor: VisitorLinkState }) {
  return <div className="share-confirm" role="group" aria-label={t('Créer un nouveau lien visiteur ?')}>
    <p>{t('L’adresse actuelle ne fera plus entrer de visiteurs. Les visiteurs présents devront ouvrir la nouvelle.')}</p>
    {visitor.settings.protect && <PassphraseField visitor={visitor} disabled={visitor.busy}/>}
    <div className="button-row">
      <button type="button" className="button button-secondary" onClick={visitor.cancel}>{t('Annuler')}</button>
      <button type="button" className="button button-primary" disabled={visitor.busy} onClick={visitor.confirm}>{t('Créer un nouveau lien')}</button>
    </div>
  </div>;
}

/** « Toute autre personne avec le lien » : le choix s’applique aussitôt. `unavailable` dit pourquoi le réglage manque. */
export function VisitorAccessRow({ visitor, canContribute, unavailable, noContribution, settings, openEntry, hintId: description }: {
  visitor: VisitorLinkState; canContribute: boolean; unavailable?: string; noContribution?: string; openEntry?: Audience; hintId: string;
  /** Le réglage de l’organisation, pour la personne qui peut l’ouvrir elle-même. */
  settings?: string;
}) {
  const heading = useId();
  const { access, link } = visitor;
  const hint = unavailable ?? (visitor.loading ? t('Lecture du lien visiteur…')
    : link === undefined ? t('L’accès par lien n’a pas pu être vérifié.')
      : link === null ? t('Sans compte, personne n’entre.') + (visitor.settings.protect ? t(' Le prochain lien demandera une phrase secrète.') : '')
        : t('Entre sans compte, jusqu’au {date}.', { date: linkDate.format(new Date(link.expiresAt)) }) + (access === 'contribute' ? t(' Visiteurs et personnes présentes voient leurs noms.') : '')
          + (link.protected ? t(' Phrase secrète demandée.') : ''));
  return <section className="share-anyone" aria-labelledby={heading}>
    <div className="share-anyone-row">
      <span className="share-anyone-icon" aria-hidden="true"><Globe size={17}/></span>
      <div>
        <h4 id={heading}>{t('Toute autre personne avec le lien')}</h4>
        <p id={description} className="field-hint" role={unavailable ? 'status' : undefined}>{hint}</p>
      </div>
      {unavailable ? <span className="access-role">{t('Aucun accès')}</span> : <AccessSelect<VisitorAccess> aria-labelledby={heading} aria-describedby={description}
        value={access} busy={visitor.loading || visitor.busy || link === undefined} onChoose={visitor.choose}>
        <option value="none">{accessNames.none}</option>
        <option value="read">{accessNames.read}</option>
        <option value="contribute" disabled={!canContribute}>{accessNames.contribute}{!canContribute && noContribution ? ` · ${noContribution}` : ''}</option>
      </AccessSelect>}
    </div>
    {settings && <a className="text-button" href={settings} target="_blank" rel="noreferrer">{t('Ouvrir le réglage de l’organisation')}</a>}
    {openEntry === 'members' && access !== 'none' && <p className="field-hint">{t('Une personne que l’accès général couvre entre aussi par ce lien, avec le droit de l’accès général.')}</p>}
    {openEntry === 'accounts' && access !== 'none' && <p className="field-hint">{t('Un visiteur connaît l’adresse du tableau : même après la fin de son lien, il peut créer un compte et entrer par l’accès général.')}</p>}
    {access === 'contribute' && !canContribute && <p className="field-hint">{t('La contribution est indisponible sur ce tableau : ce lien ne permet plus d’écrire.')}</p>}
    {visitor.replacement?.from === 'access' && <ReplacementPrompt visitor={visitor}/>}
    {visitor.failure && <p className="form-error" role="alert">{visitor.failure}</p>}
    {!unavailable && !visitor.loading && link === undefined && <button type="button" className="text-button" onClick={visitor.reload}>{t('Actualiser le lien visiteur')}</button>}
    {visitor.notice && <p className="sr-only" role="status">{visitor.notice}</p>}
  </section>;
}

/** L’adresse à sélectionner soi-même : dans les réglages, ou quand le navigateur refuse la copie. */
export function LinkAddress({ label, address }: { label: string; address: string }) {
  return <label className="share-anyone-address">{label}<input readOnly value={address} onFocus={event => event.currentTarget.select()}/></label>;
}

/** Un lien créé par une version antérieure, ou avec une autre clé, a perdu son adresse : il faut choisir, jamais copier l’autre lien en silence. */
export function LostLinkPrompt({ visitor, copyBoardLink, cancel }: { visitor: VisitorLinkState; copyBoardLink: () => void; cancel: () => void }) {
  return <div className="share-confirm" role="group" aria-label={t('Quel lien copier ?')}>
    <p>{t('L’adresse du lien visiteur en service n’est plus connue de Canevif et ne peut pas être copiée. Un nouveau lien la remplacera, et l’ancienne ne fera plus entrer de visiteurs.')}</p>
    {visitor.settings.protect && <PassphraseField visitor={visitor} disabled={visitor.busy}/>}
    <div className="button-row">
      <button type="button" className="button button-secondary" onClick={cancel}>{t('Annuler')}</button>
      <button type="button" className="button button-secondary" onClick={copyBoardLink}>{t('Copier le lien des membres')}</button>
      <button type="button" className="button button-primary" disabled={visitor.busy} onClick={visitor.recreate}>{t('Créer un nouveau lien')}</button>
    </div>
  </div>;
}

/** Ce qui se change sans donner de nouvelle adresse. */
function CurrentLinkSettings({ visitor, link, disabled }: { visitor: VisitorLinkState; link: VisitorLink; disabled: boolean }) {
  const [end, setEnd] = useState({ choice: '', day: '' });
  const [editing, setEditing] = useState(false);
  const secret = useRef<HTMLInputElement>(null);
  const hint = useId();
  return <>
    <div className="share-link-options">
      <LinkEndField label={t('Fin du lien')} value={end} maxHours={visitor.maxHours} disabled={disabled} onChange={setEnd}
        current={linkDate.format(new Date(link.expiresAt))}/>
      {end.choice && <button type="button" className="button button-secondary" disabled={disabled}
        onClick={() => void visitor.adjust({ end }).then(saved => { if (saved) setEnd({ choice: '', day: '' }); })}>{t('Enregistrer la durée')}</button>}
    </div>
    {editing ? <form className="share-link-passphrase" onSubmit={event => {
      event.preventDefault();
      void visitor.adjust({ passphrase: secret.current?.value ?? '' }).then(saved => { if (saved) setEditing(false); });
    }}>
      <label>{t('Nouvelle phrase secrète')}<input ref={secret} type="password" autoComplete="new-password" autoFocus disabled={disabled} aria-describedby={hint}/></label>
      <p id={hint} className="field-hint">{t('Au moins 12 caractères visibles. Les visiteurs présents devront la saisir pour continuer.')}</p>
      <div className="button-row"><button type="button" className="button button-secondary" onClick={() => setEditing(false)}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={disabled}>{t('Enregistrer la phrase')}</button></div>
    </form> : <button type="button" className="button button-secondary" disabled={disabled} onClick={() => setEditing(true)}>{link.protected ? t('Changer la phrase secrète') : t('Ajouter une phrase secrète')}</button>}
  </>;
}

export function VisitorLinkSettings({ visitor }: { visitor: VisitorLinkState }) {
  const heading = useId();
  const commentsHint = useId();
  const { settings, link } = visitor;
  const disabled = visitor.loading || visitor.busy || link === undefined;
  const renewing = visitor.replacement?.from === 'settings';
  return <section className="share-link-settings" aria-labelledby={heading}>
    <h3 id={heading}>{t('Réglages du lien visiteur')}</h3>
    {visitor.address && <LinkAddress label={visitor.access === 'contribute' ? t('Lien de contribution') : t('Lien de lecture seule')} address={visitor.address}/>}
    {visitor.access === 'contribute' && <p className="field-hint">{t('Les visiteurs ajoutent et modifient des objets. Les personnes présentes et eux se voient, par leur nom affiché.')}</p>}
    {link && !renewing && <>
      <CurrentLinkSettings key={link.id} visitor={visitor} link={link} disabled={disabled}/>
      {(visitor.largeWorkshopAvailable || link.noteComments) && <p className="field-hint">{t('{count} invités au plus.', { count: link.maxSessions ?? 50 })}{link.noteComments ? t(' Commentaires visiteurs autorisés.') : ''}{' '}{t('Un nouveau lien permet de le changer.')}</p>}
      <div className="share-link-options">
        <button type="button" className="text-button" disabled={disabled} onClick={visitor.renew}>{t('Créer un nouveau lien')}</button>
        <button type="button" className="text-button" disabled={disabled} onClick={() => visitor.choose('none')}>{t('Retirer le lien')}</button>
      </div>
      <p className="field-hint">{t('L’adresse actuelle ne fera alors plus entrer de visiteurs.')}{link.protected ? t(' Il faut un nouveau lien pour retirer la phrase secrète.') : ''}</p>
    </>}
    {(!link || renewing) && <>
      <div className="share-link-options">
        <LinkEndField label={t('Expiration du lien')} value={settings.end} maxHours={visitor.maxHours} disabled={disabled} onChange={end => visitor.changeSettings({ end })}/>
        {visitor.largeWorkshopAvailable && <label>{t('Capacité du lien')}<select value={settings.capacity} disabled={disabled}
          onChange={event => visitor.changeSettings({ capacity: Number(event.currentTarget.value) as VisitorLinkCapacity })}>
          <option value="50">{t('50 invités')}</option><option value="120">{t('120 invités')}</option>
        </select></label>}
      </div>
      <label className="checkbox-field"><input type="checkbox" checked={settings.protect} disabled={disabled}
        onChange={event => visitor.changeSettings({ protect: event.currentTarget.checked })}/>{' '}{t('Protéger par une phrase secrète')}</label>
      {settings.protect && !link && <PassphraseField visitor={visitor} disabled={disabled}/>}
      {visitor.commentsAvailable && <label className="checkbox-field" aria-describedby={commentsHint}><input type="checkbox" checked={settings.noteComments} disabled={disabled} aria-describedby={commentsHint}
        onChange={event => visitor.changeSettings({ noteComments: event.currentTarget.checked })}/>{' '}{t('Autoriser les commentaires visiteurs')}</label>}
      {visitor.commentsAvailable && <p id={commentsHint} className="field-hint">{t('Avec « Peut modifier » seulement.')}</p>}
      {link ? <ReplacementPrompt visitor={visitor}/> : <p className="field-hint">{t('Ces réglages s’appliquent au prochain lien.')}</p>}
    </>}
    {visitor.failure && <p className="form-error" role="alert">{visitor.failure}</p>}
    {visitor.notice && <p className="field-hint" role="status">{visitor.notice}</p>}
  </section>;
}
