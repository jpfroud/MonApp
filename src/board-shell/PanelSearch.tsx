import { Search, X } from 'lucide-react';
import { useRef, type KeyboardEvent, type Ref } from 'react';
import { plainWords } from '../plain-words';
import { t } from '../i18n/text.ts';

export default function PanelSearch({ label, placeholder, value, change, onKeyDown, ref }: {
  label: string;
  placeholder: string;
  value: string;
  change: (value: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  ref?: Ref<HTMLInputElement>;
}) {
  const root = useRef<HTMLDivElement>(null);
  return <div className="tool-panel__search" ref={root}>
    <Search size={16} aria-hidden="true"/>
    <input ref={ref} type="search" aria-label={label} placeholder={placeholder} value={value}
      onChange={event => change(event.target.value)} onKeyDown={event => {
        if (!event.nativeEvent.isComposing) onKeyDown?.(event);
      }}/>
    {value && <button type="button" className="icon-button" aria-label={t('Effacer la recherche')} onClick={() => {
      change('');
      root.current?.querySelector('input')?.focus();
    }}><X size={15} aria-hidden="true"/></button>}
  </div>;
}

export function matchesSearch(text: string, query: string) {
  const words = plainWords(query).split(/\s+/u).filter(Boolean);
  const target = plainWords(text);
  return words.every(word => target.includes(word));
}
