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

/**
 * Plusieurs doigts, donnés dans l’ordre où ils se posent. Vrais sous Chromium. Ailleurs, des pointeurs synthétiques vont à ce qui se trouve sous le doigt,
 * puis à ce qui les retient : la capture est imitée, car un navigateur la refuse à un pointeur qu’il ne connaît pas.
 */
export async function fingers(page) {
  if (page.context().browser().browserType().name() === 'chromium') {
    const session = await page.context().newCDPSession(page);
    const send = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(({ x, y }, id) => ({ x, y, id })) });
    return { down: (...points) => send('touchStart', points), move: (...points) => send('touchMove', points), up: () => send('touchEnd', []) };
  }
  await page.evaluate(() => {
    if (window.syntheticFingers) return;
    const holders = new Map(), native = {};
    for (const name of ['setPointerCapture', 'hasPointerCapture', 'releasePointerCapture']) native[name] = Element.prototype[name];
    Element.prototype.setPointerCapture = function (id) {
      if (id < 70) return native.setPointerCapture.call(this, id);
      const former = holders.get(id);
      holders.set(id, this);
      if (former?.captured && former.element !== this) former.element.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: id, pointerType: 'touch', bubbles: true }));
      holders.set(id, { element: this, captured: true });
    };
    Element.prototype.hasPointerCapture = function (id) { return id < 70 ? native.hasPointerCapture.call(this, id) : holders.get(id)?.element === this; };
    Element.prototype.releasePointerCapture = function (id) { if (id < 70) native.releasePointerCapture.call(this, id); };
    window.syntheticFingers = (type, points) => points.forEach(({ x, y }, index) => {
      const id = 70 + index;
      if (type === 'pointerdown') { if (holders.has(id)) return; holders.set(id, { element: document.elementFromPoint(x, y) }); }
      const { element } = holders.get(id);
      if (type === 'pointerup') holders.delete(id);
      element.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: id, isPrimary: !index,
        button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
    });
  });
  let last = [];
  const send = (type, points) => page.evaluate(({ type, points }) => window.syntheticFingers(type, points), { type, points });
  return { down: (...points) => { last = points; return send('pointerdown', points); }, move: (...points) => { last = points; return send('pointermove', points); },
    up: () => send('pointerup', last) };
}
