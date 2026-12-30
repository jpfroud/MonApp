import { useRef, useState } from 'react';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from './shared';
import { contradictedOrder } from '../board-classification';
import { t } from '../i18n/text.ts';

type Policy = { enabled: boolean; blockedLabels: string[]; revision: number; mayChange: boolean; labels: { id: string; name: string }[] };
type Draft = Pick<Policy, 'enabled' | 'blockedLabels' | 'revision'>;
const same = (a: Draft, b: Draft) => a.enabled === b.enabled && [...a.blockedLabels].sort().join() === [...b.blockedLabels].sort().join();

/** L’IA de l’installation dans les tableaux de cet espace : coupée partout, ou seulement pour certains niveaux de classification. */
export default function AiPolicy({ path, accountId, open }: { path: string; accountId: string; open: boolean }) {
  const { data, failure, refresh } = useRead<Policy>(path, 'policy', accountId, open);
  // La réponse à l’enregistrement prévaut tant que la relecture n’est pas arrivée.
  const [written, setWritten] = useState<Policy>();
  const policy = data && written && written.revision > data.revision ? written : data;
  const [draft, setDraft] = useState<Draft>();
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const title = useRef<HTMLHeadingElement>(null);
  const outdated = Boolean(draft && policy && draft.revision !== policy.revision);
  const shown = draft && !outdated ? draft : policy;
  const dirty = Boolean(shown && policy && !same(shown, policy));
  const doubt = shown && policy && contradictedOrder(policy.labels, ({ id }) => shown.blockedLabels.includes(id));

  function edit(change: Partial<Draft>) {
    if (!shown || !policy) return;
    setSaved(false);
    setDraft({ enabled: shown.enabled, blockedLabels: shown.blockedLabels, ...change, revision: policy.revision });
  }

  return <SettingsBlock title={t('IA')} titleRef={title}>
    <p className="workspace-help">{t('Les membres qui peuvent modifier un tableau peuvent demander à l’IA de l’organisation de résumer, de regrouper ou de réécrire ce qu’ils ont choisi. Le texte choisi lui est alors envoyé. Les invités et les visiteurs n’y ont pas accès.')}</p>
    <Feedback error={action.error || (failure?.message ?? '')} refresh={refresh}/>
    {!policy && !failure && <p className="workspace-help" role="status">{t('Chargement…')}</p>}
    {policy && shown && <form className="admin-guest-files" onSubmit={event => {
      event.preventDefault();
      if (!dirty) return;
      void action.run(signal => accountRequest(accountId)<{ policy: Policy }>(path, signal, 'PUT', { enabled: shown.enabled, blockedLabels: shown.blockedLabels, expectedRevision: policy.revision }),
        result => { setWritten(result.policy); setDraft(undefined); setSaved(true); title.current?.focus({ preventScroll: true }); }).then(refresh);
    }}>
      <fieldset className="admin-file-kinds" disabled={action.busy || !policy.mayChange}><legend className="sr-only">{t('IA dans cet espace')}</legend>
        <label><input type="checkbox" checked={shown.enabled} onChange={event => edit({ enabled: event.currentTarget.checked })}/>{t('Permettre l’IA dans cet espace')}</label>
      </fieldset>
      {shown.enabled && policy.labels.length > 0 && <fieldset className="admin-file-kinds" disabled={action.busy || !policy.mayChange}><legend>{t('Sauf dans les tableaux classés')}</legend>
        {policy.labels.map(({ id, name }) => <label key={id}><input type="checkbox" checked={shown.blockedLabels.includes(id)}
          onChange={event => edit({ blockedLabels: event.currentTarget.checked ? [...shown.blockedLabels, id] : shown.blockedLabels.filter(item => item !== id) })}/>{name}</label>)}
      </fieldset>}
      {shown.enabled && doubt && <p className="workspace-error" role="note">{t('« {open} » est plus sensible que « {strict} », mais garde l’IA que « {strict} » refuse. Vérifiez ce choix.', { open: doubt.open.name, strict: doubt.strict.name })}</p>}
      {shown.enabled && policy.labels.length > 0 && <p className="workspace-help">{t('Un tableau sans niveau garde l’IA, et une copie hors de l’espace échappe à ce réglage : pour un niveau sensible, réservez aussi la copie. Un niveau qui réserve la copie au propriétaire du tableau lui réserve aussi l’IA.')}</p>}
      {!policy.mayChange && <p className="workspace-help">{t('Seul le propriétaire de l’espace change ce réglage.')}</p>}
      {outdated && <p className="workspace-help" role="status">{t('Le réglage a changé. Vérifiez-le avant de le modifier de nouveau.')}</p>}
      <p className={saved && !dirty ? 'workspace-help' : 'sr-only'} role="status">{saved && !dirty ? t('Réglage enregistré.') : ''}</p>
      {policy.mayChange && <button type="submit" className="button button-primary workspace-fit" disabled={!dirty || action.busy}>{t('Enregistrer')}</button>}
    </form>}
  </SettingsBlock>;
}
