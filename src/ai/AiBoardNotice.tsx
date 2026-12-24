import { useState } from 'react';
import { aiNoticeOf, aiNoticeRead, rememberAiNotice, type AiAnswer } from './ai-request';

const target = (label?: string) => label ? `l’IA « ${label} », choisie par votre organisation` : 'l’IA choisie par votre organisation';

/** Tout le tableau part : l’avis le dit avant le premier envoi, à part de celui de la sélection. */
export function useBoardNotice(accountId: string, label?: string) {
  const notice = aiNoticeOf(label, 'board');
  const [read, setRead] = useState(() => aiNoticeRead(accountId, notice));
  return {
    accept() { rememberAiNotice(accountId, notice); setRead(true); },
    shown: !read && <ul className="ai-panel__facts">
      <li>Le texte de tout le tableau va partir vers {target(label)}, avec la nature des objets, le nom et les totaux des trois derniers votes terminés, et votre question s’il y en a une. Un nom écrit dans un texte part avec lui.</li>
      <li>Ne partent pas : les auteurs, les commentaires, les images, ce qu’une étape masque pour vous et les copies liées d’un autre tableau.</li>
      <li>Canevif ne garde ni la demande ni la réponse dans ses journaux.</li>
      <li>L’IA peut se tromper. Rien n’entre sur le tableau sans votre accord.</li>
    </ul>,
  };
}

/** Ce que l’IA n’a pas lu, ou pas en entier. */
export function BoardReading({ answer: { read = 0, total = 0, shortened, cut }, ranked }: { answer: AiAnswer; ranked?: boolean }) {
  const missing = total - read;
  return <>
    {missing > 0 && <p className="ai-panel__unread">{read} objets lus sur {total}. {missing > 1 ? `Les ${missing} autres n’ont pas été lus` : 'Le dernier n’a pas été lu'} : le tableau est trop grand pour cette IA.
      {ranked ? ' Ceux qui parlent de votre question sont passés d’abord.' : ' La lecture suit l’ordre du tableau, de haut en bas.'}</p>}
    {Boolean(shortened) && <p className="field-hint">{shortened! > 1 ? `${shortened} textes trop longs ont été raccourcis` : 'Un texte trop long a été raccourci'} avant l’envoi.</p>}
    {cut && <p className="field-hint">Une réponse de l’IA s’est arrêtée avant la fin.</p>}
  </>;
}
