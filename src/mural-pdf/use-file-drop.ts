import { useEffect, useRef, useState } from 'react';

const carriesFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes('Files'));

/**
 * Un fichier lâché n’importe où sur la page. `true` pendant le survol. Par défaut, une fenêtre ou un champ de fichier garde les siens ;
 * `everywhere` les prend aussi : lâché à côté d’un cadre, un PDF remplacerait la page.
 */
export function useFileDrop(enabled: boolean, drop: (files: File[]) => void, everywhere = false) {
  const [over, setOver] = useState(false);
  const receive = useRef(drop);
  useEffect(() => { receive.current = drop; });
  useEffect(() => {
    if (!enabled) return;
    let leaving = 0;
    const taken = (event: DragEvent) => event.defaultPrevented || !carriesFiles(event) || !everywhere && event.target instanceof Element && Boolean(event.target.closest('input[type="file"], dialog'));
    const move = (event: DragEvent) => {
      if (taken(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      setOver(true);
      // Le survol d’un élément à l’autre envoie des départs trompeurs : sans nouveau signe, le fichier est parti.
      window.clearTimeout(leaving);
      leaving = window.setTimeout(setOver, 250, false);
    };
    const land = (event: DragEvent) => {
      if (taken(event)) return;
      event.preventDefault();
      window.clearTimeout(leaving);
      setOver(false);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length) receive.current(files);
    };
    window.addEventListener('dragover', move);
    window.addEventListener('drop', land);
    return () => {
      window.clearTimeout(leaving);
      setOver(false);
      window.removeEventListener('dragover', move);
      window.removeEventListener('drop', land);
    };
  }, [enabled, everywhere]);
  return over;
}
