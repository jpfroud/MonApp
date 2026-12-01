import { ParticipantActivities } from './Activities';
import './workshop.css';
import './activity-participation.css';

export default function ActivityParticipation({ boardId, accountId, leave }: {
  boardId: string;
  accountId: string;
  leave: () => void;
}) {
  return <main className="activity-participant" aria-labelledby="activity-participation-title">
    <div className="activity-participation-page">
      <header className="activity-participation-header">
        <h1 id="activity-participation-title">Participer à l’atelier</h1>
        <a href="/" className="button button-secondary" onClick={event => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          leave();
        }}>Mes tableaux</a>
      </header>
      <ParticipantActivities boardId={boardId} accountId={accountId}/>
    </div>
  </main>;
}
