import { useUnsavedWriting } from '../unsaved-writing';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../home/workspace-api';
import { Dialog } from '../ui';
import { wholeStart } from '../whole-start';
import TemplateFields, { readTemplateFields } from './TemplateFields';
import { listTemplates, publishTemplate, templateMessage, type TemplateDetails } from './template-data';
import { plural, t, tc } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

/** Publie le tableau ouvert comme modèle. Le serveur le relève lui-même : rien de ce qui est affiché ici ne lui est envoyé. */
export default function PublishTemplate({ accountId, board, settled, restoreFocus, published, close }: {
  accountId: string;
  board: { id: string; name: string; description?: string; organizationId?: string; canEdit: boolean; owned: boolean };
  /** Faux tant que des modifications de ce tableau restent à enregistrer. */
  settled: boolean;
  restoreFocus?: HTMLElement | null;
  published: (message: string) => void;
  /** `abandoned` : une publication était partie. */
  close: (abandoned: boolean) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const writing = useUnsavedWriting('');
  const lifetime = useRef<AbortController>(undefined);
  const attempt = useRef<{ requestId: string; sent: string }>(undefined);
  const [spaces, setSpaces] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = lifetime.current = new AbortController();
    listTemplates(accountId, controller.signal).then(answer => {
      if (!controller.signal.aborted) setSpaces(answer.spaces);
    }, () => { /* Sans la liste des espaces, le modèle peut encore se publier pour soi. */ });
    return () => controller.abort();
  }, [accountId]);
  // Un tableau d’un espace se publie pour cet espace ; un tableau personnel, pour l’un des siens. Le serveur revérifie.
  const offered = spaces.filter(({ id }) => board.organizationId ? board.canEdit && id === board.organizationId : board.owned);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const details: TemplateDetails = readTemplateFields(form);
    const organizationId = String(new FormData(form).get('audience') ?? '') || null;
    if (busy || !settled || !details.name) return;
    const { signal } = lifetime.current!;
    setBusy(true);
    setError('');
    // Sans réponse du serveur, la même demande repart sous le même numéro : le modèle ne se publie qu’une fois.
    const sent = JSON.stringify([details, organizationId]);
    if (attempt.current?.sent !== sent) attempt.current = { requestId: crypto.randomUUID(), sent };
    try {
      const { template, omitted } = await publishTemplate(accountId, { ...details, requestId: attempt.current.requestId, boardId: board.id, organizationId }, signal);
      if (signal.aborted) return;
      writing.done();
      const { name } = template;
      const space = offered.find(({ id }) => id === organizationId)?.name;
      const done = !organizationId ? t('Modèle « {name} » publié dans Mes modèles.', { name })
        : space ? t('Modèle « {name} » publié pour {space}.', { name, space }) : t('Modèle « {name} » publié pour l’espace.', { name });
      published(!omitted ? done : `${done} ${plural(omitted, 'Un objet masqué, lié ou vidéo est resté sur ce tableau.', '{count} objets masqués, liés ou vidéos sont restés sur ce tableau.', { count: omitted })}`);
    } catch (failure) {
      if (signal.aborted) return;
      // Un refus assure que rien n’est écrit ; une panne, non.
      if (failure instanceof ApiError && failure.status < 500) attempt.current = undefined;
      setError(templateMessage(failure));
      setBusy(false);
    }
  }

  const cancel = () => close(busy || attempt.current !== undefined);

  return <Dialog writing={writing} title={t('Publier comme modèle')} initialFocus={field} restoreFocus={restoreFocus} guarded={busy} onClose={cancel}>
    <form className="stack-form" onInput={writing.watch} onSubmit={publish}>
      <TemplateFields field={field} busy={busy} values={{ name: wholeStart(board.name, 80), description: wholeStart(board.description?.replace(/\s+/gu, ' ') ?? '', 240) }}/>
      <label>{t('Visible par')}<select name="audience" defaultValue="">
        <option value="">{t('Moi')}</option>
        {offered.map(({ id, name }) => <option key={id} value={id}>{t('Les membres de {name}', { name })}</option>)}
      </select></label>
      <div className="template-privacy" role="note">
        <p>{rich('<strong>Restent sur ce tableau :</strong> commentaires, votes, réactions, noms des participants, personnes choisies sur les cartes et dans les tableaux, contenu masqué ou privé, vidéos et copies liées.', { strong: text => <strong>{text}</strong> })}</p>
        <p>{rich('<strong>Vérifiez vos textes et vos images :</strong> un nom ou une information confidentielle écrits sur le tableau, eux, sont repris.', { strong: text => <strong>{text}</strong> })}</p>
      </div>
      {!settled && !busy && <p className="field-hint" role="status">{t('Vos dernières modifications s’enregistrent. Vous pourrez publier ensuite.')}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => { writing.done(); cancel(); }}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={busy || !settled}>{busy ? t('Publication…') : tc('modèle', 'Publier')}</button></div>
    </form>
  </Dialog>;
}
