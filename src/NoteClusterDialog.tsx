import { useId, useLayoutEffect, useRef, useState } from 'react';
import { maximumClusterNotes } from '../server/note-cluster-layout.mjs';
import type { BoardObject } from './model';
import type { AreaMember } from './frame-layout';
import './note-cluster-dialog.css';
import { locale, plural, t } from './i18n/text.ts';

type Frame = Pick<BoardObject, 'id' | 'type' | 'x' | 'y' | 'w' | 'h' | 'text'>;
export type NoteClusterInput = { title: string; requestId: string; parentArea?: true; addToOutline?: true };
export type NoteClusterPreview = { frame: Frame; noteCount: number; token: string; members?: AreaMember[]; addToOutline?: true; nestedStepCount?: number };
type ColorTitle = { color: string; title: string };
export type NoteColorClusterInput = { requestId: string; titles: ColorTitle[] | null };
type ColorClusterGroup = { color: string; frame: Frame; noteCount: number };
type Placement = Pick<BoardObject, 'id' | 'x' | 'y' | 'w' | 'h'> & { parentId: string };
type OriginalPlacement = Placement & { before: { x: number; y: number; parentId: string | null } };
type ColorClusterNote = OriginalPlacement & { color: string };
export type NoteColorClusterPreview = { token: string; groups: ColorClusterGroup[]; notes: ColorClusterNote[] };
export type NoteTagClusterInput = { requestId: string };
type TagClusterGroup = { tag: string | null; frame: Frame; originalCount: number; copyCount: number };
type TagClusterCopy = Placement & { sourceId: string };
export type NoteTagClusterPreview = { token: string; groups: TagClusterGroup[]; notes: OriginalPlacement[]; copies: TagClusterCopy[] };
export type NoteAuthorClusterInput = { requestId: string; publishNames: boolean };
type PartitionGroup = { noteCount: number; frame: Frame };
type PartitionPreview<Group extends PartitionGroup> = { token: string; groups: Group[]; notes: OriginalPlacement[]; copies: [] };
type AuthorClusterGroup = PartitionGroup & { kind: 'active' | 'anonymous' | 'unknown'; displayName?: string };
export type NoteAuthorClusterPreview = PartitionPreview<AuthorClusterGroup>;
export type NoteKeywordClusterInput = { requestId: string };
export type NoteKeywordClusterPreview = PartitionPreview<PartitionGroup & { keyword: string | null }>;
type ApplyInput<T> = T & { previewToken: string };
type Props = {
  noteCount: number;
  initialMode?: ClusterMode;
  parentArea?: boolean;
  addToOutline?: boolean;
  includesFrames?: boolean;
  canEdit: boolean;
  onPreview: (input: NoteClusterInput, signal: AbortSignal) => Promise<NoteClusterPreview>;
  onApply: (input: ApplyInput<NoteClusterInput>) => Promise<void>;
  onColorPreview: (input: NoteColorClusterInput, signal: AbortSignal) => Promise<NoteColorClusterPreview>;
  onColorApply: (input: ApplyInput<NoteColorClusterInput>) => Promise<void>;
  onTagPreview: (input: NoteTagClusterInput, signal: AbortSignal) => Promise<NoteTagClusterPreview>;
  onTagApply: (input: ApplyInput<NoteTagClusterInput>) => Promise<void>;
  onAuthorPreview: (input: NoteAuthorClusterInput, signal: AbortSignal) => Promise<NoteAuthorClusterPreview>;
  onAuthorApply: (input: ApplyInput<NoteAuthorClusterInput>) => Promise<void>;
  onKeywordPreview: (input: NoteKeywordClusterInput, signal: AbortSignal) => Promise<NoteKeywordClusterPreview>;
  onKeywordApply: (input: ApplyInput<NoteKeywordClusterInput>) => Promise<void>;
  onClose: () => void;
};
type Prepared = { mode: 'manual'; input: ApplyInput<NoteClusterInput>; preview: NoteClusterPreview }
  | { mode: 'color'; input: ApplyInput<NoteColorClusterInput>; preview: NoteColorClusterPreview }
  | { mode: 'tag'; input: ApplyInput<NoteTagClusterInput>; preview: NoteTagClusterPreview }
  | { mode: 'author'; input: ApplyInput<NoteAuthorClusterInput>; preview: NoteAuthorClusterPreview }
  | { mode: 'keyword'; input: ApplyInput<NoteKeywordClusterInput>; preview: NoteKeywordClusterPreview };
export type ClusterMode = Prepared['mode'];
type Activity = { kind: 'preview'; controller: AbortController } | { kind: 'apply' };

const titleLimit = 120;
const dimensions = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const hexColor = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/u;
const importedColor = /^imported-[0-9a-f]{64}$/u;
const explanations: Record<ClusterMode, (noteCount: number) => string> = {
  manual: count => t('La zone entourera les {count} post-it sélectionnés à leurs positions actuelles.', { count }),
  color: count => t('Les {count} post-it sélectionnés seront déplacés dans une zone par couleur.', { count }),
  tag: () => t('Un post-it ayant plusieurs étiquettes est déplacé dans une zone et copié dans les autres.'),
  author: count => t('Les {count} post-it sélectionnés seront répartis d’après leur auteur sur ce tableau.', { count }),
  keyword: () => t('L’aperçu propose des zones d’après les termes partagés dans les post-it sélectionnés.'),
};

function errorDetails(error: unknown) {
  if (typeof error !== 'object' || error === null) return {};
  const failure = error as { status?: number; code?: string; details?: { code?: string } };
  return { status: failure.status, code: failure.details?.code ?? failure.code };
}

function checkPreview(preview: NoteClusterPreview, input: NoteClusterInput, noteCount: number) {
  const frame = preview?.frame;
  if (!frame || frame.id !== input.requestId || preview.noteCount !== noteCount
    || input.addToOutline !== preview.addToOutline
    || (input.addToOutline && (typeof preview.nestedStepCount !== 'number' || !Number.isSafeInteger(preview.nestedStepCount)
      || preview.nestedStepCount < 0 || preview.nestedStepCount > noteCount)) || typeof preview.token !== 'string' || !preview.token
    || ![frame.x, frame.y, frame.w, frame.h].every(Number.isFinite) || frame.w <= 0 || frame.h <= 0) {
    throw new Error(t('Aperçu incomplet'));
  }
  return preview;
}

function checkColorPreview(preview: NoteColorClusterPreview, input: NoteColorClusterInput, noteCount: number) {
  if (!preview?.token || typeof preview.token !== 'string' || !Array.isArray(preview.groups) || !Array.isArray(preview.notes)
    || preview.groups.length < 2 || preview.groups.length > 8 || preview.notes.length !== noteCount) throw new Error(t('Aperçu incomplet'));
  const frames = new Map<string, ColorClusterGroup>();
  const colors = new Set<string>();
  for (const group of preview.groups) {
    const { color, frame, noteCount: count } = group;
    if (typeof color !== 'string' || (!hexColor.test(color) && !importedColor.test(color)) || colors.has(color) || !frame
      || typeof frame.id !== 'string' || !frame.id || frames.has(frame.id) || frame.type !== 'frame' || !frame.text?.trim()
      || ![frame.x, frame.y, frame.w, frame.h].every(Number.isFinite) || frame.w <= 0 || frame.h <= 0
      || !Number.isSafeInteger(count) || count < 1 || (input.titles && input.titles.find(title => title.color === color)?.title !== frame.text)) {
      throw new Error(t('Aperçu incomplet'));
    }
    colors.add(color);
    frames.set(frame.id, group);
  }
  const counts = new Map<string, number>();
  const notes = new Set<string>();
  for (const note of preview.notes) {
    if (!note.id || notes.has(note.id) || frames.get(note.parentId)?.color !== note.color
      || ![note.x, note.y, note.w, note.h].every(Number.isFinite) || note.w < 0 || note.h < 0) throw new Error(t('Aperçu incomplet'));
    counts.set(note.parentId, (counts.get(note.parentId) ?? 0) + 1);
    notes.add(note.id);
  }
  if (preview.groups.some(group => counts.get(group.frame.id) !== group.noteCount)) throw new Error(t('Aperçu incomplet'));
  return preview;
}

function checkTagPreview(preview: NoteTagClusterPreview, noteCount: number) {
  if (typeof preview?.token !== 'string' || !preview.token || !Array.isArray(preview.groups) || !preview.groups.length
    || !Array.isArray(preview.notes) || preview.notes.length !== noteCount || !Array.isArray(preview.copies)) throw new Error(t('Aperçu incomplet'));
  const counts = new Map<string, { originals: number; copies: number }>();
  const originalParents = new Map<string, string>();
  const ids = new Set<string>();
  for (const { frame, tag } of preview.groups) {
    if (!frame?.id || ids.has(frame.id) || frame.type !== 'frame' || !frame.text?.trim() || (tag !== null && typeof tag !== 'string')
      || ![frame.x, frame.y, frame.w, frame.h].every(Number.isFinite) || frame.w <= 0 || frame.h <= 0) throw new Error(t('Aperçu incomplet'));
    ids.add(frame.id);
    counts.set(frame.id, { originals: 0, copies: 0 });
  }
  for (const note of preview.notes) originalParents.set(note.id, note.parentId);
  for (const note of [...preview.notes, ...preview.copies]) {
    const count = counts.get(note.parentId);
    if (!note.id || ids.has(note.id) || !count || ![note.x, note.y, note.w, note.h].every(Number.isFinite) || note.w < 0 || note.h < 0) {
      throw new Error(t('Aperçu incomplet'));
    }
    ids.add(note.id);
    if ('sourceId' in note) {
      const parent = originalParents.get(note.sourceId);
      if (!parent || parent === note.parentId) throw new Error(t('Aperçu incomplet'));
      count.copies += 1;
    } else count.originals += 1;
  }
  if (preview.groups.some(({ frame, originalCount, copyCount }) => {
    const count = counts.get(frame.id);
    return count?.originals !== originalCount || count?.copies !== copyCount || originalCount + copyCount === 0;
  })) throw new Error(t('Aperçu incomplet'));
  return preview;
}

function checkPartitionPreview<Group extends PartitionGroup>(preview: PartitionPreview<Group>, noteCount: number) {
  if (typeof preview?.token !== 'string' || !preview.token || !Array.isArray(preview.groups) || !preview.groups.length
    || !Array.isArray(preview.notes) || preview.notes.length !== noteCount || !Array.isArray(preview.copies) || preview.copies.length) {
    throw new Error(t('Aperçu incomplet'));
  }
  const counts = new Map<string, number>();
  const ids = new Set<string>();
  for (const { frame } of preview.groups) {
    if (!frame?.id || ids.has(frame.id) || frame.type !== 'frame' || !frame.text?.trim()
      || ![frame.x, frame.y, frame.w, frame.h].every(Number.isFinite) || frame.w <= 0 || frame.h <= 0) throw new Error(t('Aperçu incomplet'));
    ids.add(frame.id);
    counts.set(frame.id, 0);
  }
  for (const note of preview.notes) {
    const count = counts.get(note.parentId);
    if (!note.id || ids.has(note.id) || count === undefined || ![note.x, note.y, note.w, note.h].every(Number.isFinite)
      || note.w < 0 || note.h < 0) throw new Error(t('Aperçu incomplet'));
    ids.add(note.id);
    counts.set(note.parentId, count + 1);
  }
  if (preview.groups.some(({ frame, noteCount }) => noteCount < 1 || counts.get(frame.id) !== noteCount)) throw new Error(t('Aperçu incomplet'));
  return preview;
}

function checkAuthorPreview(preview: NoteAuthorClusterPreview, noteCount: number) {
  const checked = checkPartitionPreview(preview, noteCount);
  if (checked.groups.some(({ kind, displayName }) => (kind !== 'active' && kind !== 'anonymous' && kind !== 'unknown')
    || (displayName !== undefined && (kind !== 'active' || typeof displayName !== 'string' || !displayName.trim())))) throw new Error(t('Aperçu incomplet'));
  return checked;
}

function checkKeywordPreview(preview: NoteKeywordClusterPreview, noteCount: number) {
  const checked = checkPartitionPreview(preview, noteCount);
  if (checked.groups.some(({ keyword }) => keyword !== null && (typeof keyword !== 'string' || !keyword.trim()))) throw new Error(t('Aperçu incomplet'));
  return checked;
}

function sameTitles(first: ColorTitle[] | null, second: ColorTitle[] | null) {
  return first === second || Boolean(first && second && first.length === second.length && first.every(({ color, title }, index) =>
    color === second[index].color && title === second[index].title));
}

function ClusterLayout({ frames, notes }: { frames: Frame[]; notes: Array<Placement & { color?: string; sourceId?: string }> }) {
  const left = Math.min(...frames.map(frame => frame.x));
  const top = Math.min(...frames.map(frame => frame.y));
  const width = Math.max(...frames.map(frame => frame.x + frame.w)) - left;
  const height = Math.max(...frames.map(frame => frame.y + frame.h)) - top;
  function position({ x, y, w, h }: Pick<Frame, 'x' | 'y' | 'w' | 'h'>) {
    return { left: `${100 * (x - left) / width}%`, top: `${100 * (y - top) / height}%`, width: `${100 * w / width}%`, height: `${100 * h / height}%` };
  }
  return <div className="note-cluster-layout" aria-hidden="true" style={{ aspectRatio: `${width} / ${height}`, maxWidth: `${132 * width / height}px` }}>
    {frames.map(frame => <span key={frame.id} className="note-cluster-layout-frame" style={position(frame)}/>)}
    {notes.map(note => <span key={note.id} className={`note-cluster-layout-note${note.sourceId ? ' is-copy' : ''}`}
      style={{ ...position(note), backgroundColor: note.color && hexColor.test(note.color) ? note.color : undefined }}/>)}
  </div>;
}

function explainFailure(error: unknown, kind: Activity['kind'], mode: ClusterMode, parentArea?: boolean, addToOutline?: boolean) {
  const { status, code } = errorDetails(error);
  if (parentArea) {
    if (addToOutline && code === 'presentation_outline_limit') return t('Le plan est plein. Retirez une étape avant de créer cette zone.');
    if (addToOutline && (code === 'presentation_outline_replication_restricted' || status === 401 || status === 403 || status === 404)) {
      return t('Vous ne pouvez plus modifier le plan de présentation. Vérifiez vos droits avant de réessayer.');
    }
    if (code === 'parent_area_out_of_bounds') return t('Il manque de la place autour des objets. Laissez au moins 32 unités entre la sélection et chaque bord du canevas.');
    if (code === 'object_locked') return t('Un objet est verrouillé. Vérifiez aussi le contenu des zones.');
    if (code === 'parent_area_workshop') return t('Attendez la fin des sous-groupes ou de la présentation avant de créer une zone.');
    if (code === 'frame_drop_private_workshop') return t('Terminez la réflexion privée avant de créer une zone.');
    if (code === 'area_selection_changed') return t('Les objets ou leurs zones ont changé. Fermez la fenêtre et sélectionnez-les à nouveau.');
    if (addToOutline && status === 409) return t('Le plan ou la sélection a changé. Vérifiez les objets et prévisualisez à nouveau la zone.');
    if (status === 409) return t('Les objets ou leurs zones ont changé. Fermez la fenêtre et sélectionnez-les à nouveau.');
    if (status === 400 && error instanceof Error) return error.message;
  }
  if (code === 'object_locked') return t('Un post-it est verrouillé. Déverrouillez-le ou choisissez d’autres post-it, puis créez un nouvel aperçu.');
  if (status === 409) return t('La sélection ou l’aperçu a changé. Prévisualisez de nouveau le regroupement.');
  if (mode === 'tag' && code === 'board_replication_restricted') return t('La création de copies est réservée au propriétaire de ce tableau.');
  if (status === 401 || status === 403 || status === 404) return t('Le regroupement n’est plus accessible. Rouvrez le tableau avec les droits d’édition.');
  if (mode !== 'manual') {
    if (status === 400 && error instanceof Error) return error.message;
    return kind === 'preview' ? t('L’aperçu des zones n’a pas pu être chargé. Réessayez.') : t('La création des zones a été refusée. Prévisualisez de nouveau le regroupement.');
  }
  return kind === 'preview' ? t('L’aperçu de la zone n’a pas pu être chargé. Réessayez.') : t('La création de la zone a été refusée. Prévisualisez de nouveau le regroupement.');
}

export default function NoteClusterDialog({ noteCount, initialMode = 'manual', parentArea, addToOutline, includesFrames, canEdit, onPreview, onApply, onColorPreview, onColorApply,
  onTagPreview, onTagApply, onAuthorPreview, onAuthorApply, onKeywordPreview, onKeywordApply, onClose }: Props) {
  const [mode, setMode] = useState<ClusterMode>(parentArea ? 'manual' : initialMode);
  const [title, setTitle] = useState(parentArea ? t('Nouvelle zone') : t('Post-it regroupés'));
  const [colorTitles, setColorTitles] = useState<ColorTitle[] | null>(null);
  const [colorGroups, setColorGroups] = useState<ColorClusterGroup[]>([]);
  const [publishNames, setPublishNames] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [pending, setPending] = useState<Activity['kind'] | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [issue, setIssue] = useState('');
  const active = useRef<Activity | null>(null);
  const titleField = useId();
  const publishNamesHint = useId();
  const titleInput = useRef<HTMLInputElement>(null);
  const modeInput = useRef<HTMLSelectElement>(null);
  const previewHeadingId = useId();
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const normalizedTitle = title.trim();
  const normalizedColors = colorTitles?.map(({ color, title }) => ({ color, title: title.trim() })) ?? null;
  const validTitles = mode === 'manual' ? normalizedTitle.length > 0 && normalizedTitle.length <= titleLimit
    : mode !== 'color' || (normalizedColors?.every(({ title }) => title.length > 0 && title.length <= titleLimit) ?? true);
  const selectionReady = Number.isSafeInteger(noteCount) && noteCount >= 2 && noteCount <= maximumClusterNotes;
  const review = prepared?.mode === mode && (prepared.mode === 'manual'
    ? prepared.preview.noteCount === noteCount && prepared.input.title === normalizedTitle && Boolean(prepared.input.addToOutline) === Boolean(addToOutline)
    : prepared.preview.notes.length === noteCount && (prepared.mode !== 'color' || sameTitles(prepared.input.titles, normalizedColors))
      && (prepared.mode !== 'author' || prepared.input.publishNames === publishNames)) ? prepared : null;

  useLayoutEffect(() => () => {
    if (active.current?.kind === 'preview') active.current.controller.abort();
    active.current = null;
  }, []);

  useLayoutEffect(() => {
    if (initialMode === 'manual') return;
    const field = modeInput.current;
    // The parent dialog can showModal after this child mounts. Focus once both layout effects finish.
    queueMicrotask(() => {
      if (field?.isConnected && field.closest('dialog')?.open) field.focus({ preventScroll: true });
    });
  }, [initialMode]);
  useLayoutEffect(() => { if (review) previewHeading.current?.focus({ preventScroll: true }); }, [review]);
  useLayoutEffect(() => {
    if (pending || !issue) return;
    if (uncertain && canEdit && confirmButton.current) confirmButton.current.focus({ preventScroll: true });
    else (mode === 'manual' ? titleInput.current : modeInput.current)?.focus({ preventScroll: true });
  }, [canEdit, issue, mode, pending, uncertain]);

  async function makePreview(resetColors = false) {
    if (active.current || (!resetColors && (review || !validTitles)) || uncertain || !selectionReady || !canEdit) return;
    const operation = { kind: 'preview', controller: new AbortController() } as const;
    const signal = AbortSignal.any([operation.controller.signal, AbortSignal.timeout(10_000)]);
    const requestId = crypto.randomUUID();
    active.current = operation;
    setPending('preview');
    setIssue('');
    setUncertain(false);
    try {
      let next: Prepared;
      if (mode === 'manual') {
        const input = { title: normalizedTitle, requestId, ...(parentArea && { parentArea: true as const }),
          ...(parentArea && addToOutline && { addToOutline: true as const }) };
        const preview = checkPreview(await onPreview(input, signal), input, noteCount);
        next = { mode, input: { ...input, previewToken: preview.token }, preview };
      } else if (mode === 'color') {
        const input = { requestId, titles: resetColors ? null : normalizedColors };
        const preview = checkColorPreview(await onColorPreview(input, signal), input, noteCount);
        next = { mode, input: { ...input, previewToken: preview.token }, preview };
      } else if (mode === 'tag') {
        const input = { requestId };
        const preview = checkTagPreview(await onTagPreview(input, signal), noteCount);
        next = { mode, input: { ...input, previewToken: preview.token }, preview };
      } else if (mode === 'author') {
        const input = { requestId, publishNames };
        const preview = checkAuthorPreview(await onAuthorPreview(input, signal), noteCount);
        next = { mode, input: { ...input, previewToken: preview.token }, preview };
      } else {
        const input = { requestId };
        const preview = checkKeywordPreview(await onKeywordPreview(input, signal), noteCount);
        next = { mode, input: { ...input, previewToken: preview.token }, preview };
      }
      if (active.current !== operation) return;
      signal.throwIfAborted();
      if (next.mode === 'color') {
        setColorGroups(next.preview.groups);
        setColorTitles(next.input.titles);
      }
      setPrepared(next);
    } catch (error) {
      if (active.current === operation) setIssue(explainFailure(error, 'preview', mode, parentArea, addToOutline));
    } finally {
      if (active.current === operation) {
        active.current = null;
        setPending(null);
      }
    }
  }

  async function apply() {
    if (active.current || !review || !canEdit || !selectionReady) return;
    const operation = { kind: 'apply' } as const;
    active.current = operation;
    setPending('apply');
    setIssue('');
    try {
      if (review.mode === 'manual') await onApply(review.input);
      else if (review.mode === 'color') await onColorApply(review.input);
      else if (review.mode === 'tag') await onTagApply(review.input);
      else if (review.mode === 'author') await onAuthorApply(review.input);
      else await onKeywordApply(review.input);
      if (active.current === operation) onClose();
    } catch (error) {
      if (active.current !== operation) return;
      const { status } = errorDetails(error);
      const temporary = status === undefined || status >= 500 || status === 408 || status === 425 || status === 429;
      setUncertain(temporary);
      if (temporary) {
        setIssue(t('La confirmation n’a pas été reçue. Réessayez la même création pour vérifier son résultat.'));
      } else {
        setPrepared(null);
        setIssue(explainFailure(error, 'apply', mode, parentArea, addToOutline));
      }
    } finally {
      if (active.current === operation) {
        active.current = null;
        setPending(null);
      }
    }
  }

  function cancel() {
    if (active.current?.kind === 'apply') return;
    if (active.current?.kind === 'preview') active.current.controller.abort();
    active.current = null;
    onClose();
  }

  function updateColorTitle(color: string, title: string) {
    const titles = colorTitles ?? colorGroups.map(group => ({ color: group.color, title: group.frame.text ?? '' }));
    setColorTitles(titles.map(current => current.color === color ? { color, title } : current));
    setIssue('');
  }

  const tagPreview = review?.mode === 'tag' ? review.preview : null;
  const authorPreview = review?.mode === 'author' ? review.preview : null;
  const keywordPreview = review?.mode === 'keyword' ? review.preview : null;
  const groupCount = review && review.mode !== 'manual' ? review.preview.groups.length : 1;
  const confirmLabel = addToOutline ? t('Créer la zone et ajouter au plan') : parentArea ? t('Créer la zone') : groupCount === 1 ? t('Créer la zone')
    : tagPreview?.copies.length ? t('Créer les zones et les copies') : t('Créer les zones');
  return <form className="stack-form note-cluster-dialog" onSubmit={event => { event.preventDefault(); void makePreview(); }}>
    {!parentArea && <label>{t('Répartition des post-it')}
      <select ref={modeInput} value={mode} disabled={pending !== null || uncertain} onChange={event => {
        const selected = event.currentTarget.value;
        if (selected !== 'manual' && selected !== 'color' && selected !== 'tag' && selected !== 'author' && selected !== 'keyword') return;
        setMode(selected);
        if (selected !== 'author') setPublishNames(false);
        setPrepared(null);
        setIssue('');
      }}>
        <option value="manual">{t('Dans une seule zone')}</option>
        <option value="color">{t('Par couleur')}</option>
        <option value="tag">{t('Par étiquette')}</option>
        <option value="author">{t('Par auteur')}</option>
        <option value="keyword">{t('Par mots-clés')}</option>
      </select>
    </label>}
    <p className="dialog-subtitle">{parentArea
      ? t('La zone entourera les {noteCount} objets sélectionnés sans les déplacer.', { noteCount })
      : explanations[mode](noteCount)}</p>
    {addToOutline && <p className="field-hint">{t('La nouvelle zone sera ajoutée à la fin du plan de présentation.')}</p>}
    {parentArea && includesFrames && <p className="field-hint">{t('Les zones incluses conservent leur contenu. Elles ne seront plus des pages indépendantes du plan de présentation.')}</p>}
    {mode === 'author' && <div className="note-author-options">
      <label className="note-author-publish">
        <input type="checkbox" checked={publishNames} disabled={pending !== null || uncertain} aria-describedby={publishNamesHint}
          onChange={event => {
            setPublishNames(event.currentTarget.checked);
            setPrepared(null);
            setIssue('');
          }}/>
        {t('Inscrire les noms dans les titres')}
      </label>
      <p id={publishNamesHint} className="field-hint">{t('Les noms inscrits dans les titres seront visibles dans les exports et les vues de lecture.')}</p>
    </div>}
    {mode === 'manual' && <label htmlFor={titleField}>{t('Titre de la zone')}
      <input ref={titleInput} id={titleField} autoFocus required maxLength={titleLimit} value={title} readOnly={pending !== null || uncertain} onChange={event => {
        setTitle(event.currentTarget.value);
        setPrepared(null);
        setIssue('');
      }}/>
    </label>}
    {review?.mode === 'manual' && <section className="note-cluster-preview" aria-labelledby={previewHeadingId}>
      <h3 id={previewHeadingId} ref={previewHeading} tabIndex={-1}>{t('Aperçu de la zone')}</h3>
      <strong>{review.preview.frame.text || review.input.title}</strong>
      <dl>
        <div><dt>{parentArea ? t('Objets à rattacher') : t('Post-it à rattacher')}</dt><dd>{review.preview.noteCount}</dd></div>
        <div><dt>{t('Largeur')}</dt><dd>{t('{w} unités', { w: dimensions.format(review.preview.frame.w) })}</dd></div>
        <div><dt>{t('Hauteur')}</dt><dd>{t('{h} unités', { h: dimensions.format(review.preview.frame.h) })}</dd></div>
      </dl>
      {addToOutline && <>
        <p>{review.preview.nestedStepCount === 0 ? t('Toutes les étapes actuelles resteront visibles.')
          : plural(review.preview.nestedStepCount ?? 0, '1 étape ne sera plus affichée séparément.', '{count} étapes ne seront plus affichées séparément.', { count: review.preview.nestedStepCount ?? 0 })}</p>
        <p className="field-hint">{t('Pour annuler le regroupement, retirez d’abord l’étape du plan. Rétablir recréera seulement la zone.')}</p>
      </>}
    </section>}
    {mode === 'color' && colorGroups.length > 0 && <section className="note-cluster-preview note-color-preview" aria-labelledby={previewHeadingId}>
      <h3 id={previewHeadingId} ref={previewHeading} tabIndex={-1}>{t('Aperçu des zones')}</h3>
      {prepared?.mode === 'color' && <ClusterLayout frames={prepared.preview.groups.map(group => group.frame)} notes={prepared.preview.notes}/>}
      <ul className="note-color-groups" role="list">
        {colorGroups.map(({ color, frame, noteCount: count }, index) => <li key={color}>
          <label>
            <span className="note-color-label">
              <span className="note-color-swatch" aria-hidden="true" style={{ backgroundColor: hexColor.test(color) ? color : undefined }}/>
              <span>{hexColor.test(color) ? t('Titre pour la couleur {color}', { color }) : t('Titre pour la couleur importée {number}', { number: index + 1 })}</span>
              <small>{plural(count, '{count} post-it', '{count} post-it', { count })}</small>
            </span>
            <input required maxLength={titleLimit} value={colorTitles?.find(current => current.color === color)?.title ?? frame.text}
              readOnly={pending !== null || uncertain} onChange={event => updateColorTitle(color, event.currentTarget.value)}/>
          </label>
        </li>)}
      </ul>
      {!review && <p className="field-hint">{t('Actualisez l’aperçu avant de confirmer.')}</p>}
      {issue && <button type="button" className="button button-secondary note-color-refresh"
        disabled={pending !== null || uncertain || !canEdit} onClick={() => void makePreview(true)}>{t('Recalculer les couleurs')}</button>}
    </section>}
    {tagPreview && <section className="note-cluster-preview note-tag-preview" aria-labelledby={previewHeadingId}>
      <h3 id={previewHeadingId} ref={previewHeading} tabIndex={-1}>{t('Aperçu des zones par étiquette')}</h3>
      <ClusterLayout frames={tagPreview.groups.map(group => group.frame)} notes={[...tagPreview.notes, ...tagPreview.copies]}/>
      <dl>
        <div><dt><span aria-hidden="true" className="note-cluster-legend"/>{t('Post-it d’origine déplacés')}</dt><dd>{tagPreview.notes.length}</dd></div>
        <div><dt><span aria-hidden="true" className="note-cluster-legend is-copy"/>{t('Copies à créer')}</dt><dd>{tagPreview.copies.length}</dd></div>
      </dl>
      <ul className="note-tag-groups" role="list">
        {tagPreview.groups.map(({ tag, frame, originalCount, copyCount }) => <li className="note-tag-group" key={frame.id}>
          <strong>{tag === null ? t('Sans étiquette') : frame.text}</strong>
          <small>{plural(originalCount, '1 post-it d’origine', '{count} post-it d’origine', { count: originalCount })}</small>
          <small>{plural(copyCount, '1 copie', '{count} copies', { count: copyCount })}</small>
        </li>)}
      </ul>
    </section>}
    {authorPreview && <section className="note-cluster-preview note-author-preview" aria-labelledby={previewHeadingId}>
      <h3 id={previewHeadingId} ref={previewHeading} tabIndex={-1}>{t('Aperçu des zones par auteur')}</h3>
      <ClusterLayout frames={authorPreview.groups.map(group => group.frame)} notes={authorPreview.notes}/>
      <ul className="note-author-groups" role="list">
        {authorPreview.groups.map(({ kind, displayName, frame, noteCount: count }, index) => {
          const homonym = kind === 'active' && authorPreview.groups.some(other => other.frame.id !== frame.id && other.frame.text === frame.text);
          return <li className="note-author-group" key={frame.id}>
            <strong>{frame.text}</strong>
            {homonym && <small>{t('Auteur {number}', { number: index + 1 })}</small>}
            {kind === 'active' && displayName && displayName !== frame.text && <small>{displayName}</small>}
            <small>{plural(count, '{count} post-it', '{count} post-it', { count })}</small>
          </li>;
        })}
      </ul>
    </section>}
    {keywordPreview && <section className="note-cluster-preview note-keyword-preview" aria-labelledby={previewHeadingId}>
      <h3 id={previewHeadingId} ref={previewHeading} tabIndex={-1}>{t('Aperçu des zones par mots-clés')}</h3>
      <ClusterLayout frames={keywordPreview.groups.map(group => group.frame)} notes={keywordPreview.notes}/>
      <ul className="note-keyword-groups" role="list">
        {keywordPreview.groups.map(({ keyword, frame, noteCount: count }) => <li className="note-keyword-group" key={frame.id}>
          <strong>{keyword === null ? t('Aucun mot-clé commun') : frame.text}</strong>
          <small>{plural(count, '{count} post-it', '{count} post-it', { count })}</small>
        </li>)}
      </ul>
    </section>}
    {pending && <p role="status" className="field-hint">{pending === 'preview' ? t('Calcul de l’aperçu…')
      : mode === 'manual' ? t('Création de la zone en cours…') : t('Création des zones en cours…')}</p>}
    {!canEdit && <p role="status" className="field-hint">{t('Le regroupement attend que le tableau soit disponible en édition.')}</p>}
    {issue && <p className="form-error" role="alert">{issue}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={pending === 'apply'} onClick={cancel}>{t('Annuler')}</button>
      {review ? <button ref={confirmButton} type="button" className="button button-primary" disabled={pending !== null || !canEdit || !selectionReady}
        onClick={() => void apply()}>{confirmLabel}</button>
        : <button type="submit" className="button button-primary" disabled={pending !== null || !canEdit || !selectionReady || !validTitles || uncertain}>
          {parentArea ? t('Prévisualiser la zone') : t('Prévisualiser le regroupement')}
        </button>}
    </div>
  </form>;
}
