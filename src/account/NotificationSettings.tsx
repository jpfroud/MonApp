import { Check } from 'lucide-react';
import { useAssignmentPreference, type NotificationKind } from '../InboxAssignmentPreferences';
import type { ApiRequest } from '../model';

const events: readonly { kind?: NotificationKind | 'card-assignment'; label: string; hint: string; optional?: boolean }[] = [
  { kind: 'mention', label: 'Mention', hint: 'Quelqu’un vous nomme, ou mentionne tout le tableau, dans un commentaire.' },
  { kind: 'thread-reply', label: 'Réponse', hint: 'Quelqu’un répond dans un fil ou un tableau que vous suivez.' },
  { kind: 'board-comment', label: 'Nouveau fil sur un tableau suivi', hint: 'Le suivi se choisit sur chaque tableau, dans le panneau des commentaires.' },
  { kind: 'card-assignment', label: 'Carte attribuée', hint: 'Quelqu’un vous confie une carte.' },
  { kind: 'board-entered', label: 'Première entrée', hint: 'Quelqu’un entre pour la première fois dans un de vos tableaux par son adresse.', optional: true },
  { kind: 'invitation-used', label: 'Arrivée par invitation', hint: 'Quelqu’un se sert de votre lien d’invitation.', optional: true },
  { kind: 'facilitator', label: 'Nommé animateur', hint: 'Le propriétaire d’un tableau vous confie l’animation.', optional: true },
  { label: 'Demande d’accès', hint: 'Quelqu’un demande à entrer dans un de vos tableaux ou de vos espaces, ou votre demande est acceptée.' },
];

/** Une ligne par événement, une colonne par canal. Seul ce qui se coupe vraiment porte une case. */
export default function NotificationSettings({ accountId, request }: { accountId: string; request: ApiRequest }) {
  const { state, save, choose, retry } = useAssignmentPreference({ accountId, request });
  const known = state.phase === 'ready' || state.phase === 'saving' ? state : null;
  const switchOf = (kind: NotificationKind | 'card-assignment' | undefined) => {
    if (!kind || !known) return null;
    if (kind === 'card-assignment') return { checked: known.cardAssignments, change: save };
    return known.choices && { checked: known.choices[kind], change: (enabled: boolean) => choose(kind, enabled) };
  };
  return <div className="account-block">
    <table className="account-notifications">
      <thead><tr><th scope="col">Me prévenir pour</th><th scope="col">Dans Canevif</th><th scope="col">Par courriel</th></tr></thead>
      <tbody>{events.filter(({ optional }) => !optional || known?.choices).map(({ kind, label, hint }) => {
        const toggle = switchOf(kind);
        return <tr key={label}><th scope="row"><strong>{label}</strong><small>{hint}</small></th>
          <td>{toggle ? <input type="checkbox" aria-label={`${label}, dans Canevif`} checked={toggle.checked} aria-disabled={state.phase === 'saving' || undefined}
            onChange={event => toggle.change(event.currentTarget.checked)}/>
            : kind && !known ? '…' : <span className="account-always"><Check size={16} aria-hidden="true"/> Toujours</span>}</td><td aria-label="Non disponible">—</td></tr>;
      })}</tbody>
    </table>
    <p className="field-hint">Canevif n’envoie aucun courriel sur cette installation : tout arrive dans la cloche, en haut à droite.</p>
    <p className="field-hint" role="status">{state.phase === 'saving' ? 'Enregistrement…' : state.phase === 'ready' && state.saved ? 'Préférences enregistrées.' : ''}</p>
    {state.phase === 'error' && <div className="form-error" role="alert"><p>{state.message}</p><button type="button" className="text-button" onClick={retry}>Réessayer</button></div>}
  </div>;
}
