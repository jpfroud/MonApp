import { useId, useState } from 'react';
import { inspectBoardAccessibility } from './board-accessibility';
import type { BoardBackground } from './board-background';
import type { GridStyle } from './grid-settings';
import type { BoardObject } from './model';
import './board-accessibility.css';

type Props = {
  objects: readonly BoardObject[];
  background: BoardBackground;
  grid: GridStyle;
  onSelect: (objectId: string) => boolean;
};

type Report = ReturnType<typeof inspectBoardAccessibility>;
type Finding = Report['findings'][number];
type Analysis = Pick<Props, 'objects' | 'background' | 'grid'> & { report: Report };

const pageSize = 36;
const numbers = new Intl.NumberFormat('fr-FR');
const ratios = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const descriptions = {
  'image-alt': {
    title: 'Image sans description',
    suggestion: 'Ajoutez une description dans les propriétés ou indiquez que l’image est décorative.',
  },
  'frame-title': {
    title: 'Cadre sans titre',
    suggestion: 'Donnez au cadre un titre qui aide à se repérer dans le tableau.',
  },
  'text-contrast': {
    title: 'Contraste du texte insuffisant',
    suggestion: 'Ajustez la couleur du texte ou de son fond.',
  },
} satisfies Record<Finding['kind'], { title: string; suggestion: string }>;

function FindingRow({ finding, disabled, onSelect }: { finding: Finding; disabled: boolean; onSelect: () => void }) {
  const detailsId = useId();
  const { title, suggestion } = descriptions[finding.kind];
  return <li>
    <div className="accessibility-finding-row">
      <div className="accessibility-finding-copy" id={detailsId}>
        <strong>{finding.label}</strong>
        {finding.label !== title && <p>{title}</p>}
        {finding.kind === 'text-contrast' && typeof finding.ratio === 'number' && typeof finding.threshold === 'number' &&
          <p>Rapport estimé {ratios.format(Math.floor(finding.ratio * 100) / 100)}:1 · seuil {ratios.format(finding.threshold)}:1</p>}
        <p className="field-hint">{suggestion}</p>
      </div>
      <button type="button" className="button button-secondary" aria-label={`Afficher ${finding.label} sur le canevas`}
        aria-describedby={detailsId} disabled={disabled} onClick={onSelect}>Afficher</button>
    </div>
  </li>;
}

export default function BoardAccessibility({ objects, background, grid, onSelect }: Props) {
  const [analysis, setAnalysis] = useState<Analysis>();
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const heading = useId();
  const stale = analysis !== undefined && (analysis.objects !== objects || analysis.background !== background || analysis.grid !== grid);
  const report = analysis?.report;
  const pages = report ? Math.ceil(report.findings.length / pageSize) : 0;
  const pageFindings = report?.findings.slice(page * pageSize, (page + 1) * pageSize) ?? [];

  function analyze() {
    const report = inspectBoardAccessibility(objects, background, grid);
    setAnalysis({ objects, background, grid, report });
    setPage(0);
    setError('');
  }

  function goToPage(next: number) {
    if (next < 0 || next >= pages) return;
    setPage(next);
    setError('');
  }

  function locate(objectId: string) {
    if (stale) return;
    if (!onSelect(objectId)) setError('Cet objet est indisponible sur le canevas. Actualisez l’analyse.');
  }

  return <div className="board-accessibility">
    <div className="board-accessibility-intro">
      <p>Repérez les images sans description, les cadres sans titre et certains contrastes de texte faibles.</p>
      <button type="button" className="button button-primary" onClick={analyze}>
        {report ? 'Actualiser l’analyse' : 'Analyser le tableau'}
      </button>
    </div>
    {stale && <p className="accessibility-stale" role="status">Le tableau a changé. Actualisez l’analyse pour vérifier les objets actuels.</p>}
    {error && !stale && <p className="form-error" role="alert">{error}</p>}
    {report && <section className="accessibility-results" aria-labelledby={heading}>
      <h3 id={heading}>Résultats de l’analyse</h3>
      <p className="accessibility-tally" role="status">
        {report.findings.length === 0 ? 'Aucun point à vérifier dans les contrôles effectués.'
          : `${numbers.format(report.findings.length)} ${report.findings.length === 1 ? 'point à vérifier' : 'points à vérifier'}`}
      </p>
      <dl className="accessibility-coverage">
        <div><dt>Objets examinés</dt><dd>{numbers.format(report.objects)}</dd></div>
        <div><dt>Contrastes mesurés</dt><dd>{numbers.format(report.measuredText)}</dd></div>
        <div><dt>Contrastes non mesurés</dt><dd>{numbers.format(report.unmeasuredText)}</dd></div>
      </dl>
      <p className="field-hint">Les contrastes sont estimés lorsque le texte et son fond peuvent être isolés.</p>
      {pages > 1 && <nav className="accessibility-pages" aria-label="Pages des résultats">
        <button className="button button-secondary" type="button" aria-disabled={page === 0}
          onClick={() => goToPage(page - 1)}>Page précédente</button>
        <span role="status">Page {numbers.format(page + 1)} sur {numbers.format(pages)}</span>
        <button className="button button-secondary" type="button" aria-disabled={page + 1 === pages}
          onClick={() => goToPage(page + 1)}>Page suivante</button>
      </nav>}
      {pageFindings.length > 0 && <ol className="accessibility-findings" start={page * pageSize + 1}>
        {pageFindings.map(finding => <FindingRow key={`${finding.objectId}:${finding.kind}`} finding={finding}
          disabled={stale} onSelect={() => locate(finding.objectId)}/>)}
      </ol>}
    </section>}
  </div>;
}
