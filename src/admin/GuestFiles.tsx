import { useId, useRef, useState } from 'react';
import type { AttachmentKind } from '../../server/attachment-kinds.mjs';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from './shared';
import { t } from '../i18n/text.ts';

type Mode = 'all' | 'none' | 'except' | 'only';
type Policy = { mode: Mode; kinds: AttachmentKind[]; revision: number; mayLoosen: boolean };

const modes: [Mode, string, string][] = [
  ['all', t('Tous les fichiers'), t('Les invités ouvrent et téléchargent tout fichier d’un tableau qu’ils peuvent lire.')],
  ['except', t('Tous sauf certains types'), t('Les types cochés leur sont fermés.')],
  ['only', t('Seulement certains types'), t('Les autres types leur sont fermés.')],
  ['none', t('Aucun fichier'), t('Ils en voient le nom, sans pouvoir les ouvrir.')],
];
const kindLabels: Record<AttachmentKind, string> = { pdf: 'PDF', image: t('Images'), word: t('Textes Word et OpenDocument'), sheet: t('Classeurs et CSV'), slides: t('Présentations'),
  text: t('Texte et Markdown'), archive: t('Archives ZIP'), audio: t('Sons'), video: t('Vidéos') };
const allKinds = Object.keys(kindLabels) as AttachmentKind[];
const lists = (mode: Mode) => mode === 'except' || mode === 'only';

/** Les fichiers des tableaux de l’espace que ses invités peuvent ouvrir. */
export default function GuestFiles({ path, accountId, open }: { path: string; accountId: string; open: boolean }) {
  const { data, failure, refresh } = useRead<Policy>(path, 'policy', accountId, open);
  // La réponse à l’enregistrement prévaut tant que la relecture n’est pas arrivée.
  const [written, setWritten] = useState<Policy>();
  const policy = data && written && written.revision > data.revision ? written : data;
  // Une saisie en cours survit à une relecture, sauf si quelqu’un a changé le réglage entre-temps.
  const [draft, setDraft] = useState<{ mode: Mode; kinds: AttachmentKind[]; revision: number }>();
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const name = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const outdated = Boolean(draft && policy && draft.revision !== policy.revision);
  const shown = draft && !outdated ? draft : policy;
  const dirty = Boolean(shown && policy && (shown.mode !== policy.mode || lists(shown.mode) && [...shown.kinds].sort().join() !== [...policy.kinds].sort().join()));
  const ready = dirty && shown && (!lists(shown.mode) || shown.kinds.length > 0);

  function edit(change: Partial<Pick<Policy, 'mode' | 'kinds'>>) {
    if (!shown || !policy) return;
    setSaved(false);
    setDraft({ mode: shown.mode, kinds: shown.kinds, ...change, revision: policy.revision });
  }

  return <SettingsBlock title={t('Fichiers ouverts aux invités')} titleRef={title}>
    <p className="workspace-help">{t('Choisissez les fichiers que les invités de l’espace peuvent ouvrir, télécharger et retirer dans les tableaux. Un visiteur par lien n’a accès à aucun fichier.')}</p>
    <Feedback error={action.error || (failure?.message ?? '')} refresh={refresh}/>
    {!policy && !failure && <p className="workspace-help" role="status">{t('Chargement…')}</p>}
    {policy && shown && <form className="admin-guest-files" onSubmit={event => {
      event.preventDefault();
      if (!ready) return;
      void action.run(signal => accountRequest(accountId)<{ policy: Policy }>(path, signal, 'PUT', { mode: shown.mode, kinds: lists(shown.mode) ? shown.kinds : [], expectedRevision: policy.revision }),
        result => { setWritten(result.policy); setDraft(undefined); setSaved(true); title.current?.focus({ preventScroll: true }); }).then(refresh);
    }}>
      <fieldset className="admin-invite-kind" disabled={action.busy}><legend>{t('Les invités peuvent ouvrir')}</legend>
        {modes.map(([value, label, hint]) => <label key={value}><input type="radio" name={name} checked={shown.mode === value} onChange={() => edit({ mode: value })}/>
          <span><strong>{label}</strong><small>{hint}</small></span></label>)}
      </fieldset>
      {lists(shown.mode) && <fieldset className="admin-file-kinds" disabled={action.busy}><legend>{shown.mode === 'only' ? t('Types ouverts') : t('Types fermés')}</legend>
        {allKinds.map(kind => <label key={kind}><input type="checkbox" checked={shown.kinds.includes(kind)}
          onChange={event => edit({ kinds: event.currentTarget.checked ? [...shown.kinds, kind] : shown.kinds.filter(item => item !== kind) })}/>{kindLabels[kind]}</label>)}
      </fieldset>}
      {!policy.mayLoosen && <p className="workspace-help">{t('Vous pouvez fermer d’autres types. Seul le propriétaire de l’espace en ouvre de nouveau un.')}</p>}
      <p className="workspace-help">{t('Ce qui est posé sur un tableau, pages extraites d’un PDF comprises, reste visible : la classification du tableau le protège.')}</p>
      {outdated && <p className="workspace-help" role="status">{t('Le réglage a changé. Vérifiez-le avant de le modifier de nouveau.')}</p>}
      <p className={saved && !dirty ? 'workspace-help' : 'sr-only'} role="status">{saved && !dirty ? t('Réglage enregistré.') : ''}</p>
      <button type="submit" className="button button-primary workspace-fit" disabled={!ready || action.busy}>{t('Enregistrer')}</button>
    </form>}
  </SettingsBlock>;
}
