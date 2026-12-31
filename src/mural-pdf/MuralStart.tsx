import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { renderRichBoardSvg } from '../board-svg';
import { downloadFile } from '../board-files';
import { paint } from '../home/board-previews';
import { ApiError, request } from '../home/workspace-api';
import PersonalMuralImport from '../mural-import/PersonalMuralImport';
import { expand, readBoardFile, type PreparedFile } from './read-file';
import { pastedFile } from './pasted';
import { useFileDrop } from './use-file-drop';
import { sceneLimits, sceneProblem } from './scene.ts';
import { BoardDrawing, DropDrawing, ExportDrawing } from './StepDrawings';
import { locale, plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';
import './mural-start.css';

type Item = { id: string; fileName: string; file?: File; name: string; state: 'waiting' | 'reading' | 'ready' | 'refused' | 'creating' | 'created'; step?: string; error?: string;
  prepared?: PreparedFile; preview?: string; /** Hauteur de l’aperçu pour sa largeur. */ shape?: number; boardId?: string; /** Déjà envoyé : le même envoi retrouvera son tableau. */ sent?: boolean };
const filesAtOnce = 10;
const number = (value: number) => value.toLocaleString(locale);

/** « Venir de Mural » : déposer un export, le voir, créer son tableau. Tout se lit ici, dans le navigateur ; Canevif ne parle jamais à Mural. */
export default function MuralStart({ accountId, files, close, setImporting, openBoard, importPdf, imported }: {
  accountId: string; /** Fichiers lâchés sur la page avant l’ouverture. */ files?: readonly File[]; close: () => void; setImporting: (busy: boolean) => void;
  openBoard: (id: string) => void; /** Reprendre un PDF en images ; absent dans un tableau ouvert, qui l’a déjà fait. */ importPdf?: () => void; imported?: () => void;
}) {
  const [items, setItems] = useState<readonly Item[]>([]);
  const [notice, setNotice] = useState('');
  const [folder, setFolder] = useState(false);
  const queue = useRef<readonly Item[]>([]);
  const life = useRef<AbortController>(null);
  const reading = useRef<{ id: string; controller: AbortController }>(null);
  const posting = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const hint = useId();

  const change = useCallback((next: (items: readonly Item[]) => readonly Item[]) => { queue.current = next(queue.current); setItems(queue.current); }, []);
  const patch = useCallback((id: string, fields: Partial<Item>) => change(list => list.map(item => item.id === id ? { ...item, ...fields } : item)), [change]);

  /** Un fichier à la fois : deux grands PDF ensemble rempliraient la mémoire. */
  const readNext = useCallback(async () => {
    const next = !reading.current && queue.current.find(({ state }) => state === 'waiting');
    if (!next || !next.file || !life.current) return;
    const controller = new AbortController(), signal = AbortSignal.any([controller.signal, life.current.signal]);
    reading.current = { id: next.id, controller };
    patch(next.id, { state: 'reading' });
    try {
      const { files: inside, left } = await expand(next.file, signal);
      signal.throwIfAborted();
      if (inside.length !== 1 || inside[0] !== next.file) {
        if (left) setNotice(plural(left, '{count} fichier de l’archive n’est pas repris : dix à la fois, 100 Mio en tout. Déposez-le à part.', '{count} fichiers de l’archive ne sont pas repris : dix à la fois, 100 Mio en tout. Déposez-les à part.', { count: number(left) }));
        // Chaque fichier d’une archive prend sa propre place dans la liste.
        change(list => list.flatMap(item => item.id === next.id ? inside.map(file => ({ id: crypto.randomUUID(), fileName: file.name, file, name: '', state: 'waiting' as const })) : [item]));
        return;
      }
      const prepared = await readBoardFile(next.file, signal, ({ page, pages, pictures }) => {
        if (signal.aborted) return;
        patch(next.id, { step: pictures?.total ? t('Page {page} sur {pages}, image {done} sur {total}', { page, pages, done: pictures.done + 1, total: pictures.total }) : t('Page {page} sur {pages}', { page, pages }) });
      });
      signal.throwIfAborted();
      const problem = sceneProblem(prepared.objects, prepared.textFormats);
      if (problem) throw Object.assign(new Error(problem === 'objects'
        ? t('Ce tableau compte plus de {max} objets. Dans Mural, choisissez « Selection » pour l’exporter en plusieurs morceaux.', { max: number(sceneLimits.objects) })
        : t('Ce tableau est trop lourd. Dans Mural, choisissez « Selection » pour l’exporter en plusieurs morceaux.')), { prepared });
      let preview = '', shape = 0.625;
      try {
        const drawing = await renderRichBoardSvg(prepared.objects, {}, new Map(prepared.textFormats.map(({ objectId, format }) => [objectId, format]))), sides = /\bwidth="([\d.]+)"[^>]*?\bheight="([\d.]+)"/u.exec(await drawing.slice(0, 1000).text());
        // À la forme du dessin, marges comprises : un tableau très large prend toute la place.
        if (sides) shape = Math.min(1, Math.max(0.12, Number(sides[2]) / Math.max(1, Number(sides[1])))) || shape;
        const drawn = await paint(drawing, { width: 2400, height: Math.round(2400 * shape), margin: 30, enlarge: 8 });
        if (drawn) preview = URL.createObjectURL(drawn);
      } catch { /* Sans aperçu, le compte dit encore ce qui sera créé. */ }
      if (signal.aborted) { URL.revokeObjectURL(preview); return; }
      patch(next.id, { state: 'ready', prepared, preview, shape, name: next.name || prepared.name, file: undefined, step: undefined });
    } catch (error) {
      if (!signal.aborted) patch(next.id, { state: 'refused', file: undefined, step: undefined, error: error instanceof Error && error.name === 'Error' ? error.message : t('Ce fichier n’a pas pu être lu.'),
        ...(error instanceof Error && 'prepared' in error && { prepared: error.prepared as PreparedFile }) });
    } finally {
      if (reading.current?.controller === controller) reading.current = null;
      if (!life.current?.signal.aborted) void readNext();
    }
  }, [patch]);

  const add = useCallback((chosen: readonly File[]) => {
    if (posting.current) return;
    const active = queue.current.filter(({ state }) => state !== 'created').length, room = Math.max(0, filesAtOnce - active);
    setNotice(chosen.length > room ? t('{max} fichiers au plus à la fois : {left} n’ont pas été ajoutés.', { max: filesAtOnce, left: chosen.length - room }) : '');
    change(list => [...list, ...chosen.slice(0, room).map(file => ({ id: crypto.randomUUID(), fileName: file.name, file, name: '', state: 'waiting' as const }))]);
    void readNext();
  }, [change, readNext]);

  // Avant toute peinture : un fichier choisi dans l’instant qui suit l’ouverture trouve une fenêtre prête à le lire.
  useLayoutEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    void readNext();
    return () => {
      controller.abort();
      reading.current = null;
      for (const { preview } of queue.current) if (preview) URL.revokeObjectURL(preview);
      queue.current = [];
    };
  }, [readNext]);
  const received = useRef<readonly File[]>(undefined);
  useEffect(() => {
    if (!files?.length || received.current === files) return;
    received.current = files;
    add(files);
    return () => { received.current = undefined; };
  }, [files, add]);

  useEffect(() => {
    if (folder) return;
    const paste = (event: ClipboardEvent) => {
      if (!event.clipboardData || event.target instanceof Element && event.target.closest('input:not([type="file"]), textarea')) return;
      const attached = Array.from(event.clipboardData.files).filter(({ type, name }) => /pdf|csv|zip/iu.test(`${type} ${name}`));
      const file = attached.length ? undefined : pastedFile(event.clipboardData, t('Collé depuis Mural'));
      // Rien de ce qui se colle ici ne doit atteindre le tableau ouvert derrière.
      event.preventDefault();
      event.stopPropagation();
      if (file === null) { setNotice(t('Ce texte est trop long pour être collé. Déposez plutôt le fichier PDF.')); return; }
      if (!attached.length && !file) { setNotice(t('Le presse-papiers ne contient aucun texte à reprendre. Le fichier PDF donne un meilleur résultat.')); return; }
      add(file ? [file] : attached);
    };
    document.addEventListener('paste', paste, true);
    return () => document.removeEventListener('paste', paste, true);
  }, [add, folder]);

  function remove(id: string) {
    if (reading.current?.id === id) reading.current.controller.abort();
    const preview = queue.current.find(item => item.id === id)?.preview;
    if (preview) URL.revokeObjectURL(preview);
    change(list => list.filter(item => item.id !== id));
    input.current?.focus({ preventScroll: true });
  }

  async function create() {
    const ready = queue.current.filter(({ state }) => state === 'ready');
    if (posting.current || !ready.length || !life.current) return;
    posting.current = true;
    setImporting(true);
    setNotice('');
    try {
      for (const { id, name, prepared } of ready) {
        if (!prepared || life.current.signal.aborted) break;
        patch(id, { state: 'creating', error: undefined });
        try {
          // Un second essai après une coupure envoie la même chose, nom compris : le serveur retrouve le tableau déjà créé.
          const { board } = await request<{ board: { id: string } }>('/api/boards/import', life.current.signal, 'POST', { format: 'canevif-board', version: 2, name: name.trim() || prepared.name,
            scene: { objects: prepared.objects, textFormats: prepared.textFormats }, importId: `mural-pdf-${id}` }, { 'X-Canevif-Account': accountId, 'X-Canevif-Native-Archive-Shape-Labels': '1' }, 90_000);
          patch(id, { state: 'created', boardId: board.id });
          imported?.();
        } catch (error) {
          patch(id, { state: 'ready', error: error instanceof ApiError ? error.message : t('La réponse du serveur est indisponible.'),
            sent: !(error instanceof ApiError && error.status < 500) });
        }
      }
    } finally {
      posting.current = false;
      setImporting(false);
    }
  }

  const over = useFileDrop(!folder, files => add(files), true);
  const busy = items.some(({ state }) => state === 'creating'), ready = items.filter(({ state }) => state === 'ready'), created = items.filter(({ state }) => state === 'created');
  const working = items.some(({ state }) => state === 'waiting' || state === 'reading');
  if (folder) return <PersonalMuralImport accountId={accountId} close={close} setImporting={setImporting} openBoard={openBoard} importPdf={() => setFolder(false)} imported={() => imported?.()}/>;
  return <div className="mural-start">
    {!items.length && <>
      <ol className="mural-steps">
        <li><ExportDrawing/><strong>{t('Dans Mural, exportez')}</strong>
          <span>{rich('Ouvrez le tableau. Cliquez sur la flèche à droite de son titre, puis <name>Download mural</name>. Choisissez <name>PDF file</name>, puis <name>Download</name>.', { name: text => <b lang="en">{text}</b> })}</span></li>
        <li><DropDrawing/><strong>{t('Déposez le fichier ici')}</strong><span>{t('Il est dans vos téléchargements. Plusieurs fichiers font plusieurs tableaux.')}</span></li>
        <li><BoardDrawing/><strong>{t('Créez votre tableau')}</strong><span>{t('Post-it, textes, formes et flèches redeviennent modifiables. Vous seul le voyez, tant que vous ne le partagez pas.')}</span></li>
      </ol>
    </>}
    {items.length > 0 && <ul className="mural-files" aria-label={t('Fichiers')}>{items.map(item => <FileCard key={item.id} item={item} busy={busy} rename={name => patch(item.id, { name })} remove={() => remove(item.id)} open={openBoard}/>)}</ul>}
    <label className="mural-drop" data-more={items.length > 0 || undefined} data-over={over || undefined}>
      <span><b>{items.length ? t('Ajouter un fichier') : t('Choisir un fichier exporté de Mural')}</b>{' '}<span>{t('ou le déposer ici')}</span></span>
      <input ref={input} type="file" multiple autoFocus accept=".pdf,.csv,.zip,application/pdf,text/csv,application/zip" aria-describedby={hint} disabled={busy}
        onChange={event => { const chosen = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ''; if (chosen.length) add(chosen); }}/>
    </label>
    <p className="field-hint" id={hint}>{t('Le fichier est lu sur votre appareil. Canevif ne se connecte jamais à Mural. Un PDF garde tout ce que le tableau montre, même sous un autre objet : relisez avant de partager.')}</p>
    {notice && <p className="field-hint" role="status">{notice}</p>}
    {!items.length && <details className="mural-more"><summary>{t('Autres façons de faire')}</summary><ul>
      <li>{t('Impossible d’exporter ? Dans Mural, seuls les membres du tableau le peuvent : demandez le fichier à l’un d’eux.')}</li>
      <li>{t('Très grand tableau : dans la fenêtre d’export de Mural, « Selection » en exporte une partie à la fois.')}</li>
      <li>{t('Copier dans Mural, puis coller ici (Ctrl+V ou ⌘V) reprend les textes en post-it, sans leur place ni leur couleur.')}</li>
      <li>{t('L’export « CSV spreadsheet » de Mural reprend aussi les post-it seuls.')}</li>
      {importPdf && <li>{rich('Votre PDF ne vient pas de Mural ? <link>L’importer en images</link>.', { link: text => <button type="button" className="text-button" onClick={importPdf}>{text}</button> })}</li>}
      <li>{rich('Votre organisation vous a remis un dossier d’extraction ? <link>Importer ce dossier</link>.', { link: text => <button type="button" className="text-button" onClick={() => setFolder(true)}>{text}</button> })}</li>
    </ul></details>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={busy} onClick={close}>{created.length && !ready.length ? t('Fermer') : t('Annuler')}</button>
      {(ready.length > 0 || working || busy) && <button type="button" className="button button-primary" disabled={!ready.length || working || busy} onClick={() => void create()}>{busy ? t('Création…')
        : ready.length > 1 ? t('Créer mes {count} tableaux', { count: ready.length }) : t('Créer mon tableau')}</button>}
      {created.length === 1 && !ready.length && !working && <button type="button" className="button button-primary" autoFocus onClick={() => openBoard(created[0].boardId!)}>{t('Ouvrir mon tableau')}</button>}
    </div>
  </div>;
}

function FileCard({ item, busy, rename, remove, open }: { item: Item; busy: boolean; rename: (name: string) => void; remove: () => void; open: (id: string) => void }) {
  const [large, setLarge] = useState(false);
  const { state, prepared, preview, shape = 0.625, boardId, fileName, name, step, error, sent } = item;
  return <li data-state={state} data-wide={shape < 0.45 || large || undefined}>
    {preview && <div className="mural-preview"><button type="button" aria-label={large ? t('Réduire l’aperçu de {name}', { name: name || fileName }) : t('Agrandir l’aperçu de {name}', { name: name || fileName })} title={large ? t('Réduire l’aperçu') : t('Agrandir l’aperçu')}
      data-large={large || undefined} onClick={() => setLarge(value => !value)}><img src={preview} alt="" width={2400} height={Math.round(2400 * shape)}/></button></div>}
    <div className="mural-file">
      {state === 'ready' || state === 'creating' ? <label>{t('Nom du tableau')}<input maxLength={120} value={name} disabled={busy || sent} onChange={event => rename(event.currentTarget.value)}/></label>
        : <strong><bdi>{state === 'created' ? name : fileName}</bdi></strong>}
      {(state === 'waiting' || state === 'reading') && <p><span role="status">{state === 'waiting' ? t('En attente…') : t('Lecture du fichier…')}</span>{step && <span aria-hidden="true"> {step}</span>}</p>}
      {state === 'created' && <p role="status" className="mural-done">{t('Tableau créé. Vous seul le voyez.')}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {prepared && state !== 'refused' && <Summary prepared={prepared}/>}
      {prepared?.diagnostic && <Diagnostic prepared={prepared}/>}
      <div className="mural-file-actions">
        {state === 'created' ? <button type="button" className="text-button" onClick={() => open(boardId!)} aria-label={t('Ouvrir {title}', { title: name })}>{t('Ouvrir')}</button>
          : <button type="button" className="text-button" disabled={busy} onClick={remove} aria-label={t('Retirer {name}', { name: fileName })}>{state === 'reading' || state === 'waiting' ? t('Arrêter') : t('Retirer')}</button>}
      </div>
    </div>
  </li>;
}

/** Ce qui reste modifiable, ce qui change, ce qui manque : les trois questions de qui quitte un outil. */
function Summary({ prepared: { counts, flat, omitted, missingPictures, kind, pages } }: { prepared: PreparedFile }) {
  const editable = [
    [counts.sticky, t('{count} post-it', { count: number(counts.sticky) })], [counts.text, plural(counts.text, '{count} texte', '{count} textes', { count: number(counts.text) })],
    [counts.shape, plural(counts.shape, '{count} forme', '{count} formes', { count: number(counts.shape) })], [counts.line, plural(counts.line, '{count} trait ou flèche', '{count} traits ou flèches', { count: number(counts.line) })],
    [counts.area, plural(counts.area, '{count} zone', '{count} zones', { count: number(counts.area) })],
  ].filter(([count]) => count).map(([, text]) => text);
  const changed = [
    counts.picture > 0 && plural(counts.picture, '{count} image reprise à sa place.', '{count} images reprises à leur place.', { count: number(counts.picture) }),
    counts.frozen > 0 && plural(counts.frozen, '{count} dessin non reconnu, gardé en image à sa place.', '{count} dessins non reconnus, gardés en images à leur place.', { count: number(counts.frozen) }),
    counts.simplified > 0 && plural(counts.simplified, '{count} objet simplifié : tracé d’une flèche, tirets, tailles de texte ou transparence.', '{count} objets simplifiés : tracé d’une flèche, tirets, tailles de texte ou transparence.', { count: number(counts.simplified) }),
    pages > 1 && t('{count} pages, réunies côte à côte.', { count: number(pages) }),
    counts.smaller > 0 && plural(counts.smaller, '{count} texte écrit plus petit, pour se voir en entier dans sa forme.', '{count} textes écrits plus petit, pour se voir en entier dans leur forme.', { count: number(counts.smaller) }),
    counts.faint > 0 && plural(counts.faint, '{count} texte de la couleur de son fond : relisez-le avant de partager.', '{count} textes de la couleur de leur fond : relisez-les avant de partager.', { count: number(counts.faint) }),
    kind === 'pdf' && !flat && t('La police change. Les post-it prennent l’ombre de Canevif, les autres objets perdent la leur.'),
  ].filter(value => value !== false);
  const missing = [
    counts.cutText > 0 && plural(counts.cutText, '{count} texte trop long est coupé.', '{count} textes trop longs sont coupés.', { count: number(counts.cutText) }),
    counts.illegible > 0 && plural(counts.illegible, '{count} texte a perdu un signe que le PDF ne sait pas nommer.', '{count} textes ont perdu un signe que le PDF ne sait pas nommer.', { count: number(counts.illegible) }),
    counts.notes > 0 && plural(counts.notes, '{count} note ajoutée au PDF n’est pas reprise.', '{count} notes ajoutées au PDF ne sont pas reprises.', { count: number(counts.notes) }),
    missingPictures > 0 && plural(missingPictures, '{count} image trop lourde : un cadre marque sa place.', '{count} images trop lourdes : un cadre marque leur place.', { count: number(missingPictures) }),
    omitted > 0 && (kind === 'pdf' ? plural(omitted, '{count} page au-delà de la limite n’est pas reprise.', '{count} pages au-delà de la limite ne sont pas reprises.', { count: number(omitted) })
      : plural(omitted, '{count} post-it au-delà de la limite n’est pas repris.', '{count} post-it au-delà de la limite ne sont pas repris.', { count: number(omitted) })),
    counts.unseen > 0 && plural(counts.unseen, '{count} texte invisible dans le PDF n’est pas repris.', '{count} textes invisibles dans le PDF ne sont pas repris.', { count: number(counts.unseen) }),
    kind === 'csv' ? t('Un CSV ne contient que les textes des post-it. Pour tout reprendre, exportez en « PDF file ».') : t('Commentaires, votes, étiquettes et auteurs ne sont pas dans un PDF en tant que tels.'),
  ].filter(value => value !== false);
  return <dl className="mural-summary">
    <dt>{t('Modifiable')}</dt><dd>{flat ? t('Rien : ce PDF ne contient que des images. Dans Mural, exportez avec le format « PDF file », sans passer par l’impression.') : new Intl.ListFormat(locale).format(editable as string[])}</dd>
    {changed.length > 0 && <><dt>{t('Simplifié')}</dt><dd>{changed.map(text => <span key={text as string}>{text}</span>)}</dd></>}
    <dt>{t('Manquant')}</dt><dd>{missing.map(text => <span key={text as string}>{text}</span>)}</dd>
  </dl>;
}

function Diagnostic({ prepared: { diagnostic } }: { prepared: PreparedFile }) {
  const text = JSON.stringify(diagnostic, null, 1);
  return <details className="mural-more"><summary>{t('Le résultat ne ressemble pas à l’original ?')}</summary>
    <p>{t('Ce diagnostic décrit la structure du fichier par des nombres : ni texte, ni image, ni nom. Rien n’est envoyé : relisez-le, puis joignez-le vous-même à votre signalement.')}</p>
    <pre tabIndex={0} aria-label={t('Diagnostic')}>{text}</pre>
    <button type="button" className="text-button" onClick={() => downloadFile(new Blob([text], { type: 'application/json' }), t('diagnostic-canevif.json'))}>{t('Enregistrer le diagnostic')}</button>
  </details>;
}
