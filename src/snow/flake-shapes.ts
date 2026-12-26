import { flakeShapes, flakeSizes } from './snowfall.ts';

/** Bleu gris très pâle : il se voit sur un fond clair, et paraît blanc cassé sur un post-it ou un fond sombre. */
const ink = '#cad8ea';
const steps = 9;

/** Six branches identiques ; `branch` en trace une, vers le haut, pour un rayon de 1. */
function star(context: CanvasRenderingContext2D, branch: () => void) {
  for (let arm = 0; arm < 6; arm++) {
    context.save();
    context.rotate(arm * Math.PI / 3);
    branch();
    context.restore();
  }
}

function lines(context: CanvasRenderingContext2D, ...paths: number[][]) {
  context.beginPath();
  for (const [x = 0, y = 0, ...rest] of paths) {
    context.moveTo(x, -y);
    for (let index = 0; index < rest.length; index += 2) context.lineTo(rest[index]!, -rest[index + 1]!);
  }
  context.stroke();
}

function hexagon(context: CanvasRenderingContext2D, radius: number) {
  context.beginPath();
  for (let corner = 0; corner < 6; corner++) context.lineTo(Math.sin(corner * Math.PI / 3) * radius, -Math.cos(corner * Math.PI / 3) * radius);
  context.closePath();
}

const drawings: ((context: CanvasRenderingContext2D) => void)[] = [
  // Étoile fine
  context => star(context, () => lines(context, [0, 0, 0, .94])),
  // Étoile aux pointes en fourche
  context => star(context, () => lines(context, [0, 0, 0, .94], [-.24, .84, 0, .58, .24, .84])),
  // Six pétales pleins
  context => star(context, () => {
    context.beginPath();
    context.moveTo(0, 0);
    context.quadraticCurveTo(.34, -.5, 0, -.94);
    context.quadraticCurveTo(-.34, -.5, 0, 0);
    context.fill();
  }),
  // Fougère : deux rangs de rameaux
  context => star(context, () => lines(context, [0, 0, 0, .95], [-.3, .68, 0, .42, .3, .68], [-.18, .9, 0, .72, .18, .9])),
  // Plaque hexagonale aux six encoches
  context => {
    hexagon(context, .82);
    context.fill();
    context.globalCompositeOperation = 'destination-out';
    context.lineWidth *= .8;
    star(context, () => lines(context, [0, .26, 0, .56]));
    context.globalCompositeOperation = 'source-over';
  },
  // Cœur plein, branches courtes à losange
  context => {
    hexagon(context, .34);
    context.fill();
    star(context, () => {
      lines(context, [0, .3, 0, .7]);
      context.beginPath();
      context.moveTo(0, -.96);
      context.lineTo(.15, -.74);
      context.lineTo(0, -.52);
      context.lineTo(-.15, -.74);
      context.fill();
    });
  },
];

/**
 * Une planche où chaque dessin existe en plusieurs tailles : une petite étoile garde des branches visibles, et poser un flocon n’est qu’une copie.
 */
export function drawFlakeSheet(ratio: number) {
  const sheet = document.createElement('canvas');
  const largest = 2 * Math.ceil(flakeSizes.largest * 1.25 * ratio / 2) + 4;
  sheet.width = largest * steps;
  sheet.height = largest * flakeShapes;
  const context = sheet.getContext('2d');
  const diameter = (step: number) => flakeSizes.smallest + (flakeSizes.largest - flakeSizes.smallest) * step / (steps - 1);
  if (context) {
    context.fillStyle = context.strokeStyle = ink;
    context.lineCap = context.lineJoin = 'round';
    for (let shape = 0; shape < flakeShapes; shape++) for (let step = 0; step < steps; step++) {
      const radius = diameter(step) * 1.25 * ratio / 2;
      context.save();
      context.translate((step + .5) * largest, (shape + .5) * largest);
      context.scale(radius, radius);
      context.lineWidth = Math.max(.1, 1.1 * ratio / radius);
      drawings[shape]!(context);
      context.restore();
    }
  }
  return {
    sheet,
    /** Dessin le plus proche, au plus juste pour ne pas copier de vide, et ce qu’il faut lui appliquer pour obtenir la taille exacte. */
    sprite(shape: number, size: number, zoom: number) {
      const wanted = flakeSizes.smallest + (flakeSizes.largest - flakeSizes.smallest) * size;
      const step = Math.round(size * (steps - 1));
      const side = Math.min(largest, 2 * Math.ceil(diameter(step) * 1.25 * ratio / 2 + 1));
      return { left: step * largest + (largest - side) / 2, top: shape * largest + (largest - side) / 2, side, scale: wanted * zoom / (diameter(step) * 1.25) };
    },
  };
}
