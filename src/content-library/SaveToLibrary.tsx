import { useUnsavedWriting } from '../unsaved-writing';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LibraryBig } from 'lucide-react';
import { Dialog } from '../ui';
import { ApiError } from '../home/workspace-api';
import { drawScene, libraryMessage, renameLibraryItem, saveLibraryItem, withdrawLibraryItem, type LibraryItem } from './library-data';
import { librarySceneLimits, type LibraryScene } from './library-scene';
import './content-library.css';
import { plural, t } from '../i18n/text.ts';

/** Ce que l’on s’apprête à garder, dessiné comme dans la bibliothèque. L’enregistrement relit la sélection : ce dessin n’est qu’un aperçu. */
function Preview({ capture }: { capture: (signal: AbortSignal) => Promise<LibraryScene> }) {
  const read = useRef(capture);
  /** Absent : en cours ; vide : pas de dessin. */
  const [image, setImage] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    let address = '';
    read.current(controller.signal).then(drawScene).then(({ picture }) => {
      if (controller.signal.aborted) return;
      address = picture ? URL.createObjectURL(picture) : '';
      setImage(address);
    }).catch(() => { if (!controller.signal.aborted) setImage(''); });
    return () => {
      controller.abort();
      if (address) URL.revokeObjectURL(address);
    };
  }, []);
  return <span className="library-tile__art library-save__preview" data-loading={image === undefined || undefined}>
    {image ? <img alt={t('Aperçu du contenu')} src={image} draggable={false}/> : image === '' && <><LibraryBig size={26} aria-hidden="true"/><small>{t('Aperçu indisponible')}</small></>}
  </span>;
}

/** Donne un nom au contenu choisi et l’enregistre dans la bibliothèque de la personne connectée. */
export default function SaveToLibrary({ accountId, boardId, suggestion, contents, omitted, covered, capture, saved, close }: {
  accountId: string;
  boardId: string;
  suggestion: string;
  /** Identifie ce qui serait enregistré : l’aperçu se redessine quand cela change. */
  contents: string;
  /** Objets de la sélection qui ne quittent pas leur tableau : vidéos et copies liées. */
  omitted: number;
  /** Le plan de présentation masque une partie de la sélection. */
  covered: boolean;
  /** Relit la sélection au moment d’enregistrer. */
  capture: (signal: AbortSignal) => Promise<LibraryScene>;
  saved: (item: LibraryItem) => void;
  /** `abandoned` : un enregistrement était lancé. */
  close: (abandoned: boolean) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const lifetime = useRef<AbortController>(undefined);
  const attempt = useRef<{ id: string; name: string; scene: LibraryScene }>(undefined);
  /** Ce que le contenu était, et si le plan en masquait une partie, quand il est parti : un nouvel essai le renvoie tel quel. */
  const [sent, setSent] = useState<{ contents: string; covered: boolean }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  const writing = useUnsavedWriting(typed, { brief: true });
  useEffect(() => {
    const controller = lifetime.current = new AbortController();
    return () => controller.abort();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = field.current!.value.trim();
    const { signal } = lifetime.current!;
    if (busy || !name) return;
    setBusy(true);
    setError('');
    try {
      // Sans réponse du serveur, le même envoi repart, puis prend son nouveau nom : le contenu n’entre qu’une fois dans la bibliothèque.
      if (!attempt.current) {
        attempt.current = { id: crypto.randomUUID(), name, scene: await capture(signal) };
        setSent({ contents, covered });
      }
      const content = attempt.current;
      let item = await saveLibraryItem(accountId, content.id, { name: content.name, boardId, scene: content.scene }, signal).catch(failure => {
        // Seul un refus du contenu lui-même assure qu’il n’est pas déjà enregistré : le prochain envoi le relira.
        if (failure instanceof ApiError && [400, 409, 413].includes(failure.status)) {
          attempt.current = undefined;
          setSent(undefined);
        }
        throw failure;
      });
      if (name !== content.name) item = await renameLibraryItem(accountId, content.id, name, signal);
      if (signal.aborted) return;
      writing.done();
      saved(item);
    } catch (failure) {
      if (signal.aborted) return;
      setError(libraryMessage(failure));
      setBusy(false);
    }
  }

  /** Renoncer vaut à tout moment : un envoi resté sans réponse, peut-être déjà enregistré, quitte aussi la bibliothèque. */
  function cancel() {
    const content = attempt.current;
    lifetime.current!.abort();
    close(busy || content !== undefined);
    if (content) withdrawLibraryItem(accountId, content.id).catch(() => undefined);
  }

  // Un clic à côté, pendant l’envoi, jetterait le contenu sans que la personne l’ait voulu.
  return <Dialog writing={writing} title={t('Ajouter à la bibliothèque')} initialFocus={field} onClose={cancel} guarded={busy}>
    <form className="stack-form" onSubmit={save}>
      <Preview key={(sent ?? { contents }).contents} capture={capture}/>
      <label>{t('Nom du contenu')}<input ref={field} name="name" required maxLength={librarySceneLimits.name} defaultValue={suggestion} onChange={event => setTyped(event.currentTarget.value)} placeholder={t('Fiche persona')}
        autoComplete="off" onFocus={event => event.currentTarget.select()}/></label>
      <p className="field-hint">{t('Votre bibliothèque est personnelle : vous y retrouverez ce contenu depuis tous vos tableaux. Commentaires, votes, réactions et personnes chargées d’une carte n’en font pas partie.')}</p>
      <p className="field-hint">{t('{objects} objets et {megabytes} Mo au plus par contenu, 100 contenus et 100 Mo en tout.', { objects: librarySceneLimits.objects, megabytes: librarySceneLimits.bytes / 1024 / 1024 })}</p>
      {omitted > 0 && <p className="field-hint" role="note">{plural(omitted, 'Une vidéo ou une copie liée de la sélection reste sur ce tableau.',
        '{count} vidéos ou copies liées de la sélection restent sur ce tableau.', { count: omitted })}</p>}
      {(sent ?? { covered }).covered && <p className="field-hint" role="note">{t('Le contenu que le plan masque n’est pas enregistré.')}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={cancel}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={busy}>{busy ? t('Enregistrement…') : t('Enregistrer')}</button></div>
    </form>
  </Dialog>;
}
