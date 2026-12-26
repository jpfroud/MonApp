import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { GripVertical, Pencil, Plus, Trash2 } from 'lucide-react';
import ColorEditor from '../object-bar/ColorEditor';
import '../object-bar/color-panel.css';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from './shared';
import { t } from '../i18n/text.ts';

const limit = 24;
type Palette = { colors: string[]; revision: number };

function moved(colors: string[], from: number, to: number) {
  const next = [...colors];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Les couleurs que tous les tableaux de l’espace proposent, dans l’ordre choisi ici. */
export default function SpaceColorSettings({ path, accountId, open }: { path: string; accountId: string; open: boolean }) {
  const { data, failure, refresh } = useRead<Palette>(path, 'palette', accountId, open);
  // La réponse à l’enregistrement prévaut tant que la relecture n’est pas arrivée.
  const [written, setWritten] = useState<Palette>();
  const palette = data && written && written.revision > data.revision ? written : data;
  // Une saisie en cours survit à une relecture, sauf si quelqu’un a changé les couleurs entre-temps.
  const [draft, setDraft] = useState<Palette>();
  const [opened, setEditing] = useState<{ color?: string; revision: number }>();
  const [drag, setDrag] = useState<{ from: number; to: number }>();
  const [message, setMessage] = useState('');
  const action = useAction();
  const hint = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const focus = useRef('');
  // Une teinte en cours de réglage suit la même règle : la liste qu’elle visait n’est plus là.
  const editing = opened && opened.revision === palette?.revision ? opened : undefined;
  const outdated = Boolean(palette && [draft, opened].some(entry => entry && entry.revision !== palette.revision));
  const colors = (draft && draft.revision === palette?.revision ? draft : palette)?.colors ?? [];
  const dirty = Boolean(palette && colors.join() !== palette.colors.join());
  const full = colors.length >= limit;

  // Une ligne déplacée ou retirée perd le focus : il suit la couleur, ou revient à « Ajouter ».
  useLayoutEffect(() => {
    if (!focus.current) return;
    const target = list.current?.querySelector<HTMLElement>(`[data-focus="${focus.current}"]`) ?? add.current;
    focus.current = '';
    target?.focus({ preventScroll: true });
  });

  function change(next: string[], said: string) {
    if (!palette) return;
    setDraft({ colors: next, revision: palette.revision });
    setEditing(undefined);
    setMessage(said);
  }
  function move(from: number, to: number, control: string) {
    if (from === to || to < 0 || to >= colors.length) return;
    focus.current = `${control}:${colors[from]}`;
    change(moved(colors, from, to), t('{color} : position {number} sur {count}.', { color: colors[from], number: to + 1, count: colors.length }));
  }
  function closeEditor(at?: string) {
    focus.current = at ? `edit:${at}` : 'add';
    setEditing(undefined);
  }
  /** Rang visé sous le pointeur : la ligne dont il a passé le milieu. */
  function rankAt(event: PointerEvent, from: number) {
    const rows = [...(list.current?.children ?? [])].map(row => row.getBoundingClientRect());
    const above = rows.filter((row, index) => index !== from && event.clientY > row.top + row.height / 2).length;
    return Math.min(above, colors.length - 1);
  }

  return <SettingsBlock title={t('Couleurs de l’espace')} titleRef={title}>
    <p className="workspace-help">{t('Elles apparaissent avant « Mes couleurs » dans les sélecteurs des tableaux de l’espace. Retirer une couleur ne change pas les objets qui la portent.')}</p>
    <Feedback error={action.error || (failure?.message ?? '')} refresh={refresh}/>
    {!palette && !failure && <p className="workspace-help" role="status">{t('Chargement…')}</p>}
    {palette && <div className="admin-colors">
      {outdated && <p className="workspace-help" role="status">{t('Les couleurs ont changé. Vérifiez-les avant de les modifier de nouveau.')}</p>}
      {colors.length > 0 ? <ol ref={list} className="admin-color-list" aria-label={t('Couleurs, dans l’ordre des sélecteurs')}>
        {colors.map((color, index) => <li key={color} data-dragged={drag?.from === index || undefined}
          data-drop={drag && drag.to !== drag.from && drag.to === index ? drag.to < drag.from ? 'before' : 'after' : undefined}>
          <span className="admin-color-grip" title={t('Glisser pour ranger')} aria-hidden="true"
            onPointerDown={event => {
              if (!event.isPrimary || event.button !== 0 || action.busy || editing) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ from: index, to: index });
            }}
            onPointerMove={event => {
              if (!drag) return;
              const to = rankAt(event, index);
              if (to !== drag.to) setDrag({ from: index, to });
            }}
            onPointerUp={event => {
              if (!drag) return;
              setDrag(undefined);
              move(index, rankAt(event, index), 'edit');
            }}
            onLostPointerCapture={() => setDrag(undefined)}><GripVertical size={18}/></span>
          <span className="admin-color-sample" style={{ '--swatch': color } as CSSProperties} aria-hidden="true"/>
          <code>{color}</code>
          <button type="button" className="button button-secondary" data-focus={`up:${color}`} aria-label={t('Monter {color}', { color })} disabled={action.busy || Boolean(editing)}
            aria-disabled={index === 0} onClick={() => move(index, index - 1, 'up')}>↑</button>
          <button type="button" className="button button-secondary" data-focus={`down:${color}`} aria-label={t('Descendre {color}', { color })} disabled={action.busy || Boolean(editing)}
            aria-disabled={index === colors.length - 1} onClick={() => move(index, index + 1, 'down')}>↓</button>
          <button type="button" className="button button-secondary" data-focus={`edit:${color}`} aria-label={t('Modifier {color}', { color })} title={t('Modifier')} disabled={action.busy || Boolean(editing)}
            onClick={() => setEditing({ color, revision: palette.revision })}><Pencil size={16} aria-hidden="true"/></button>
          <button type="button" className="button button-secondary" aria-label={t('Retirer {color}', { color })} title={t('Retirer')} disabled={action.busy || Boolean(editing)}
            onClick={() => {
              const next = colors.filter(entry => entry !== color);
              focus.current = next.length ? `edit:${next[Math.min(index, next.length - 1)]}` : 'add';
              change(next, t('{color} retirée.', { color }));
            }}><Trash2 size={16} aria-hidden="true"/></button>
        </li>)}
      </ol> : <p className="workspace-help">{t('Aucune couleur pour le moment.')}</p>}
      {editing ? <div className="admin-color-editor"><ColorEditor key={editing.color ?? ''} initial={editing.color ?? ''} title={editing.color ? t('Modifier la couleur') : t('Nouvelle couleur')}
        action={editing.color ? t('Modifier') : t('Ajouter')} cancel={() => closeEditor(editing.color)}
        refused={next => next !== editing.color && colors.includes(next) ? t('Cette couleur figure déjà dans la liste.') : undefined}
        submit={next => {
          if (editing.color) change(colors.map(color => color === editing.color ? next : color), t('{next} remplace {color}.', { next, color: editing.color }));
          else change([...colors, next], t('{next} ajoutée.', { next }));
          closeEditor(next);
        }}/></div>
        : <button ref={add} type="button" className="button button-secondary workspace-fit" aria-describedby={full ? hint : undefined} disabled={full || action.busy}
          onClick={() => setEditing({ revision: palette.revision })}><Plus size={16} aria-hidden="true"/>{t('Ajouter une couleur')}</button>}
      {full && <p id={hint} className="workspace-help">{t('L’espace a atteint {limit} couleurs.', { limit })}</p>}
      <p className={dirty || message === t('Couleurs enregistrées.') ? 'workspace-help' : 'sr-only'} role="status">{message}</p>
      <button type="button" className="button button-primary workspace-fit" disabled={!dirty || action.busy || Boolean(editing)}
        onClick={() => void action.run(signal => accountRequest(accountId)<{ palette: Palette }>(path, signal, 'PUT', { colors, revision: palette.revision }),
          result => { setWritten(result.palette); setDraft(undefined); setMessage(t('Couleurs enregistrées.')); title.current?.focus({ preventScroll: true }); }).then(refresh)}>{t('Enregistrer')}</button>
    </div>}
  </SettingsBlock>;
}
