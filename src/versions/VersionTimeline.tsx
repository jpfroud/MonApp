import { Flag } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type Ref } from 'react';
import type { BoardVersion } from '../model';

const moment = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'short' });
export const versionMoment = (version: BoardVersion) => moment.format(new Date(version.createdAt));
const thumb = 22;
const shortestName = 64;
const longestName = 190;
const dayWidth = 58;
const nowWidth = 96;

/** Frise des versions, de la plus ancienne au tableau d’aujourd’hui. Le curseur natif apporte le glisser et le clavier. */
export default function VersionTimeline({ versions, position, choose, ref }: {
  versions: BoardVersion[];
  position: number;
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

  return <div className="version-timeline" ref={track}>
    <div className="version-timeline-names">
      {flags.map(({ version, index, x, room }) => <button key={version.id} type="button" className="version-timeline-flag"
        style={{ left: x, maxWidth: room }} data-current={index === position || undefined} aria-pressed={index === position}
        aria-label={`Afficher la version ${version.name}`} title={`${version.name} · ${versionMoment(version)}`} onClick={() => choose(version.id)}>
        <Flag size={14} aria-hidden="true"/>{room >= shortestName && <span>{version.name}</span>}</button>)}
    </div>
    <div className="version-timeline-track" aria-hidden="true">
      {marks.map(({ version, x }) => <i key={version.id} style={{ left: x }} data-named={version.kind !== 'automatic' || undefined}/>)}
    </div>
    <input ref={ref} type="range" className="version-timeline-slider" min={0} max={last || 1} step={1} value={last ? position : 1} aria-label="Version affichée"
      aria-valuetext={current ? `${current.name}, ${versionMoment(current)}` : 'Tableau actuel'}
      onChange={event => choose(versions[event.currentTarget.valueAsNumber]?.id)}/>
    <div className="version-timeline-days" aria-hidden="true">
      {marks.map(({ version, x, day: label }) => label && <span key={version.id} style={{ left: x }}>{label}</span>)}
      <strong data-current={position === last || undefined}>Tableau actuel</strong>
    </div>
  </div>;
}
