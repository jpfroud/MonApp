/** Un appui long natif n’existe que sous Chromium. Ailleurs, un pointeur synthétique suit les mêmes commandes, sans capture native. */
export async function finger(page) {
  const chromium = page.context().browser().browserType().name() === 'chromium';
  const session = chromium && await page.context().newCDPSession(page);
  const send = (type, x, y) => session
    ? session.send('Input.dispatchTouchEvent', { type: { pointerdown: 'touchStart', pointermove: 'touchMove', pointerup: 'touchEnd' }[type],
      touchPoints: type === 'pointerup' ? [] : [{ x, y, id: 1 }] })
    : page.getByTestId('board-canvas').evaluate((canvas, { type, x, y }) => {
      if (type === 'pointerdown') Object.assign(canvas, { setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {} });
      canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 71, isPrimary: true,
        button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
      if (type === 'pointerup') for (const name of ['setPointerCapture', 'hasPointerCapture', 'releasePointerCapture']) delete canvas[name];
    }, { type, x, y });
  return {
    down: (x, y) => send('pointerdown', x, y),
    move: (x, y) => send('pointermove', x, y),
    up: (x, y) => send('pointerup', x, y),
  };
}

/** Garde le doigt immobile jusqu’à l’ouverture du menu, puis le lève. */
export async function holdFor(page, { x, y }, menu) {
  const touch = await finger(page);
  await touch.down(x, y);
  await menu.waitFor();
  await touch.up(x, y);
}
