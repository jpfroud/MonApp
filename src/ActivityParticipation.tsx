import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { HiddenWriting } from './IdentityConnection';
import { ParticipantActivities } from './Activities';
import RefusedText from './facilitation/RefusedText';
import { DiscardQuestion } from './ui';
import { lostWriting, receiveWriting, WindowWriting, writingOpen, WritingWindow } from './unsaved-writing';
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
  /** Le serveur ouvre cet atelier à ce compte ; faux : il attend une preuve d’identité. */
  const [proven, setProven] = useState<boolean>();
  // L’animation clôt l’activité pendant la frappe : la réponse commencée revient à son auteur. Une réponse cachée ne revient qu’une fois l’identité prouvée.
  useLayoutEffect(() => proven === false ? undefined
    : receiveWriting(text => setLost(current => [...current, text]), proven ? { accountId, boardId } : undefined), [accountId, boardId, proven]);
  const shown = useRef(lost);
  shown.current = lost;
  const onProof = useCallback((next: boolean) => {
    if (!next) { lostWriting.add(shown.current); shown.current = []; setLost([]); }
    setProven(next);
  }, []);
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
      <WritingWindow value={writing}><ParticipantActivities boardId={boardId} accountId={accountId} onProof={onProof}/></WritingWindow>
      {proven === false && <><p role="alert">{t('Votre session ou votre identité d’organisation est à vérifier pour revenir à cet atelier.')}</p>
        <HiddenWriting/>
        <a className="button button-primary" href={`/?board=${encodeURIComponent(boardId)}`} target="_blank" rel="noopener">{t('Vérifier dans un autre onglet')}</a></>}
    </div>
    {asking && <DiscardQuestion keep={() => setAsking(false)} discard={() => { writing.drop(); leave(); }}/>}
    {lost.length > 0 && <RefusedText texts={lost} reason={t('L’activité s’est terminée avant l’envoi.')} close={() => setLost([])}/>}
  </main>;
}
