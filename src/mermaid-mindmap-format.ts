export const mermaidMindmapDepthLimit = 12;

// The double-parenthesis form must precede the single-parenthesis form when parsing.
export const mermaidMindmapForms = [
  { open: '((', close: '))', shape: 'ellipse', boardShape: 'ellipse' },
  { open: '[', close: ']', shape: 'rect', boardShape: 'rectangle' },
  { open: '(', close: ')', shape: 'rounded', boardShape: 'rounded-rectangle' },
] as const;
