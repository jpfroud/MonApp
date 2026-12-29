import { useEffect, useState } from 'react';
import type { Organization } from '../home/home-data';
import { organizationsPath } from '../home/workspace-api';
import { t } from '../i18n/text.ts';
import SettingsBlock, { accountRequest, Feedback, useAction } from './shared';

/** Le nom de l’espace, celui que lisent tous ses membres et les personnes invitées. */
export default function SpaceName({ organization, accountId, renamed }: { organization: Organization; accountId: string; renamed: () => void }) {
  const [draft, setDraft] = useState<string>();
  const [notice, setNotice] = useState('');
  const action = useAction();
  const name = draft ?? organization.name;
  // La liste relue porte le nom enregistré : la saisie n’a plus rien à retenir. Un nom changé par quelqu’un d’autre la laisse en place.
  useEffect(() => { setDraft(current => current?.trim() === organization.name ? undefined : current); }, [organization.name]);
  return <SettingsBlock title={t('Nom de l’espace')}>
    <form className="admin-space-name" onSubmit={event => {
      event.preventDefault();
      const next = name.trim();
      if (!next || next === organization.name) { setDraft(undefined); return; }
      setNotice('');
      void action.run(signal => accountRequest(accountId)<{ organization: Organization }>(`${organizationsPath}/${encodeURIComponent(organization.id)}/name`, signal, 'PUT', { name: next }),
        () => { setNotice(t('Nom enregistré.')); renamed(); });
    }}>
      <input aria-label={t('Nom de l’espace')} value={name} required maxLength={120} readOnly={action.busy} autoComplete="off" onChange={event => { setDraft(event.currentTarget.value); setNotice(''); }}/>
      <button className="button button-secondary" disabled={action.busy || name.trim() === organization.name}>{action.busy ? t('Enregistrement…') : t('Enregistrer')}</button>
    </form>
    <p className={notice ? 'field-hint' : 'sr-only'} role="status">{notice}</p>
    <Feedback error={action.error}/>
  </SettingsBlock>;
}
