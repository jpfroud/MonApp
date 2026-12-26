import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { prototypeCheckboxLabel } from '../server/validation.mjs';
import type { BoardObject, PrototypeBranch } from './model';
import { t } from './i18n/text.ts';

export type PrototypeLinkDefinition = { targetId: string | null; branch: PrototypeBranch | null };
export type PrototypeLinkSource = { object: BoardObject; revision: number };
type SaveHandlers = { accept: () => void; reject: (message?: string) => void };
type Props = {
  object: BoardObject;
  confirmed: BoardObject | undefined;
  readSource: () => PrototypeLinkSource | undefined;
  frames: BoardObject[];
  objects: BoardObject[];
  editable: boolean;
  canSaveBranch: boolean;
  canUseCompoundBranch: boolean;
  frameLabel: (frame: BoardObject, index: number) => string;
  updateDirect: (targetId: string | null) => boolean;
  updateBranch: (source: PrototypeLinkSource, after: PrototypeLinkDefinition, handlers: SaveHandlers) => boolean;
  startCanvasLink?: () => void;
  cancelCanvasLink?: () => void;
};
type Draft = {
  mode: 'branch' | 'direct';
  source: PrototypeLinkSource;
  before: PrototypeLinkDefinition;
  checkboxId: string;
  andCheckboxId: string;
  checkedTargetId: string;
  uncheckedTargetId: string;
};

export function prototypeLinkDefinition(object: BoardObject): PrototypeLinkDefinition {
  return { targetId: object.prototypeTargetId ?? null, branch: object.prototypeBranch ?? null };
}

export function samePrototypeLink(first: PrototypeLinkDefinition, second: PrototypeLinkDefinition) {
  return first.targetId === second.targetId && first.branch?.checkboxId === second.branch?.checkboxId
    && first.branch?.andCheckboxId === second.branch?.andCheckboxId
    && first.branch?.checkedTargetId === second.branch?.checkedTargetId
    && first.branch?.uncheckedTargetId === second.branch?.uncheckedTargetId;
}

export default function PrototypeLinkControl({ object, confirmed, readSource, frames, objects, editable, canSaveBranch, canUseCompoundBranch, frameLabel,
  updateDirect, updateBranch, startCanvasLink, cancelCanvasLink }: Props) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const directTrigger = useRef<HTMLButtonElement>(null);
  const firstField = useRef<HTMLSelectElement>(null);
  const returnFocus = useRef<Draft['mode'] | null>(null);
  const mode = editable ? draft?.mode : undefined;
  const current = prototypeLinkDefinition(object);
  const frameOptions = useMemo(() => frames
    .map((frame, index) => ({ id: frame.id, label: frameLabel(frame, index) }))
    .filter((_, index) => frames[index].w > 0 && frames[index].h > 0), [frames, frameLabel]);
  const cases = useMemo(() => {
    const branch = object.prototypeBranch;
    const source = mode === 'branch' ? objects : branch
      ? objects.filter(item => item.id === branch.checkboxId || item.id === branch.andCheckboxId) : [];
    if (!source.length) return [];
    const screenLabels = new Map(frameOptions.map(frame => [frame.id, frame.label]));
    const choices = source.flatMap(item => {
      const label = prototypeCheckboxLabel(item);
      if (!label || (item.opacity !== undefined && item.opacity <= 0)) return [];
      const parent = item.frameParentId
        ? frames.find(frame => frame.id === item.frameParentId && item.x < frame.x + frame.w && frame.x < item.x + item.w
          && item.y < frame.y + frame.h && frame.y < item.y + item.h)
        : frames.filter(frame => item.x >= frame.x && item.y >= frame.y
          && item.x + item.w <= frame.x + frame.w && item.y + item.h <= frame.y + frame.h)
          .sort((left, right) => left.w * left.h - right.w * right.h)[0];
      const screen = parent && screenLabels.get(parent.id);
      return screen ? [{ id: item.id, label: `${screen} · ${label}` }] : [];
    });
    const counts = new Map<string, number>();
    for (const choice of choices) counts.set(choice.label, (counts.get(choice.label) ?? 0) + 1);
    const duplicateIndices = new Map<string, number>();
    return choices.map(choice => {
      if (counts.get(choice.label) === 1) return choice;
      const index = (duplicateIndices.get(choice.label) ?? 0) + 1;
      duplicateIndices.set(choice.label, index);
      return { ...choice, label: `${choice.label} (${index})` };
    });
  }, [frameOptions, frames, mode, object.prototypeBranch, objects]);

  useLayoutEffect(() => {
    if (mode) firstField.current?.focus({ preventScroll: true });
    else if (returnFocus.current) {
      const target = returnFocus.current === 'direct' ? directTrigger.current ?? trigger.current : trigger.current;
      returnFocus.current = null;
      target?.focus({ preventScroll: true });
    }
  }, [mode]);

  function open(nextMode: Draft['mode']) {
    const source = readSource();
    if (!source) return;
    cancelCanvasLink?.();
    setError('');
    const before = prototypeLinkDefinition(source.object);
    setDraft({ mode: nextMode, source, before, checkboxId: before.branch?.checkboxId ?? '',
      andCheckboxId: before.branch?.andCheckboxId ?? '', checkedTargetId: before.branch?.checkedTargetId ?? '',
      uncheckedTargetId: (nextMode === 'direct' ? before.targetId ?? before.branch?.uncheckedTargetId
        : before.branch?.uncheckedTargetId ?? before.targetId) ?? '' });
  }

  function close(to = draft?.mode) {
    returnFocus.current = to ?? null;
    setDraft(null);
    setError('');
  }

  const targetExists = (id: string) => frameOptions.some(frame => frame.id === id);
  const frameName = (id: string | null) => id ? (frameOptions.find(frame => frame.id === id)?.label ?? t('Écran retiré')) : t('Aucun écran lié');
  const caseExists = (id: string) => cases.some(choice => choice.id === id);
  const caseName = (id: string) => cases.find(choice => choice.id === id)?.label ?? t('Case indisponible');
  const compound = Boolean(draft?.andCheckboxId);
  const supported = canUseCompoundBranch || (!compound && !draft?.before.branch?.andCheckboxId);
  const saveAllowed = canSaveBranch && supported;
  const stale = Boolean(draft && draft.source.object !== confirmed);
  const valid = draft && (draft.mode === 'direct'
    ? !draft.uncheckedTargetId || targetExists(draft.uncheckedTargetId)
    : caseExists(draft.checkboxId) && targetExists(draft.checkedTargetId) && targetExists(draft.uncheckedTargetId)
      && draft.checkedTargetId !== draft.uncheckedTargetId
      && (!compound || (draft.andCheckboxId !== draft.checkboxId && caseExists(draft.andCheckboxId))));

  function apply() {
    if (!draft || !valid || !saveAllowed || stale || pending) return;
    const after = draft.mode === 'direct' ? { targetId: draft.uncheckedTargetId || null, branch: null }
      : { targetId: null, branch: { checkboxId: draft.checkboxId, checkedTargetId: draft.checkedTargetId,
        uncheckedTargetId: draft.uncheckedTargetId, ...(compound && { andCheckboxId: draft.andCheckboxId }) } };
    if (samePrototypeLink(draft.before, after)) { close(); return; }
    setPending(true);
    const sent = updateBranch(draft.source, after, {
      accept: () => { setPending(false); close('branch'); },
      reject: message => { setPending(false); setError(message || t('La liaison n’a pas pu être enregistrée.')); },
    });
    if (!sent) setPending(false);
  }

  if (!editable && !current.targetId && !current.branch) return null;
  return <fieldset className="frame-parent-control">
    <legend>{t('Interaction du prototype')}</legend>
    {!mode && (current.branch ? <>
      <p className="field-hint">{current.branch.andCheckboxId
        ? t('Cases · {first} et {second}', { first: caseName(current.branch.checkboxId), second: caseName(current.branch.andCheckboxId) })
        : t('Case · {name}', { name: caseName(current.branch.checkboxId) })}</p>
      <span>{current.branch.andCheckboxId ? t('Sinon') : t('Décochée')} · {frameName(current.branch.uncheckedTargetId)}</span>
      <span>{current.branch.andCheckboxId ? t('Deux cases cochées') : t('Cochée')} · {frameName(current.branch.checkedTargetId)}</span>
      {current.targetId && <p className="field-hint">{t('La liaison contient deux modes. Choisissez la règle à appliquer.')}</p>}
    </> : <>
      {editable ? <select aria-label={t('Écran cible du prototype')} value={current.targetId ?? ''} onChange={event => {
        cancelCanvasLink?.();
        updateDirect(event.currentTarget.value || null);
      }}>
        <option value="">{t('Aucun écran lié')}</option>
        {current.targetId && !targetExists(current.targetId) && <option value={current.targetId} disabled>{t('Écran retiré')}</option>}
        {frameOptions.map(frame => <option key={frame.id} value={frame.id}>{frame.label}</option>)}
      </select> : <span>{frameName(current.targetId)}</span>}
      {cancelCanvasLink ? <>
        <button type="button" className="button button-secondary" onClick={cancelCanvasLink}>{t('Annuler la liaison')}</button>
        <p className="field-hint" role="status">{t('Glissez le contrôle sélectionné vers l’écran à relier.')}</p>
      </> : startCanvasLink && <button type="button" className="button button-secondary" onClick={startCanvasLink}>{t('Relier sur le canevas')}</button>}
    </>)}
    {!mode && editable && !cancelCanvasLink && <div className="prototype-link-actions">
      <button ref={trigger} type="button" className="button button-secondary" disabled={!confirmed} onClick={() => open('branch')}>
        {current.branch ? t('Modifier la condition') : t('Ajouter une condition')}
      </button>
      {current.branch && <button ref={directTrigger} type="button" className="button button-secondary" disabled={!confirmed} onClick={() => open('direct')}>{t('Revenir au lien direct')}</button>}
    </div>}
    {mode && draft && <div className="prototype-link-fields" onKeyDown={event => {
      if (event.key === 'Escape' && !pending) { event.preventDefault(); event.stopPropagation(); close(); }
    }}>
      {mode === 'branch' && <label>{t('Case à vérifier')}
        <select ref={firstField} value={draft.checkboxId} disabled={pending}
          onChange={event => setDraft({ ...draft, checkboxId: event.currentTarget.value })}>
          <option value="">{t('Choisir une case')}</option>
          {draft.checkboxId && !caseExists(draft.checkboxId) && <option value={draft.checkboxId} disabled>{t('Case indisponible')}</option>}
          {cases.map(choice => <option value={choice.id} key={choice.id} disabled={choice.id === draft.andCheckboxId}>{choice.label}</option>)}
        </select>
      </label>}
      {mode === 'branch' && (canUseCompoundBranch || compound) && <label>{t('Deuxième case de la condition')}
        <select value={draft.andCheckboxId} disabled={pending || !canUseCompoundBranch}
          onChange={event => setDraft({ ...draft, andCheckboxId: event.currentTarget.value })}>
          <option value="">{t('Aucune deuxième case')}</option>
          {draft.andCheckboxId && !caseExists(draft.andCheckboxId) && <option value={draft.andCheckboxId} disabled>{t('Case indisponible')}</option>}
          {cases.map(choice => <option value={choice.id} key={choice.id} disabled={choice.id === draft.checkboxId}>{choice.label}</option>)}
        </select>
      </label>}
      {mode === 'branch' && !cases.length && <p className="field-hint">{t('Ajoutez une case à cocher interactive dans un écran.')}</p>}
      <label>{mode === 'direct' ? t('Écran du lien direct') : compound ? t('Écran sinon') : t('Écran si décochée')}
        <select ref={mode === 'direct' ? firstField : undefined} value={draft.uncheckedTargetId} disabled={pending}
          onChange={event => setDraft({ ...draft, uncheckedTargetId: event.currentTarget.value })}>
          <option value="">{mode === 'branch' ? t('Choisir un écran') : t('Aucun écran lié')}</option>
          {draft.uncheckedTargetId && !targetExists(draft.uncheckedTargetId) && <option value={draft.uncheckedTargetId} disabled>{t('Écran retiré')}</option>}
          {frameOptions.map(frame => <option key={frame.id} value={frame.id}>{frame.label}</option>)}
        </select>
      </label>
      {mode === 'branch' && <label>{compound ? t('Écran si les deux cases sont cochées') : t('Écran si cochée')}
        <select value={draft.checkedTargetId} disabled={pending} onChange={event => setDraft({ ...draft, checkedTargetId: event.currentTarget.value })}>
          <option value="">{t('Choisir un écran')}</option>
          {draft.checkedTargetId && !targetExists(draft.checkedTargetId) && <option value={draft.checkedTargetId} disabled>{t('Écran retiré')}</option>}
          {frameOptions.map(frame => <option key={frame.id} value={frame.id}>{frame.label}</option>)}
        </select>
      </label>}
      {stale && !pending && <p className="field-hint" role="alert">{t('La liaison a changé. Annulez puis ouvrez de nouveau la commande.')}</p>}
      {error && !stale && <p className="form-error" role="alert">{error}</p>}
      {mode === 'branch' && draft.checkedTargetId && draft.checkedTargetId === draft.uncheckedTargetId
        && <p className="field-hint">{t('Choisissez deux écrans différents.')}</p>}
      {!saveAllowed && !pending && <p className="field-hint">{t('La liaison ne peut pas être modifiée dans l’état actuel du tableau.')}</p>}
      <div className="prototype-link-actions">
        <button type="button" className="button button-primary" disabled={!valid || !saveAllowed || stale || pending} onClick={apply}>
          {pending ? t('Enregistrement…') : t('Appliquer')}
        </button>
        <button type="button" className="button button-secondary" disabled={pending} onClick={() => close()}>{t('Annuler')}</button>
      </div>
    </div>}
  </fieldset>;
}
