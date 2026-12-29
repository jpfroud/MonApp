import { ArrowRight, Bold, Check, Copy, Italic, Link2, List, ListOrdered, Paintbrush, Strikethrough, Type, Underline } from 'lucide-react';
import { useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type SyntheticEvent } from 'react';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { maxObjectLinkLength, normalizeObjectLink } from '../server/object-link.mjs';
import { inkBackdrop, inkChoices, selectedValue, textFamilies, type BaseMarks, type ListKind, type TextInkAppearance, type TextSelection } from './board-rich-text-marks';
import { boardRichTextLinks } from './board-rich-text-links';
import { applyBoardRichTextSelectionLink, applyBoardRichTextSelectionStyle, type BoardRichTextSelectionPatch } from './board-rich-text-selection';
import { StickyColorControl } from './SelectionColorSwatches';
import { useFocusOnceDrawn } from './keyboard/use-focus-once-drawn';
import './board-rich-text-fonts.css';
import './board-rich-text-editor.css';
import { t, tc } from './i18n/text.ts';

export type BoardRichTextLinkSelection = { text: string; format: BoardLabelTextFormat | null; selection: TextSelection };
type LinkDraft = BoardRichTextLinkSelection & { address: string; removable: boolean; context?: object };
type ColorDraft = BoardRichTextLinkSelection & { context?: object };

const markControls = [
  { key: 'bold', label: t('Gras'), Icon: Bold },
  { key: 'italic', label: t('Italique'), Icon: Italic },
  { key: 'underline', label: t('Souligner'), Icon: Underline },
  { key: 'strikethrough', label: t('Barrer'), Icon: Strikethrough },
] as const;

const listControls = [
  { kind: 'bullet', label: t('Liste à puces'), Icon: List },
  { kind: 'ordered', label: t('Liste numérotée'), Icon: ListOrdered },
] as const;

export function selectedLabelMark(format: BoardLabelTextFormat | null, base: BaseMarks, selection: TextSelection, mark: 'bold' | 'italic') {
  const state = selectedValue(format, base, selection, mark);
  return state === 'mixed' ? state : state === true;
}

function keepTextFocus(event: PointerEvent<HTMLButtonElement>) {
  if (event.button === 0 && event.pointerType === 'mouse') event.preventDefault();
}

function keepTextFocusOnTap(event: PointerEvent<HTMLButtonElement>) {
  if (event.button === 0) event.preventDefault();
}

function preventSelectActivation(event: SyntheticEvent<HTMLSelectElement>) {
  event.preventDefault();
}

const blockSelectDuringSave = {
  onPointerDown: preventSelectActivation,
  onMouseDown: preventSelectActivation,
  onClick: preventSelectActivation,
  onKeyDown(event: KeyboardEvent<HTMLSelectElement>) {
    if (event.key !== 'Tab' && event.key !== 'Escape') event.preventDefault();
  },
};

function selectedListState(format: BoardLabelTextFormat | null, text: string, selection: TextSelection | undefined, kind: ListKind) {
  const entries = format?.label.list;
  if (!entries?.length) return false;
  const from = selection?.start ?? text.length;
  const to = selection && selection.end > from ? selection.end - 1 : from;
  const start = from === 0 ? 0 : text.lastIndexOf('\n', from - 1) + 1;
  const matched = entries.filter(entry => entry.kind === kind && entry.start >= start && entry.start <= to).length;
  if (matched === 0) return false;
  const selectedLines = text.slice(start, to + 1).split('\n').length - Number(text[to] === '\n');
  return matched === selectedLines ? true : 'mixed';
}

export function BoardRichTextToolbar({ selection, text, format, disabled, style, baseMarks = {}, listEnabled, onListChange,
  onLinkChange, linkContext, styleClipboard, onChange, onFinish, onContinue, continueDisabled, styleDisabled, textInk, finishLabel = tc('saisie', 'Terminer'),
  editSelection }: {
  selection?: TextSelection;
  text: string;
  format: BoardLabelTextFormat | null;
  disabled?: boolean;
  styleDisabled?: boolean;
  finishLabel?: string;
  style?: CSSProperties;
  baseMarks?: BaseMarks;
  textInk?: TextInkAppearance;
  listEnabled?: boolean;
  onListChange?: (kind: ListKind) => string | void;
  onLinkChange?: (previous: BoardRichTextLinkSelection, next: BoardLabelTextFormat | null) => boolean | Promise<boolean>;
  linkContext?: object;
  styleClipboard?: { hasStyle: boolean; copy: () => void; apply: () => void };
  onChange: (format: BoardLabelTextFormat | null) => void;
  onFinish?: () => void;
  editSelection?: () => void;
  onContinue?: () => void;
  continueDisabled?: boolean;
}) {
  const feedbackId = useId();
  const linkFormId = useId();
  const colorPanelId = useId();
  const linkButton = useRef<HTMLButtonElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const colorTrigger = useRef<HTMLSelectElement>(null);
  const [feedback, setFeedback] = useState('');
  const [linkDraft, setLinkDraft] = useState<LinkDraft | null>(null);
  const [linkError, setLinkError] = useState('');
  const [linkSaving, setLinkSaving] = useState(false);
  const focusOnceDrawn = useFocusOnceDrawn();
  const [colorDraft, setColorDraft] = useState<ColorDraft>();
  const hasSelection = !!selection && selection.start < selection.end;
  const available = !disabled && !styleDisabled && hasSelection;
  const controlDisabled = editSelection ? !hasSelection : !available;
  const controlAriaDisabled = editSelection && hasSelection && !available ? true : undefined;
  const linkPending = disabled || linkSaving;
  const linkReadOnly = Boolean(editSelection && linkPending);
  const linkNativeDisabled = !editSelection && linkPending;
  const selectGuards = controlAriaDisabled ? blockSelectDuringSave : undefined;
  const family = selectedValue(format, baseMarks, selection, 'family');
  const color = textInk ? selectedValue(format, baseMarks, selection, 'color') : undefined;
  const inkBackground = textInk?.background;
  const inkSurface = textInk?.surface;
  const colors = useMemo(() => {
    const backdrop = inkBackground && inkSurface ? inkBackdrop(inkBackground, inkSurface) : undefined;
    return backdrop ? inkChoices(backdrop) : [];
  }, [inkBackground, inkSurface]);
  const colorValue = color === '' ? '' : colors.find(choice => choice.value === color)?.value ?? 'current';
  const colorPreview = typeof color === 'string' && color.startsWith('#') ? color : textInk?.foreground;

  function apply(patch: BoardRichTextSelectionPatch) {
    if (!available || !selection) return;
    const result = applyBoardRichTextSelectionStyle(text, format, selection, patch);
    if (!result.ok) {
      setFeedback(result.reason === 'invalid-selection' ? t('Sélectionnez des caractères entiers.') : t('Cette mise en forme dépasse les limites du texte.'));
      return;
    }
    setFeedback('');
    setColorDraft(undefined);
    onChange(result.format);
  }

  function openColorPalette() {
    if (!available || !selection) return;
    setLinkDraft(null);
    setLinkError('');
    setFeedback('');
    setColorDraft({ text, format, selection: { ...selection }, context: linkContext });
  }

  function applyPaletteColor(value: string) {
    if (!colorDraft || !selection || colorDraft.text !== text || colorDraft.format !== format
      || colorDraft.context !== linkContext || colorDraft.selection.start !== selection.start || colorDraft.selection.end !== selection.end) {
      setFeedback(t('La sélection ou le texte a changé. Sélectionnez de nouveau le passage.'));
      return;
    }
    apply({ color: value });
  }

  function closeLink() {
    linkButton.current?.focus({ preventScroll: true });
    setLinkDraft(null);
    setLinkError('');
  }

  function toggleLink() {
    if (linkSaving) return;
    if (linkDraft) { closeLink(); return; }
    if (!available || !selection) return;
    setColorDraft(undefined);
    const links = boardRichTextLinks(text, format);
    const existing = links.find(link => link.start <= selection.start && selection.end <= link.end);
    setLinkError('');
    setLinkDraft({ text, format, selection: { ...selection }, address: existing?.href ?? '', context: linkContext,
      removable: links.some(link => link.start < selection.end && link.end > selection.start) });
  }

  async function saveLink(remove: boolean) {
    if (!onLinkChange || disabled || linkSaving || !linkDraft) return;
    if (linkDraft.context !== linkContext) {
      setLinkError(t('La sélection ou le texte a changé. Sélectionnez de nouveau le passage.'));
      return;
    }
    const link = remove ? null : normalizeObjectLink(linkDraft.address.trim());
    if (link === undefined) { setLinkError(t('Saisissez une adresse HTTP ou HTTPS complète.')); return; }
    const result = applyBoardRichTextSelectionLink(linkDraft.text, linkDraft.format, linkDraft.selection, link);
    if (!result.ok) {
      setLinkError(result.reason === 'invalid-selection' ? t('Sélectionnez des caractères entiers.') : t('Ce lien dépasse les limites du texte.'));
      return;
    }
    const confirmation = onLinkChange(linkDraft, result.format);
    if (typeof confirmation === 'boolean') {
      if (confirmation) closeLink();
      else setLinkError(t('La sélection ou le texte a changé. Sélectionnez de nouveau le passage.'));
    } else {
      setLinkSaving(true);
      try {
        if (await confirmation.catch(() => false)) closeLink();
        else {
          setLinkError(t('L’enregistrement du lien n’a pas été confirmé. Relisez le texte avant de réessayer.'));
          focusOnceDrawn(() => linkInput.current);
        }
      } finally {
        setLinkSaving(false);
      }
    }
  }

  return <div className="canevif-rich-text-toolbar" role="group" aria-label={t('Mise en forme du texte')}
    data-selection-format={Boolean(editSelection) || undefined}
    data-link-open={Boolean(onLinkChange && linkDraft) || undefined}
    data-color-palette-open={Boolean(textInk && colorDraft) || undefined}
    data-continuation={Boolean(onContinue) || undefined}
    data-style-clipboard={Boolean(styleClipboard) || undefined}
    data-text-color={Boolean(textInk) || undefined}
    style={style} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}
    aria-describedby={feedback ? feedbackId : undefined}>
    <select aria-label={t('Police')} title={t('Police')} disabled={controlDisabled} aria-disabled={controlAriaDisabled} {...selectGuards}
      value={textFamilies.some(item => item.value === family) ? String(family) : ''}
      onChange={event => apply({ family: textFamilies.find(item => item.value === event.target.value)?.value ?? null })}>
      <option value="">{t('Police')}</option>
      {textFamilies.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
    {textInk && <label className="canevif-rich-text-toolbar__color"
      style={{ '--rich-text-ink': colorPreview } as CSSProperties}>
      <Type aria-hidden="true"/>
      <select ref={colorTrigger} aria-label={t('Couleur du texte')} title={t('Couleur du texte')} disabled={controlDisabled} aria-disabled={controlAriaDisabled}
        aria-controls={colorDraft ? colorPanelId : undefined} {...selectGuards} value={colorValue}
        onKeyDown={event => {
          selectGuards?.onKeyDown(event);
          if (colorDraft && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setColorDraft(undefined);
          }
          if (colorDraft && event.key === 'Tab') {
            const trigger = colorTrigger.current;
            requestAnimationFrame(() => {
              if (!trigger?.isConnected) return;
              const active = trigger.ownerDocument.activeElement;
              if (active !== trigger && !trigger.ownerDocument.getElementById(colorPanelId)?.contains(active)) setColorDraft(undefined);
            });
          }
        }}
        onChange={event => {
          const value = event.currentTarget.value;
          if (value === 'palette') openColorPalette();
          else if (!value || colors.some(choice => choice.value === value)) apply({ color: value || null });
        }}>
        <option value="">{t('Par défaut')}</option>
        {colorValue === 'current' && <option value="current" disabled>{color === 'mixed' ? t('Couleurs mélangées') : t('Couleur {color}', { color: String(color) })}</option>}
        {colors.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}
        <option value="palette">{t('Palette et couleurs personnalisées…')}</option>
      </select>
    </label>}
    <div className="canevif-rich-text-toolbar__marks">
      {markControls.map(({ key, label, Icon }) => {
        if (editSelection && (key === 'bold' || key === 'italic')) return null;
        const state = selectedValue(format, baseMarks, selection, key);
        return <button key={key} type="button" title={label} aria-label={label} disabled={controlDisabled} aria-disabled={controlAriaDisabled}
          aria-pressed={state === 'mixed' ? 'mixed' : state === true} onPointerDown={editSelection ? undefined : keepTextFocus}
          onClick={() => apply({ [key]: state !== true })}>
          <Icon aria-hidden="true" />
        </button>;
      })}
    </div>
    {listEnabled && onListChange && <div className="canevif-rich-text-toolbar__marks canevif-rich-text-toolbar__lists">
      {listControls.map(({ kind, label, Icon }) => <button key={kind} type="button" title={label} aria-label={label}
        aria-pressed={selectedListState(format, text, selection, kind)} disabled={editSelection ? controlDisabled : disabled || styleDisabled}
        aria-disabled={controlAriaDisabled} onPointerDown={editSelection ? undefined : keepTextFocus}
        onClick={() => {
          if (disabled || styleDisabled || (editSelection && !hasSelection)) return;
          setColorDraft(undefined);
          const error = onListChange(kind);
          if (editSelection) setFeedback(error ?? '');
        }}><Icon aria-hidden="true" /></button>)}
    </div>}
    {onLinkChange && <button ref={linkButton} type="button" title={t('Lien du texte')} aria-label={t('Lien du texte')} disabled={controlDisabled}
      aria-disabled={controlAriaDisabled || linkSaving || undefined} aria-controls={linkDraft ? linkFormId : undefined} aria-expanded={Boolean(linkDraft)}
      onPointerDown={editSelection ? undefined : keepTextFocus} onClick={toggleLink}>
      <Link2 aria-hidden="true" />
    </button>}
    {styleClipboard && <div className="canevif-rich-text-toolbar__marks canevif-rich-text-toolbar__style-clipboard">
      <button type="button" title={t('Copier le style du texte')} aria-label={t('Copier le style du texte')}
        aria-keyshortcuts="Control+Alt+C Meta+Alt+C" disabled={!available} onPointerDown={keepTextFocusOnTap} onClick={styleClipboard.copy}>
        <Copy aria-hidden="true" />
      </button>
      <button type="button" title={t('Appliquer le style du texte')} aria-label={t('Appliquer le style du texte')}
        aria-keyshortcuts="Control+Alt+V Meta+Alt+V" disabled={!available || !styleClipboard.hasStyle} onPointerDown={keepTextFocusOnTap}
        onClick={styleClipboard.apply}>
        <Paintbrush aria-hidden="true" />
      </button>
    </div>}
    <div className="canevif-rich-text-toolbar__completion">
      {editSelection && <button className="canevif-rich-text-toolbar__edit" type="button" aria-disabled={disabled || undefined}
        title={t('Modifier un passage du texte')} aria-description={t('Pour modifier un passage du texte')}
        onClick={() => { if (!disabled) editSelection(); }}>{t('Modifier le texte')}</button>}
      {onFinish && <button className="canevif-rich-text-toolbar__finish" type="button" aria-label={finishLabel} title={finishLabel}
        disabled={disabled} onPointerDown={keepTextFocus} onClick={onFinish}>
        <Check aria-hidden="true" />
        <span>{finishLabel}</span>
      </button>}
      {onContinue && <button className="canevif-rich-text-toolbar__continue" type="button"
        aria-label={t('Enregistrer et ajouter le suivant')} title={t('Enregistrer et ajouter le suivant')}
        disabled={disabled || continueDisabled} onPointerDown={keepTextFocusOnTap} onClick={onContinue}>
        <ArrowRight aria-hidden="true" />
        <span>{t('Suivant')}</span>
      </button>}
    </div>
    {textInk && colorDraft && <StickyColorControl target="text" activeColor={color === 'mixed' ? null : colorPreview ?? null}
      externalTrigger={colorTrigger} panelId={colorPanelId} disabled={!available} open setOpen={open => { if (!open) setColorDraft(undefined); }}
      onChoose={applyPaletteColor}/>}
    {onLinkChange && linkDraft && <form className="canevif-rich-text-link-editor" id={linkFormId} aria-label={t('Modifier le lien du texte')}
      onSubmit={event => { event.preventDefault(); void saveLink(false); }} onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (!linkSaving) closeLink();
      }}>
      <label>{t('Adresse du lien')}<input ref={linkInput} autoFocus type="text" inputMode="url" autoComplete="off" spellCheck={false}
        disabled={linkNativeDisabled} readOnly={linkReadOnly} aria-disabled={linkReadOnly || undefined} maxLength={maxObjectLinkLength} value={linkDraft.address}
        onChange={event => { setLinkDraft({ ...linkDraft, address: event.target.value }); setLinkError(''); }}/></label>
      {linkError && <p role="alert">{linkError}</p>}
      <div className="canevif-rich-text-link-editor__actions">
        <button type="submit" disabled={linkNativeDisabled || !linkDraft.address.trim()} aria-disabled={linkReadOnly || undefined} onPointerDown={keepTextFocus}>{t('Appliquer le lien')}</button>
        {linkDraft.removable && <button type="button" disabled={linkNativeDisabled} aria-disabled={linkReadOnly || undefined}
          onPointerDown={keepTextFocus} onClick={() => void saveLink(true)}>{t('Retirer le lien')}</button>}
        <button type="button" aria-disabled={linkSaving || undefined} onPointerDown={keepTextFocus}
          onClick={() => { if (!linkSaving) closeLink(); }}>{t('Annuler')}</button>
      </div>
    </form>}
    <span className={editSelection && feedback ? 'canevif-rich-text-toolbar__feedback' : 'sr-only'} role="status" id={feedbackId}>{feedback}</span>
  </div>;
}
