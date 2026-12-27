import { useLayoutEffect, useState } from 'react';
import { ParticipantActivities } from './Activities';
import RefusedText from './facilitation/RefusedText';
import { DiscardQuestion } from './ui';
import { receiveWriting, WindowWriting, writingOpen, WritingWindow } from './unsaved-writing';
import './workshop.css';
import './activity-participation.css';
import { t } from './i18n/text.ts';

export default function ActivityParticipation({ boardId, accountId, leave }: {
  boardId: string;
  accountId: string;
  leave: () => void;
}) {
  const [lost, setLost] = useState<readonly string[]>([]);
  const [writing] = useState(() => new WindowWriting());
  const [asking, setAsking] = useState(false);
  // L’animation clôt l’activité pendant la frappe : la réponse commencée revient à son auteur.
  useLayoutEffect(() => receiveWriting(text => setLost(current => [...current, text])), []);
  return <main className="activity-participant" aria-labelledby="activity-participation-title">
    <div className="activity-participation-page">
      <header className="activity-participation-header">
        <h1 id="activity-participation-title">{t('Participer à l’atelier')}</h1>
        <a href="/" className="button button-secondary" onClick={event => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          if (writingOpen()) setAsking(true);
          else leave();
        }}>{t('Mes tableaux')}</a>
      </header>
      <WritingWindow value={writing}><ParticipantActivities boardId={boardId} accountId={accountId}/></WritingWindow>
    </div>
    {asking && <DiscardQuestion keep={() => setAsking(false)} discard={() => { writing.drop(); leave(); }}/>}
    {lost.length > 0 && <RefusedText texts={lost} reason={t('L’activité s’est terminée avant l’envoi.')} close={() => setLost([])}/>}
  </main>;
}
