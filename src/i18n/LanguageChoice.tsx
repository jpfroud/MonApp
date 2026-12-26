import { Languages } from 'lucide-react';
import { changeLanguage, currentLanguage, offeredLanguages } from './language.ts';
import { t } from './text.ts';
import './language-choice.css';

const optionText = ({ name, unfinished }: typeof offeredLanguages[number]) => unfinished ? `${name} (${unfinished.label})` : name;

function LanguageSelect({ label, keep }: { label: string; keep?: () => void }) {
  return <select aria-label={label} value={currentLanguage().code} onChange={event => { keep?.(); changeLanguage(event.currentTarget.value); }}>
    {offeredLanguages.map(language => <option key={language.code} value={language.code} lang={language.code}>{optionText(language)}</option>)}
  </select>;
}

/**
 * Sous la connexion et à l’entrée d’un visiteur : le nom du réglage se lit aussi par quelqu’un qui ne comprend pas la langue affichée.
 * `keep` met à l’abri ce que la page perdrait en se rechargeant.
 */
export function LanguageMenu({ keep }: { keep?: () => void }) {
  const { unfinished } = currentLanguage();
  const label = t('Langue');
  // hors traduction : le mot anglais, exprès, à côté du mot de la page.
  const spoken = label === 'Language' ? label : `${label} (Language)`;
  return <div className="language-menu">
    <span className="language-menu-field"><Languages size={16} aria-hidden="true"/><LanguageSelect label={spoken} keep={keep}/></span>
    {unfinished && <p className="field-hint">{unfinished.notice}</p>}
  </div>;
}

/** Bloc des réglages du compte. Ce qui manque à une langue se lit avant de la choisir. */
export function LanguageSettings() {
  return <section className="account-block language-settings" aria-labelledby="language-settings-title">
    <h2 id="language-settings-title">{t('Langue')}</h2>
    <LanguageSelect label={t('Langue de Canevif')}/>
    <p className="field-hint">{t('Elle vaut pour ce navigateur. Les tableaux gardent la langue dans laquelle ils sont écrits, et chacun lit Canevif dans la sienne.')}</p>
    {offeredLanguages.map(({ code, unfinished }) => unfinished && <p key={code} className="field-hint" lang={code}>{unfinished.notice}</p>)}
  </section>;
}
