import { wireframeKinds, type WireframeKind } from './wireframe-components';
import './wireframe-picker.css';

const groups = [
  { label: 'Écrans', kinds: ['desktop', 'tablet', 'phone'] },
  { label: 'Composants', kinds: ['button', 'field', 'checkbox', 'interactiveCheckbox', 'radio', 'tabs', 'navigation'] },
] as const satisfies ReadonlyArray<{ label: string; kinds: readonly WireframeKind[] }>;

export default function WireframePicker({ insert }: { insert: (kind: WireframeKind) => void }) {
  return <div className="wireframe-picker">
    {groups.map(({ label, kinds }) => <fieldset className="wireframe-picker__group" key={label}>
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
