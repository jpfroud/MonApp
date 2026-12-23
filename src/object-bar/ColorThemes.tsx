import type { CSSProperties } from 'react';
import { stickyThemes, type StickyTheme } from '../sticky-themes';
import { useWhenReady } from './ObjectBar';

/** Thèmes de couleurs de plusieurs post-it ; le panneau reste ouvert pour en essayer un autre. */
export default function ColorThemes({ busy, choose }: { busy?: boolean; choose: (theme: StickyTheme) => void }) {
  const apply = useWhenReady(choose, { busy });
  return <div className="color-panel color-panel--themes"><div className="color-panel__own" role="group" aria-label="Thèmes de couleurs">
    <div className="color-panel__heading"><strong>Thèmes de couleurs</strong></div>
    <div className="color-themes">
      {stickyThemes.map(theme => <button key={theme.label} type="button" aria-label={`Thème ${theme.label}`} title={theme.label} onClick={() => apply(theme)}>
        <span className="color-themes__tints" aria-hidden="true">{theme.colors.map(color => <span key={color} style={{ '--swatch': color } as CSSProperties}/>)}</span>
        {theme.label}
      </button>)}
    </div>
  </div></div>;
}
