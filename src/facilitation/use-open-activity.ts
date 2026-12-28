import { useEffect, useState } from 'react';

type Open = { id: string; prompt: string };
/** Une salle entière reçoit l’annonce ensemble : ses lectures se répartissent sur ce délai. */
const spread = 1_000;

/**
 * Activité ouverte à laquelle cette personne n’a pas répondu, pour l’inviter à le faire. `changes` augmente à chaque ouverture ou clôture
 * annoncée par le serveur ; `paused` : le volet des activités est ouvert et suffit. Une lecture manquée se tait, le volet la refera.
 */
export function useOpenActivity({ boardId, accountId, changes, paused }: { boardId: string; accountId: string; changes: number; paused: boolean }) {
  const [open, setOpen] = useState<Open>();
  const [dismissed, setDismissed] = useState<string>();
  useEffect(() => {
    if (paused) return setOpen(undefined);
    const controller = new AbortController();
    let over: number | undefined;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/activities`, { cache: 'no-store', credentials: 'same-origin',
          headers: { 'X-Canevif-Account': accountId }, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]) });
        const activity = response.ok ? (await response.json() as { activity?: Open & { active: boolean; myResponse?: unknown; timing?: { endsAt: number; serverNow: number } } | null }).activity : undefined;
        if (controller.signal.aborted) return;
        // Un quiz chronométré reste ouvert jusqu’à sa clôture, mais ne prend plus de réponse à son échéance.
        const left = activity?.timing ? activity.timing.endsAt - activity.timing.serverNow : Infinity;
        setOpen(activity?.active && !activity.myResponse && left > 0 ? { id: activity.id, prompt: activity.prompt } : undefined);
        if (Number.isFinite(left)) over = window.setTimeout(() => setOpen(undefined), Math.max(0, left));
      } catch { if (!controller.signal.aborted) setOpen(undefined); }
    }, changes ? Math.random() * spread : 0);
    return () => { window.clearTimeout(timer); window.clearTimeout(over); controller.abort(); };
  }, [accountId, boardId, changes, paused]);
  return { activity: open && open.id !== dismissed ? open : undefined, dismiss: () => setDismissed(open?.id) };
}
