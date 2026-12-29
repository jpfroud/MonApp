import { Car, Cat, Music, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { isBoardCanvasBounds, maxCanvasDimension, minCanvasDimension, type BoardCanvasBounds, type BoardCanvasBoundsState } from '../../server/board-canvas-bounds.mjs';
import type { BoardSettings as SharedSettings } from '../../server/board-settings.mjs';
import type { VisitorTheme } from '../../server/visitor-identity.mjs';
import { boardBackgrounds, type BoardBackground } from '../board-background';
import type { BoardMenuAction, BoardMenuGroup } from '../board-shell/BoardMenu';
import { canvasAroundContent, objectsOutsideCanvas } from '../canvas-bounds';
import { playTimerSound, timerSounds, type TimerSound } from '../facilitation/timer-sound';
import type { BoardObject } from '../model';
import { Dialog, DiscardQuestion } from '../ui';
import './board-settings.css';
import { locale, plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

export const generalSection = t('Général');
const mainBackgrounds: readonly BoardBackground[] = ['mist', 'white', 'sand', 'night'];
const otherBackgrounds = (Object.keys(boardBackgrounds) as BoardBackground[]).filter(choice => !mainBackgrounds.includes(choice));
const themes: Record<VisitorTheme, { label: string; icon: ReactNode }> = {
  animals: { label: t('Animaux'), icon: <Cat size={20} aria-hidden="true"/> },
  music: { label: t('Musique'), icon: <Music size={20} aria-hidden="true"/> },
  travel: { label: t('Voyage'), icon: <Car size={20} aria-hidden="true"/> },
};

/** Ce que cette personne peut changer ; un réglage absent ne lui est pas ouvert. */
export type GeneralSettings = {
  name?: { value: string; save: (name: string) => Promise<void> };
  background?: { value: BoardBackground; save: (background: BoardBackground) => Promise<void> };
  bounds?: { state: BoardCanvasBoundsState; centers: boolean; objects: () => readonly BoardObject[]; save: (bounds: BoardCanvasBounds | null, expectedVersion: number) => Promise<void> };
  sound?: { read: (signal: AbortSignal) => Promise<TimerSound>; save: (sound: TimerSound) => Promise<void> };
  shared?: { value: SharedSettings; save: (patch: Partial<Omit<SharedSettings, 'version'>>, expectedVersion: number) => Promise<void> };
};
type Draft = { name?: string; background?: BoardBackground; bounded?: boolean; width?: string; height?: string; sound?: TimerSound; avatars?: VisitorTheme; linkContent?: boolean; editorsInvite?: boolean; animatorsShown?: boolean };

/** Une seule fenêtre : les réglages communs, enregistrés ensemble, puis les commandes moins courantes, rangées par famille. */
export default function BoardSettings({ general, groups, section, showSection, restoreFocus, close }: {
  general: GeneralSettings; groups: readonly BoardMenuGroup[]; section: string; showSection: (section: string) => void; restoreFocus: HTMLElement | null; close: (saved?: boolean) => void;
}) {
  const { name, background, bounds, sound, shared } = general;
  const [draft, setDraft] = useState<Draft>({});
  /** Versions lues à la première retouche : un changement venu d’ailleurs depuis se signale au lieu d’être écrasé. */
  const seen = useRef<{ bounds?: number; shared?: number }>({});
  const [commonSound, setCommonSound] = useState<TimerSound>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [moreColors, setMoreColors] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  /** Commande qui fermerait la fenêtre avec des réglages pas encore enregistrés. */
  const [leaving, setLeaving] = useState<() => void>();
  const editable = Boolean(name || background || bounds || sound || shared);
  const sections = [...(editable ? [generalSection] : []), ...groups.map(({ label }) => label)];
  const shown = sections.includes(section) ? section : sections[0];
  const group = groups.find(({ label }) => label === shown);
  const readSound = useRef(sound?.read);

  useEffect(() => {
    const reading = new AbortController();
    // Sans réponse, le choix du son reste absent : le minuteur le propose aussi.
    readSound.current?.(reading.signal).then(value => { if (!reading.signal.aborted) setCommonSound(value); }, () => undefined);
    return () => reading.abort();
  }, []);

  const edit = (patch: Draft) => {
    if ('bounded' in patch) seen.current.bounds ??= bounds?.state.version;
    if ('avatars' in patch || 'linkContent' in patch || 'editorsInvite' in patch || 'animatorsShown' in patch) seen.current.shared ??= shared?.value.version;
    setDraft(current => ({ ...current, ...patch })); setError('');
  };
  const nameValue = draft.name ?? name?.value ?? '';
  const color = draft.background ?? background?.value;
  const saved = bounds?.state.bounds ?? null;
  const bounded = draft.bounded ?? saved !== null;
  const [width, height] = [draft.width ?? String(saved?.width ?? 1920), draft.height ?? String(saved?.height ?? 1080)];
  const dimensions = { width: Number(width), height: Number(height) };
  const sized = !bounded || isBoardCanvasBounds(dimensions);
  const resized = bounded ? dimensions.width !== saved?.width || dimensions.height !== saved?.height : saved !== null;
  const content = bounds && bounded && sized && resized ? bounds.objects() : [];
  const frame = bounds?.centers ? canvasAroundContent(content, dimensions) : dimensions;
  const outside = objectsOutsideCanvas(content, frame);
  const soundValue = draft.sound ?? commonSound;
  const avatars = draft.avatars ?? shared?.value.avatars;
  const linkContent = draft.linkContent ?? shared?.value.linkContent;
  const editorsInvite = draft.editorsInvite ?? shared?.value.editorsInvite;
  const animatorsShown = draft.animatorsShown ?? shared?.value.animatorsShown;

  const changes: (() => Promise<void>)[] = [];
  if (name && nameValue.trim() !== name.value) changes.push(() => name.save(nameValue.trim()));
  if (background && color && color !== background.value) changes.push(() => background.save(color));
  if (bounds && resized) changes.push(() => bounds.save(bounded ? frame : null, seen.current.bounds ?? bounds.state.version));
  if (sound && soundValue && commonSound && soundValue !== commonSound) changes.push(async () => { await sound.save(soundValue); setCommonSound(soundValue); });
  if (shared && avatars && linkContent !== undefined) {
    const patch = { ...(avatars !== shared.value.avatars && { avatars }), ...(linkContent !== shared.value.linkContent && { linkContent }),
      ...(editorsInvite !== shared.value.editorsInvite && { editorsInvite }), ...(animatorsShown !== shared.value.animatorsShown && { animatorsShown }) };
    if (Object.keys(patch).length) changes.push(() => shared.save(patch, seen.current.shared ?? shared.value.version));
  }
  const ready = changes.length > 0 && sized && (!name || Boolean(nameValue.trim()));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setError('');
    // Ce qui est déjà enregistré n’est pas renvoyé : au nouvel essai, il ne reste que ce qui a échoué.
    let done = 0;
    try {
      for (const save of changes) { await save(); done++; }
      close(true);
    } catch (failure) {
      // La personne vient de lire ce qui a changé : son prochain essai part de là.
      seen.current = {};
      setError(`${done ? t('Une partie des réglages est enregistrée. ') : ''}${failure instanceof Error ? failure.message : t('Les réglages n’ont pas pu être enregistrés.')}`);
      setBusy(false);
    }
  }

  const colorChoice = (choice: BoardBackground) => <label key={choice} className="board-settings__color" title={boardBackgrounds[choice].label}>
    <input type="radio" name="board-color" value={choice} checked={color === choice} onChange={() => edit({ background: choice })}/>
    <span className="board-settings__swatch" style={{ '--swatch': boardBackgrounds[choice].surface } as CSSProperties} aria-hidden="true"/>
    <span>{boardBackgrounds[choice].label}</span>
  </label>;
  const command = ({ label, checked, opensDialog, danger, disabled, title, run }: BoardMenuAction) => <button key={label} type="button" disabled={disabled} title={title}
    aria-haspopup={opensDialog ? 'dialog' : undefined} aria-pressed={checked} className={danger ? 'is-danger' : undefined} onClick={() => {
      if (checked !== undefined) run();
      else if (changes.length) setLeaving(() => run);
      else { close(); run(); }
    }}><span>{label}</span>{checked === undefined ? <i className="board-settings__go" aria-hidden="true"/> : <i className="board-settings__switch" aria-hidden="true"/>}</button>;

  return <Dialog title={t('Réglages du tableau')} icon="settings" wide unsaved={changes.length > 0} restoreFocus={restoreFocus} onClose={() => close()}>
    <div className="board-settings">
      <nav aria-label={t('Rubriques des réglages')}>{sections.map(label => <button key={label} type="button" aria-current={label === shown ? 'page' : undefined}
        onClick={() => { showSection(label); panel.current?.scrollTo({ top: 0 }); }}>{label}</button>)}</nav>
      <div className="board-settings__panel" role="region" aria-label={shown} ref={panel}>
        {group ? <div className="board-settings__commands">{group.items.map(items => items.filter(item => item !== false && item != null))
          .filter(items => items.length).map((items, index) => <div key={index}>{items.map(item => 'items' in item ? null : command(item))}</div>)}</div>
          : <form id="board-settings-form" onSubmit={event => void submit(event)}>
            {name && <label className="board-settings__field"><span>{t('Nom du tableau')}</span>
              <input value={nameValue} maxLength={120} required disabled={busy} onChange={event => edit({ name: event.target.value })}/></label>}
            {background && <fieldset disabled={busy}><legend>{t('Couleur du canevas')}</legend>
              <div className="board-settings__colors">{mainBackgrounds.map(colorChoice)}
                {(moreColors || color && otherBackgrounds.includes(color)) && otherBackgrounds.map(colorChoice)}</div>
              {!moreColors && !(color && otherBackgrounds.includes(color)) && <button type="button" className="text-button" onClick={() => setMoreColors(true)}>{t('Plus de couleurs')}</button>}
            </fieldset>}
            {bounds && <fieldset disabled={busy}><legend>{t('Taille du canevas')}</legend>
              <div className="board-settings__choices">
                <label><input type="radio" name="board-size" checked={!bounded} onChange={() => edit({ bounded: false })}/>{t('Infinie')}</label>
                <label><input type="radio" name="board-size" checked={bounded} onChange={() => edit({ bounded: true })}/>{t('Personnalisée')}</label>
              </div>
              {bounded && <div className="board-settings__size">
                <label>{t('Largeur')}<input type="number" min={minCanvasDimension} max={maxCanvasDimension} step={1} value={width} onChange={event => edit({ bounded: true, width: event.target.value })}/></label>
                <label>{t('Hauteur')}<input type="number" min={minCanvasDimension} max={maxCanvasDimension} step={1} value={height} onChange={event => edit({ bounded: true, height: event.target.value })}/></label>
              </div>}
              {bounded && !sized && <p className="field-hint" role="status">{t('De 320 à 60 000 par côté.')}</p>}
              {outside > 0 && <p className="field-hint" role="status">{plural(outside, 'Un objet restera en dehors.', '{count} objets resteront en dehors.', { count: outside.toLocaleString(locale) })}</p>}
            </fieldset>}
            {sound && soundValue && <div className="board-settings__field"><label htmlFor="board-settings-sound">{t('Son du minuteur')}</label>
              <div className="board-settings__sound"><select id="board-settings-sound" value={soundValue} disabled={busy} onChange={event => edit({ sound: event.target.value as TimerSound })}>
                {Object.entries(timerSounds).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}<option value="none">{t('Aucun')}</option></select>
              <button type="button" className="button button-secondary" disabled={soundValue === 'none'} onClick={() => void playTimerSound(soundValue)}><Volume2 size={16} aria-hidden="true"/>{t('Écouter')}</button></div></div>}
            {shared && <fieldset disabled={busy}><legend>{t('Avatars des visiteurs')}</legend>
              <div className="board-settings__themes">{(Object.keys(themes) as VisitorTheme[]).map(theme => <label key={theme}>
                <input type="radio" name="visitor-theme" checked={avatars === theme} onChange={() => edit({ avatars: theme })}/>{themes[theme].icon}<span>{themes[theme].label}</span></label>)}</div>
            </fieldset>}
            {shared && <label className="board-settings__check"><input type="checkbox" checked={linkContent} disabled={busy} onChange={event => edit({ linkContent: event.target.checked })}/>
              <span>{rich('Transformer les liens collés en contenu<small>Une adresse collée devient une carte. Sinon, elle reste un texte.</small>', { small: text => <small>{text}</small> })}</span></label>}
            {shared && animatorsShown !== undefined && <label className="board-settings__check"><input type="checkbox" checked={animatorsShown} disabled={busy} onChange={event => edit({ animatorsShown: event.target.checked })}/>
              <span>{t('Montrer les animateurs aux visiteurs en lecture')}<small>{t('Qui ouvre un lien en lecture voit leur nom, eux seuls, et peut suivre leur vue. Personne ne sait qui regarde.')}</small></span></label>}
            {shared && editorsInvite !== undefined && <label className="board-settings__check"><input type="checkbox" checked={editorsInvite} disabled={busy} onChange={event => edit({ editorsInvite: event.target.checked })}/>
              <span>{t('Les éditeurs peuvent inviter')}<small>{t('Au plus avec leur propre droit. Sinon, seul le propriétaire invite, et leurs liens en attente se ferment.')}</small></span></label>}
          </form>}
      </div>
      {!group && <div className="board-settings__footer">{error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" form="board-settings-form" className="button button-primary" disabled={!ready || busy}>{busy ? t('Enregistrement…') : t('Enregistrer')}</button></div>}
    </div>
    {leaving && <DiscardQuestion keep={() => setLeaving(undefined)} discard={() => { close(); leaving(); }}/>}
  </Dialog>;
}
