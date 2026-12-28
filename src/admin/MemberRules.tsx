import { useRef, useState } from 'react';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from './shared';
import { t } from '../i18n/text.ts';

type Choices = { editorsInvite: boolean; membersCreateRooms: boolean };
type Rules = Choices & { revision: number };

const choices: [keyof Choices, string, string][] = [
  ['membersCreateRooms', t('Créer des salons'), t('Sinon, seules les personnes qui administrent l’espace en créent.')],
  ['editorsInvite', t('Inviter sur les tableaux qu’ils modifient'), t('Au plus avec leur propre droit. Sinon, seul le propriétaire du tableau invite.')],
];

/** Ce que l’espace laisse à ses membres sans responsabilité. */
export default function MemberRules({ path, accountId, open }: { path: string; accountId: string; open: boolean }) {
  const { data, failure, refresh } = useRead<Rules>(path, 'rules', accountId, open);
  // La réponse à l’enregistrement prévaut tant que la relecture n’est pas arrivée.
  const [written, setWritten] = useState<Rules>();
  const rules = data && written && written.revision > data.revision ? written : data;
  const [draft, setDraft] = useState<Rules>();
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const title = useRef<HTMLHeadingElement>(null);
  const outdated = Boolean(draft && rules && draft.revision !== rules.revision);
  const shown = draft && !outdated ? draft : rules;
  const dirty = Boolean(shown && rules && choices.some(([key]) => shown[key] !== rules[key]));

  return <SettingsBlock title={t('Ce que les membres peuvent faire')} titleRef={title}>
    <Feedback error={action.error || (failure?.message ?? '')} refresh={refresh}/>
    {!rules && !failure && <p className="workspace-help" role="status">{t('Chargement…')}</p>}
    {rules && shown && <form className="admin-guest-files" onSubmit={event => {
      event.preventDefault();
      if (!dirty) return;
      void action.run(signal => accountRequest(accountId)<{ rules: Rules }>(path, signal, 'PUT',
        { editorsInvite: shown.editorsInvite, membersCreateRooms: shown.membersCreateRooms, expectedRevision: rules.revision }),
      result => { setWritten(result.rules); setDraft(undefined); setSaved(true); title.current?.focus({ preventScroll: true }); }).then(refresh);
    }}>
      <fieldset className="admin-invite-kind" disabled={action.busy}><legend className="sr-only">{t('Ce que les membres peuvent faire')}</legend>
        {choices.map(([key, label, hint]) => <label key={key}><input type="checkbox" checked={shown[key]}
          onChange={event => { setSaved(false); setDraft({ ...shown, [key]: event.currentTarget.checked, revision: rules.revision }); }}/>
          <span><strong>{label}</strong><small>{hint}</small></span></label>)}
      </fieldset>
      <p className="workspace-help">{t('Les invités de l’espace ne peuvent faire ni l’un ni l’autre.')}</p>
      {outdated && <p className="workspace-help" role="status">{t('Le réglage a changé. Vérifiez-le avant de le modifier de nouveau.')}</p>}
      <p className={saved && !dirty ? 'workspace-help' : 'sr-only'} role="status">{saved && !dirty ? t('Réglage enregistré.') : ''}</p>
      <button type="submit" className="button button-primary workspace-fit" disabled={!dirty || action.busy}>{t('Enregistrer')}</button>
    </form>}
  </SettingsBlock>;
}
