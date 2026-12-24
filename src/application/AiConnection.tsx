import { useState } from 'react';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from '../admin/shared';
import { root } from './shared';
import { plural, serverText, t, type ServerPhrase } from '../i18n/text.ts';

type Connection = { enabled: boolean; models?: { name: string; model: string; host: string; first?: true }[]; limits?: { person: number; space: number; total: number; concurrent: number } };
type Diagnosis = { state: 'ok' | 'error' | 'off'; steps: { state: 'ok' | 'warning' | 'error'; label: string; detail: string; labelPhrase?: ServerPhrase; detailPhrase?: ServerPhrase }[] };
const words = { ok: t('Bon'), warning: t('À vérifier'), error: t('En échec') };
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
  return <SettingsBlock title={t('IA')}>
    <Feedback error={action.error || (failure?.message ?? '')} refresh={failure ? refresh : undefined}/>
    {data && <>
      {data.enabled && data.limits && data.models ? <ul className="application-memberships">
        {data.models.map(({ name, model, host, first }) => <li key={name}>{data.models!.length === 1 ? t('Modèle {model}, sur {host}.', { model, host })
          : first ? t('{name} (par défaut) : modèle {model}, sur {host}.', { name, model, host }) : t('{name} : modèle {model}, sur {host}.', { name, model, host })}</li>)}
        <li>{plural(data.limits.person, '{person} demande par heure et par personne, {space} par espace, {total} en tout, {concurrent} en même temps.',
          '{person} demandes par heure et par personne, {space} par espace, {total} en tout, {concurrent} en même temps.', data.limits)}</li>
      </ul> : <p>{t('Le réglage est incomplet : l’IA n’apparaît nulle part. La vérification dit ce qui manque.')}</p>}
      <button type="button" className="button button-secondary workspace-fit" disabled={action.busy} onClick={() => void check()}>{action.busy ? t('Vérification…') : t('Vérifier la connexion')}</button>
      <div role="status">{diagnosis && !action.busy && <ul className="application-ai-steps">
        {diagnosis.steps.map(({ state, label, detail, labelPhrase, detailPhrase }, index) => <li key={index} data-state={state}><strong>{t('{name} : {value}', { name: serverText({ message: label, phrase: labelPhrase }) ?? label, value: words[state].toLowerCase() })}</strong><span>{serverText({ message: detail, phrase: detailPhrase })}</span></li>)}
      </ul>}</div>
      <p className="workspace-help">{t('Les adresses, les modèles et les clés se règlent sur le serveur, par la personne qui exploite Canevif. La vérification n’envoie aucun contenu de tableau. Aucune clé n’est affichée.')}</p>
    </>}
  </SettingsBlock>;
}
