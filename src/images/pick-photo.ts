/** Ouvre l’appareil photo, ou les photos déjà prises. À appeler pendant le toucher : un navigateur le refuse ensuite. */
export function pickPhoto(input: HTMLInputElement | null, camera = false) {
  if (!input) return;
  input.multiple = !camera;
  if (camera) input.setAttribute('capture', 'environment');
  else input.removeAttribute('capture');
  input.click();
}
