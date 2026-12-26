import { boardCoverHeight, boardCoverWidth } from './board-cover-preview.ts';
import { encodeCanvas } from './encode-canvas.ts';
import { t } from './i18n/text.ts';

export const boardCoverPresets = [
  { id: 'workshop', label: t('Atelier'), colors: ['#f8f0df', '#afe9dc', '#006e6c'] },
  { id: 'journey', label: t('Parcours'), colors: ['#e8f1fd', '#f6ce89', '#254773'] },
  { id: 'dependencies', label: t('Dépendances'), colors: ['#e5f4f1', '#a6d4d6', '#284e57'] },
  { id: 'ideas', label: t('Idées'), colors: ['#f2eafd', '#f4baa6', '#5b3b83'] },
  { id: 'team', label: t('Équipe'), colors: ['#faedf1', '#e3d8f7', '#7a3a60'] },
  { id: 'roadmap', label: t('Feuille de route'), colors: ['#eaf5ee', '#b9ddd5', '#264b43'] },
] as const;

type Preset = (typeof boardCoverPresets)[number];
type Paint = (context: CanvasRenderingContext2D, colors: Preset['colors']) => void;
type Point = readonly [number, number];

const paper = '#fffdf8';
const warm = '#e99273';

function plate(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number, color: string) {
  context.fillStyle = color;
  context.beginPath();
  context.roundRect(x, y, w, h, radius);
  context.fill();
}

function dot(context: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  context.fillStyle = color;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
}

function line(context: CanvasRenderingContext2D, points: readonly Point[], color: string, weight = 3) {
  const [start, ...rest] = points;
  context.strokeStyle = color;
  context.lineWidth = weight;
  context.beginPath();
  context.moveTo(...start);
  for (const point of rest) context.lineTo(...point);
  context.stroke();
}

const workshop: Paint = (context, [surface, tint, ink]) => {
  plate(context, 73, 44, 334, 182, 22, paper);
  plate(context, 93, 65, 194, 142, 10, tint);
  plate(context, 304, 65, 82, 142, 10, surface);
  for (const [x, y, tilt, color, marks] of [
    [156, 122, -0.15, ink, paper], [220, 155, 0.13, '#ffdc9c', ink],
    [346, 115, 0.12, warm, '#492940'], [347, 170, -0.12, '#cfc1ec', '#4f386c'],
  ] as const) {
    context.save();
    context.translate(x, y);
    context.rotate(tilt);
    plate(context, -33, -30, 66, 60, 7, color);
    line(context, [[-18, -9], [17, -9]], marks, 3);
    line(context, [[-18, 1], [9, 1]], marks, 3);
    context.restore();
  }
};

const journey: Paint = (context, [, tint, ink]) => {
  plate(context, 54, 44, 372, 182, 22, '#f8fbff');
  context.strokeStyle = '#a0b9db';
  context.lineWidth = 12;
  context.beginPath();
  context.moveTo(94, 173);
  context.bezierCurveTo(143, 171, 124, 98, 180, 98);
  context.bezierCurveTo(240, 98, 218, 174, 274, 174);
  context.bezierCurveTo(330, 174, 324, 91, 385, 91);
  context.stroke();
  for (const [x, y, color] of [[94, 173, ink], [180, 98, tint], [274, 174, tint], [385, 91, ink]] as const) {
    dot(context, x, y, 20, color);
    dot(context, x, y, 6, color === ink ? paper : ink);
  }
  line(context, [[88, 127], [88, 119], [119, 119]], ink, 3);
  line(context, [[334, 171], [356, 171], [356, 150]], ink, 3);
};

const dependencies: Paint = (context, [, tint, ink]) => {
  plate(context, 57, 45, 366, 180, 20, paper);
  for (const [x, y] of [[86, 72], [86, 198], [394, 72], [394, 198]] as const) dot(context, x, y, 4, tint);
  line(context, [[147, 135], [190, 135], [190, 88], [240, 88], [240, 181], [320, 181]], ink, 4);
  line(context, [[190, 135], [320, 135], [320, 88], [350, 88]], ink, 4);
  line(context, [[340, 81], [350, 88], [340, 95]], ink, 3);
  plate(context, 92, 111, 72, 48, 11, ink);
  plate(context, 213, 67, 57, 42, 9, tint);
  plate(context, 294, 160, 58, 42, 9, tint);
  plate(context, 354, 66, 45, 44, 10, '#ffc58e');
  dot(context, 127, 135, 6, paper);
  dot(context, 242, 88, 5, ink);
  dot(context, 323, 181, 5, ink);
};

const ideas: Paint = (context, [, tint, ink]) => {
  context.strokeStyle = '#c5b0df';
  context.lineWidth = 3;
  context.beginPath();
  context.ellipse(240, 135, 139, 66, -0.37, 0, Math.PI * 2);
  context.stroke();
  context.beginPath();
  context.ellipse(240, 135, 139, 66, 0.37, 0, Math.PI * 2);
  context.stroke();
  dot(context, 240, 125, 55, ink);
  context.fillStyle = tint;
  context.beginPath();
  context.arc(240, 116, 23, 0, Math.PI * 2);
  context.fill();
  plate(context, 228, 125, 24, 26, 6, tint);
  line(context, [[232, 157], [248, 157]], paper, 4);
  for (const [x, y, radius, color] of [[126, 90, 12, '#006e6c'], [343, 78, 9, tint], [352, 185, 15, '#006e6c'], [150, 191, 8, warm]] as const) {
    dot(context, x, y, radius, color);
  }
};

const team: Paint = (context, [, tint, ink]) => {
  plate(context, 77, 54, 326, 162, 24, paper);
  for (const [x, color, profile, vertical] of [
    [139, '#acdcd3', '#245d55', 7], [240, ink, '#faedf1', -10], [341, tint, '#563f75', 5],
  ] as const) {
    plate(context, x - 41, 79 + vertical, 82, 110, 17, color);
    dot(context, x, 115 + vertical, 14, profile);
    plate(context, x - 23, 137 + vertical, 46, 19, 10, profile);
    line(context, [[x - 9, 170 + vertical], [x + 9, 170 + vertical]], profile, 3);
  }
};

const roadmap: Paint = (context, [, tint, ink]) => {
  plate(context, 57, 42, 366, 186, 20, paper);
  for (const x of [141, 201, 261, 321, 381]) line(context, [[x, 65], [x, 204]], '#cde3dd', 2);
  for (const y of [97, 135, 173]) plate(context, 79, y - 6, 29, 12, 6, tint);
  plate(context, 140, 84, 134, 25, 12, '#006e6c');
  plate(context, 204, 123, 117, 25, 12, '#d5c7ee');
  plate(context, 264, 161, 103, 25, 12, '#f5ca90');
  for (const [x, y, color] of [[263, 96, paper], [309, 135, ink], [354, 173, ink]] as const) dot(context, x, y, 4, color);
  line(context, [[380, 69], [380, 186]], ink, 2);
  dot(context, 380, 69, 6, ink);
};

const artwork: Record<Preset['id'], Paint> = { workshop, journey, dependencies, ideas, team, roadmap };

async function renderPreset(id: string, width: number, height: number): Promise<Blob> {
  const preset = boardCoverPresets.find(candidate => candidate.id === id);
  if (!preset) throw new Error(t('Cette illustration de couverture est indisponible.'));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
  if (!context) throw new Error(t('Le navigateur ne peut pas préparer cette illustration.'));
  context.fillStyle = preset.colors[0];
  context.fillRect(0, 0, width, height);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.scale(width / boardCoverWidth, height / boardCoverHeight);
  artwork[preset.id](context, preset.colors);
  const cover = await encodeCanvas(canvas, 'image/png');
  if (cover?.type !== 'image/png' || !cover.size) throw new Error(t('Le navigateur n’a pas pu créer la couverture PNG.'));
  return cover;
}

export const boardCoverThumbnailWidth = 192;
export const boardCoverThumbnailHeight = 108;

export function makeBoardCoverThumbnail(id: string): Promise<Blob> {
  return renderPreset(id, boardCoverThumbnailWidth, boardCoverThumbnailHeight);
}

export function makeBoardCoverPreset(id: string): Promise<Blob> {
  return renderPreset(id, boardCoverWidth, boardCoverHeight);
}
