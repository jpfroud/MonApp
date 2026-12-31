import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Dialog } from '../ui';
import { t } from '../i18n/text.ts';

const MuralStart = lazy(() => import('./MuralStart'));

/**
 * Un PDF lâché sur un tableau ouvert y devient un fichier, comme avant. S’il ressemble à un tableau exporté, la page propose en plus d’en
 * faire un nouveau tableau modifiable. Le tableau ouvert n’est jamais changé par cette proposition.
 */
export default function BoardPdfOffer({ files, accountId, openBoard, done }: { files: readonly File[]; accountId: string; /** Faux si le tableau ouvert retient la personne ; il dit alors pourquoi. */ openBoard: (id: string) => boolean | void; done: () => void }) {
  const [found, setFound] = useState<readonly File[]>();
  /** Figés à l’ouverture : un dépôt de plus ne les ajouterait pas deux fois. */
  const [opened, setOpened] = useState<readonly File[]>();
  const opening = useRef(false);
  useEffect(() => { opening.current = Boolean(opened); }, [opened]);
  const [importing, setImporting] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const { looksLikeBoard } = await import('./read-file');
      const kept: File[] = [];
      for (const file of files) {
        // Un fichier protégé ou abîmé n’empêche pas de proposer les autres.
        try { if (await looksLikeBoard(file, controller.signal)) kept.push(file); } catch { /* Il reste un fichier du tableau. */ }
        if (controller.signal.aborted) return;
      }
      if (kept.length) setFound(kept);
      else if (!opening.current) done();
    })().catch(() => { if (!controller.signal.aborted && !opening.current) done(); });
    return () => controller.abort();
    // Une proposition par dépôt : `done` change à chaque rendu du tableau.
  }, [files]);
  if (opened) return <Dialog title={t('Venir de Mural')} icon="upload" wide dismissible={!importing} onClose={done}>
    <Suspense fallback={<p className="field-hint" role="status">{t('Chargement de l’import…')}</p>}>
      <MuralStart accountId={accountId} files={opened} close={done} setImporting={setImporting} openBoard={id => { if (openBoard(id) === false) done(); }}/>
    </Suspense>
  </Dialog>;
  if (!found) return null;
  return <div className="toast mural-offer"><span role="status">{t('Ce PDF ressemble à un tableau exporté. En faire un nouveau tableau modifiable ?')}</span>
    <button type="button" className="button button-secondary" onClick={() => setOpened(found)}>{t('Voir l’aperçu')}</button>
    <button type="button" className="text-button" onClick={done}>{t('Non merci')}</button></div>;
}
