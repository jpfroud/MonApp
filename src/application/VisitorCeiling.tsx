import { CircleCheck, CircleX } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import SettingsBlock, { accountRequest, Feedback, useAction, visitorDurationName, visitorDurations } from '../admin/shared';
import { applicationHref } from './application-place';
import { enforcedText, more, root, visitorModes, type Installation, type Settings, type VisitorMode } from './shared';
import { plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

type Ceiling = Pick<Settings, 'visitorMode' | 'visitorMaxHours' | 'visitorsUnderSso'>;
const ranks: Record<VisitorMode, number> = { closed: 0, read: 1, contribute: 2 };

function Condition({ met, title, children }: { met: boolean; title: string; children: ReactNode }) {
  return <li data-met={met}>{met ? <CircleCheck size={19} aria-hidden="true"/> : <CircleX size={19} aria-hidden="true"/>}
    <div><strong>{met ? rich('{title}<more> : ouvert</more>', { title, more }) : rich('{title}<more> : fermé</more>', { title, more })}</strong><p>{children}</p></div></li>;
}

/** La règle commune des liens visiteurs, et tout ce qui les tient encore fermés : qui peut l’ouvrir, et où. */
export default function VisitorCeiling({ installation, accountId, written }: { installation: Installation; accountId: string; written: () => void }) {
  const { settings, visitors, identity } = installation;
  const [draft, setDraft] = useState<Ceiling & { revision: number }>();
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState('');
  const action = useAction();
  const outdated = Boolean(draft && draft.revision !== settings.revision);
  const shown: Ceiling = draft && !outdated ? draft : settings;
  const dirty = shown.visitorMode !== settings.visitorMode || shown.visitorMaxHours !== settings.visitorMaxHours || shown.visitorsUnderSso !== settings.visitorsUnderSso;
  const narrower = ranks[shown.visitorMode] < ranks[settings.visitorMode] || shown.visitorMaxHours < settings.visitorMaxHours || (!shown.visitorsUnderSso && settings.visitorsUnderSso);

  function edit(change: Partial<Ceiling>) {
    setNotice('');
    setConfirming(false);
    setDraft({ visitorMode: shown.visitorMode, visitorMaxHours: shown.visitorMaxHours, visitorsUnderSso: shown.visitorsUnderSso, ...change, revision: settings.revision });
  }
  function save() {
    void action.run(signal => accountRequest(accountId)<{ settings: Settings; retiredLinks: number }>(`${root}/settings`, signal, 'PUT',
      { visitorMode: shown.visitorMode, visitorMaxHours: shown.visitorMaxHours, visitorsUnderSso: shown.visitorsUnderSso, spaceCreation: settings.spaceCreation, expectedRevision: settings.revision }), result => {
      setNotice([t('Réglage enregistré.'), ...(result.retiredLinks ? [plural(result.retiredLinks, '{count} lien visiteur retiré.', '{count} liens visiteurs retirés.', { count: result.retiredLinks })] : [])].join(' '));
    }).then(() => { setConfirming(false); written(); });
  }

  return <>
    <SettingsBlock title={t('Liens visiteurs dans toute l’installation')}>
      <p className="workspace-help">{t('Un visiteur entre sans compte, par un lien, sur un seul tableau. Cette règle est un maximum : chaque espace peut être plus strict, jamais plus large. Elle vaut aussi pour les tableaux personnels.')}</p>
      <Feedback error={action.error}/>
      <form className="workspace-details-content" onSubmit={event => { event.preventDefault(); if (!dirty) return; if (narrower) setConfirming(true); else save(); }}>
        <div className="workspace-form">
          <label>{t('Liens visiteurs')}<select value={shown.visitorMode} disabled={action.busy} onChange={event => edit({ visitorMode: event.currentTarget.value as VisitorMode })}>
            {Object.entries(visitorModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>{t('Durée maximale d’un lien')}<select value={shown.visitorMaxHours} disabled={action.busy || shown.visitorMode === 'closed'} onChange={event => edit({ visitorMaxHours: Number(event.currentTarget.value) })}>
            {!visitorDurations.some(([value]) => value === shown.visitorMaxHours) && <option value={shown.visitorMaxHours}>{visitorDurationName(shown.visitorMaxHours)}</option>}
            {visitorDurations.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </div>
        <label className="checkbox-field"><input type="checkbox" checked={shown.visitorsUnderSso} disabled={action.busy || shown.visitorMode === 'closed'}
          onChange={event => edit({ visitorsUnderSso: event.currentTarget.checked })}/>{' '}{t('Permettre les visiteurs dans les espaces où la connexion de l’organisation est obligatoire')}</label>
        {outdated && <p className="workspace-help" role="status">{t('Le réglage a changé. Vérifiez-le avant de le modifier de nouveau.')}</p>}
        <p className={notice && !dirty ? 'workspace-help' : 'sr-only'} role="status">{dirty ? '' : notice}</p>
        {confirming && dirty ? <div className="share-confirm" role="group" aria-label={t('Confirmer le réglage des visiteurs')}>
          <p>{t('Les liens qui dépassent cette règle cesseront de fonctionner et leurs visites se fermeront. Revenir en arrière ne les rendra pas.')}</p>
          <div className="button-row"><button type="button" className="button button-secondary" disabled={action.busy} onClick={() => setConfirming(false)}>{t('Annuler')}</button>
            <button type="button" className="button button-primary" autoFocus disabled={action.busy} onClick={save}>{t('Enregistrer et retirer ces liens')}</button></div>
        </div> : <button type="submit" className="button button-primary workspace-fit" disabled={!dirty || action.busy}>{t('Enregistrer')}</button>}
      </form>
      <p className="workspace-help">{t('Les intégrations publiques et les activités ouvertes au public ont leurs propres réglages : cette règle ne les ferme pas.')}</p>
    </SettingsBlock>
    <SettingsBlock title={t('Ce qu’il faut pour donner un lien')}>
      <ol className="application-conditions">
        <Condition met={visitors.linksEnabled} title={t('1. L’installation accepte les visiteurs')}>{visitors.linksEnabled
          ? visitors.contributionEnabled ? t('En lecture et en modification.') : t('En lecture seulement. Pour la modification, la personne qui exploite Canevif ajoute CANEVIF_VISITOR_CONTRIBUTION=1 sur le serveur.')
          : t('La personne qui exploite Canevif l’ouvre sur le serveur, avec CANEVIF_VISITOR_LINKS=1. Rien ne s’ouvre d’ici avant ce geste.')}</Condition>
        <Condition met={settings.visitorMode !== 'closed'} title={t('2. La règle commune les permet')}>{settings.visitorMode === 'closed' ? t('Vous pouvez l’ouvrir juste au-dessus.')
          : t('{mode}, {duration} au plus.', { mode: visitorModes[settings.visitorMode], duration: visitorDurationName(settings.visitorMaxHours) })}</Condition>
        <Condition met={visitors.openSpaces > 0} title={t('3. L’espace les autorise')}>{visitors.spaces === 0 ? t('Il n’y a pas encore d’espace.')
          : plural(visitors.spaces, '{open} sur {count} espace.', '{open} sur {count} espaces.', { open: visitors.openSpaces, count: visitors.spaces })}{' '}
          {rich('Seul le propriétaire d’un espace l’ouvre, dans son administration, rubrique «\u00a0Partage et visiteurs\u00a0». <link>Voir les espaces et leurs propriétaires</link>', { link: text => <a href={applicationHref('espaces')}>{text}</a> })}</Condition>
        {identity.enforcedSpaces > 0 && <Condition met={settings.visitorsUnderSso} title={t('4. Connexion obligatoire')}>{enforcedText(identity.enforcedSpaces)}{' '}
          {settings.visitorsUnderSso ? t('Leur propriétaire doit en plus autoriser les visiteurs, au même endroit.') : t('Ses visiteurs restent dehors tant que la case ci-dessus n’est pas cochée.')}</Condition>}
      </ol>
      <p className="workspace-help">{t('Ensuite, le propriétaire d’un tableau clique sur «\u00a0Partager\u00a0», puis «\u00a0Toute autre personne avec le lien\u00a0». Un espace qui emploie des classifications choisit celles qui s’ouvrent ; un espace qui n’en publie aucune peut autoriser ses tableaux tels quels. Un tableau personnel ne demande que les deux premières conditions.')}</p>
    </SettingsBlock>
  </>;
}
