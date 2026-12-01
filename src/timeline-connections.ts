type Point = { x: number; y: number };
type Connection = { from: Point; to: Point };

export function drawTimelineConnections(canvas: HTMLCanvasElement, connections: readonly Connection[]) {
  const context = canvas.getContext('2d');
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!context || !width || !height) return;
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  context.scale(pixelRatio, pixelRatio);
  context.strokeStyle = '#7051a7';
  context.lineWidth = 1.5;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  for (const { from, to } of connections) {
    const startX = Math.min(width - 3, from.x);
    const endX = Math.max(3, to.x);
    const elbow = endX > startX + 15 ? (startX + endX) / 2 : Math.min(width - 2, Math.max(startX, endX) + 16);
    const direction = elbow < endX ? 1 : -1;
    context.beginPath();
    context.moveTo(startX, from.y);
    context.lineTo(elbow, from.y);
    context.lineTo(elbow, to.y);
    context.lineTo(endX, to.y);
    context.moveTo(endX - 5 * direction, to.y - 3);
    context.lineTo(endX, to.y);
    context.lineTo(endX - 5 * direction, to.y + 3);
    context.stroke();
  }
}
