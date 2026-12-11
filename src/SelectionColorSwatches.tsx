import type { CSSProperties } from 'react';

export const boardColorSwatches = [
  { value: '#bde9e1', label: 'Menthe' }, { value: '#f9e1a9', label: 'Sable' },
  { value: '#d8d2fc', label: 'Lilas' }, { value: '#f5c8d3', label: 'Rose' },
  { value: '#cbdcfa', label: 'Bleu' }, { value: '#e1ecb3', label: 'Citron' },
  { value: '#ffffff', label: 'Blanc' }, { value: '#c9d3e1', label: 'Gris' },
];

export default function SelectionColorSwatches({ activeColor, onChoose, disabled }: {
  activeColor: string | null;
  onChoose: (color: string) => void;
  disabled?: boolean;
}) {
  return <div className="selection-formatting__colors">
    {boardColorSwatches.map(({ value, label }) => <button key={value} type="button" className="selection-formatting__color"
      title={label} aria-label={`Appliquer la couleur ${label}`} aria-pressed={activeColor === value}
      style={{ '--selection-swatch': value } as CSSProperties} disabled={disabled} onClick={() => onChoose(value)}/>)}
  </div>;
}
