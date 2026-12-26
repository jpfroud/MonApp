import { muralReportText } from '../../server/mural/convert.mjs';
import { downloadFile } from '../board-files';
import { t } from '../i18n/text.ts';
import type { PreparedBoard } from './prepare-board';

export const reportOf = ({ name, report, problem }: PreparedBoard) => (problem ? `${problem}\n` : '') + muralReportText({ name, report });

/** Un seul fichier pour tous les tableaux. Il cite leurs textes : il reste sur l’appareil de la personne. */
export function saveReports(reports: Iterable<string>) {
  const separator = `\n\n${'—'.repeat(40)}\n\n`;
  downloadFile(new Blob([[...reports].join(separator)], { type: 'text/plain;charset=utf-8' }), t('compte-rendu-mural.txt'));
}
