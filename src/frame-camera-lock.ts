type FrameBounds = { x: number; y: number; w: number; h: number };
type ViewportSize = { width: number; height: number };
type Camera = { x: number; y: number; zoom: number };

const minFrameZoom = 0.0001;
const maxFrameZoom = 4;

function validAxis(origin: number, length: number, size: number): boolean {
  return length > 0 && size > 0 && Number.isFinite(size) && Number.isFinite(length * maxFrameZoom)
    && Number.isFinite(origin * maxFrameZoom) && Number.isFinite((origin + length) * maxFrameZoom);
}

export function frameLockMinimumZoom(frame: FrameBounds, viewport: ViewportSize): number | undefined {
  const { width, height } = viewport;
  if (!validAxis(frame.x, frame.w, width) || !validAxis(frame.y, frame.h, height)) return undefined;

  // Use the same available space as Canvas frame focus, with the lock centered on both axes.
  const horizontalSpace = Math.min(82, width * 0.12);
  const topSpace = Math.min(48, height * 0.12);
  const bottomSpace = Math.min(90, height * 0.27);
  const fit = Math.min((width - 2 * horizontalSpace) / Math.max(1, frame.w),
    (height - topSpace - bottomSpace) / Math.max(1, frame.h));
  return Math.max(minFrameZoom, Math.min(maxFrameZoom, fit));
}

function constrainAxis(offset: number, currentZoom: number, zoom: number, origin: number, length: number, size: number): number {
  const projectedLength = length * zoom;
  const leadingEdge = -origin * zoom;
  if (projectedLength <= size || !Number.isFinite(offset)) return leadingEdge + (size - projectedLength) / 2;

  const trailingEdge = size - (origin + length) * zoom;
  // Screen offsets use CSS pixels. Preserve the world point under the viewport center when changing zoom.
  const center = size / 2;
  const requested = zoom === currentZoom ? offset : center - (center - offset) / currentZoom * zoom;
  return Math.max(trailingEdge, Math.min(leadingEdge, requested));
}

export function constrainFrameCamera(camera: Camera, frame: FrameBounds, viewport: ViewportSize): Camera {
  const minimum = frameLockMinimumZoom(frame, viewport);
  if (minimum === undefined) return camera;

  const hasZoom = Number.isFinite(camera.zoom) && camera.zoom > 0;
  const zoom = hasZoom ? Math.max(minimum, Math.min(maxFrameZoom, camera.zoom)) : minimum;
  const x = constrainAxis(hasZoom ? camera.x : NaN, camera.zoom, zoom, frame.x, frame.w, viewport.width);
  const y = constrainAxis(hasZoom ? camera.y : NaN, camera.zoom, zoom, frame.y, frame.h, viewport.height);
  return x === camera.x && y === camera.y && zoom === camera.zoom ? camera : { x, y, zoom };
}
