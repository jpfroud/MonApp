import { useEffect, useRef, useState, type FormEvent } from 'react';
import { projectPresentationFrames, type PresentationSequence } from './presentation-sequence';
import { frameRootFrames } from '../server/frame-hierarchy.mjs';
import type { BoardObject } from './model';
import { t } from './i18n/text.ts';

type SequenceRow = PresentationSequence['frames'][number];

function equalRows(a: SequenceRow[], b: SequenceRow[]) {
  return a.length === b.length && a.every((row, index) => row.id === b[index].id && row.omitted === b[index].omitted);
}

export default function PresentationSequenceEditor({ frames, sequence, canEdit, save }: {
  frames: BoardObject[];
  sequence: PresentationSequence;
  canEdit: boolean;
  save: (version: string, frames: SequenceRow[]) => Promise<PresentationSequence>;
}) {
  const [base, setBase] = useState(sequence);
  const [draft, setDraft] = useState(sequence.frames);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const dragging = useRef<string | null>(null);
  const dirty = !equalRows(base.frames, draft);
  const changed = base.version !== sequence.version;
  const allFrames = projectPresentationFrames(frames, { frames: draft });
  const rootIds = new Set(frameRootFrames(frames).map(frame => frame.id));
  const projected = allFrames.filter(({ frame }) => rootIds.has(frame.id));
  const liveRows = allFrames.map(({ frame, omitted }) => ({ id: frame.id, omitted }));

  useEffect(() => {
    if (!dirty && changed && !saving) {
      setBase(sequence);
      setDraft(sequence.frames);
    }
  }, [changed, dirty, saving, sequence]);

  function move(id: string, index: number) {
    if (!canEdit || saving || index < 0 || index >= projected.length) return;
    const previous = projected.findIndex(({ frame }) => frame.id === id);
    if (previous < 0 || index === previous) return;
    const next = liveRows.filter(row => rootIds.has(row.id));
    const [row] = next.splice(previous, 1);
    next.splice(index, 0, row);
    let cursor = 0;
    setDraft(liveRows.map(entry => rootIds.has(entry.id) ? next[cursor++] : entry));
    setMessage('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || !dirty || changed || saving) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const result = await save(base.version, liveRows);
      setBase(result);
      setDraft(result.frames);
      setMessage(t('Ordre de présentation enregistré.'));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('L’ordre de présentation n’a pas pu être enregistré.'));
    } finally { setSaving(false); }
  }

  function rebase(keep: boolean) {
    if (keep) {
      const previous = new Map(base.frames.map(row => [row.id, row.omitted]));
      const proposed = new Map(draft.map(row => [row.id, row.omitted]));
      const latest = new Map(sequence.frames.map(row => [row.id, row.omitted]));
      const orderingChanged = base.frames.length !== draft.length || base.frames.some((row, index) => row.id !== draft[index].id);
      const rows = orderingChanged ? liveRows : sequence.frames;
      setDraft(rows.map(row => {
        const local = proposed.get(row.id);
        const locallyDifferent = local !== undefined && previous.has(row.id) && local !== previous.get(row.id);
        return { id: row.id, omitted: locallyDifferent ? local : latest.get(row.id) ?? row.omitted };
      }));
    } else setDraft(sequence.frames);
    setBase(sequence);
    setError('');
  }

  return <form className="presentation-sequence" onSubmit={submit}>
    {projected.length ? <ol className="presentation-sequence-list" aria-label={t('Zones de la présentation')}>{projected.map(({ frame, omitted }, index) => {
      const name = frame.text?.trim().replace(/\s+/g, ' ') || t('Zone {number}', { number: index + 1 });
      return <li key={frame.id} draggable={canEdit && !saving} onDragStart={event => {
        if (!canEdit || saving) { event.preventDefault(); return; }
        dragging.current = frame.id;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-canevif-frame', frame.id);
      }} onDragEnd={() => { dragging.current = null; }} onDragOver={event => { if (dragging.current) event.preventDefault(); }}
        onDrop={event => {
          if (!dragging.current) return;
          event.preventDefault();
          move(dragging.current, index);
          dragging.current = null;
        }}>
        <div className="presentation-sequence-name"><strong>{name}</strong>{omitted && <span>{t('Omis')}</span>}</div>
        {canEdit && <div className="presentation-sequence-controls">
          <label><input type="checkbox" checked={!omitted} disabled={saving} aria-label={t('Inclure {name} dans la présentation', { name })} onChange={event => {
            const include = event.currentTarget.checked;
            setDraft(liveRows.map(row => row.id === frame.id ? { ...row, omitted: !include } : row));
            setMessage('');
          }}/>{t('Inclure')}</label>
          <button type="button" className="button button-secondary" aria-label={t('Monter {name}', { name })} disabled={saving || index === 0} onClick={() => move(frame.id, index - 1)}>↑</button>
          <button type="button" className="button button-secondary" aria-label={t('Descendre {name}', { name })} disabled={saving || index === projected.length - 1} onClick={() => move(frame.id, index + 1)}>↓</button>
        </div>}
      </li>;
    })}</ol> : <p className="muted">{t('Aucune zone à organiser.')}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {changed && dirty && <section aria-label={t('Ordre de présentation modifié')} className="presentation-sequence-conflict">
      <p role="status">{t('Les zones ou leur ordre ont changé pendant votre modification.')}</p>
      <div className="button-row"><button type="button" className="button button-secondary" onClick={() => rebase(false)}>{t('Charger l’ordre enregistré')}</button>
        <button type="button" className="button button-secondary" onClick={() => rebase(true)}>{t('Réutiliser mes réglages')}</button></div>
    </section>}
    {canEdit && <div className="dialog-actions"><button type="submit" className="button button-primary" disabled={saving || !dirty || changed}>{t('Enregistrer l’ordre')}</button></div>}
    {message && <p className="muted" role="status">{message}</p>}
  </form>;
}
