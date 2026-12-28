import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { attachmentFormat, tidyAttachmentName } from '../../server/attachment-kinds.mjs';
import { attachmentRequest, AttachmentError } from '../board-attachment-request';
import type { BoardObject, Point } from '../model';
import { attachmentRefusal, byteSize, hasPicture, knowFiles, knownFile, knowPicture, knowSentFile, knowTiles, sideBySide, tileSize, type BoardFile } from './file-tiles';
import { serverText, t } from '../i18n/text.ts';

type Aimed = boolean | 'mouse';

/** Un fichier en route vers le tableau, montré à la place où sa tuile viendra. */
export type FileUpload = {
  id: string; file: File; name: string; aimed: Aimed; x: number; y: number; w: number; h: number;
  state: 'waiting' | 'sending' | 'failed' | 'refused'; progress: number; message?: string;
};
type Quota = { maxFiles: number; maxBytes: number; maxFileBytes: number };
const defaultQuota: Quota = { maxFiles: 50, maxBytes: 40 * 1024 ** 2, maxFileBytes: 8 * 1024 ** 2 };
/** Au-delà, un dossier entier a été lâché par erreur. */
export const filesAtOnce = 20;

const pause = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  const timer = window.setTimeout(done, ms);
  function done() { window.clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); }
  signal.addEventListener('abort', done);
});

/** `fetch` ne dit pas où en est un envoi. */
function sendFile(path: string, name: string, file: File, headers: Record<string, string>, signal: AbortSignal, progress: (share: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open('PUT', path);
    for (const [key, value] of Object.entries({ ...headers, 'Content-Type': 'application/octet-stream', 'X-Canevif-File-Name': encodeURIComponent(name) })) request.setRequestHeader(key, value);
    request.timeout = 150_000; // Le serveur laisse 143 s au plus à 8 Mio (server/steady-transfers.mjs) : c’est lui qui juge.
    request.responseType = 'json';
    request.upload.onprogress = event => { if (event.lengthComputable) progress(event.loaded / event.total); };
    const lost = () => reject(new AttachmentError(0, undefined, t('La connexion a été coupée pendant l’envoi.')));
    request.onerror = lost;
    request.ontimeout = lost;
    request.onabort = () => reject(signal.reason);
    request.onloadend = () => signal.removeEventListener('abort', abort);
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) { resolve(); return; }
      const body = request.response as { code?: string; message?: string } | null;
      reject(new AttachmentError(request.status, body?.code, request.status < 500 && serverText(body) || t('Le serveur n’a pas pu enregistrer ce fichier.')));
    };
    if (signal.aborted) { reject(signal.reason); return; }
    signal.addEventListener('abort', abort);
    request.send(file);
  });
}

function decoded(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image).finally(() => URL.revokeObjectURL(url));
}

/** Vrai tant que l’envoi peut réussir plus tard, sans rien changer au fichier. */
const passing = ({ status }: AttachmentError) => status === 0 || status === 401 || status === 408 || status === 429 || status >= 500;

/**
 * Les fichiers du tableau tels que la page les montre : liste, premières pages des PDF, et envois en cours.
 * Le serveur garde une première page que le navigateur d’un éditeur a dessinée ; il n’ouvre jamais le document.
 */
export function useBoardFiles(options: {
  boardId: string; accountId: string;
  objects: readonly BoardObject[];
  /** Change quand un fichier arrive, part ou reçoit sa vignette. */
  revision: number;
  connected: boolean;
  canRead: boolean;
  /** Portée d’écriture, ou rien quand ce tableau ne peut pas recevoir de fichier pour l’instant. */
  scope: () => string | null;
  /** Pose une tuile ; « false » si le tableau refuse d’être modifié. */
  /** `aimed` : la personne a choisi cette place ; `mouse`, sous sa souris, sans cacher ce qui s’y trouve. */
  create: (tile: BoardObject, aimed: Aimed) => boolean;
}) {
  const { boardId, accountId, objects, revision, connected, canRead } = options;
  const host = useRef(options);
  useLayoutEffect(() => { host.current = options; });
  const base = `/api/boards/${encodeURIComponent(boardId)}`;
  const [version, setVersion] = useState(0);
  const [uploads, setUploads] = useState<readonly FileUpload[]>([]);
  const queue = useRef<readonly FileUpload[]>([]);
  const quota = useRef(defaultQuota);
  const life = useRef<AbortController>(undefined);
  const sending = useRef<{ id: string; controller: AbortController }>(undefined);

  const change = useCallback((next: (uploads: readonly FileUpload[]) => readonly FileUpload[]) => {
    queue.current = next(queue.current);
    setUploads(queue.current);
  }, []);
  const patch = useCallback((id: string, fields: Partial<FileUpload>) => change(list => list.map(item => item.id === id ? { ...item, ...fields } : item)), [change]);

  useLayoutEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    return () => {
      controller.abort();
      queue.current = [];
      knowFiles(undefined);
    };
  }, [boardId, accountId]);

  const account = useCallback((): Record<string, string> => ({ 'X-Canevif-Account': accountId }), [accountId]);

  /** Dessine la première page d’un PDF et la confie au tableau. */
  const drawFirstPage = useCallback(async (file: Pick<BoardFile, 'id' | 'version'>, bytes: Blob, signal: AbortSignal) => {
    const { openPdfImport } = await import('../pdf-import');
    const pdf = await openPdfImport(new File([bytes], 'document.pdf', { type: 'application/pdf' }), signal);
    try {
      const drawing = atob((await pdf.thumbnail(signal)).split(',')[1]);
      const picture = new Blob([Uint8Array.from(drawing, sign => sign.charCodeAt(0))], { type: 'image/jpeg' });
      signal.throwIfAborted();
      knowPicture(file.id, await decoded(picture));
      setVersion(value => value + 1);
      const scope = host.current.scope();
      if (scope) await attachmentRequest(`${base}/attachment-previews/${file.id}`, { method: 'PUT', body: picture, signal,
        headers: { ...account(), 'Content-Type': 'application/octet-stream', 'X-Canevif-Draft-Scope': scope, 'If-Match': `"${file.version}"` } }, t('La vignette n’a pas pu être gardée.'));
    } finally { void pdf.close().catch(() => {}); }
  }, [account, base]);

  useLayoutEffect(() => { if (canRead) knowTiles(objects); }, [canRead, objects]);
  const shown = objects.filter(object => object.type === 'video' && object.attachmentId).map(object => object.attachmentId as string);
  const wanted = [...new Set(shown)].sort().join(' ');

  useEffect(() => {
    if (!wanted || !connected || !canRead) {
      if (!canRead) { knowFiles(undefined); setVersion(value => value + 1); }
      return;
    }
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, life.current?.signal ?? controller.signal]);
    async function read() {
      // Plusieurs changements de suite, une seule lecture.
      await pause(250, signal);
      if (signal.aborted) return;
      const response = await attachmentRequest(`${base}/attachments`, { signal, headers: account() }, t('La liste des fichiers est indisponible.'));
      const list = await response.json() as { files: BoardFile[]; quota: Quota };
      signal.throwIfAborted();
      quota.current = list.quota;
      knowFiles(list.files, wanted.split(' '));
      setVersion(value => value + 1);
      const onBoard = new Set(wanted.split(' '));
      const pdfs = list.files.filter(file => onBoard.has(file.id) && file.mediaType === 'application/pdf' && !file.blocked && !hasPicture(file.id));
      for (const file of pdfs.filter(({ preview }) => preview)) {
        const picture = await attachmentRequest(`${base}/attachment-previews/${file.id}`, { signal, headers: account() }, t('La vignette est indisponible.'))
          .then(answer => answer.blob()).then(decoded).catch(() => undefined);
        signal.throwIfAborted();
        if (picture) { knowPicture(file.id, picture); setVersion(value => value + 1); }
      }
    }
    async function persist() {
      for (let wait = 2000; !signal.aborted; wait = Math.min(wait * 2, 60_000)) {
        try { await read(); return; }
        catch (failure) {
          if (failure instanceof AttachmentError && failure.status >= 400 && failure.status < 500 && failure.status !== 429) return;
          await pause(wait, signal);
        }
      }
    }
    void persist();
    return () => controller.abort();
  }, [account, base, canRead, connected, revision, wanted]);

  const advance = useCallback(async () => {
    const signal = life.current?.signal;
    if (sending.current || !signal || signal.aborted) return;
    const next = queue.current.find(({ state }) => state === 'waiting');
    if (!next) return;
    const controller = new AbortController();
    sending.current = { id: next.id, controller };
    const sent = AbortSignal.any([signal, controller.signal]);
    const { id, file, name, aimed, x, y, w, h } = next;
    patch(id, { state: 'sending', progress: 0, message: undefined });
    try {
      for (let attempt = 0; ; attempt += 1) {
        const scope = host.current.scope();
        if (!scope) throw new AttachmentError(0, undefined, t('Le tableau n’est pas modifiable pour l’instant.'));
        try {
          await sendFile(`${base}/attachments/${id}`, name, file, { ...account(), 'X-Canevif-Draft-Scope': scope }, sent, progress => patch(id, { progress }));
          break;
        } catch (failure) {
          // Un autre onglet du même compte envoie déjà un fichier.
          if (!(failure instanceof AttachmentError) || failure.status !== 429 || attempt >= 4) throw failure;
          await pause(1500, sent);
          sent.throwIfAborted();
        }
      }
      const format = attachmentFormat(name);
      if (format) knowSentFile({ id, name, byteLength: file.size, mediaType: format.mediaType, version: 1 });
      if (!host.current.create({ id: crypto.randomUUID(), type: 'video', attachmentId: id, text: name, x, y, w, h }, aimed)) {
        throw new AttachmentError(0, undefined, t('Le fichier est envoyé, mais le tableau n’est pas modifiable pour l’instant.'));
      }
      change(list => list.filter(item => item.id !== id));
      if (format?.kind === 'pdf') {
        void drawFirstPage({ id, version: 1 }, file, signal).catch(() => {});
      }
    } catch (failure) {
      if (sent.aborted) return;
      const error = failure instanceof AttachmentError ? failure : new AttachmentError(0, undefined, t('L’envoi n’a pas abouti.'));
      const { maxFiles, maxBytes } = quota.current;
      patch(id, error.code === 'attachment_quota'
        ? { state: 'refused', message: t('Ce tableau garde {maxFiles} fichiers et {byteSize} au plus. Retirez-en dans « Fichiers du tableau ».', { maxFiles, byteSize: byteSize(maxBytes) }) }
        : { state: passing(error) ? 'failed' : 'refused', message: error.message });
    } finally {
      if (sending.current?.id === id) sending.current = undefined;
      void advanceNext.current();
    }
  }, [account, base, change, drawFirstPage, patch]);
  const advanceNext = useRef(advance);
  advanceNext.current = advance;

  /** Reçoit des fichiers à cet endroit ; chaque refus se lit sur place, avec le nom et la raison. */
  const add = useCallback((files: readonly File[], point: Point, aimed: Aimed = true) => {
    const batch = files.slice(0, filesAtOnce);
    const named = batch.map(file => ({ file, name: tidyAttachmentName(file.name) }));
    const places = sideBySide(named.map(({ name }) => tileSize(attachmentFormat(name)?.kind ?? 'text')), point);
    const { maxFileBytes } = quota.current;
    change(list => [...list, ...named.map(({ file, name }, index): FileUpload => {
      const message = attachmentRefusal(name) ?? (!file.size ? t('Ce fichier est vide.')
        : file.size > maxFileBytes ? t('Ce fichier dépasse la limite de {byteSize} par fichier.', { byteSize: byteSize(maxFileBytes) }) : undefined);
      return { id: crypto.randomUUID(), file, name, aimed, ...places[index], state: message ? 'refused' : 'waiting', progress: 0, message };
    })]);
    void advanceNext.current();
    return files.length - batch.length;
  }, [change]);

  const retry = useCallback((id: string) => {
    patch(id, { state: 'waiting', message: undefined });
    void advanceNext.current();
  }, [patch]);

  const dismiss = useCallback((id: string) => {
    if (sending.current?.id === id) {
      sending.current.controller.abort();
      sending.current = undefined;
    }
    change(list => list.filter(item => item.id !== id));
    void advanceNext.current();
  }, [change]);

  /** Le fichier entier, vérifié contre la liste. */
  const read = useCallback(async (id: string, signal: AbortSignal) => {
    const load = () => attachmentRequest(`${base}/attachments/${encodeURIComponent(id)}`, { signal, headers: account() }, t('Le fichier est indisponible.'));
    let response: Response | undefined;
    // « Ouvrez tous le document » : le serveur sert quelques fichiers à la fois, les autres attendent leur tour.
    for (let attempt = 0; !response; attempt += 1) {
      try { response = await load(); }
      catch (failure) {
        if (!(failure instanceof AttachmentError) || failure.status !== 429 || attempt >= 20) throw failure;
        await pause(1200 + Math.random() * 1200, signal);
        signal.throwIfAborted();
      }
    }
    const bytes = await response.blob();
    const file = knownFile(id);
    // Un PDF n’est lu que par qui l’ajoute ou l’ouvre : jamais de travail de fond sur un document non fiable.
    if (file?.mediaType === 'application/pdf' && !file.preview && (!hasPicture(id) || host.current.scope()) && life.current) {
      void drawFirstPage(file, bytes, life.current.signal).catch(() => {});
    }
    return bytes;
  }, [account, base, drawFirstPage]);

  return { version, uploads, add, retry, dismiss, read, find: knownFile };
}
