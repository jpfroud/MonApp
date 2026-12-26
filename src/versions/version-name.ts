import type { BoardVersion } from '../model';
import { locale, t } from '../i18n/text.ts';

const moment = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const versionMoment = (version: BoardVersion) => moment.format(new Date(version.createdAt));
/** Le serveur nomme une version automatique à l’heure UTC : à l’écran, sa date suit toujours l’heure de la personne. */
export const versionName = (version: BoardVersion) => version.kind === 'automatic' ? t('Version automatique') : version.name;
export const datedVersionName = (version: BoardVersion) => version.kind === 'automatic' ? t('Version automatique du {versionMoment}', { versionMoment: versionMoment(version) }) : version.name;
