// Le programme de la page n’est pas venu, ou reste en route : la page se rouvre seule quand le serveur répond. Rien n’y est encore écrit, et l’adresse ne change pas.
(() => {
  const key = 'canevif.reprise';
  const read = () => { try { return Number(sessionStorage.getItem(key)) || 0; } catch { return 0; } };
  const write = count => { try { if (count) sessionStorage.setItem(key, String(count)); else sessionStorage.removeItem(key); } catch { /* Sans stockage, l’attente ne s’allonge pas. */ } };
  const tries = read();
  const opened = Date.now();
  let missing = false;
  addEventListener('error', event => { if (event.target instanceof HTMLScriptElement) missing = true; }, true);
  // Un fichier refusé se redemande vite ; un réseau lent garde le temps de tout recevoir. L’attente double à chaque essai.
  const patience = () => Math.min(missing ? 12_000 * 2 ** tries : 45_000 * 2 ** tries, missing ? 60_000 : 240_000);
  const check = async () => {
    if (!document.querySelector('#root .tarde')) { write(0); return; }
    if (Date.now() - opened >= patience()) {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 5000);
      try {
        const answer = await fetch('/api/health', { cache: 'no-store', signal: stop.signal });
        if (answer.ok && document.querySelector('#root .tarde')) { write(Math.min(tries + 1, 6)); location.reload(); return; }
      } catch { /* Le serveur manque encore. */ } finally { clearTimeout(timer); }
    }
    setTimeout(check, 1000);
  };
  setTimeout(check, 1000);
})();
