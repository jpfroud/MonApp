import { useRef, useState, type FormEvent } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, BoardVersion } from '../model';
import { Dialog } from '../ui';
import { t } from '../i18n/text.ts';

type Props = {
  boardId: string;
  accountId: string;
  version: BoardVersion;
  request: ApiRequest;
  close: () => void;
  /** La version a pu être renommée ou supprimée ailleurs : la liste est à relire. */
  refused: (message: string) => void;
};
const versionPath = (boardId: string, id: string) => `/boards/${encodeURIComponent(boardId)}/versions/${encodeURIComponent(id)}`;

function useVersionChange({ boardId, accountId, version, request, refused }: Props, done: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  async function change(method: 'PATCH' | 'DELETE', body?: unknown) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await request(versionPath(boardId, version.id), method, body, AbortSignal.timeout(8000), { 'X-Canevif-Account': accountId });
      done();
    } catch (failure) {
      const message = errorText(failure, t('La version est momentanément indisponible.'));
      setError(message);
      setConflict(typeof failure === 'object' && failure !== null && 'status' in failure && failure.status === 409);
      setBusy(false);
      refused(message);
    }
  }
  return { busy, error, conflict, change };
}

export function RenameVersionDialog({ renamed, ...props }: Props & { renamed: () => void }) {
  const { version, close } = props;
  const { busy, error, conflict, change } = useVersionChange(props, renamed);
  const [name, setName] = useState(version.name);
  // La liste suit les autres onglets : le nom attendu reste celui qu’on a lu en ouvrant, jusqu’à ce qu’un refus signale le nouveau.
  const [read] = useState(version.name);
  const input = useRef<HTMLInputElement>(null);
  function submit(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    if (!next) return;
    if (next === version.name) close();
    else void change('PATCH', { name: next, expectedName: conflict ? version.name : read });
  }
  return <Dialog title={t('Renommer la version')} icon="history" onClose={close} dismissible={!busy} initialFocus={input}>
    <form className="stack-form" onSubmit={submit}>
      <label>{t('Nom de la version')}<input ref={input} value={name} maxLength={120} required disabled={busy} onFocus={event => event.currentTarget.select()}
        onChange={event => setName(event.currentTarget.value)}/></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={close}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={busy || !name.trim()}>{t('Renommer')}</button></div>
    </form>
  </Dialog>;
}

export function DeleteVersionDialog({ removed, ...props }: Props & { removed: () => void }) {
  const { version, close } = props;
  const { busy, error, change } = useVersionChange(props, removed);
  const cancel = useRef<HTMLButtonElement>(null);
  return <Dialog title={t('Supprimer cette version')} icon="trash" onClose={close} dismissible={!busy} initialFocus={cancel}>
    <p className="dialog-subtitle">{t('« {name} » sera supprimée pour de bon. Si elle est partagée, son lien de relecture et sa publication sur un site cesseront de fonctionner.', { name: version.name })}</p>
    <p className="field-hint">{t('Le tableau actuel et les tableaux créés depuis cette version ne changent pas.')}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={busy} onClick={close}>{t('Annuler')}</button>
      <button type="button" className="button button-danger" disabled={busy} onClick={() => void change('DELETE')}>{t('Supprimer la version')}</button></div>
  </Dialog>;
}
