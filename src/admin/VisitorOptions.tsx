import { useRef, useState } from 'react';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from './shared';

type Options = { installed: boolean; revision: number; maxHours: number; ssoEnforced: boolean; visitorsUnderSso: boolean };

const durations: [number, string][] = [[24, '1 jour'], [168, '7 jours'], [720, '30 jours'], [2160, '90 jours'], [8760, '1 an'], [0, 'Sans limite']];
const nameOf = (hours: number) => durations.find(([value]) => value === hours)?.[1] ?? `${hours} heures`;

/** Les visiteurs quand la connexion de l’organisation est obligatoire, et la durée la plus longue d’un lien. Fermé et court au départ. */
export default function VisitorOptions({ path, accountId, open, changed }: {
  path: string; accountId: string; open: boolean;
  /** Le réglage voisin dépend de celui-ci : il se relit. */
  changed: () => void;
}) {
  const { data, failure, refresh } = useRead<Options>(path, 'options', accountId, open);
  // La réponse à l’enregistrement prévaut tant que la relecture n’est pas arrivée.
  const [written, setWritten] = useState<Options>();
  const options = data && written && written.revision > data.revision ? written : data;
  const [draft, setDraft] = useState<Pick<Options, 'maxHours' | 'visitorsUnderSso' | 'revision'>>();
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const title = useRef<HTMLHeadingElement>(null);
  const outdated = Boolean(draft && options && draft.revision !== options.revision);
  const shown = draft && !outdated ? draft : options;
  const dirty = Boolean(shown && options && (shown.maxHours !== options.maxHours || shown.visitorsUnderSso !== options.visitorsUnderSso));
  const opening = Boolean(shown?.visitorsUnderSso && !options?.visitorsUnderSso);

  function edit(change: Partial<Pick<Options, 'maxHours' | 'visitorsUnderSso'>>) {
    if (!shown || !options) return;
    setSaved(false);
    setConfirming(false);
    setDraft({ maxHours: shown.maxHours, visitorsUnderSso: shown.visitorsUnderSso, ...change, revision: options.revision });
  }
  function save() {
    if (!shown || !options) return;
    void action.run(signal => accountRequest(accountId)<{ options: Options }>(path, signal, 'PUT',
      { visitorsUnderSso: shown.visitorsUnderSso, maxHours: shown.maxHours, expectedRevision: options.revision }), result => {
      setWritten(result.options);
      setDraft(undefined);
      setSaved(true);
      title.current?.focus({ preventScroll: true });
      changed();
    }).then(() => { setConfirming(false); refresh(); });
  }

  return <SettingsBlock title="Visiteurs et connexion obligatoire" titleRef={title}>
    <p className="workspace-help">Un visiteur entre sans compte, par un lien, sur un seul tableau. Il n’atteint ni les salons, ni la bibliothèque, ni la liste des membres.</p>
    <Feedback error={action.error || (failure?.message ?? '')} refresh={refresh}/>
    {!options && !failure && <p className="workspace-help" role="status">Chargement…</p>}
    {options && !options.installed && <p className="workspace-help" role="status">
      Ces réglages ne sont pas installés : la personne qui exploite Canevif doit d’abord le faire. En attendant, un lien visiteur dure sept jours au plus{options.ssoEnforced ? ', et la connexion obligatoire de l’organisation les ferme tous' : ''}.</p>}
    {options?.installed && shown && <form className="workspace-details-content" onSubmit={event => { event.preventDefault(); if (dirty) setConfirming(true); }}>
      <label className="checkbox-field"><input type="checkbox" checked={shown.visitorsUnderSso} disabled={action.busy || !options.ssoEnforced}
        onChange={event => edit({ visitorsUnderSso: event.currentTarget.checked })}/> Autoriser les visiteurs alors que la connexion de l’organisation est obligatoire</label>
      {!options.ssoEnforced && <p className="workspace-help">La connexion de l’organisation n’est pas obligatoire : il n’y a rien à autoriser. Si elle le devient, les liens visiteurs se fermeront.</p>}
      <div className="workspace-form"><label>Durée maximale d’un lien visiteur
        <select value={shown.maxHours} disabled={action.busy} onChange={event => edit({ maxHours: Number(event.currentTarget.value) })}>
          {!durations.some(([value]) => value === shown.maxHours) && <option value={shown.maxHours}>{nameOf(shown.maxHours)}</option>}
          {durations.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label></div>
      {outdated && <p className="workspace-help" role="status">Le réglage a changé. Vérifiez-le avant de le modifier de nouveau.</p>}
      <p className={saved && !dirty ? 'workspace-help' : 'sr-only'} role="status">{saved && !dirty ? 'Réglage enregistré. Les liens visiteurs déjà donnés ont été retirés.' : ''}</p>
      {confirming && dirty ? <div className="share-confirm" role="group" aria-label="Confirmer le réglage des visiteurs">
        <p>{opening ? 'Toute personne qui tient un lien entrera sans passer par la connexion de l’organisation, sur le seul tableau de ce lien. ' : ''}
          Les liens visiteurs déjà donnés dans l’organisation cesseront de fonctionner et les visites en cours se fermeront. Ce geste est inscrit au journal.</p>
        <div className="button-row"><button type="button" className="button button-secondary" disabled={action.busy} onClick={() => setConfirming(false)}>Annuler</button>
          <button type="button" className="button button-primary" autoFocus disabled={action.busy} onClick={save}>{opening ? 'Autoriser les visiteurs' : 'Enregistrer et retirer les liens'}</button></div>
      </div> : <button type="submit" className="button button-primary workspace-fit" disabled={!dirty || action.busy}>Enregistrer</button>}
    </form>}
  </SettingsBlock>;
}
