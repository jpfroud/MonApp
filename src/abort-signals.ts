/**
 * Safari oublie un signal né d’`AbortSignal.any` quand il range sa mémoire : ni l’annulation ni le délai n’arrivent plus à la demande, qui
 * continue ou attend sans fin. Ici, chaque source tient le contrôleur commun jusqu’à ce que l’une d’elles s’arrête. Les trois moteurs
 * suivent le même chemin. À importer en premier par chaque page.
 */
export function anySignal(sources: Iterable<AbortSignal>): AbortSignal {
  const signals = [...sources];
  const stopped = signals.find(({ aborted }) => aborted);
  if (stopped) return AbortSignal.abort(stopped.reason);
  const common = new AbortController();
  const stop = ({ target }: Event) => {
    for (const signal of signals) signal.removeEventListener('abort', stop);
    common.abort((target as AbortSignal).reason);
  };
  for (const signal of signals) signal.addEventListener('abort', stop);
  return common.signal;
}

AbortSignal.any = anySignal;
