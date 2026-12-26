import { Flag } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type Ref } from 'react';
import type { BoardVersion } from '../model';
import { datedVersionName, versionMoment } from './version-name';
import { locale, t } from '../i18n/text.ts';

const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
const thumb = 22;
const shortestName = 64;
const longestName = 190;
const dayWidth = 58;
const nowWidth = 96;

const curveHeight = 43;

/** Nombre de changements qui ont mené à chaque version, en courbe douce ; la racine carrée garde visibles les petites séances. */
function activityCurve(revisions: readonly number[], place: (index: number) => number) {
  const heights = revisions.map((revision, index) => Math.sqrt(Math.max(0, revision - (index ? revisions[index - 1] : 0))));
  // La première version résume tout ce qui la précède : elle n’écrase pas les séances suivantes.
  const highest = Math.max(...heights.slice(1));
  if (!highest || revisions.length < 2) return '';
  const points = heights.map((value, index) => ({ x: place(index), y: curveHeight - 1 - Math.min(1, value / highest) * (curveHeight - 5) }));
  const line = points.slice(1).map((point, index) => {
    const middle = (points[index].x + point.x) / 2;
    return `C${middle} ${points[index].y} ${middle} ${point.y} ${point.x} ${point.y}`;
  });
  return `M${points[0].x} ${curveHeight}V${points[0].y}${line.join('')}V${curveHeight}`;
}

/** Frise des versions, de la plus ancienne au tableau d’aujourd’hui. Le curseur natif apporte le glisser et le clavier. */
export default function VersionTimeline({ versions, position, revision, choose, ref }: {
  versions: BoardVersion[];
  position: number;
  /** Révision du tableau d’aujourd’hui : la courbe va jusqu’à lui. */
  revision?: number;
  choose: (id: string | undefined) => void;
  ref: Ref<HTMLInputElement>;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = track.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const last = versions.length;
  const place = (index: number) => last ? thumb / 2 + (width - thumb) * index / last : width - thumb / 2;
  let dayEnd = -Infinity;
  let previousDay = '';
  const marks = versions.map((version, index) => {
    const x = place(index);
    const label = day.format(new Date(version.createdAt));
    const showDay = label !== previousDay && x >= dayEnd && x + dayWidth <= width - nowWidth;
    if (showDay) { dayEnd = x + dayWidth; previousDay = label; }
    return { version, index, x, day: showDay ? label : undefined };
  });
  // Un nom s’arrête avant le drapeau suivant ; trop à l’étroit, il ne reste que le drapeau, avec le nom au survol.
  const flags = marks.filter(({ version }) => version.kind !== 'automatic')
    .map((mark, index, named) => ({ ...mark, room: Math.min(longestName, (named[index + 1]?.x ?? width) - mark.x) }));
  const current = versions[position];
  const curve = last ? activityCurve([...versions.map(version => version.revision), ...(revision === undefined ? [] : [revision])], place) : '';

  return <div className="version-timeline" ref={track}>
    {curve && width > 0 && <svg className="version-timeline-activity" viewBox={`0 0 ${width} ${curveHeight}`} preserveAspectRatio="none" aria-hidden="true"><path d={curve}/></svg>}
    <div className="version-timeline-names">
      {flags.map(({ version, index, x, room }) => <button key={version.id} type="button" className="version-timeline-flag"
        style={{ left: x, maxWidth: room }} data-current={index === position || undefined} aria-pressed={index === position}
        aria-label={t('Afficher la version {name}', { name: version.name })} title={`${version.name} · ${versionMoment(version)}`} onClick={() => choose(version.id)}>
        <Flag size={14} aria-hidden="true"/>{room >= shortestName && <span>{version.name}</span>}</button>)}
    </div>
    <div className="version-timeline-track" aria-hidden="true">
      {marks.map(({ version, x }) => <i key={version.id} style={{ left: x }} data-named={version.kind !== 'automatic' || undefined}/>)}
    </div>
    <input ref={ref} type="range" className="version-timeline-slider" min={0} max={last || 1} step={1} value={last ? position : 1} aria-label={t('Version affichée')}
      aria-valuetext={!current ? t('Tableau actuel') : current.kind === 'automatic' ? datedVersionName(current) : `${current.name}, ${versionMoment(current)}`}
      onChange={event => choose(versions[event.currentTarget.valueAsNumber]?.id)}/>
    <div className="version-timeline-days" aria-hidden="true">
      {marks.map(({ version, x, day: label }) => label && <span key={version.id} style={{ left: x }}>{label}</span>)}
      <strong data-current={position === last || undefined}>{t('Tableau actuel')}</strong>
    </div>
  </div>;
}
