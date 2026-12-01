import { useId, type CSSProperties } from 'react';
import { brushWidth, defaultBrushPresets, resolveBrushPreset, type BrushPreset, type BrushTool } from './brush-settings';

interface BrushSettingsProps {
  tool: BrushTool;
  preset: BrushPreset;
  paletteColor: string;
  swatches: readonly { value: string; label: string }[];
  onChange: (preset: BrushPreset) => void;
}

const widthFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

export default function BrushSettings({ tool, preset, paletteColor, swatches, onChange }: BrushSettingsProps) {
  const widthId = useId();
  const { strokeWidth, color, opacity } = resolveBrushPreset(tool, preset, paletteColor);
  const widthText = `${widthFormat.format(strokeWidth)} px`;
  const settingsLabel = tool === 'pen' ? 'Réglages du crayon' : 'Réglages du surligneur';
  const defaultPreset = defaultBrushPresets[tool];

  return <section aria-label={settingsLabel} style={{ display: 'grid', gap: 12 }}>
    <div style={{ display: 'grid', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <label htmlFor={widthId}>Épaisseur du tracé</label>
        <output htmlFor={widthId} aria-hidden="true">{widthText}</output>
      </div>
      <input id={widthId} type="range" {...brushWidth} value={strokeWidth} aria-valuetext={widthText}
        style={{ width: '100%', minHeight: 28, accentColor: 'var(--accent-strong)' }}
        onChange={event => onChange({ ...preset, strokeWidth: event.currentTarget.valueAsNumber })}/>
    </div>
    <div aria-hidden="true" style={{ display: 'grid', placeItems: 'center', minHeight: 40, borderRadius: 8, background: 'var(--board-surface)' }}>
      <span style={{ width: '62%', height: strokeWidth, backgroundColor: color, opacity, borderRadius: 99 }}/>
    </div>
    <fieldset className="swatch-field" style={{ marginTop: 0 }}>
      <legend>Couleur du tracé</legend>
      <div className="swatch-grid">
        {swatches.map(swatch => {
          const selected = preset.color === swatch.value;
          return <button key={swatch.value} type="button" aria-label={swatch.label} aria-pressed={selected} title={swatch.label}
            className={`swatch${selected ? ' is-active' : ''}`} style={{ '--swatch': swatch.value } as CSSProperties}
            onClick={() => onChange({ ...preset, color: swatch.value })}/>;
        })}
      </div>
    </fieldset>
    <div className="button-row" style={{ flexWrap: 'wrap' }}>
      <button type="button" className="button button-secondary" aria-pressed={preset.color === null}
        style={preset.color === null ? { backgroundColor: 'var(--accent-surface)', borderColor: 'var(--accent-strong)' } : undefined}
        onClick={() => onChange({ ...preset, color: null })}>Couleur du tableau</button>
      <button type="button" className="button button-secondary" disabled={strokeWidth === defaultPreset.strokeWidth && preset.color === null}
        onClick={() => onChange({ ...defaultPreset })}>Réinitialiser les réglages</button>
    </div>
  </section>;
}
