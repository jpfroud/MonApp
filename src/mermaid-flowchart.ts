import { t } from './i18n/text.ts';
export type MermaidDirection = 'TB' | 'BT' | 'LR' | 'RL';

export interface MermaidNode {
  id: string;
  label: string;
  shape: 'rect' | 'rounded' | 'diamond' | 'ellipse';
}

export interface MermaidEdge {
  from: string;
  to: string;
  label?: string;
  style: 'arrow' | 'plain' | 'dashed' | 'thick';
}

export interface MermaidFlowchart {
  direction: MermaidDirection;
  nodes: MermaidNode[];
  edges: MermaidEdge[];
}

export const mermaidSourceLimit = 64 * 1024;
export const mermaidLabelLimit = 240;
export const boardDiagramLimit = 200;
const nodeLimit = 200;
const edgeLimit = 300;

const unsupportedShapes = ['[[', '[(', '[/', '[\\', '([', '(((', '{{'];

const shapes = [
  { open: '((', close: '))', shape: 'ellipse' },
  { open: '[', close: ']', shape: 'rect' },
  { open: '(', close: ')', shape: 'rounded' },
  { open: '{', close: '}', shape: 'diamond' },
] as const;

const links = [
  { mark: '-->', style: 'arrow' },
  { mark: '---', style: 'plain' },
  { mark: '-.->', style: 'dashed' },
  { mark: '==>', style: 'thick' },
] as const;

const unsupported = new Set(['subgraph', 'end', 'direction', 'click', 'style', 'linkStyle', 'class', 'classDef', 'accTitle', 'accDescr']);

function fail(line: number, message: string): never {
  throw new Error(t('Ligne {line} — {message}', { line, message }));
}

export function isMermaidLabelCodePoint(code: number) {
  return code === 9 || code === 10 || code === 13 || Number.isInteger(code) && code >= 32 && code <= 0x10ffff
    && (code < 0xd800 || code > 0xdfff) && code !== 0xfffe && code !== 0xffff;
}

class FlowchartReader {
  private readonly source: string;
  private offset = 0;
  private line = 1;
  private readonly nodes = new Map<string, MermaidNode>();
  private readonly edges: MermaidEdge[] = [];
  private readonly header = /(?:flowchart|graph)[^\S\n]+(TB|TD|BT|LR|RL)/y;
  private readonly id = /[\p{L}\p{N}_][\p{L}\p{N}\p{M}_.]*(?:-[\p{L}\p{N}_][\p{L}\p{N}\p{M}_.]*)*/uy;

  constructor(source: string) { this.source = source; }

  read(): MermaidFlowchart {
    this.skipStatements();
    const direction = this.match(this.header)?.[1];
    this.skipInlineSpace();
    if (!direction || !this.statementEnd()) fail(this.line, t('Indiquez graph ou flowchart suivi de TB, TD, BT, LR ou RL.'));
    this.skipStatements();
    while (!this.done()) {
      this.readChain();
      this.skipStatements();
    }
    if (!this.nodes.size) fail(this.line, t('Ajoutez au moins un nœud au diagramme.'));
    return { direction: direction === 'TD' ? 'TB' : direction as MermaidDirection,
      nodes: [...this.nodes.values()], edges: this.edges };
  }

  private readChain() {
    let from = this.readNode();
    while (!this.statementEnd()) {
      const line = this.line;
      const link = links.find(({ mark }) => this.at(mark));
      if (!link) fail(line, t('Syntaxe inconnue après le nœud. Utilisez -->, ---, -.-> ou ==>.'));
      if (this.edges.length === edgeLimit) fail(line, t('Le diagramme dépasse {edgeLimit} liens.', { edgeLimit }));
      this.offset += link.mark.length;
      this.skipInlineSpace();
      const label = this.take('|') ? this.readLabel('|') : undefined;
      const to = this.readNode();
      this.edges.push({ from, to, style: link.style, ...(label !== undefined && { label }) });
      from = to;
    }
  }

  private readNode() {
    this.skipInlineSpace();
    const line = this.line;
    const id = this.match(this.id)?.[0];
    if (!id) fail(line, t('Un identifiant de nœud est attendu.'));
    if (unsupported.has(id)) fail(line, t('Cette instruction Mermaid est indisponible dans cet import.'));
    const existing = this.nodes.has(id);
    if (!existing && this.nodes.size === nodeLimit) fail(line, t('Le diagramme dépasse {nodeLimit} nœuds.', { nodeLimit }));

    this.skipInlineSpace();
    if (unsupportedShapes.some(open => this.at(open))) fail(line, t('Cette forme de nœud Mermaid est indisponible dans cet import.'));
    const shape = shapes.find(({ open }) => this.at(open));
    if (shape) {
      this.offset += shape.open.length;
      this.nodes.set(id, { id, label: this.readLabel(shape.close), shape: shape.shape });
      this.skipInlineSpace();
    } else if (!existing) {
      this.nodes.set(id, { id, label: this.checkLabel(id, line), shape: 'rect' });
    }
    return id;
  }

  private readLabel(close: string) {
    this.skipInlineSpace();
    const line = this.line;
    const quoted = this.take('"');
    const start = this.offset;
    const end = quoted ? '"' : close;
    while (!this.done() && !this.at(end)) {
      if (quoted && (this.at('\\"') || this.at('\\\\'))) this.offset += 2;
      else this.advance();
    }
    const text = this.source.slice(start, this.offset);
    if (quoted) {
      if (!this.take('"')) fail(line, t('Fermez les guillemets du libellé.'));
      this.skipInlineSpace();
    }
    if (!this.take(close)) fail(line, t('Le libellé doit se terminer par {close}.', { close }));
    // Decode once, after finding both delimiters. An encoded token stays label text.
    const label = (quoted ? text : text.trim()).replace(/#([0-9]+);/gu, (entity, number) => {
      const code = Number(number);
      return isMermaidLabelCodePoint(code) ? String.fromCodePoint(code) : entity;
    });
    return this.checkLabel(label, line);
  }

  private checkLabel(label: string, line: number) {
    if ([...label].length > mermaidLabelLimit) fail(line, t('Un libellé ne peut pas dépasser {mermaidLabelLimit} caractères.', { mermaidLabelLimit }));
    return label;
  }

  private skipStatements() {
    for (;;) {
      this.skipInlineSpace();
      if (this.at('%%{')) fail(this.line, t('Les directives Mermaid sont indisponibles dans cet import.'));
      if (this.at('%%')) {
        const newline = this.source.indexOf('\n', this.offset);
        this.offset = newline < 0 ? this.source.length : newline;
      } else if (this.at('\n') || this.at(';')) this.advance();
      else return;
    }
  }

  private skipInlineSpace() {
    while (!this.done() && /[^\S\n]/u.test(this.source[this.offset])) this.offset++;
  }

  private statementEnd() {
    return this.done() || this.at('\n') || this.at(';') || this.at('%%');
  }

  private at(text: string) { return this.source.startsWith(text, this.offset); }
  private done() { return this.offset >= this.source.length; }
  private advance() { if (this.source[this.offset++] === '\n') this.line++; }

  private take(token: string) {
    if (!this.at(token)) return false;
    this.offset += token.length;
    return true;
  }

  private match(pattern: RegExp) {
    pattern.lastIndex = this.offset;
    const result = pattern.exec(this.source);
    if (result) this.offset = pattern.lastIndex;
    return result;
  }
}

export function parseMermaidFlowchart(source: string): MermaidFlowchart {
  if (source.length > mermaidSourceLimit || new TextEncoder().encode(source).byteLength > mermaidSourceLimit) {
    fail(1, t('Le texte dépasse la limite de 64 Kio.'));
  }
  return new FlowchartReader(source.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')).read();
}
