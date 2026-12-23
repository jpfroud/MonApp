import { Check } from 'lucide-react';
import { useAssignmentPreference } from '../InboxAssignmentPreferences';
import type { ApiRequest } from '../model';

const always = [
  ['Mention', 'Quelqu’un vous nomme, ou mentionne tout le tableau, dans un commentaire.'],
  ['Réponse', 'Quelqu’un répond dans un fil où vous avez écrit.'],
  ['Commentaire d’un tableau suivi', 'Le suivi se choisit sur chaque tableau, dans le panneau des commentaires.'],
  ['Demande d’accès', 'Quelqu’un demande à entrer dans un de vos tableaux, ou votre demande est acceptée.'],
] as const;

/** Une ligne par événement, une colonne par canal. Seul ce qui se coupe vraiment porte une case. */
export default function NotificationSettings({ accountId, request }: { accountId: string; request: ApiRequest }) {
  const { state, save, retry } = useAssignmentPreference({ accountId, request });
  const known = state.phase === 'ready' || state.phase === 'saving';
  return <div className="account-block">
    <table className="account-notifications">
      <thead><tr><th scope="col">Me prévenir pour</th><th scope="col">Dans Canevif</th><th scope="col">Par courriel</th></tr></thead>
      <tbody>
        {always.map(([label, hint]) => <tr key={label}><th scope="row"><strong>{label}</strong><small>{hint}</small></th>
          <td><span className="account-always"><Check size={16} aria-hidden="true"/> Toujours</span></td><td aria-label="Non disponible">—</td></tr>)}
        <tr><th scope="row"><strong>Carte attribuée</strong><small>Quelqu’un vous confie une carte.</small></th>
          <td>{known ? <input type="checkbox" aria-label="Carte attribuée, dans Canevif" checked={state.cardAssignments} aria-disabled={state.phase === 'saving' || undefined}
            onChange={event => save(event.currentTarget.checked)}/> : '…'}</td><td aria-label="Non disponible">—</td></tr>
      </tbody>
    </table>
    <p className="field-hint">Canevif n’envoie aucun courriel sur cette installation : tout arrive dans la cloche, en haut à droite.</p>
    <p className="field-hint" role="status">{state.phase === 'saving' ? 'Enregistrement…' : state.phase === 'ready' && state.saved ? 'Préférences enregistrées.' : ''}</p>
    {state.phase === 'error' && <div className="form-error" role="alert"><p>{state.message}</p><button type="button" className="text-button" onClick={retry}>Réessayer</button></div>}
  </div>;
}
