// Le programme de la page n’est pas venu, ou reste en route : la page se rouvre seule quand le serveur répond. Rien n’y est encore écrit, et son adresse est intacte.
(() => {
  const key = 'canevif.reprise';
  const read = () => { try { return Number(sessionStorage.getItem(key)) || 0; } catch { return 6; } };
  const write = count => { try { if (count) sessionStorage.setItem(key, String(count)); else sessionStorage.removeItem(key); return true; } catch { return false; } };
  const tries = read();
  const opened = Date.now();
  // Beaucoup de pages peuvent attendre le même serveur : chacune a son rythme.
  const own = 1 + Math.random() / 2;
  // Posé par le programme avant de toucher à l’adresse : dès lors, tout rechargement lui appartient.
  const started = () => document.documentElement.dataset.canevif !== undefined;
  // Tout est arrivé ou refusé sans que le programme parte : il manque. Sinon, un réseau lent garde le temps de tout recevoir.
  const patience = () => (document.readyState === 'complete' ? Math.min(12_000 * 2 ** tries, 60_000) : Math.min(45_000 * 2 ** tries, 240_000)) * own;
  const check = async () => {
    if (started()) { write(0); return; }
    if (Date.now() - opened >= patience()) {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 5000);
      try {
        const answer = await fetch('/api/health', { cache: 'no-store', signal: stop.signal });
        // Sans stockage pour compter ses essais, la page ne se rouvre pas seule.
        if (answer.ok && !started() && write(tries + 1)) { location.reload(); return; }
      } catch { /* Le serveur manque encore. */ } finally { clearTimeout(timer); }
    }
    setTimeout(check, 3000 * own);
  };
  // Six réouvertures sans succès : ce n’est plus le réseau, le message reste.
  if (tries < 6) setTimeout(check, 1000); else setTimeout(() => { if (started()) write(0); }, 30_000);
})();
