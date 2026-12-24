import { Bold, Italic, List, ListOrdered, Underline } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { boldMark, instructionBlocks, instructionContent, italicMark, underlineMark, type InstructionContent, type InstructionPiece } from './instruction-text';
import './instruction-editor.css';
import { t } from '../i18n/text.ts';

const styles = [
  { command: 'bold', label: t('Gras'), key: 'b', Icon: Bold },
  { command: 'italic', label: t('Italique'), key: 'i', Icon: Italic },
  { command: 'underline', label: t('Souligné'), key: 'u', Icon: Underline },
];
const lists = [
  { command: 'insertUnorderedList', label: t('Liste à puces'), Icon: List },
  { command: 'insertOrderedList', label: t('Liste numérotée'), Icon: ListOrdered },
];

const markOf: Record<string, number> = { B: boldMark, STRONG: boldMark, I: italicMark, EM: italicMark, U: underlineMark };
const blocks = new Set(['DIV', 'P', 'LI', 'UL', 'OL']);

function draw(root: HTMLElement, content: InstructionContent) {
  const write = (parent: HTMLElement, pieces: readonly InstructionPiece[]) => {
    for (const { text, style } of pieces) {
      let place = parent;
      for (const [tag, mark] of [['b', boldMark], ['i', italicMark], ['u', underlineMark]] as const) {
        if (style & mark) place = place.appendChild(document.createElement(tag));
      }
      place.append(text);
    }
    // Une ligne vide garde sa hauteur.
    if (!pieces.length) parent.append(document.createElement('br'));
  };
  root.replaceChildren();
  if (!content.text) return;
  for (const { kind, start, lines } of instructionBlocks(content)) {
    const parent = kind === 'text' ? root : root.appendChild(document.createElement(kind === 'bullets' ? 'ul' : 'ol'));
    if (parent instanceof HTMLOListElement && start > 1) parent.start = start;
    for (const pieces of lines) write(parent.appendChild(document.createElement(kind === 'text' ? 'div' : 'li')), pieces);
  }
}

/** Ce que montre le champ, quelle que soit la façon dont le navigateur a rangé ses lignes. */
function read(root: HTMLElement): InstructionContent {
  const lines: { prefix: string; pieces: InstructionPiece[] }[] = [];
  let line: InstructionPiece[] | undefined;
  let prefix = '';
  const open = () => {
    if (!line) {
      line = [];
      lines.push({ prefix, pieces: line });
      prefix = '';
    }
    return line;
  };
  function visit(node: Node, style: number) {
    if (node instanceof Text) {
      node.data.split('\n').forEach((text, index) => {
        if (index) { open(); line = undefined; }
        if (text) open().push({ text, style });
      });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === 'BR') { open(); line = undefined; return; }
    const { fontWeight, fontStyle, textDecorationLine } = node.style;
    const own = style | (markOf[node.tagName] ?? 0) | (fontWeight === 'bold' || Number(fontWeight) >= 600 ? boldMark : 0)
      | (fontStyle === 'italic' ? italicMark : 0) | (textDecorationLine.includes('underline') ? underlineMark : 0);
    if (!blocks.has(node.tagName)) { for (const child of node.childNodes) visit(child, own); return; }
    line = undefined;
    const before = lines.length;
    if (node.tagName === 'LI') {
      const list = node.parentElement;
      prefix = list instanceof HTMLOListElement
        ? `${list.start + [...list.children].filter(child => child.tagName === 'LI').indexOf(node)}. ` : '• ';
    }
    for (const child of node.childNodes) visit(child, own);
    if (lines.length === before && node.tagName !== 'UL' && node.tagName !== 'OL') open();
    line = undefined;
    prefix = '';
  }
  for (const child of root.childNodes) visit(child, 0);
  return instructionContent(lines);
}

/** Champ d’une consigne : gras, italique, souligné et listes. `drawn` change quand le contenu vient d’ailleurs que de la frappe. */
export default function InstructionEditor({ field, label, describedBy, content, drawn, editable, formats, onChange }: {
  field: Ref<HTMLDivElement>; label: string; describedBy: string; content: InstructionContent; drawn: number; editable: boolean;
  /** Le serveur garde gras, italique et souligné ; sinon seules les listes, écrites dans le texte, sont offertes. */
  formats: boolean; onChange: (content: InstructionContent) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const range = useRef<Range>(undefined);
  const [active, setActive] = useState<ReadonlySet<string>>(new Set());

  useLayoutEffect(() => { draw(root.current!, content); }, [drawn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const observe = () => {
      const selection = document.getSelection();
      if (!selection?.rangeCount || !root.current?.contains(selection.anchorNode)) return;
      range.current = selection.getRangeAt(0).cloneRange();
      setActive(new Set([...styles, ...lists].flatMap(({ command }) => document.queryCommandState(command) ? [command] : [])));
    };
    document.addEventListener('selectionchange', observe);
    return () => document.removeEventListener('selectionchange', observe);
  }, []);

  function run(command: string, value?: string) {
    const editor = root.current;
    if (!editor || !editable) return;
    if (document.activeElement !== editor) {
      editor.focus();
      const selection = document.getSelection();
      if (range.current && editor.contains(range.current.startContainer)) {
        selection?.removeAllRanges();
        selection?.addRange(range.current);
      }
    }
    // Obsolète dans la norme, mais seule façon commune aux trois moteurs de garder l’annulation du champ.
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand(command, false, value);
    onChange(read(editor));
    setActive(new Set([...styles, ...lists].flatMap(item => document.queryCommandState(item.command) ? [item.command] : [])));
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    const style = styles.find(({ key }) => key === event.key.toLowerCase());
    if (!style) return;
    // Sans effet quand le serveur ne garde pas la mise en forme : le navigateur ne doit pas la montrer.
    event.preventDefault();
    event.stopPropagation();
    if (formats) run(style.command);
  }

  const button = ({ command, label: name, Icon }: { command: string; label: string; Icon: typeof Bold }, shortcut?: string) =>
    <button key={command} type="button" aria-label={name} title={shortcut ? t('{name} (Ctrl+{key})', { name, key: shortcut.toUpperCase() }) : name} aria-pressed={active.has(command)}
      onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} onClick={() => run(command)}><Icon size={16} aria-hidden="true"/></button>;

  return <div className="instruction-editor">
    {editable && <div className="instruction-editor__bar" role="group" aria-label={t('Mise en forme de la consigne')}>
      {formats && styles.map(style => button(style, style.key))}
      {lists.map(list => button(list))}
    </div>}
    <div ref={element => {
      root.current = element;
      if (typeof field === 'function') field(element);
      else if (field) field.current = element;
    }} className="instruction-editor__field" role="textbox" aria-multiline="true" aria-label={label} aria-describedby={describedBy}
      aria-readonly={!editable} tabIndex={0} contentEditable={editable} suppressContentEditableWarning spellCheck
      onInput={event => onChange(read(event.currentTarget))} onKeyDown={onKeyDown}
      onPaste={event => {
        event.preventDefault();
        run('insertText', event.clipboardData.getData('text/plain').replace(/\r\n?/gu, '\n'));
      }}
      onDrop={event => event.preventDefault()}/>
  </div>;
}
