import { useState } from 'react';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from '../admin/shared';
import { count, root } from './shared';

type Connection = { enabled: boolean; models?: { name: string; model: string; host: string; first?: true }[]; limits?: { person: number; space: number; total: number; concurrent: number } };
type Diagnosis = { state: 'ok' | 'error' | 'off'; steps: { state: 'ok' | 'warning' | 'error'; label: string; detail: string }[] };
const words = { ok: 'Bon', warning: 'À vérifier', error: 'En échec' };
/** Trois demandes au modèle, chacune dans le délai réglé par l’exploitation. */
const patience = 10 * 60_000;

/** Le serveur d’IA, réglé par l’exploitation. Rien ne s’affiche tant qu’aucun réglage n’existe. */
export default function AiConnection({ accountId }: { accountId: string }) {
  const path = `${root}/ai`;
  const { data, failure, refresh } = useRead<Connection>(path, 'ai', accountId, true);
  const [diagnosis, setDiagnosis] = useState<Diagnosis>();
  const action = useAction();
  if (failure?.status === 404 || !data && !failure) return null;
  const check = () => action.run(signal => accountRequest(accountId)<{ diagnosis: Diagnosis }>(path, AbortSignal.any([signal, AbortSignal.timeout(patience)]), 'POST', {}),
    result => setDiagnosis(result.diagnosis));
  return <SettingsBlock title="IA">
    <Feedback error={action.error || (failure?.message ?? '')} refresh={failure ? refresh : undefined}/>
    {data && <>
      {data.enabled && data.limits && data.models ? <ul className="application-memberships">
        {data.models.map(({ name, model, host, first }) => <li key={name}>{data.models!.length > 1 ? `${name}${first ? ' (par défaut)' : ''} : modèle` : 'Modèle'} {model}, sur {host}.</li>)}
        <li>{count(data.limits.person, 'demande')} par heure et par personne, {data.limits.space} par espace, {data.limits.total} en tout, {data.limits.concurrent} en même temps.</li>
      </ul> : <p>Le réglage est incomplet : l’IA n’apparaît nulle part. La vérification dit ce qui manque.</p>}
      <button type="button" className="button button-secondary workspace-fit" disabled={action.busy} onClick={() => void check()}>{action.busy ? 'Vérification…' : 'Vérifier la connexion'}</button>
      <div role="status">{diagnosis && !action.busy && <ul className="application-ai-steps">
        {diagnosis.steps.map(({ state, label, detail }, index) => <li key={index} data-state={state}><strong>{label} : {words[state].toLowerCase()}</strong><span>{detail}</span></li>)}
      </ul>}</div>
      <p className="workspace-help">Les adresses, les modèles et les clés se règlent sur le serveur, par la personne qui exploite Canevif. La vérification n’envoie aucun contenu de tableau. Aucune clé n’est affichée.</p>
    </>}
  </SettingsBlock>;
}
