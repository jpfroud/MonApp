import { use, useState } from 'react';
import { Dialog } from '../ui';
import { cleanVisitorName, visitorName, visitorNameLimit, VisitorAvatar, VisitorThemeContext, type VisitorIdentity } from './identity';
import { t } from '../i18n/text.ts';

export default function VisitorNameDialog({ identity, rename, close }: { identity: VisitorIdentity; rename: (name: string) => void; close: () => void }) {
  const theme = use(VisitorThemeContext);
  const [name, setName] = useState(identity.name);
  return <Dialog title={t('Votre nom')} icon="people" onClose={close}>
    <form className="stack-form" onSubmit={event => {
      event.preventDefault();
      rename(cleanVisitorName(name));
      close();
    }}>
      <div className="visitor-identity">
        <VisitorAvatar animal={identity.animal} size="large"/>
        <label>{t('Nom affiché (facultatif)')}
          <input value={name} maxLength={visitorNameLimit} autoComplete="off" placeholder={visitorName({ ...identity, name: '' }, theme)}
            onChange={event => setName(event.currentTarget.value)}/>
        </label>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" onClick={close}>{t('Annuler')}</button>
        <button type="submit" className="button button-primary">{t('Enregistrer')}</button>
      </div>
    </form>
  </Dialog>;
}
