import { CircleCheck, CircleX } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import SettingsBlock, { accountRequest, Feedback, useAction, visitorDurationName, visitorDurations } from '../admin/shared';
import { applicationHref } from './application-place';
import { count, root, visitorModes, type Installation, type Settings, type VisitorMode } from './shared';

type Ceiling = Pick<Settings, 'visitorMode' | 'visitorMaxHours' | 'visitorsUnderSso'>;
const ranks: Record<VisitorMode, number> = { closed: 0, read: 1, contribute: 2 };

function Condition({ met, title, children }: { met: boolean; title: string; children: ReactNode }) {
  return <li data-met={met}>{met ? <CircleCheck size={19} aria-hidden="true"/> : <CircleX size={19} aria-hidden="true"/>}
    <div><strong>{title}<span className="sr-only">{met ? ' : ouvert' : ' : fermé'}</span></strong><p>{children}</p></div></li>;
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
      setNotice(`Réglage enregistré.${result.retiredLinks ? ` ${count(result.retiredLinks, 'lien visiteur retiré', 'liens visiteurs retirés')}.` : ''}`);
    }).then(() => { setConfirming(false); written(); });
  }

  return <>
    <SettingsBlock title="Liens visiteurs dans toute l’installation">
      <p className="workspace-help">Un visiteur entre sans compte, par un lien, sur un seul tableau. Cette règle est un maximum : chaque espace peut être plus strict, jamais plus large. Elle vaut aussi pour les tableaux personnels.</p>
      <Feedback error={action.error}/>
      <form className="workspace-details-content" onSubmit={event => { event.preventDefault(); if (!dirty) return; if (narrower) setConfirming(true); else save(); }}>
        <div className="workspace-form">
          <label>Liens visiteurs<select value={shown.visitorMode} disabled={action.busy} onChange={event => edit({ visitorMode: event.currentTarget.value as VisitorMode })}>
            {Object.entries(visitorModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Durée maximale d’un lien<select value={shown.visitorMaxHours} disabled={action.busy || shown.visitorMode === 'closed'} onChange={event => edit({ visitorMaxHours: Number(event.currentTarget.value) })}>
            {!visitorDurations.some(([value]) => value === shown.visitorMaxHours) && <option value={shown.visitorMaxHours}>{visitorDurationName(shown.visitorMaxHours)}</option>}
            {visitorDurations.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </div>
        <label className="checkbox-field"><input type="checkbox" checked={shown.visitorsUnderSso} disabled={action.busy || shown.visitorMode === 'closed'}
          onChange={event => edit({ visitorsUnderSso: event.currentTarget.checked })}/> Permettre les visiteurs dans les espaces où la connexion de l’organisation est obligatoire</label>
        {outdated && <p className="workspace-help" role="status">Le réglage a changé. Vérifiez-le avant de le modifier de nouveau.</p>}
        <p className={notice && !dirty ? 'workspace-help' : 'sr-only'} role="status">{dirty ? '' : notice}</p>
        {confirming && dirty ? <div className="share-confirm" role="group" aria-label="Confirmer le réglage des visiteurs">
          <p>Les liens qui dépassent cette règle cesseront de fonctionner et leurs visites se fermeront. Revenir en arrière ne les rendra pas.</p>
          <div className="button-row"><button type="button" className="button button-secondary" disabled={action.busy} onClick={() => setConfirming(false)}>Annuler</button>
            <button type="button" className="button button-primary" autoFocus disabled={action.busy} onClick={save}>Enregistrer et retirer ces liens</button></div>
        </div> : <button type="submit" className="button button-primary workspace-fit" disabled={!dirty || action.busy}>Enregistrer</button>}
      </form>
      <p className="workspace-help">Les intégrations publiques et les activités ouvertes au public ont leurs propres réglages : cette règle ne les ferme pas.</p>
    </SettingsBlock>
    <SettingsBlock title="Ce qu’il faut pour donner un lien">
      <ol className="application-conditions">
        <Condition met={visitors.linksEnabled} title="1. L’installation accepte les visiteurs">{visitors.linksEnabled
          ? visitors.contributionEnabled ? 'En lecture et en modification.' : 'En lecture seulement. Pour la modification, la personne qui exploite Canevif ajoute MONAPP_VISITOR_CONTRIBUTION=1 sur le serveur.'
          : 'La personne qui exploite Canevif l’ouvre sur le serveur, avec MONAPP_VISITOR_LINKS=1. Rien ne s’ouvre d’ici avant ce geste.'}</Condition>
        <Condition met={settings.visitorMode !== 'closed'} title="2. La règle commune les permet">{settings.visitorMode === 'closed' ? 'Vous pouvez l’ouvrir juste au-dessus.'
          : `${visitorModes[settings.visitorMode]}, ${visitorDurationName(settings.visitorMaxHours)} au plus.`}</Condition>
        <Condition met={visitors.openSpaces > 0} title="3. L’espace les autorise">{visitors.spaces === 0 ? 'Il n’y a pas encore d’espace. ' : `${visitors.openSpaces} sur ${count(visitors.spaces, 'espace')}. `}
          Seul le propriétaire d’un espace l’ouvre, dans son administration, rubrique « Partage et visiteurs ». <a href={applicationHref('espaces')}>Voir les espaces et leurs propriétaires</a></Condition>
        {identity.enforcedSpaces > 0 && <Condition met={settings.visitorsUnderSso} title="4. Connexion obligatoire">{count(identity.enforcedSpaces, 'espace impose', 'espaces imposent')} la connexion de l’organisation.
          {settings.visitorsUnderSso ? ' Leur propriétaire doit en plus autoriser les visiteurs, au même endroit.' : ' Ses visiteurs restent dehors tant que la case ci-dessus n’est pas cochée.'}</Condition>}
      </ol>
      <p className="workspace-help">Ensuite, le propriétaire d’un tableau clique sur « Partager », puis « Toute autre personne avec le lien ». Un espace qui emploie des classifications choisit celles qui s’ouvrent ;
        un espace qui n’en publie aucune peut autoriser ses tableaux tels quels. Un tableau personnel ne demande que les deux premières conditions.</p>
    </SettingsBlock>
  </>;
}
