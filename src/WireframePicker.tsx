import { wireframeKinds, type WireframeKind } from './wireframe-components';
import './wireframe-picker.css';
import { t } from './i18n/text.ts';

const groups = [
  { label: t('Écrans'), kinds: ['desktop', 'tablet', 'phone'] },
  { label: t('Composants'), kinds: ['button', 'field', 'checkbox', 'interactiveCheckbox', 'radio', 'tabs', 'navigation'] },
] as const satisfies ReadonlyArray<{ label: string; kinds: readonly WireframeKind[] }>;

export default function WireframePicker({ available, insert }: { available: readonly WireframeKind[]; insert: (kind: WireframeKind) => void }) {
  const shown = groups.map(({ label, kinds }) => ({ label, kinds: kinds.filter(kind => available.includes(kind)) }));
  return <div className="wireframe-picker">
    {shown.filter(({ kinds }) => kinds.length).map(({ label, kinds }) => <fieldset className="wireframe-picker__group" key={label}>
      <legend>{label}</legend>
      <div className="wireframe-picker__choices">
        {kinds.map(kind => <button key={kind} className="button button-secondary wireframe-picker__choice"
          type="button" onClick={() => insert(kind)}>
          <span className="wireframe-picker__preview" data-kind={kind === 'interactiveCheckbox' ? 'checkbox' : kind} aria-hidden="true">
            <span className="wireframe-picker__glyph"/>
          </span>
          <span>{wireframeKinds[kind]}</span>
        </button>)}
      </div>
    </fieldset>)}
  </div>;
}
