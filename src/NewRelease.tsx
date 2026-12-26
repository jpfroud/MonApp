import { useEffect, useRef, useState } from 'react';
import { t } from './i18n/text.ts';
import { mayReload, serviceAnswers, watchRelease, watchTyping } from './new-release.ts';
import './new-release.css';

/** Annonce discrète d’une nouvelle version. Rien ne se recharge sans un geste de la personne, ni tant qu’un travail n’est pas enregistré. */
export default function NewRelease() {
  const [shown, setShown] = useState(false);
  const [obstacle, setObstacle] = useState<'work' | 'service' | null>(null);
  const waiting = useRef(0);
  useEffect(() => {
    const stops = [watchTyping(), watchRelease(() => setShown(true))];
    return () => stops.forEach(stop => stop());
  }, []);

  /** Le service est relu juste avant : sans réseau, la page en cours vaut mieux qu’une page vide. */
  async function leave() {
    if (await serviceAnswers()) window.location.reload();
    else setObstacle('service');
  }
  function reload() {
    window.clearTimeout(waiting.current);
    if (obstacle === 'work') return void leave(); // Second geste, en connaissance de cause ; le navigateur demande encore si besoin.
    // Une saisie ouverte se termine d’abord, comme en cliquant ailleurs, puis s’enregistre : quelques instants, avant de dire que quelque chose retient.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    let left = 30;
    const attempt = () => {
      if (mayReload()) void leave();
      else if (left-- > 0) waiting.current = window.setTimeout(attempt, 100);
      else setObstacle('work');
    };
    waiting.current = window.setTimeout(attempt, 0);
  }
  function dismiss() {
    window.clearTimeout(waiting.current);
    setShown(false);
    setObstacle(null);
  }

  // La zone existe avant son texte : un lecteur d’écran l’annonce alors, sans que le point de saisie bouge.
  // Toujours dans la page, pour être annoncée. Sans role="status" : la page en a déjà un, propre à ce qu’on y fait.
  return <div className="new-release" aria-live="polite">
    {shown && <div className="new-release-card">
      <p>{obstacle === 'work' ? t('Un texte ou un travail n’est pas encore enregistré. Recharger peut le perdre.')
        : obstacle === 'service' ? t('Canevif ne répond pas. Réessayez dans un instant.') : t('Une nouvelle version de Canevif est disponible.')}</p>
      <button type="button" className="text-button" onClick={reload}>{obstacle === 'work' ? t('Recharger quand même') : t('Recharger')}</button>
      <button type="button" className="text-button" onClick={dismiss}>{t('Plus tard')}</button>
    </div>}
  </div>;
}
