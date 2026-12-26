import { useState } from 'react';
import { aiNoticeOf, aiNoticeRead, rememberAiNotice, type AiAnswer } from './ai-request';
import { plural, t } from '../i18n/text.ts';

/** Tout le tableau part : l’avis le dit avant le premier envoi, à part de celui de la sélection. */
export function useBoardNotice(accountId: string, label?: string) {
  const notice = aiNoticeOf(label, 'board');
  const [read, setRead] = useState(() => aiNoticeRead(accountId, notice));
  return {
    accept() { rememberAiNotice(accountId, notice); setRead(true); },
    shown: !read && <ul className="ai-panel__facts">
      <li>{label ? t('Le texte de tout le tableau va partir vers l’IA «\u00a0{label}\u00a0», choisie par votre organisation, avec la nature des objets, le nom et les totaux des trois derniers votes terminés, et votre question s’il y en a une. Un nom écrit dans un texte part avec lui.', { label })
        : t('Le texte de tout le tableau va partir vers l’IA choisie par votre organisation, avec la nature des objets, le nom et les totaux des trois derniers votes terminés, et votre question s’il y en a une. Un nom écrit dans un texte part avec lui.')}</li>
      <li>{t('Ne partent pas : les auteurs, les commentaires, les images, ce qu’une étape masque pour vous et les copies liées d’un autre tableau.')}</li>
      <li>{t('Canevif ne garde ni la demande ni la réponse dans ses journaux.')}</li>
      <li>{t('L’IA peut se tromper. Rien n’entre sur le tableau sans votre accord.')}</li>
    </ul>,
  };
}

/** Ce que l’IA n’a pas lu, ou pas en entier. */
export function BoardReading({ answer: { read = 0, total = 0, shortened, cut }, ranked }: { answer: AiAnswer; ranked?: boolean }) {
  const missing = total - read;
  return <>
    {missing > 0 && <p className="ai-panel__unread">{t('{read} objets lus sur {total}.', { read, total })}{' '}{plural(missing, 'Le dernier n’a pas été lu : le tableau est trop grand pour cette IA.', 'Les {missing} autres n’ont pas été lus : le tableau est trop grand pour cette IA.', { missing })}{' '}
      {ranked ? t('Ceux qui parlent de votre question sont passés d’abord.') : t('La lecture suit l’ordre du tableau, de haut en bas.')}</p>}
    {Boolean(shortened) && <p className="field-hint">{plural(shortened!, 'Un texte trop long a été raccourci avant l’envoi.', '{shortened} textes trop longs ont été raccourcis avant l’envoi.', { shortened: shortened! })}</p>}
    {cut && <p className="field-hint">{t('Une réponse de l’IA s’est arrêtée avant la fin.')}</p>}
  </>;
}
