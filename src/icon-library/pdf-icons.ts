import type { jsPDF } from 'jspdf';

/** Une icône à tracer sur une page plutôt que dans son image : coordonnées du tableau, rotation en degrés autour de son centre. */
export type PageIcon = { id: string; d: string; color: string; x: number; y: number; side: number; angle: number;
  /** Partie montrée d’une icône recadrée. La rotation se fait alors autour de son centre. */
  clip?: { x: number; y: number; width: number; height: number } };
type Step = ['M' | 'L' | 'C', ...number[]] | ['Z'];

const operands: Readonly<Record<string, number>> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, z: 0 };

/** Tracé en coordonnées absolues, sans raccourci : ce qu’un PDF sait écrire. */
export function iconSteps(d: string): Step[] {
  const tokens = d.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)/giu) ?? [];
  const steps: Step[] = [];
  let at = 0, command = '', x = 0, y = 0, startX = 0, startY = 0, handleX = 0, handleY = 0;
  while (at < tokens.length) {
    if (/[a-z]/iu.test(tokens[at])) command = tokens[at++];
    const kind = command.toLowerCase(), count = operands[kind];
    const values = tokens.slice(at, at + count).map(Number);
    if (count === undefined || values.length < count || !values.every(Number.isFinite) || !count && steps.at(-1)?.[0] === 'Z') throw new Error('Tracé d’icône illisible.'); // hors traduction : jamais affiché.
    at += count;
    const relative = command === kind, baseX = relative ? x : 0, baseY = relative ? y : 0;
    if (kind === 'z') {
      steps.push(['Z']);
      x = handleX = startX;
      y = handleY = startY;
      continue;
    }
    if (kind === 'c' || kind === 's') {
      const [bx, by, toX, toY] = values.slice(-4).map((value, index) => value + (index % 2 ? baseY : baseX));
      const ax = kind === 's' ? 2 * x - handleX : baseX + values[0], ay = kind === 's' ? 2 * y - handleY : baseY + values[1];
      steps.push(['C', ax, ay, bx, by, toX, toY]);
      [handleX, handleY, x, y] = [bx, by, toX, toY];
      continue;
    }
    if (kind !== 'v') x = baseX + values[0];
    if (kind === 'v') y = baseY + values[0];
    else if (kind !== 'h') y = baseY + values[1];
    [handleX, handleY] = [x, y];
    steps.push([kind === 'm' ? 'M' : 'L', x, y]);
    if (kind === 'm') {
      [startX, startY] = [x, y];
      command = relative ? 'l' : 'L';
    }
  }
  return steps;
}

/** Trace des icônes sur la page en cours. `scale` : points par unité du tableau. */
export function drawPdfIcons(pdf: jsPDF, icons: Iterable<PageIcon>, origin: { x: number; y: number }, scale: number) {
  for (const { d, color, x, y, side, angle, clip } of icons) {
    const unit = side / 24, turn = angle * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
    const shown = clip ?? { x, y, width: side, height: side }, centerX = shown.x + shown.width / 2, centerY = shown.y + shown.height / 2;
    const place = (values: number[]) => values.map((_, index) => {
      const across = x + values[index - index % 2] * unit - centerX, down = y + values[index - index % 2 + 1] * unit - centerY;
      return index % 2 ? (centerY + across * sin + down * cos - origin.y) * scale : (centerX + across * cos - down * sin - origin.x) * scale;
    });
    if (clip) {
      const left = (clip.x - x) / unit, top = (clip.y - y) / unit, right = left + clip.width / unit, bottom = top + clip.height / unit;
      const [ax, ay, bx, by, cx, cy, dx, dy] = place([left, top, right, top, right, bottom, left, bottom]);
      pdf.saveGraphicsState();
      pdf.moveTo(ax, ay);
      pdf.lineTo(bx, by);
      pdf.lineTo(cx, cy);
      pdf.lineTo(dx, dy);
      pdf.close();
      pdf.clip();
      pdf.discardPath();
    }
    pdf.setLineWidth(2 * unit * scale);
    pdf.setLineCap('round');
    pdf.setLineJoin('round');
    pdf.setDrawColor(color);
    for (const [kind, ...values] of iconSteps(d)) {
      const [a, b, c, e, f, g] = place(values);
      if (kind === 'M') pdf.moveTo(a, b);
      else if (kind === 'L') pdf.lineTo(a, b);
      else if (kind === 'C') pdf.curveTo(a, b, c, e, f, g);
      else pdf.close();
    }
    pdf.stroke();
    if (clip) pdf.restoreGraphicsState();
  }
}
