import { useContext, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Link2, List, ListOrdered, Strikethrough, Type, Underline } from 'lucide-react';
import type { BoardRichTextFamily } from '../../server/board-rich-text.mjs';
import { maxObjectLinkLength, normalizeObjectLink } from '../../server/object-link.mjs';
import { inkBackdrop, inkChoices, textFamilies, type TextInkAppearance } from '../board-rich-text-marks';
import { canonicalFillColor, isAutomaticInk } from '../canvas-object-style';
import type { QueuedCommand } from '../command-queue';
import { usePressAction } from '../use-press-action';
import ColorControl from './ColorControl';
import ColorPanel from './ColorPanel';
import HighlightRow from './HighlightRow';
import { BarAction, BarGroup, BarMenu, BarPanel, useObjectBar, useWhenReady } from './ObjectBar';
import { TextEditingContext, type TextLink, type TextTarget } from './text-target';
import '../board-rich-text-fonts.css';
import { t } from '../i18n/text.ts';

const decorations = [
  { key: 'underline', label: t('Souligner'), Icon: Underline },
  { key: 'italic', label: t('Italique'), Icon: Italic },
  { key: 'strikethrough', label: t('Barrer'), Icon: Strikethrough },
] as const;

const listKinds = [
  { kind: 'bullet', label: t('Liste à puces'), Icon: List },
  { kind: 'ordered', label: t('Liste numérotée'), Icon: ListOrdered },
] as const;

/** Couleurs de texte lisibles sur le fond de l’objet. */
function InkRow({ ink, value, disabled, choose }: { ink: TextInkAppearance; value: string | boolean; disabled: boolean; choose: (color: string) => void }) {
  const press = usePressAction();
  const backdrop = inkBackdrop(ink.background, ink.surface);
  const choices = backdrop ? inkChoices(backdrop) : [];
  if (!choices.length) return null;
  // Une encre automatique n’est aucune de ces couleurs : elle suit le papier.
  const current = typeof value !== 'string' || value === 'mixed' || isAutomaticInk(value) ? undefined : canonicalFillColor(value);
  return <div className="text-format__inks" role="group" aria-label={t('Couleur du texte')}>
    {choices.map(({ label, value: color }) => <button key={label} type="button" className="color-swatch" style={{ '--swatch': color } as CSSProperties}
      aria-label={t('Appliquer la couleur {label}', { label })} title={label} aria-pressed={current === color} aria-disabled={disabled || undefined}
      {...press(() => choose(color), disabled)}/>)}
  </div>;
}

/** Toutes les couleurs du texte d’un post-it, dans le même panneau : palette, couleurs personnelles et encre automatique. */
function MoreInks({ value, disabled, choose }: { value: string | boolean; disabled: boolean; choose: (color: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const pick = (color: string | null) => {
    // Un clic laisse le clavier dans le texte ; seul un choix fait au clavier revient au bouton.
    if (surface.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
    setOpen(false);
    choose(color);
  };
  return <div className="text-format__more">
    <button ref={trigger} type="button" className="text-format__font" aria-expanded={open} aria-disabled={disabled || undefined}
      onClick={() => { if (!disabled) setOpen(!open); }}>{t('Plus de couleurs')}</button>
    {open && <div ref={surface} role="group" aria-label={t('Toutes les couleurs du texte')} data-panel-step onKeyDown={event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }}>
      <ColorPanel value={value === 'mixed' ? null : typeof value === 'string' ? value : ''} disabled={disabled}
        automatic={{ label: t('Automatique'), active: typeof value === 'string' && isAutomaticInk(value), choose: () => pick(null) }} choose={pick}/>
    </div>}
  </div>;
}

/** `whole` : règle l’objet entier, que d’autres personnes peuvent modifier en même temps. */
function FormatPanel({ target, whole, inks, description }: { target: TextTarget; whole: boolean; inks: boolean; description?: string }) {
  const press = usePressAction();
  const { disabled, busy } = target;
  const apply = useWhenReady(target.apply, { busy, disabled });
  const bar = useObjectBar();
  const untouched = useRef<QueuedCommand['lost']>(undefined);
  /** Une bascule compare avec ce que la personne voyait en appuyant. */
  const pressToggle = (run: () => void) => press<QueuedCommand['lost']>(lost => { untouched.current = lost; run(); }, disabled, () => whole ? bar.untouched?.() : undefined);
  const toggle = useWhenReady((key: (typeof decorations)[number]['key']) => target.apply({ [key]: target.value(key) !== true }), { busy, disabled, toggles: whole, pressed: untouched });
  const toggleList = useWhenReady((kind: (typeof listKinds)[number]['kind']) => target.lists?.toggle(kind), { busy, disabled, toggles: whole, pressed: untouched });
  const family = target.value('family');
  const marks = decorations.filter(({ key }) => target.supports(key));
  const changed = marks.some(({ key }) => target.value(key)) || Boolean(family) && family !== 'sans'
    || target.supports('highlight') && Boolean(target.value('highlight'));
  return <BarPanel id="text-format" label={t('Format du texte')} icon={<Type size={17} aria-hidden="true"/>} disabled={disabled} description={description}
    className={changed ? 'object-bar__button--set' : ''} panelClass="text-format" keepsObject>
    {target.supports('family') && <div className="text-format__fonts" role="group" aria-label={t('Police')}>
      {textFamilies.map(({ value, label }) => {
        const active = family === value || !family && value === 'sans';
        return <button key={value} type="button" className={`text-format__font text-format__font--${value}`} aria-pressed={active}
          aria-disabled={disabled || undefined} {...press(() => apply({ family: value as BoardRichTextFamily }), disabled)}>{label}</button>;
      })}
    </div>}
    {marks.length > 0 && <div className="text-format__marks" role="group" aria-label={t('Style')}>
      {marks.map(({ key, label, Icon }) => {
        const state = target.value(key);
        return <button key={key} type="button" className="object-bar__button" aria-label={label} title={label}
          aria-pressed={state === 'mixed' ? 'mixed' : state === true} aria-disabled={disabled || undefined}
          {...pressToggle(() => toggle(key))}><Icon size={17} aria-hidden="true"/></button>;
      })}
    </div>}
    {target.lists && <div className="text-format__marks" role="group" aria-label={t('Listes')}>
      {listKinds.map(({ kind, label, Icon }) => <button key={kind} type="button" className="object-bar__button" aria-label={label} title={label}
        aria-pressed={target.lists?.state(kind)} aria-disabled={disabled || undefined}
        {...pressToggle(() => toggleList(kind))}><Icon size={17} aria-hidden="true"/></button>)}
    </div>}
    {target.supports('highlight') && <HighlightRow value={target.value('highlight')} disabled={disabled} choose={highlight => apply({ highlight })}/>}
    {inks && target.ink && target.supports('color') && <InkRow ink={target.ink} value={target.value('color')} disabled={disabled} choose={color => apply({ color })}/>}
    {inks && target.supports('color') && <MoreInks value={target.value('color')} disabled={disabled} choose={color => apply({ color })}/>}
  </BarPanel>;
}

function completeAddress(value: string) {
  const address = value.trim();
  return normalizeObjectLink(address) ?? (/^[^\s:/?#]+\.[^\s]+$/u.test(address) ? normalizeObjectLink(`https://${address}`) : undefined);
}

function LinkForm({ link, close }: { link: TextLink; close: () => void }) {
  const { leave } = useObjectBar();
  // Le passage observé à l’ouverture reste celui qui reçoit le lien.
  const [source] = useState(link);
  const [address, setAddress] = useState(link.address);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  async function save(remove: boolean) {
    if (saving) return;
    const href = remove ? null : completeAddress(address);
    if (href === undefined) { setError(t('Saisissez une adresse HTTP ou HTTPS complète.')); return; }
    // Les boutons se désactivent pendant l’écriture : le champ, en lecture seule, garde le clavier.
    field.current?.focus({ preventScroll: true });
    setSaving(true);
    setError('');
    const refusal = await source.save(href);
    // Panneau fermé pendant l’attente : la personne travaille déjà ailleurs.
    if (!field.current) return;
    setSaving(false);
    if (refusal) { setError(refusal); return; }
    close();
    leave();
  }

  return <form className="text-link" aria-label={t('Modifier le lien du texte')} onSubmit={event => { event.preventDefault(); void save(false); }}>
    <label>{t('Adresse du lien')}<input ref={field} data-autofocus type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://"
      maxLength={maxObjectLinkLength} readOnly={saving} value={address} onChange={event => { setAddress(event.currentTarget.value); setError(''); }}/></label>
    {error && <p role="alert">{error}</p>}
    <div className="text-link__actions">
      {source.removable && <button type="button" className="button button-secondary" disabled={saving} onClick={() => void save(true)}>{t('Retirer le lien')}</button>}
      <button type="submit" className="button button-primary" disabled={saving || !address.trim()}>{t('Appliquer')}</button>
    </div>
  </form>;
}

export function AlignControl({ value, busy, disabled, change }: {
  value: 'left' | 'center' | 'right' | null;
  busy?: boolean;
  disabled?: boolean;
  change: (value: 'left' | 'center' | 'right') => void;
}) {
  const options = [
    ['left', t('Aligner le texte à gauche'), AlignLeft], ['center', t('Centrer le texte'), AlignCenter], ['right', t('Aligner le texte à droite'), AlignRight],
  ] as const;
  const Current = value === 'left' ? AlignLeft : value === 'right' ? AlignRight : AlignCenter;
  return <BarMenu id="text-align" label={t('Alignement du texte')} inline icon={<Current size={17} aria-hidden="true"/>} busy={busy} disabled={disabled}
    choices={options.map(([align, label, Icon]) => ({ label, icon: <Icon size={17} aria-hidden="true"/>, checked: value === align,
      run: () => { if (value !== align) change(align); } }))}/>;
}

/** Commandes du texte : elles visent le passage en cours de saisie, sinon tout le libellé. */
export function TextControls({ objectId, whole, size, ink, align, description }: {
  objectId?: string;
  whole?: TextTarget;
  size?: ReactNode;
  /** Couleur de base du libellé, nulle si elle varie ; absente, les encres lisibles rejoignent le format du texte. */
  ink?: string | null;
  align?: ReactNode;
  description?: string;
}) {
  const editing = useContext(TextEditingContext);
  const target = editing && editing.objectId === objectId && editing.target ? editing.target : whole;
  const bold = target?.supports('bold') ? target.value('bold') : undefined;
  const color = target?.value('color');
  const automatic = typeof color === 'string' && isAutomaticInk(color);
  const adapt = useWhenReady(() => { if (!automatic) target?.apply({ color: null }); }, { busy: target?.busy, disabled: target?.disabled });
  return <>
    {size && <BarGroup>{size}</BarGroup>}
    <BarGroup>
      {target && (['family', 'underline', 'italic', 'strikethrough'] as const).some(target.supports)
        && <FormatPanel target={target} whole={target === whole} inks={ink === undefined} description={description}/>}
      {target && bold !== undefined && <BarAction label={t('Gras')} shortcut="Control+B Meta+B" icon={<Bold size={17} strokeWidth={2.6} aria-hidden="true"/>}
        pressed={bold === 'mixed' ? 'mixed' : bold === true} toggles={target === whole} busy={target.busy} disabled={target.disabled} description={description}
        run={() => target.apply({ bold: bold !== true })}/>}
      {target?.link && <BarPanel id="text-link" label={t('Lien du texte')} hint={target.link.address ? t('Modifier le lien') : t('Créer un lien')}
        icon={<Link2 size={17} aria-hidden="true"/>} className={target.link.address ? 'object-bar__button--set' : ''} disabled={target.link.disabled}
        description={target.link.disabled && !target.disabled ? t('Sélectionnez le texte à lier.') : undefined}>
        {close => <LinkForm link={target.link!} close={close}/>}
      </BarPanel>}
      {target && ink !== undefined && target.supports('color') && <ColorControl id="text-ink" label={t('Couleur du texte')} kind="ink"
        busy={target.busy} disabled={target.disabled} value={color === 'mixed' ? null : typeof color === 'string' && !automatic ? color : ink}
        automatic={{ label: t('Automatique'), active: automatic, choose: () => adapt() }}
        choose={value => target.apply({ color: value })}/>}
      {align}
    </BarGroup>
  </>;
}
