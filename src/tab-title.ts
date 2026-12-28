import { useEffect } from 'react';
import { t } from './i18n/text.ts';

const usual = t('Canevif — Tableau blanc collaboratif');

/** Nom du tableau ou de la page dans l’onglet du navigateur : plusieurs onglets de Canevif se distinguent. */
export function useTabTitle(name: string | undefined) {
  useEffect(() => {
    const shown = name?.trim();
    document.title = shown ? `${shown} — Canevif` : usual;
    return () => { document.title = usual; };
  }, [name]);
}
