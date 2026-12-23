import { useEffect, useState } from 'react';

/** Charge un module à la première ouverture ; le second élément signale un échec, une nouvelle ouverture réessaie. */
export function useBoardModule<T>(open: boolean, load: () => Promise<T>) {
  const [module, setModule] = useState<T>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open || module) return;
    let closed = false;
    setFailed(false);
    void load().then(loaded => { if (!closed) setModule(loaded); })
      .catch(() => { if (!closed) setFailed(true); });
    return () => { closed = true; };
  }, [load, module, open]);
  return [module, failed] as const;
}
