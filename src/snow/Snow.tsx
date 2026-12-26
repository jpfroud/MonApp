import { memo, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
import { drawFlakeSheet } from './flake-shapes';
import { createSnowfall, flakeLeft, flakeTop, flakeZoom, type SnowView } from './snowfall';
import './snow.css';

export type SnowHandle = { follow: (view: SnowView) => void };

const stillness = '(prefers-reduced-motion: reduce)';

/** Neige devant les objets et derrière les barres, pour la seule personne qui l’allume. Elle suit le tableau. Coupée par « animations réduites ». */
export default memo(function Snow({ view, boardFrame, handle }: {
  view: { readonly current: SnowView };
  /** Dessin du tableau déjà demandé, ou 0. */
  boardFrame: { readonly current: number };
  handle: Ref<SnowHandle>;
}) {
  const surface = useRef<HTMLCanvasElement>(null);
  const follow = useRef<SnowHandle['follow']>(undefined);
  // Le canevas donne sa vue en la dessinant : la neige bouge dans la même image que les objets.
  useImperativeHandle(handle, () => ({ follow: next => follow.current?.(next) }), []);

  useLayoutEffect(() => {
    const canvas = surface.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const snowfall = createSnowfall();
    const still = window.matchMedia(stillness);
    let sheet: ReturnType<typeof drawFlakeSheet> | undefined;
    let ratio = 0;
    let frame = 0;
    let last = 0;
    let zoom = view.current.zoom;
    let owed = false;

    function draw() {
      owed = false;
      if (!canvas || !context || !sheet) return;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      const grown = flakeZoom(zoom);
      for (const flakes of [snowfall.flakes(), snowfall.leaving()]) for (const flake of flakes) {
        const { left, top, side, scale } = sheet.sprite(flake.shape, flake.size, grown);
        const cos = Math.cos(flake.angle) * scale, sin = Math.sin(flake.angle) * scale;
        context.globalAlpha = flake.opacity * flake.shown;
        context.setTransform(cos, sin, -sin, cos, flakeLeft(flake) * ratio, flakeTop(flake) * ratio);
        context.drawImage(sheet.sheet, left, top, side, side, -side / 2, -side / 2, side, side);
      }
    }

    function measure() {
      if (!canvas) return;
      const { clientWidth, clientHeight } = canvas;
      // Au-delà de deux points par pixel, la finesse ne se voit plus et chaque image coûte davantage.
      const wanted = Math.min(2, window.devicePixelRatio || 1);
      if (!clientWidth || !clientHeight) return;
      if (wanted !== ratio) sheet = drawFlakeSheet(ratio = wanted);
      const width = Math.round(clientWidth * ratio), height = Math.round(clientHeight * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      snowfall.resize(clientWidth, clientHeight);
      draw();
    }

    // Le navigateur n’appelle plus ce tour quand l’onglet est caché.
    function tick(now: number) {
      frame = requestAnimationFrame(tick);
      if (Math.min(2, window.devicePixelRatio || 1) !== ratio) measure();
      // Une machine lente garde la même vitesse ; au retour d’un onglet caché, la neige reprend où elle était.
      snowfall.fall(Math.min(.25, Math.max(0, now - last) / 1000));
      last = now;
      // Le tableau va se dessiner dans cette image : la neige l’attend, pour ne se peindre qu’une fois et à la bonne place.
      if (boardFrame.current) owed = true;
      else draw();
    }

    function start() {
      cancelAnimationFrame(frame);
      if (still.matches) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }

    snowfall.follow(view.current);
    follow.current = next => {
      zoom = next.zoom;
      if ((snowfall.follow(next) || owed) && !still.matches) draw();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    measure();
    start();
    still.addEventListener('change', start);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      still.removeEventListener('change', start);
      follow.current = undefined;
    };
  }, [view, boardFrame]);

  return <canvas className="snow" data-testid="snow" aria-hidden="true" ref={surface}/>;
});
